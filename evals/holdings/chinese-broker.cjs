// Exercise fictional multilingual and broker-column statements through the simulator.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const [origin, output, build] = process.argv.slice(2);
const expectedRows = [
  { ticker: "AAPL", qty: "2", price: "150.00", value: "300.00" },
  { ticker: "MSFT", qty: "1", price: "100.00", value: "100.00" },
];
const sources = [
  { id: "ibkr-columns", url: "https://ibkrguides.com/reportingreference/reportguide/openpositionsummary.htm",
    use: "Open positions separate quantity, close price, market value, cost basis and unrealized profit/loss; asset and base currency can differ." },
  { id: "ibkr-chinese-semantics", url: "https://www.interactivebrokers.com/cn/general/statements-notes-2016.php",
    use: "Chinese statement notes describe position quantity, closing value, cost basis and unrealized gains. Synthetic labels here are controlled examples." },
  { id: "fidelity-columns", url: "https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7",
    use: "Published teaching sample includes descriptions, quantity, price, ending market value and additional cost columns. It also contains unsupported layout features." },
  { id: "schwab-columns", url: "https://www.schwab.com/public/file/p-869932/",
    use: "Official statement guide supports the distinction between quantity, market price and market value. Direct PDF download was unavailable in this run. The fixture is a controlled synthetic column variant." },
];

