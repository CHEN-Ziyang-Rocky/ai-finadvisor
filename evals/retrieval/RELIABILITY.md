# English evidence checks and assistant telemetry

Open the [evaluation dashboard](https://finance.imrocky.com/evaluation). Search for “UK revenue”, expand the Amazon example and compare the old citation with the required refusal. Then open [My runs](https://finance.imrocky.com/evaluation#runs) and choose **Run agent example** for a read-only workflow trace.

## Reproduction

Install the pinned backend dependencies with `npm ci --prefix backend`. Run from the repository root.

```sh
node evals/retrieval/reliability.cjs
node --test backend/tests/observability.test.js
```

The first command checks the compiled [public snapshot](../../frontend/src/pages/evaluation/benchmark.json) for drift. Use `--write` only when deliberately updating it. Review per-case changes before committing. The backend CI suite also requires full coverage of the accepted regression set and checks the archived input hashes. Neither command calls an external model.

## What the numbers measure

The unit of evaluation is an English question submitted to the assistant document workflow. The benchmark does not evaluate the separate browser full-text section ranking, personalized portfolio answers or model-generated explanations in general.

* The [baseline](english-before.json) records returned IDs from d370770, frozen in 5e57d06. The 89 examples include 65 English entries from the citation, Costco, quarterly and Apple quarterly suites plus [24 authored boundary cases](english-boundaries.json). There are 31 answerable questions and 58 requiring a refusal.
* Exact match requires the complete expected set, order independent, without extras or duplicates. Empty expected sets require no evidence. Citation precision divides the number of correct IDs by all returned IDs across questions. Recall divides it by all required IDs. The unsupported-answer count is the number of negative cases that received any citation. It is a limited proxy for hallucinations.
* The pre-guard workflow scored 76/89 exact, precision 47/61, recall 47/47 and 45/58 correct refusals. Current replay scores 89/89, 47/47, 47/47 and 58/58 respectively. Matching a genuine citation to the wrong scope was a common error.
* We authored [16 additional probes](english-probes.json) after commit 2c8d731. The [first pass](english-probes-first.json) scored 15/16, declining a valid Apple question using “book in revenue”. Adding reporting verbs raised regression replay to 16/16. All questions are now development data. These counts cannot establish accuracy on independent users.
* The English issuer guard can decline legitimate unfamiliar wording. Two-year company pairs use a dedicated grammar. Source verification checks locally pinned identities, full records, filing excerpt hashes and links. Annual comparisons are recomputed using the same calculator. The 13 injected faults are separate from question scores. Consistent errors in the source or calculator can survive. No live URL accessibility or open-ended semantic entailment is claimed.

## Tracing and model cost

The archived DeepSeek figures use English rows from four [historical evaluation files](../../docs/evals) dated December 6–8, 2026 UTC. Of 65 rows, 25 involved a model call. Only those runs contribute to historical median and p95 times, using nearest rank. This is a retrospective sample, separate from current server performance.

For assistant tasks, document searches and agent runs, the API returns an opaque trace ID, server checkpoints, HTTP and application outcome, and model usage. Elapsed time starts at the assistant handler and ends before response serialization. The dashboard measures recent requests with a resolved workspace, including failures. It excludes authentication, browser time and calls rejected before workspace identification. A stopped agent can return HTTP 200. Step times are differences between checkpoints.

GET `/api/assistant/observability` reads only the authenticated account. The demo equivalent uses the guest session. Traces omit free text, holdings, credentials, receipt IDs and model responses. Each process keeps up to 30 traces per workspace in up to 500 workspaces, filters traces older than one hour on access, and forgets them on restart. Signed-in daily usage comes separately from existing UTC reservations. Missing ledger data is unavailable. No new tables or external tracing service are required.

The [pricing snapshot](https://api-docs.deepseek.com/quick_start/pricing/) dated 2026-12-19 uses USD per million tokens. Flash off-peak rates for cache hits, misses and output are 0.003, 0.15 and 0.60 respectively. V4 Pro rates are 0.022, 0.66 and 1.98. Peak prices double each rate. The estimate bounds both periods and uses all-hit to all-miss when the split is missing. It excludes unknown models, incomplete counters and pending calls, flagging partial totals. The archived 5,294 input and 500 output tokens would cost roughly $0.000316–$0.002188 at these rates. Consult the provider invoice for actual charges. Update the rate table, snapshot date, tests and public report together if prices change.
