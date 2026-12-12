const { parsePage, parsePages, reviewHoldings, exportCsv, positionSource } = require("./review");
const { inspectPositionRows } = require("./positionFilters");
const eligible = new Set(["AAPL", "MSFT"]);
const lines = [
  "USD 2025-03-31",
  "Ticker Shares Price Market Value",
  "AAPL 2 150 300",
  "MSFT 1 100 100",
  "Total 400",
];
const parse = (source) => parsePage(source.map((text) => ({ text })));
const check = (source) => reviewHoldings(parse(source), eligible);

test("maps verified USD values to weights and canonical CSV", () => {
  const result = check(lines);
  expect(result.weights).toEqual([0.75, 0.25]);
  expect(exportCsv(result)).toContain("2025-03-31,USD,AAPL,2,150,300,0.75");
});
test.each([
  ["Total 400", "Total 401"],
  ["USD", "EUR"],
  ["USD", "USD in thousands"],
  ["2025-03-31", "2025-02-30"],
  ["MSFT", "AAPL"],
  ["150 300", "150 (300)"],
  ["150 300", "155 300"],
  ["MSFT", "=MSFT"],
  ["USD", "USD in cents"],
])("blocks invalid substitution %s → %s", (from, to) => {
  expect(() => check(lines.map((line) => line.replace(from, to)))).toThrow();
});
test("incomplete rows retain their source line and require review", () => {
  const draft = parse(lines.map((line) => line.replace("2 150 300", "2 300")));
  expect(draft.rows[0]).toMatchObject({
    line: 2,
    needsReview: true,
    value: "",
  });
  expect(() => reviewHoldings(draft, eligible)).toThrow();
});

const positioned = (text, cells) => ({
  text,
  words: cells.map(([text, x]) => ({ text, x })),
});
const heading = positioned("Ticker Shares Price Market Value", [
  ["Ticker", 0.04],
  ["Shares", 0.29],
  ["Price", 0.52],
  ["Market Value", 0.76],
]);
test.each([
  [
    positioned("AAPL 5", [
      ["AAPL", 0.04],
      ["5", 0.29],
    ]),
    "5",
    "",
    "",
  ],
  [
    positioned("AAPL 120 600", [
      ["AAPL", 0.04],
      ["120", 0.52],
      ["600", 0.76],
    ]),
    "",
    "120",
    "600",
  ],
  [
    positioned("AAPL 5", [
      ["AAPL", 0.04],
      ["5", 0.41],
    ]),
    "",
    "",
    "",
  ],
])(
  "retains only clearly aligned values on an incomplete row",
  (line, qty, price, value) => {
    const draft = parsePage([heading, line]);
    expect(draft.rows[0]).toMatchObject({
      ticker: "AAPL",
      qty,
      price,
      value,
      needsReview: true,
    });
  },
);
test("ignores unrelated page totals and currencies on unsupported layouts", () => {
  const draft = parse([
    "July 31, 2015",
    "Description Quantity Price per Unit Ending Market Value Cost Basis",
    "EXAMPLE ORD USD 1.00",
    "Total Stocks 9,500.00 300.00",
  ]);
  expect(draft).toMatchObject({
    manualLayout: true,
    rows: [],
    currency: "",
    total: "",
  });
});
test.each([
  ["Total 400.00 2.40"],
  ["Total Common Stock 400"],
  ["Total 400", "Grand Total 400"],
])("ambiguous subtotals require manual entry", (...totals) => {
  const draft = parse([...lines.slice(0, 4), ...totals]);
  expect(draft.total).toBe("");
  expect(() => reviewHoldings(draft, eligible)).toThrow(/subtotal/);
});
test("keeps separate holdings tables out of a single draft", () => {
  expect(parse([...lines, ...lines])).toMatchObject({
    manualLayout: true,
    rows: [],
    total: "",
  });
});


const page = (pageNumber, source) => ({
  pageNumber,
  lines: source.map((text) => ({ text })),
});
const stockPages = () => [
  page(2, ["USD 2025-03-31", "Ticker Shares Price Market Value", "AAPL 2 150 300"]),
  page(3, ["Ticker Shares Price Market Value", "MSFT 1 100 100", "Total Stocks 400"]),
];

