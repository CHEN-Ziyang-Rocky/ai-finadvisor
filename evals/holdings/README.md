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

Two Fidelity educational sample PDFs exercise manual review on actual published layouts. The 2015 sample informed the change. The 2011 sample is a second layout from the same publisher. Both pages have additional financial columns or multiple holdings sections. The expected outcome is a manual draft with no automatic subtotal or currency. These samples measure handling of unsupported layouts. They do not measure automatic field accuracy on live brokerage accounts.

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
