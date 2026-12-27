// No outbound calls unless run.cjs is explicitly started by the operator.
// This module is shared by the recorded-run check and the test suite.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { events, anchorFor } = require('../../../backend/events/risk/match');
const { priorHistory, priorLabel } = require('../similarity/recency.cjs');
const cases = require('./pairs.json');
const labels = ['similar', 'different_scope', 'mixed', 'unclear'];
const sha = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const session = 5;
function loadCases() {
  const seen = new Set();
  const rows = cases.map((c) => {
    const anchor = anchorFor(c.id);
    assert.ok(anchor && !anchor.hypothetical && !seen.has(c.id));
    seen.add(c.id);
    assert.equal(c.pairs.length, 3);
    assert.equal(new Set(c.pairs.map((p) => p.id)).size, 3);
    assert(c.reason.length > 20);
    const history = c.pairs.map((p) => {
      const item = anchorFor(p.id);
      assert(item && item.ticker === anchor.ticker && labels.includes(p.expected));
      assert(item.windows[session].end < anchor.at.slice(0, 10));
      assert(!item.episode || item.episode !== anchor.episode);
      return item;
    });
    return { anchor, history };
  });
  assert.equal(new Set(rows.map((r) => r.anchor.ticker)).size, 7);
  assert.equal(rows.length, 28);
  for (const { anchor } of rows)
    assert.equal(rows.filter((r) => r.anchor.ticker === anchor.ticker).length, 4);
  return rows;
}
function datasetDigest() {
  // Bind the test to the exact source editions and summaries as well as the
  // predetermined reference table. Do not send any labels or prices to the AI.
  const source = (r) => [r.id, r.sha256, r.supplementSha256, r.title, r.additional, r.topic, r.at];
  return sha([cases, loadCases().map((r) => [source(r.anchor), r.history.map(source)])]);
}
function scores(rows, key) {
  const stats = { tp: 0, tn: 0, fp: 0, fn: 0, invalid: 0 };
  for (const r of rows) {
    const y = r.expected === 'similar',
      test = r[key];
    if (test === null || test === undefined) {
      stats.invalid++;
      continue;
    }
    stats[test ? (y ? 'tp' : 'fp') : y ? 'fn' : 'tn']++;
  }
  const { tp, tn, fp, fn } = stats;
  const ratio = (p, q) => (q ? p / q : null);
  return {
    ...stats,
    n: rows.length,
    accuracy: ratio(tp + tn, rows.length),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, rows.filter((r) => r.expected === 'similar').length),
    f1: ratio(2 * tp, 2 * tp + fp + fn + stats.invalid),
  };
}
function evaluate(run) {
  const input = loadCases();
  assert.equal(run.digest, datasetDigest());
  assert.equal(run.calls.length, input.length);
  assert.equal(run.provider, 'deepseek');
  assert(['deepseek-flash', 'deepseek-v4-flash'].includes(run.model));
  assert(Number.isFinite(Date.parse(run.checked)));
  const all = [],
    sources = {},
    records = [];
  function source(x) {
    if (sources[x.id]) return;
    const { id, ticker, url, items, at, title, additional, supplement } = x;
    sources[id] = { id, ticker, url, items, at, title, additional, supplement };
  }
  input.forEach(({ anchor, history }, i) => {
    const call = run.calls[i],
      ref = cases[i],
      historical = priorHistory(anchor, session, events);
    assert.equal(call.id, ref.id);
    assert(Number.isFinite(call.duration_ms) && call.duration_ms >= 0);
    assert.equal(call.usage?.calls, 1);
    if (call.usage.priced)
      assert(
        Array.isArray(call.usage.usd) &&
          call.usage.usd.length === 2 &&
          call.usage.usd.every((x) => Number.isFinite(x) && x >= 0) &&
          call.usage.usd[0] <= call.usage.usd[1]
      );
    assert.deepEqual(
      call.ids,
      history.map((r) => r.id)
    );
    assert.ok(
      call.labels === null || (call.labels.length === 3 && call.labels.every((l) => labels.includes(l)))
    );
    source(anchor);
    const rows = history.map((candidate, j) => {
      source(candidate);
      const raw = call.labels?.[j] || null;
      const decision = raw ? priorLabel(anchor, candidate, raw) : null;
      const pick = historical.some((x) => x.id === candidate.id);
      const result = {
        id: candidate.id,
        expected: ref.pairs[j].expected,
        observed: raw,
        assessment: decision?.assessment || null,
        basis: decision?.basis || null,
        item: anchor.items.split(',')[0] === candidate.items.split(',')[0],
        topic: anchor.topic === candidate.topic,
        raw: raw === null ? null : raw === 'similar',
        guarded: decision === null ? null : decision.assessment === 'similar',
        picked: pick,
      };
      all.push(result);
      return result;
    });
    records.push({ id: anchor.id, reason: ref.reason, rows });
  });
  const total = (k) => run.calls.reduce((s, c) => s + (c.usage?.[k] || 0), 0);
  const latency = run.calls.map((c) => c.duration_ms).sort((a, b) => a - b);
  const cost = [0, 1].map((i) =>
    Number(run.calls.reduce((s, c) => s + (c.usage?.usd?.[i] || 0), 0).toFixed(7))
  );
  const scored = Object.fromEntries(
    ['item', 'topic', 'raw', 'guarded'].map((key) => [key, scores(all, key)])
  );
  const picked = all.filter((r) => r.picked);
  const strict = all.filter((r) => r.observed === r.expected).length;
  return {
    checked: run.checked,
    model: run.model,
    digest: run.digest,
    session,
    calls: run.calls.length,
    input: total('input'),
    output: total('output'),
    cost,
    measured: total('measured'),
    priced: total('priced'),
    p50_ms: latency[Math.ceil(latency.length * 0.5) - 1],
    p95_ms: latency[Math.ceil(latency.length * 0.95) - 1],
    scored,
    strict,
    shortlist: scores(all, 'picked'),
    productionSubset: scores(picked, 'guarded'),
    sources,
    records,
  };
}
module.exports = { datasetDigest, loadCases, evaluate, scores };