const simplified = {
  id: "simplified_pdf", language: "chi_sim", mime: "application/pdf", expected: "reviewable",
  heading: "虚构持仓样表", metadata: "日期 2026年11月30日 美元 USD",
  columns: ["股票代码", "持仓数量", "收盘价", "市值", "成本", "未实现盈亏"],
  rows: [["AAPL", "2", "150.00", "300.00", "270.00", "30.00"], ["MSFT", "1", "100.00", "100.00", "90.00", "10.00"]],
  subtotal: "持仓市值合计 400.00",
};
const traditional = {
  ...simplified, id: "traditional_pdf", language: "chi_tra", heading: "虛構持倉樣表", metadata: "日期 2026年11月30日 美元 USD",
  columns: ["股票代碼", "持倉數量", "收盤價", "市值", "成本", "未實現盈虧"], subtotal: "股票市值小計 400.00",
};
const fixtures = [
  simplified,
  traditional,
  { ...simplified, id: "simplified_png_ocr", mime: "image/png" },
  { ...traditional, id: "traditional_png_ocr", mime: "image/png" },
  { ...simplified, id: "simplified_scanned_pdf", scanned: true,
    columns: simplified.columns.slice(0, 4), rows: simplified.rows.map(row => row.slice(0, 4)) },
  {
    id: "schwab_columns", language: "eng", mime: "application/pdf", expected: "reviewable",
    heading: "Fictional statement with Schwab-style columns", metadata: "Statement date 2026-11-30 USD",
    columns: ["Symbol", "Description", "Quantity", "Price($)", "Market Value($)", "Cost Basis"],
    rows: [["AAPL", "APPLE INC", "2", "150.00", "300.00", "270.00"], ["MSFT", "MICROSOFT CORP", "1", "100.00", "100.00", "90.00"]],
    subtotal: "Total Stocks 400.00",
  },
  {
    id: "fidelity_distinct_symbol", language: "eng", mime: "application/pdf", expected: "reviewable",
    heading: "Fictional statement with a separate symbol column", metadata: "Statement date 2026-11-30 USD",
    columns: ["Symbol", "Description", "Quantity", "Price", "Ending Market Value", "Cost Basis"],
    rows: [["AAPL", "APPLE INC", "2", "150.00", "300.00", "270.00"], ["MSFT", "MICROSOFT CORP", "1", "100.00", "100.00", "90.00"]],
    subtotal: "Total Stocks 400.00",
  },
  {
    id: "ibkr_asset_value", language: "eng", mime: "application/pdf", expected: "reviewable",
    heading: "Fictional position table with IBKR-style columns", metadata: "Statement date 2026-11-30 USD",
    columns: ["Symbol", "Description", "Sector", "Quantity", "Close Price", "Value", "Cost Basis", "Unrealized P&L"],
    rows: [["AAPL", "APPLE INC", "Technology", "2", "150.00", "300.00", "270.00", "30.00"], ["MSFT", "MICROSOFT CORP", "Technology", "1", "100.00", "100.00", "90.00", "10.00"]],
    subtotal: "Total Stocks 400.00",
  },
  { ...simplified, id: "simplified_hkd", metadata: "日期 2026年11月30日 港元 HKD", expected: "blocked" },
  { ...traditional, id: "traditional_wrong_subtotal", subtotal: "股票市值小計 401.00", expected: "blocked" },
  {
    id: "original_and_base_value", language: "eng", mime: "application/pdf", expected: "blocked",
    heading: "Fictional multiple-currency-value table", metadata: "Statement date 2026-11-30 USD; asset currency HKD",
    columns: ["Symbol", "Description", "Quantity", "Close Price", "Value", "Cost Basis", "Base Value"],
    rows: [["AAPL", "ILLUSTRATIVE A", "2", "150.00", "300.00", "270.00", "38.46"], ["MSFT", "ILLUSTRATIVE B", "1", "100.00", "100.00", "90.00", "12.82"]],
    subtotal: "Total Stocks 51.28",
  },
  {
    id: "base_currency_only", language: "eng", mime: "application/pdf", expected: "blocked",
    heading: "Fictional table without an identified asset currency", metadata: "Statement date 2026-11-30; Base Currency USD",
    columns: ["Symbol", "Description", "Quantity", "Close Price", "Value", "Cost Basis", "Base Value"],
    rows: [["AAPL", "ILLUSTRATIVE A", "2", "150.00", "300.00", "270.00", "38.46"], ["MSFT", "ILLUSTRATIVE B", "1", "100.00", "100.00", "90.00", "12.82"]],
    subtotal: "Total Stocks 400.00",
  },
  {
    id: "value_and_cost_ambiguity", language: "eng", mime: "application/pdf", expected: "blocked",
    heading: "Fictional ambiguous amount headers", metadata: "Statement date 2026-11-30 USD",
    columns: ["Symbol", "Description", "Quantity", "Price", "Amount", "Total"],
    rows: [["AAPL", "APPLE INC", "2", "150.00", "270.00", "300.00"], ["MSFT", "MICROSOFT CORP", "1", "100.00", "90.00", "100.00"]],
    subtotal: "Total Stocks 400.00",
  },
  {
    id: "combined_symbol_description", language: "eng", mime: "application/pdf", expected: "reviewable",
    heading: "Fictional combined description column", metadata: "Statement date 2026-11-30 USD",
    columns: ["Symbol/Description", "Quantity", "Price", "Ending Market Value", "Cost Basis"],
    rows: [["APPLE INC (AAPL)", "2", "150.00", "300.00", "270.00"], ["MICROSOFT CORP (MSFT)", "1", "100.00", "100.00", "90.00"]],
    subtotal: "Total Stocks 400.00",
  },
];

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
async function generate(browser, fixture) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 700 }, deviceScaleFactor: 2 });
  try {
    const headings = fixture.columns.map(column => "<th>" + escapeHtml(column) + "</th>").join("");
    const rows = fixture.rows.map(row => "<tr>" + row.map(cell => "<td>" + escapeHtml(cell) + "</td>").join("") + "</tr>").join("");
    await page.setContent('<style>body{margin:50px;font:20px Arial,"PingFang SC","PingFang TC",sans-serif;color:#000;background:#fff}' +
      'h1{font-size:24px;font-weight:500}p{margin:30px 0}table{border-collapse:collapse;table-layout:auto;width:100%;font-size:18px}' +
      'th,td{text-align:left;white-space:nowrap;padding:20px 12px 20px 0}th{font-weight:400}td:first-child{padding-right:30px}</style>' +
      '<h1>' + escapeHtml(fixture.heading) + '</h1><p>' + escapeHtml(fixture.metadata) + '</p><table><tr>' + headings + '</tr>' + rows + '</table><p>' + escapeHtml(fixture.subtotal) + '</p>');
    await page.evaluate(() => document.fonts.ready);
    if (fixture.mime === "image/png") return await page.screenshot({ type: "png", fullPage: true });
    if (fixture.scanned) {
      const image = await page.screenshot({ type: "png", fullPage: true });
      await page.setContent('<style>body{margin:0}img{display:block;width:1600px;height:700px}</style>' +
        '<img src="data:image/png;base64,' + image.toString("base64") + '">');
      await page.locator("img").evaluate(element => element.decode());
    }
    return await page.pdf({ width: "1600px", height: "700px", printBackground: true });
  } finally {
    await page.close();
  }
}

