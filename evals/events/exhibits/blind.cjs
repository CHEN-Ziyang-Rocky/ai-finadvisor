// Separate editions and pair order prevent either answer set from being reused on the other.
const assert = require('node:assert/strict');
const { createReview, runCLI } = require('../terms/blind.cjs');
const { panel, tasks } = require('./review.cjs');
function sheet(mode) {
  assert(['primary', 'complete'].includes(mode), 'Choose primary or complete evidence');
  const sources = panel.sources.map(({ id, at, ticker, url, title, attachment }) => ({
    id,
    at,
    ticker,
    url,
    title,
    ...(mode === 'complete' && attachment ? { title: attachment.summary, supplement: attachment.url } : {}),
  }));
  const batches = panel.batches.map((b) => ({
    id: b.id,
    pairs: b.pairs.map((p) => ({ id: p.id, expected: p[mode] })),
  }));
  const review = createReview({ sources, batches }, 'filing-subjects-2026-12-29-' + mode);
  const promptRows = tasks()
    .tasks.filter((t) => t.mode === (mode === 'primary' ? 'primary' : 'exhibit'))
    .flatMap((t) => t.history.map((row) => [t.anchor.title, row.title]));
  assert.deepEqual(
    review
      .packet()
      .map((r) => [r.reference.summary, r.earlier.summary])
      .sort(),
    promptRows.sort()
  );
  return review;
}
if (require.main === module) runCLI(sheet(process.argv[2]), process.argv.slice(3));
module.exports = { sheet };
