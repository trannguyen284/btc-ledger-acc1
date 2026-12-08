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
