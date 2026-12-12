const { stackedHeader } = require("./statementLayout");
const { resolveTaxLots } = require("./taxLots");
const { positionCurrency } = require("./positionFilters");

// Recognize only table labels that identify the amount or an explicitly ignored column.
const tickerPattern = /^[A-Z][A-Z0-9.-]{0,9}$/;
const holdingFields = new Set(["ticker", "qty", "price", "value"]);
const textFields = new Set(["identity", "description", "currency", "side", "type", "level", "lot", "acquired"]);
const aliases = {
  ticker: ["ticker", "symbol", "stock symbol", "股票代码", "股票代碼", "证券代码", "證券代碼", "股票编号", "股票編號"],
  identity: ["symbol/description", "symbol / description", "description/symbol", "description / symbol", "symbol and description", "symbol and name", "security name and symbol", "security description and symbol", "ticker and name", "股票代码及名称", "股票代碼及名稱", "证券代码及名称", "證券代碼及名稱", "代码及名称", "代碼及名稱", "代码/名称", "代碼/名稱"],
  qty: ["qty", "quantity", "shares", "持仓数量", "持倉數量", "持有数量", "持有數量", "头寸", "頭寸", "股份数量", "股份數量", "股数", "股數", "数量", "數量"],
  price: ["price", "unit price", "price per unit", "last price", "close price", "closing price", "market price", "mark price", "收盘价", "收盤價", "收市价", "收市價", "现价", "現價", "市价", "市價", "单价", "單價"],
  value: ["value", "market value", "position value", "ending market value", "持仓市值", "持倉市值", "股票市值", "证券市值", "證券市值", "市值"],
  description: ["description", "security description", "security name", "company name", "证券名称", "證券名稱", "股票名称", "股票名稱", "名称", "名稱"],
  type: ["security type", "asset class", "证券类别", "證券類別", "资产类别", "資產類別"],
  sector: ["sector", "industry", "行业", "行業", "板块", "板塊"],
  cost: ["cost basis", "total cost basis", "total cost", "成本", "持仓成本", "持倉成本", "成本总额", "成本總額"],
  costPrice: ["cost price", "average cost", "average cost basis", "average price", "平均价", "平均價", "成本价", "成本價", "平均成本"],
  // The extra P&L column may contain this observed Chinese OCR variant.
  unrealized: ["unrealized p&l", "unrealized g/l", "unrealized gain/loss", "unrealized gain or loss", "unrealized gain/(loss)", "unrealized gain / loss", "未实现盈亏", "未实现盈乞", "未實現盈虧", "浮动盈亏", "浮動盈虧"],
  baseValue: ["base value", "base currency value", "market value in base currency", "折算市值", "本币市值", "本幣市值", "基础货币市值", "基礎貨幣市值"],
  income: ["estimated annual income", "est annual income", "est. annual income", "est. annual income (eai)", "income (eai)", "eai"],
  yield: ["yield", "estimated yield", "est. yield", "est. yield (ey)", "estimated yield (ey)", "(ey)", "ey"],
  weight: ["% of account assets", "% of account", "% of nav", "weight", "持仓占比", "持倉佔比", "占比", "佔比"],
  currency: ["currency", "position currency", "asset currency", "local currency", "币种", "幣種", "货币", "貨幣", "原币", "原幣"],
  side: ["side", "position side", "long/short", "long / short", "方向", "持仓方向", "持倉方向", "多空"],
  fx: ["fx rate to base", "exchange rate", "汇率", "匯率"],
  level: ["level of detail", "row type", "行类型", "列類型"],
  lot: ["lot id", "tax lot id", "tax lot", "lot number", "批次编号", "批次編號", "税务批次", "稅務批次"],
  acquired: ["date acquired", "acquisition date", "open date", "acquired", "买入日期", "買入日期", "取得日期"],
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

function supportedHeader(columns) {
  return columns.some(field => ["ticker", "identity", "description"].includes(field)) &&
    new Set(columns).size === columns.length &&
    (columns.includes("value") ||
      (columns.includes("qty") && columns.includes("price") && !columns.includes("baseValue")) ||
      (columns.includes("baseValue") && (columns.includes("currency") || columns.includes("side"))));
}

function classify(label) {
  const fields = readLabels(undecoratedHeader(label));
  return fields.length === 1 ? fields[0].field : null;
}

function tableHeader(line, next) {
  const columns = readLabels(undecoratedHeader(line.text)).map(part => part.field);
  if (supportedHeader(columns))
    return { columns, anchors: columnAnchors(line.words, columns), length: 1 };
  const stacked = next && stackedHeader(line, next, classify);
  if (!stacked) return null;
  const stackedColumns = stacked.map(({ field }) => field);
  return supportedHeader(stackedColumns)
    ? { columns: stackedColumns, anchors: stacked.map(({ x }) => x), length: 2 }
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
      if (columns[index] === "description" || columns[index] === "identity") {
        const end = anchors[index + 1];
        return x >= start - width * 0.25 && x < (end == null ? 1 : end - width * 0.45);
      }
      return Math.abs(x - start) < width * (extraColumns ? 0.46 : 0.22);
    });
    if (i < 0) {
      if (!extraColumns) return {};
      continue;
    }
    const field = columns[i];
    if (!holdingFields.has(field) && !textFields.has(field)) continue;
    const cell = normalizedText(text).trim().replace(/^\$\s+(?=\d)/, "$");
    if (cell === "$") continue;
    if (textFields.has(field)) fields[field] = [fields[field], cell].filter(Boolean).join(" ");
    else {
      if (field in fields || /\s/.test(cell)) ambiguous.add(field);
      fields[field] = cell;
    }
  }
  for (const field of ambiguous) delete fields[field];
  return fields;
}

