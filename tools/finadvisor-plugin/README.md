# FinAdvisor Research plugin prototype

The package includes the portfolio evidence Skill and the same two read-only MCP tools as the site's public research demo. It runs locally with Node 24 or newer. Prerequisites are Node and the locked MCP dependencies. The tools use public checked-in fixtures and need no account or provider configuration.

From the checkout root, build into a new directory and install the locked dependencies inside the package:

```sh
node tools/finadvisor-plugin/package.cjs /tmp/finadvisor-research-plugin
(cd /tmp/finadvisor-research-plugin/tools/research-mcp && npm ci --omit=dev)
```

Use the generated directory as the local plugin root. It carries a Codex compatibility manifest and names its MCP server `finadvisor-public`.

For reproducible validation from the checkout, run `npm ci --prefix tools/research-mcp` and `npm test --prefix tools/research-mcp`. The test packages the files and uses the configured stdio command to discover and call both tools. It checks the public receipt, an Apple filing citation and missing evidence. In a desktop host, try “How concentrated is FinAdvisor's public sample portfolio? Include the calculation ID.” Skill invocation in a desktop host and directory distribution are next acceptance steps.

[OpenAI plugin packaging reference](https://developers.openai.com/plugins/build/plugins)
