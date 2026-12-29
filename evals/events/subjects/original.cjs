// Exact title check from the earlier exhibit study at 84f451d. Offline replay only.
const pointer =
  /\b(?:(?:(?:press|news)\s+)?release|exhibit\s*99(?:\.\d+)?|regulation fd|other events|see (?:the )?attachment)\b/i;
const action =
  /\b(?:results of operations|(?:financial|operating|quarterly|annual) results|earnings|dividends?|repurchases?|deliveries|expansion|investor presentation|shareholder (?:vote|meeting)|voting|appointment|appointed|resignation|resigned|acquisition|acquire|merger|note offering|strategic alternatives)\b/i;

function needsSubject(row) {
  const title = typeof row?.title === 'string' ? row.title.trim() : '';
  return !title || (pointer.test(title) && !action.test(title));
}
module.exports = { needsSubject };
