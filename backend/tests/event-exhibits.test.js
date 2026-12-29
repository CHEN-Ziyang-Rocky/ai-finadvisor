const test = require('node:test');
const assert = require('node:assert/strict');
const { reviewWithEvidence } = require('../assistant/eventRisk');
const { events, anchorFor } = require('../events/risk/match');
const { needsSubject, deliveryComparison, reviewIndices } = require('../events/risk/evidence');
const study = require('../../evals/events/exhibits/review.cjs');
const { build, gates } = require('../../evals/events/exhibits/run.cjs');

test('a release pointer can never choose its own subject from the ticker, date, tags or additional text', () => {
  for (const title of [
    null,
    '',
    '  ',
    'Other events.',
    'Regulation FD disclosure.',
    'See the attachment.',
    'A release is attached as Exhibit 99.1.',
    'We issued a news release on June 2.',
  ]) {
    assert(needsSubject({ title, topic: 'earnings', additional: 'Dividend declared.', ticker: 'TSLA' }));
  }
  for (const title of [
    'The press release announces financial results.',
    'A release on the resort expansion.',
    'Exhibit 99.1 contains an investor presentation.',
    'The press release announces a cash dividend.',
  ]) {
    assert(!needsSubject({ title }));
  }
  assert.equal(events.filter(needsSubject).length, 0);
});

test('an unresolved anchor or an empty filtered list makes no calls, and missing rows never shift labels', async () => {
  const clear = { ticker: 'X', id: 'x', title: 'Reported financial results.' };
  const gap = { ticker: 'X', id: 'g', title: 'The company issued a press release.' };
  const other = { ticker: 'X', id: 'y', title: 'Votes at the annual meeting.' };
  let calls = 0;
  const provider = {
    async eventSignals(_, input) {
      calls++;
      assert.deepEqual(Object.keys(input.comparisons), ['A', 'B']);
      assert.equal(input.comparisons.A.summary, clear.title);
      assert.equal(input.comparisons.B.summary, other.title);
      assert(!JSON.stringify(input).includes(gap.title));
      return '{"A":"similar","B":"different_scope"}';
    },
  };
  const compare = (anchor, history) => reviewWithEvidence({ anchor, history, mark: () => {}, provider });
  assert.deepEqual(await compare(gap, [clear]), [{ id: 'x', basis: 'missing', assessment: 'unclear' }]);
  assert.deepEqual(await compare(clear, [gap]), [{ id: 'g', basis: 'missing', assessment: 'unclear' }]);
  assert.equal(calls, 0);
  assert.deepEqual(reviewIndices(clear, [clear, gap, other]), [0, 2]);
  assert.deepEqual(await compare(clear, [clear, gap, other]), [
    { id: 'x', assessment: 'similar', basis: 'model' },
    { id: 'g', assessment: 'unclear', basis: 'missing' },
    { id: 'y', assessment: 'different_scope', basis: 'model' },
  ]);
  assert.equal(calls, 1);
});

test('the locked replay uses the appropriate evidence target and never retries a rejected verdict', async () => {
  const r = await build(false);
  const { primary: a, guarded: b, exhibit: c } = r.totals;
  assert.deepEqual([a.all.strict, b.all.strict, c.all.strict, r.wins, r.losses], [34, 52, 51, 19, 1]);
  assert.deepEqual([a.usage.calls, b.usage.calls, c.usage.calls, r.usage.calls], [18, 12, 18, 42]);
  assert.deepEqual([a.all.falseMatches, b.all.falseMatches, b.all.misses, b.missing.strict], [3, 0, 0, 27]);
  assert.deepEqual([c.all.recall.similar.count, c.both.strict, c.all.misses], [14, 2, 1]);
  assert.equal(r.unchanged, r.live);
  assert.deepEqual(r.earlier, { notices: [36, 36], shortened: [5, 14], clear: [0, 94] });
  assert.equal(Math.min(...r.breakdown.map((r) => r.netWithout)), 14);
  assert.equal(r.gate.local, true);
  assert.equal(r.gate.eligible, false);
  assert.equal(gates(r.rows, false).local, false);
  const bad = r.rows.map((x) => ({ ...x, withheld: true }));
  assert.equal(gates(bad, true).local, false);
  assert.equal(
    gates(
      r.rows.map((x) => ({ ...x, exhibit: 'similar' })),
      true
    ).noNewFalse,
    false
  );
  const good = r.rows.map((x) => ({ ...x, exhibit: x.exhibitTarget }));
  assert.equal(gates(good, true).eligible, true);
  const raw = require('../../evals/events/exhibits/recorded.json');
  const copy = JSON.parse(JSON.stringify(raw));
  copy.calls[0].payloadHash = 'unbound';
  assert.throws(() => study.verify(copy));
  copy.calls[0].payloadHash = raw.calls[0].payloadHash;
  copy.calls[0].labels = ['unexpected'];
  assert.throws(() => study.verify(copy));
});

test('independent review sheets hide decisions and enforce separate evidence and answer sets', () => {
  const { sheet } = require('../../evals/events/exhibits/blind.cjs');
  const a = sheet('primary'),
    c = sheet('complete');
  assert.throws(() => sheet('unsupported'));
  assert.notEqual(a.edition, c.edition);
  for (const doc of [a, c]) {
    const packets = doc.packet();
    assert.equal(packets.length, 54);
    assert.doesNotMatch(
      doc.render(),
      /"(?:primary|complete|expected|gap|labelsByPair|model|reason|exhibitTarget|missing)"\s*:|\/\*PACKET\*\/|fetch\(/
    );
    const linked = packets.filter((p) => p.reference.supplement || p.earlier.supplement);
    assert.equal(linked.length, doc === c ? 27 : 0);
    const values = {
      edition: doc.edition,
      answers: packets.map((r) => ({ code: r.code, label: 'unclear' })),
    };
    assert.equal(doc.compare(values).agree, doc === a ? 27 : 0);
    const other = doc === a ? c : a;
    assert.throws(() => other.compare(values));
    assert.throws(() => other.compare({ ...values, edition: other.edition }));
  }
});

test('delivery facts bind to the exact edition and comparable prior periods only', () => {
  const a = anchorFor('0001628280-26-064366');
  const { current, previousQuarter: q, previousYear: y } = deliveryComparison(a, events);
  assert.deepEqual(
    [current.year, current.quarter, current.delivered, current.produced, current.storageGWh],
    [2026, 3, 486532, 464391, 13.7]
  );
  assert.deepEqual(
    [q.delta, q.fraction, y.delta, y.fraction],
    [6406, 6406 / 480126, -10567, -10567 / 497099]
  );
  for (const key of ['id', 'ticker', 'topic', 'at', 'url', 'supplement', 'supplementSha256']) {
    assert.equal(deliveryComparison({ ...a, [key]: 'changed' }, events), null);
  }
  assert.equal(deliveryComparison(a, events, { held: [a.id] }), null);
  const hidden = deliveryComparison(a, events, { held: [q.previous.id, y.previous.id] });
  assert.equal(hidden.previousQuarter, null);
  assert.equal(hidden.previousYear, null);
  assert.equal(deliveryComparison(a, [...events, anchorFor(q.previous.id)]).previousQuarter, null);
  const earliest = events.filter((x) => x.topic === 'deliveries').at(-1);
  const first = deliveryComparison(earliest, events);
  assert.equal(first.previousQuarter, null);
  assert.equal(first.previousYear, null);
});
