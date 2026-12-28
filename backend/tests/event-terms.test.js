const test = require('node:test');
const assert = require('node:assert/strict');
const { termsFor, termRelation, selectHistory, activeOrder, anchorFor } = require('../events/risk/match');
const { build } = require('../../evals/events/terms/run.cjs');
const { decide, matches } = require('../../evals/events/terms/retrieval.cjs');
const { packet, compare, edition, render } = require('../../evals/events/terms/blind.cjs');
const study = require('../../evals/events/terms/review.cjs');
const recorded = require('../../evals/events/terms/recorded.json');
test('confirmed terms only break identical baskets and do not outrank disclosure restrictions', () => {
  const row = (id, year) => ({
    id,
    topic: 'notes',
    ticker: 'EX',
    at: year + '-01-06T16:30:00-05:00',
    base: year + '-01-06',
    windows: { 5: { end: year + '-01-13' } },
  });
  const a = row('anchor', 2026);
  const list = ['partial', 'conflict', 'reset', 'unknown', 'far', 'close', 'recent'].map((id, i) =>
    row(id, 2025 - i)
  );
  const all = [a, ...list];
  const money = Object.fromEntries(all.map((x) => [x.id, ['USD']]));
  money.partial = ['USD', 'EUR'];
  const terms = Object.fromEntries(
    all.map((x) => [x.id, { lastDue: Number(x.at.slice(0, 4)) + 10, structure: 'fixed', priority: 'senior' }])
  );
  terms.conflict.priority = 'mixed';
  terms.reset.structure = 'fixed-reset';
  terms.unknown.priority = 'unknown';
  terms.far.lastDue += 20;
  const rank = (mode, guard, docs = list) =>
    selectHistory(a, 5, docs, guard, money, terms, mode).history.map((x) => x.id);
  assert.deepEqual(rank('currency'), ['conflict', 'reset', 'unknown']);
  assert.deepEqual(rank('structure'), ['far', 'close', 'recent']);
  assert.deepEqual(rank('term'), ['close', 'recent', 'far']);
  assert.deepEqual(rank('term', { held: ['close', 'recent'] }), ['far', 'unknown', 'reset']);
  assert.deepEqual(rank('term', { held: ['close', 'recent', 'far', 'unknown'] }), [
    'reset',
    'conflict',
    'partial',
  ]);
  list.at(-2).episode = 'multi';
  list.at(-3).episode = 'multi';
  assert.deepEqual(rank('term'), ['close', 'recent', 'unknown']);
  list.at(-2).windows[5].end = '2026-01-06';
  assert.deepEqual(rank('term'), ['recent', 'far', 'unknown']);
  assert.equal(selectHistory(a, 5, list, { held: ['anchor'] }, money, terms), null);
  assert.equal(termRelation(a, list[3], terms).tier, 'unknown');
  assert.equal(termsFor({ ...a, id: '__proto__' }, terms), null);
  assert.equal(termsFor({ ...a, at: undefined }, terms), null);
  assert.equal(termsFor({ ...a, topic: 'credit' }, terms), null);
  assert.deepEqual(rank('term', {}, [...list].reverse()), rank('term'));
});
test('a fixed reset has no floating tranche. Five years is inclusive and unknown priority is distinct from conflict', () => {
  const a = { at: '2025-02-01', currencies: ['USD'], structure: 'fixed', priority: 'senior', lastDue: 2035 };
  const b = { ...a, at: '2020-02-01', structure: 'fixed-reset', priority: 'unknown' };
  assert(matches(a, b, 'tight'));
  assert(!matches(a, { ...b, lastDue: 2036 }, 'tight'));
  assert(!matches(a, { ...b, priority: 'mixed' }, 'tight'));
  assert(!matches(a, { ...b, structure: 'floating' }, 'rate'));
  assert(!matches(a, { ...b, currencies: ['USD', 'EUR'] }, 'basket'));
  assert.equal(termsFor(anchorFor('0001193125-26-449835')).structure, 'floating');
});
test('frozen three-way comparison, independent reference and old regressions replay offline', async () => {
  const { retrieval: r, review } = await build();
  const { panels: p, checks } = r;
  assert.equal(r.selected, 'term');
  assert.equal(activeOrder, r.selected);
  assert.deepEqual(
    [
      p.fresh.queries,
      p.fresh.tight.eligible,
      p.fresh.tight.currency.hit1,
      p.fresh.tight.structure.hit1,
      p.fresh.tight.term.hit1,
    ],
    [40, 32, 22, 25, 32]
  );
  assert.deepEqual(
    [p.recent.queries, p.recent.tight.eligible, p.recent.tight.currency.hit3, p.recent.tight.term.hit3],
    [17, 15, 14, 15]
  );
  assert.equal(p.fresh.conflictQueries, 18);
  assert.equal(p.fresh.unknownTier, 6);
  const sensitivity = p.fresh.sensitivity;
  assert.deepEqual(
    [sensitivity.eligible, sensitivity.before, sensitivity.after, sensitivity.withoutOne],
    [27, 17, 27, 6]
  );
  assert.equal(sensitivity.byIssuer.filter((x) => x.after > x.before).length, 5);
  assert.equal(p.corrected.rate.currency.hit3, 33);
  assert.equal(r.correction.archived[0], r.correction.excluded);
  assert(!r.sources[r.correction.excluded]);
  assert.equal(r.correction.restored[2], '0001104659-22-080534');
  assert.equal(r.correction.selected[0], '0001104659-22-080528');
  assert.equal(checks.term.unchanged, 580);
  assert.deepEqual(checks.term.changed, []);
  assert(checks.term.byHorizon.every((x) => x.first === 2 && x.found === 28));
  // Demonstrate the shipping gate refuses the more complex method on a tie,
  // and falls all the way back to A if the simpler candidate also regresses.
  const weaker = structuredClone(p);
  weaker.fresh.tight.term.hit1 = weaker.fresh.tight.structure.hit1;
  assert.equal(decide(weaker, checks, r.sources), 'structure');
  weaker.fresh.rate.structure.hit3--;
  assert.equal(decide(weaker, checks, r.sources), 'currency');
  assert.equal(review.selected, 'v1');
  assert.deepEqual([review.v1.strict, review.v2.strict, review.wins, review.losses], [39, 43, 12, 8]);
  assert.deepEqual([review.v1.gaps['exhibit-only'].correct, review.v2.gaps['exhibit-only'].correct], [7, 19]);
  assert.deepEqual(
    [review.v2.invalid, review.v2.falseMatches, review.v2.misses, review.v2.excessAbstentions],
    [3, 2, 4, 8]
  );
  assert.deepEqual(
    Object.values(review.location).map((r) => r.n),
    [12, 13, 3, 32]
  );
  assert.equal(Object.keys(review.company).length, 10);
  assert(Object.values(review.company).every((r) => r.n === 6 && r.gaps > 0));
});
test('the new study rejects reordered calls, stale inputs, bad decisions or a changed model', () => {
  for (const change of [
    (r) => r.calls.reverse(),
    (r) => (r.calls[0].payloadHash = 'bad'),
    (r) => (r.calls[0].labels = ['GOOGL', 'unclear', 'similar']),
    (r) => (r.model = 'changed'),
    (r) => r.calls.pop(),
  ]) {
    const r = structuredClone(recorded);
    change(r);
    assert.throws(() => study.verify(r, study.tasks()));
  }
});
test('offline reader receives no model outputs or project judgments. Returned labels are checked by unique pair', () => {
  const sheet = packet(),
    html = render();
  assert.equal(sheet.length, 60);
  assert.doesNotMatch(html, /"(?:v1|v2|expected|gap|reason|payloadHash|model)"\s*:|\/\*PACKET\*\/|fetch\(/);
  assert.equal(new Set(sheet.map((r) => r.code)).size, 60);
  assert(sheet.every((r) => r.earlier.ticker === r.reference.ticker && r.earlier.date < r.reference.date));
  const answers = sheet.map((r) => ({ code: r.code, label: 'unclear' }));
  const result = compare({ edition, answers });
  assert.equal(result.agree, 28);
  assert.equal(result.disagreements.length, 32);
  assert.equal(result.kappa, 0);
  assert.deepEqual(compare({ edition, answers: [...answers].reverse() }), result);
  assert.throws(() => compare({ edition: 'wrong', answers }));
  assert.throws(() => compare({ edition, answers: answers.slice(1) }));
  for (const bad of [answers[1], { ...answers[0], label: 'yes' }, { ...answers[0], code: 'unknown' }])
    assert.throws(() => compare({ edition, answers: [bad, ...answers.slice(1)] }));
});
