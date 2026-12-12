---
name: portfolio-scenario-comparison
description: Test a single-stock price drop on the public FinAdvisor example or compare its 50% and 35% holding-cap strategies. Use for hypothetical shocks and historical cap trade-offs.
---

Use `simulate_example_shock` for an explicit ticker and a drop magnitude in percent. For “down 10%” pass 10. Clarify missing or conflicting parameters. Report the original portfolio weight, the direct change and the fixed-other-prices assumption.

Use `compare_example_caps` only for the packaged 50% and 35% alternatives. Compare growth, drawdown and turnover over the same evaluation window. Cite both receipt IDs. Describe which metrics improved and which worsened. For other caps or portfolios, direct the user to Portfolio Analysis to preview with their own inputs.
