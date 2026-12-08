[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/trannguyen284/btc-ledger-acc1/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/trannguyen284/btc-ledger-acc1/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Built for the [BTC Ledger bounty on make.fun](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4).

# BTC Ledger trading bot

A deterministic trend-following bot for the make.fun contest **BTC Ledger:
Trade 3 Assets, Keep the Most BTC**. It starts with 1 BTC of paper money and
trades ETH, SOL and RAY against BTC on 15-minute candles.

## How it works

- `main.ts` — the bot. Node 22, zero dependencies, standard library only.
  Reads one JSON candle per line on stdin, writes exactly one JSON decision
  per line on stdout (`hold`, `buy`/`sell` with a whole-number `pct` 20–100).
- `STRATEGY.md` — how the bot decides, in plain words.

## Strategy (summary)

Per asset, buy when the fast log-price average (8 closes) sits above the slow
average (32 closes) with the close rising; size 25–50% of total holdings,
scaled by recent volatility. Exit on a 6% hard stop, a 6% trailing stop, or a
deep trend break. A 4% portfolio drawdown sells everything and pauses entries
for 16 steps. See `STRATEGY.md` for the full description.

## Run locally

```sh
node main.ts < candles.ndjson
```

## Grade locally (from the contest kit)

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process
```
