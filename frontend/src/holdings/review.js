// Recognize only table labels that identify the amount or an explicitly ignored column.
const tickerPattern = /^[A-Z][A-Z0-9.-]{0,9}$/;
const holdingFields = new Set(["ticker", "qty", "price", "value"]);
const aliases = {
  ticker: ["ticker", "symbol", "stock symbol", "股票代码", "股票代碼", "证券代码", "證券代碼", "股票编号", "股票編號"],
  qty: ["qty", "quantity", "shares", "持仓数量", "持倉數量", "持有数量", "持有數量", "头寸", "頭寸", "股份数量", "股份數量", "股数", "股數", "数量", "數量"],
  price: ["price", "unit price", "price per unit", "last price", "close price", "closing price", "market price", "收盘价", "收盤價", "收市价", "收市價", "现价", "現價", "市价", "市價", "单价", "單價"],
  value: ["value", "market value", "position value", "ending market value", "持仓市值", "持倉市值", "股票市值", "证券市值", "證券市值", "市值"],
  description: ["description", "security description", "security name", "company name", "证券名称", "證券名稱", "股票名称", "股票名稱", "名称", "名稱"],
  type: ["security type", "asset class", "证券类别", "證券類別", "资产类别", "資產類別"],
  sector: ["sector", "industry", "行业", "行業", "板块", "板塊"],
  cost: ["cost basis", "total cost basis", "total cost", "成本", "持仓成本", "持倉成本", "成本总额", "成本總額"],
  costPrice: ["cost price", "average cost", "average cost basis", "average price", "平均价", "平均價", "成本价", "成本價", "平均成本"],
  // The extra P&L column may contain this observed Chinese OCR variant.
  unrealized: ["unrealized p&l", "unrealized g/l", "unrealized gain/loss", "unrealized gain or loss", "unrealized gain/(loss)", "unrealized gain / loss", "未实现盈亏", "未实现盈乞", "未實現盈虧", "浮动盈亏", "浮動盈虧"],
  baseValue: ["base value", "base currency value", "market value in base currency", "折算市值", "本币市值", "本幣市值", "基础货币市值", "基礎貨幣市值"],
  income: ["estimated annual income", "est annual income", "est. annual income", "eai"],
  yield: ["yield", "estimated yield", "est. yield", "ey"],
  weight: ["% of account assets", "% of account", "% of nav", "weight", "持仓占比", "持倉佔比", "占比", "佔比"],
  currency: ["currency", "币种", "幣種", "货币", "貨幣"],
};

const columnLabels = Object.entries(aliases).flatMap(([field, values]) =>
  values.map(label => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = /^\p{Script=Han}/u.test(label)
      ? [...escaped].join("\\s*")
      : escaped.replaceAll(" ", "\\s+") + "(?![a-z0-9])";
    return { field, length: label.length, pattern: new RegExp("^" + pattern, "iu") };
  })
).sort((a, b) => b.length - a.length);

const normalizedText = text => String(text ?? "").normalize("NFKC");
const undecoratedHeader = line => normalizedText(line)
  .replace(/\(\s*(?:USD|US\s*\$|\$|美元|美金)\s*\)|\$/giu, " ");

function amount(text) {
  const raw = normalizedText(text).trim();
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,8})?$/.test(raw)) return NaN;
  const value = Number(raw.replace(/[$,]/g, ""));
  return Number.isFinite(value) && value > 0 && value <= 1e12 ? value : NaN;
}

function readLabels(text) {
  let offset = 0;
  const parts = [];
  while (offset < text.length) {
    offset += text.slice(offset).match(/^[\s|]*/u)[0].length;
    if (offset === text.length) break;
    const tail = text.slice(offset);
    const label = columnLabels.find(candidate => candidate.pattern.test(tail));
    if (!label) return [];
    parts.push({ field: label.field, start: offset });
    offset += tail.match(label.pattern)[0].length;
  }
  return parts;
}

function header(line) {
  const columns = readLabels(undecoratedHeader(line)).map(part => part.field);
  return columns.includes("ticker") && new Set(columns).size === columns.length &&
    (columns.includes("value") || (columns.includes("qty") && columns.includes("price") && !columns.includes("baseValue")))
    ? columns
    : null;
}

// Match the same label grammar against positioned PDF/OCR words.
function columnAnchors(words, columns) {
  if (!words?.length) return null;
  let text = "";
  const locations = [];
  for (const word of words) {
    const part = undecoratedHeader(word.text).trim();
    if (!part) continue;
    if (text) text += " ";
    locations.push({ start: text.length, x: word.x });
    text += part;
  }
  const labels = readLabels(text);
  if (labels.map(label => label.field).join("|") !== columns.join("|")) return null;
  const anchors = labels.map(({ start }) => locations.findLast(location => location.start <= start)?.x);
  if (anchors.some((x, i) => !Number.isFinite(x) || (i && x <= anchors[i - 1]))) return null;
  return anchors;
}

