const test = require('node:test');
const assert = require('node:assert/strict');
const { createWatch } = require('../events');
const { advance, receipt, initial, candidates } = require('../events/tracking');
const seed = require('../events/tracking/seed.json');
const { planFor } = require('../events/risk/match');
const { reviewEvents } = require('../assistant/eventRisk');

const time = Date.parse('2026-12-25T00:00Z'),
  hour = 3600_000;
const apple = '0001140361-26-015711',
  amend = '0001140361-26-035325',
  h20 = '0001045810-25-000082';
const rows = (ticker) => seed.records.filter((r) => r.ticker === ticker && r.filed >= '2025');
const feed = (ticker = 'AAPL', items = rows(ticker), since = '2025-01-01') => ({
  ticker,
  name: 'SEC EDGAR',
  rows: [],
  index: { since, records: items },
});
const update = {
  ...rows('AAPL')[1],
  form: '8-K',
  id: '0000000999-26-000010',
  accepted: '2026-12-24T18:00:00+00:00',
  period: '2026-12-23',
  filed: '2026-12-24',
  doc: 'new.htm',
  items: ['5.02'],
};
const revision = {
  ...update,
  form: '8-K/A',
  doc: 'update.htm',
  id: '0000000999-26-000011',
  accepted: '2026-12-24T21:00:00+00:00',
};
const read = (state, id) => receipt(state, time).records.find((r) => r.id === id);

test('verified SEC footer comparisons recover only the exact prior bytes and retain the audit trail', () => {
  const { verifiedAt, files } = require('../events/tracking/footer-rechecks.json');
  const at = Date.parse(verifiedAt);
  const ids = Object.keys(files);
  const before = initial();
  assert.equal(ids.length, 15);
  for (const id of ids) {
    const row = before.byId[id];
    const { sha256, bodySha256 } = files[id];
    assert.equal(row.bodyDigest, bodySha256);
    assert.notEqual(sha256, bodySha256);
    row.bodyChecked = at - hour;
    row.bodyDigest = row.digest = sha256;
    row.checks.push({ at: at - hour, kind: 'changed', changes: { bodySha256: [bodySha256, sha256] } });
  }
  const unchanged = structuredClone(before);
  assert.deepEqual(receipt(before, at - 1).guard.held.sort(), ids.sort());
  const view = receipt(before, at);
  assert.deepEqual(view.guard.held, []);
  assert.deepEqual(before, unchanged);
  const once = advance(before, [], at + 1);
  const twice = advance(JSON.parse(JSON.stringify(once)), [], at + 2);
  for (const id of ids) {
    const row = twice.byId[id];
    assert.deepEqual(row.checks, [before.byId[id].checks[0], { at, kind: 'footerVerified' }]);
    assert.equal(row.digest, files[id].sha256);
    assert.equal(row.bodyDigest, files[id].bodySha256);
    assert.equal(row.bodyChecked, at);
    assert.equal(view.records.find((r) => r.id === id).state, 'studied');
  }
  const id = ids[0];
  for (const change of [
    { digest: 'a'.repeat(64) },
    { bodyDigest: 'b'.repeat(64) },
    { bodyChecked: at + 1 },
    { checks: [] },
    { filed: '2026-12-25' },
    { items: ['4.02'] },
    { missing: { since: at } },
  ]) {
    const altered = structuredClone(before);
    Object.assign(altered.byId[id], change);
    assert(receipt(altered, at + hour).guard.held.includes(id));
  }
  const changed = structuredClone(twice);
  changed.byId[id].bodyDigest = changed.byId[id].digest = 'c'.repeat(64);
  assert(receipt(changed, at + hour).guard.held.includes(id));
});

