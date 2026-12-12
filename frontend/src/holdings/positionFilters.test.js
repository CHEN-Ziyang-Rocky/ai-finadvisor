const { inspectPositionRows, positionCurrency, signedPositionNumber } = require("./positionFilters");
const { reviewHoldings } = require("./review");

const date = "2026-11-30";
const eligible = new Set(["AAPL", "MSFT", "NVDA"]);
const row = (ticker, currency, qty, price, value, other = {}) => ({ ticker, currency, qty, price, value, ...other });
const longTotal = (value, other = {}) => ({ currency: "USD", kind: "long", value, ...other });
const netTotal = (value, other = {}) => ({ currency: "USD", kind: "net", value, ...other });
const inspect = (rows, totals, options = {}) => inspectPositionRows({ rows, totals, date, ...options }, eligible);

test("classifies explicit native currencies and previews only reconciled USD long holdings", () => {
  const result = inspect([
    row("AAPL", "USD", "2", "150", "300"),
    row("NVDA", "港幣", "1", "100", "100"),
    row("MSFT", "USD", "2", "100", "200", { sideLabel: "Short" }),
  ], [longTotal("300")]);
  expect(result.currencies).toEqual(["HKD", "USD"]);
  expect(result.rows.map(({ currency, side, status }) => [currency, side, status])).toEqual([
    ["USD", "long", "eligible"], ["HKD", "long", "excluded"], ["USD", "short", "excluded"],
  ]);
  expect(reviewHoldings(result.draft, eligible)).toMatchObject({ total: 300, tickers: ["AAPL"], weights: [1] });
  expect(result.reconciliation).toMatchObject({ kind: "long", printedTotal: 300, shortValue: 0, longValue: 300 });
});

test("reconciles a signed native net subtotal by adding back verified USD short values only", () => {
  const result = inspect([
    row("AAPL", "USD", "2", "150", "300", { line: 2, pageNumber: 5 }),
    row("MSFT", "USD", "−4", "100", "($400)", { line: 3, pageNumber: 5 }),
    row("NVDA", "EUR", "-2", "100", "-200"),
  ], [netTotal("-$100", { line: 4, pageNumber: 5 })]);
  expect(reviewHoldings(result.draft, eligible).total).toBe(300);
  expect(result.reconciliation).toEqual({
    kind: "net", currency: "USD", printedTotal: -100, shortValue: 400, longValue: 300, line: 4, pageNumber: 5,
  });
});

test("a USD-long subtotal accepts short direction from positive magnitudes, but net needs a signed source value", () => {
  const holdings = [
    row("AAPL", "USD", "2", "150", "300"),
    row("MSFT", "USD", "2", "100", "200", { sideLabel: "空頭" }),
  ];
  expect(inspect(holdings, [longTotal("300")]).draft).not.toBeNull();
  const blocked = inspect(holdings, [netTotal("100")]);
  expect(blocked.draft).toBeNull();
  expect(blocked.reason).toMatch(/signed market value/);
});

test("uses signed quantity to recognize a short and blocks conflicting source labels", () => {
  const apple = row("AAPL", "USD", "2", "150", "300");
  const short = row("MSFT", "USD", "(2)", "100", "200");
  const valid = inspect([apple, short], [longTotal("300")]);
  expect(valid.rows[1]).toMatchObject({ side: "short", status: "excluded" });
  expect(inspect([apple, short], [netTotal("100")]).draft).toBeNull();
  const conflicting = inspect([apple, { ...short, issue: "The row currency disagrees with its group." }], [longTotal("300")]);
  expect(conflicting.draft).toBeNull();
  expect(conflicting.rows[1]).toMatchObject({ side: "short", status: "review", reason: "The row currency disagrees with its group." });
});

test("does not omit USD longs with unsupported stock symbols or ambiguous currency and side", () => {
  const apple = row("AAPL", "USD", "2", "150", "300");
  for (const other of [
    row("OTHER", "USD", "1", "50", "50"),
    row("MSFT", "$", "1", "50", "50"),
    row("MSFT", "USD", "-1", "50", "-50", { sideLabel: "Long" }),
    row("MSFT", "USD", "1", "50", "", { requiresNativeValue: true }),
  ]) {
    const result = inspect([apple, other], [longTotal("300")]);
    expect(result.rows[1].status).toBe("review");
    expect(result.draft).toBeNull();
  }
});

test("rejects unrelated currencies, mismatching subtotals and amounts before later covered rows", () => {
  const holdings = [row("AAPL", "USD", "2", "150", "300", { pageNumber: 4, line: 5 })];
  for (const totals of [
    [{ ...longTotal("300"), currency: "CAD" }],
    [longTotal("301")],
    [longTotal("300", { pageNumber: 3, line: 40 })],
    [longTotal("300", { pageNumber: 4, line: 4 })],
    [longTotal("300"), longTotal("300")],
  ]) {
    const blocked = inspect(holdings, totals);
    expect(blocked.draft).toBeNull();
    expect(blocked.rows[0].status).toBe("review");
  }
  expect(inspect(holdings, [longTotal("300", { pageNumber: 4, line: 6 })]).draft).not.toBeNull();
});

test("consolidates tax lots on each side separately and ignores shares of the same ticker in other currencies", () => {
  const apple = (qty, value, kind, lotRef) =>
    row("AAPL", "USD", qty, "150", value, { kind, lotRef });
  const result = inspect([
    apple("2", "300", "summary"), apple("1", "150", "lot", "L1"), apple("1", "150", "lot", "L2"),
    apple("-2", "-300", "summary"), apple("-1", "-150", "lot", "S1"), apple("-1", "-150", "lot", "S2"),
    row("AAPL", "AUD", "3", "150", "450"),
  ], [netTotal("0")]);
  expect(reviewHoldings(result.draft, eligible)).toMatchObject({ tickers: ["AAPL"], total: 300 });
  expect(result.reconciliation.shortValue).toBe(300);
  expect(result.draft.rows[0].lotCount).toBe(2);
});

test("preserves structural rejection reasons and never validates converted base values", () => {
  const holdings = [row("AAPL", "USD", "2", "150", "300")];
  expect(inspect(holdings, [longTotal("300")], { blocked: "Table dates conflict." }).reason)
    .toBe("Table dates conflict.");
  expect(inspect([{ ...holdings[0], value: "", requiresNativeValue: true }], [longTotal("300")]).draft)
    .toBeNull();
});

test("matches exact currency labels and valid signed amounts", () => {
  expect(["USD", "US dollars", "ＨＫＤ", "CAD", "Base currency USD", "$", "HKD in thousands"].map(positionCurrency))
    .toEqual(["USD", "USD", "HKD", "CAD", "", "", ""]);
  expect(signedPositionNumber("($1,200.50)", true)).toBe(-1200.5);
  expect(signedPositionNumber("$−100", true)).toBe(-100);
  expect(signedPositionNumber("2", true)).toBe(2);
  expect(signedPositionNumber("(-1)", false)).toBeNaN();
});
