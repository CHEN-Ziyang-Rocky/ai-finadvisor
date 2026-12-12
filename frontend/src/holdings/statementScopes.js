// Select only explicitly delimited stock sections with their own printed subtotal.
const { currencyHeading, directionHeading, positionSubtotal } = require("./review");
const stockNames = new Map([
  ["stocks", "stocks"], ["stock holdings", "stocks"], ["equities", "equities"],
  ["common stock", "common"], ["common stocks", "common"], ["commonstock", "common"], ["c ommon stocks", "common"],
  ["domestic stock", "domestic"], ["domestic stocks", "domestic"], ["us stocks", "domestic"], ["u.s. stocks", "domestic"],
  ["international stocks", "international"], ["foreign stocks", "international"],
  ["股票", "stocks"], ["股票持仓", "stocks"], ["股票持倉", "stocks"], ["普通股", "common"],
  ["美股", "domestic"], ["美国股票", "domestic"], ["美國股票", "domestic"],
]);
const stockTitle = /^(.*?)(?:\s+\((cont\.?|continued)\)|\s*（(续|續)）)?\s*:?$/iu;
const nonStock = /^(?:cash(?:\s+(?:and cash equivalents|balance|holdings|and money market))?|core account|bonds?(?:\s+and cds?)?|fixed income|preferred stocks?|mutual funds?|exchange[- ]traded (?:funds|products)|etfs?|options?|futures?|other assets|(?:short|long)\s+(?:open\s+)?positions|account summary|account activity|transactions|activity|dividends|现金|現金|债券|債券|基金|优先股|優先股|期权|期權|期货|期貨|空头持仓|空頭持倉|账户汇总|帳戶彙總)\s*:?$/iu;
const accountTitle = /^(?:holdings(?:\s+\((?:continued|cont\.?)\))?\s+)?(?:(?:brokerage|retirement|taxable|individual)\s+)?(?:account(?:\s+(?:id|number|no\.?))?|账\s*户(?:号码|号)?|帳\s*戶(?:號碼|號)?|賬\s*戶(?:號碼|號)?)\s*(?:[:#]\s*|\s+)([a-z0-9*•-]+)$/iu;
const dateText = /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号號]|\b(?:jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\s+\d{1,2},\s*\d{4}\b/iu;
const unitText = /^(?:(?:currency|unit|currency of holdings|position currency|币种|幣種|货币|貨幣)\s*[:=]?\s*)?(?:USD|US dollars?|US\s*\$|美元|美金|EUR|GBP|JPY|CNY|CNH|RMB|HKD|CAD|AUD|CHF|NZD|SGD|港币|港幣|港元|人民币|人民幣|欧元|歐元|加元|澳元|日元)(?:\s+in\s+(?:thousands|millions|cents)|\s*\((?:千|萬|万)元\))?$/iu;
const totalLooking = /^(?:(?:sub[ -]?)?total\b|.*\b(?:sub[ -]?)?total\b|.*(?:小[计計]|合[计計]|[总總][计計]))/iu;
const continuation = /\b(?:holdings|positions)\s*\((?:cont\.?|continued)\)\s*$/iu;
const shortHeading = /^(?:short\s+(?:open\s+)?positions|空头持仓|空頭持倉)\s*:?$/iu;
const longHeading = /^(?:long\s+(?:open\s+)?positions|多头持仓|多頭持倉)\s*:?$/iu;
const tidy = (line) => String(line?.text ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim();

function stockHeading(text) {
  const match = text.match(stockTitle);
  const label = match[1].trim();
  const type = stockNames.get(label.toLowerCase());
  return type ? { label: type === "common" && /[a-z]/i.test(label) ? "Common stocks" : label,
    type, continued: Boolean(match[2] || match[3]) } : null;
}

function stockSubtotal(text) {
  const suffix = /^(.*?)\s*(\(\s*\d+(?:\.\d+)?%\s+of\s+account\s+holdings\s*\))?\s*[:|]?\s*(?=\$?\s*\d)/iu;
  const match = text.match(suffix);
  if (!match) return null;
  const label = match[1].trim();
  const named = label.match(/^(?:sub[ -]?)?total\s+(.+)$|^(.+?)\s+(?:sub[ -]?)?total$/iu);
  const chinese = label.match(/^(.+?)\s*(?:市值)?\s*(?:小[计計]|合[计計]|[总總][计計])$/iu);
  const type = stockNames.get((named?.[1] || named?.[2] || chinese?.[1] || "").trim().toLowerCase());
  if (!type) return null;
  return { type, text: `Total Stocks ${match[2] ? match[2] + " " : ""}${text.slice(match[0].length)}` };
}

function accountLabel(key, ordinal) {
  if (!key) return "Statement";
  const clear = key.match(/[a-z0-9]{4}$/iu)?.[0];
  return clear && key.length > 4 ? `Account ${ordinal} · ending ${clear}` : `Account ${ordinal}`;
}

function openSection(heading, account, pageNumber, sourceLine, previous) {
  return {
    ...heading, account, startPage: pageNumber, startLine: sourceLine,
    parentType: previous?.type,
    parts: previous?.parts || [],
  };
}

function addHeader(section, pageNumber, entries, metadata, filtered) {
  if (section.parts.at(-1)?.pageNumber === pageNumber) {
    // Multiple competing headers cannot establish a single monetary column.
    section.ambiguous = true;
    return;
  }
  section.parts.push({
    pageNumber, lines: [...metadata, ...entries], rowLines: [], filtered,
    startLine: entries[0].sourceLine, endLine: entries.at(-1).sourceLine,
  });
}

function finishSection(section, subtotal) {
  if (!section) return;
  const parts = section.parts;
  if (section.ambiguous || !parts.length || parts.some((part, i) => !part.rowLines.length ||
    (i > 0 && part.pageNumber !== parts[i - 1].pageNumber + 1)) ||
    (!subtotal && !parts.some(part => part.filtered))) return;
  const end = parts.at(-1);
  if (subtotal) {
    end.lines.push(subtotal);
    end.endLine = subtotal.sourceLine;
  }
  const sections = section.account.sections;
  sections.push({ id: `${section.account.id}-section-${sections.length + 1}`, label: section.label, pages: parts });
}

function discoverStatementScopes(pages, tableHeader) {
  const accounts = new Map();
  function account(key, printedId = key) {
    if (!accounts.has(key)) {
      const ordinal = accounts.size + 1;
      accounts.set(key, { id: `account-${ordinal}`, label: accountLabel(printedId, ordinal), sections: [] });
    }
    return accounts.get(key);
  }
  let accountKey = null, printedId = null, active = null, otherAsset = false, shorts = false;
  let hasNonStock = false, hasTable = false;
  for (const { pageNumber, lines } of pages) {
    if (!Array.isArray(lines)) continue;
    let lastHeader = null, metadata = [];
    let commonMetadata = [], seenAccount = false, continuedPage = false;
    for (let sourceLine = 0; sourceLine < lines.length; sourceLine++) {
      const original = lines[sourceLine];
      const text = tidy(original);
      if (!text) continue;
      const located = { ...original, sourceLine };
      const id = text.match(accountTitle)?.[1];
      if (id && /\d/u.test(id)) {
        const nextId = id.toUpperCase();
        const masked = /[*•]|^XX/u.test(nextId);
        const same = nextId === printedId &&
          (!masked || continuedPage || /\((?:continued|cont\.?)\)/iu.test(text));
        if (!seenAccount) commonMetadata = metadata;
        seenAccount = true;
        if (!same) {
          finishSection(active);
          active = null;
          otherAsset = false;
          shorts = false;
          continuedPage = false;
          // Identical printed suffixes are not enough to join masked accounts.
          accountKey = masked ? `masked:${pageNumber}:${sourceLine}` : nextId;
        }
        else continuedPage = true;
        printedId = nextId;
        account(accountKey, printedId);
        metadata = [...commonMetadata];
        lastHeader = null;
        continue;
      }
      const heading = stockHeading(text);
      if (heading) {
        if (shorts) continue;
        otherAsset = false;
        if (active?.type === heading.type && active.startPage === pageNumber &&
          active.parts.every((part) => !part.rowLines.length)) {
          active.label = heading.label;
          continue;
        }
        if (active?.type === heading.type && active.startPage < pageNumber &&
          (heading.continued || continuedPage)) {
          continuedPage = true;
          continue;
        }
        const nested = active && ["stocks", "equities"].includes(active.type) &&
          !["stocks", "equities"].includes(heading.type) && active.startPage === pageNumber &&
          active.parts.every((part) => !part.rowLines.length);
        if (!nested) finishSection(active);
        active = openSection(heading, account(seenAccount ? accountKey : null), pageNumber, sourceLine, nested ? active : null);
        if (!active.parts.length && lastHeader) addHeader(active, pageNumber, lastHeader.entries, metadata, lastHeader.filtered);
        lastHeader = null;
        continue;
      }
      const positionPart = active?.parts.at(-1);
      if (positionPart?.pageNumber === pageNumber && (currencyHeading(text) || directionHeading(text))) {
        positionPart.lines.push(located);
        positionPart.filtered = true;
        positionPart.endLine = sourceLine;
        continue;
      }
      if (nonStock.test(text) || longHeading.test(text)) {
        hasNonStock = true;
        if (shortHeading.test(text)) shorts = true;
        if (longHeading.test(text)) shorts = false;
        otherAsset = !longHeading.test(text);
        finishSection(active);
        active = null;
        lastHeader = null;
        continue;
      }
      if (continuation.test(text)) {
        continuedPage = true;
        continue;
      }
      const header = tableHeader(original, lines[sourceLine + 1]);
      if (header) {
        hasTable = true;
        const entries = lines.slice(sourceLine, sourceLine + header.length).map((line, offset) =>
          ({ ...line, sourceLine: sourceLine + offset }));
        const filtered = header.columns.includes("currency") || header.columns.includes("side");
        if (active && (active.startPage === pageNumber || continuedPage)) {
          addHeader(active, pageNumber, entries, metadata, filtered);
        } else if (!active && seenAccount && !otherAsset && !shorts) {
          active = openSection({ type: "stocks", label: "Stocks" }, account(accountKey), pageNumber, sourceLine);
          addHeader(active, pageNumber, entries, metadata, filtered);
        } else {
          finishSection(active);
          active = null;
          lastHeader = otherAsset || shorts ? null : { entries, filtered };
        }
        sourceLine += header.length - 1;
        continue;
      }
      const part = active?.parts.at(-1);
      const qualified = positionSubtotal(text);
      if (part?.pageNumber === pageNumber && qualified &&
          (!qualified.scoped || stockNames.get(qualified.scope) === active.type)) {
        part.lines.push(located);
        part.filtered = true;
        part.endLine = sourceLine;
        continue;
      }
      const subtotal = stockSubtotal(text);
      if (subtotal || totalLooking.test(text)) {
        if (part?.pageNumber === pageNumber && subtotal &&
          (subtotal.type === active.type || subtotal.type === active.parentType))
          finishSection(active, { ...located, text: subtotal.text });
        else finishSection(active);
        active = null;
        lastHeader = null;
        continue;
      }
      if (part?.pageNumber === pageNumber) {
        if (unitText.test(text)) part.lines.unshift(located);
        else {
          part.lines.push(located);
          if (/\d/u.test(text)) part.rowLines.push(sourceLine);
        }
        part.endLine = sourceLine;
      } else if (dateText.test(text) || unitText.test(text)) {
        metadata = [...metadata, located];
      } else if (/\d/u.test(text)) {
        // Do not reuse a generic header across intervening values.
        lastHeader = null;
      }
    }
  }
  finishSection(active);
  const options = [...accounts.values()];
  const sectionCount = options.reduce((count, entry) => count + entry.sections.length, 0);
  return { requiresSelection: options.length > 1 || sectionCount > 1 || (hasNonStock && hasTable), accounts: options };
}

function parseStatementScope(scope, parsePage, parsePages) {
  const { pages } = scope;
  const draft = pages.length === 1 ? parsePage(pages[0].lines) : parsePages(pages);
  if (!draft.blocked && !draft.layoutIssue && (draft.manualLayout || !draft.total)) {
    throw Error("This stock section needs a readable table and an independent market value subtotal.");
  }
  function restore(row) {
    const pageNumber = row.pageNumber ?? pages[0].pageNumber;
    const page = pages.find((source) => source.pageNumber === pageNumber);
    return { ...row, pageNumber, line: page?.lines[row.line]?.sourceLine ?? null };
  }
  return { ...draft, rows: draft.rows.map((row) => ({
    ...restore(row), ...(row.sources ? { sources: row.sources.map(restore) } : {}),
  })) };
}

module.exports = { discoverStatementScopes, parseStatementScope };
