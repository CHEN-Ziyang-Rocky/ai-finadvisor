const test = require('node:test');
const assert = require('node:assert/strict');
const { needsSubject, reviewIndices } = require('../events/risk/evidence');
const { build, eligible, stats } = require('../../evals/events/subjects/run.cjs');
const { classify, record } = require('../../evals/events/subjects/record.cjs');

test('eligibility checks public wording only and keeps the positions of the eligible rows', () => {
  const title = 'The press release describes a proposed debt offering.';
  const vague = { title: 'The board announced an update.', ticker: 'TSLA', topic: 'deliveries' };
  const negated = { title: 'The release says the issuer did not approve a dividend.' };
  const multi = { title: 'The release covers an appointment and a clinical trial.' };
  assert.deepEqual(classify({ title }), { before: true, after: false });
  assert.deepEqual(classify({ ...vague, subject: 'named' }), { before: false, after: true });
  assert(needsSubject({ title: 'Other events. Acquisition Corp. issued a release.' }));
  assert(needsSubject({ title: ['earnings'] }));
  assert(!needsSubject({ title: 'Other events. Pricing of a cash\ntender  offer.' }));
  assert.deepEqual(reviewIndices(vague, [{ title }, negated, multi]), []);
  assert.deepEqual(reviewIndices({ title }, [vague, negated, {}, multi]), [1, 3]);
});

test('the local study separates previously unseen companies, development and older cases', async () => {
  const r = await build();
  assert(eligible(r));
  assert.deepEqual(r.test, {
    total: 35,
    clear: 31,
    gaps: 4,
    before: { caught: 4, falsePauses: 20, correct: 15 },
    after: { caught: 4, falsePauses: 9, correct: 26 },
    wins: 11,
    losses: 0,
  });
  assert.deepEqual([r.multi.total, r.multi.before.falsePauses, r.multi.after.falsePauses], [12, 7, 3]);
  assert.deepEqual([r.named.total, r.named.before.falsePauses, r.named.after.falsePauses], [19, 13, 6]);
  assert.deepEqual([r.dev.total, r.dev.before.correct, r.dev.after.correct], [36, 16, 36]);
  assert.deepEqual(r.earlier, { notices: [36, 36], shortened: [14, 14], clear: [0, 94] });
  assert.equal(r.plans, 676);
  assert.equal(r.rows.find((row) => row.id === '0001625297-25-000035').name, 'INDIVIOR PLC');
  assert(!r.rows.some((row) => 'title' in row || 'ticker' in row || 'excerpt' in row));
  assert.throws(() => record([]));
  assert.throws(() => record(r.rows.map((row) => ({ ...row, title: row.rationale }))));
});

test('a missed gap, any newly paused clear case or an incomplete study defeats a net gain', async () => {
  const result = await build();
  for (const predicate of [(r) => r.subject === 'gap', (r) => r.subject === 'named' && !r.before]) {
    const rows = structuredClone(result.rows);
    const changed = rows.find(predicate);
    changed.after = !changed.after;
    const sample = stats(rows);
    assert(sample.after.correct > sample.before.correct);
    assert(!eligible({ ...result, test: sample }));
  }
  assert(!eligible({ ...result, test: stats(result.rows.slice(1)) }));
  assert(!eligible({ ...result, earlier: { ...result.earlier, shortened: [9, 14] } }));
  assert(!eligible({ ...result, preserved: false }));
  assert(!eligible({ ...result, controlsPassed: false }));
});