function tickerFromIdentity(cell, labelled) {
  const text = normalizedText(cell).trim();
  if (labelled && tickerPattern.test(text)) return text;
  // Use explicit notations only. A company name can begin with an unrelated acronym.
  return text.match(/^.+\(([A-Z][A-Z0-9.-]{0,9})\)$/u)?.[1] ||
    (labelled ? text.match(/^([A-Z][A-Z0-9.-]{0,9})\s+(?:[-–—]|\|)\s+\S/u)?.[1] : "") || "";
}

const usdLabel = /\bUSD\b|\bUS dollars?\b|US\s*\$|美元|美金/iu;
const usdCell = /^(?:USD|US dollars?|US\s*\$|美元|美金)$/iu;
const baseUnit = /(?:\bbase\s+currenc(?:y|ies)\b|基础货币|基礎貨幣|本位币|本位幣|折算币种|折算幣種)\s*[:=]?\s*(?:USD\b|US dollars?\b|US\s*\$|美元|美金)/giu;
const stockType = /^(?:stk|common\s+stocks?|stocks?|equities|common\s+equity|股票|普通股)$/iu;
const nonStockType = /^(?:cash|bonds?|mutual funds?|options?|futures?|fixed income|preferred stocks?|现金|現金|债券|債券|基金|期权|期權|期货|期貨|优先股|優先股)$/iu;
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
const mixedSection = /^\s*(?:cash(?:\s+(?:and cash equivalents|balance|holdings|and money market))?|bonds?|fixed income|preferred stocks?|mutual funds?|options?|futures?|other assets|short\s+(?:open\s+)?positions|现金|現金|债券|債券|优先股|優先股|期权|期權|期货|期貨|空头持仓|空頭持倉)\s*:?\s*$/iu;

const summaryLevel = /^(?:summary|position|汇总|彙總|合计|合計)$/iu;
const lotLevel = /^(?:lot|tax lot|税务批次|稅務批次|批次)$/iu;
const blankLotField = /^(?:[-—]?|--|n\/?a|various|multiple|不适用|不適用)$/iu;
const stockSection = /^(?:stocks?|common\s+stocks?|commonstock|equities|股票|普通股)$/iu;
const labelledStockTotal = /^total\s+stocks?\s*(?:\(\s*\d+(?:\.\d+)?%\s+of\s+account\s+holdings\s*\))?\s*[:|]?\s+(?=\$?\s*\d)/iu;

