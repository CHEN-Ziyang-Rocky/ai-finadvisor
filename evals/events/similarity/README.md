# How does a better shortlist change event research?

**Archived on 28 December 2026.** This screen included an issue by a PepsiCo financing subsidiary. Dropping it alone restores the floating-presence top-three count from 32/33 to 33/33. See the [issuer correction, new terms benchmark and separate AI extension](../terms/README.md). The numbers below preserve the original experiment.

[Run the archived comparison](https://finance.imrocky.com/evaluation#matching/retrieval) · [Frozen protocol](PROTOCOL.md) · [Original seven-issuer benchmark](../continuous/README.md)

## Deployment decision · 27 December 2026 UTC

**Use denomination-aware retrieval. Keep the original DeepSeek instruction.** A user can compare [Amazon dollar notes](https://finance.imrocky.com/tools/assistant?event=0001104659-26-082293&sessions=5) or [Alphabet euro notes](https://finance.imrocky.com/tools/assistant?event=0001193125-26-449835&sessions=5), inspect the filings and export the basis of each rank. The assistant reads a fixed, reviewed library. AI is optional. No new securities were added to the live investment universe by this test.

[The pre-change code](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/tree/ac3a468) and the [external references frozen before implementation and scoring](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/b1f5720c0426b6dc998a52c555d0fa505444240f) are separate commits. External means other companies and accessions. Labels are internal judgments made from public records. There was no independent second annotator, financial institution validation, future-period holdout or user traffic experiment. The cases are clustered by company, sometimes reusing the same filing. No claims of population accuracy, price forecasting or statistical significance follow.

## What went wrong

- [Amazon, July 9](https://www.sec.gov/Archives/edgar/data/1018724/000110465926082293/tm2619352d4_8k.htm) was a dollar issue. A more recent euro notice occupied the one slot allowed for its March round. Ranking before deduplication recovers the [March 13 dollar filing](https://www.sec.gov/Archives/edgar/data/1018724/000110465926027729/tm266670d8_8k.htm).
- [Alphabet, November 5](https://www.sec.gov/Archives/edgar/data/1652044/000119312526449835/d174184d8k.htm) was euro only. Three newer offerings pushed the [May 6, 2025 euro issue](https://www.sec.gov/Archives/edgar/data/1652044/000119312525113864/d859422d8k.htm) past the limit. The earlier issue now ranks ahead of partially overlapping currency sets.

Both positives now rank first at 1, 3, 5 and 20 sessions. At five sessions the original challenge set contained 28 comparable pairs. The original list included 26, the new list includes all 28 and loses none. Of all 84 preselected pairs, 39 previously reached the reviewer and 38 would now reach it. This subset cannot measure the accuracy of all returned candidates. The 580 non-note selections (145 anchors × 4 horizons) are identical to the recency baseline.

## What changed in the app

[Shared matcher](../../../backend/events/risk/match.js) · [23 verified production currency sets](../../../backend/events/risk/denominations.json) · [Model review](../../../backend/assistant/eventRisk.js)

Eligible history still requires the same issuer and reviewed topic, an earlier New York acceptance date and a completed window strictly before that date. A source on hold is unavailable. A funding round counts once and two retained windows cannot share a daily return. A common boundary close is fine. Ranking uses complete currency-set equality, then partial intersection, then other or unverified terms. Newest first breaks ties. Check overlap in both time directions because the preferred filing can be older. Keep three at most. Dates and denomination terms enter selection. Prices, investor weights, outcomes and provider labels cannot reorder the list.

The currency extractor applies only to reviewed issue documents. It reads principal amounts in Items 1.01, 2.03 and 8.01 and skips exhibits, cover metadata and a table of contents. It understands the symbols found in this limited corpus. It cannot classify arbitrary debt filings or validate cash values. New formats, ambiguous currency symbols, redemption and offering legs, and multiple stages require review. A plain dollar sign is interpreted as USD only in this screened US-filer set. A different or unknown currency remains visibly qualified as context. The optional provider sees verified denomination codes in production note summaries. A confident positive cannot clear a verified currency difference or fill missing currency evidence. The two-prompt experiment below measures raw model responses on fixed inputs before any such checks.

## External note retrieval

[SEC submissions](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) supplied metadata. Each row links to a primary EDGAR 8-K. [Notes](notes.json) and [exclusions](excluded.json) cover 335 screened documents from 19 filers. Of 102 qualifying sales from 14 issuers, 49 are evaluation anchors and 53 earlier filings are optional history. [Extracted denominations](extracted.json) matched all 102 preassigned sets. The original seven companies are absent. The [calendar](verification.json) uses 2,025 nonempty [FRED S&P 500](https://fred.stlouisfed.org/series/SP500) observation dates. No prices are used. For pre-open or non-session announcements take the preceding close as the base, otherwise take the same-day close. Require five later session dates.

A hit means at least one relevant candidate by that rank. The primary definition uses the full currency set and debt family. This directly tests a specified lookup rule. The stricter definition additionally checks whether the new notes include a floating-rate tranche. The selector never sees that flag. Neither definition controls all deal economics.

| History and target | Eligible out of 49 | Top one before → after | Top three before → after | MRR@3 before → after |
| --- | ---: | ---: | ---: | ---: |
| From March 2024 · currencies | 23 | 16 → 23 | 22 → 23 | 0.819 → 1.000 |
| From March 2024 · plus rate mix | 19 | 11 → 17 | 17 → 19 | 0.728 → 0.939 |
| Extended · currencies | 36 | 20 → 36 | 30 → 36 | 0.690 → 1.000 |
| Extended · plus rate mix | 33 | 14 → 29 | 24 → 32 | 0.571 → 0.914 |

MRR@3 averages reciprocal rank of the first hit (1, ½, ⅓, or zero). An eligible query must have a possible match before truncation. In extended history 13 of 49 queries have no full-set match, including seven with no prior window. The 36 eligible cases span 11 companies. Six gained a top-three match and none lost one. Only 86 of the 110 slots across **all** searches match the currency criterion, up from 57. A perfect first-result score on the eligible subset does not mean every returned case is comparable. The shorter history has 15 queries without a prior window.

One strict miss remains. [PepsiCo’s July 2024 issue](https://www.sec.gov/Archives/edgar/data/77476/000110465924080566/tm2416937d4_8k.htm) lacked a floating-rate tranche. Its three newest dollar comparators all had one, including [February 2024](https://www.sec.gov/Archives/edgar/data/77476/000110465924024927/tm244508d6_8k.htm). A [July 2022 fixed-rate issue](https://www.sec.gov/Archives/edgar/data/77476/000110465922080534/tm2217639d6_8k.htm) fell outside the list. Keep this failure visible. Test any rate-aware change on a new panel.

## Raw AI comparison

[Review set](review.json) · [Original instruction](v1.txt) · [Candidate](v2.txt) · [Recorded decisions](recorded.json)

The external challenge uses 95 documents from nine issuers, 28 groups and 84 unique same-company pairs. Ten source documents also occur in the external screen. Across both panels 420 distinct 8-Ks from 27 issuers were verified. Do not sum panel scores. A [Costco director resignation with a dividend](https://www.sec.gov/Archives/edgar/data/909832/000090983226000134/cost-20261107.htm) tests combined subjects. A [Verizon exhibit pointer](https://www.sec.gov/Archives/edgar/data/732712/000119312526273410/d15574d8k.htm) illustrates a primary document that omits the underlying subject. Fourteen other comparisons deliberately hide some evidence from otherwise real notices.

Each prompt ran once on each identical batch. We alternated which went first. Both used the configured DeepSeek Flash provider and production serialization and response validation. The reference group topic, issuer, dates and public paraphrases were the only inputs. The operator had no user positions or reference labels in the model payload. No invalid responses and no retries. Each model output is a four-label decision, never a recommendation.

| Metric | Original | Candidate |
| --- | ---: | ---: |
| Exact label | 70/84 | 70/84 |
| Comparable vs all others | 76/84 | 76/84 |
| Comparable identified | 18/20 | 16/20 |
| Different scope identified | 19/19 | 14/19 |
| Mixed subjects identified | 20/23 | 19/23 |
| Unclear identified | 13/22 | 21/22 |
| Unclear · exhibit pointer | 2/8 | 7/8 |
| Unclear · shortened | 11/14 | 14/14 |
| Unnecessary abstentions | 0/62 | 5/62 |
| False matches / missed matches | 6 / 2 | 4 / 4 |
| Calls / median latency / p95 | 28 / 355 ms / 627 ms | 28 / 373 ms / 497 ms |
| Input / output tokens | 9,116 / 431 | 12,168 / 428 |
| Estimated USD at recorded rates | 0.001626–0.003252 | 0.001574–0.003148 |

Eight previously wrong answers improved and eight previously correct answers regressed. The candidate failed the predeclared gate. The original instruction remains active. The estimate uses recorded cache usage and the December 19 rate assumptions. It is not an invoice. The older 81/84 binary result used other cases without unclear labels. It cannot be compared directly with this challenge score.

## How much does one company matter?

These are descriptive checks added after seeing the results. They reuse the frozen rows without another model call or a change to the release gate. Expand **Top-three matches by issuer** or **AI decisions by issuer** in the [dashboard](https://finance.imrocky.com/evaluation#matching). The issuer selector in the evidence section narrows only the displayed pairs.

For each eligible query take 1 if any of the first three candidates meets the specified rule and 0 otherwise. Sum the change in this indicator within each issuer. Subtract each issuer’s contribution in turn from the aggregate change. The smallest remainder shows how much of the improvement survives removal of any one company. This describes dependence on the sample and cannot establish statistical significance.

| Retrieval target | Issuers with eligible searches | Improved | Net change in hits | Smallest net change excluding one issuer |
| --- | ---: | ---: | ---: | ---: |
| Extended · currencies | 11 | 5 | +6 | +4 |
| Extended · plus rate mix | 11 | 6 | +8 | +6 |
| March 2024 onward · currencies | 9 | 1 | +1 | 0 |
| March 2024 onward · plus rate mix | 9 | 2 | +2 | +1 |

For AI review, only Verizon improved in aggregate (6/12 → 10/12). Intel (9/9 → 8/9) and Procter & Gamble (9/9 → 6/9) declined. Six issuers had the same number correct. All eight pairs with a primary document that only points to an exhibit were from Verizon. Excluding Verizon entirely, scores were 64/72 and 60/72. The fourteen controlled omissions span eight other companies. Use new issuers for a future test of naturally incomplete evidence.

## Reproduce offline

From the repository root, with the normal project dependencies installed, run the following commands. The dashboard replays recorded labels. No API key is needed.

```sh
node evals/events/continuous/run.cjs --check
node evals/events/similarity/review.cjs --dry
node evals/events/similarity/run.cjs --check
node --test backend/tests/event-risk.test.js backend/tests/event-similarity.test.js
python3 -B -m unittest discover -s evals/events -p test_similarity.py
```

The checks pin the two frozen label files, excluded rows, prompts, payload hashes, call order and recorded labels. They also verify the selected instruction and the generated [dashboard](../../../frontend/src/pages/evaluation/similarity.json). Regenerate the latter with `node evals/events/similarity/run.cjs --build`. Use [verify.py](verify.py) for a deeper source audit. Paths below are local caches outside Git. With a populated cache omit `--online`. The first online run may need several minutes and stops on a changed document or incomplete submissions coverage. The script verifies the SEC submission pages and primary bodies before checking the generated currency facts. The source cache contains public documents only.

```sh
python3 -B evals/events/similarity/verify.py /tmp/finadvisor-sec-panel /tmp/finadvisor-original-8k /tmp/finadvisor-session-dates.csv --online
```

Only an authorized operator can start a new paid run with `review.cjs --live` and a new output path. There is no web route for this operation. The frozen run and its hashes stay unchanged. Any next candidate needs a new panel, including more issuers with genuine exhibit-only evidence and independent review of disputed labels.
