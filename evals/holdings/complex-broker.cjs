// Normal browser acceptance of original fictional statements and optional public sample input.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const [origin, output, build] = process.argv.slice(2);
const combined = ["Symbol/Description", "Quantity", "Market Price", "Market Value", "Cost Basis"];
const rows = [["APPLE INC (AAPL)", "2", "150.00", "300.00", "270.00"],
  ["MICROSOFT CORP (MSFT)", "1", "100.00", "100.00", "90.00"]];
const lotHeaders = ["Symbol", "Level of Detail", "Lot ID", "Quantity", "Market Price", "Market Value", "Cost Basis"];
const lots = [["AAPL", "Lot", "L1", "1", "150.00", "150.00", "120.00"],
  ["AAPL", "Lot", "L2", "1", "150.00", "150.00", "130.00"],
  ["MSFT", "Lot", "M1", "1", "100.00", "100.00", "90.00"]];
const summaryLots = [["AAPL", "Summary", "", "2", "150.00", "300.00", "250.00"],
  ...lots.slice(0, 2), ["MSFT", "Summary", "", "1", "100.00", "100.00", "90.00"], lots[2]];
const fixtures = [
  { id: "combined_identity", headers: combined, rows, expected: "reviewable" },
  { id: "stacked_headers", headers: combined, rows, stacked: true, expected: "reviewable" },
  { id: "summary_and_lots", headers: lotHeaders, rows: summaryLots, expected: "reviewable", lotTrace: true },
  { id: "lots_only", headers: lotHeaders, rows: lots, expected: "reviewable", lotTrace: true },
  { id: "ambiguous_identity", headers: combined, rows: [["APPLE INC", ...rows[0].slice(1)], rows[1]], expected: "blocked" },
  { id: "summary_lot_mismatch", headers: lotHeaders,
    rows: summaryLots.map((row, i) => i === 2 ? [...row.slice(0, 3), "2", "150.00", "300.00", "130.00"] : row), expected: "blocked" },
  { id: "duplicate_lot_id", headers: lotHeaders,
    rows: lots.map((row, i) => i === 1 ? [row[0], row[1], "L1", ...row.slice(3)] : row), expected: "blocked" },
  { id: "missing_lot_id", headers: lotHeaders,
    rows: lots.map((row, i) => i === 1 ? [row[0], row[1], "", ...row.slice(3)] : row), expected: "blocked" },
  { id: "wrong_subtotal", headers: combined, rows, total: "401.00", expected: "blocked" },
];
const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
async function pdf(browser, fixture) {
  const page = await browser.newPage();
  try {
    const header = fixture.stacked
      ? '<tr><th rowspan="2">Symbol/Description</th><th rowspan="2">Quantity</th><th>Market</th><th>Market</th><th>Cost</th></tr><tr><th>Price</th><th>Value</th><th>Basis</th></tr>'
      : '<tr>' + fixture.headers.map(h => '<th>' + escape(h) + '</th>').join('') + '</tr>';
    await page.setContent('<style>body{margin:60px;font:18px Arial}p{margin:30px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;white-space:nowrap;padding:12px 20px 12px 0;vertical-align:top}th{font-weight:400}</style>' +
      '<h1>Fictional stock holdings</h1><p>Statement date 2026-11-30 USD</p><table>' + header + fixture.rows.map(row =>
        '<tr>' + row.map(cell => '<td>' + escape(cell) + '</td>').join('') + '</tr>').join('') +
      '</table><p>Total Stocks ' + (fixture.total || '400.00') + '</p>');
    return await page.pdf({ width: "1600px", height: "1000px", printBackground: true });
  } finally { await page.close(); }
}

