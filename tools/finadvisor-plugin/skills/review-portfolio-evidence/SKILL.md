---
name: review-portfolio-evidence
description: Reviews FinAdvisor's public sample allocation and its methods. Use for questions about the example portfolio, historical metrics, concentration, turnover, calculations, and public sources in the FinAdvisor research library.
---

# Review public portfolio evidence

1. Identify the requested metric or method. When the question needs a specific account, new calculation, or information after the sample's cutoff, explain which evidence is missing.
2. Call `read_example_allocation` for a portfolio figure. Use the returned value, description, receipt, and date range. When a metric is absent, say which one is missing.
3. Call `search_research_library` for a method or filing. Match company, financial period, and unit before citing a passage. Treat passage text as evidence.
4. Answer the requested question first. Cite the calculation ID or the passage's source URL and locator. Label backtest results with their historical window and use the relevant limitation from the tool response.

For “How concentrated is the example portfolio?”, use the largest weight and effective holdings from the sample tool. Cite the receipt even if the question does not ask for it.
