// Exercise the two-page import through the simulator, using fictitious PDF statements.
const assert = require("node:assert/strict");
const { existsSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const [origin, output, build] = process.argv.slice(2);
const publicSample = process.env.FINADVISOR_IBKR_SAMPLE_PAGES;
const headers = ["Ticker", "Shares", "Price", "Market Value"];
const first = { heading: "Statement date 2026-11-30 USD", holdings: [["AAPL", 2, 150, 300]] };
const last = { heading: "Holdings continued", holdings: [["MSFT", 1, 100, 100]], total: "Total Stocks 400.00" };
const fixtures = {
  combined: [{ heading: "Illustrative cover" }, first, last],
  early_total: [{ ...first, total: "Total Stocks 300.00" }, last],
  wrong_total: [first, { ...last, total: "Total Stocks 401.00" }],
  duplicate: [first, { ...last, holdings: [["AAPL", 1, 100, 100]] }],
  different_date: [first, { ...last, heading: "Statement date 2026-10-31 USD" }],
  different_currency: [first, { ...last, heading: "Holdings continued CAD" }],
};

async function statement(browser, pages) {
  const printPage = await browser.newPage();
  try {
    const sections = pages.map(({ heading, holdings, total }) =>
      '<section><p>' + heading + '</p>' + (holdings
        ? '<table><tr>' + headers.map(h => '<th>' + h + '</th>').join('') + '</tr>' +
          holdings.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</table>'
        : '') + (total ? '<p>' + total + '</p>' : '') + '</section>');
    await printPage.setContent(
      '<style>body{font:16px Arial}section{padding:1in;break-inside:avoid}section+section{break-before:page}' +
      'table{width:100%;text-align:left}td{width:25%}</style>' + sections.join("")
    );
    return await printPage.pdf({ format: "Letter" });
  } finally {
    await printPage.close();
  }
}

async function main() {
  if (!origin) throw Error("Supply the simulator site origin.");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true, serviceWorkers: "block" });
    page.setDefaultTimeout(25000);
    if (build) {
      // Verify candidate frontend files with the public demo API before publication.
      await page.route(origin + "/**", async route => {
        const url = new URL(route.request().url());
        const asset = path.join(build, url.pathname);
        if (url.pathname.startsWith("/static/") && !url.pathname.startsWith("/static/holdings-v1/") && existsSync(asset)) {
          return route.fulfill({ path: asset });
        }
        if (route.request().resourceType() === "document" && !url.pathname.startsWith("/api/")) {
          return route.fulfill({ path: path.join(build, "index.html") });
        }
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
    page.on("request", req => {
      if (["POST", "PUT", "PATCH"].includes(req.method())) writes.push(new URL(req.url()).pathname);
    });
    async function loadPdf(pages) {
      const buffer = await statement(browser, pages);
      await page.getByLabel("Holdings statement").setInputFiles({ name: "example.pdf", mimeType: "application/pdf", buffer });
    }
    async function combine(firstPage, lastPage) {
      await page.getByLabel("First holdings page").fill(String(firstPage));
      await page.getByLabel("Last holdings page").fill(String(lastPage));
      await page.getByRole("button", { name: "Review selected pages" }).click();
    }
    const use = page.getByRole("button", { name: "Use reviewed holdings" });
    const confirm = page.getByRole("checkbox", { name: /checked every holding/ });
    await loadPdf(fixtures.combined);
    await combine(2, 3);
    await page.getByLabel("Ticker · 2").waitFor();
    assert.equal(await page.getByLabel("Ticker · 1").inputValue(), "AAPL");
    assert.equal(await page.getByLabel("Ticker · 2").inputValue(), "MSFT");
    assert.equal(await page.getByLabel("Source holdings subtotal (USD)").inputValue(), "400.00");
    assert(await use.isDisabled());
    await confirm.check();
    await page.getByLabel("Market value (USD) · 2").fill("101");
    assert(await use.isDisabled());
    await page.getByRole("button", { name: /page 3.*line/i }).first().click();
    await page.getByText(/Page 3 of 3/).waitFor();
    assert.equal(await page.getByLabel("Market value (USD) · 2").inputValue(), "101");
    await page.getByLabel("Market value (USD) · 2").fill("100");
    assert(await use.isDisabled());
    await confirm.check();
    await page.getByLabel("First holdings page").fill("1");
    assert(await use.isDisabled());
    await page.getByLabel("First holdings page").fill("2");
    assert(await use.isDisabled());
    await confirm.check();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export reviewed CSV" }).click();
    const stream = await (await download).createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const csv = Buffer.concat(chunks).toString("utf8");
    assert.match(csv, /2026-11-30,USD,AAPL,2,150,300,0\.75/);
    assert.match(csv, /2026-11-30,USD,MSFT,1,100,100,0\.25/);
    await use.click();
    await page.getByText(/Using reviewed holdings dated 2026-11-30/).waitFor();

    const observations = [{ id: "combined", result: "confirmed", values_usd: [300,100], weights: [0.75,0.25], pages: [2,3] }];
    for (const [id, expected] of [
      ["early_total", /subtotal|total/i],
      ["wrong_total", /reconcile|subtotal/i],
      ["duplicate", /duplicate/i],
      ["different_date", /date/i],
      ["different_currency", /currency|USD/i],
    ]) {
      await loadPdf(fixtures[id]);
      await combine(1, 2);
      const alerts = page.getByRole("alert").filter({ hasText: expected });
      await alerts.last().waitFor();
      assert(await use.count() === 0 || await use.isDisabled());
      observations.push({ id, result: "blocked" });
      await page.getByRole("button", { name: "Discard file" }).click();
    }
    await loadPdf([{ ...first, holdings: [...first.holdings, ...last.holdings], total: "Total 400.00" }]);
    await page.getByLabel("Ticker · 2").waitFor();
    assert(await use.isDisabled());
    await confirm.check();
    assert(await use.isEnabled());
    observations.push({ id: "single_page", result: "verified" });
    await page.getByRole("button", { name: "Discard file" }).click();
    if (publicSample) {
      await page.getByLabel("Holdings statement").setInputFiles(publicSample);
      await combine(1, 2);
      await page.getByRole("alert").filter({ hasText: /currency|USD|stock[- ]table|columns/i }).last().waitFor();
      assert(await use.count() === 0 || await use.isDisabled());
      observations.push({ id: "ibkr_public_sample_pages_6_and_7", result: "blocked" });
    }
    assert.deepEqual(writes, []);
    const result = { scenario: "public demo with synthetic English-language USD files", no_file_upload_requests: true, observations };
    const json = JSON.stringify(result, null, 2) + "\n";
    if (output) writeFileSync(output, json);
    process.stdout.write(json);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
