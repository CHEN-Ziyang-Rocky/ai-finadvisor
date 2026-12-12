# Holdings import evaluation

The fixture generator writes 36 fictitious, single-page USD and foreign-currency statements and their expected fields. It renders nine variations in each of four formats (native PDF, PNG, JPEG and scanned PDF). Variations include shuffled columns, a values-only table, fractional shares, optical blur on raster files, duplicate stocks, a missing price, a mismatched subtotal and a foreign currency.

From the repository root, build the frontend and serve `frontend/build` on a local HTTP port. Install Pillow and ReportLab for the generator, and make Playwright and Chrome available to the evaluation script.

```sh
python3 evals/holdings/generate.py /tmp/holdings-cases --font /path/to/Arial.ttf
node evals/holdings/evaluate.cjs /tmp/holdings-cases http://127.0.0.1:8000 /tmp/holdings-results.json
```

The browser reads each file through the production PDF/OCR code. The evaluator compares parsed stock, quantity, price, value, date, supported currency and subtotal with labels. It repeats parsing on the original text to separate OCR losses from parser losses. For accepted cases it checks each stock and amount, and records false acceptance and rejection against the fixture label. Foreign currencies should leave the supported-currency field empty. Monetary comparisons allow half a cent in the evaluation. The UI independently requires agreement within one cent and explicit confirmation.

[Recorded per-file scores](../../docs/evals/phase4-holdings.json). The cases share a synthetic generator. Accuracy on confidential statements, handwritten notes, arbitrary layouts or languages has not been measured.

## Published brokerage layouts

Two Fidelity educational sample PDFs exercise review on actual published layouts. The 2015 sample validates AAPL's market-value cell and blocks the mixed page. The 2011 sample still requires a manual draft. Both have additional financial columns or multiple holdings sections. The saved historical evaluation records the original manual-review behavior for both pages.

Download the public PDFs into the evaluation directory under the indicated filenames. The evaluator checks their SHA-256 digests and keeps the original documents out of the repository.

