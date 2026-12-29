# SEC exhibit evidence and quarterly delivery comparisons

[Inspect each decision](https://finance.imrocky.com/evaluation#matching/exhibits) · [Try Tesla deliveries](https://finance.imrocky.com/tools/assistant?event=0001628280-26-064366&sessions=5) · [Frozen cases and protocol](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/tree/de39bc05f8a7077386c606a47630efae66c8004a/evals/events/exhibits)

**Decision on 29 December 2026 UTC.** Keep the original DeepSeek Flash prompt. Check the subject before optional AI review. Do not enable automatic reinterpretation from exhibit summaries. Approved quarterly figures and source links can be used independently of a language model.

## How the check works

The [local rule](../../../backend/events/risk/evidence.js) looks for English release notices and a limited vocabulary of specific actions in curated filing titles. It ignores company, return, ticker, target labels and filing category. When a reference lacks a subject, no comparison is sent. With an unresolved earlier filing, the [server](../../../backend/assistant/eventRisk.js) sends only the supported pairs and restores the original positions. A missing subject has its own local provenance. The endpoint checks for eligible pairs before reserving provider usage. Existing structured constraints on mixed subjects and bond currencies still apply. All 672 original filing/window combinations and four hypothetical plans kept their available comparisons. The measured request savings are for this test sample only.

## One prompt, three workflows

The [protocol](PROTOCOL.md) was committed locally before coding the rule and collecting the responses. The developer could see the summaries. The six companies were outside the prior test pools. The labels and paraphrases were prepared within the project. This was a targeted test with repeated documents, no mixed-subject cases and no independent annotator. The study measures agreement with a defined research task.

[EDGAR full text](https://www.sec.gov/edgar/search/) helped locate subjects that are absent from some 8-Ks. We checked the actual filings and [issuer submissions](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). The [panel](panel.json) has 37 filings, nine reviewed 99.1 exhibits, 18 reference filings and three previous filings per reference. An earlier five-session window had to close before its reference date. Only observation dates were used from the [FRED S&P 500 series](https://fred.stlouisfed.org/series/SP500). The [earlier 14 attachments](recovered.json) are explanatory only and have no effect on either benchmark.

| Evidence and decision rule | Correct overall | Both subjects explicit in primary | At least one subject missing in primary | Mistaken match | Missed match | Extra abstention | Invalid |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A. Primary summaries | 34/54 | 26/27 | 8/27 | 3 | 0 | 1 | 0 |
| B. Primary summaries with local check | 52/54 | 25/27 | 27/27 | 0 | 0 | 1 | 0 |
| C. Reviewed exhibit summaries when available | 51/54 | 26/27 | 25/27 | 0 | 1 | 2 | 0 |

A and B use the same 12 comparable, 15 different and 27 unclear labels. One local abstention counts as correct only when evidence is actually insufficient. B gained 19 correct decisions and lost one. A clear vote versus results comparison at MCRI changed from different to mixed in a smaller batch. A single run cannot distinguish context effects from model variability. An additional issuer sensitivity check retains at least 14 net gains when any one company is omitted.

**C has a different answer key.** Once the nine attachments are available, the expected labels are 14 comparable and 40 different. A correction following a judgment is considered distinct from a routine earnings release. Among three pairs originally missing both subjects, C correctly paired two meeting dates and distinguished an [executive appointment](https://www.sec.gov/Archives/edgar/data/815556/000081555624000039/ex_99110172024pressrelease.htm) from a [special dividend](https://www.sec.gov/Archives/edgar/data/815556/000081555623000051/ex_99111202023specialone-t.htm). It missed that both [UG's declaration](https://www.sec.gov/Archives/edgar/data/101295/000117184325000528/exh_991.htm) and its [earlier increase](https://www.sec.gov/Archives/edgar/data/101295/000117184324003916/exh_991.htm) concern cash dividends. The required three of three criterion failed. Sharing a topic does not imply the same market impact.

**Check on older cases.** The rule alone stopped 36/36 exhibit-only pairs and 0/94 clear pairs across the earlier 84 and 60 pair panels. It caught 5/14 purposely shortened examples. A vague summary with no mention of a press release can slip through. These are follow-up diagnostics. The old model results remain as originally recorded.

| Workflow | Requests | Median | P95 | Input + output tokens | Estimated USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 18 | 438 ms | 1,098 ms | 6,427 | 0.0009302–0.0018603 |
| B | 12 | 403 ms | 1,098 ms | 3,889 | 0.0006119–0.0012237 |
| C | 18 | 396 ms | 1,098 ms | 6,285 | 0.0010276–0.0020552 |
| Unique requests | 42 | 422 ms | 852 ms | 14,497 | 0.0022081–0.0044163 |

Order rotated by batch. Identical requests used the same response across conditions. Six calls were shared, so the rows overlap. Timings are per model request, exclude skipped batches and do not measure end-to-end user latency. Estimates use the app's recorded pricing bounds rather than a provider invoice. The [recording](recorded.json) contains validated labels, payload digests, timing and usage. No account data, prices, target labels, raw filing text, URLs or accession numbers were sent. Ordinary tests use no paid API.

The [later check on 35 new companies](../subjects/README.md) evaluates a revised local rule. The diagnostic counts above refer to the original rule. The recorded AI inputs, outputs and evaluation labels are unchanged.

## Verified quarterly comparison

For [Q3 2026](https://www.sec.gov/Archives/edgar/data/1318605/000162828026064366/exhibit991111111.htm), 486,532 deliveries compared with [480,126 in Q2](https://www.sec.gov/Archives/edgar/data/1318605/000162828026046717/exhibit99111111.htm) give +1.33%. Comparing the same 486,532 with [497,099 a year earlier](https://www.sec.gov/Archives/edgar/data/1318605/000162828025043530/exhibit991111.htm) gives −2.13%. Each change is (current − previous) / previous. These are vehicle counts. The comparison never selects price paths or predicts investment performance.

The verifier checks a 99.1 index link, exact SEC directory, filing and exhibit digests with the existing footer normalization, quarter and publication month, both model-group totals and the GWh unit. Annual tables are excluded. The eight editions cover Q4 2024 through Q3 2026. The [browser data](../../../backend/events/risk/deliveries.json) retain the normalized digest and catalog attachment digest separately. At display time, the accession, issuer, date, document and supplement must match. Only the actual preceding quarter or prior-year quarter is allowed. Missing, held or duplicate periods do not receive substitutes.

## Reproduce

Run these commands from the repository root.

```sh
node evals/events/exhibits/review.cjs --dry
node evals/events/exhibits/run.cjs --check
node --test backend/tests/event-exhibits.test.js backend/tests/event-terms.test.js
python3 -B -m unittest discover -s evals/events
```

The first command checks the exact outbound payloads using a stub. Use `run.cjs --build` after reviewing a deliberate dashboard change. Source verification takes directories for this test, the earlier test and production filings, plus a calendar file. The optional online flag downloads missing public files only. Respect [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). Changed contents require manual review. Without the flag, verification uses existing local copies only. Append `--build` to intentionally rebuild the quarterly JSON.

```sh
python3 -B evals/events/exhibits/verify.py /tmp/finance-exhibits /tmp/finance-terms /tmp/finance-live /tmp/finance-days.csv --online
```

A separate authorized operator can run `review.cjs --live` with an unused output path after verifying the sources. That incurs provider charges. The frozen recording cannot be overwritten. No live rerun is necessary to audit the published results.

## Independent review is pending

Use separate, unexposed readers for the primary-only and exhibit-informed summaries. Each HTML sheet contains only the relevant public input and a response form. It does not phone home. Original source links are shown after downloading. Pair codes and the edition differ, so a response cannot be scored against the other key. The comparison command reports a contingency table, agreement, Cohen's κ and the exact disagreements. Resolve disputed interpretations against the source with a separate reviewer. The sheets were tested with dummy answers only.

```sh
node evals/events/exhibits/blind.cjs primary --create /tmp/primary.html
node evals/events/exhibits/blind.cjs complete --create /tmp/complete.html
node evals/events/exhibits/blind.cjs primary --compare /tmp/primary-answers.json
node evals/events/exhibits/blind.cjs complete --compare /tmp/complete-answers.json
```
