# Magnificent Seven disclosure study

[Explore the published study](https://finance.imrocky.com/evaluation#events) · [Try the NVIDIA export disclosure](https://finance.imrocky.com/evaluation#events/0001045810-25-000082/20) · [Inspect the Meta tone disagreement](https://finance.imrocky.com/evaluation#events/0001326801-25-000050/1)

We asked two different questions. How did each stock perform around a disclosure? How reliably did a model read selected passages and quarterly values? The model received no stock returns, reference labels, financial statement answers, private information or portfolios. The website reads a [fixed snapshot](../../../frontend/src/pages/evaluation/events.json). Opening a case or changing a filter has no API cost.

## What the sample covers

The sampling unit is an original Form 8-K with an SEC filing date in calendar 2025 from Apple, Microsoft, Amazon, Alphabet, Meta, NVIDIA or Tesla. We matched all 72 accessions in the [SEC submissions indices](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) for these issuers. Form 8-K/A amendments are excluded. Alphabet uses GOOGL throughout. This is a retrospective issuer list and does not cover every news story.

- [28 earnings releases](cases.json) include four per issuer, all accepted after the close across 18 New York dates. Each links to the issuer exhibit and identifies the financial statement used for the separate fact check.
- [44 other filings](other.json) include seven accepted before the open and 37 after the close. The [reviewed summaries](other.tsv) group leadership, governance, deals, financing, operations and legal or policy updates. These are display categories. They were not scored as model classifications. Tesla delivery bulletins without earnings appear here even when Item 2.02 is present.
- [21 later releases](later.json) test the same numeric prompt and table locator using three earnings disclosures per issuer filed from January through September 2026. Three Tesla production bulletins were excluded. This later set does not enter the return charts. Its different dates do not guarantee the model had never seen these public documents.

Multiple filings can describe the same development, such as Apple's COO succession. Several firms reported on the same day. The 72 disclosures map to 59 first reaction dates. Treat the counts as filings, with correlated and overlapping observations. We report descriptive results without significance claims, an assumption of independent observations or a trading rule.

## How prices and dates are matched

We convert SEC acceptance to America/New_York with daylight saving. SEC acceptance can come after the underlying event and after an issuer release. If acceptance precedes 09:30, use the prior close as the base and that session's close as the first observation. For acceptance at or after 16:00 use that day's close and then the next session. All 72 acceptance days are trading days. The builder rejects intraday and non-session observations, which would need a separate policy including shortened sessions. Follow-up counts trading sessions, including the first reaction day. Dates must match across stock and benchmark files. See the [Nasdaq trading calendar](https://www.nasdaqtrader.com/content/technicalsupport/2025tradingcalendar.pdf) and [NYSE hours](https://www.nyse.com/markets/hours-calendars).

[Stock closes](https://www.kaggle.com/datasets/yash16jr/s-and-p500-daily-update-dataset) come from version 685 of Yash's community dataset, the December 11, 2026 project export. The publisher marked the data CC0. Adjustment for dividends and splits is incompletely documented. These prices should not be represented as an exchange-certified total-return series. [Coverage and limitations](../../../docs/WEEKLY-MARKET.zh-CN.md)

For the US market we use [Kenneth French's daily factor file](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html) from the October 2026 CRSP vintage. The [market definition](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html) includes these large firms. It differs from the S&P 500. Each daily return m is (Mkt−RF + RF) / 100. Stock return r is the daily close ratio minus one.

**Simple excess** over n sessions is 100 × [(last close / base close − 1) − (product of (1 + m) − 1)], in percentage points. Compute first, round at display. A win requires strictly positive excess. Each filing receives the same weight.

**Market-model comparison** uses an ordinary least-squares fit of r = α + βm + ε over sessions −140 through −21 relative to the first reaction session 0. This uses 120 observations with a 20-session gap. Cumulative abnormal return (CAR) equals 100 × the sum of r − α − βm over sessions 0 through n−1. It adds daily residuals while simple excess compares compounded returns. Both the expected-return model and the aggregation convention can affect the sign. These choices are fixed for all issuers and have no claim to optimality. See the [Wharton event study methods](https://wrds-www.wharton.upenn.edu/pages/wrds-research/macros/run-an-event-study-ciz-format-macro/).

| Group | Sessions | Mean stock % | Mean market % | Mean excess pp | Median excess pp | Above market | Mean CAR % | Opposite signs |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Earnings | 1 | −0.389 | −0.024 | −0.365 | −0.465 | 13/28 | −0.433 | 1 |
| Earnings | 3 | −0.250 | 0.125 | −0.374 | −1.151 | 12/28 | −0.788 | 1 |
| Earnings | 5 | 0.364 | 0.466 | −0.101 | −0.563 | 13/28 | −0.730 | 1 |
| Earnings | 20 | 0.648 | 1.248 | −0.600 | −1.330 | 14/28 | −2.061 | 5 |
| Other | 1 | −0.477 | −0.031 | −0.447 | −0.096 | 20/44 | −0.487 | 7 |
| Other | 3 | −0.332 | −0.045 | −0.287 | −0.104 | 19/44 | −0.003 | 5 |
| Other | 5 | −0.863 | −0.019 | −0.844 | −0.615 | 18/44 | −0.572 | 7 |
| Other | 20 | 2.698 | 2.420 | 0.278 | −0.652 | 21/44 | −0.778 | 7 |

For example, [NVIDIA's April 15 filing](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000082/nvda-20250409.htm) described an H20 export license requirement. From the April 15 close to May 14 the stock rose 20.62% and the market rose 10.06%. Simple excess was +10.56 pp and CAR was −3.86%. Both describe this interval. Neither isolates the causal effect of the license requirement.

### Closing-report spot checks

The [offline tests](../test_study.py) check the following regular-session moves, rounded to the precision of the reports. These 11 checks cover all seven firms but cannot certify the entire data feed.

| Closing date | Published changes | Report |
|---|---|---|
| 2025-01-02 | TSLA −6.1% | [Reuters](https://www.kitco.com/news/off-the-wire/2025-01-02/wall-street-ends-lower-first-trading-session-2025-tesla-weighs) |
| 2025-01-30 | MSFT −6.2%, META +1.6%, TSLA +2.9% | [AP](https://halifax.citynews.ca/2025/01/30/stock-market-today-asia-shares-mostly-rise-while-some-regional-markets-stay-closed-for-holidays-2/) |
| 2025-02-27 | NVDA −8.5% | [AP](https://www.ksat.com/business/2025/02/27/stock-market-today-asian-shares-slide-after-slight-gains-on-wall-street/) |
| 2025-04-16 | NVDA −6.9% | [Reuters](https://www.investing.com/news/stock-market-news/us-stock-futures-drop-nvidia-tumbles-on-new-curbs-on-chip-exports-to-china-3987451?ampMode=1) |
| 2025-08-01 | AMZN −8.3%, AAPL −2.5% | [Reuters](https://www.marketscreener.com/news/wall-street-futures-slide-as-trump-s-new-tariffs-amazon-weigh-ce7c5fd2d18df022) |
| 2025-10-30 | META −11.3%, GOOGL +2.5%, MSFT −2.9% | [Reuters](https://www.streetinsider.com/General%2BNews/Wall%2BStreet%2Bset%2Bfor%2Bsubdued%2Bopen%2Bafter%2Bmixed%2Btech%2Bearnings%2C%2BFed%2Bcomments/25523686.html) |

## What the AI scores mean

[DeepSeek Flash, first run](replay.json) and [later check](validation.json) ran on December 19, 2026 UTC. The first run used five batches of up to six excerpts and seven batches of up to four tables. The later run used six table batches. All 18 returned valid structures. Provider usage totaled 7,500 input and 1,337 output tokens. The two median batch durations were 435 ms and 423 ms. These are individual measured runs, with no guarantee of reproducible live outputs or production latency.

### Tone of an excerpt

The [existing classifier](../../../backend/events/signals.js) saw a ticker and a single English excerpt of up to 25 words per release. The [project reference](labels.tsv) was prepared before inference. Favorable improvements were labeled positive, adverse developments negative, offsetting directions mixed, and purely descriptive announcements unclear. The excerpts were selected for coverage. They can omit other parts of a release, and a single labeling pass cannot establish consensus. This measures agreement on selected wording, with no independent panel, live investor survey or forecast target.

| Reference | Predicted positive | Negative | Mixed | Unclear |
|---|---:|---:|---:|---:|
| Positive | 11 | 0 | 0 | 1 |
| Negative | 0 | 7 | 0 | 0 |
| Mixed | 0 | 0 | 3 | 0 |
| Unclear | 0 | 0 | 0 | 6 |

Agreement was **27/28 (96.4%)** against 12/28 for always predicting the largest reference class. Macro F1 was **0.9699**, the unweighted average of 2TP / (reference count + predicted count) across four classes. The [Meta excerpt](https://www.sec.gov/Archives/edgar/data/1326801/000132680125000050/meta-03312025xexhibit991.htm) had favorable management language but no concrete figure. The model returned unclear, consistent with a cautious reading of promotional language. The original label stands. Only 4/11 model-positive excerpts coincided with positive one-session excess. These small samples cannot support a claim about future performance.

### Quarterly amounts

[Preparation](prepare.py) picks a table heading and two candidate rows, using a Tesla-specific layout for its quarterly earnings exhibits. The [fixed extraction prompt](live.cjs) receives the issuer, period end and those fragments. It selects quarterly GAAP revenue or total net sales and net income in USD millions, with Tesla's income attributable to common shareholders. An identifier, field type, count and source-row check must pass. Missing answers stay in the denominator. A number appearing in the row is necessary but does not show the right period was chosen.

The score checks exact integers against the first matching contemporary 10-Q or 10-K using SEC Companyfacts. We use quarterly flows from 10-Q and, for Q4, fiscal-year flow less the first nine months. Filings used for verification can arrive later than the announcement. They are excluded from the market model and serve only to establish the reporting period and score the extracted values. The 2025 development example scored **56/56 fields** across 28 reports. This task assesses reading prelocated rows. It cannot establish general accuracy on entire filings or the live news summarizer.

The unchanged locator and prompt on 21 [later releases](later.json) matched **41/42** financial statement checks. A separate, post-run audit of issuer column layouts found **42/42** matches to the original release tables. That audit reads Tesla column five, Amazon and Alphabet column two, and column one for these other reports, ignoring footnote markers. This layout rule was reviewed after the run. It is not an independently blinded second benchmark. Both results remain visible.

- Alphabet's [Q4 release](https://www.sec.gov/Archives/edgar/data/1652044/000165204426000012/googexhibit991q42025.htm) reports $113,828 million. DeepSeek returned 113828.
- The [annual revenue](https://www.sec.gov/Archives/edgar/data/1652044/000165204426000018/goog-20251231.htm) of $402,836 million less [$289,007 million for nine months](https://www.sec.gov/Archives/edgar/data/1652044/000165204425000091/goog-20250930.htm) gives $113,829 million. The cause of the $1 million discrepancy is unconfirmed.

## Reproduce without a model account

Run from the repository root. The first two checks use the committed data. For a full numerical rebuild, download the pinned public stock archive and daily market file outside the repository. The builder uses Python 3.12+ and the system time zone database. The independent audit uses NumPy and pandas from the project's Python environment.

```sh
python3 -m unittest discover -s evals/events
node --test backend/tests/event-study.test.js

raw=$(mktemp -d)
curl -fLsS 'https://api.kaggle.com/v1/datasets/download/yash16jr/s-and-p500-daily-update-dataset?datasetVersionNumber=685' -o "$raw/prices.zip"
curl -fLsS 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip' -o "$raw/factors.zip"
python3 evals/events/study/build.py "$raw/prices.zip" "$raw/factors.zip" --check
python3 evals/events/study/audit.py "$raw/prices.zip" "$raw/factors.zip"
```

[build.py](build.py) checks the original stock archive or the equivalent normalized FinAdvisor CSV. Market data publishers update their archives, so the 522 dates and market return values used here are pinned separately from the archive. A historical revision stops the rebuild. The October 2026 ZIP had SHA-256 `22ddbe90cb8a14084074524f6c5c2b7d64f79ae31c7575143cefc0e68e0199fa`. The public URLs may change. Preserve local vintages where permitted. Raw price and factor archives stay outside Git.

The archived stock input and the project's normalized prices both recreated the published snapshot byte for byte. [audit.py](audit.py) instead aligns the first subsequent close, chains daily log returns and uses a least-squares matrix solver. All 288 windows agreed within 0.00000051 percentage points, the tolerance for six-decimal storage. This cross-check uses the same data and cannot detect errors common to the source.

For an optional SEC refresh in a clean checkout, install Beautiful Soup 4.15.0 and run `python3 evals/events/study/prepare.py "$raw"`. It re-generates the three input manifests, honors the SEC request spacing, and caches raw public filings under the chosen folder. Review the output before accepting any change. Recent indices eventually roll off, so the old source index may be needed. Omit `--check` from the build command only to intentionally regenerate the UI data after review.

**Operator-only live replication** requires an already configured DeepSeek Flash provider and installed backend dependencies. `node evals/events/study/live.cjs --run-public-study` and `node evals/events/study/live.cjs --run-public-validation` consume paid API calls. They accept only the two pinned input manifests and print aggregate usage and structured predictions. Keep reruns separate from the original recordings. These commands are absent from browser paths and CI.
