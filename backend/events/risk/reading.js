// A positive comparison needs supporting evidence. This guard is only a veto,
// it never generates matches, changes dates or reorders the underlying events.
const { readStatement } = require('./statement');
const { plain, subjectCheck } = require('./semantics');

// A scheduled upload is not a condition on an event that already happened.
// Strip only a trailing logistics clause referring back to the material.
// The raw sentence readers and their independent scores remain frozen.
function reviewText(value) {
  return plain(value).replace(
    /\s+and (?:plans?|planned|expects?|intends?) to (?:post|publish|upload|share) (?:it|them|the (?:slides|materials|recording)) (?:online|on (?:its|the) website)\.?$/i,
    ''
  );
}
function wordingLimit(anchor, candidate) {
  const statements = [anchor, candidate].map((row) => {
    const text = reviewText(row?.title);
    return { ...readStatement(text), subject: subjectCheck(text), question: text.endsWith('?') };
  });
  if (
    statements.some(
      (r) => r.subject === 'missing' || r.question || r.state === 'negated' || r.state === 'tentative'
    )
  )
    return 'unclear';
  const [a, b] = statements;
  if (statements.some((r) => r.action !== 'none')) {
    if (statements.some((r) => r.state !== 'reported' || ['mention', 'multiple', 'none'].includes(r.action)))
      return 'unclear';
    if (a.action !== b.action) return 'different_scope';
  }
  return null;
}
function restrictReview(anchor, row, review) {
  if (review.assessment !== 'similar' || review.basis !== 'model') return review;
  const limit = wordingLimit(anchor, row);
  return limit
    ? { id: row.id, assessment: limit, basis: 'wording', model_assessment: review.assessment }
    : review;
}

function wordingNote(anchor, row) {
  if (!anchor || !row || anchor.additional || row.additional) return null;
  const limit = wordingLimit(anchor, row);
  if (!limit) return null;
  if (limit === 'different_scope')
    return 'These notices describe different dividend actions. Check the verbs before comparing them.';
  const pair = [anchor, row].map((r) => readStatement(reviewText(r.title)));
  if (pair.some((r) => r.state === 'negated'))
    return 'A summary describes a decision against an action or a denial. Check what actually took place.';
  if (pair.some((r) => r.state === 'tentative'))
    return 'A summary refers to a plan or condition. Verify whether the underlying event took place.';
  return 'There is too little detail to confirm a match. Check the original filings.';
}
module.exports = { wordingLimit, restrictReview, wordingNote };
