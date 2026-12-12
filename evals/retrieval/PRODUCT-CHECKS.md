# Research library checks · 12 December 2026

## Annual filing coverage

Ten added facts bring the indexed filing collection to 58 facts. The five new issuer snapshots cover consolidated revenue and operating income for FY2025. Together with the existing Apple and Microsoft records they cover all seven demonstration companies for that fiscal year. Costco remains available.

Each source link opens the SEC filing. The amounts below were checked against the FY2025 column in Part II, Item 8 of the consolidated income or operations statement. All figures are in millions of US dollars. Amazon reports total net sales. Fiscal years with the same label can cover different dates.

| Form 10-K | Fiscal year end | Revenue | Operating income |
|---|---|---:|---:|
| [Amazon](https://www.sec.gov/Archives/edgar/data/1018724/000101872426000004/amzn-20251231.htm) | 2025-12-31 | 716,924 | 79,975 |
| [Alphabet](https://www.sec.gov/Archives/edgar/data/1652044/000165204426000018/goog-20251231.htm) | 2025-12-31 | 402,836 | 129,039 |
| [Meta Platforms](https://www.sec.gov/Archives/edgar/data/1326801/000162828026003942/meta-20251231.htm) | 2025-12-31 | 200,966 | 83,276 |
| [NVIDIA](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm) | 2025-01-26 | 130,497 | 81,453 |
| [Tesla](https://www.sec.gov/Archives/edgar/data/1318605/000162828026003952/tsla-20251231.htm) | 2025-12-31 | 94,827 | 4,355 |

The indexed rows store their source URL, locator, fiscal end date and a SHA-256 digest of the locally written summary. The digest can detect changes to that text. The offline tests separately check amounts, filing paths, issuer IDs and dates. They do not download the SEC documents or detect subsequent amendments.

## Regression evidence

Run from the project root with the backend dependencies installed.

```sh
node backend/assistant/library/evaluate.cjs
node --test backend/tests/documents.test.js
```

- In the original 57 authored method and public-data prompts, 45/45 expected sources remained in the first three results. Correct abstentions improved from 9/12 to 12/12 after requiring stronger query overlap or a specific short financial query. Incidental matches previously surfaced finance text for a poem, a train timetable and an orbital period.
- A separate set of twelve authored bilingual probes initially passed 11/12. The query “怎么把名义金额转换成购买力？” retrieved a target example but missed the conversion formula. Mapping 名义金额 to nominal wealth restored that source. All six positive and six unrelated probes now pass as regression cases.
- The same test file checks the ten new filing facts, multi-company questions and unavailable fiscal periods, segments and currencies. It is included in the ordinary backend CI suite.

These are local retrieval and evidence checks. They do not measure accuracy for independent participants or live model responses. The new issuers still need quarterly coverage and an automated amendment review. A request for the latest results requires a dated, verified source. Use an explicit fiscal year in this snapshot.
