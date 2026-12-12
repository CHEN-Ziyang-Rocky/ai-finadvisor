const { resolveTaxLots } = require("./taxLots");
const amount = text => {
  if (!/^\d+(?:\.\d{1,8})?$/.test(text)) return NaN;
  return Number(text);
};
const summary = changes => ({ ticker: "AAPL", qty: "3", price: "100", value: "300", line: 2, pageNumber: 2, kind: "summary", ...changes });
const lot = (ref, quantity, changes = {}) => ({
  ticker: "AAPL", qty: String(quantity), price: "100", value: String(quantity * 100),
  line: quantity + 2, pageNumber: 2, kind: "lot", lotRef: ref, ...changes,
});
const resolve = rows => resolveTaxLots(rows, amount);

test("aggregates only explicit, identified lots and retains every source", () => {
  const rows = [lot("2026-01-02", 1), lot("2026-02-03", 2, { pageNumber: 3, line: 1, needsReview: true })];
  expect(resolve(rows)).toEqual([expect.objectContaining({
    ticker: "AAPL", qty: "3", price: "100", value: "300", kind: "summary", lotCount: 2, needsReview: true,
    sources: [{ pageNumber: 2, line: 3, kind: "lot" }, { pageNumber: 3, line: 1, kind: "lot" }],
  })]);
  expect(rows[0].qty).toBe("1");
  expect(rows[1].qty).toBe("2");
});

test("counts a verified position summary once and reconciles all its lots", () => {
  const rows = [summary(), lot("batch-A", 1), lot("batch-B", 2)];
  expect(resolve(rows)).toEqual([expect.objectContaining({
    qty: "3", value: "300", lotCount: 2,
    sources: [{ pageNumber: 2, line: 2, kind: "summary" }, { pageNumber: 2, line: 3, kind: "lot" }, { pageNumber: 2, line: 4, kind: "lot" }],
  })]);
});

test("permits one normal position row with explicitly labelled matching details", () => {
  expect(resolve([summary({ kind: undefined }), lot("batch-A", 1), lot("batch-B", 2)])[0]).toMatchObject({
    qty: "3", value: "300", lotCount: 2,
  });
});

test("ordinary duplicate holdings remain duplicated for shared rejection", () => {
  const rows = [summary({ kind: undefined }), summary({ kind: undefined, line: 8 })];
  const result = resolve(rows);
  expect(result).toEqual(rows);
  expect(result).toHaveLength(2);
  expect(result[0]).not.toHaveProperty("lotCount");
  const { reviewHoldings } = require("./review");
  expect(() => reviewHoldings({ rows: result, date: "2026-11-30", currency: "USD", total: "600" }, new Set(["AAPL"]))).toThrow(/duplicate ticker/);
});

test("preserves distinct stock order and untyped rows", () => {
  const msft = { ticker: "MSFT", qty: "1", price: "50", value: "50", line: 8 };
  expect(resolve([lot("a", 1), msft, lot("b", 2)]).map(row => row.ticker)).toEqual(["AAPL", "MSFT"]);
  expect(resolve([msft])[0]).toBe(msft);
  const untyped = [summary({ kind: undefined }), msft, summary({ kind: undefined, line: 9 })];
  expect(resolve(untyped)).toEqual(untyped);
});

test("accepts source market values without inventing a price", () => {
  const result = resolve([lot("a", 1, { price: "" }), lot("b", 2, { price: "" })]);
  expect(result[0]).toMatchObject({ qty: "3", value: "300", price: "" });
});

test("can calculate lot market value from quantity and labelled market price", () => {
  const result = resolve([lot("a", 1, { value: "" }), lot("b", 2, { value: "" })]);
  expect(result[0]).toMatchObject({ qty: "3", value: "300", price: "100" });
});