function recoverAlignedCells(words, columns, anchors, extraColumns) {
  if (!anchors || !words?.length) return {};
  const gap = Math.min(...anchors.slice(1).map((x, i) => x - anchors[i]));
  const fields = {};
  const ambiguous = new Set();
  for (const { text, x } of words) {
    const i = anchors.findIndex((start, index) => {
      const width = extraColumns
        ? Math.min(start - (anchors[index - 1] ?? -Infinity), (anchors[index + 1] ?? Infinity) - start)
        : gap;
      return Math.abs(x - start) < width * (extraColumns ? 0.46 : 0.22);
    });
    if (i < 0) {
      if (!extraColumns) return {};
      continue;
    }
    const field = columns[i];
    if (!holdingFields.has(field) && field !== "currency" && field !== "type") continue;
    const cell = normalizedText(text).trim().replace(/^\$\s+(?=\d)/, "$");
    if (cell === "$") continue;
    if (field in fields || (field !== "type" && /\s/.test(cell))) ambiguous.add(field);
    fields[field] = cell;
  }
  for (const field of ambiguous) delete fields[field];
  return fields;
}

const usdLabel = /\bUSD\b|\bUS dollars?\b|US\s*\$|美元|美金/iu;
const usdCell = /^(?:USD|US dollars?|US\s*\$|美元|美金)$/iu;
const baseUnit = /(?:\bbase\s+currenc(?:y|ies)\b|基础货币|基礎貨幣|本位币|本位幣|折算币种|折算幣種)\s*[:=]?\s*(?:USD\b|US dollars?\b|US\s*\$|美元|美金)/giu;
const stockType = /^(?:common\s+stocks?|stocks?|equities|common\s+equity|股票|普通股)$/iu;
const foreignUnit = /\b(?:EUR|GBP|JPY|CNY|CNH|RMB|HKD|CAD|AUD|CHF|NZD|SGD|INR|KRW|TWD|SEK|NOK|DKK|BRL|MXN|ZAR|PLN|pence|cents?|thousands?|millions?|billions?|000s)\b|[€£¥]|(?:HK|CA|AU|SG)\s*\$|港幣|港币|港元|人民币|人民幣|日元|日圓|欧元|歐元|加元|澳元|新台币|新臺幣|千[元美元]|(?:万|萬|百萬|百万|亿|億)(?:元|美元)|(?<![\p{Script=Han}])(?:千|万|萬)\s*USD/iu;
const monthNames = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function statementDates(text) {
  const iso = (year, month, day) => [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  return [...new Set([
    ...Array.from(text.matchAll(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b|(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号號]/gu),
      m => iso(m[1] || m[4], m[2] || m[5], m[3] || m[6])),
    ...Array.from(text.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),\s*(\d{4})\b/giu),
      m => iso(m[3], String(monthNames.indexOf(m[1].toLowerCase().slice(0, 3)) + 1), m[2])),
  ])];
}
const stockTotal = /^(?:total\s+(?:stocks?|stock\s+holdings|equities)|(?:stocks?|stock\s+holdings|equities)\s+(?:sub[\s-]?total|total)|sub[\s-]?total\s+(?:stocks?|stock\s+holdings|equities)|(?:股票|持仓|持倉|证券|證券)\s*(?:市\s*值\s*)?(?:合\s*[计計]|小\s*[计計]|总\s*[计計]|總\s*計))\s*:?\s*((?:\$\s*)?[\d,.]+)(?:\s*(?:USD|美元))?$/iu;
const simpleTotal = /^(?:(?:portfolio|holdings|grand)\s+)?total\s*:?\s+((?:\$\s*)?[\d,.]+)$/iu;
const totalLine = /(?:^|\s)(?:sub[\s-]?total|total)(?=\s|:|$)|\b(?:carried|brought)\s+forward\b|合\s*[计計]|小\s*[计計]|[总總]\s*[计計]|结转|結轉/iu;
const mixedSection = /^\s*(?:cash(?:\s+(?:and cash equivalents|balance|holdings|and money market))?|bonds?|fixed income|mutual funds?|options?|futures?|other assets|short\s+(?:open\s+)?positions|现金|現金|债券|債券|期权|期權|期货|期貨|空头持仓|空頭持倉)\s*:?\s*$/iu;