test("combines a selected continued stock table and preserves page-local source locations", () => {
  const draft = parsePages(stockPages());
  expect(draft).toMatchObject({
    date: "2025-03-31", currency: "USD", total: "400", manualLayout: false,
    rows: [
      { ticker: "AAPL", pageNumber: 2, line: 2, value: "300" },
      { ticker: "MSFT", pageNumber: 3, line: 1, value: "100" },
    ],
  });
  expect(reviewHoldings(draft, eligible).weights).toEqual([0.75, 0.25]);
  expect(parsePages([
    stockPages()[0],
    page(3, ["USD 2025-03-31", "Ticker Shares Price Market Value", "MSFT 1 100 100", "Stocks Subtotal $400"]),
  ]).total).toBe("$400");
});

test.each([
  [[], /at least two/],
  [[stockPages()[0]], /at least two/],
  [[stockPages()[0], { ...stockPages()[1], pageNumber: 2 }], /consecutive/],
  [[stockPages()[0], { ...stockPages()[1], pageNumber: 4 }], /consecutive/],
  [[stockPages()[1], stockPages()[0]], /consecutive/],
])("rejects incomplete or unordered page selections", (pages, error) => {
  expect(() => parsePages(pages)).toThrow(error);
});

test.each([
  [["USD 2025-03-31", "Ticker Value", "AAPL 300"], ["Ticker Qty Price", "MSFT 1 100", "Total Stocks 400"]],
  [["USD 2025-03-31", "Ticker Value", "AAPL 300"], ["Description Ending Market Value", "MSFT 100", "Total Stocks 400"]],
  [["USD 2025-03-31", "Ticker Value", "AAPL 300"], ["Ticker Value", "MSFT 100", "Ticker Value", "Total Stocks 400"]],
])("requires one matching supported header on every page", (first, second) => {
  expect(() => parsePages([page(2, first), page(3, second)])).toThrow(/header|columns/);
});

test.each([
  ["EUR 2025-03-31", /unscaled USD/],
  ["USD in thousands 2025-03-31", /unscaled USD/],
  ["USD 2025-04-30", /dates do not match/],
  ["USD 2025-03-31 2025-04-30", /dates do not match/],
])("rejects conflicting continuation metadata %s", (metadata, error) => {
  expect(() => parsePages([
    stockPages()[0],
    page(3, [metadata, "Ticker Shares Price Market Value", "MSFT 1 100 100", "Total Stocks 400"]),
  ])).toThrow(error);
});

test.each([
  ["2025-03-31", /explicitly state USD/],
  ["USD", /statement date/],
  ["USD 2025-02-30", /valid YYYY-MM-DD/],
])("requires explicit first-page currency and date %s", (metadata, error) => {
  expect(() => parsePages([
    page(2, [metadata, "Ticker Shares Price Market Value", "AAPL 2 150 300"]),
    stockPages()[1],
  ])).toThrow(error);
});

test.each(["Total 300", "Total Common Stocks 300 2.40", "Stock Subtotal 300", "Carried forward 300"])(
  "rejects any earlier candidate subtotal including ambiguous %s", (subtotal) => {
    expect(() => parsePages([
      page(2, ["USD 2025-03-31", "Ticker Shares Price Market Value", "AAPL 2 150 300", subtotal]),
      stockPages()[1],
    ])).toThrow(/before the final/);
  },
);

test.each([
  [],
  ["Total Stocks 400", "Grand Total 400"],
  ["Portfolio Total 400"],
  ["Total 400"],
  ["Total Stocks 400 2.40"],
])("requires exactly one explicitly stock-only final subtotal", (...totals) => {
  expect(() => parsePages([
    stockPages()[0],
    page(3, ["Ticker Shares Price Market Value", "MSFT 1 100 100", ...totals]),
  ])).toThrow(/subtotal/);
});