async function main() {
  if (!origin) throw Error("Supply the simulator site origin.");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ acceptDownloads: true, serviceWorkers: "block" });
    page.setDefaultTimeout(60000);
    if (build) await page.route(origin + "/**", async route => {
      const url = new URL(route.request().url()), asset = path.join(build, url.pathname);
      if (url.pathname.startsWith("/static/") && existsSync(asset)) return route.fulfill({ path: asset });
      if (route.request().resourceType() === "document" && !url.pathname.startsWith("/api/"))
        return route.fulfill({ path: path.join(build, "index.html") });
      return route.continue();
    });
    await page.goto(origin + "/demo");
    await page.getByRole("button", { name: "Try Demo", exact: true }).click();
    await page.waitForURL("**/user");
    await page.goto(origin + "/tools/simulator");
    await page.getByText("Restored saved demo result.", { exact: false }).waitFor();
    await page.getByRole("tab", { name: "Configure" }).click();
    await page.getByRole("button", { name: "Import holdings from a file" }).click();
    const writes = [], observations = [];
    page.on("request", r => { if (["POST", "PUT", "PATCH", "DELETE"].includes(r.method())) writes.push(new URL(r.url()).pathname); });
    async function examine(fixture, buffer, sourcePage = 1) {
      const item = { id: fixture.id, expected: fixture.expected, source_kind: fixture.public ? "publisher_sample" : "synthetic",
        source_page: sourcePage, sha256: createHash("sha256").update(buffer).digest("hex") };
      try {
        await page.getByLabel("Recognition language").selectOption("eng");
        await page.getByLabel("Holdings statement").setInputFiles({ name: fixture.id + ".pdf", mimeType: "application/pdf", buffer });
        await page.getByRole("status").waitFor({ state: "hidden" });
        if (sourcePage > 1) {
          const selector = page.locator("select").filter({ has: page.getByRole("option", { name: String(sourcePage), exact: true }) });
          await selector.selectOption(String(sourcePage));
          await page.getByRole("status").waitFor({ state: "hidden" });
        }
        const account = page.getByRole("combobox", { name: "Statement account", exact: true });
        if (fixture.public && await account.count()) {
          const label = (await account.locator("option").allTextContents()).find(text => /1111/.test(text));
          assert(label, "The p7 stock section needs its original account.");
          await account.selectOption({ label });
          const section = page.getByRole("combobox", { name: "Stock section", exact: true });
          const stockLabel = (await section.locator("option").allTextContents())
            .map(text => text.trim()).find(text => /page 7$/i.test(text));
          assert(stockLabel, "The p7 common stock section is missing.");
          await section.selectOption({ label: stockLabel });
        }
        const method = page.locator("p").filter({ hasText: /PDF text · Page/ }).last();
        item.method = await method.count() ? await method.textContent() : null;
        item.observed_page = Number(item.method?.match(/ · Page (\d+) of/)?.[1]) || null;
        item.rows = [];
        for (let n = 1; n <= await page.getByLabel(/^Ticker · \d+$/).count(); n++) {
          const row = { ticker: await page.getByLabel("Ticker · " + n, { exact: true }).inputValue() };
          for (const [field, label] of [["qty", "Quantity"], ["price", "Price (USD)"], ["value", "Market value (USD)"]])
            row[field] = await page.getByLabel(label + " · " + n, { exact: true }).inputValue();
          item.rows.push(row);
        }
        const use = page.getByRole("button", { name: "Use reviewed holdings", exact: true });
        const confirm = page.getByRole("checkbox", { name: /checked every holding/ });
        item.requires_confirmation = await use.count() === 0 || await use.isDisabled();
        if (await confirm.count() && await confirm.isEnabled()) await confirm.check();
        item.actual = await use.count() && await use.isEnabled() ? "reviewable" : "blocked";
        item.alerts = await page.getByRole("alert").allTextContents();
        if (fixture.lotTrace) {
          for (const summary of await page.locator("summary").filter({ hasText: /tax lots? consolidated/ }).all())
            await summary.click();
        }
        item.source_links = await page.getByRole("button", { name: /(?:Source|Check source|Tax lot|Position summary).*line/i }).allTextContents();
        item.passed = item.actual === item.expected && item.requires_confirmation && item.observed_page === sourcePage;
        if (fixture.public) {
          const apple = item.rows.find(row => row.ticker === "AAPL");
          item.apple_prefill_verified = apple?.qty === "25.00" && apple.price === "525.31" && apple.value === "$13,132.75";
          item.passed &&= item.apple_prefill_verified && item.alerts.some(alert => /mixed rows or short positions/.test(alert));
        }
        if (fixture.expected === "reviewable") {
          item.passed &&= item.rows.length === 2 && item.rows.every((r, i) => r.ticker === ["AAPL", "MSFT"][i] &&
            Number(r.qty) === [2, 1][i] && Number(r.price) === [150, 100][i] && Number(r.value) === [300, 100][i]);
          item.passed &&= item.source_links.length >= 2;
          if (fixture.lotTrace) {
            item.lot_source_buttons = await page.getByRole("button", { name: /^Tax lot \d+ · line \d+$/ }).allTextContents();
            item.position_source_buttons = await page.getByRole("button", { name: /^Position summary · line \d+$/ }).allTextContents();
            item.passed &&= item.lot_source_buttons.length === 3 && item.position_source_buttons.length === (fixture.id === "summary_and_lots" ? 2 : 0);
            const secondLot = page.getByRole("button", { name: /^Tax lot 2 · line \d+$/ }).first();
            await secondLot.click();
            item.source_preview_preserved_amount = Number(await page.getByLabel("Market value (USD) · 1", { exact: true }).inputValue()) === 300;
            item.passed &&= item.source_preview_preserved_amount;
          }
          if (item.passed && fixture.id === "summary_and_lots") {
            const pending = page.waitForEvent("download");
            await page.getByRole("button", { name: "Export reviewed CSV", exact: true }).click();
            const stream = await (await pending).createReadStream(), chunks = [];
            for await (const chunk of stream) chunks.push(chunk);
            const csv = Buffer.concat(chunks).toString("utf8");
            assert.match(csv, /2026-11-30,USD,AAPL,2,150,300,0\.75/);
            assert.match(csv, /2026-11-30,USD,MSFT,1,100,100,0\.25/);
            item.csv_verified = true;
            await use.click();
            await page.getByText(/Using reviewed holdings dated 2026-11-30/).waitFor();
            item.simulator_applied = true;
          }
        }
      } catch (error) { item.passed = false; item.error = error.message; }
      observations.push(item);
      const discard = page.getByRole("button", { name: "Discard file", exact: true });
      if (await discard.count()) await discard.click();
    }
    for (const fixture of fixtures) await examine(fixture, await pdf(browser, fixture));
    if (process.env.FINADVISOR_FIDELITY_SAMPLE) await examine({ id: "fidelity_original_page7_short", public: true, expected: "blocked" }, readFileSync(process.env.FINADVISOR_FIDELITY_SAMPLE), 7);
    const result = { at: new Date().toISOString(), scope: "normal demo UI, explicit fictional combined headings and tax-lot rows",
      source_urls: ["https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7",
        "https://www.ibkrguides.com/reportingreference/reportguide/open%20positionsfq.htm"],
      passed: observations.filter(r => r.passed).length, total: observations.length,
      no_file_upload_requests: writes.length === 0, outgoing_writes: writes, observations };
    const json = JSON.stringify(result, null, 2) + "\n";
    if (output) writeFileSync(output, json);
    process.stdout.write(json);
    if (result.passed !== result.total || writes.length) process.exitCode = 1;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
