const { stackedHeader } = require("./statementLayout");
const aliases = {
  ticker: ["ticker", "symbol"],
  description: ["description"],
  qty: ["quantity"],
  price: ["price", "price per unit"],
  value: ["market value", "ending market value"],
  cost: ["cost basis", "total cost basis"],
  unrealized: ["unrealized gain/loss"],
  income: ["est. annual income", "eai"],
  yield: ["est. yield", "ey"],
};
const classify = text => Object.entries(aliases).find(([, labels]) => labels.includes(text.toLowerCase()))?.[0] || null;
const line = words => ({
  text: words.map(word => word.text).join(" "),
  words,
});
const word = (text, x, endX) => ({ text, x, endX });

// Public Fidelity 2015 sample, printed page 7, PDF text positions normalized by reader.mjs.
const fidelityTop = line([
  word("Price", .463819, .488085), word("Ending", .567569, .601190),
  word("Total", .673462, .696425), word("Unrealized", .759355, .809524),
  word("Est. Annual", .838938, .892867), word("Est. Yield", .905516, .949354),
]);
const fidelityBottom = line([
  word("Description", .041667, .096240), word("Quantity", .370476, .410714),
  word("Per Unit", .450327, .488085), word("Market Value", .540804, .601186),
  word("Cost Basis", .645427, .696419), word("Gain/Loss", .761567, .809534),
  word("Income (EAI)", .832510, .892867), word("(EY)", .929514, .949355),
]);

test("reconstructs reviewed Fidelity stacked labels while preserving bottom-only columns", () => {
  const columns = stackedHeader(fidelityTop, fidelityBottom, classify);
  expect(columns.map(column => column.field)).toEqual([
    "description", "qty", "price", "value", "cost", "unrealized", "income", "yield",
  ]);
  expect(columns[2].x).toBeCloseTo(.450327);
  expect(columns[3].x).toBeCloseTo(.540804);
});

test("uses the same grammar for split OCR words and centered or right-aligned labels", () => {
  const top = line([word("Price", .4, .45), word("Ending", .63, .68)]);
  const bottom = line([
    word("Ticker", .1, .16), word("Quantity", .25, .32),
    word("Per", .38, .405), word("Unit", .412, .45),
    word("Market", .60, .645), word("Value", .65, .70),
  ]);
  expect(stackedHeader(top, bottom, classify)).toEqual([
    { field: "ticker", x: .1 }, { field: "qty", x: .25 },
    { field: "price", x: .38 }, { field: "value", x: .60 },
  ]);
});

test("rejects missing bounds and labels whose words lie in different columns", () => {
  expect(stackedHeader(line([{ text: "Price", x: .4 }]), fidelityBottom, classify)).toBeNull();
  expect(stackedHeader(line([word("Price", .2, .25)]), line([word("Per Unit", .4, .45)]), classify)).toBeNull();
  expect(stackedHeader(line([word("Ending", .4, .5)]), line([
    word("Market", .1, .15), word("Value", .7, .75),
  ]), classify)).toBeNull();
});

test("does not guess unknown fragments or unrecognized acronym annotations", () => {
  expect(stackedHeader(line([word("Estimated", .4, .5)]), line([
    word("Return", .4, .5),
  ]), classify)).toBeNull();
  expect(stackedHeader(line([word("Est. Annual", .4, .5)]), line([
    word("Income (XYZ)", .4, .5),
  ]), classify)).toBeNull();
});

test("rejects overlapping word bounds and duplicate canonical columns", () => {
  expect(stackedHeader(line([word("Price", .4, .5), word("Ending", .45, .55)]), fidelityBottom, classify)).toBeNull();
  expect(stackedHeader(line([word("Price", .4, .5)]), line([
    word("Ticker", .1, .15), word("Ticker", .2, .25), word("Per Unit", .4, .5),
  ]), classify)).toBeNull();
});