test('real records keep original, supplemental terms, registration requests and positions separate', () => {
  const s = receipt(null, time);
  assert.equal(s.status, 'snapshot');
  assert.equal(s.records.length, 281);
  assert.equal(s.records.filter((r) => r.state === 'studied').length, 164);
  assert.equal(s.records.filter((r) => r.state === 'pending').length, 56);
  assert.equal(s.links.filter((l) => l.verified && l.kind === 'amendment').length, 17);
  assert.equal(s.links.filter((l) => l.verified && l.kind === 'withdrawal').length, 3);
  assert.deepEqual(s.guard.held, []);
  assert.deepEqual(s.guard.related[apple], [amend]);
  assert.equal(s.links.find((l) => l.id === amend).targets[0], apple);
  assert.ok(s.links.find((l) => l.id === amend).note.includes('compensation'));
  assert.equal(new Set(s.records.map((r) => r.id)).size, s.records.length);
  for (const r of s.records) assert.equal(new URL(r.url).hostname, 'www.sec.gov');
  for (const link of s.links.filter((l) => l.kind === 'withdrawal')) {
    const target = s.records.find((r) => r.id === link.targets[0]);
    assert.equal(target.ticker, 'NVDA');
    assert.match(target.form, /^(8-A|S-3)/);
    assert.equal(target.state, 'reference');
    const child = read(null, link.id);
    assert.equal(child.file, target.file);
    assert.match(child.url, /\.txt$/);
    assert.match(link.sha256, /^[0-9a-f]{64}$/);
  }
});
test('one accession enters once, survives a worker restart, ages past the watch and never enters the risk set', async () => {
  let state = {},
    t = time,
    fetches = 0,
    calls = 0;
  const input = [...rows('AAPL'), { ...update, secretFixture: 'must not persist', title: 'untrusted' }];
  const options = {
    now: () => t,
    write: (s) => {
      state = structuredClone(s);
    },
    load: async () => {
      fetches++;
      return [feed('AAPL', input)];
    },
    provider: () => {
      calls++;
      return null;
    },
  };
  let watch = createWatch(options);
  await Promise.all([watch.refresh(), watch.refresh()]);
  assert.equal(fetches, 1);
  const found = watch.history().records.find((r) => r.id === update.id);
  assert.equal(found.first, time);
  assert.equal(found.state, 'pending');
  assert(!JSON.stringify(state).includes('must not persist'));
  assert.equal(planFor(found.id, 5), null);
  assert.deepEqual(watch.view().events, []);
  t += 60 * 24 * hour;
  watch = createWatch({ ...options, initial: state });
  await watch.refresh();
  const same = watch.history().records.filter((r) => r.id === update.id);
  assert.equal(same.length, 1);
  assert.equal(same[0].first, time);
  assert.equal(same[0].last, t);
  assert.equal(same[0].checks.length, 0);
  assert.equal(calls, 2);
  assert.equal(fetches, 2);
});
test('rejected snapshot writes cannot publish a phantom queue entry', async () => {
  let sent = false;
  const w = createWatch({
    now: () => time,
    load: async () => [feed('AAPL', [...rows('AAPL'), update])],
    write: () => {
      throw Error('disk full');
    },
    provider: () => {
      sent = true;
    },
  });
  await w.refresh();
  assert(!sent);
  assert.equal(w.history().status, 'snapshot');
  assert(!w.history().records.some((r) => r.id === update.id));
});
test('partial, malformed, rolled off and empty indexes cannot trigger a false withdrawal', () => {
  const s = advance(null, [feed()], time);
  const rolled = rows('AAPL').filter((x) => x.filed >= '2026-09-01');
  for (const src of [
    feed('AAPL', rolled, '2026-09-01'),
    { ...feed(), rows: null },
    feed('AAPL', []),
    feed('AAPL', [update, update]),
    feed('AAPL', [{ ...update, doc: 'https://example.org/a.htm' }]),
    feed('AAPL', [{ ...update, form: 'bogus' }]),
    feed('AAPL', [{ ...update, id: 'x' }]),
    feed('AAPL', [{ ...update, accepted: '2027-01-01T00:00:00Z' }]),
  ]) {
    const next = advance(s, [src], time + hour);
    assert.deepEqual(next.byId[apple], s.byId[apple]);
    assert(!next.byId[update.id]);
  }
});
test('consecutive covered absences prompt verification only, then restoration creates a distinct record of the change', () => {
  const src = feed(
    'AAPL',
    rows('AAPL').filter((r) => r.id !== apple)
  );
  const a = advance(null, [src], time);
  assert.equal(read(a, apple).state, 'check');
  assert.deepEqual(receipt(a, time).guard.held, [apple]);
  const b = advance(a, [src], time + 60000);
  assert(!b.byId[apple].missing.repeated);
  const c = advance(b, [src], time + hour);
  assert.equal(c.byId[apple].missing.repeated, true);
  assert.equal(read(c, apple).state, 'check');
  const d = advance(c, [feed()], time + 2 * hour);
  assert.equal(read(d, apple).state, 'studied');
  assert.deepEqual(
    d.byId[apple].checks.map((x) => x.kind),
    ['absent', 'recheck', 'restored']
  );
  assert.equal(c.byId[apple].checks.length, 2);
  assert(!d.byId[apple].missing);
});
test('SEC metadata or primary document drift excludes a historical filing in both local and model workflows', async () => {
  for (const diff of [
    { size: 555 },
    { items: ['4.02'] },
    { doc: 'replaced.htm' },
    { sha256: 'f'.repeat(64) },
  ]) {
    const src = feed(
      'NVDA',
      rows('NVDA').map((r) => (r.id === h20 ? { ...r, ...diff } : r))
    );
    const s = advance(null, [src], time);
    const { guard } = receipt(s, time);
    assert(guard.held.includes(h20));
    assert.equal(planFor(h20, 5, guard), null);
    assert.equal(planFor('nvda-export', 5, guard).history.length, 2);
    assert.equal(planFor('nvda-export', 5, guard).skipped.held, 1);
    assert.equal(advance(s, [src], time + hour).byId[h20].checks.length, 1);
    const body = { consent: true, kind: 'event_risk', mode: 'llm', event_id: h20, horizon: 5 };
    let called = false;
    await assert.rejects(
      reviewEvents({
        body,
        guard,
        mark() {},
        provider: {
          eventSignals() {
            called = true;
          },
        },
      }),
      { status: 400 }
    );
    assert(!called);
  }
});
test('unknown amendments stay proposed, ambiguous originals remain distinguishable, same file alone never proves withdrawal', () => {
  const original = initial().byId[apple];
  const change = { ...revision, period: original.period, file: original.file };
  const second = { ...update, period: original.period, file: original.file };
  const s = advance(null, [feed('AAPL', [...rows('AAPL'), second, change])], time);
  const v = receipt(s, time),
    l = v.links.find((r) => r.id === revision.id);
  assert.equal(l.verified, false);
  assert.deepEqual(l.targets.sort(), [apple, second.id].sort());
  assert(v.guard.held.includes(apple));
  const rw = { ...change, form: 'RW' };
  assert.equal(candidates(rw, [original]).length, 0);
  assert.deepEqual(
    candidates({ ...rw, form: 'RW WD', id: '0000000999-26-000012', accepted: '2026-12-24T23:00:00Z' }, [
      original,
      rw,
    ]),
    [rw]
  );
  assert.equal(candidates({ ...rw, form: 'AW' }, [{ ...original, form: 'S-3/A', ticker: 'NVDA' }]).length, 0);
});
test('an altered reviewed amendment no longer vouches for its original', () => {
  const s = advance(
    null,
    [
      feed(
        'AAPL',
        rows('AAPL').map((r) => (r.id === amend ? { ...r, sha256: 'b'.repeat(64) } : r))
      ),
    ],
    time
  );
  const view = receipt(s, time);
  assert.equal(view.links.find((l) => l.id === amend).verified, false);
  assert(view.guard.held.includes(apple));
});