test("can verify quantity-only detail under an independently valued summary", () => {
  const result = resolve([summary({ price: "" }), lot("a", 1, { price: "", value: "" }), lot("b", 2, { price: "", value: "" })]);
  expect(result[0]).toMatchObject({ qty: "3", value: "300", price: "" });
});

test("uses a verified summary market price for missing detail valuations", () => {
  const result = resolve([summary(), lot("a", 1), lot("b", 2, { price: "", value: "" })]);
  expect(result[0]).toMatchObject({ qty: "3", value: "300", price: "100" });
});

test("rejects partial detail valuations without a market-price basis", () => {
  expect(() => resolve([summary({ price: "" }), lot("a", 1, { price: "" }), lot("b", 2, { price: "", value: "" })])).toThrow(/partial lot values/);
});

test.each([
  [summary({ qty: "4", price: "", value: "300" }), /quantities do not reconcile/],
  [summary({ qty: "3.000001", price: "", value: "300" }), /quantities do not reconcile/],
  [summary({ price: "", value: "301" }), /values do not reconcile/],
  [summary({ value: "299" }), /summary quantity/],
])("rejects inconsistent summaries", (position, error) => {
  expect(() => resolve([position, lot("a", 1), lot("b", 2)])).toThrow(error);
});

test.each(["qty", "price", "value"])("rejects negative %s rather than offsetting positive lots", field => {
  expect(() => resolve([lot("a", 1), lot("b", 2, { [field]: "-100" })])).toThrow(/positive/);
});

test("rejects missing identity and unknown identity placeholders", () => {
  for (const lotRef of [undefined, "", "unknown", "n/a", "various", "?"]) {
    expect(() => resolve([lot(lotRef, 1)])).toThrow(/source ID or acquisition date/);
  }
});

test("rejects repeated explicit IDs even if their amounts differ", () => {
  expect(() => resolve([lot("batch-01", 1), lot("BATCH-01", 2)])).toThrow(/duplicate or mirrored/);
});

test("rejects mirrored lots on the same acquisition date without distinct IDs", () => {
  expect(() => resolve([lot("2026-01-02", 1), lot("2026-01-02", 1, { line: 10 })])).toThrow(/duplicate or mirrored/);
  expect(() => resolve([lot("2026-01-02", 1), lot("2026-01-02", 1, { line: 10, price: "" })])).toThrow(/duplicate or mirrored/);
  expect(resolve([lot("2026-01-02", 1), lot("2026-01-02", 2)])[0].lotCount).toBe(2);
});

test("distinct source IDs distinguish lots with coincident quantities and values", () => {
  expect(resolve([lot("batch-A", 1), lot("batch-B", 1)])[0]).toMatchObject({ qty: "2", value: "200", lotCount: 2 });
});

test("rejects invalid acquisition dates", () => {
  expect(() => resolve([lot("2026-02-30", 1)])).toThrow(/acquisition date/);
});

test("rejects multiple possible summaries, unknown kinds and missing symbols", () => {
  expect(() => resolve([summary(), summary({ line: 5 }), lot("a", 1)])).toThrow(/more than one/);
  expect(() => resolve([lot("a", 1, { kind: "maybe" })])).toThrow(/unknown row type/);
  expect(() => resolve([lot("a", 1, { ticker: "" })])).toThrow(/explicit supported stock symbol/);
});

test("ignores cost fields and refuses a lot without market valuation", () => {
  expect(() => resolve([lot("a", 1, { price: "", value: "", costBasis: "100", costPrice: "100" })])).toThrow(/market value/);
  expect(resolve([lot("a", 1, { costBasis: "999999", costPrice: "999999" })])[0].value).toBe("100");
});

test("rejects disagreeing market prices and quantity-value mismatches", () => {
  expect(() => resolve([lot("a", 1), lot("b", 2, { price: "99", value: "198" })])).toThrow(/market prices disagree/);
  expect(() => resolve([lot("a", 1, { value: "101" })])).toThrow(/quantity × market price/);
});
