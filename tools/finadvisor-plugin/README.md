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
