// Exercise account and stock section isolation through the simulator with fictional statements.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const [origin, output, build] = process.argv.slice(2);
const stocks = [["AAPL", 2, 150, 300], ["MSFT", 1, 100, 100]];
const bonds = [["AAPL", 1, 999, 999]];
const equities = [["AAPL", 5, 150, 750]];
const secondStocks = [["AAPL", 3, 150, 450]];
const firstAccount = "111-100001";
const secondAccount = "222-200002";
const statementDate = "2026-11-30";

function section(title, rows, subtotal) {
  const headers = ["Ticker", "Shares", "Price", "Market Value"];
  return `<p>${title}</p><table><tr>${headers.map(name => `<th>${name}</th>`).join("")}</tr>${
    rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")
  }</table><p>${subtotal}</p>`;
}

function account(number, sections) {
  return `<p>Statement date ${statementDate} USD</p><p>Account ${number}</p>${sections.join("")}`;
}

async function statement(browser, pages) {
  const printPage = await browser.newPage();
  try {
    await printPage.setContent("<style>body{margin:48px;font:18px Arial}article+article{break-before:page}" +
      "p{margin:12px 0}table{width:100%;table-layout:fixed;border-collapse:collapse}" +
      "th,td{text-align:left;padding:6px 0}th{font-weight:400}</style>" +
      pages.map(content => `<article>${content}</article>`).join(""));
    return await printPage.pdf({ width: "1200px", height: "1100px", printBackground: true });
  } finally { await printPage.close(); }
}

