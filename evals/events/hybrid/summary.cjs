// No API access. Join the frozen project decisions only after measurement.
const assert = require('node:assert/strict');
const { summarize } = require('../../../backend/assistant/observability');
const { compare, gates } = require('./score.cjs');
const initial = require('../../../frontend/src/pages/evaluation/actions.json').rows;
const confirm = require('../../../frontend/src/pages/evaluation/confirmation.json').rows;
const repaired = new Map([
  ['0001437749-19-014638', 'Hiring of a human resources executive at the subsidiary.'],
  ['0001564590-20-056297', 'The release gives a fourth-quarter operating metrics update.'],
]);
const old = new Map([...initial.filter((r) => r.subject), ...confirm].map((r) => [r.id, r]));

function join(records, inputs, sources, labels) {
  const fresh = new Map(sources.map((r) => [r.id, r]));
  const byKey = new Map(labels.map((r) => [r.code, r]));
  assert.equal(byKey.size, labels.length);
  assert.equal(inputs.length, records.length);
  assert.equal(new Set(inputs.map((r) => r.id)).size, records.length);
  return records.map((row, i) => {
    const q = inputs[i];
    assert.equal(q.id, row.id);
    assert.equal(q.digest, row.digest);
    assert.equal(q.send, !!row.call);
    const { previous, local, hybrid, ask, allowed } = row.decision;
    const result = { ...row, cohort: q.cohort, previous, local, hybrid, model: row.candidate };
    assert(!ask || allowed);
    assert(!ask || row.call);
    assert(!row.candidate || row.call?.outcome === 'ok');
    assert(hybrid?.basis !== 'deepseek' || (ask && row.candidate));
    if (q.cohort === 'catalog') return { ...result, group: 'catalog' };
    if (q.cohort === 'fresh') {
      const source = fresh.get(row.id);
      const j = byKey.get(source.code);
      assert.equal(source.panel, j.panel);
      assert.equal(!!source.unavailable, !j.label);
      byKey.delete(source.code);
      return { ...result, ...j, group: j.panel, source, previous: source.fallback ? null : previous };
    }
    const ref = old.get(row.id);
    const panel = ref.subject ? 'subject' : 'wording';
    const group = q.cohort === 'known' ? 'replay' : ref.subject ? 'earlierSubject' : 'earlierWording';
    const recovered = repaired.has(row.id);
    if (panel === 'subject') {
      if (recovered) assert.equal(ref.subject, 'unavailable');
      else assert.equal(previous.scope === 'missing', ref.after);
    } else assert.deepEqual([previous.state, previous.action], [ref.after.state, ref.after.action]);
    return {
      ...result,
      panel,
      group,
      source: { company: ref.name, ...ref },
      note: repaired.get(row.id) || ref.note,
      previous: recovered ? null : previous,
      label: ref.subject ? { present: ref.subject !== 'gap' } : { state: ref.state, action: ref.action },
    };
  });
}

const sum = (xs, key) => xs.reduce((n, x) => n + key(x), 0);
const money = (x) => Number(x.toFixed(10));
function bill(calls) {
  for (const c of calls) {
    const u = c.usage;
    assert(['deepseek-flash', 'deepseek-v4-flash'].includes(c.model));
    assert(['ok', 'error', 'invalid'].includes(c.outcome));
    assert(Number.isSafeInteger(c.ms) && c.ms >= 0 && Number.isFinite(Date.parse(c.at)));
    const expected = summarize([
      {
        provider: 'deepseek',
        model: c.model,
        outcome: u.measured ? 'received' : 'unknown',
        prompt_tokens: u.input,
        completion_tokens: u.output,
        cached_prompt_tokens: u.cached,
      },
    ]);
    assert.deepEqual(expected, u);
  }
  return {
    calls: calls.length,
    accepted: calls.filter((c) => c.outcome === 'ok').length,
    invalid: calls.filter((c) => c.outcome === 'invalid').length,
    errors: calls.filter((c) => c.outcome === 'error').length,
    priced: sum(calls, (c) => c.usage.priced),
    input: sum(calls, (c) => c.usage.input),
    cached: sum(calls, (c) => c.usage.cached || 0),
    output: sum(calls, (c) => c.usage.output),
    usd: [0, 1].map((i) => money(sum(calls, (c) => c.usage.usd?.[i] || 0))),
  };
}
function timing(rows, method) {
  const times = [],
    calls = [];
  for (const row of rows) {
    if (!row.local) continue;
    let t = method === 'model' ? 0 : row.us[method] / 1000;
    assert(Number.isFinite(t) && t >= 0);
    if (method === 'model' || (method === 'hybrid' && row.decision.ask)) {
      if (!row.call) {
        assert(!row.decision.allowed);
        continue;
      }
      calls.push(row.call);
      t += row.call.ms;
    }
    times.push(t);
  }
  times.sort((a, b) => a - b);
  const ms = (v) => (v == null ? null : Number(v.toFixed(4)));
  const rank = (p) => ms(times[Math.ceil(times.length * p) - 1]);
  return {
    ...bill(calls),
    n: times.length,
    mean: times.length ? ms(sum(times, (x) => x) / times.length) : null,
    p50: rank(0.5),
    p95: rank(0.95),
  };
}
function efficiency(rows, keys) {
  const method = Object.fromEntries(keys.map((k) => [k, timing(rows, k)]));
  const sent = method.model?.calls,
    requested = method.hybrid.calls,
    accepted = method.model?.accepted;
  const used = rows.filter((r) => r.hybrid?.basis === 'deepseek').length;
  return method.model ? { sent, requested, accepted, used, method } : { requested, used, method };
}
function results(rows) {
  const fresh = rows.filter((r) => r.cohort === 'fresh');
  const keys = ['previous', 'local', 'model', 'hybrid'];
  const stats = efficiency(fresh, keys);
  const panels = {};
  const previous = rows.filter((r) => r.group !== 'catalog');
  for (const group of new Set(previous.map((r) => r.group))) {
    const set = previous.filter((r) => r.group === group);
    const methods = set[0].cohort === 'fresh' ? keys : keys.filter((k) => k !== 'model');
    panels[group] = { ...compare(set, methods), timing: efficiency(set, methods) };
  }
  return {
    panels,
    stats,
    release: gates(panels, stats),
    experiment: bill(rows.flatMap((r) => (r.call ? [r.call] : []))),
  };
}
module.exports = { join, results, bill, efficiency };
