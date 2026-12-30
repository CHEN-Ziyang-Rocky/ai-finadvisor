// These rules cover the reviewed English release notices only. A pointer
// to an exhibit, its number or a filing item alone cannot supply a subject.
const deliveries = require('./deliveries.json');
const payouts = require('./payouts.json');
const { needsSubject } = require('./semantics');

// Preserve the mapping between the reduced outbound list and the original
// comparison rows. Unresolved pairs never inherit a neighbouring verdict.
function reviewIndices(anchor, history) {
  return needsSubject(anchor) ? [] : history.flatMap((row, i) => (needsSubject(row) ? [] : [i]));
}

function verifiedDelivery(row, held) {
  if (row?.ticker !== 'TSLA' || row.topic !== 'deliveries' || held.has(row.id)) return null;
  const f = Object.hasOwn(deliveries, row.id) && deliveries[row.id];
  if (
    !f ||
    f.primary !== row.url ||
    f.at !== row.at ||
    f.url !== row.supplement ||
    f.catalogSha256 !== row.supplementSha256
  )
    return null;
  return { id: row.id, ...f };
}

// This is a comparison of quantities, separate from the return windows.
// Allow a prior-year quarter even when it is outside the three price matches.
function deliveryComparison(anchor, events, guard) {
  const held = new Set(guard?.held || []);
  const current = verifiedDelivery(anchor, held);
  if (!current) return null;
  const serial = (f) => f.year * 4 + f.quarter;
  const prior = events
    .filter((r) => r.at?.slice(0, 10) < current.at.slice(0, 10))
    .map((r) => verifiedDelivery(r, held))
    .filter(Boolean);
  const compare = (offset) => {
    const matches = prior.filter((f) => serial(current) - serial(f) === offset);
    if (matches.length !== 1 || matches[0].delivered <= 0) return null;
    const previous = matches[0];
    const delta = current.delivered - previous.delivered;
    return { previous, delta, fraction: delta / previous.delivered };
  };
  return { current, previousQuarter: compare(1), previousYear: compare(4) };
}
// Item 8.01 was filed with earnings. Keep these verified details separate
// from both the language experiment and the historical price calculation.
function dividendNotice(row, guard) {
  if (
    row?.ticker !== 'GOOGL' ||
    row.topic !== 'earnings' ||
    row.hypothetical ||
    guard?.held?.includes(row.id) ||
    !Object.hasOwn(payouts, row.id)
  )
    return null;
  const f = payouts[row.id];
  if (
    f.primary !== row.url ||
    f.at !== row.at ||
    f.catalogSha256 !== row.sha256 ||
    typeof row.items !== 'string' ||
    !row.items.split(',').includes('8.01') ||
    !/\bdividend\b/i.test(row.additional)
  )
    return null;
  return { ...f, item: '8.01', currency: 'USD', paymentConfirmed: false };
}
module.exports = { needsSubject, reviewIndices, deliveryComparison, dividendNotice };
