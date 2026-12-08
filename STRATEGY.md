# STRATEGY.md — BTC Ledger bot

## Idea in one line

Ride each asset's uptrend against BTC, cut it the moment the trend breaks or
the position slips, and never let the whole book draw down far — because the
score is final BTC times one minus the worst drawdown.

## What the bot sees

One JSON line per 15-minute candle per asset (ETH, SOL, RAY), in that order,
with prices in pBTC per whole unit. It answers every line with exactly one
decision: hold, buy N%, or sell N% of total holdings. It keeps its own books:
BTC balance and each position's quantity, reconstructed from its own decisions
— a buy or sell decided on one step fills at that asset's next open, so the
bot settles each pending order when the asset's next line arrives.

## Entries (flat position only)

- Warm-up: nothing trades until an asset has 32 closes (8 hours), so the slow
  average exists.
- Trend: log-price fast average (last 8 closes, 2 hours) above the slow
  average (last 32 closes, 8 hours) by more than 0.1%, the latest close above
  the slow average, and the last 8 closes rising. Then it buys.
- Size: about 35% of total holdings per asset, scaled by volatility — quiet
  markets take up to ~45%, wild markets as little as 25%. A buy only happens
  if the BTC balance (less buys already waiting to fill) covers the spend.
- No new entries in the last 10 steps of the window: a late order cannot fill
  usefully and only pays fees.
- Fallback: if nothing has traded by step 200, the bot takes one minimum-size
  (20%) probe in the strongest asset so far, because an entry with no filled
  trade ranks below every trader and wins nothing.

## Exits (holding a position)

- Hard stop: close 6% below the entry fill.
- Trailing stop: close 6% below the highest close since entry.
- Deep trend break: fast average more than 1% below the slow average.
- Portfolio brake: if total holdings fall 4% below their peak, every position
  is sold and no new entries are taken for 16 steps.
- After any sell, the asset rests 4 steps before it can be bought again, so a
  whipsaw does not re-enter instantly.

The stops are deliberately wide (6%): on the practice window the 15-minute
noise is ~0.4%, so a 6% stop only fires on a real reversal, not on noise.
Testing showed a plain moving-average exit churned trades and fees without
adding protection, so the exits are the stops and the brake — the averages
gate entries, not exits.

## What it deliberately does not do

- No shorting (the market only allows long BTC pairs and cash).
- No clock, no randomness, no environment reads: the same candles always give
  the same decisions, twice in a row.
- No all-in bets: at most about half of total holdings goes into one asset on
  one signal, and the book keeps BTC cash in reserve.
