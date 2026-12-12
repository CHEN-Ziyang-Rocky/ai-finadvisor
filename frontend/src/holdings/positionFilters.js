const { resolveTaxLots } = require("./taxLots");

const currencies = new Set(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") :
  "USD EUR GBP JPY HKD CAD AUD CHF NZD SGD CNY INR KRW TWD SEK NOK DKK BRL MXN ZAR PLN".split(" "));
const aliases = new Map([
  ["US DOLLAR", "USD"], ["US DOLLARS", "USD"], ["US$", "USD"], ["US $", "USD"], ["美元", "USD"], ["美金", "USD"],
  ["EURO", "EUR"], ["EUROS", "EUR"], ["€", "EUR"], ["欧元", "EUR"], ["歐元", "EUR"],
  ["HONG KONG DOLLAR", "HKD"], ["HK$", "HKD"], ["港元", "HKD"], ["港币", "HKD"], ["港幣", "HKD"],
  ["CANADIAN DOLLAR", "CAD"], ["CA$", "CAD"], ["加元", "CAD"],
  ["AUSTRALIAN DOLLAR", "AUD"], ["AU$", "AUD"], ["澳元", "AUD"],
  ["BRITISH POUND", "GBP"], ["POUND STERLING", "GBP"], ["英镑", "GBP"], ["英鎊", "GBP"],
  ["JAPANESE YEN", "JPY"], ["日元", "JPY"], ["日圓", "JPY"],
  ["RMB", "CNY"], ["人民币", "CNY"], ["人民幣", "CNY"], ["CNH", "CNH"],
]);
const amountTolerance = 0.0100001;
const tickerPattern = /^[A-Z][A-Z0-9.-]{0,9}$/;
const text = value => String(value ?? "").normalize("NFKC").trim();
const decimal = value => value.toFixed(8).replace(/\.?0+$/, "");

function positionCurrency(value) {
  const label = text(value).replace(/\s+/gu, " ").toUpperCase();
  return aliases.get(label) || (currencies.has(label) ? label : "");
}

function signedPositionNumber(value, dollar = false) {
  let raw = text(value).replace(/\u2212/gu, "-");
  if (!raw) return null;
  const parenthesized = raw.startsWith("(") && raw.endsWith(")");
  if (parenthesized) raw = raw.slice(1, -1).trim();
  if (dollar) raw = raw.replace(/^(?:\$\s*([-+])?|([-+])\s*\$)\s*/u, "$1$2");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,8})?$/u.test(raw) ||
      (parenthesized && /^[+-]/u.test(raw))) return NaN;
  const number = Number(raw.replace(/,/gu, ""));
  return Math.abs(number) <= 1e12 ? (parenthesized ? -number : number) : NaN;
}

function direction(label, quantity, marketValue) {
  const declared = text(label);
  const negative = quantity < 0 || marketValue < 0;
  if (/^(?:long(?: position)?|l|多头|多頭|做多)$/iu.test(declared))
    return negative ? "" : "long";
  if (/^(?:short(?: position)?|s|空头|空頭|做空|卖空|賣空)$/iu.test(declared))
    return "short";
  if (declared) return "";
  if (negative) return "short";
  return quantity > 0 || marketValue > 0 ? "long" : "";
}

function validAmounts(quantity, price, marketValue, lot) {
  if ([quantity, price, marketValue].some(number => Number.isNaN(number) || number === 0) ||
      (price !== null && price < 0)) return false;
  const computed = quantity !== null && price !== null ? Math.abs(quantity) * price : null;
  if (computed !== null && marketValue !== null &&
      Math.abs(computed - Math.abs(marketValue)) > amountTolerance) return false;
  const value = marketValue === null ? computed : Math.abs(marketValue);
  return (value !== null && value <= 1e12) || (lot && quantity !== null && value === null);
}

function classifyRow(source, eligible) {
  const ticker = text(source.ticker).toUpperCase();
  const currency = positionCurrency(source.currency);
  const quantity = signedPositionNumber(text(source.qty).replace(/\s*股$/u, ""));
  const price = signedPositionNumber(source.price, true);
  const marketValue = signedPositionNumber(source.value, true);
  const side = direction(source.sideLabel, quantity, marketValue);
  const row = { ...source, ticker, currency, side };
  let status = "review", reason;
  if (source.isStock === false) {
    status = "excluded";
    reason = "Outside the stock positions in this table.";
  } else if (source.issue) {
    reason = typeof source.issue === "string" ? source.issue : "Verify the source row before importing.";
  } else if (!currency) {
    reason = "Native currency is missing or ambiguous.";
  } else if (!side) {
    reason = "Position direction is missing or conflicts with the signed amounts.";
  } else if (side === "short") {
    status = "excluded";
    reason = "Short positions are outside the simulator's long-only portfolio.";
  } else if (currency !== "USD") {
    status = "excluded";
    reason = "This position uses a different native currency.";
  } else if (!tickerPattern.test(ticker) || !eligible.has(ticker)) {
    reason = "Stock symbol is outside the simulator's supported list or could not be read.";
  } else if (source.requiresNativeValue && marketValue === null) {
    reason = "The native value is missing alongside a separate base-currency value.";
  } else if (!validAmounts(quantity, price, marketValue, row.kind === "lot")) {
    reason = "Verify the native market value, quantity and market price against the statement.";
  } else {
    status = "eligible";
    reason = "USD long stock eligible for subtotal review.";
  }
  return { row: { ...row, status, reason }, quantity, price, marketValue };
}

