// The first section-aware reader remains the comparator, even though the
// new routing policy has its own local-only ablation (rules).
const assert = require('node:assert/strict');
const { join, bill, efficiency } = require('./summary.cjs');
const { compare, gates } = require('./score.cjs');
function analyze(records, inputs, sources, labels) {
  const rows = join(records, inputs, sources, labels);
  for (const r of rows) r.rules = r.decision.rules;
  const fresh = rows.filter((r) => r.cohort === 'fresh');
  const keys = ['previous', 'local', 'rules', 'model', 'hybrid'];
  const stats = efficiency(fresh, keys);
  const panels = {};
  for (const [group, n] of Object.entries({
    subject: 96,
    wording: 96,
    scope: 80,
    earlierSubject: 164,
    earlierWording: 128,
    replay: 35,
  })) {
    const set = rows.filter((r) => r.group === group);
    assert.equal(set.length, n);
    const methods = set[0].cohort === 'fresh' ? keys : keys.filter((k) => k !== 'model');
    panels[group] = { ...compare(set, methods), timing: efficiency(set, methods) };
    if (set[0].cohort === 'fresh')
      panels[group].distinct = new Set(set.filter((r) => r.label).map((r) => r.source.excerptSha256)).size;
  }
  assert.equal(rows.filter((r) => r.group === 'catalog').length, 168);
  const release = gates(panels, stats);
  release.scope = release.scope && panels.scope.readable >= 72;
  const d = panels.earlierWording.methods;
  release.wording =
    release.wording && d.hybrid.correct >= d.previous.correct && d.hybrid.unsafe <= d.previous.unsafe;
  return {
    rows,
    result: { panels, stats, release, experiment: bill(rows.flatMap((r) => (r.call ? [r.call] : []))) },
  };
}
module.exports = { analyze };