test('shared registration amendments follow their own file, while AW and RW never target reports', () => {
  const s = receipt(null, time);
  for (const [ticker, count] of [
    ['META', 8],
    ['MSFT', 2],
  ]) {
    const notices = s.records.filter((r) => r.ticker === ticker && r.form === 'S-8 POS');
    const originals = new Set();
    assert.equal(notices.length, count);
    const groups = new Set();
    for (const r of notices) {
      const label = s.links.find((l) => l.id === r.id);
      assert(label.verified && label.group);
      groups.add(label.group);
      const parent = s.records.find((p) => p.id === label.targets[0]);
      assert.equal(r.file, parent.file);
      assert.equal(parent.form, 'S-8');
      originals.add(parent.id);
      assert.deepEqual(
        candidates(r, s.records).map((p) => p.id),
        [parent.id]
      );
      const request = { ...r, form: 'AW', id: update.id, accepted: update.accepted };
      assert.deepEqual(
        candidates(request, s.records).map((p) => p.id),
        [r.id]
      );
      assert.deepEqual(
        candidates({ ...request, form: 'RW' }, s.records).map((p) => p.id),
        [parent.id]
      );
    }
    assert.equal(groups.size, 1);
    assert.equal(originals.size, count);
  }
  const merger = s.records.find((r) => r.form === 'S-4/A');
  assert(!merger.period);
  assert.deepEqual(
    candidates(merger, s.records).map((r) => r.form),
    ['S-4']
  );
});

test('parent drift, report reclassification and late backfills do not silently restore a reviewed connection', () => {
  for (const [id, delta] of [
    [apple, { size: 1 }],
    [amend, { form: '8-K' }],
    [amend, { period: '2025-01-01' }],
  ]) {
    const changed = rows('AAPL').map((r) => (r.id === id ? { ...r, ...delta } : r));
    const state = advance(null, [feed('AAPL', changed)], time);
    const x = receipt(state, time);
    assert(x.guard.held.includes(apple));
    const link = x.links.find((l) => l.id === amend);
    assert(!link.verified);
    assert(!link.note);
    assert(link.targets.includes(apple));
    const oldId = '0001012870-00-005325';
    delete state.byId[oldId];
    const next = advance(state, [], time + hour);
    assert(next.byId[oldId]);
    assert(!state.byId[oldId]);
    assert.deepEqual(next.byId[id].checks, state.byId[id].checks);
    assert(receipt(next, time + hour).guard.held.includes(apple));
  }
});

