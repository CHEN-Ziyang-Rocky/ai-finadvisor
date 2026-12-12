const { discoverStatementScopes, parseStatementScope } = require("./statementScopes");
const { parsePage, parsePages, tableHeader, reviewHoldings } = require("./review");

const header = "Ticker Shares Price Market Value";
const asOf = "Statement date 2026-11-30 USD";
const listed = new Set(["AAPL", "MSFT"]);
const page = (pageNumber, ...text) => ({ pageNumber, lines: text.map((line) => ({ text: line })) });
const scan = (...pages) => discoverStatementScopes(pages, tableHeader);
const draft = (section) => parseStatementScope(section, parsePage, parsePages);

test("isolates sibling stock sections and accounts with a repeated ticker", () => {
  const result = scan(
    page(1, asOf, "Account 111-110001", "Stocks", header, "AAPL 2 150 300", "MSFT 1 100 100",
      "Total Stocks 400", "Bonds", header, "AAPL 9 100 900", "Total Bonds 900",
      "Equities", header, "AAPL 5 150 750", "Equities Total 750", "Cash", "Total Account 3000"),
    page(2, "Account 222-220002", asOf, "Stocks", header, "AAPL 3 150 450", "Total Holdings 2000", "Total Stocks 450"),
  );
  expect(result.requiresSelection).toBe(true);
  expect(result.accounts.map((account) => account.label)).toEqual(["Account 1 · ending 0001", "Account 2 · ending 0002"]);
  expect(result.accounts[1].sections).toEqual([]);
  expect(result.accounts[0].sections.map((section) => [
    section.label, reviewHoldings(draft(section), listed).total,
  ])).toEqual([["Stocks", 400], ["Equities", 750]]);
  const first = draft(result.accounts[0].sections[0]);
  expect(first.rows.map((row) => [row.ticker, row.pageNumber, row.line])).toEqual([["AAPL", 1, 4], ["MSFT", 1, 5]]);
  expect(result.accounts[0].sections[0].pages[0].rowLines).toEqual([4, 5]);
  expect(JSON.stringify(result)).not.toMatch(/111-110001|222-220002/);
});

test("uses a stock subtotal with an account-qualified table even without a Stocks heading", () => {
  const result = scan(
    page(1, asOf, "Account #111-110001", header, "AAPL 2 150 300", "Total Stocks 300"),
    page(2, "Holdings Account 222-220002", asOf, header, "AAPL 3 150 450", "Total Stocks 450"),
  );
  expect(result.requiresSelection).toBe(true);
  expect(result.accounts.flatMap(({ sections }) => sections.map((section) =>
    reviewHoldings(draft(section), listed).total))).toEqual([300, 450]);
});

test("preserves the explicit common-stock subtotal instead of a later aggregate", () => {
  const result = scan(page(7, "July 31, 2015 USD", "Holdings (continued) Account 111-111111", "Stocks",
    header, "C ommon Stocks", "AAPL 25 100 2500", "MSFT -2 100 -200", "Total Common Stock 2300",
    "Preferred Stocks", "AAPL 11 100 1100", "Total Preferred Stock 1100", "Total Stocks 3400"));
  const [section] = result.accounts[0].sections;
  expect(section.label).toBe("Common stocks");
  expect(section.pages[0].rowLines).toEqual([5, 6]);
  expect(draft(section).total).toBe("2300");
  expect(() => reviewHoldings(draft(section), listed)).toThrow(/short positions/);
});

test("uses the enclosing Stocks subtotal for a lone subtype, with no neighboring asset rows", () => {
  const report = page(21, asOf, "Holdings Account 222-222222", "Core Account", "Total Core Account 2000",
    "Stocks", header, "COMMON STOCK", "AAPL 30 100 3000", "Total Stocks 3000", "Bonds");
  const [section] = scan(report).accounts[0].sections;
  expect(draft(section).total).toBe("3000");
  report.lines.splice(8, 0, { text: "Preferred Stocks" }, { text: "AAPL 50 200 10000" });
  expect(scan(report).accounts[0].sections).toEqual([]);
});