const scaledAmount = /\b(?:pence|cents?|thousands?|millions?|billions?|000s)\b|千[元美元]|(?:万|萬|百萬|百万|亿|億)(?:元|美元)|(?<![\p{Script=Han}])(?:千|万|萬)\s*USD/iu;
const scaledCurrencyHeading = /^(?:currency\s*[:=]?\s*)?[a-z]{3}\s+(?:in\s+)?(?:thousands?|millions?|billions?|cents?|pence)\s*$/iu;
const negativeCell = /^\$?\s*[-−(]\s*\$?\s*\d/u;
const subtotalNumber = /^(?:(?:[-−+]?\s*\$?\s*|\$\s*[-−+]?\s*)[0-9,.]+|\(\s*\$?\s*[0-9,.]+\s*\))$/u;
function currencyHeading(text) {
  return positionCurrency(text.replace(/^(?:(?:asset|position|local)\s+currency|currency|币种|幣種|货币|貨幣)\s*[:=]?\s*/iu, "").trim());
}
function directionHeading(text) {
  if (/^(?:short\s+(?:open\s+)?positions|空头持仓|空頭持倉)\s*:?$/iu.test(text)) return "short";
  if (/^(?:long\s+(?:open\s+)?positions|多头持仓|多頭持倉)\s*:?$/iu.test(text)) return "long";
  return "";
}
function positionSubtotal(text) {
  const english = text.match(/^(?:sub[ -]?)?total\s+(?:(stocks?|stock holdings|common stocks?|equities)\s+)?([a-z]{3})(?:\s+(long|short|net)(?:\s+positions)?)?\s*[:|]?\s+(.+)$/iu);
  const chinese = !english && text.match(/^(股票|普通股)\s*(?:市值)?\s*(?:小[计計]|合[计計]|[总總][计計])\s*([a-z]{3}|美元|美金|港元|人民币|人民幣)\s*(多[头頭]|空[头頭]|[净淨]额|[净淨]額)\s*[:|]?\s*(.+)$/iu);
  if (!english && !chinese) return null;
  const [, scope, currency, side, rest] = english || chinese;
  if (!positionCurrency(currency) || !/^[($+−-]?\s*\$?\s*\d/u.test(rest)) return null;
  const direction = chinese ? (/^多/u.test(side) ? "long" : /^空/u.test(side) ? "short" : "net") : side?.toLowerCase();
  return { scoped: Boolean(scope), scope: scope?.toLowerCase(), currency: positionCurrency(currency),
    explicitSide: Boolean(direction), kind: direction || "net",
    value: subtotalNumber.test(rest) ? rest.replace(/\s/g, "") : "" };
}

function readPage(lines) {
  const preamble = [];
  let currency = "";
  let blocked = false, mixed = false, excluded = false;
  let columns = null, anchors = null, tables = 0, extraColumns = false;
  let summaryTicker = "";
  let active = false;
  const subtotals = [];
  const rows = [];
  const positionRows = [], positionTotals = [];
  let groupCurrency = "", groupSide = "", sawCurrencyGroup = false, sawSideGroup = false, structuralIssue = false;
  for (let line = 0; line < lines.length; line++) {
    const source = lines[line];
    const text = normalizedText(source.text).trim();
    const heading = tableHeader(source, lines[line + 1]);
    if (heading) {
      tables++;
      ({ columns, anchors } = heading);
      extraColumns = columns.some(field => !holdingFields.has(field));
      const label = lines.slice(line, line + heading.length).map(item => normalizedText(item.text)).join(" ");
      if (usdLabel.test(label.replace(baseUnit, ""))) currency = "USD";
      line += heading.length - 1;
      summaryTicker = "";
      active = true;
      excluded = false;
      groupCurrency = "";
      groupSide = "";
      continue;
    }
    if (!columns) preamble.push(text);
    if (columns && scaledCurrencyHeading.test(text) && scaledAmount.test(text)) {
      structuralIssue = true;
      blocked = true;
      continue;
    }
    const native = columns && currencyHeading(text);
    if (native) {
      groupCurrency = native;
      groupSide = "";
      sawCurrencyGroup = true;
      if (native === "USD") currency = "USD";
      else blocked = true;
      summaryTicker = "";
      continue;
    }
    const sideHeading = columns && directionHeading(text);
    if (sideHeading) {
      groupSide = sideHeading;
      sawSideGroup = true;
      if (sideHeading === "short") mixed = true;
      summaryTicker = "";
      continue;
    }
    if (mixedSection.test(text)) {
      if (columns || /short|空头|空頭/iu.test(text)) {
        mixed = true;
        structuralIssue = true;
      }
      summaryTicker = "";
      excluded = true;
    }
    if (stockSection.test(text)) summaryTicker = "";
    if (totalLine.test(text)) {
      // The value cell must be independently printed on a stock-only subtotal.
      const single = text.match(stockTotal) || (!extraColumns && text.match(simpleTotal));
      const aligned = labelledStockTotal.test(text) && recoverAlignedCells(source.words, columns || [], anchors, extraColumns).value;
      if (columns) {
        const qualified = positionSubtotal(text);
        if (qualified && ((qualified.scoped && qualified.explicitSide) || qualified.currency === groupCurrency)) {
          const value = qualified.value || recoverAlignedCells(source.words, columns, anchors, extraColumns).value || "";
          positionTotals.push({ ...qualified, value, line });
        }
        subtotals.push({ value: single ? single[1].replace(/\s/g, "") : aligned || "", line });
        if (stockTotal.test(text) || aligned) active = false;
        if (single && usdLabel.test(text)) currency = "USD";
      }
      summaryTicker = "";
      continue;
    }
    if (!columns || excluded || !/\d/.test(text)) continue;
    const tokens = text.replace(/\$\s+(?=\d)/g, "$").split(/[\s|]+/u);
    const separated = text.includes("|") && text.split("|").map(cell => cell.trim());
    // Extra description and cost columns need positions or explicit cell separators.
    const exact = separated && separated.length === columns.length ? separated
      : !extraColumns && tokens.length === columns.length ? tokens : null;
    const fields = exact
      ? Object.fromEntries(columns.map((field, i) => [field, exact[i]]))
      : recoverAlignedCells(source.words, columns, anchors, extraColumns);
    const sourceIdentity = fields.identity || (!columns.includes("ticker") ? fields.description : "");
    const explicitTicker = fields.ticker || tickerFromIdentity(sourceIdentity, columns.includes("identity")) ||
      (!extraColumns && columns[0] === "ticker" && tickerPattern.test(tokens[0]) ? tokens[0] : "");
    const lotId = blankLotField.test(fields.lot || "") ? "" : fields.lot;
    const acquired = blankLotField.test(fields.acquired || "") ? "" : fields.acquired;
    const lotRef = lotId || (acquired && statementDates(acquired)[0]) || "";
    const kind = lotLevel.test(fields.level || "") || lotRef ? "lot"
      : summaryLevel.test(fields.level || "") ? "summary" : "";
    const lotIssue = (fields.level && !lotLevel.test(fields.level) && !summaryLevel.test(fields.level)) ||
        (summaryLevel.test(fields.level || "") && lotRef) || (acquired && !lotRef);
    if (lotIssue) blocked = true;
    // Blank symbols can inherit from the immediately preceding typed position only.
    const ticker = explicitTicker || (kind === "lot" && !fields.ticker && !sourceIdentity ? summaryTicker : "");
    if (kind === "summary") summaryTicker = tickerPattern.test(ticker) ? ticker : "";
    else if (kind !== "lot" || (explicitTicker && explicitTicker !== summaryTicker)) summaryTicker = "";
    if (columns.includes("currency")) {
      if (usdCell.test(fields.currency || "")) currency = "USD";
      else if (fields.currency || tickerPattern.test(ticker)) blocked = true;
    }
    if (foreignUnit.test(fields.value || "") || foreignUnit.test(fields.price || "")) blocked = true;
    if (columns.includes("type") && !stockType.test(fields.type || "")) blocked = true;
    if (!active && !tickerPattern.test(ticker) && !fields.qty && !fields.price && !fields.value && !kind) continue;
    if ([fields.qty, fields.price, fields.value].some(cell => negativeCell.test(cell || "")) ||
        /^(?:short|空头|空頭)$/iu.test(fields.side || "")) mixed = true;
    const row = {
      ticker,
      qty: (fields.qty || "").replace(/\s*股$/u, ""),
      price: fields.price || "",
      value: fields.value || "",
      line,
      ...(kind ? { kind, lotRef } : {}),
      needsReview: Boolean(source.quantityCorrection) || (source.confidence != null && source.confidence < 85) ||
        [fields.qty, fields.price, fields.value].some(cell => cell && !Number.isFinite(amount(cell))) ||
        (!exact && columns.some(field => holdingFields.has(field) && !fields[field])),
    };
    rows.push(row);
    const rowCurrency = positionCurrency(fields.currency || "");
    const issue = lotIssue ? "The tax-lot label is ambiguous."
      : columns.includes("side") && !fields.side ? "The position side is missing."
      : columns.includes("type") && !stockType.test(fields.type || "") && !nonStockType.test(fields.type || "") ? "The asset class is unclear."
      : rowCurrency && groupCurrency && rowCurrency !== groupCurrency ? "The row currency disagrees with its group."
      : "";
    positionRows.push({
      ...row, currency: rowCurrency || (!columns.includes("currency") ? groupCurrency : ""),
      sideLabel: columns.includes("side") ? (fields.side || "?") : groupSide,
      isStock: !nonStockType.test(fields.type || ""),
      requiresNativeValue: columns.includes("baseValue") && !fields.value,
      ...(issue ? { issue } : {}),
    });
    if (scaledAmount.test(fields.value || "") || scaledAmount.test(fields.price || "")) structuralIssue = true;
  }
  const metadata = preamble.join("\n");
  if (usdLabel.test(metadata.replace(baseUnit, ""))) currency = "USD";
  const dates = statementDates(metadata);
  const supported = tables === 1 && (columns.includes("ticker") || rows.some(row => tickerPattern.test(row.ticker)));
  const explicitNative = preamble.map(currencyHeading).filter(Boolean);
  const defaultCurrency = explicitNative.length ? (new Set(explicitNative).size === 1 ? explicitNative[0] : "")
    : usdLabel.test(metadata.replace(baseUnit, "")) && !foreignUnit.test(metadata) ? "USD" : "";
  if (!columns?.includes("currency") && !sawCurrencyGroup && defaultCurrency)
    positionRows.forEach(row => { row.currency ||= defaultCurrency; });
  const convertedOnly = columns?.includes("baseValue") && !columns.includes("value");
  const typed = positionTotals.length > 0 || sawCurrencyGroup || sawSideGroup || convertedOnly || Boolean(columns?.includes("side")) ||
    Boolean(columns?.includes("currency") && positionRows.some(row => row.currency !== "USD"));
  return {
    rows: supported ? rows.slice(0, 50) : [],
    manualLayout: !supported,
    total: supported && subtotals.length === 1 && Number.isFinite(amount(subtotals[0].value)) ? subtotals[0].value : "",
    date: supported && dates.length === 1 ? dates[0] : "",
    currency: supported ? currency : "",
    blocked: blocked || mixed || foreignUnit.test(metadata) || rows.length > 50 || convertedOnly || Boolean(!currency && columns?.includes("baseValue")),
    ...(mixed ? { layoutIssue: "This table includes mixed rows or short positions. Choose a separate USD long-only stock table." } : {}),
    columns, tables, dates, subtotals,
    positionRows, positionTotals, typed, structuralIssue: structuralIssue || scaledAmount.test(metadata) || rows.length > 50,
    mixed,
  };
}

function consolidate(draft) {
  try {
    return { ...draft, rows: resolveTaxLots(draft.rows, amount) };
  } catch (error) {
    return { ...draft, layoutIssue: error.message };
  }
}

function parsePage(lines) {
  const { columns, tables, dates, subtotals, positionRows, positionTotals, typed, structuralIssue, mixed, ...draft } = readPage(lines);
  return consolidate(draft);
}

function positionSource(pages) {
  const reads = pages.map(page => ({ page, result: readPage(page.lines) }));
  if (!reads.some(({ result }) => result.typed || result.mixed)) return null;
  const dates = [...new Set(reads.flatMap(({ result }) => result.dates))];
  const columns = reads[0]?.result.columns?.join("|");
  const located = (rows, page) => rows.map(row => ({
    ...row, line: page.lines[row.line]?.sourceLine ?? row.line, pageNumber: page.pageNumber,
  }));
  const rows = reads.flatMap(({ page, result }) => located(result.positionRows, page)).slice(0, 51);
  if (!rows.length) return null;
  const blocked = rows.length > 50 || reads.some(({ page, result }, i) => result.structuralIssue ||
    result.tables !== 1 || result.columns?.join("|") !== columns ||
    (i && page.pageNumber !== reads[i - 1].page.pageNumber + 1));
  const date = dates[0];
  const invalidDate = dates.length !== 1 || !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date;
  return { rows, date: invalidDate ? "" : date,
    blocked: blocked || (invalidDate ? "The statement date is missing or ambiguous." : false),
    totals: reads.flatMap(({ page, result }) => located(result.positionTotals, page)) };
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
    const draft = readPage(page.lines);
    if (draft.tables !== 1 || draft.manualLayout)
      throw Error(`Page ${page.pageNumber}: use exactly one supported stock-table header.`);
    const schema = draft.columns;
    if (columns && schema.join("|") !== columns.join("|"))
      throw Error(`Page ${page.pageNumber}: the repeated stock-table columns do not match.`);
    columns = schema;
    const totals = draft.subtotals;
    if (draft.layoutIssue) throw Error(`Page ${page.pageNumber}: ${draft.layoutIssue}`);
    if (draft.blocked)
      throw Error(`Page ${page.pageNumber}: use unscaled USD and at most 50 source rows.`);
    if (!draft.rows.length)
      throw Error(`Page ${page.pageNumber}: the selected stock table has no holdings rows.`);
    if (
      draft.rows.some((row) => !tickerPattern.test(row.ticker)) ||
      page.lines.some((line) => mixedSection.test(normalizedText(line.text)))
    )
      throw Error(`Page ${page.pageNumber}: unsupported or mixed rows need a separate page review.`);
    const dates = draft.dates;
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
      const subtotal = totals[0];
      const text = normalizedText(page.lines[subtotal.line].text).trim();
      if ((!stockTotal.test(text) && !labelledStockTotal.test(text)) || !Number.isFinite(amount(subtotal.value)))
        throw Error("The final subtotal must label only stocks and contain one unscaled USD amount.");
      if (draft.rows.some((row) => row.line >= subtotal.line))
        throw Error("The final stock-only subtotal must follow all selected holdings rows.");
      total = subtotal.value;
    }
    rows.push(...draft.rows.map((row) => ({ ...row, pageNumber: page.pageNumber })));
    if (rows.length > 50)
      throw Error("Use at most 50 combined source rows across the selected pages.");
  }
  return consolidate({ rows, manualLayout: false, total, date: statementDate, currency: "USD", blocked: false });
}
function reviewHoldings(draft, eligible, limit = 10) {
  if (draft.layoutIssue) throw Error(draft.layoutIssue);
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
module.exports = { parsePage, parsePages, reviewHoldings, exportCsv, tableHeader,
  positionSource, currencyHeading, directionHeading, positionSubtotal };