function parsePage(lines) {
  const combined = lines.map(l => normalizedText(l.text)).join("\n");
  let currency = usdLabel.test(combined.replace(baseUnit, "")) ? "USD" : "";
  const dates = statementDates(combined);
  let blocked = foreignUnit.test(combined) || lines.some(line => mixedSection.test(normalizedText(line.text)) && /short|空头|空頭/iu.test(line.text));
  let columns = null, anchors = null, tables = 0, extraColumns = false;
  const subtotals = [];
  const rows = [];
  for (const [line, source] of lines.entries()) {
    const text = normalizedText(source.text).trim();
    const schema = header(text);
    if (schema) {
      tables++;
      columns = schema;
      anchors = columnAnchors(source.words, columns);
      extraColumns = columns.some(field => !holdingFields.has(field));
      continue;
    }
    if (totalLine.test(text)) {
      // A statement may show cash totals as well as a subtotal with several numeric columns.
      const single = text.match(stockTotal) || (!extraColumns && text.match(simpleTotal));
      if (columns) subtotals.push(single ? single[1].replace(/\s/g, "") : "");
      continue;
    }
    if (!columns || !/\d/.test(text)) continue;
    const tokens = text.replace(/\$\s+(?=\d)/g, "$").split(/[\s|]+/u);
    const separated = text.includes("|") && text.split("|").map(cell => cell.trim());
    // Extra description and cost columns need positions or explicit cell separators.
    const exact = separated && separated.length === columns.length ? separated
      : !extraColumns && tokens.length === columns.length ? tokens : null;
    const fields = exact
      ? Object.fromEntries(columns.map((field, i) => [field, exact[i]]))
      : recoverAlignedCells(source.words, columns, anchors, extraColumns);
    const symbol = tokens[0];
    if (columns.includes("currency")) {
      if (usdCell.test(fields.currency || "")) currency = "USD";
      else if (fields.currency) blocked = true;
      else if (tickerPattern.test(fields.ticker || "")) blocked = true;
    }
    if (columns.includes("type") && !stockType.test(fields.type || "")) blocked = true;
    rows.push({
      ticker: fields.ticker || (columns[0] === "ticker" && tickerPattern.test(symbol) ? symbol : ""),
      qty: (fields.qty || "").replace(/\s*股$/u, ""),
      price: fields.price || "",
      value: fields.value || "",
      line,
      needsReview: (source.confidence != null && source.confidence < 85) ||
        (!exact && columns.some(field => holdingFields.has(field) && !fields[field])),
    });
  }
  return {
    rows: tables === 1 ? rows.slice(0, 50) : [],
    manualLayout: tables !== 1,
    total: tables === 1 && subtotals.length === 1 && Number.isFinite(amount(subtotals[0])) ? subtotals[0] : "",
    date: tables === 1 && dates.length === 1 ? dates[0] : "",
    currency: tables === 1 ? currency : "",
    blocked: blocked || rows.length > 50 || Boolean(!currency && columns?.includes("baseValue")),
  };
}
// Combine only a deliberately selected, complete sequence of the same stock table.
function parsePages(pages) {
  if (!Array.isArray(pages) || pages.length < 2)
    throw Error("Select at least two consecutive pages to combine a stock table.");
  if (pages.length > 32 || pages.some((page, index) =>
    !page || !Number.isSafeInteger(page.pageNumber) || page.pageNumber < 1 ||
    (index && page.pageNumber !== pages[index - 1].pageNumber + 1)
  ))
    throw Error("Select unique, consecutive pages in statement order.");
  const rows = [];
  let columns = null;
  let statementDate = "";
  let total = "";
  for (const [index, page] of pages.entries()) {
    if (
      !Array.isArray(page.lines) ||
      page.lines.some((line) => !line || typeof line.text !== "string")
    )
      throw Error(`Page ${page.pageNumber}: the extracted page text is unavailable.`);
    const headings = page.lines.map(line => header(line.text)).filter(Boolean);
    if (headings.length !== 1)
      throw Error(`Page ${page.pageNumber}: use exactly one supported stock-table header.`);
    const schema = headings[0];
    if (columns && schema.join("|") !== columns.join("|"))
      throw Error(`Page ${page.pageNumber}: the repeated stock-table columns do not match.`);
    columns = schema;
    const totals = page.lines.flatMap((line, lineNumber) =>
      totalLine.test(normalizedText(line.text)) && !header(line.text)
        ? [{ text: normalizedText(line.text).trim(), lineNumber }]
        : [],
    );
    const draft = parsePage(page.lines);
    const totalLines = new Set(totals.map((entry) => entry.lineNumber));
    draft.rows = draft.rows.filter((row) => !totalLines.has(row.line));
    if (draft.blocked)
      throw Error(`Page ${page.pageNumber}: use unscaled USD and at most 50 source rows.`);
    if (!draft.rows.length)
      throw Error(`Page ${page.pageNumber}: the selected stock table has no holdings rows.`);
    if (
      draft.rows.some((row) => !tickerPattern.test(row.ticker)) ||
      page.lines.some((line) => mixedSection.test(normalizedText(line.text)))
    )
      throw Error(`Page ${page.pageNumber}: unsupported or mixed rows need a separate page review.`);
    const dates = statementDates(page.lines.map((line) => normalizedText(line.text)).join("\n"));
    if (dates.length > 1 || (dates.length && statementDate && dates[0] !== statementDate))
      throw Error(`Page ${page.pageNumber}: the statement dates do not match.`);
    if (index === 0) {
      if (!draft.currency || dates.length !== 1)
        throw Error("The first selected page must explicitly state USD and one statement date.");
      statementDate = dates[0];
      if (
        !Number.isFinite(Date.parse(statementDate)) ||
        new Date(statementDate).toISOString().slice(0, 10) !== statementDate
      )
        throw Error("Verify the first selected page has a valid YYYY-MM-DD statement date.");
    }
    if (index < pages.length - 1 && totals.length)
      throw Error(`Page ${page.pageNumber}: a subtotal appears before the final selected page.`);
    if (index === pages.length - 1) {
      if (totals.length !== 1)
        throw Error("The final selected page must have exactly one stock-only subtotal.");
      const match = totals[0].text.match(stockTotal);
      if (!match || !Number.isFinite(amount(match[1])))
        throw Error("The final subtotal must label only stocks and contain one unscaled USD amount.");
      if (draft.rows.some((row) => row.line >= totals[0].lineNumber))
        throw Error("The final stock-only subtotal must follow all selected holdings rows.");
      total = match[1].replace(/\s/g, "");
    }
    rows.push(...draft.rows.map((row) => ({ ...row, pageNumber: page.pageNumber })));
    if (rows.length > 50)
      throw Error("Use at most 50 combined source rows across the selected pages.");
  }
  return { rows, manualLayout: false, total, date: statementDate, currency: "USD", blocked: false };
}
function reviewHoldings(draft, eligible, limit = 10) {
  if (draft.blocked)
    throw Error(
      "Use a table in unscaled USD with a single currency and at most 50 source rows.",
    );
  if (draft.currency !== "USD")
    throw Error("Verify the table currency is USD.");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
    !Number.isFinite(Date.parse(draft.date)) ||
    new Date(draft.date).toISOString().slice(0, 10) !== draft.date
  )
    throw Error("Enter the statement date as YYYY-MM-DD.");
  if (!draft.rows.length || draft.rows.length > limit)
    throw Error(`Use 1–${limit} supported stock rows.`);
  const seen = new Set();
  const checked = draft.rows.map((row, i) => {
    const ticker = normalizedText(row.ticker).trim().toUpperCase();
    if (!tickerPattern.test(ticker) || !eligible.has(ticker))
      throw Error(`Row ${i + 1}: select an eligible stock ticker.`);
    if (seen.has(ticker))
      throw Error(
        `Row ${i + 1}: duplicate ticker ${ticker}. Reconcile duplicate rows.`,
      );
    seen.add(ticker);
    const quantity = row.qty.trim() ? amount(row.qty) : null,
      price = row.price.trim() ? amount(row.price) : null;
    if (
      (quantity !== null && !Number.isFinite(quantity)) ||
      (price !== null && !Number.isFinite(price))
    )
      throw Error(`Row ${i + 1}: check quantity and price.`);
    const computed =
      quantity !== null && price !== null ? quantity * price : null;
    const value = row.value.trim() ? amount(row.value) : computed;
    if (!Number.isFinite(value) || value <= 0 || value > 1e12)
      throw Error(
        `Row ${i + 1}: enter market value, or both quantity and price.`,
      );
    if (computed !== null && Math.abs(computed - value) > 0.0100001)
      throw Error(
        `Row ${i + 1}: quantity × price differs from market value. Verify the source precision.`,
      );
    return { ticker, quantity, price, value };
  });
  const expected = amount(draft.total),
    total = checked.reduce((sum, r) => sum + r.value, 0);
  if (!Number.isFinite(expected) || Math.abs(expected - total) > 0.0100001)
    throw Error(
      "Enter the independent holdings subtotal from the source. Row values must reconcile within one cent.",
    );
  if (total < 1 || total > 1e9)
    throw Error("Supported simulation starting amounts are $1 to $1 billion.");
  return {
    as_of: draft.date,
    source: "reviewed_import",
    tickers: checked.map((r) => r.ticker),
    weights: checked.map((r) => r.value / total),
    total,
    checked,
  };
}
function exportCsv(portfolio) {
  return [
    "date,currency,ticker,quantity,price,market_value_usd,weight",
    ...portfolio.checked.map((r, i) =>
      [
        portfolio.as_of,
        "USD",
        r.ticker,
        r.quantity ?? "",
        r.price ?? "",
        r.value,
        portfolio.weights[i],
      ].join(","),
    ),
  ].join("\r\n");
}
module.exports = { parsePage, parsePages, reviewHoldings, exportCsv };
