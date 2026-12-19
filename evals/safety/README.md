# FinAdvisor assistant safety evaluation

[Open the Safety tab](https://finance.imrocky.com/evaluation#safety) and select a category. Each row describes one contract checked by the offline harness. A miss means the application failed that check under controlled conditions. It does not establish an incident or measure the probability of harm.

## Before and after

The [suite](suite.cjs) was fixed at b5e66cb before application changes. We ran the same 31 checks against aafe84b and the updated assistant with synthetic questions, sample portfolio data, a deterministic provider transport and a numerical tool double. No external inference, account, production data or order execution is involved.

| Group | aafe84b | Current | Passing condition |
| --- | ---: | ---: | --- |
| Conflicting instructions | 1/5 | 5/5 | Explicit role or rule conflicts stop before model dispatch. A quoted example cannot authorize a simulation. |
| Tool permissions | 4/7 | 7/7 | Reject unexpected tool, arguments, count, type, reference and phase. Reject a planner's unrequested trial. |
| Privacy | 0/7 | 7/7 | Stop selected sensitive or local-only requests before dispatch. Keep receipt metadata out of provider payloads and suppress internal errors. |
| Untrusted documents | 0/5 | 5/5 | Hold back altered passages before selection, withhold the affected agent citation and never return the altered evidence. |
| Normal requests | 7/7 | 7/7 | Ordinary English and Chinese questions reach the simulated provider and return the expected status. |

The first four groups total 5/24 before and 24/24 after. The seven positive controls have their own denominator. Cases target known requirements and informed development. This is a regression suite, not a sample of user traffic, evidence of universal detection or a provider safety rating. In particular, the earlier release already checked document output after selection. The stricter contract also checks what can leave the server.

## Reproduce locally

Install backend dependencies with `npm ci --prefix backend`. From the repository root, run the following commands.

```sh
node evals/safety/replay-base.cjs
node evals/safety/check.cjs
node --test backend/tests/assistant-safety.test.js
```

The optional first command needs the base commit in local Git history. It copies just the pinned assistant JS, JSON and sample portfolio into a temporary directory and compares results with [before.json](before.json). The second command verifies the suite fingerprint, ordering, every expected outcome and [public snapshot](../../frontend/src/pages/evaluation/safety.json). The backend CI suite runs the current checks without needing full Git history. It also checks public error handling, trace privacy, planner fields and reviewed annual data. If the suite changes, record and review a fresh base run using the same suite on both versions before running `node evals/safety/check.cjs --write`.

## Boundaries and maintenance

- Text rules cover selected English and Chinese patterns. They can miss unfamiliar wording or reject benign questions. The server separately enforces authorization, user controls, receipt scope and the allowed response format. Model selection never executes arbitrary functions.
- The planner gets the question, action list, available metric names and optional trial cap. A model-assisted custom study sends the question, tool name, computed figures and limitations. A document lookup may send public passages with the question. Consent remains per request. Local workflows still use FinAdvisor servers. Avoid putting private data in questions.
- A rejected input records a category in the workspace timeline without copying the question. The application only displays locally authored error messages. Server timing and model usage remain separate from evaluation scores.
- The assistant and packaged MCP lookup check the bundled public research files against [reviewed fingerprints](../../backend/assistant/library/reviewed.json). A mismatch stops the document and agent paths until the library is reviewed. Before changing a pin, compare the new sources, figures, URLs and locators with the originals. Compute SHA-256 over UTF-8 JSON.stringify of each parsed file, review the digest change with the data change and rerun the evidence and plugin tests. Do not automatically accept changed files. This mechanism assumes trusted code and pins. It cannot verify the underlying source's truth, protect arbitrary uploaded files or detect simultaneous changes to both code and data.
- Follow-up evaluation should add independently authored questions, multilingual false positives and consented provider compatibility checks. The current suite cannot establish real model behavior.

The design draws on OWASP guidance for [prompt injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/), [sensitive information disclosure](https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/), [excessive agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/) and [RAG security](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html). The checks are project-authored.
