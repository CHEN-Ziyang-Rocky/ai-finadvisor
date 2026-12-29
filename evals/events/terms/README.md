# Bond comparison and missing evidence

The [next study](../exhibits/README.md) links all 14 missing exhibits and tests a local check on six other issuers. This study's primary-only inputs, predictions and scores remain unchanged.

[Inspect bond rankings](https://finance.imrocky.com/evaluation#matching/terms) · [Inspect the AI decisions](https://finance.imrocky.com/evaluation#matching/evidence) · [Frozen protocol and reference commit](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/tree/7e427f90ca67f7b678624152ce4d872792610d1c/evals/events/terms) · [Earlier study](../similarity/README.md)

**28 December 2026. Use order C for note offerings. Keep the existing DeepSeek instruction.** The server and browser use the same [matcher](../../../backend/events/risk/match.js). The ranking uses only reviewed filing facts and eligibility dates. Provider text, price moves and portfolio weights cannot reorder history. The model assesses the broad subject of a disclosure. Always check the actual terms, even when it labels a pair comparable.

## An issuer correction changed a reported miss

The earlier [102-issue screen](../similarity/notes.json) grouped [February 2024 notes](https://www.sec.gov/Archives/edgar/data/77476/000110465924024927/tm244508d6_8k.htm) with direct borrowings by PepsiCo. The borrower was a Singapore financing subsidiary. PepsiCo guaranteed the notes. The original screen is still replayable in [Find past events](https://finance.imrocky.com/evaluation#matching/retrieval). The corrected study drops that one issue from all three orders. No live stock was removed.

For the [July 2024 parent offering](https://www.sec.gov/Archives/edgar/data/77476/000110465924080566/tm2416937d4_8k.htm), the earlier top three all included floating interest. Cleaning the issuer alone moved [this fixed-rate issue](https://www.sec.gov/Archives/edgar/data/77476/000110465922080534/tm2217639d6_8k.htm) into third place. That restores 32/33 to 33/33 on the floating-presence check, **before** the new ranker. Order C now puts [a 2022 parent offering with a 2052 maturity](https://www.sec.gov/Archives/edgar/data/77476/000110465922080528/tm2217577d5_8k.htm) first. The archive groups both July 18 filings in one financing episode. This is a change in which filing represents the episode.

## Data, selection and limits

[SEC submissions](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) and [EDGAR full-text search](https://www.sec.gov/edgar/search/) provided the source leads. Each record carries the issuer, accession, New York acceptance time, filing date, item codes, official URL and normalized body digest. We use nonempty [FRED SP500 observation dates](https://fred.stlouisfed.org/series/SP500) through December 23, 2026 for the session calendar only. We publish no price series in this evaluation.

- [New issues](notes.json) and [original exclusions](exclusions.json) were frozen with the [design](PROTOCOL.md), [corrected reference facts](original.json), [live note facts](../../../backend/events/risk/terms.json) and [AI examples](fresh.json) before implementing or scoring alternatives. This is a local Git ordering record, not a third-party preregistration.
- **Coverage correction after scoring.** The current submissions pages of AEP, LLY and SO did not reach the planned start. Checking the earlier SEC archive pages added [three exclusions](archive-exclusions.json) to the 374 initially screened filings. Lilly reported a [redemption](https://www.sec.gov/Archives/edgar/data/59478/000119312522022446/d275834d8k.htm), an [offering that had yet to close](https://www.sec.gov/Archives/edgar/data/59478/000119312521270093/d129207d8k.htm) and a [subpoena](https://www.sec.gov/Archives/edgar/data/59478/000119312521174261/d175510d8k.htm). All 93 retained issues, 40 queries, both prompts and all scores remain unchanged. The verifier now checks archived pages for the new screen.
- Final screen of 377 8-Ks from 19 new companies → 93 qualifying offerings from 13 → 40 queries from 11 companies filed since March 2024. The other 53 provide earlier history. Another 60 filings from ten further companies provide the AI panel. All 437 new documents are distinct. No new ticker is in the previous panels or the live seven.
- Admission and per-filing features are in-project annotations. Text checks cover evidence of maturity, rate type and disclosed tier. A reviewer still needs to identify the actual issuer, completed sale, new tranches and priority. Neither these checks nor a matching digest prove economic equivalence. The same source facts help define the tests and ranking. Results measure rule compliance on selected issuers. They do not measure trading performance, general model accuracy, independent human agreement or a future holdout.

## The three orders

Hold issuer, reviewed subject, five-session eligibility, episode and non-overlap rules constant. An earlier return window must end strictly before the query date. Exclude held disclosures, rank, then keep at most three eligible episodes with non-overlapping windows. The same constraints apply even when the highest-ranked candidate is old.

| Order | What changes when currencies match exactly |
| --- | --- |
| A | Keep newest first. All orders prefer exact currency sets over partial overlap, then other or unverified currency sets. |
| B | Move confirmed priority conflicts down, then prefer matching rate structure, then confirmed equal priority. Newest breaks ties. |
| C | After B's terms and before recency, minimize the absolute difference between the longest original terms. |

Approximate term = latest new maturity year − issue year. It does not measure duration or remaining life. Interest types are fixed, fixed with a fixed reset, or any floating tranche including fixed-to-floating. A mixed senior and subordinated issue differs from a senior-only issue. Unknown tier provides no confirmation or conflict. **9 of 23 live issues** lack a confirmed priority. The [Alphabet example](https://finance.imrocky.com/tools/assistant?event=0001193125-26-449835&sessions=5) illustrates an exact currency match with different interest structures.

## Retrieval results

A hit requires at least one qualifying issue in the specified positions. Denominators include only queries with at least one qualifying earlier disclosure in the pool. The tighter check requires identical currency sets, the same presence of floating interest, no known priority conflict and a longest-term gap of at most five years. The 2026, financial and other views are overlapping breakdowns of the new panel. Do not add the rows.

| Screen and test | Eligible / queries | First A | First B | First C | Top three A | Top three B | Top three C |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Corrected · currencies | 36/49 | 36 | 36 | 36 | 36 | 36 | 36 |
| Corrected · also floating | 33/49 | 29 | 33 | 33 | 33 | 33 | 33 |
| Corrected · tighter | 26/49 | 16 | 18 | 26 | 23 | 25 | 26 |
| New · currencies | 37/40 | 37 | 37 | 37 | 37 | 37 | 37 |
| New · also floating | 35/40 | 35 | 35 | 35 | 35 | 35 | 35 |
| New · tighter | 32/40 | 22 | 25 | 32 | 31 | 32 | 32 |
| Financial · tighter | 23/26 | 15 | 18 | 23 | 22 | 23 | 23 |
| Other · tighter | 9/14 | 7 | 7 | 9 | 9 | 9 | 9 |
| New 2026 · tighter | 15/17 | 10 | 11 | 15 | 14 | 15 | 15 |

- C improves the new tighter first-place result over B without losing top-three hits. All ten gains over A are visible in the [generated report](../../../frontend/src/pages/evaluation/terms.json). No tighter first-place losses occurred. Eight queries lacked a qualifying match, including one with no history. Eighteen new queries had a known priority conflict in the same-currency pool. Six had unconfirmed reference priority. The corrected older screen contained zero such conflicts.
- **Post-hoc checks** did not select the winner. Requiring confirmed matching priority on both sides leaves 27 eligible new queries, with first hits 17 → 27. The ten original gains come from AXP (4), SCHW (2), CVS (2), TFC (1) and COF (1). Leaving out one company at a time retains at least six net gains overall. The two nonfinancial gains both come from CVS. Only one fresh issue had a fixed-to-fixed reset. There is little basis for conclusions about reset structures.
- The existing seven-company catalog retained 28/28 previously known five-session matches. Both repaired Amazon and Alphabet results remained first on 1, 3, 5 and 20 sessions. All 580 non-note and 92 note plans were unchanged. The new tie-breakers matter in the larger external panel. There is no demonstrated ordering improvement in those 672 live plans.

## DeepSeek Flash on real incomplete summaries

[Original instruction](../similarity/v1.txt) · [Candidate](../similarity/v2.txt) · [Frozen public paraphrases](fresh.json) · [Sanitized decisions and usage](recorded.json)

Fourteen primary bodies point to a release without establishing the underlying subject, for example [Royale Energy](https://www.sec.gov/Archives/edgar/data/1694617/000117184326007101/f8k_110326.htm) and [Genasys](https://www.sec.gov/Archives/edgar/data/924383/000119312526326133/gnss-20260730.htm). An exhibit might resolve it. The study tests the evidence shown to the model, with no artificial shortening. A results item can establish the broad subject without revealing any amount. The 20 batches each use three prior disclosures. Both prompts saw the same public inputs. The order of the first call alternated. No retries. No positions, user queries, prices, expected labels or URLs were sent. Calls used the existing public-summary reviewer.

| Outcome | Current v1 | Candidate v2 |
| --- | ---: | ---: |
| Exact label | 39/60 | 43/60 |
| Comparable | 18/18 | 14/18 |
| Different scope | 14/14 | 10/14 |
| Insufficient evidence | 7/28 | 19/28 |
| Gap only in reference | 0/12 | 5/12 |
| Gap only in comparator | 7/13 | 13/13 |
| Both subjects missing | 0/3 | 1/3 |
| False match / missed match | 3 / 0 | 2 / 4 |
| Unnecessary abstentions | 0 | 8 |
| Invalid decisions | 0 | 3 in one rejected batch |
| Comparable vs all other labels | 57/60 | 51/60 |
| Calls, median and 95th percentile | 20 · 455 ms · 768 ms | 20 · 527 ms · 881 ms |
| Input / output tokens | 6,846 / 331 | 9,026 / 320 |
| Estimated USD at recorded rates | 0.001226–0.002451 | 0.001170–0.002339 |

The candidate repaired 12 errors and introduced eight. Both prompts’ false matches were concentrated in pairs where neither subject was available. The three invalid decisions count as incorrect. Error categories can overlap. The extension contains no mixed-action cases and cannot override the earlier failed prompt gate. We keep v1 and the independent local safeguards. V1 missed 21 of 28 gaps. Do not generalize its good score on clear examples to ambiguous filings. A next experiment should resolve an eligible official attachment or withhold the comparison before a model can infer a missing subject. Neither the 60 cases nor the earlier 84 should then be called unseen.

## Reproduce

Run from the repository root after installing normal dependencies. These commands make no paid calls. The old dashboard is pinned to the currency-only order. The new report calls the live matcher and separately checks eligibility, all three orders, expected examples, the prompt protocol, the provider record and the deployed choice.

```sh
node evals/events/similarity/run.cjs --check
node evals/events/terms/review.cjs --dry
node evals/events/terms/run.cjs --check
node --test backend/tests/event-terms.test.js
python3 -B -m unittest discover -s evals/events
```

Use `node evals/events/terms/run.cjs --build` to regenerate the dashboard after reviewing changes. For a source audit, provide four local paths for new public filings, the first study, the live filings and the calendar. Only the explicit online flag requests missing public files. Respect [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). A changed edition, missing history or inconsistent index should halt the audit and prompt review.

```sh
python3 -B evals/events/terms/verify.py /tmp/finance-terms /tmp/finance-first /tmp/finance-live /tmp/finance-days.csv --online
```

A separate operator can run `review.cjs --live` with an unused output path under existing provider access. This costs money. It is not a browser feature or part of CI. Pinning the recorded calls makes the published result reproducible even though a fresh model invocation can differ.

## Independent review remains open

Generate an unanswered, standalone HTML sheet. Send only that sheet to an independent reviewer who has not seen this page or the key. It orders 60 pairs by a stable opaque identifier, shows the same summaries and topic if present, and omits keys, notes and predictions, and unlocks interactive SEC links only after completing the sheet. The sheet has no network submission. Closing it before downloading discards work. Use the returned JSON locally, keep individual responses out of Git and resolve disagreements against the primary documents. The command checks completeness and identity of the pair set and prints the cross-tabulation, Cohen’s κ and mismatches. It cannot verify authorship.

```sh
node evals/events/terms/blind.cjs --create /tmp/filing-review.html
node evals/events/terms/blind.cjs --compare /tmp/completed.json
```

The browser and CLI were tested with dummy answers only. No external human review is claimed.
