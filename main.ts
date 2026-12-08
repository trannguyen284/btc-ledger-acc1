// BTC Ledger trading bot — fresh implementation from the competition rules.
// Strategy: per-asset trend following on log closes (fast/slow moving-average
// crossover), volatility-scaled entries, per-position stops, and a portfolio
// drawdown brake. Deterministic: no clock, no randomness, no environment reads.
// Money is tracked in exact integers (BigInt, pBTC); signals use plain floats
// computed only from the candles seen so far, so two runs decide identically.

import * as readline from "node:readline";

const SCALE = 1000000000000n; // 1e12 pBTC per BTC, and 1e12 units per whole unit
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000
const FEE_DEN = 10000n;

const FAST_LEN = 8; // fast moving average, in 15-minute closes (2 hours)
const SLOW_LEN = 32; // slow moving average (8 hours)
const VOL_LEN = 24; // volatility window
const ENTRY_GAP = 0.001; // log points fast must sit above slow to enter
const EXIT_GAP = -0.01; // log points fast must sit below slow to exit (deep break only)
const STOP_LOSS = 0.06; // sell if close falls 6% below entry fill
const TRAIL_STOP = 0.06; // sell if close falls 6% below peak close since entry
const BRAKE_DD_NUM = 960n; // portfolio brake: exit all if equity < 96% of peak
const BRAKE_DD_DEN = 1000n;
const BRAKE_COOLDOWN = 16; // steps with no new entries after a brake
const SELL_COOLDOWN = 4; // steps before re-buying an asset just sold
const BASE_SIZE = 0.35; // base fraction of total holdings per entry
const SIZE_MIN_PCT = 25;
const SIZE_MAX_PCT = 50;
const VOL_REF = 0.0035; // reference 15-minute volatility for sizing
const NO_ENTRY_AFTER = 278; // per-asset closes; orders on the last steps cannot fill
const FALLBACK_STEP = 200; // if no trade has filled by here, force a small probe trade

interface PendingBuy {
  spend: bigint;
}

interface PendingSell {
  qty: bigint;
}

interface AssetState {
  logCloses: number[];
  lastClose: bigint;
  posQty: bigint;
  entryOpen: bigint;
  peakClose: bigint;
  pendingBuy: PendingBuy | null;
  pendingSell: PendingSell | null;
  cooldownUntil: number;
}

function newAsset(): AssetState {
  return {
    logCloses: [],
    lastClose: 0n,
    posQty: 0n,
    entryOpen: 0n,
    peakClose: 0n,
    pendingBuy: null,
    pendingSell: null,
    cooldownUntil: 0,
  };
}

// floor(q * p / 1e12): value of a quantity at a price, both exact integers.
function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / SCALE;
}

const assets = new Map<string, AssetState>();
let balance = 1000000000000n; // start: 1 BTC in pBTC
let peakEquity = balance;
let brakeUntil = 0;
let brakeSelling = false; // set when the brake fires; stays on until flat
let hasTraded = false;

function getAsset(name: string): AssetState {
  let s = assets.get(name);
  if (!s) {
    s = newAsset();
    assets.set(name, s);
  }
  return s;
}

function totalHoldings(): bigint {
  let e = balance;
  for (const s of assets.values()) {
    if (s.posQty > 0n && s.lastClose > 0n) {
      e += valueOf(s.posQty, s.lastClose);
    }
  }
  return e;
}

function pendingSpend(): bigint {
  let spend = 0n;
  for (const s of assets.values()) {
    if (s.pendingBuy) spend += s.pendingBuy.spend;
  }
  return spend;
}

function meanLast(xs: number[], n: number): number {
  const start = Math.max(0, xs.length - n);
  let sum = 0;
  for (let i = start; i < xs.length; i++) sum += xs[i];
  return sum / (xs.length - start);
}

function realizedVol(xs: number[]): number {
  // RMS of log returns over the last VOL_LEN closes.
  if (xs.length < VOL_LEN + 1) return VOL_REF;
  let sum = 0;
  for (let i = xs.length - VOL_LEN; i < xs.length; i++) {
    const r = xs[i] - xs[i - 1];
    sum += r * r;
  }
  return Math.sqrt(sum / VOL_LEN);
}