- [2015 sample, page 7](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf) — `fa4-source-fidelity.pdf`
- [2011 sample, page 5](https://www.fidelity.com/misc/buffers/pdf/sample-statement.pdf) — `fa4-source-2011.pdf`

```sh
node evals/holdings/broker-samples.cjs /tmp/holdings-cases http://127.0.0.1:8000
```

[Before and after](../../docs/evals/phase4-layout-review.json). In the synthetic evaluation, the `actual` score uses browser text and horizontal word positions. The `oracle` comparison uses perfect text without positions, so a missing interior or trailing cell can remain ambiguous.

## Combining selected PDF pages

The production browser test builds fictitious text PDFs in Chrome and imports them through the simulator. It checks pages 2–3 of a file with a cover page, switches the source preview after editing a row, verifies confirmation is reset, exports and checks CSV weights, and sends the reviewed holdings to the simulator. Early subtotals, a mismatched final subtotal, duplicate symbols, inconsistent dates and a second currency are tested. The browser records outgoing write requests during import and export.

```sh
node evals/holdings/multipage.cjs https://finance.imrocky.com /tmp/holdings-multipage.json
```

For a candidate build, pass `frontend/build` as the third argument to substitute the candidate frontend while using the public demo API. Both runs use the site's existing PDF reader. To include the public IBKR check, set `FINADVISOR_IBKR_SAMPLE_PAGES` to a two-page PDF extracted from pages 6–7 of the publisher sample. The full sample is 45 pages, outside the reader's 32-page limit. The source SHA-256 is `07ac60d23fa485d85216cb1dae4ea7f38df1c0f4905834e1f2dc8d570608fe1f`. The two-page section contains extra columns for cost and base-currency value, alongside holdings in AUD and USD. It requires manual review. [IBKR sample statement](https://www.interactivebrokers.com/images/common/Statements/sample_consolidated_detailed.pdf#page=7) · [IBKR reporting guide](https://ibkrguides.com/reportingreference/reportguide/openpositionsummary.htm)

[Browser observations with the public demo API](../../docs/evals/phase4-multipage.json).

## Chinese and broker column variants

The importer recognizes selected Simplified and Traditional Chinese headers, stock subtotals and dates. The image and scanned PDF path uses English with the selected Chinese Tesseract model. Additional supported layouts have separate ticker and labelled native market-value columns. Cost basis, unrealized gain and base-currency value remain separate. A printout showing only the base currency cannot confirm the unit of the native value.

The browser suite creates fictitious statements, tests every extracted holding field against fixed expected values and uses a confirmed result in the simulator. The Schwab, Fidelity and IBKR variants reproduce selected column labels in controlled layouts. Fidelity's published page 7 contains names with embedded symbols, short shares and multiple asset sections. The IBKR published pages have separate native and converted values and mixed currency. Both are verified as requiring review. Schwab's official guide was available in the search index, while its direct sample download returned an authorization page. [Fidelity sample](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7) · [IBKR sample](https://www.interactivebrokers.com/images/common/Statements/sample_consolidated_detailed.pdf#page=6) · [IBKR Chinese examples](https://www.interactivebrokers.com/download/OmniBrokersGetStarted_CN.pdf#page=39) · [Schwab guide](https://www.schwab.com/public/file/p-869932/#page=8)

```sh
FINADVISOR_FIDELITY_SAMPLE=/tmp/fidelity.pdf FINADVISOR_IBKR_SAMPLE_PAGES=/tmp/ibkr-pages-6-7.pdf \
  node evals/holdings/chinese-broker.cjs https://finance.imrocky.com /tmp/holdings-chinese-broker.json
```

The two publisher files are optional. Extract physical pages 6–7 of the 45-page IBKR report before testing the second input. A third positional argument, `frontend/build`, runs the candidate frontend against the public demo API. [Browser results](../../docs/evals/phase4-chinese-broker.json).

## Complex broker statements

The browser suite generates original fictional PDFs for a combined name and symbol, a two-line header, published-style position summaries with lot rows, and lot rows alone. It checks stocks, quantities, market prices, values, row-source controls, normalized CSV weights and transfer to the simulator. The negative fixtures cover a missing explicit symbol, a lot and summary mismatch, duplicate and missing lot references, and an incorrect stock subtotal. All confirmations are deliberate. The suite records any write requests from the browser during file inspection and export.

The optional Fidelity PDF check uses physical page 7 and requires a correct AAPL prefill and an explicit block on confirmation for the page with short positions and multiple asset sections. IBKR documentation defines the summary and lot distinction used in the fictional fixtures. Broker templates outside the tested cases require separate verification. [Fidelity sample](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7) · [IBKR reporting guide](https://www.ibkrguides.com/reportingreference/reportguide/open%20positionsfq.htm)

```sh
FINADVISOR_FIDELITY_SAMPLE=/tmp/fidelity.pdf \
  node evals/holdings/complex-broker.cjs https://finance.imrocky.com /tmp/holdings-complex.json
```

A third argument, `frontend/build`, substitutes a candidate build. [Recorded browser results](../../docs/evals/phase4-complex-broker.json).

## Statement accounts and asset sections

The browser suite opens a fictional multi-account PDF through the simulator. AAPL appears in both accounts and also in an excluded asset section. The suite checks the selected section's positions, subtotal, source highlight, CSV and simulator handoff. Changing scope clears confirmation. The published Fidelity sample tests account and section detection and blocks the common-stock section containing a short position. [Fidelity account index and holdings](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7) · [IBKR report formats](https://www.interactivebrokers.com/docs/web-api/account-management/reporting/activity-statements)

```sh
FINADVISOR_FIDELITY_SAMPLE=/tmp/fidelity.pdf \
  node evals/holdings/scoped-broker.cjs https://finance.imrocky.com /tmp/statement-scopes.json
```

The publisher sample is optional. Set `FINADVISOR_OCR_SAMPLE` to the generated `png-reordered.png` to check the visible reread notice and source highlight. Append `frontend/build` as the third argument to test the candidate site. [Recorded browser results](../../docs/evals/phase4-statement-scopes.json).

## Scan quantity reread

Both readers see each file generated by the same fixture generator with the same font. The comparison checks every quantity, review eligibility, the unchanged source boxes and whether any field other than the explicitly reread quantity changed. The browser recognizer rereads the digits from the cropped original at two magnifications. Market value and price only validate the independently read result.

```sh
python3 evals/holdings/generate.py /tmp/holdings-ocr --font /path/to/Arial.ttf
node evals/holdings/ocr-quantity.cjs /tmp/holdings-ocr https://finance.imrocky.com /tmp/holdings-ocr-comparison.json
```

The default baseline is `9c476be`. The reported counts apply to these fixtures. [Recorded comparison](../../docs/evals/phase4-ocr-quantity.json).

## Native currencies and position sides

The browser suite combines USD and foreign-currency long and short rows in one fictional stock section. It checks both display filters, row provenance, the printed USD long subtotal, and a signed USD net subtotal with the verified USD short amount added back. It also verifies the amounts in the reviewed CSV and the simulator handoff. Missing or incorrect subtotals, conflicting position sides, missing native values and unsupported USD longs must block confirmation.

```sh
FINADVISOR_FIDELITY_SAMPLE=/tmp/fidelity.pdf FINADVISOR_IBKR_SAMPLE_PAGES=/tmp/ibkr-pages-6-7.pdf \
  node evals/holdings/position-filters.cjs https://finance.imrocky.com /tmp/position-filters.json
```

Both public sample inputs are optional. The IBKR input consists of physical pages 6–7 of the official PDF. Append `frontend/build` as the third argument for the candidate site. [IBKR field definitions](https://www.ibkrguides.com/reportingreference/reportguide/open%20positionsfq.htm) · [Recorded browser results](../../docs/evals/phase4-position-filters.json).