test("rejects empty continuations, mixed sections and holdings after the final subtotal", () => {
  for (const source of [
    ["Ticker Shares Price Market Value", "Total Stocks 400"],
    ["Ticker Shares Price Market Value", "Cash", "MSFT 1 100 100", "Total Stocks 400"],
    ["Ticker Shares Price Market Value", "Treasury Bond 100", "Total Stocks 400"],
    ["Ticker Shares Price Market Value", "Total Stocks 400", "MSFT 1 100 100"],
  ]) expect(() => parsePages([stockPages()[0], page(3, source)])).toThrow(/no holdings|mixed rows|follow all/);
});

test("shared validation rejects duplicate tickers and subtotal mismatches across pages", () => {
  const duplicate = parsePages([
    stockPages()[0],
    page(3, ["Ticker Shares Price Market Value", "AAPL 1 100 100", "Total Stocks 400"]),
  ]);
  expect(() => reviewHoldings(duplicate, eligible)).toThrow(/duplicate ticker AAPL/);
  const wrongTotal = parsePages([
    stockPages()[0],
    page(3, ["Ticker Shares Price Market Value", "MSFT 1 100 100", "Total Stocks 401"]),
  ]);
  expect(() => reviewHoldings(wrongTotal, eligible)).toThrow(/subtotal/);
});

test("limits the complete source range to 50 rows without silently truncating it", () => {
  const makeRows = (count) => Array.from({ length: count }, () => "AAPL 1 1 1");
  const first = page(2, ["USD 2025-03-31", "Ticker Shares Price Market Value", ...makeRows(25)]);
  const last = (count) => page(3, ["Ticker Shares Price Market Value", ...makeRows(count), "Total Stocks 50"]);
  expect(parsePages([first, last(25)]).rows).toHaveLength(50);
  expect(() => parsePages([first, last(26)])).toThrow(/50 combined/);
});

test.each([
  ["结单日期 ２０２５年３月３１日 美元", "股票代码 持仓数量 收盘价 持仓市值", "持仓市值合计：４００．００"],
  ["結單日期 2025年03月31日 美元", "股 票 代 碼 持 倉 數 量 收 盤 價 市 值", "股票市值小計 400.00"],
])("reads USD Chinese holdings and normalizes source dates and numbers", (date, labels, total) => {
  const draft = parse([date, labels, "ＡＡＰＬ ２ １５０ ３００", "MSFT 1 100 100", total]);
  expect(draft).toMatchObject({ currency: "USD", date: "2025-03-31", total: "400.00" });
  expect(reviewHoldings(draft, eligible).weights).toEqual([0.75, 0.25]);
});

test("maps physical broker columns and never uses cost or base-currency value for market value", () => {
  const header = positioned("Symbol Description Quantity Close Price Value Total Cost Basis Base Value", [
    ["Symbol", .03], ["Description", .14], ["Quantity", .40], ["Close Price", .51],
    ["Value", .63], ["Total Cost Basis", .76], ["Base Value", .89],
  ]);
  const row = positioned("AAPL Apple Inc 2 150 300 500 7,000", [
    ["AAPL", .03], ["Apple", .14], ["Inc", .19], ["2", .40], ["150", .51],
    ["300", .63], ["500", .76], ["7,000", .89],
  ]);
  const draft = parsePage([{ text: "As of March 31, 2025 USD" }, header, row, { text: "Total Stocks 300" }]);
  expect(draft.rows[0]).toMatchObject({ ticker: "AAPL", qty: "2", price: "150", value: "300" });
  expect(reviewHoldings(draft, eligible).total).toBe(300);
});

test.each([
  ["股票代碼 數量 市值", "AAPL 2 300", "港元"],
  ["股票代码 数量 市值", "AAPL 2 300", "美元（万元）"],
  ["Symbol | Currency | Quantity | Value", "AAPL | ZMW | 2 | 300", "USD"],
  ["Symbol | Currency | Quantity | Value", "AAPL | | 2 | 300", "USD"],
])("blocks mixed, unscaled or missing row currencies", (header, row, currency) => {
  expect(() => check(["2025-03-31 " + currency, header, row, "Total Stocks 300"])).toThrow();
});

