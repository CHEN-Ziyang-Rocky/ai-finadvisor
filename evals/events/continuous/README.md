# Continuous Event Intelligence

[Review queue](https://finance.imrocky.com/events#history) · [Comparison dashboard](https://finance.imrocky.com/evaluation#matching) · [Portfolio risk methodology](../risk/README.md) · [中文路线图](../../../docs/AI-UPGRADE-ROADMAP.zh-CN.md)

Two separate checks answer two different questions. Is the source still usable? Given two public disclosures, does an optional model review agree with the reference judgement of comparability?

## Following a disclosure

1. The existing hourly worker in [backend/events](../../../backend/events/index.js) reuses the seven [SEC submissions indexes](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). It checks issuer identity, accession, acceptance time, document name and column lengths. No second scheduler, broker upload or API key is required.
2. A new 8-K, 10-Q or 10-K is recorded once by accession. The recent alerts only cover 45 days of filings. The review history persists across refreshes and restarts in the existing, atomically replaced application cache. A failed write leaves the last successful state visible. The public [history API](https://finance.imrocky.com/api/events/history) only reads the snapshot. It includes no portfolio and cannot trigger a model run.
3. Only reviewed 8-Ks with documented event subjects may be used as historical examples. Each replay still needs a complete, non-overlapping price window. Financial reports are candidates for document review. Registrations supply context for withdrawal requests. New candidates cannot update the studied prices or release themselves.
4. The worker compares covered index rows, logs changed fields and rotates one primary 8-K or 8-K/A body check per sweep when there is time. It stores SHA-256 fingerprints. On an unchanged universe of 165 eligible documents, an uninterrupted hourly cycle takes about a week. Requests may fail or be skipped. Other forms, exhibits and changes between checks do not have continuous text coverage.
5. A missing row within the covered interval prompts verification. A second absence at least 30 minutes later is recorded separately. The oldest potentially truncated day, empty results, malformed data and a failed issuer request cannot establish removal. A reappearance is recorded. A discrepancy, Item 4.02 or unresolved amendment places affected comparisons on hold in both the local assistant and server-side reviewer. A change to the shortlist while the model runs invalidates its response. See [SEC guidance on index corrections and deletions](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data).
6. The service proposes amendment links by issuer, original form, report period and compatible file number. Registration amendments use the registration file number. A request to withdraw a registration (RW) or amendment (AW) can refer only to a relevant registration or amendment, respectively. A request to withdraw a request is its own notice. Confirmed links require reviewed evidence. A request alone leaves the final disposition unconfirmed. See [SEC withdrawal types](https://www.sec.gov/submit-filings/filer-support-resources/how-do-i-guides/withdraw-registration-or-certification-statement).

The [starting snapshot](../../../backend/events/tracking/seed.json) is dated 2026-12-24 17:58 UTC. It contains 259 selected filings since January 2025 and 22 earlier sources. The 281 accessions comprise 164 reviewed current reports, 56 financial reports queued for review, 41 reference filings, 17 amendment accessions and 3 withdrawal requests. The risk library also has four earlier NVIDIA events outside this monitoring interval. Counts on the website can change. The 17 amendment links include six reporting amendments, one S-4/A and ten S-8 POS submissions covering two shared amendments. Counts refer to filings, not independent shocks. The 3 RW examples are historical NVIDIA submissions from 1998 and 2000. No recent withdrawal is inferred.

| Examine | What to check |
| --- | --- |
| [Apple](https://finance.imrocky.com/events#history/0001140361-26-035325) | [September 2026 supplement](https://www.sec.gov/Archives/edgar/data/320193/000114036126035325/ef20081427_8ka.htm) adds compensation information to the earlier CEO transition. Both versions stay visible. |
| [Meta](https://finance.imrocky.com/events#history/0001326801-25-000098) and [Microsoft](https://finance.imrocky.com/events#history/0001193125-25-337091) | The [Meta amendment](https://www.sec.gov/Archives/edgar/data/1326801/000132680125000098/a2025forms-8pos.htm) covers eight registrations. The [Microsoft amendment](https://www.sec.gov/Archives/edgar/data/789019/000119312525337091/d76076ds8pos.htm) covers two. Each follows its own registration number. |
| [NVIDIA](https://finance.imrocky.com/events#history/0001012870-00-005325) | The [October 2000 request](https://www.sec.gov/Archives/edgar/data/1045810/000101287000005325/0001012870-00-005325-index.htm) concerns a registration on Form S-3. A missing index entry would not supply that evidence. |

### Reviewing the queue

Use the accession permalink to inspect the original and the proposed link in EDGAR. Check issuer, registrant file number, reporting period, acceptance date and the cited explanatory text. Record the amendment or withdrawal relationship in [build.py](build.py), with an excerpt locator and identifying phrase. Rebuild a **new dated edition** of the snapshot in a separate working tree or cache, inspect the differences and keep the earlier edition in Git. Include older SEC submission files if the recent index has rolled forward. Review the affected subject, related disclosures and independent market data before using the [catalog release procedure](../risk/README.md). Reconcile new fingerprints with actual documents before clearing a hold. A public browser has no write permission. Removing a record from an index does not remove the audit trail.

## Checking the document independently of the delivery page

An initial server preflight flagged [NVIDIA's May 2026 8-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000051/nvda-20260520.htm). Two downloads contained 26,908 and 26,915 bytes. Their entire difference was a path on a trailing script element. A raw comparison would have blocked a valid event.

The archive retains the exact download SHA-256. [The collector](../../../backend/events/collect.py) computes a second digest after excluding only one empty terminal script tag matching the observed root-relative path pattern immediately before the closing body tag. Filing text, whitespace, tables, inline XBRL, other scripts and all other markup remain part of that comparison. The raw and content checks are visible in “Index and document checks”. The [content fingerprints](../../../backend/events/tracking/editions.json) were generated from originals that first had to match all raw checksums already recorded in the risk catalog. A future change in SEC page structure may require review.

The offline tests replay a footer rotation and verify that a changed numeric amount, unit, extra content, different script or modified index field remains detectable. A recheck with no detected differences cannot prove that an unobserved edit never occurred.

On 2026-12-25 the deployment host re-downloaded all 168 primary filings and eight exhibits from SEC Archives. All 176 file checksums differed from the original downloads. All 176 content fingerprints agreed. The [second capture](source-recheck.json) records sizes and both checksums for each accession. The offline tests compare it against the original risk catalog and reviewed content fingerprints. This is a single dated cross-check, not a guarantee about future downloads.

On 2026-12-27, hourly comparisons paused 15 filings. All 15 [observed downloads](../../../backend/events/tracking/footer-rechecks.json) were retrieved again from SEC Archives. Each matched the raw checksum of the flagged download. A hyphen in the path of the empty terminal script explained each mismatch. Removing this one tag yielded exactly the content checksum recorded *before* the alert. A separate download of the 168 original reports and eight exhibits matched all 176 archived content checksums. The recognized path excludes dots, query strings, hosts and nonempty scripts. A changed number or unit still fails verification.

The [tracker](../../../backend/events/tracking/index.js) reconciles only the exact previously observed raw digest for the same accession, with a corresponding earlier flag, matching metadata and the reviewed content digest. The flag stays visible next to the dated resolution. New or different mismatches need independent verification. See the [NVIDIA filing](https://www.sec.gov/Archives/edgar/data/1045810/000119312526275783/d48176d8k.htm) and its [check history](https://finance.imrocky.com/events#history/0001193125-26-275783).

## Vehicle recall cross-check

The [NHTSA downloads](https://www.nhtsa.gov/nhtsa-datasets-and-apis#recalls) include both the vehicle API and a daily post-2010 file. The file format is specified by [RCL.txt](https://static.nhtsa.gov/odi/ffdd/rcl/RCL.txt). The worker checks the single tab-delimited archive member, streams rows under size and time limits, verifies make/model/year, and groups repeated component rows by campaign within a vehicle. It retains campaign IDs and RCDATE, without the text descriptions. The API uses ReportReceivedDate. File age is measured from the provider's Last-Modified header. Missing or stale evidence cannot clear a live delay or issue an alert.

The [2026-12-27 comparison](recall-comparison.json) matched 9 model/campaign pairs covering 8 distinct campaigns in 250,320 input rows. Four dates differed by one day. The UI keeps each source's own dates. This cross-check uses two publications by the same agency. It does not establish independent corroboration or identify a vehicle by VIN.

To repeat with a new capture, save the [daily download](https://static.nhtsa.gov/odi/ffdd/rcl/FLAT_RCL_POST_2010.zip) as `daily.zip` and its Last-Modified header as `daily-info.txt`. Save the current model year's [Model Y](https://api.nhtsa.gov/recalls/recallsByVehicle?make=TESLA&model=MODEL%20Y&modelYear=2026) and [Model 3](https://api.nhtsa.gov/recalls/recallsByVehicle?make=TESLA&model=MODEL%203&modelYear=2026) responses as `api-Y.json` and `api-3.json`. The links use 2026. Set the year and the following timestamp to match the capture. Keep the downloads outside git. The published receipt contains checksums and per-source dates. Upstream files can change after publication.

~~~sh
python3 -B evals/events/continuous/verify_recalls.py "$CAPTURE" --at 2026-12-27T15:25:21+00:00
python3 -B -m unittest discover -s evals/events -p test_recall_archive.py
~~~

## How the comparison test was run

The [reference table](pairs.json) was fixed before the paid run. Four anchors per issuer, seven issuers, three earlier candidates per anchor. The 84 unique pairs reuse 82 SEC 8-Ks and three Tesla delivery exhibits. A candidate has a complete five-session window ending before the reference day. Same-episode pairs are excluded. An internal review labelled 28 pairs comparable, 54 different in scope and two mixed. The model can also say unclear. There are no unclear reference labels here. The set does not test recognition of truly ambiguous inputs and has no independent second rater.

[DeepSeek Flash](recorded.json) received only the issuer, reference topic, dates and reviewed public summaries through the [application reviewer](../../../backend/assistant/eventRisk.js). No returns, holdings, model answer keys or free-form user messages were sent. The model provides a label per candidate. A deterministic rule keeps independently identified mixed disclosures labelled mixed. Invalid answers remain in the denominator. No score changes historical prices, user weights or the order of precedents.

| Decision rule | Correct | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: |
| Same first SEC item | 50/84 | 45.2% | 100.0% | 62.2% |
| Same curated topic | 71/84 | 68.3% | 100.0% | 81.2% |
| DeepSeek Flash | 81/84 | 90.3% | 100.0% | 94.9% |
| DeepSeek plus filing rules | 81/84 | 90.3% | 100.0% | 94.9% |

For the binary decision only comparable is positive. The model had 28 true positives, 53 true negatives, 3 false matches and zero missed matches **given the supplied pairs**. The stricter label agreement was 77/84 (91.7%). The false matches concern distinct Microsoft roles, a US versus EU competition decision and separate Meta lawsuits. Three unclear Microsoft responses and one Tesla mixed label account for four more exact-label disagreements.

The archived five-session recency check admitted 39 of the tested pairs. It found 26/28 comparable pairs (92.9% recall within these examples), missing two earlier bond offerings. On those 39 pairs, 37 binary labels agreed in the challenge run. The experiment deliberately supplied harder alternatives outside the usual shortlist. This is a subset analysis of the same recorded calls. Model answers might differ with different companion candidates. It cannot establish end-to-end accuracy on future events, general retrieval recall across all filings or price-prediction ability.

The 28 sequential calls completed on 2026-12-24 UTC. They used 9,424 input and 461 output tokens. Median response time was 371 ms and p95 was 523 ms. The recorded 2026-12-19 rate assumptions imply USD 0.0016902–0.0033804 for the run. These are estimates, not an invoice. The dashboard replays labels without live calls. See the [new issuer-disjoint challenge](../similarity/README.md) for the two recovered issues and raw prompt results on 22 unclear cases. A future-period test with independent label adjudication remains open. The original dashboard is under Original benchmark. Its selector and filing overrides are preserved in [recency.cjs](../similarity/recency.cjs).

## Reproduce

From the repository root after installing the backend and frontend dependencies, offline by default.

~~~sh
node evals/events/continuous/run.cjs --check
node --test backend/tests/filing-history.test.js backend/tests/filing-replay.test.js
python3 -B -m unittest discover -s evals/events -p test_continuous.py
CI=true npm test --prefix frontend -- --watchAll=false --runInBand 'FilingHistory|Matching|EventRisk'
~~~

The Node test recomputes each dashboard score, checks the digest binding the public evidence to the reference set, and compares the result with the committed [dashboard file](../../../frontend/src/pages/evaluation/matching.json). Use “--build” in place of “--check” to regenerate that file from the recorded labels. Retain a copy of the earlier evidence before changing either input.

The [chronological test](../../../backend/tests/filing-replay.test.js) starts with just 22 older references in an isolated copy. It withholds the reviewed catalog and replays 259 submissions across 157 UTC acceptance dates. Each batch arrives twice with a simulated restart. All 164 current reports must first enter the queue, the Apple supplement must flag the original, and a later reviewed edition must retain discovery times. The dates reconstruct today's captured index. They cannot recover the exact state visible on an earlier EDGAR publication day.

To check the browser after installing the dependencies in “evals/product”, run the first command against the local demo server or the second against the published site.

~~~sh
node evals/product/filing-timelines.cjs
node evals/product/filing-timelines.cjs --live
~~~

The [browser check](../../product/filing-timelines.cjs) follows every reviewed pair from notice to original and back, compares 40 SEC link targets to the starting snapshot, and checks for layout overflow across five viewport widths. It uses a new anonymous context and expects no POST requests. It does not follow external links. Separately, on 2026-12-25, all 40 source URLs responded successfully and the 20 notice contents matched the reviewed fingerprints.

To verify primary sources from a clean, external cache, use a single process and follow [SEC fair access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). Omit “--fetch” for a fully offline recheck. A changed source or a rolling submission boundary requires reconciliation.

~~~sh
cache_dir=$(mktemp -d)
python3 -B evals/events/continuous/build.py "$cache_dir" --fetch --check
python3 -B evals/events/continuous/verify_sources.py "$cache_dir" --fetch
python3 -B evals/events/continuous/verify_sources.py "$cache_dir" --fetch --all
~~~

The last command includes all 168 reviewed current reports and eight delivery exhibits. The output reports footer-only differences separately. To generate a new edition, “verify_sources.py CACHE --freeze” requires exact original bytes for **all** sources. A download with a different footer cannot replace those originals.

For a separate paid operator rerun only, supply the existing approved provider configuration outside Git. Run “node evals/events/continuous/run.cjs --live /path/to/new-run.json” with a new private output path. A partial file with the same evidence digest and model can resume. Budget for 28 calls. The browser and CI never run this mode.
