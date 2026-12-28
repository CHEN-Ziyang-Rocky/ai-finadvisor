// Offline experiment. Input features describe individual filings, never pairs.
// The archive is replayed before excluding the subsidiary. That correction
// is common to A, B and C and cannot be credited to the new ranker.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const engine = require('../../../backend/events/risk/match');
const { events, horizons, anchorFor, selectHistory, termsFor } = engine;
const archive = require('../similarity/retrieval.cjs');
const baseline = require('../similarity/notes.json');
const currencies = require('../similarity/extracted.json');
const reviewed = require('./original.json');
const notes = require('./notes.json');
const excluded = [...require('./exclusions.json'), ...require('./archive-exclusions.json')];
const natural = require('./fresh.json');
const production = require('../../../backend/events/risk/terms.json');
const development = require('../continuous/pairs.json');
const orders = ['currency', 'structure', 'term'];
const tests = ['basket', 'rate', 'tight'];
const subsidiary = '0001104659-24-024927';
const pepsi = '0001104659-24-080566';
const corrected = baseline
  .filter((r) => r.id !== subsidiary)
  .map((r) => ({
    ...r,
    ...reviewed[r.id],
    currencies: currencies[r.id],
  }));
const ids = (rows) => rows.map((r) => r.id);
const tickers = (rows) => new Set(rows.map((r) => r.ticker));
const pins = {
  'archive-exclusions.json': 'b5c54050997405bb5ebdc10eecbfb785aeda48f88a057bd4359901ff4efe3b09',
  'exclusions.json': '51bbfd13f1c59fc86dcbcf28b8d96db49023b60689d799682b5f9e74247cd170',
  'fresh.json': '571f9d4c75bed3b144a2e032800379b06cd9ad5caf80d709b3fbfa7fdc3499b2',
  'notes.json': '2feab4c874f8151436e478f5bd87f296b265d73e595d879221bb4b9231e14098',
  'original.json': 'a4765af378e341117621a2e579a45e3d1408caf2a3f206503d4a30475bb27c3a',
  '../../../backend/events/risk/terms.json':
    'b6cbe5b2ec59a0814d64bd0f63b3331f3b609e4371c2300f3ce81110828bbf36',
};
function audit() {
  for (const [file, digest] of Object.entries(pins))
    assert.equal(
      createHash('sha256')
        .update(fs.readFileSync(path.join(__dirname, file)))
        .digest('hex'),
      digest
    );
  const past = tickers([
    ...events,
    ...baseline,
    ...require('../similarity/excluded.json'),
    ...require('../similarity/review.json').sources,
  ]);
  const screened = [...notes, ...excluded];
  const all = [...screened, ...natural.sources];
  assert.equal(screened.length, 377);
  assert.equal(tickers(screened).size, 19);
  assert.equal(tickers(notes).size, 13);
  assert.equal(tickers(all).size, 29);
  assert.equal(new Set(ids(all)).size, 437);
  for (const x of all) {
    assert(!past.has(x.ticker));
    assert.match(x.url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\w.-]+\.html?$/);
    assert.equal(x.url.split('/').at(-2), x.id.replaceAll('-', ''));
    assert.match(x.bodySha256, /^[0-9a-f]{64}$/);
    assert(x.filed <= '2026-12-23');
  }
  assert.deepEqual(Object.keys(production).sort(), ids(events.filter((r) => r.topic === 'notes')).sort());
  assert.deepEqual(Object.keys(reviewed).sort(), ids(corrected).sort());
  for (const r of corrected) {
    assert.equal(r.reference.floating, r.structure === 'floating');
    assert.deepEqual(r.reference.currencies, r.currencies);
  }
  for (const x of [
    ...corrected,
    ...notes,
    ...events.filter((r) => r.topic === 'notes').map((r) => ({ ...r, ...production[r.id] })),
  ]) {
    assert(x.lastDue > Number(x.at.slice(0, 4)));
    assert(['fixed', 'fixed-reset', 'floating'].includes(x.structure));
    assert(['senior', 'subordinated', 'junior-subordinated', 'unknown', 'mixed'].includes(x.priority));
    if (x.end) assert(x.base < x.end && x.base <= x.at.slice(0, 10));
  }
}
// Reference function is independent of production ranking. Fixed-to-fixed
// resets have no floating tranche. The consistency test allows unknown tiers.
function matches(a, b, key) {
  if (a.family !== b.family || a.currencies.join() !== b.currencies.join()) return false;
  if (key === 'basket') return true;
  const floating = (r) => r.reference?.floating ?? r.structure === 'floating';
  if (floating(a) !== floating(b)) return false;
  if (key === 'rate') return true;
  const length = (r) => r.lastDue - Number(r.at.slice(0, 4));
  return (
    (a.priority === b.priority || [a.priority, b.priority].includes('unknown')) &&
    Math.abs(length(a) - length(b)) <= 5
  );
}
function collect(input) {
  const list = input.map(archive.asCandidate).sort((a, b) => b.at.localeCompare(a.at));
  const index = Object.fromEntries(input.map((x) => [x.id, x]));
  const baskets = Object.fromEntries(input.map((x) => [x.id, x.currencies]));
  const features = Object.fromEntries(
    input.map(({ id, priority, structure, lastDue }) => [id, { priority, structure, lastDue }])
  );
  return list
    .filter((x) => index[x.id].filed >= '2024-03-01')
    .map((a) => {
      const pool = list.filter((b) => archive.validPool(a, b));
      const ranked = {};
      for (const mode of orders) {
        const out = selectHistory(a, 5, list, {}, baskets, features, mode).history;
        archive.validateSelection(a, pool, out);
        ranked[mode] = ids(out);
      }
      const relevant = Object.fromEntries(
        tests.map((k) => [k, ids(pool.filter((b) => matches(index[a.id], index[b.id], k)))])
      );
      const tier = index[a.id].priority;
      const conflicts = pool.filter(
        (b) =>
          relevant.basket.includes(b.id) &&
          tier !== 'unknown' &&
          index[b.id].priority !== 'unknown' &&
          tier !== index[b.id].priority
      );
      return { id: a.id, pool: pool.length, conflicts: ids(conflicts), ...ranked, ...relevant };
    });
}
function counts(rows, key) {
  const eligible = rows.filter((q) => q[key].length);
  const data = { eligible: eligible.length, absent: rows.length - eligible.length };
  const hit = (q, m, n) => q[m].slice(0, n).some((id) => q[key].includes(id));
  for (const mode of orders) {
    const result = {};
    for (const n of [1, 3]) {
      result['hit' + n] = eligible.filter((q) => hit(q, mode, n)).length;
      if (mode !== 'currency') {
        result['gains' + n] = ids(eligible.filter((q) => hit(q, mode, n) && !hit(q, 'currency', n)));
        result['losses' + n] = ids(eligible.filter((q) => !hit(q, mode, n) && hit(q, 'currency', n)));
      }
    }
    data[mode] = result;
  }
  return data;
}
// Post-hoc sensitivity checks, outside the deployment gate. Re-score the
// existing lists without changing candidate selection or topic labels.
function sensitivity(rows, sources) {
  const known = (id) => sources[id].priority !== 'unknown';
  const complete = counts(
    rows.map((q) => ({ ...q, tight: known(q.id) ? q.tight.filter(known) : [] })),
    'tight'
  );
  const companies = [...new Set(rows.map((q) => sources[q.id].ticker))].sort();
  const byIssuer = companies.map((ticker) => {
    const group = rows.filter((q) => sources[q.id].ticker === ticker);
    const data = counts(group, 'tight');
    return {
      ticker,
      queries: group.length,
      eligible: data.eligible,
      before: data.currency.hit1,
      after: data.term.hit1,
    };
  });
  const net = byIssuer.map((r) => r.after - r.before);
  const withoutOne = net.reduce((s, x) => s + x, 0) - Math.max(...net);
  return {
    eligible: complete.eligible,
    before: complete.currency.hit1,
    after: complete.term.hit1,
    withoutOne,
    byIssuer,
  };
}
function summarize(rows, sources) {
  return {
    sensitivity: sensitivity(rows, sources),
    queries: rows.length,
    issuers: new Set(rows.map((r) => sources[r.id].ticker)).size,
    noHistory: rows.filter((q) => !q.pool).length,
    unknownTier: rows.filter((q) => sources[q.id].priority === 'unknown').length,
    conflictQueries: rows.filter((q) => q.conflicts.length).length,
    ...Object.fromEntries(tests.map((k) => [k, counts(rows, k)])),
    rows,
  };
}
function regression(order, examples) {
  const plan = (a, h, m) => ids(selectHistory(a, h, events, undefined, undefined, undefined, m).history);
  let unchanged = 0,
    checked = 0;
  const changed = [];
  const byHorizon = horizons.map((h) => {
    let found = 0,
      positives = 0;
    for (const a of events) {
      const before = plan(a, h, 'currency'),
        after = plan(a, h, order);
      if (a.topic !== 'notes') {
        checked++;
        if (before.join() === after.join()) unchanged++;
      } else if (before.join() !== after.join()) changed.push({ id: a.id, h, before, after });
    }
    for (const q of development) {
      const out = plan(anchorFor(q.id), h, order);
      for (const p of q.pairs.filter((p) => p.expected === 'similar')) {
        positives++;
        if (out.includes(p.id)) found++;
      }
    }
    const first = examples.filter(({ id, past }) => plan(anchorFor(id), h, order)[0] === past).length;
    return { h, positives, found, first };
  });
  return { byHorizon, unchanged, checked, changed };
}
function decide(s, regression, sources) {
  const pep = s.corrected.rows.find((r) => r.id === pepsi);
  const passes = (order) => {
    const reg = regression[order];
    return (
      [s.corrected, s.fresh].every((group) =>
        ['basket', 'rate'].every((k) => group[k][order].hit3 >= group[k].currency.hit3)
      ) &&
      reg.byHorizon.every((r) => r.first === 2) &&
      reg.byHorizon.find((r) => r.h === 5)?.found === 28 &&
      reg.unchanged === reg.checked &&
      pep.rate.includes(pep[order][0]) &&
      sources[pep[order][0]].structure === 'fixed' &&
      ['rate', 'tight'].some((k) => s.fresh[k][order].hit1 > s.fresh[k].currency.hit1)
    );
  };
  const { term, structure } = s.fresh.tight;
  if (passes('term') && term.hit1 > structure.hit1 && term.hit3 >= structure.hit3) return 'term';
  return passes('structure') ? 'structure' : 'currency';
}
function report() {
  audit();
  const original = archive.report();
  const describe = (r) => ({
    ticker: r.ticker,
    at: r.at.slice(0, 10),
    url: r.url,
    currencies: r.currencies,
    sector: r.sector,
    ...termsFor(archive.asCandidate(r), { [r.id]: r }),
  });
  const sources = Object.fromEntries([...notes, ...corrected].map((r) => [r.id, describe(r)]));
  const old = collect(corrected),
    fresh = collect(notes);
  // Reproduce the archived A list with only the subsidiary removed.
  assert.equal(old.length, 49);
  const subsets = {
    corrected: old,
    fresh,
    financial: fresh.filter((q) => sources[q.id].sector === 'financial'),
    other: fresh.filter((q) => sources[q.id].sector === 'other'),
    recent: fresh.filter((q) => sources[q.id].at.startsWith('2026')),
  };
  const panels = Object.fromEntries(
    Object.entries(subsets).map(([k, rows]) => [k, summarize(rows, sources)])
  );
  const checks = Object.fromEntries(orders.map((m) => [m, regression(m, original.regression.examples)]));
  const selected = decide(panels, checks, sources);
  const correction = {
    id: pepsi,
    excluded: subsidiary,
    source: original.sources[subsidiary],
    archived: original.extended.rows.find((r) => r.id === pepsi).after,
    restored: old.find((r) => r.id === pepsi).currency,
    selected: old.find((r) => r.id === pepsi)[selected],
  };
  return { selected, correction, checks, panels, sources };
}
module.exports = { report, counts, decide, matches, orders, tests };
