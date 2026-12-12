// Exercise native-currency and position-side review in the browser with fictional statements.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const [origin, output, build] = process.argv.slice(2);
const statementDate = "2026-11-30";
const rows = [
  ["AAPL", "USD", "Long", "2", "150.00", "300.00", "300.00"],
  ["MSFT", "USD", "Long", "1", "100.00", "100.00", "100.00"],
  ["NVDA", "USD", "Short", "-1", "100.00", "(100.00)", "-100.00"],
  ["0700", "HKD", "Long", "3", "260.00", "780.00", "100.00"],
];
const directTotal = "Total Stocks USD Long 400.00";
const replaceRow = (ticker, cells) => rows.map(row => row[0] === ticker ? cells : row);

async function statement(browser, positions, subtotal, grouped = false) {
  const printPage = await browser.newPage();
  try {
    const headers = grouped ? ["Ticker", "Quantity", "Close Price", "Market Value"] :
      ["Ticker", "Currency", "Side", "Quantity", "Close Price", "Market Value", "Base Value"];
    const table = `<table><tr>${headers.map(name => `<th>${name}</th>`).join("")}</tr>${
      positions.map(row => typeof row === "string" ? `<tr><td colspan="${headers.length}">${row}</td></tr>` :
        `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")
    }</table>`;
    await printPage.setContent("<style>body{margin:48px;font:18px Arial}p{margin:16px 0}" +
      "table{width:100%;table-layout:fixed;border-collapse:collapse}" +
      "th,td{text-align:left;padding:7px 0}th{font-weight:400}</style>" +
      `<p>Statement date ${statementDate}</p><p>Account 111-100001</p><p>Stocks</p>${table}<p>${subtotal}</p>`);
    return await printPage.pdf({ width: "1200px", height: "950px", printBackground: true });
  } finally {
    await printPage.close();
  }
}

async function main() {
  if (!origin) throw Error("Supply the simulator site origin.");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 960 }, acceptDownloads: true, serviceWorkers: "block" });
    page.setDefaultTimeout(14000);
    if (build) await page.route(origin + "/**", async route => {
      const url = new URL(route.request().url());
      const asset = path.join(build, url.pathname);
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

    const observations = [], outgoingWrites = [];
    page.on("request", request => {
      if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) outgoingWrites.push(new URL(request.url()).pathname);
    });
    const account = page.getByRole("combobox", { name: "Statement account", exact: true });
    const section = page.getByRole("combobox", { name: "Stock section", exact: true });
    const panel = page.getByRole("region", { name: "Position eligibility", exact: true });
    const table = page.getByRole("table", { name: "Position eligibility", exact: true });
    const currency = page.getByLabel("Position currency filter", { exact: true });
    const side = page.getByLabel("Position side filter", { exact: true });
    const use = page.getByRole("button", { name: "Use reviewed holdings", exact: true });
    const confirm = page.getByRole("checkbox", { name: /checked every holding/i });
    const exportCsv = page.getByRole("button", { name: "Export reviewed CSV", exact: true });
    const tickerInputs = page.getByLabel(/^Ticker · \d+$/);
    const reading = page.getByRole("status").filter({ hasText: /reading|finding stock sections/i });
    const statementFile = page.getByLabel("Holdings statement");

    async function choose(select, pattern) {
      await select.waitFor();
      const labels = (await select.locator("option").allTextContents()).map(label => label.trim());
      const label = labels.find(item => pattern.test(item));
      assert(label, `Missing option ${pattern} among ${labels.join(", ")}`);
      await select.selectOption({ label });
    }
    async function load(buffer, name, originalPage = 1) {
      await statementFile.setInputFiles({ name: name + ".pdf", mimeType: "application/pdf", buffer });
      await page.getByText(/PDF text · Page 1 of /).waitFor();
      await reading.waitFor({ state: "hidden" });
      if (originalPage > 1) {
        const pageSelector = page.locator("select").filter({ has: page.getByRole("option", { name: String(originalPage), exact: true }) });
        await pageSelector.selectOption(String(originalPage));
        await reading.waitFor({ state: "hidden" });
        await page.getByText(new RegExp(`PDF text · Page ${originalPage} of `)).waitFor();
      }
      if (!await account.count()) {
        await page.getByRole("button", { name: "Find accounts and stock sections", exact: true }).click();
        await reading.waitFor({ state: "hidden" });
      }
      await choose(account, originalPage === 1 ? /0001/ : /1111/);
      await choose(section, originalPage === 1 ? /^Stocks\b/i : /page 7$/i);
      await reading.waitFor({ state: "hidden" });
    }
    async function checkBlocked() {
      assert(!await use.count() || await use.isDisabled(), "Unreconciled report must not be importable.");
      assert(!await exportCsv.count() || await exportCsv.isDisabled(), "Unreconciled report must not export a reviewed CSV.");
      assert(!await confirm.count() || await confirm.isDisabled(), "Unreconciled report must not be confirmable.");
      assert.equal(await panel.getByText("Can import", { exact: true }).count(), 0, "Blocked rows must not be labeled importable.");
    }
    async function checkImportedRows() {
      assert.deepEqual(await tickerInputs.evaluateAll(inputs => inputs.map(input => input.value)), ["AAPL", "MSFT"]);
      const subtotal = page.getByLabel("Source holdings subtotal (USD)", { exact: true });
      assert.equal(Number(await subtotal.inputValue()), 400);
      assert.equal(await subtotal.getAttribute("readonly"), "");
    }
    const rowFor = ticker => table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: ticker, exact: true }) });
    async function checkRow(ticker, expected) {
      const row = rowFor(ticker);
      await row.waitFor();
      for (const cell of expected) {
        if (cell instanceof RegExp) assert.match(await row.innerText(), cell);
        else assert(await row.getByRole("cell", { name: cell, exact: true }).count(), `${ticker} missing ${cell}`);
      }
    }
    async function run(id, buffer, check, originalPage = 1) {
      const item = { id, source_page: originalPage, sha256: createHash("sha256").update(buffer).digest("hex") };
      try {
        await load(buffer, id, originalPage);
        await check(item);
        item.passed = true;
      } catch (error) {
        item.passed = false;
        item.error = error.message;
        item.alerts = await page.getByRole("alert").allTextContents();
        item.positions = await table.count() ? await table.getByRole("row").allTextContents() : [];
      } finally {
        observations.push(item);
        const discard = page.getByRole("button", { name: "Discard file", exact: true });
        if (await discard.count()) await discard.click();
      }
    }

    await run("mixed_currencies_and_sides", await statement(browser, rows, directTotal), async item => {
      await table.waitFor();
      await checkRow("AAPL", ["USD", "Long", /Can import/]);
      await checkRow("MSFT", ["USD", "Long", /Can import/]);
      await checkRow("NVDA", ["USD", "Short", /Excluded/, /100\.00/]);
      await checkRow("0700", ["HKD", "Long", /Excluded/, /780\.00/]);
      assert.match(await panel.innerText(), /4 of 4 rows shown\. 2 of 4 rows can import\./);
      await checkImportedRows();
      assert(await use.isDisabled(), "Import requires user confirmation.");
      await currency.selectOption("HKD");
      assert.equal(await rowFor("AAPL").count(), 0);
      await checkRow("0700", ["HKD", "Long"]);
      assert.match(await panel.innerText(), /1 of 4 rows shown\. 2 of 4 rows can import\./);
      await side.selectOption("short");
      assert.equal(await rowFor("0700").count(), 0);
      assert.match(await panel.innerText(), /0 of 4 rows shown/);
      await currency.selectOption("USD");
      await checkRow("NVDA", ["USD", "Short", /Excluded/]);
      assert.equal(await rowFor("AAPL").count(), 0);
      const source = panel.getByRole("button", { name: /^Source for NVDA · (?:page 1, )?line \d+$/i });
      await source.click();
      await page.getByTestId("holding-source-highlight").waitFor();
      item.source = (await source.getAttribute("aria-label")) || (await source.innerText()).trim();
      await panel.getByRole("button", { name: /^Source for USD subtotal · (?:page 1, )?line \d+$/i }).click();
      await checkImportedRows();
      item.filters_change_import = false;
      await confirm.check();
      assert(await use.isEnabled());
      const pending = page.waitForEvent("download");
      await exportCsv.click();
      const stream = await (await pending).createReadStream(), chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      assert.deepEqual(Buffer.concat(chunks).toString("utf8").trim().split(/\r?\n/).slice(1), [
        statementDate + ",USD,AAPL,2,150,300,0.75",
        statementDate + ",USD,MSFT,1,100,100,0.25",
      ]);
      item.csv_verified = true;
      await use.click();
      await page.getByText(/Using reviewed holdings dated 2026-11-30/).waitFor();
      item.simulator_applied = true;
    });

    await run("signed_usd_net_subtotal", await statement(browser, rows, "Total Stocks USD Net 300.00"), async item => {
      await checkImportedRows();
      const values = await panel.innerText();
      assert.match(values, /Printed USD net subtotal[\s\S]*300/);
      assert.match(values, /USD short value added back[\s\S]*100/);
      assert.match(values, /USD long subtotal for import[\s\S]*400/);
      item.reconciled_usd_long = 400;
    });

    const groupedRows = [
      "USD", ["AAPL", "2", "150.00", "300.00"], ["MSFT", "1", "100.00", "100.00"],
      ["NVDA", "-1", "100.00", "-100.00"], "Total USD 300.00",
      "HKD", ["0700", "3", "260.00", "780.00"],
    ];
    await run("currency_group_headings_and_signed_rows", await statement(browser, groupedRows, "Total HKD 780.00", true), async item => {
      await checkImportedRows();
      await checkRow("AAPL", ["USD", "Long", /Can import/]);
      await checkRow("NVDA", ["USD", "Short", /Excluded/]);
      await checkRow("0700", ["HKD", "Long", /Excluded/]);
      assert.match(await panel.innerText(), /Printed USD net subtotal[\s\S]*300/);
      assert.match(await panel.innerText(), /USD long subtotal for import[\s\S]*400/);
      item.reconciled_usd_long = 400;
    });

    const rejected = [
      { id: "unqualified_stock_subtotal", rows, total: "Total Stocks 400.00", reason: /subtotal/i },
      { id: "wrong_usd_long_subtotal", rows, total: "Total Stocks USD Long 401.00", reason: /reconcile|match|401/i },
      { id: "contradictory_position_side", rows: replaceRow("NVDA", ["NVDA", "USD", "Long", "-1", "100.00", "(100.00)", "-100.00"]),
        total: directTotal, ticker: "NVDA", reason: /Needs review|contradic|conflict/i },
      { id: "converted_value_only", rows: replaceRow("AAPL", ["AAPL", "USD", "Long", "2", "150.00", "", "300.00"]),
        total: directTotal, ticker: "AAPL", reason: /native value is missing alongside a separate base-currency value/i },
      { id: "unsupported_usd_long_in_subtotal", rows: [...rows, ["UNLISTED", "USD", "Long", "1", "50.00", "50.00", "50.00"]],
        total: "Total Stocks USD Long 450.00", ticker: "UNLISTED", reason: /Excluded|Needs review|eligible/i },
    ];
    for (const fixture of rejected) {
      await run(fixture.id, await statement(browser, fixture.rows, fixture.total), async item => {
        if (fixture.ticker) await checkRow(fixture.ticker, [fixture.reason]);
        else assert.match(await panel.innerText(), fixture.reason);
        await checkBlocked();
        item.result = "blocked";
      });
    }

    if (process.env.FINADVISOR_FIDELITY_SAMPLE) {
      await run("fidelity_original_short_without_explicit_usd_subtotal",
        readFileSync(process.env.FINADVISOR_FIDELITY_SAMPLE), async item => {
          // Preview the original position but do not certify its unqualified subtotal.
          if (await table.count()) await checkRow("AAPL", [/13,132\.75/]);
          else {
            await tickerInputs.first().waitFor();
            assert.equal(await tickerInputs.first().inputValue(), "AAPL");
          }
          assert(!await use.count() || await use.isDisabled());
          assert(!await confirm.count() || await confirm.isDisabled());
          item.result = "blocked";
        }, 7);
    }
    if (process.env.FINADVISOR_IBKR_SAMPLE_PAGES) {
      const sample = readFileSync(process.env.FINADVISOR_IBKR_SAMPLE_PAGES);
      const item = {
        id: "ibkr_original_pages_6_and_7_without_usd_stock_subtotal",
        source_page: 6,
        sha256: createHash("sha256").update(sample).digest("hex"),
      };
      try {
        await statementFile.setInputFiles({ name: "ibkr-sample-pages-6-7.pdf", mimeType: "application/pdf", buffer: sample });
        await page.getByText(/PDF text · Page 1 of 2/).waitFor();
        await reading.waitFor({ state: "hidden" });
        await page.getByRole("button", { name: "Find accounts and stock sections", exact: true }).click();
        await reading.waitFor({ state: "hidden" });
        await account.waitFor();
        await choose(account, /^Statement$/);
        const option = (await section.locator("option").allTextContents()).map(label => label.trim()).find(label => /^Stocks\b/i.test(label));
        if (option) await section.selectOption({ label: option });
        await checkBlocked();
        item.result = "blocked";
        item.stock_scope_detected = Boolean(option);
        item.passed = true;
      } catch (error) {
        item.passed = false;
        item.error = error.message;
        item.alerts = await page.getByRole("alert").allTextContents();
      } finally {
        observations.push(item);
        const discard = page.getByRole("button", { name: "Discard file", exact: true });
        if (await discard.count()) await discard.click();
      }
    }

    const result = {
      at: new Date().toISOString(),
      scope: "simulator demo review of native currencies and position sides in one stock section",
      source_urls: [
        "https://www.ibkrguides.com/reportingreference/reportguide/open%20positionsfq.htm",
        "https://www.interactivebrokers.com/images/common/Statements/sample_consolidated_detailed.pdf#page=6",
        "https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7",
      ],
      passed: observations.filter(item => item.passed).length, total: observations.length,
      no_file_upload_requests: outgoingWrites.length === 0, outgoing_writes: outgoingWrites, observations,
    };
    const json = JSON.stringify(result, null, 2) + "\n";
    if (output) writeFileSync(output, json);
    process.stdout.write(json);
    if (result.passed !== result.total || outgoingWrites.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