function decide(line: {
  asset: string;
  open: string;
  close: string;
}): { action: string; pct?: number } {
  const asset = line.asset;
  const st = getAsset(asset);
  const open = BigInt(line.open);
  const close = BigInt(line.close);
  const step = st.logCloses.length + 1; // 1-based count for this asset

  // 1. Settle anything decided on the previous step: it fills at this open.
  if (st.pendingBuy) {
    const spend = st.pendingBuy.spend;
    const qty = ((spend * FEE_NUM) / FEE_DEN) * SCALE / open;
    st.pendingBuy = null;
    if (qty > 0n) {
      balance -= spend;
      st.posQty += qty;
      st.entryOpen = open;
      st.peakClose = open;
      hasTraded = true;
    }
    // qty floored to 0: the buy is rejected and takes no BTC.
  }
  if (st.pendingSell) {
    const qty = st.pendingSell.qty;
    st.pendingSell = null;
    if (qty > 0n && st.posQty > 0n) {
      const sold = qty > st.posQty ? st.posQty : qty;
      const proceeds = (valueOf(sold, open) * FEE_NUM) / FEE_DEN;
      balance += proceeds;
      st.posQty -= sold;
      if (st.posQty === 0n) {
        st.entryOpen = 0n;
        st.peakClose = 0n;
      }
      hasTraded = true;
    }
  }

  // 2. Record this close.
  st.lastClose = close;
  st.logCloses.push(Math.log(Number(close)));
  if (st.posQty > 0n && close > st.peakClose) st.peakClose = close;

  const e = totalHoldings();
  if (e > peakEquity) peakEquity = e;

  // 3. Portfolio drawdown brake: cut everything, then pause entries.
  // Clear the brake-selling flag once the book is flat again.
  if (brakeSelling) {
    let anyPosition = false;
    for (const s of assets.values()) {
      if (s.posQty > 0n) {
        anyPosition = true;
        break;
      }
    }
    if (!anyPosition) brakeSelling = false;
  }
  if (!brakeSelling) {
    let exposed = false;
    for (const s of assets.values()) {
      if (s.posQty > 0n) {
        exposed = true;
        break;
      }
    }
    if (exposed && e * BRAKE_DD_DEN < peakEquity * BRAKE_DD_NUM) {
      peakEquity = e; // measure the next drawdown from post-exit equity
      brakeUntil = step + BRAKE_COOLDOWN;
      brakeSelling = true;
    }
  }

  const logCloses = st.logCloses;
  const n = logCloses.length;

  // 4. Exits for a held position.
  if (st.posQty > 0n) {
    const logClose = logCloses[n - 1];
    const entryLog = Math.log(Number(st.entryOpen));
    const peakLog = Math.log(Number(st.peakClose));
    let exit = false;
    if (brakeSelling) exit = true; // portfolio brake: cut everything
    else if (logClose < entryLog + Math.log(1 - STOP_LOSS)) exit = true; // hard stop
    else if (logClose < peakLog + Math.log(1 - TRAIL_STOP)) exit = true; // trailing stop
    else if (n >= SLOW_LEN) {
      const fast = meanLast(logCloses, FAST_LEN);
      const slow = meanLast(logCloses, SLOW_LEN);
      if (fast - slow < EXIT_GAP) exit = true; // trend broken
    }
    if (exit && !st.pendingSell) {
      st.pendingSell = { qty: st.posQty };
      st.cooldownUntil = step + SELL_COOLDOWN;
      return { action: "sell", pct: 100 };
    }
    return { action: "hold" };
  }

  // 5. Entries (flat position).
  if (n < SLOW_LEN) return { action: "hold" }; // warm-up: no slow average yet
  if (step > NO_ENTRY_AFTER) return { action: "hold" }; // too late to fill usefully
  if (step <= brakeUntil) return { action: "hold" };
  if (step <= st.cooldownUntil) return { action: "hold" };

  const fast = meanLast(logCloses, FAST_LEN);
  const slow = meanLast(logCloses, SLOW_LEN);
  const logClose = logCloses[n - 1];
  const ret8 = logClose - logCloses[n - FAST_LEN];

  let wantBuy = false;
  if (fast - slow > ENTRY_GAP && logClose > slow && ret8 > 0) {
    wantBuy = true;
  }

  // Fallback: never finish with zero filled trades. After step 200, if nothing
  // has traded yet, take a minimum-size probe in the strongest asset so far.
  if (!wantBuy && !hasTraded && step >= FALLBACK_STEP) {
    let bestAsset = asset;
    let bestRet = -Infinity;
    for (const [name, s] of assets) {
      if (s.logCloses.length >= SLOW_LEN) {
        const r =
          s.logCloses[s.logCloses.length - 1] -
          s.logCloses[s.logCloses.length - SLOW_LEN];
        if (r > bestRet) {
          bestRet = r;
          bestAsset = name;
        }
      }
    }
    if (bestAsset === asset) wantBuy = true; // probe: least-bad asset, min size
  }

  if (!wantBuy) return { action: "hold" };

  // Volatility-scaled size: quiet markets take more, wild markets take less.
  const vol = realizedVol(logCloses);
  let size = BASE_SIZE * Math.min(1.3, Math.max(0.7, VOL_REF / Math.max(vol, 0.0005)));
  if (!hasTraded && step >= FALLBACK_STEP && !(fast - slow > ENTRY_GAP)) {
    size = 0.2; // probe trade: minimum size
  }
  let pct = Math.round(size * 100);
  if (pct < SIZE_MIN_PCT) pct = SIZE_MIN_PCT;
  if (pct > SIZE_MAX_PCT) pct = SIZE_MAX_PCT;

  const spend = (e * BigInt(pct)) / 100n;
  const available = balance - pendingSpend();
  if (spend <= 0n || spend > available) return { action: "hold" };

  st.pendingBuy = { spend };
  return { action: "buy", pct };
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const raw of rl) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      process.stdout.write('{"action":"hold"}\n');
      continue;
    }
    let line: { asset: string; open: string; close: string };
    try {
      line = JSON.parse(trimmed);
    } catch {
      process.stdout.write('{"action":"hold"}\n');
      continue;
    }
    if (
      typeof line.asset !== "string" ||
      typeof line.open !== "string" ||
      typeof line.close !== "string"
    ) {
      process.stdout.write('{"action":"hold"}\n');
      continue;
    }
    const decision = decide(line);
    if (decision.action === "hold") {
      process.stdout.write('{"action":"hold"}\n');
    } else {
      process.stdout.write(
        `{"action":"${decision.action}","pct":${decision.pct}}\n`,
      );
    }
  }
}

main();
