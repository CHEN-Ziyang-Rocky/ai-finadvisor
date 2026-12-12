// Reconcile explicitly identified tax lots before the shared holdings validation.
const tolerance = 0.0100001;
// Match the source parser's eight decimal places without exponent notation or floating-point tails.
const decimal = value => value.toFixed(8).replace(/\.?0+$/, "");

function positive(row, field, amount, required = false) {
  const text = String(row[field] ?? "").trim();
  if (!text && !required) return null;
  const value = amount(text);
  if (!Number.isFinite(value) || value <= 0)
    throw Error(`Tax lots for ${row.ticker}: verify positive ${field}.`);
  return value;
}

function source(row) {
  return {
    ...(row.pageNumber == null ? {} : { pageNumber: row.pageNumber }),
    line: row.line,
    kind: row.kind === "lot" ? "lot" : "summary",
  };
}

function lotIdentity(row, quantity, value) {
  const ref = typeof row.lotRef === "string" ? row.lotRef.normalize("NFKC").trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(ref)) {
    if (!Number.isFinite(Date.parse(ref)) || new Date(ref).toISOString().slice(0, 10) !== ref)
      throw Error(`Tax lots for ${row.ticker}: verify the acquisition date.`);
    return ["date", ref, quantity, value ?? "unvalued"].join(":");
  }
  if (ref && !/^(?:unknown|n\/?a|none|various|multiple|not available|[-?]+)$/i.test(ref))
    return "id:" + ref.replace(/\s+/g, " ").toUpperCase();
  throw Error(`Tax lots for ${row.ticker}: each lot needs a source ID or acquisition date.`);
}

function resolveTaxLots(rows, amount) {
  const groups = new Map();
  for (const row of rows) {
    if (row.kind != null && !["summary", "lot"].includes(row.kind))
      throw Error(`Tax lots for ${row.ticker}: an unknown row type needs manual review.`);
    const ticker = String(row.ticker ?? "").trim().toUpperCase();
    if (!groups.has(ticker)) groups.set(ticker, []);
    groups.get(ticker).push(row);
  }
  const resolved = new Map();
  for (const [ticker, group] of groups) {
    const lots = group.filter(row => row.kind === "lot");
    if (!lots.length) {
      // Ordinary duplicates remain visible to the existing duplicate-ticker check.
      continue;
    }
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(ticker))
      throw Error("Tax lots need an explicit supported stock symbol on every row.");
    const summaries = group.filter(row => row.kind !== "lot");
    if (summaries.length > 1)
      throw Error(`Tax lots for ${ticker}: more than one position summary is ambiguous.`);
    const summary = summaries[0];
    const summaryQuantity = summary ? positive(summary, "qty", amount, true) : null;
    const summaryPrice = summary ? positive(summary, "price", amount) : null;
    let summaryValue = summary ? positive(summary, "value", amount) : null;
    if (summary && summaryValue === null && summaryPrice === null)
      throw Error(`Tax lots for ${ticker}: the position summary needs market value or market price.`);
    if (summary && summaryValue === null) summaryValue = summaryQuantity * summaryPrice;
    if (summaryPrice !== null && Math.abs(summaryQuantity * summaryPrice - summaryValue) > tolerance)
      throw Error(`Tax lots for ${ticker}: summary quantity × market price differs from market value.`);

    const identities = new Set();
    const verified = lots.map(row => {
      const quantity = positive(row, "qty", amount, true);
      const price = positive(row, "price", amount);
      let value = positive(row, "value", amount);
      if (value !== null && price !== null && Math.abs(quantity * price - value) > tolerance)
        throw Error(`Tax lots for ${ticker}: quantity × market price differs from a lot value.`);
      if (value === null && (price !== null || summaryPrice !== null))
        value = quantity * (price ?? summaryPrice);
      if (!summary && value === null)
        throw Error(`Tax lots for ${ticker}: each lot needs market value or quantity and market price.`);
      const identity = lotIdentity(row, quantity, value);
      if (identities.has(identity))
        throw Error(`Tax lots for ${ticker}: duplicate or mirrored lot identity needs reconciliation.`);
      identities.add(identity);
      return { row, quantity, price, value };
    });
    const quantity = verified.reduce((sum, lot) => sum + lot.quantity, 0);
    const quantityTolerance = Math.max(1e-8, Number.EPSILON * Math.max(quantity, summaryQuantity ?? 0) * 4);
    if (summary && Math.abs(quantity - summaryQuantity) > quantityTolerance)
      throw Error(`Tax lots for ${ticker}: lot quantities do not reconcile to the position summary.`);
    const priced = verified.map(lot => lot.price).filter(price => price !== null);
    if (summaryPrice !== null) priced.push(summaryPrice);
    if (priced.some(price => Math.abs(price - priced[0]) > 1e-8 * Math.max(1, priced[0])))
      throw Error(`Tax lots for ${ticker}: market prices disagree across the position.`);
    const valued = verified.filter(lot => lot.value !== null);
    const detailValue = valued.reduce((sum, lot) => sum + lot.value, 0);
    if (valued.length && valued.length !== verified.length)
      throw Error(`Tax lots for ${ticker}: partial lot values need a verified market price on every unvalued lot.`);
    if (summary && (detailValue - summaryValue > tolerance ||
      (valued.length === verified.length && Math.abs(detailValue - summaryValue) > tolerance)))
      throw Error(`Tax lots for ${ticker}: lot values do not reconcile to the position summary.`);
    const value = summary ? summaryValue : detailValue;
    if (!Number.isFinite(quantity) || !Number.isFinite(value) || quantity <= 0 || value <= 0 || value > 1e12)
      throw Error(`Tax lots for ${ticker}: the combined position exceeds supported positive amounts.`);
    const first = summary || lots[0];
    resolved.set(ticker, {
      ...first,
      ticker,
      kind: "summary",
      qty: decimal(summary ? summaryQuantity : quantity),
      price: summaryPrice !== null ? decimal(summaryPrice) : (priced.length === verified.length ? decimal(priced[0]) : ""),
      value: decimal(value),
      needsReview: group.some(row => row.needsReview),
      sources: group.map(source),
      lotCount: lots.length,
    });
  }
  const emitted = new Set();
  return rows.flatMap(row => {
    const ticker = String(row.ticker ?? "").trim().toUpperCase();
    if (!resolved.has(ticker)) return [row];
    if (emitted.has(ticker)) return [];
    emitted.add(ticker);
    return [resolved.get(ticker)];
  });
}

module.exports = { resolveTaxLots };
