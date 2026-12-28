# Event-driven portfolio risk

[Try the NVIDIA scenario](https://finance.imrocky.com/tools/assistant?event=nvda-export) · [Open a dated 8-K](https://finance.imrocky.com/tools/assistant?event=0001045810-25-000082&sessions=1) · [Inspect the multi-topic Meta filing](https://finance.imrocky.com/tools/assistant?event=0001628280-26-066700)

The assistant answers two separate questions. How sensitive is a portfolio to a move in one issuer? What would the same starting weights have returned during a previous disclosure window?

## Trace an answer

1. Open the assistant from a portfolio to carry its exact weights in an in-memory, workspace-bound snapshot. A refresh expires that link. A direct link with no snapshot uses the latest saved or sample portfolio and says which it used.
2. Pick an example, search in English or Chinese, filter by issuer or paste an SEC accession. Try **如果英伟达再次受到出口限制，下跌10%，5个交易日会怎样？** The search is rule-based and recognizes a limited set of event types, dates and shock expressions. Review the displayed issuer, period and assumptions.
3. Distinguish the assumption from the evidence. The hypothetical NVIDIA example has three earlier restriction episodes. The dated April 2025 case has only two. Its own outcome appears separately, with hindsight. Follow each citation to the original filing.
4. Choose 1, 3, 5 or 20 full sessions. Open the holding contributions. **Test … alone** copies the displayed two-decimal move into the one-issuer test. A custom amount in USD is optional. **Download calculation (JSON)** creates a local record with exact weights, selected shock, window dates, sources, source hashes, exclusions, contributions and any comparison labels. The file is private. It omits the account, free text, session and USD amount.

## Source boundaries

[SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) supplies filing dates, acceptance timestamps and original documents. The reviewed sample contains 72 original 8-Ks in 2025 and 92 through December 23, 2026, for AAPL, MSFT, AMZN, GOOGL, META, NVDA and TSLA. Four extra NVIDIA filings cover the [2022 license requirement](https://www.sec.gov/Archives/edgar/data/1045810/000104581022000146/nvda-20220826.htm), its [follow-up](https://www.sec.gov/Archives/edgar/data/1045810/000104581022000151/nvda-20220831.htm), the [2023 rule](https://www.sec.gov/Archives/edgar/data/1045810/000104581023000217/nvda-20231017.htm) and its [effective-date update](https://www.sec.gov/Archives/edgar/data/1045810/000104581023000221/nvda-20231023.htm). Earlier years are selective. Amendments, all news, and point-in-time revisions of the corpus are outside this sample.

[Reviewed summaries](filings.tsv) distinguish 31 subjects. Tesla deliveries use the linked exhibit in eight cases because Item 2.02 can also mean earnings. Five earnings filings contain other items that were separately read and annotated. The [catalog](../../../backend/events/risk/catalog.json) includes URLs and SHA-256 fingerprints of the primary documents and the delivery supplements. The hourly watch and this frozen study have distinct clocks. Only an exact issuer and SEC document URL join a live item to an indexed filing. An unmatched current item can still support direct exposure and a hypothetical shock. It cannot borrow the history of another filing.

The price input is [Yash's daily stock panel, version 694](https://www.kaggle.com/datasets/yash16jr/s-and-p500-daily-update-dataset/versions/694) through **2026-12-18**, labeled CC0 by its publisher. See the [pinned metadata](price-vintage.json) and [data policy](../../../docs/WEEKLY-MARKET.zh-CN.md). This community series has unverified dividend and split treatment. The 2025 market comparison remains on its original vintage, version 685. The overlapping stock returns differ by less than 0.001 percentage points. The guest allocation is frozen separately at September 2026. The stock panel uses later membership and carries survivorship risk. A live headline, an SEC timestamp and a historical close are different observations.

## Matching and arithmetic

[The matcher](../../../backend/events/risk/match.js) requires the same issuer and reviewed topic. It selects up to three completed, non-overlapping episodes ending strictly before the SEC acceptance date in New York, or before the snapshot cutoff for a hypothetical. For notes, the full set of issuance currencies ranks first, partial overlap next and other or missing terms last. For identical currency sets, the [terms comparison](../terms/README.md) deprioritizes known priority conflicts, then prefers the same rate structure, confirmed equal priority and a closer longest original term. Date breaks ties and orders other event types. Ranking precedes episode deduplication. [Comparison with recency-only retrieval](../similarity/README.md). Updates in the same episode cannot count twice. The ranking sees no price magnitudes, user weights or AI labels. The outcome of a selected filing and any later updates are shown separately. Of 168 anchors, 96 have at least one eligible prior case and 72 abstain at each of the four horizons. This measures coverage, not match accuracy.

Use the close preceding the first full regular session after SEC acceptance. Before market open this is the previous trading close. From 09:30 New York time it is that session’s close. Intraday effects may be missed. This procedure cannot establish when the information first reached the market. Windows may include other announcements, macroeconomic news and common market movements.

For each stock, the move in percent is `100 × (end close / starting close − 1)`. Multiply by starting weight as a fraction for the contribution in percentage points. Sum the contributions for a buy-and-hold replay with no trading, fees, tax or cash flows. The issuer contribution is already in the total. The separate shock uses one assumed move and leaves all other holdings flat. GOOG and GOOGL take the same hypothetical move and their own observed moves. Tiny optimization residuals up to 1e−8 use the portfolio screen’s zero threshold.

The 503-symbol universe includes eight core share classes and 495 other stocks. The browser fetches the latter by horizon in a single static chunk only when necessary. No ticker-specific quote request is sent. The site’s four ticker aliases are reused. A missing close, nonpositive volume, or a one-day jump exceeding 60% in absolute value excludes that stock from the relevant window. Missing weights remain flat without reallocation. When nothing is covered the portfolio total is withheld. Missing entire horizons receive no estimated outcome.

For the [frozen example](../../../backend/demo/example.json) and [April 2025 H20 disclosure](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000082/nvda-20250409.htm), the April 15–16 move is −6.87%. NVIDIA’s 14.80% starting weight contributes −1.02 pp to a −3.77% portfolio replay. A fresh hypothetical 10% drop in NVIDIA alone implies −1.48 pp. None of these figures identifies a causal effect, reconstructs personal trading history or predicts a return.

## Optional model review

The browser can finish the research without a model. A signed-in user may authorize one additional call on a supported case. The account-scoped route admits only an event ID, horizon, fixed operation, mode and explicit consent. The server rebuilds the comparison set without loading a private report. It sends public descriptions, verified note currencies when available, issuer, topic and dates to the configured provider. A provider cannot override filing evidence of different currency sets by marking a pair similar. No prices, outcomes, portfolio, free text or balance are included. Only one allowed label per server-assigned letter is accepted. The server maps letters to citations. Bad responses cannot replace the calculations. The standard usage ledger, request cap and trace apply.

Three operator-only checks each used one DeepSeek Flash call per case. Apple earnings and the hypothetical NVIDIA test returned the same broad-event label throughout. Meta’s [October 2026 filing](https://www.sec.gov/Archives/edgar/data/1326801/000162828026066700/meta-20261019.htm) combined results with a proposed share structure change. The [initial run](review-before.json) called the comparison different in scope. An [ordered prompt](review-after.json) alone yielded similar. The [final run](review-guarded.json) includes the additional verified item and enforces a mixed-subject warning in code. The final Meta labels come from that rule. They are not evidence of improved model accuracy. These runs check protocol behavior on three chosen cases, with no blind accuracy claim. Estimates in the records use the existing token price ranges.

## Reproduce

From the repository root, install the existing core Python dependencies and Node dependencies for the backend and frontend. The offline checks use committed derived data.

```sh
python -m unittest discover -s evals/events
node --test backend/tests/event-risk.test.js
CI=true npm test --prefix frontend -- --watchAll=false --runInBand EventResearch EventRisk
```

For a source rebuild, place the pinned [version 694 archive](https://api.kaggle.com/v1/datasets/download/yash16jr/s-and-p500-daily-update-dataset?datasetVersionNumber=694) and the [daily factor ZIP](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip) outside the repository. Use a new cache to recheck SEC submissions. SEC downloads are sequential and paced. A drift in a filing, ticker mapping, price vintage or reviewed set requires a review before changing the pinned outputs.

```sh
python evals/events/risk/build_catalog.py /tmp/finadvisor-sec /tmp/prices.zip --fetch --check
python evals/events/risk/audit.py /tmp/prices.zip /tmp/factors.zip
```

The December 24 audit independently compounded daily moves and checked a constant-share portfolio over 663 complete windows, including JPM and a 10% flat balance. It verified 331,558 usable event-window-stock entries, with 1,931 unavailable. Repeated windows are included in those counts. Maximum absolute return discrepancy was 0.0000005 pp. Nine 20-session windows lacked an end close. Trading dates agreed with 1,068 overlapping [Kenneth French daily library](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html) rows through October 30, 2026. Later dates rely on the price panel. The optional live operator script `node evals/events/risk/review.cjs --live` requires a configured provider and incurs three calls. CI never invokes it.