async function main() {
  if (!origin) throw Error("Supply the simulator site origin.");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 960 }, acceptDownloads: true, serviceWorkers: "block" });
    page.setDefaultTimeout(25000);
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
    const accountSelect = page.getByRole("combobox", { name: "Statement account", exact: true });
    const sectionSelect = page.getByRole("combobox", { name: "Stock section", exact: true });
    const use = page.getByRole("button", { name: "Use reviewed holdings", exact: true });
    const confirm = page.getByRole("checkbox", { name: /checked every holding/ });
    async function loadReport(buffer, name, scan = true) {
      await page.getByLabel("Holdings statement").setInputFiles({ name: name + ".pdf", mimeType: "application/pdf", buffer });
      await page.getByRole("status").waitFor({ state: "hidden" });
      if (scan) {
        await page.getByRole("button", { name: "Find accounts and stock sections", exact: true }).click();
        await page.getByRole("status").waitFor({ state: "hidden", timeout: 90000 });
      }
      await accountSelect.waitFor();
    }
    async function options(select) {
      return (await select.locator("option").allTextContents()).slice(1).map(label => label.trim());
    }
    async function choose(select, pattern) {
      const match = (await options(select)).find(label => pattern.test(label));
      assert(match, "No matching option for " + pattern);
      await select.selectOption({ label: match });
      return match;
    }
    async function noConfirmation() {
      assert(await use.count() === 0 || await use.isDisabled());
    }
    async function checkRows(expected, subtotal) {
      await page.getByLabel("Ticker · 1", { exact: true }).waitFor();
      assert.equal(await page.getByLabel(/^Ticker · \d+$/).count(), expected.length);
      for (const [i, [ticker, shares, price, value]] of expected.entries()) {
        assert.equal(await page.getByLabel("Ticker · " + (i + 1), { exact: true }).inputValue(), ticker);
        for (const [field, amount] of [["Quantity", shares], ["Price (USD)", price], ["Market value (USD)", value]])
          assert.equal(Number(await page.getByLabel(field + " · " + (i + 1), { exact: true }).inputValue()), amount);
      }
      const field = page.getByLabel("Source holdings subtotal (USD)", { exact: true });
      assert.equal(Number(await field.inputValue()), subtotal);
      assert.equal(await field.getAttribute("readonly"), "");
    }
    async function run(id, buffer, check, scan = true) {
      const item = { id, sha256: createHash("sha256").update(buffer).digest("hex") };
      try {
        await loadReport(buffer, id, scan);
        await check(item);
        item.passed = true;
      } catch (error) {
        item.passed = false;
        item.error = error.message;
        item.alerts = await page.getByRole("alert").allTextContents();
        item.accounts = await accountSelect.count() ? await options(accountSelect) : [];
        item.sections = await sectionSelect.count() ? await options(sectionSelect) : [];
      } finally {
        observations.push(item);
        const discard = page.getByRole("button", { name: "Discard file", exact: true });
        if (await discard.count()) await discard.click();
      }
    }
    const firstPage = account(firstAccount, [
      section("Stocks", stocks, "Total Stocks 400.00"),
      section("Bonds", bonds, "Total Bonds 999.00"),
      section("Equities", equities, "Total Equities 750.00"),
      section("Cash", [["USD", 739, 1, 739]], "Total Cash 739.00"),
      "<p>Total Account 2888.00</p>",
    ]);
    const secondPage = account(secondAccount, [section("Stocks", secondStocks, "Total Stocks 450.00")]);
    await run("two_accounts_mixed_assets", await statement(browser, [firstPage, secondPage]), async item => {
      item.accounts = await options(accountSelect);
      assert.equal(item.accounts.length, 2);
      assert(!item.accounts.some(label => label.includes(firstAccount) || label.includes(secondAccount)));
      await noConfirmation();
      await choose(accountSelect, /0001/);
      item.sections = await options(sectionSelect);
      assert.equal(item.sections.length, 2);
      assert(!item.sections.some(label => /bonds|cash/i.test(label)));
      await choose(sectionSelect, /^Stocks\b/i);
      await checkRows(stocks, 400);
      await noConfirmation();
      await confirm.check();
      assert(await use.isEnabled());

      await choose(sectionSelect, /^Equities\b/i);
      await checkRows(equities, 750);
      await noConfirmation();
      assert(!await confirm.isChecked());
      await confirm.check();
      await choose(accountSelect, /0002/);
      await noConfirmation();
      await choose(sectionSelect, /^Stocks\b/i);
      await page.getByText(/PDF text · Page 2 of 2/).waitFor();
      await checkRows(secondStocks, 450);
      assert(!await confirm.isChecked());
      item.confirmation_reset = true;
      const source = page.getByRole("button", { name: /(?:Check source|Source) · page 2, line \d+/i });
      await source.click();
      await page.getByTestId("holding-source-highlight").waitFor();
      item.source = (await source.textContent()).trim();

      await confirm.check();
      const pending = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export reviewed CSV", exact: true }).click();
      const stream = await (await pending).createReadStream(), chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const csv = Buffer.concat(chunks).toString("utf8").trim();
      assert.deepEqual(csv.split(/\r?\n/).slice(1), [statementDate + ",USD,AAPL,3,150,450,1"]);
      item.csv_verified = true;
      await use.click();
      await page.getByText(/Using reviewed holdings dated 2026-11-30/).waitFor();
      item.value_usd = 450;
      item.simulator_applied = true;
    });
    await run("two_accounts_same_page", await statement(browser, [
      account(firstAccount, [section("Stocks", stocks, "Total Stocks 400.00")]) + secondPage,
    ]), async item => {
      assert.equal((await options(accountSelect)).length, 2);
      await choose(accountSelect, /0002/);
      await choose(sectionSelect, /^Stocks\b/i);
      await checkRows(secondStocks, 450);
      item.rows = [secondStocks[0][0]];
      item.value_usd = 450;
    }, false);
    await run("wrong_section_subtotal", await statement(browser, [
      account(firstAccount, [section("Stocks", stocks, "Total Stocks 401.00"), section("Bonds", bonds, "Total Bonds 999.00")]),
    ]), async item => {
      await choose(accountSelect, /0001/);
      await choose(sectionSelect, /^Stocks\b/i);
      await page.getByRole("alert").filter({ hasText: /reconcile|subtotal/i }).last().waitFor();
      await noConfirmation();
      assert(await confirm.isDisabled());
      item.result = "blocked";
    }, false);
    await run("account_total_not_stock_subtotal", await statement(browser, [
      account(firstAccount, [section("Stocks", stocks, "Total Account 400.00"), section("Bonds", bonds, "Total Bonds 999.00")]),
    ]), async item => {
      assert.equal((await options(sectionSelect)).length, 0);
      await noConfirmation();
      await page.getByRole("alert").filter({ hasText: /no stock section with its own subtotal/i }).waitFor();
      item.result = "blocked";
    }, false);
    if (process.env.FINADVISOR_FIDELITY_SAMPLE) {
      await run("fidelity_public_accounts_short_preserved", readFileSync(process.env.FINADVISOR_FIDELITY_SAMPLE), async item => {
        item.accounts = await options(accountSelect);
        await choose(accountSelect, /1111/);
        await choose(sectionSelect, /page 7$/i);
        await page.getByText(/PDF text · Page 7 of/).waitFor();
        await page.getByRole("alert").filter({ hasText: /short positions/i }).waitFor();
        await noConfirmation();
        await choose(accountSelect, /2222/);
        item.second_stock_options = await options(sectionSelect);
        assert(item.second_stock_options.some(label => /page 21$/i.test(label)));
        item.result = "short blocked";
      });
    }
    if (process.env.FINADVISOR_OCR_SAMPLE) {
      const buffer = readFileSync(process.env.FINADVISOR_OCR_SAMPLE);
      const item = { id: "ocr_quantity_reread", sha256: createHash("sha256").update(buffer).digest("hex") };
      try {
        await page.getByLabel("Holdings statement").setInputFiles({ name: "shares.png", mimeType: "image/png", buffer });
        await page.getByText(/Image OCR · Page 1 of 1/).waitFor();
        const correction = page.getByText(/^Quantity reread from the image: 1 → 11\./).last();
        await correction.waitFor();
        assert.equal(await page.getByLabel("Quantity · 1", { exact: true }).inputValue(), "11");
        await page.getByRole("button", { name: /^Check source · line \d+$/i }).first().click();
        await page.getByTestId("holding-source-highlight").waitFor();
        await noConfirmation();
        await confirm.check();
        assert(await use.isEnabled());
        item.visible_correction = (await correction.textContent()).trim();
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
      at: new Date().toISOString(), scope: "public demo import with masked accounts and section-specific subtotals",
      publisher_reference: "https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/sample-new-fidelity-acnt-stmt.pdf#page=7",
      passed: observations.filter(item => item.passed).length, total: observations.length,
      no_file_upload_requests: outgoingWrites.length === 0, outgoing_writes: outgoingWrites, observations,
    };
    const json = JSON.stringify(result, null, 2) + "\n";
    if (output) writeFileSync(output, json);
    process.stdout.write(json);
    if (result.passed !== result.total || outgoingWrites.length) process.exitCode = 1;
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
