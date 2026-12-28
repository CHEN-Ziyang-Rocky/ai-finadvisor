// Time-ordered replay of the captured SEC indexes, not a claim that EDGAR
// published each original version on the same schedule as this reconstruction.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tracking = require('../events/tracking');
const seed = require('../events/tracking/seed.json');
const cutoff = '2025-01-01';
const hour = 3600000;
const older = seed.records.filter((r) => r.filed < cutoff);
const stream = seed.records.filter((r) => r.filed >= cutoff);
const dates = [...new Set(stream.map((r) => r.accepted.slice(0, 10)))].sort();

function beforeReview(t) {
  // Isolate the production functions with earlier data. No edits to the
  // production module cache, persistent worker state or checked-in files.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'finadvisor-filing-replay-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ['tracking', 'risk']) fs.mkdirSync(path.join(root, dir));
  for (const f of ['tracking/index.js', 'risk/match.js']) {
    fs.copyFileSync(path.resolve(__dirname, '../events', f), path.join(root, f));
  }
  const write = (name, data) => fs.writeFileSync(path.join(root, name), JSON.stringify(data));
  const existing = new Set(older.map((r) => r.id));
  write('tracking/seed.json', {
    asOf: '2024-12-31T23:59:59+00:00',
    issuers: seed.issuers,
    records: older,
    links: seed.links.filter((l) => existing.has(l.id) && existing.has(l.target)),
  });
  write('tracking/editions.json', {});
  // No later download or footer resolutions were known at the replay cutoff.
  write('tracking/footer-rechecks.json', { files: {} });
  write('risk/catalog.json', { events: [] });
  write('risk/denominations.json', {});
  write('risk/terms.json', {});
  return require(path.join(root, 'tracking'));
}

function asOf(t) {
  return Object.keys(seed.issuers).map((ticker) => ({
    ticker,
    name: 'SEC EDGAR',
    rows: [],
    index: {
      since: cutoff,
      records: stream.filter((r) => r.ticker === ticker && Date.parse(r.accepted) <= t),
    },
  }));
}

test('dated SEC replay queues 164 reports once, holds unresolved amendments and keeps first-seen times on review', (t) => {
  assert.equal(dates.length, 157);
  assert.equal(older.length, 22);
  assert.equal(stream.length, 259);
  const tracker = beforeReview(t);
  let state = tracker.initial();
  const firstSeen = new Map();
  const apple = '0001140361-26-015711',
    amendment = '0001140361-26-035325';
  let queued = 0;
  for (const day of dates) {
    const time = Date.parse(day + 'T23:59:59Z');
    const feed = asOf(time);
    const next = tracker.advance(state, feed, time);
    const view = tracker.receipt(next, time);
    const due = stream.filter((r) => r.accepted.startsWith(day));
    for (const r of due) {
      assert(!firstSeen.has(r.id), r.id);
      firstSeen.set(r.id, time);
      assert.equal(next.byId[r.id].first, time);
      if (r.form === '8-K') {
        assert.equal(view.records.find((x) => x.id === r.id).state, 'pending', r.id);
        queued++;
      }
    }
    assert.equal(view.records.length, older.length + firstSeen.size);
    assert(!view.records.some((r) => r.state === 'studied'));
    assert(!view.records.some((r) => Date.parse(r.accepted) > time));
    if (day === '2026-04-20') {
      assert.equal(view.records.find((x) => x.id === apple).state, 'pending');
      assert(!next.byId[amendment]);
    }
    if (day === '2026-09-01') {
      const proposal = view.links.find((l) => l.id === amendment);
      assert(!proposal.verified);
      assert(proposal.targets.includes(apple));
      assert.equal(view.records.find((x) => x.id === apple).state, 'check');
    }
    // Repeat each delivery after serializing the worker state, just like a restart.
    state = tracker.advance(JSON.parse(JSON.stringify(next)), feed, time + hour);
    assert.equal(Object.keys(state.byId).length, view.records.length);
    assert(Object.values(state.byId).every((r) => r.checks.length === 0));
  }
  assert.equal(queued, 164);
  // Simulate installing the reviewed edition after all observations.
  const time = Date.parse(seed.asOf);
  assert(time > Math.max(...firstSeen.values()));
  const reviewed = tracking.receipt(tracking.advance(state, asOf(time), time), time);
  assert.equal(reviewed.records.length, 281);
  assert.equal(reviewed.records.filter((r) => r.state === 'studied').length, 164);
  assert.equal(reviewed.records.filter((r) => r.state === 'pending').length, 56);
  assert.equal(reviewed.links.filter((l) => l.verified).length, 20);
  assert.deepEqual(reviewed.guard.held, []);
  assert.deepEqual(reviewed.guard.related[apple], [amendment]);
  for (const r of reviewed.records) assert.equal(r.first, firstSeen.get(r.id) ?? null);
});