test("requires native market value when a broker provides only base value and cost", () => {
  const draft = parse(["USD 2025-03-31", "Symbol Quantity Cost Price Base Value", "AAPL 2 150 300", "Total Stocks 300"]);
  expect(draft).toMatchObject({ rows: [], manualLayout: true });
});

test("keeps Chinese source rows and explicit stock subtotal across pages", () => {
  const draft = parsePages([
    page(1, ["日期 2025年03月31日 美元", "股票代码 持仓数量 市价 市值", "AAPL 2 150 300"]),
    page(2, ["股票代碼 持倉數量 市價 市值", "MSFT 1 100 100", "股票市值合計 400"]),
  ]);
  expect(draft.rows.map(row => row.pageNumber)).toEqual([1, 2]);
  expect(reviewHoldings(draft, eligible).weights).toEqual([0.75, 0.25]);
});

test("base currency alone cannot establish the original holding currency", () => {
  const draft = parse([
    "Statement date 2025-03-31. Base Currency USD",
    "Symbol | Quantity | Close Price | Value | Base Value",
    "AAPL | 2 | 150 | 300 | 38.46",
    "Total Stocks 300",
  ]);
  expect(draft).toMatchObject({ currency: "", blocked: true });
  expect(() => reviewHoldings(draft, eligible)).toThrow();
});

test("a supported symbol in a typed bonds row cannot be treated as an equity", () => {
  expect(() => check([
    "USD 2025-03-31", "Security Type | Symbol | Quantity | Market Value",
    "Bonds | AAPL | 2 | 300", "Total Stocks 300",
  ])).toThrow();
});

test("requires an explicit ticker in a combined identity column", () => {
  const source = [
    "USD 2025-03-31", "股票代码及名称 | 数量 | 市价 | 市值 | 成本",
    "苹果 (AAPL) | 2 | 150 | 300 | 250", "MSFT — Microsoft | 1 | 100 | 100 | 90",
    "股票市值小計 400",
  ];
  expect(check(source).tickers).toEqual(["AAPL", "MSFT"]);
  expect(() => check(source.map(line => line.replace("MSFT — Microsoft", "MSFT RESEARCH")))).toThrow(/eligible stock ticker/);
});

test("a security description containing USD par value cannot establish the table currency", () => {
  const draft = parse([
    "Statement 2025-03-31", "Description | Quantity | Market Price | Market Value",
    "APPLE INC USD 0.01 (AAPL) | 2 | 150 | 300", "Total Stocks 300",
  ]);
  expect(draft.rows[0].ticker).toBe("AAPL");
  expect(draft.currency).toBe("");
  expect(() => reviewHoldings(draft, eligible)).toThrow(/Verify the table currency/);
});

test("aligns a multi-column stock subtotal with market value, not cost basis", () => {
  const columns = positioned("Symbol Description Quantity Price Market Value Cost Basis", [
    ["Symbol", .03], ["Description", .14], ["Quantity", .40], ["Price", .51],
    ["Market Value", .63], ["Cost Basis", .76],
  ]);
  const source = (subtotal) => [
    { text: "USD 2025-03-31" }, columns,
    { text: "AAPL | APPLE | 2 | 150 | 300 | 217" }, subtotal,
  ];
  const matched = positioned("Total Stocks (15% of account holdings) 300 217", [
    ["Total Stocks (15% of account holdings)", .03], ["300", .63], ["217", .76],
  ]);
  expect(reviewHoldings(parsePage(source(matched)), eligible).total).toBe(300);
  expect(parsePage(source({ text: matched.text })).total).toBe("");
});

test("carries batch acquisition dates separately from the statement date", () => {
  const source = [
    "USD 2025-03-31", "Symbol | Level of Detail | Date Acquired | Quantity | Market Price | Market Value",
    "AAPL | Summary | Various | 2 | 150 | 300",
    " | Lot | 2023-03-01 | 1 | 150 | 150", " | Lot | March 1, 2024 | 1 | 150 | 150",
    "Total Stocks 300",
  ];
  const draft = parse(source);
  expect(draft.date).toBe("2025-03-31");
  expect(draft.rows).toMatchObject([{ ticker: "AAPL", qty: "2", lotCount: 2, sources: [
    { kind: "summary", line: 2 }, { kind: "lot", line: 3 }, { kind: "lot", line: 4 },
  ] }]);
  expect(reviewHoldings(draft, eligible).total).toBe(300);
});

