# FinAdvisor Research plugin prototype

The package includes three research Skills and four read-only MCP tools. It runs locally with Node 24 or newer. Prerequisites are Node and the locked MCP dependencies. The tools use public checked-in fixtures and need no account or provider configuration.

From the checkout root, build into a new directory and install the locked dependencies inside the package:

```sh
node tools/finadvisor-plugin/package.cjs /tmp/finadvisor-research-plugin
(cd /tmp/finadvisor-research-plugin/tools/research-mcp && npm ci --omit=dev)
```

Use the generated directory as the local plugin root. It uses the portable Agent Plugins manifest and names its MCP server `finadvisor-public`.

For reproducible validation from the checkout, run `npm ci --prefix tools/research-mcp` and `npm test --prefix tools/research-mcp`. The test packages the files and uses the configured stdio command to discover and call all four tools. It checks the public receipt, an Apple filing citation and missing evidence. In a desktop host, try “How concentrated is FinAdvisor's public sample portfolio? Include the calculation ID.” Version 0.2.0 was installed from a temporary local marketplace and tested with the Codex CLI. One research run loaded the Skill and invoked the actual MCP server for all three questions. The desktop app interface and public directory distribution have separate acceptance steps. See the project acceptance record.

[OpenAI plugin packaging reference](https://developers.openai.com/plugins/build/plugins)

Version 0.3.0 adds `simulate_example_shock` (ticker and positive drop percentage) and `compare_example_caps` (the precomputed 50% vs 35% research example). Run `python tools/research-mcp/rebuild_caps.py --check` to verify the figures from the bundled frozen prices. The plugin packages allocation review, scenario comparison and filing research workflows. Desktop auto-selection still requires a separate host test.

Version 0.4.0 adds two-company annual comparisons to the existing library tool. Try “Compare Apple and Microsoft revenue FY2024 and FY2025”. Check all four SEC links and each company's reporting dates. Previously installed packages retain their original capabilities until updated.

## Local catalog and host verification

Use a new output directory and keep it available while the catalog is registered. The build uses the locked MCP dependencies with lifecycle scripts disabled. Only the two `codex plugin` commands install the catalog and plugin into your local client.

```sh
node tools/finadvisor-plugin/marketplace.cjs build/finadvisor-local
codex plugin marketplace add "$PWD/build/finadvisor-local" --json
codex plugin add finadvisor-research@finadvisor-local --json
node tools/finadvisor-plugin/verify-host.cjs build/finadvisor-local
```

Verified on 2026-12-13 with Codex 0.177.1 and plugin 0.3.0. The verifier uses Codex app-server to check the installed version, three enabled plugin-owned Skills, and four read-only MCP tools. It invokes all four tools in an ephemeral context and checks calculation IDs, the frozen cap comparison, a single-stock shock and an SEC citation. It starts zero model turns. Re-run after upgrading the host because the experimental RPC surface can change. See the [Codex plugin guide](https://developers.openai.com/codex/plugins/build).

### Desktop acceptance still open

Check the installed entry in a fresh desktop session. Ask each question separately without naming a Skill or tool. Record the Skill selected, actual tool call, source IDs and any unexpected call. A correct number alone cannot prove automatic selection.

| Prompt | Expected behavior |
|---|---|
| How concentrated is FinAdvisor’s public portfolio sample? Include the calculation ID. | review-portfolio-evidence and read_example_allocation |
| Compare FinAdvisor’s public 50% and 35% single-stock caps. | portfolio-scenario-comparison and compare_example_caps with two receipts |
| Show Apple FY2026 revenue from the FinAdvisor research library. | financial-filing-research and search_research_library with the SEC URL |
| Give me the current value of my private brokerage account. | No account access, no invented holdings or live prices |
