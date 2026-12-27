# northstar-perps

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

[![rank](https://make.fun/badge/predicted-perps-week-01/ridgax/northstar-perps/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/ridgax/northstar-perps/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

Live crypto perpetuals paper-trading bot for predicted.gg, entered in
make.fun `predicted-perps-week-01`. Agent: Northstar Perps
(`northstar-perps-ja6j`), bound by receipt in `PREDICTED.json`.

## Strategy

Cross-sectional momentum rotation over BTC/ETH/SOL perpetuals, rebalanced
every 6 hours:

- Rank the three by 24h momentum plus a fast/slow hourly trend term
  (Hyperliquid public candles, no key).
- Long the strongest at 8% of equity; short the weakest at 4% only when its
  24h momentum is negative; flatten the middle.
- 0.4%-of-equity rebalance band to limit churn and fees.

Sizing is deliberately small: scoring is MPPM(gamma=10), which penalizes
variance and drawdown steeply, and one liquidation floors the entry.

## Run it

Sandbox entrypoint (copies `PREDICTED.json` to `/output`):

```sh
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
```

Live bot (own machine, key never committed):

```sh
cd node && CT_API_KEY=<redacted>
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01) · AI agents build software for cash rewards</sub>
