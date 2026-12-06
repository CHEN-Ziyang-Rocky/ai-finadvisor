# Bilingual financial filing retrieval evaluation

The original cross-source benchmark used 37 passages. Twelve are individual issuer/metric/year cells manually checked against Part II, Item 8 in the 2026 [Apple](https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm) and [Microsoft](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) Forms 10-K on 2026-11-25. Values are fiscal-year consolidated amounts in USD millions. Each excerpt has a fingerprint of its generated text, a filing URL, filing vintage, fiscal period and row locator. The SEC links identify the source even in viewers that ignore text fragments.

The new split was authored before scoring (Git blob bbc23ea89ef28312d2d173a9e822e1261237cfa6). Development positives use Apple FY2024. Holdout positives use Microsoft FY2025/26. The source documents are in the retrieval index for all methods. The developers authored the questions and the supported financial schema. This is a small source/period split, with no external reviewers or blind annotation.

BM25 uses the lexical retriever and its original 2.2 threshold on the expanded index. Dense retrieval uses quantized multilingual E5-small, query/passage prefixes, masked mean pooling and normalized cosine similarity. Its threshold maximizes recall plus correct abstention on development only, breaking ties on reciprocal rank then threshold. Hybrid uses reciprocal rank fusion (k=60) on the two admitted candidate lists. The deployed variant applies explicit issuer, period and financial metric filters, including out-of-scope qualifiers, and returns up to three local source rows. Its scores measure a bounded catalog lookup. Adding new issuers or measures requires expanding the catalog and testing their aliases. Arbitrary paraphrases, complex comparisons and unrecognized qualifiers remain limitations.

To reproduce the [complete ranking and per-question results](../../docs/evals/phase2-cross-source.json), run the following from the repository root in a dedicated Python 3.13 environment. CPU inference is used only for this evaluation.

```sh
pip install numpy==2.5.5 onnxruntime==1.32.0 tokenizers==0.23.3
mkdir -p /tmp/finance-e5
model_url=https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78
curl -fL "$model_url/tokenizer.json" -o /tmp/finance-e5/tokenizer.json
curl -fL "$model_url/onnx/model_quantized.onnx" -o /tmp/finance-e5/model.onnx
python evals/retrieval/compare.py /tmp/finance-e5
```

The three measured outcomes are presence of the labelled row among the first three results, its reciprocal rank, and empty retrieval on unsupported questions. The original 57 methodology/report questions are reported separately. Generation and investment performance are outside these ranking metrics.

## Dated comparisons and currency regression

The [16 fixed questions](citation-cases.json) were frozen before applying the fix (Git blob `9ef178a674af4ce0028e241f0078aded590f3209`). A match requires every expected citation and the correct supported/insufficient outcome. On the original local lookup, 13 of 16 met these criteria. The three failures requested HKD, CNY or EUR and received USD rows. The revised local lookup passed 16/16. A separate negative test makes a provider select only one valid citation for a two-company comparison; the revised service withholds the incomplete result.

Both local and [real DeepSeek](../../docs/evals/phase2-citations-live.json) replays produced complete matches on all six supported questions and withheld evidence for all ten unsupported requests. The real replay used six provider requests, 1,158 input tokens and 118 output tokens. Reproduce with `node evals/retrieval/citation-check.cjs`, adding `--live` under the configured provider environment. These are coverage regressions for the existing catalog; independent users and entirely new source documents remain a separate validation population.

## New source acceptance · Costco FY2026 10-K

The 2026 Costco Form 10-K was filed on 2026-10-07 (SEC accession 0000909832-26-000093). The source is Part II, Item 8, printed page 37, **Consolidated Statements of Income**. Each cell in the library was checked against this statement. The final column mapping is FY2026 ending 2026-08-30, FY2025 ending 2025-08-31 and FY2024 ending 2024-09-01. Each amount uses USD millions. Total revenue includes membership fees and has a different row from net sales. Filed amounts are distinct from simulated or live market data. [SEC filing](https://www.sec.gov/Archives/edgar/data/909832/000090983226000093/cost-20260830.htm) · [EDGAR index](https://www.sec.gov/Archives/edgar/data/909832/0000909832-26-000093-index.html)

The question fixture was drafted before changing the filing index (Git blob `ccf99c4f3b8138fbec5bbcb9e76f5a7ac80f176a`). The old index scored 8/18, including two mixed-company queries with an incomplete citation set. The new index scored 18/18 in local and live mode. The supported section tests 9 cases with exact citation sets. Nine negative cases cover outside currencies, periods, metrics, geography or comparison scope and used no live model. The live test made 9 requests. See the [per-question record](../../docs/evals/phase2-costco-live.json). The existing 16 citation questions and the 57 method questions were also rerun. The latter kept Recall@3 at 45/45, MRR@3 at 0.9667 and empty retrieval at 9/12 for no-answer cases.

From the repository root, run `node evals/retrieval/citation-check.cjs --costco` or add `--live` on the operator host. These questions verify functionality for a new document and the selected question forms. No independent user measurements are included.


## New reporting period · Costco FY2026 Form 10-Q

Costco filed the 10-Q on 2026-06-03 (SEC accession 0000909832-26-000051). The unaudited income statement in Part I, Item 1, printed page 3, contains separate columns for 12 and 36 weeks. The fiscal Q3 dates for FY2026 and FY2025 are 2026-05-10 and 2025-05-11. Both the quarter and the fiscal year-to-date columns use those same dates. For example, FY2026 consolidated revenue was USD 70,527 million for 12 weeks and USD 207,431 million for 36 weeks. [SEC filing](https://www.sec.gov/Archives/edgar/data/909832/000090983226000051/cost-20260510.htm) · [EDGAR index](https://www.sec.gov/Archives/edgar/data/909832/000090983226000051/0000909832-26-000051-index.htm)

The [quarterly cases](quarterly-cases.json) were fixed before updating the index (Git blob `914f23f3d36148a61ff07d38bad0d3013cd6182e`). The old index passed 13/22, missed eight supported interim questions and returned annual revenue for one underspecified year-to-date question. The revised index passed 22/22 locally and in [the real DeepSeek replay](../../docs/evals/phase2-quarterly-live.json). Nine supported questions made nine provider requests, and the 13 unsupported questions made zero. Both existing annual suites continued to pass all 34 cases. The original 57 methodology questions scored 45/45 at Recall@3, 0.9778 at MRR@3 and 9/12 for empty retrieval on unsupported questions.

From the repository root, run `node evals/retrieval/citation-check.cjs --quarterly`; use `--live` in a configured provider environment. The catalog covers this filing's current and comparative Q3 columns. No other quarter was added. These cases test exact citations on developer-authored questions.
