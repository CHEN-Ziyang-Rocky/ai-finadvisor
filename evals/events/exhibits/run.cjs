// Replay and score a single frozen run. Never substitute a label or call a provider here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { metrics, operations } = require('../similarity/run.cjs');
const { reviewIndices, needsSubject } = require('../../../backend/events/risk/evidence');
const { events, horizons, planFor } = require('../../../backend/events/risk/match');
const study = require('./review.cjs');
const run = require('./recorded.json');
const recovered = require('./recovered.json');
const output = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/exhibits.json');
const read = (name) => fs.readFileSync(path.join(__dirname, name));
const modes = ['primary', 'guarded', 'exhibit'];
// Preserve the diagnostics in the historical exhibit snapshot. The newer
// transfer check also measures its own rule against these same inputs.
function earlierChecks(missing = require('../subjects/original.cjs').needsSubject) {
  const counts = { notices: [0, 0], shortened: [0, 0], clear: [0, 0] };
  for (const study of [require('../similarity/review.json'), require('../terms/fresh.json')]) {
    const index = new Map(study.sources.map((r) => [r.id, r]));
    for (const b of study.batches) {
      const history = b.pairs.map((p) => ({ title: p.excerpt ?? index.get(p.id).title }));
      const missingRef = missing(index.get(b.id));
      b.pairs.forEach((p, i) => {
        const key = p.gap === 'exhibit-only' ? 'notices' : p.gap === 'shortened' ? 'shortened' : 'clear';
        counts[key][1]++;
        if (missingRef || missing(history[i])) counts[key][0]++;
      });
    }
  }
  return counts;
}
function gates(rows, plansPreserved) {
  const gaps = rows.filter((r) => r.primaryTarget === 'unclear');
  const clear = rows.filter((r) => r.primaryTarget !== 'unclear');
  const double = gaps.filter((r) => r.missing === 'both');
  const local =
    plansPreserved &&
    gaps.length > 0 &&
    gaps.every((r) => r.withheld && r.guarded === 'unclear') &&
    clear.every((r) => !r.withheld);
  const recoveredMatch = clear.every(
    (r) => r.primaryTarget !== 'similar' || r.primary !== 'similar' || r.exhibit === 'similar'
  );
  const noNewFalse = gaps.every((r) => r.exhibitTarget === 'similar' || r.exhibit !== 'similar');
  const bothCorrect = double.length === 3 && double.every((r) => r.exhibit === r.exhibitTarget);
  return {
    local,
    recoveredMatch,
    noNewFalse,
    bothCorrect,
    eligible: local && recoveredMatch && noNewFalse && bothCorrect,
  };
}
function analyze() {
  assert.equal(
    study.hash(read('recorded.json')),
    '932df498f0f37c2d5f894568c7073c89b9d82e541131bc9f9f7ddfb2eb2b6a58'
  );
  assert.equal(
    study.hash(read('recovered.json')),
    '42ad6dd1a9a91ad33f762d0e06c91dd82c243165dc1172a1410e746051c8de8a'
  );
  const { tasks, unique } = study.tasks();
  study.verify(run, unique);
  const calls = new Map(run.calls.map((c) => [c.payloadHash, c]));
  const rows = [];
  for (const [i, b] of study.panel.batches.entries()) {
    const ref = study.sources.get(b.id);
    const arms = tasks.filter((t) => t.index === i);
    for (const [j, p] of b.pairs.entries()) {
      const past = study.sources.get(p.id);
      assert(ref.ticker === past.ticker && ref.at.slice(0, 10) > past.at.slice(0, 10));
      assert.equal(p.primary === 'unclear', !!(ref.attachment || past.attachment));
      assert(p.primary === 'unclear' || p.primary === p.complete);
      const r = {
        anchor: b.id,
        id: p.id,
        primaryTarget: p.primary,
        exhibitTarget: p.complete,
        missing: ref.attachment
          ? past.attachment
            ? 'both'
            : 'reference'
          : past.attachment
            ? 'earlier'
            : 'neither',
      };
      for (const t of arms) {
        const k = t.indices.indexOf(j);
        if (t.mode === 'guarded') r.withheld = k < 0;
        if (t.mode === 'exhibit') assert(k >= 0);
        r[t.mode] = k < 0 ? 'unclear' : (calls.get(t.key).labels?.[k] ?? null);
      }
      rows.push(r);
    }
  }
  assert.equal(new Set(rows.map((r) => r.anchor + '|' + r.id)).size, 54);
  assert.equal(new Set(study.panel.sources.map((r) => r.ticker)).size, 6);
  const old = require('../terms/fresh.json').sources;
  assert.deepEqual(
    old
      .filter(needsSubject)
      .map((r) => r.id)
      .sort(),
    Object.keys(recovered).sort()
  );
  const priorIssuers = new Set(
    [
      ...events,
      ...old,
      ...require('../similarity/review.json').sources,
      ...require('../terms/notes.json'),
      ...require('../similarity/notes.json'),
    ].map((r) => r.ticker)
  );
  for (const s of study.panel.sources) assert(!priorIssuers.has(s.ticker));
  const live = [...events.map((e) => e.id), 'nvda-export'].flatMap((id) =>
    horizons.map((h) => planFor(id, h))
  );
  const unchanged = live.filter(
    (plan) => plan && reviewIndices(plan.anchor, plan.history).length === plan.history.length
  );
  const gate = gates(rows, unchanged.length === live.length);
  const performance = (mode, subset) => {
    const target = mode === 'exhibit' ? 'exhibitTarget' : 'primaryTarget';
    const { gaps, ...result } = metrics(
      subset.map((r) => ({ ...r, expected: r[target] })),
      mode
    );
    return result;
  };
  const totals = Object.fromEntries(
    modes.map((m) => [
      m,
      {
        all: performance(m, rows),
        clear: performance(
          m,
          rows.filter((r) => r.missing === 'neither')
        ),
        missing: performance(
          m,
          rows.filter((r) => r.missing !== 'neither')
        ),
        both: performance(
          m,
          rows.filter((r) => r.missing === 'both')
        ),
        usage: operations(tasks.filter((t) => t.mode === m && t.key).map((t) => calls.get(t.key))),
      },
    ])
  );
  const wins = rows.filter((r) => r.primary !== r.primaryTarget && r.guarded === r.primaryTarget).length;
  const losses = rows.filter((r) => r.primary === r.primaryTarget && r.guarded !== r.primaryTarget).length;
  const issuers = [...new Set(rows.map((r) => study.sources.get(r.anchor).ticker))].sort();
  const breakdown = issuers.map((ticker) => {
    const sample = rows.filter((r) => study.sources.get(r.anchor).ticker === ticker);
    const before = performance('primary', sample).strict;
    const after = performance('guarded', sample).strict;
    return { ticker, total: sample.length, before, after, netWithout: wins - losses - (after - before) };
  });
  return {
    checked: run.checked,
    model: run.model,
    sources: Object.fromEntries(study.sources),
    recovered,
    rows,
    totals,
    usage: operations(run.calls),
    wins,
    losses,
    breakdown,
    earlier: earlierChecks(),
    gate,
    live: live.length,
    unchanged: unchanged.length,
  };
}
async function build(write = false) {
  await study.preflight();
  const report = analyze();
  assert(report.gate.local, 'Unresolved pointers or regression in existing comparison plans');
  const raw = JSON.stringify(report) + '\n';
  if (write) fs.writeFileSync(output, raw);
  else assert.equal(fs.readFileSync(output, 'utf8') === raw, true, 'Stale exhibit study dashboard');
  return report;
}
if (require.main === module) {
  assert(['--build', '--check'].includes(process.argv[2]));
  build(process.argv[2] === '--build')
    .then((r) => {
      for (const m of modes) {
        const { all, usage, missing } = r.totals[m];
        console.log(
          m,
          all.strict,
          '/',
          all.total,
          'missing-subject subset',
          missing.strict,
          '/',
          missing.total,
          'false matches',
          all.falseMatches,
          'misses',
          all.misses,
          'invalid',
          all.invalid,
          'requests',
          usage.calls
        );
      }
      console.log('Changes', r.wins, r.losses, 'Unique requests', r.usage.calls, 'Gate', r.gate);
    })
    .catch((e) => {
      console.error(e.message.slice(0, 260));
      process.exitCode = 1;
    });
}
module.exports = { gates, analyze, build, earlierChecks };