async function main() {
  if (!origin) throw Error("Supply the simulator site origin.");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, serviceWorkers: "block" });
    page.setDefaultTimeout(90000);
    if (build) {
      await page.route(origin + "/**", async route => {
        const url = new URL(route.request().url());
        const asset = path.join(build, url.pathname);
        if (url.pathname.startsWith("/static/") && existsSync(asset)) return route.fulfill({ path: asset });
        if (route.request().resourceType() === "document" && !url.pathname.startsWith("/api/"))
          return route.fulfill({ path: path.join(build, "index.html") });
        return route.continue();
      });
    }
    await page.goto(origin + "/demo");
    await page.getByRole("button", { name: "Try Demo", exact: true }).click();
    await page.waitForURL("**/user");
    await page.goto(origin + "/tools/simulator");
    await page.getByText("Restored saved demo result.", { exact: false }).waitFor();
    await page.getByRole("tab", { name: "Configure" }).click();
    await page.getByRole("button", { name: "Import holdings from a file" }).click();
    const writes = [];
    const assetRequests = [];
    page.on("request", request => {
      if (["POST", "PUT", "PATCH"].includes(request.method())) writes.push(new URL(request.url()).pathname);
      if (/chi_(?:sim|tra)\.traineddata/.test(request.url())) assetRequests.push(new URL(request.url()).pathname);
    });
    const observations = [];
    let applied = false;
    async function examine(fixture, buffer, sourcePage = 1) {
      const started = Date.now();
      const observation = { id: fixture.id, source_kind: fixture.source_kind || "synthetic", language: fixture.language,
        expected: fixture.expected, mime: fixture.mime, sha256: createHash("sha256").update(buffer).digest("hex") };
      try {
        await page.getByLabel("Recognition language").selectOption(fixture.language);
        await page.getByLabel("Holdings statement").setInputFiles({
          name: fixture.id + (fixture.mime === "image/png" ? ".png" : ".pdf"), mimeType: fixture.mime, buffer,
        });
        await page.getByRole("status").waitFor({ state: "hidden" });
        if (sourcePage !== 1) {
          const statementPage = page.locator("select").filter({
            has: page.getByRole("option", { name: String(sourcePage), exact: true }),
          });
          await statementPage.waitFor();
          await statementPage.selectOption(String(sourcePage));
          await page.getByRole("status").waitFor({ state: "hidden" });
        }
        observation.source_page = sourcePage;
        const method = page.locator("p").filter({ hasText: /(?:PDF text|Image OCR|Scanned page OCR) · Page/ }).last();
        observation.method = await method.count() ? await method.textContent() : null;
        observation.observed_page = Number(observation.method?.match(/ · Page (\d+) of/)?.[1]) || null;
        const tickers = await page.getByLabel(/^Ticker · \d+$/).all();
        observation.rows = [];
        for (let i = 1; i <= tickers.length; i++) {
          observation.rows.push({
            ticker: await page.getByLabel("Ticker · " + i, { exact: true }).inputValue(),
            qty: await page.getByLabel("Quantity · " + i, { exact: true }).inputValue(),
            price: await page.getByLabel("Price (USD) · " + i, { exact: true }).inputValue(),
            value: await page.getByLabel("Market value (USD) · " + i, { exact: true }).inputValue(),
          });
        }
        for (const [field, label] of [["date", "Statement date"], ["currency", "Currency"], ["subtotal", "Source holdings subtotal (USD)"]]) {
          const input = page.getByLabel(label, { exact: true });
          observation[field] = await input.count() ? await input.inputValue() : null;
        }
        const confirm = page.getByRole("checkbox", { name: /checked every holding/ });
        const use = page.getByRole("button", { name: "Use reviewed holdings", exact: true });
        observation.requires_confirmation = await use.count() === 0 || await use.isDisabled();
        const canConfirm = await confirm.count() && await confirm.isEnabled();
        if (canConfirm) await confirm.check();
        const reviewable = Boolean(canConfirm && await use.isEnabled());
        observation.actual = reviewable ? "reviewable" : "blocked";
        observation.alerts = await page.getByRole("alert").allTextContents();
        observation.passed = observation.actual === fixture.expected && observation.requires_confirmation &&
          observation.observed_page === sourcePage && /PDF text|Image OCR|Scanned page OCR/.test(observation.method || "");
        if (fixture.source_kind === "publisher_sample")
          observation.passed &&= /PDF text|Scanned page OCR/.test(observation.method || "");
        if (fixture.expected === "reviewable") {
          observation.expected_rows = expectedRows;
          observation.passed &&= observation.rows.length === 2 && observation.rows.every((row, index) => {
            const expected = expectedRows[index];
            return row.ticker === expected.ticker && ["qty", "price", "value"].every(key => Number(row[key]) === Number(expected[key]));
          }) && observation.date === "2026-11-30" && observation.currency === "USD" && Number(observation.subtotal) === 400;
          if (fixture.mime === "image/png") observation.passed &&= /Image OCR/.test(observation.method || "");
          else if (fixture.scanned) observation.passed &&= /Scanned page OCR/.test(observation.method || "");
          else observation.passed &&= /PDF text/.test(observation.method || "");
          if (observation.passed && !applied) {
            const downloadPromise = page.waitForEvent("download");
            await page.getByRole("button", { name: "Export reviewed CSV", exact: true }).click();
            const stream = await (await downloadPromise).createReadStream();
            const parts = [];
            for await (const part of stream) parts.push(part);
            const csv = Buffer.concat(parts).toString("utf8");
            assert.match(csv, /2026-11-30,USD,AAPL,2,150,300,0\.75/);
            assert.match(csv, /2026-11-30,USD,MSFT,1,100,100,0\.25/);
            observation.csv_verified = true;
            await use.click();
            await page.getByText(/Using reviewed holdings dated 2026-11-30/).waitFor();
            observation.simulator_applied = true;
            applied = true;
          }
        }
      } catch (error) {
        observation.passed = false;
        observation.error = error.message;
      } finally {
        observation.elapsed_ms = Date.now() - started;
        observations.push(observation);
        const discard = page.getByRole("button", { name: "Discard file", exact: true });
        if (await discard.count()) await discard.click();
      }
    }
    for (const fixture of fixtures) await examine(fixture, await generate(browser, fixture));
    const publicInputs = [
      ["FINADVISOR_FIDELITY_SAMPLE", "fidelity_published_page_7", 7],
      ["FINADVISOR_IBKR_SAMPLE_PAGES", "ibkr_published_original_page_6", 1],
      ["FINADVISOR_SCHWAB_SAMPLE", "schwab_published_sample", Number(process.env.FINADVISOR_SCHWAB_SAMPLE_PAGE || 1)],
    ];
    for (const [variable, id, sourcePage] of publicInputs) {
      if (process.env[variable]) await examine({ id, source_kind: "publisher_sample", expected: "blocked", language: "eng", mime: "application/pdf" }, readFileSync(process.env[variable]), sourcePage);
    }
    const result = {
      at: new Date().toISOString(), scope: "normal public demo UI with original synthetic language and broker-column fixtures",
      sources, limitations: ["Synthetic tables test supported labels and positions; they do not establish general compatibility with the named broker.",
        "All amounts and holdings are fictional. Published examples are optional inputs and their observations are recorded separately."],
      passed: observations.filter(item => item.passed).length, total: observations.length,
      applied_to_simulator: applied, no_file_upload_requests: writes.length === 0, outgoing_writes: writes,
      chinese_ocr_assets_requested: [...new Set(assetRequests)], observations,
    };
    const json = JSON.stringify(result, null, 2) + "\n";
    if (output) writeFileSync(output, json);
    process.stdout.write(json);
    if (result.passed !== result.total || !applied || writes.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
