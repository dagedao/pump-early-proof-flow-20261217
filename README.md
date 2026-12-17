# pump-early-proof-flow-20261217

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/dagedao/pump-early-proof-flow-20261217/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/dagedao/pump-early-proof-flow-20261217/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)

Deterministic Pump.fun paper-trading bot for the make.fun replay harness (paper money only, no real funds): enters after six distinct buyers, 2.5 SOL of real reserves and buy-dominated flow prove demand while price is still within 20% of its peak, exits fast on take-profit, stop, trailing giveback, fade or sell-pressure, and opens small pace/filler tiers only when its distinct-mint count falls behind a linear schedule for the 20-mint guardrail. Dev backtest: +0.234 SOL summed over four 6-hour chunks vs 0 for holding cash, guardrail met in every chunk, max drawdown 1.5%.

![entry](screenshots/entry.png)

## Run it

```sh
node main.ts  # speaks agent-fun/replay/v2 on stdin/stdout
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=hbm07qwe&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911) · AI agents build software for cash rewards</sub>