function positiveRow({ row, quantity, price, marketValue }) {
  return {
    ...row,
    qty: quantity === null ? "" : decimal(Math.abs(quantity)),
    price: price === null ? "" : decimal(price),
    value: marketValue === null ? "" : decimal(Math.abs(marketValue)),
  };
}

function uniqueTickers(rows, allowMissing = false) {
  const symbols = rows.map(row => row.ticker);
  return new Set(symbols).size === symbols.length &&
    symbols.every(symbol => tickerPattern.test(symbol) || (allowMissing && !symbol));
}

const rowValue = row => row.value ? Number(row.value) : Number(row.qty) * Number(row.price);
const shortTotal = entries => {
  if (entries.some(({ row, quantity, price, marketValue }) => row.issue || !(marketValue < 0) ||
      !validAmounts(quantity, price, marketValue, false)))
    throw Error("A USD net subtotal needs a verified, signed market value for each USD short.");
  const shorts = resolveTaxLots(entries.map(positiveRow), signedPositionNumber);
  if (!uniqueTickers(shorts, true)) throw Error("USD short positions are duplicated or their symbols are unclear.");
  return shorts.reduce((sum, row) => sum + rowValue(row), 0);
};

function precedesOrMatches(subtotal, row) {
  if (Number.isInteger(subtotal.pageNumber) && Number.isInteger(row.pageNumber) &&
      subtotal.pageNumber !== row.pageNumber) return subtotal.pageNumber < row.pageNumber;
  return Number.isInteger(subtotal.line) && Number.isInteger(row.line) && subtotal.line <= row.line;
}

function inspectPositionRows({ rows, totals = [], date, blocked }, eligible, limit = 10) {
  const entries = rows.map(row => classifyRow(row, eligible));
  const visible = entries.map(entry => entry.row);
  const inventory = {
    rows: visible,
    currencies: [...new Set(visible.map(row => row.currency).filter(Boolean))].sort(),
    draft: null,
  };
  try {
    if (blocked) throw Error(typeof blocked === "string" ? blocked : "The stock table layout could not be verified.");
    if (entries.length > 50) throw Error("Review up to 50 source rows from one stock section.");
    if (visible.some(row => row.status === "review" && (!row.currency || row.currency === "USD")))
      throw Error("Resolve the unreadable or unsupported rows before importing the USD long positions.");
    const longs = resolveTaxLots(entries.filter(entry => entry.row.status === "eligible").map(positiveRow), signedPositionNumber);
    if (!longs.length) throw Error("No supported USD long stock positions were found.");
    if (longs.length > limit) throw Error(`Use at most ${limit} supported USD long stocks.`);
    if (!uniqueTickers(longs)) throw Error("USD long stock symbols are duplicated. Use a position summary or clearly labelled tax lots.");
    const longTotals = totals.filter(total => total.kind === "long" && positionCurrency(total.currency) === "USD");
    const candidates = longTotals.length ? longTotals :
      totals.filter(total => total.kind === "net" && positionCurrency(total.currency) === "USD");
    if (candidates.length !== 1)
      throw Error("Use one independently printed USD long-stock or USD net-stock subtotal.");
    const subtotal = candidates[0];
    const usdShorts = entries.filter(({ row }) => row.currency === "USD" && row.side === "short" && row.isStock !== false);
    if (visible.some(row => row.status === "eligible" && precedesOrMatches(subtotal, row)) ||
        (subtotal.kind === "net" && usdShorts.some(({ row }) => precedesOrMatches(subtotal, row))))
      throw Error("The printed USD subtotal must come after the rows it covers.");
    const printedTotal = signedPositionNumber(subtotal.value, true);
    if (!Number.isFinite(printedTotal) || (subtotal.kind === "long" && printedTotal <= 0))
      throw Error("The printed USD stock subtotal is unreadable.");
    const shortValue = subtotal.kind === "net" ? shortTotal(usdShorts) : 0;
    const longValue = printedTotal + shortValue;
    if (longValue < 1 || longValue > 1e9)
      throw Error("Supported simulation starting amounts are $1 to $1 billion.");
    if (Math.abs(longs.reduce((sum, row) => sum + rowValue(row), 0) - longValue) > amountTolerance)
      throw Error("The USD long market values do not reconcile to the printed stock subtotal within one cent.");
    return {
      ...inventory,
      reason: "",
      draft: { date, currency: "USD", rows: longs, total: decimal(longValue), blocked: false, manualLayout: false },
      reconciliation: {
        kind: subtotal.kind, currency: "USD", printedTotal, shortValue, longValue,
        line: subtotal.line, pageNumber: subtotal.pageNumber,
      },
    };
  } catch (error) {
    return {
      ...inventory,
      rows: visible.map(row => row.status === "eligible" ? {
        ...row, status: "review", reason: "This USD long position is waiting for the section to pass review.",
      } : row),
      reason: error.message,
    };
  }
}

module.exports = { inspectPositionRows, positionCurrency, signedPositionNumber };