test("continues matching explicitly identified chapters and restores tax-lot source locations", () => {
  const lots = "Ticker | Row Type | Tax Lot ID | Shares | Price | Market Value";
  const result = scan(
    page(4, asOf, "Account 111-100001", "Stocks", lots, "AAPL | summary | | 3 | 100 | 300",
      "AAPL | lot | X1 | 1 | 100 | 100"),
    page(5, asOf, "Holdings (continued) Account 111-100001", lots, "AAPL | lot | X2 | 2 | 100 | 200",
      "MSFT | summary | | 1 | 100 | 100", "Total Stocks 400", "Cash"),
  );
  const stock = draft(result.accounts[0].sections[0]);
  const [apple, microsoft] = stock.rows;
  expect(apple.sources).toEqual([
    { pageNumber: 4, line: 4, kind: "summary" },
    { pageNumber: 4, line: 5, kind: "lot" },
    { pageNumber: 5, line: 3, kind: "lot" },
  ]);
  expect(microsoft.line).toBe(4);
  expect(reviewHoldings(stock, listed).total).toBe(400);
});

test("account and nonstock headings close incomplete stock sections", () => {
  const result = scan(page(2, asOf, "Account 1111", "Stocks", header, "AAPL 2 100 200",
    "Account 2222", "Bonds", header, "AAPL 5 100 500", "Total Stocks 700",
    "Short positions", "Stocks", header, "AAPL 2 150 300", "Total Stocks 300"));
  expect(result.requiresSelection).toBe(true);
  expect(result.accounts.flatMap((item) => item.sections)).toEqual([]);
});

test("a conflicting currency inside a selected equity section still blocks imports", () => {
  const result = scan(page(1, asOf, "Account 1111", "Equities", header, "USD", "AAPL 1 100 100",
    "HKD", "MSFT 1 100 100", "Total Equities 200"));
  const detected = draft(result.accounts[0].sections[0]);
  expect(detected.blocked).toBe(true);
  expect(() => reviewHoldings(detected, listed)).toThrow(/unscaled USD/);
});

test("an account or generic subtotal never substitutes for a stock subtotal", () => {
  const result = scan(page(1, asOf, "Account 1111", "Stocks", header, "AAPL 1 100 100",
    "Total Account 100", "Total 100"));
  expect(result.accounts[0].sections).toEqual([]);
  expect(scan(page(1, asOf, header, "AAPL 1 100 100", "Total Stocks 100")).requiresSelection).toBe(false);
});

test("guards against unrelated pages joining active holdings", () => {
  const result = scan(
    page(3, asOf, "Account 111-110001", "Stocks", header, "AAPL 2 150 300"),
    page(4, header, "MSFT 1 100 100", "Total Stocks 400"),
  );
  expect(result.accounts[0].sections).toEqual([]);
});

test("does not infer a new section belongs to an account from earlier pages", () => {
  const result = scan(
    page(2, asOf, "Account 1111", "Stocks", header, "AAPL 1 100 100", "Total Stocks 100"),
    page(3, asOf, "Stocks", header, "AAPL 2 100 200", "Total Stocks 200"),
  );
  expect(result.accounts.map((item) => [item.label, item.sections.map((section) =>
    reviewHoldings(draft(section), listed).total)])).toEqual([["Account 1", [100]], ["Statement", [200]]]);
});

test("requires an explicit continuation for identical masked account IDs", () => {
  const first = page(1, asOf, "Account ****4321", "Stocks", header, "AAPL 1 100 100");
  const next = page(2, asOf, "Account ****4321", "Stocks", header, "MSFT 1 100 100", "Total Stocks 200");
  const split = scan(first, next);
  expect(split.accounts.map((item) => item.label)).toEqual(["Account 1 · ending 4321", "Account 2 · ending 4321"]);
  expect(split.accounts[0].sections).toEqual([]);
  expect(() => reviewHoldings(draft(split.accounts[1].sections[0]), listed)).toThrow(/one cent/);
  next.lines[1].text = "Holdings (continued) Account ****4321";
  expect(reviewHoldings(draft(scan(first, next).accounts[0].sections[0]), listed).total).toBe(200);
});