test('offline replay checks all 84 labels and separates reviewer failures from missing candidates', () => {
  const { evaluate, scores } = require('../../evals/events/continuous/benchmark.cjs');
  const run = require('../../evals/events/continuous/recorded.json');
  const output = evaluate(run);
  const page = require('../../frontend/src/pages/evaluation/matching.json');
  assert.deepEqual(JSON.parse(JSON.stringify(output)), page);
  assert.equal(output.calls, 28);
  assert.equal(output.priced, 28);
  assert.equal(Object.keys(output.sources).length, 82);
  assert.equal(output.strict, 77);
  assert.equal(output.scored.raw.tp, 28);
  assert.equal(output.scored.raw.tn, 53);
  assert.equal(output.scored.raw.fp, 3);
  assert.equal(output.scored.raw.fn, 0);
  assert.equal(output.shortlist.fn, 2);
  assert.equal(output.productionSubset.n, 39);
  assert.equal(output.productionSubset.fp, 2);
  assert.equal(output.scored.raw.accuracy, 81 / 84);
  assert.equal(output.scored.item.accuracy, 50 / 84);
  assert.equal(output.scored.topic.accuracy, 71 / 84);
  assert.equal(scores([{ expected: 'different_scope', raw: null }], 'raw').accuracy, 0);
  const rejected = structuredClone(run);
  rejected.calls[0].labels = null;
  assert.equal(evaluate(rejected).scored.raw.invalid, 3);
  rejected.calls[0].labels = ['different_scope', 'similar', 'guess'];
  assert.throws(() => evaluate(rejected));
  assert.throws(() => evaluate({ ...run, digest: 'bad' }));
  assert.throws(() => evaluate({ ...run, calls: run.calls.toReversed() }));
});

test('unresolved amendments retain earlier possible originals even if the new EDGAR period changes', () => {
  const parent = initial().byId[apple];
  const amendment = { ...revision, period: parent.period, file: parent.file };
  const observe = (r) => feed('AAPL', [...rows('AAPL'), r]);
  const a = advance(null, [observe(amendment)], time);
  const b = advance(a, [observe({ ...amendment, period: '' })], time + hour);
  for (const state of [a, b]) {
    const history = receipt(state, time + hour);
    assert.equal(history.records.find((r) => r.id === revision.id).state, 'check');
    assert(history.guard.held.includes(apple));
    assert(history.links.find((link) => link.id === revision.id).targets.includes(apple));
  }
});
test('changed comparison evidence while the model is running discards the provisional review', async () => {
  const guard = { held: [] };
  const body = { consent: true, kind: 'event_risk', mode: 'llm', event_id: 'nvda-export', horizon: 5 };
  const provider = {
    eventSignals: async () => {
      guard.held.push(h20);
      return JSON.stringify({ A: 'similar', B: 'similar', C: 'similar' });
    },
  };
  await assert.rejects(reviewEvents({ body, mark() {}, provider, guard }), { status: 409 });
});

test('the raw SEC envelope may rotate but a changed filing body still pauses review', () => {
  const id = '0001045810-26-000051';
  const { sha256 } = require('../events/risk/match').anchorFor(id);
  const digest = require('../events/tracking/editions.json')[id + '.html'];
  const replacement = '1ebf13e404f948145da1b790b50251a94d89586fcb713bd14f3598acdd025866';
  assert.notEqual(sha256, replacement);
  const observation = (raw, body) =>
    feed(
      'NVDA',
      rows('NVDA').map((r) => (r.id === id ? { ...r, sha256: raw, bodySha256: body } : r))
    );
  const s = advance(null, [observation(replacement, digest)], time);
  const row = read(s, id);
  assert.equal(row.state, 'studied');
  assert.equal(row.bodyChecked, time);
  assert.equal(row.digest, replacement);
  assert.equal(row.reviewedDigest, sha256);
  assert.equal(row.checks.length, 0);
  assert(!receipt(s, time).guard.held.includes(id));
  const next = advance(s, [observation('e'.repeat(64), 'd'.repeat(64))], time + hour);
  assert.equal(read(next, id).state, 'check');
  assert(receipt(next, time + hour).guard.held.includes(id));
  assert.deepEqual(next.byId[id].checks[0].changes.bodySha256, [digest, 'd'.repeat(64)]);
  const restored = advance(next, [observation(sha256, digest)], time + 2 * hour);
  assert.equal(read(restored, id).state, 'studied');
  assert.equal(restored.byId[id].checks.length, 2);
  const torn = advance(s, [observation(sha256, 'x')], time + hour);
  assert.equal(torn.issuers.NVDA.ok, false);
  assert.deepEqual(torn.byId[id], s.byId[id]);
});
