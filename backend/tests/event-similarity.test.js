const test = require('node:test');
const assert = require('node:assert/strict');
const {
  planFor,
  selectHistory,
  anchorFor,
  currencyRelation,
  currenciesFor,
  reviewedLabel,
  horizons,
  events,
} = require('../events/risk/match');
const { reviewEvents } = require('../assistant/eventRisk');
const { build, decision, score } = require('../../evals/events/similarity/run.cjs');
const { summarize } = require('../../evals/events/similarity/retrieval.cjs');
const recorded = require('../../evals/events/similarity/recorded.json');
const amazon = '0001104659-26-082293',
  dollar = '0001104659-26-027729',
  euro = '0001104659-26-028556',
  alphabet = '0001193125-26-449835',
  priorEuro = '0001193125-25-113864';
const ids = (rows) => rows.map((r) => r.id);

test('a closer issue wins before episode collapse and the three-result limit on every horizon', () => {
  const unchanged = ids(events);
  for (const h of horizons) {
    const az = planFor(amazon, h),
      g = planFor(alphabet, h);
    assert.equal(az.history[0].id, dollar);
    assert(!ids(az.history).includes(euro));
    assert.equal(g.history[0].id, priorEuro);
    assert.equal(g.history.length, 3);
    assert.equal(currencyRelation(g.anchor, g.history[1]), 'partial');
    assert.equal(currencyRelation(g.anchor, anchorFor(euro)), 'exact');
    assert.deepEqual(currenciesFor(az.anchor), ['USD']);
    const protectedPlan = planFor(amazon, h, { held: [dollar] });
    assert(!ids(protectedPlan.history).includes(dollar));
    assert(ids(protectedPlan.history).includes(euro));
    assert.equal(protectedPlan.skipped.held, 1);
    assert.equal(planFor(alphabet, h, { held: [alphabet] }), null);
    assert(!ids(planFor(alphabet, h, { held: [priorEuro] }).history).includes(priorEuro));
  }
  assert.deepEqual(ids(events), unchanged);
});

test('independent order, disclosure embargo, missing terms, asymmetric dates and ties', () => {
  const row = (id, at, base, end) => ({
    ticker: 'OTHER',
    topic: 'notes',
    id,
    at,
    base,
    windows: { 5: { end } },
  });
  const a = row('a', '2025-05-10');
  const rows = [
    row('older', '2025-04-05', '2025-04-05', '2025-04-12'),
    row('exact', '2025-04-10', '2025-04-10', '2025-04-17'),
    row('later', '2025-04-16', '2025-04-16', '2025-04-22'),
    row('edge', '2025-04-17', '2025-04-17', '2025-04-24'),
    row('undated', '2025-04-18', null, '2025-04-25'),
    row('missing', '2025-05-01', '2025-05-01', '2025-05-08'),
    row('future', '2025-05-03', '2025-05-03', '2025-05-10'),
  ];
  const map = {
    a: ['USD'],
    exact: ['USD'],
    later: ['EUR', 'USD'],
    older: ['USD', 'EUR'],
    edge: ['EUR', 'USD'],
    undated: ['USD'],
    future: ['USD'],
  };
  const plan = selectHistory(a, 5, rows, {}, map);
  assert.deepEqual(ids(plan.history), ['exact', 'edge', 'missing']);
  assert.equal(plan.skipped.overlap, 2);
  assert.equal(plan.skipped.incomplete, 2);
  assert.equal(currencyRelation(a, rows[5], map), 'unknown');
  const reverse = rows
    .slice()
    .reverse()
    .map((r) => ({ ...r, windows: { 5: { ...r.windows[5], returns: [-99] } } }));
  assert.deepEqual(ids(selectHistory(a, 5, reverse, {}, map).history), ids(plan.history));
  assert.equal(currencyRelation(a, { topic: 'notes', id: '__proto__' }, map), 'unknown');
  assert.equal(currencyRelation(a, { topic: 'credit' }, map), null);
});

test('issuer facts survive an overly confident provider, a timed hold cancels an in-flight review', async () => {
  const body = { kind: 'event_risk', mode: 'llm', consent: true, horizon: 5, event_id: alphabet };
  const provider = {
    model: 'test',
    async eventSignals(_instruction, payload) {
      assert.match(payload.reference.summary, /Note currencies: EUR\./);
      assert.match(payload.comparisons.B.summary, /CAD, EUR/);
      assert.doesNotMatch(JSON.stringify(payload), /weights|price|windows|accession|expected|held/i);
      return '{"A":"similar","B":"similar","C":"unclear"}';
    },
  };
  const guard = { held: [] };
  const r = await reviewEvents({ body, mark() {}, provider, guard });
  assert.deepEqual(
    r.reviews.map((x) => [x.assessment, x.basis]),
    [
      ['similar', 'model'],
      ['different_scope', 'filing'],
      ['unclear', 'model'],
    ]
  );
  assert.equal(
    reviewedLabel(anchorFor(alphabet), { topic: 'notes', id: 'unknown' }, 'similar').assessment,
    'unclear'
  );
  await assert.rejects(
    reviewEvents({
      body,
      guard,
      mark() {},
      provider: {
        async eventSignals(...args) {
          guard.held.push(priorEuro);
          return provider.eventSignals(...args);
        },
      },
    }),
    { status: 409 }
  );
});

test('archived and external evidence, identical paired inputs, release gate and dashboard replay', async () => {
  const { retrieval: r, review: q } = await build();
  assert.equal(r.regression.checked, 580);
  assert.equal(r.extracted, 102);
  assert.deepEqual(
    r.regression.outcomes.map((x) => [x.before.found, x.after.found, x.lost.length]),
    horizons.map(() => [26, 28, 0])
  );
  assert.deepEqual(
    [r.extended.primary.eligible, r.extended.primary.noPositive, r.extended.strict.after.hit3],
    [36, 13, 32]
  );
  assert.deepEqual([q.v1.strict, q.v2.strict, q.wins, q.losses], [70, 70, 8, 8]);
  assert.equal(q.selected, 'v1');
  assert.equal(decision(q.v1, { ...q.v1, strict: 71 }), 'v2');
  for (const patch of [
    { invalid: 1 },
    { falseMatches: 7 },
    { excessAbstentions: 1 },
    { recall: q.v2.recall },
  ])
    assert.equal(decision(q.v1, { ...q.v1, strict: 71, ...patch }), 'v1');
  const bad = structuredClone(recorded);
  bad.calls[1].payloadHash = 'changed';
  assert.throws(() => score(bad));
  const failed = structuredClone(recorded);
  failed.calls[0].labels = null;
  assert.equal(score(failed).v1.invalid, 3);
  const cases = [
    { id: 'x', pool: 0, before: [], after: [], relevant: [] },
    { id: 'y', pool: 5, before: ['a', 'b', 'c'], after: ['a', 'd', 'b'], relevant: ['d', 'e'] },
  ];
  const summary = summarize(cases);
  assert.equal(summary.eligible, 1);
  assert.equal(summary.after.mrr3, 0.5);
  assert.equal(summary.before.hit3, 0);
  assert.equal(summary.after.hit3, 1);
});