test("reconciles typed lots across consecutive pages before calculating weights", () => {
  const header = "Symbol | Level of Detail | Lot ID | Quantity | Price | Market Value";
  const draft = parsePages([
    page(4, ["USD 2025-03-31", header, "AAPL | Summary | | 2 | 150 | 300", "AAPL | Lot | A1 | 1 | 150 | 150"]),
    page(5, [header, "AAPL | Lot | A2 | 1 | 150 | 150", "MSFT | Summary | | 1 | 100 | 100", "Total Stocks 400"]),
  ]);
  expect(draft.rows[0].sources.map(source => source.pageNumber)).toEqual([4, 4, 5]);
  expect(reviewHoldings(draft, eligible).weights).toEqual([0.75, 0.25]);
});

test("keeps valid decimal precision when adding fractional-share lots", () => {
  const result = check([
    "USD 2025-03-31", "Symbol | Lot ID | Quantity | Price | Market Value",
    "AAPL | A1 | 0.1 | 100 | 10", "AAPL | A2 | 0.2 | 100 | 20",
    "MSFT | M1 | 0.00000001 | 10 | 0.0000001", "Total Stocks 30.0000001",
  ]);
  expect(result.checked.map(row => row.quantity)).toEqual([0.3, 0.00000001]);
  expect(result.total).toBeCloseTo(30.0000001, 8);
});

test("requires source review for a reconciled quantity reread", () => {
  const draft = parsePage(lines.map((text, index) => ({
    text,
    ...(index === 2 ? { confidence: 99, quantityCorrection: { original: "1", corrected: "2" } } : {}),
  })));
  expect(draft.rows[0]).toMatchObject({ ticker: "AAPL", qty: "2", needsReview: true });
  expect(reviewHoldings(draft, eligible).total).toBe(400);
});

test("scoped native currency headings and net amounts do not mix currencies", () => {
  const source = positionSource([page(4, ["2025-03-31", "Ticker Quantity Price Market Value",
    "USD", "AAPL 2 150 300", "MSFT -1 100 (100)", "Total USD 200",
    "HKD", "0700 3 260 780", "Total HKD 780"])]);
  const result = inspectPositionRows(source, eligible);
  expect(result.rows.map(row => [row.ticker, row.currency, row.side])).toEqual([
    ["AAPL", "USD", "long"], ["MSFT", "USD", "short"], ["0700", "HKD", "long"],
  ]);
  expect(result.reconciliation).toMatchObject({ kind: "net", printedTotal: 200, shortValue: 100, longValue: 300, pageNumber: 4, line: 5 });
  expect(reviewHoldings(result.draft, eligible).tickers).toEqual(["AAPL"]);
});

test("does not use an unqualified base total or a scaled group to certify mixed positions", () => {
  const source = (scope, total) => positionSource([page(3, ["2025-03-31",
    "Ticker | Currency | Side | Quantity | Price | Market Value",
    "AAPL | USD | Long | 2 | 150 | 300", scope,
    "MSFT | HKD | Short | -1 | 100 | -100", total])]);
  expect(inspectPositionRows(source("HKD", "Total Stocks USD 300"), eligible).draft).toBeNull();
  expect(inspectPositionRows(source("HKD in thousands", "Total Stocks USD Long 300"), eligible).draft).toBeNull();
});

test("reads a qualified Chinese stock subtotal with the native currency and side", () => {
  const source = positionSource([page(1, ["结单日期 2025年3月31日",
    "股票代码 | 币种 | 多空 | 股数 | 市价 | 市值",
    "AAPL | 美元 | 多头 | 2 | 150 | 300", "0700 | 港元 | 多头 | 1 | 260 | 260",
    "股票市值合計 美元 多頭：300"])]);
  expect(inspectPositionRows(source, eligible).reconciliation).toMatchObject({ kind: "long", printedTotal: 300 });
});
