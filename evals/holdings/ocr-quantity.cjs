// Compare two versions of the real browser reader on identical fictional files.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { parsePage, reviewHoldings } = require("../../frontend/src/holdings/review");

const [directory, site, output, baseline = "9c476be"] = process.argv.slice(2);
const allowed = new Set(["AAPL", "MSFT"]);
const number = value => value?.trim() ? Number(value.replace(/[$,]/g, "")) : NaN;
const readFixtureList = dir => JSON.parse(readFileSync(path.join(dir, "gold.json"), "utf8"));

function score(lines, expected) {
  const draft = parsePage(lines);
  const expectedQuantities = expected.rows.filter(row => Object.hasOwn(row, "qty")).length;
  const correctQuantities = expected.rows.filter((row, index) =>
    Object.hasOwn(row, "qty") && number(draft.rows[index]?.qty) === number(row.qty)
  ).length;
  let accepted = false;
  let correctHoldings = null;
  try {
    const portfolio = reviewHoldings(draft, allowed);
    accepted = true;
    correctHoldings = portfolio.checked.length === expected.rows.length && portfolio.checked.every((row, index) => {
      const given = expected.rows[index];
      return row.ticker === given.ticker &&
        (given.qty == null || row.quantity === number(given.qty)) &&
        Math.abs(row.value - Number(given.value ?? Number(given.qty) * Number(given.price))) <= 0.005;
    });
  } catch {
    // The acceptance result reports whether the unchanged portfolio checks passed.
  }
  return {
    accepted,
    correctHoldings,
    expectedQuantities,
    correctQuantities,
    quantities: draft.rows.map(row => ({ ticker: row.ticker, quantity: row.qty })),
    rereads: lines.flatMap((line, index) =>
      line.quantityCorrection ? [{ line: index + 1, ...line.quantityCorrection }] : []
    ),
  };
}

function summarize(results, stage) {
  return results.reduce((summary, row) => {
    const result = row[stage];
    summary.quantities += result.expectedQuantities;
    summary.correct_quantities += result.correctQuantities;
    summary.valid_accepted += Number(row.valid && result.accepted && result.correctHoldings);
    summary.invalid_accepted += Number(!row.valid && result.accepted);
    summary.rereads += result.rereads.length;
    return summary;
  }, { quantities: 0, correct_quantities: 0, valid_accepted: 0, invalid_accepted: 0, rereads: 0 });
}

(async () => {
  if (!directory || !site || !output)
    throw Error("Usage: node evals/holdings/ocr-quantity.cjs <fixtures> <site> <report.json> [baseline]");
  const origin = new URL(site).origin;
  const reader = "/static/holdings-v1/reader.js";
  const baselineSource = execFileSync("git", ["show", `${baseline}:frontend/scripts/holdings/reader.mjs`], {
    cwd: path.resolve(__dirname, "../.."),
    encoding: "utf8",
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const writes = [];
    await page.route(`${origin}${reader}?quantity-baseline`, route =>
      route.fulfill({ contentType: "application/javascript", body: baselineSource })
    );
    await page.goto(origin + "/manifest.json");
    page.on("request", request => {
      if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method())) writes.push(request.url());
    });
    const cases = [];
    for (const expected of readFixtureList(directory)) {
      const bytes = readFileSync(path.join(directory, expected.file));
      const read = await page.evaluate(async ({ encoded, name, readerURL }) => {
        const file = new File([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], name);
        const baseline = await import(readerURL + "?quantity-baseline");
        const candidate = await import(readerURL + "?layout=5");
        const before = await baseline.readHoldingsPage(file);
        const after = await candidate.readHoldingsPage(file, 1, undefined, "eng", { includePreview: false });
        return { before: before.lines, after: after.lines, method: after.method, has_preview: after.preview !== null };
      }, { encoded: bytes.toString("base64"), name: expected.file, readerURL: reader });
      assert.equal(read.has_preview, false, `No preview expected during section discovery: ${expected.file}`);
      assert.equal(read.after.length, read.before.length, `OCR source line count changed: ${expected.file}`);
      for (const [index, line] of read.after.entries()) {
        const original = read.before[index];
        assert.deepEqual(line.box, original.box, `Source highlight changed: ${expected.file}`);
        const changed = line.words.flatMap((word, position) =>
          word.text !== original.words[position]?.text ? [{ original: original.words[position]?.text, corrected: word.text }] : []
        );
        assert.deepEqual(changed, line.quantityCorrection ? [line.quantityCorrection] : [],
          `A cell changed with no one-cell source trace: ${expected.file}`);
      }
      cases.push({
        file: expected.file,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        valid: expected.valid,
        method: read.method,
        before: score(read.before, expected),
        after: score(read.after, expected),
      });
    }
    const result = {
      scope: "Fictional USD and foreign-currency text PDFs, PNGs, JPEGs and scanned PDFs",
      baseline,
      cases: cases.length,
      before: summarize(cases, "before"),
      after: summarize(cases, "after"),
      no_file_upload_requests: writes.length === 0,
      results: cases,
    };
    writeFileSync(output, JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify({ ...result, results: undefined }, null, 2));
    assert.equal(result.no_file_upload_requests, true);
    assert.equal(result.after.invalid_accepted, 0, "An invalid fixture was accepted.");
    assert.equal(result.after.valid_accepted, cases.filter(row => row.valid).length);
    assert.equal(result.after.correct_quantities, result.after.quantities);
    assert.ok(result.after.correct_quantities >= result.before.correct_quantities);
    assert.ok(cases.every(row => !row.valid || row.after.correctHoldings === true));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
