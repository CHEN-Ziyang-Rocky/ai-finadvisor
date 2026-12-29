// Offline only. Materialize the dashboard from frozen references and validated calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { reviewEvidence } = require('../../../backend/assistant/eventRisk');
const experiment = require('./review.cjs');
const { preflight, tasks, prompts, labels, hash } = experiment;
const { report } = require('./retrieval.cjs');
const recorded = require('./recorded.json');
const output = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/similarity.json');
const sum = (rows, f) => rows.reduce((v, x) => v + f(x), 0);
function metrics(rows, key) {
  const count = (f) => rows.filter(f).length;
  const recall = Object.fromEntries(
    labels.map((l) => [
      l,
      {
        count: count((r) => r.expected === l),
        correct: count((r) => r.expected === l && r[key] === l),
      },
    ])
  );
  const gaps = Object.fromEntries(
    ['shortened', 'exhibit-only'].map((gap) => [
      gap,
      {
        count: count((r) => r.gap === gap),
        correct: count((r) => r.gap === gap && r[key] === 'unclear'),
      },
    ])
  );
  const invalid = count((r) => !labels.includes(r[key]));
  const falseMatches = count((r) => r.expected !== 'similar' && r[key] === 'similar');
  const misses = count((r) => r.expected === 'similar' && r[key] !== 'similar');
  return {
    total: rows.length,
    strict: count((r) => r.expected === r[key]),
    invalid,
    falseMatches,
    misses,
    binary: count((r) => labels.includes(r[key]) && (r.expected === 'similar') === (r[key] === 'similar')),
    excessAbstentions: count((r) => r.expected !== 'unclear' && r[key] === 'unclear'),
    recall,
    gaps,
  };
}
function operations(calls) {
  const durations = calls.map((c) => c.duration_ms).sort((a, b) => a - b);
  const percentile = (p) => durations[Math.ceil(durations.length * p) - 1];
  const priced = sum(calls, (c) => c.usage.priced);
  return {
    calls: calls.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    input: sum(calls, (c) => c.usage.input),
    output: sum(calls, (c) => c.usage.output),
    measured: sum(calls, (c) => c.usage.measured),
    priced,
    cost:
      priced === calls.length
        ? [0, 1].map((i) => Number(sum(calls, (c) => c.usage.usd[i]).toFixed(7)))
        : null,
  };
}
function decision(a, b) {
  return b.strict > a.strict &&
    !b.invalid &&
    b.falseMatches <= a.falseMatches &&
    b.excessAbstentions <= a.excessAbstentions &&
    ['similar', 'mixed', 'unclear'].every((k) => b.recall[k].correct >= a.recall[k].correct)
    ? 'v2'
    : 'v1';
}
function score(run = recorded, study = experiment) {
  const { verify, tasks, input } = study;
  const list = tasks();
  verify(run, list);
  const rows = input.batches.flatMap((g, i) => {
    const pair = run.calls.slice(2 * i, 2 * i + 2);
    assert.equal(pair[0].payloadHash, pair[1].payloadHash);
    const prediction = (v, j) => pair.find((c) => c.version === v).labels?.[j] ?? null;
    return g.pairs.map((p, j) => ({
      anchor: g.id,
      id: p.id,
      expected: p.expected,
      gap: p.gap,
      excerpt: p.excerpt,
      v1: prediction('v1', j),
      v2: prediction('v2', j),
    }));
  });
  const sources = Object.fromEntries(
    input.sources.map(({ id, at, ticker, title, url, items }) => [
      id,
      { at: at.slice(0, 10), ticker, title, url, items },
    ])
  );
  const reasons = Object.fromEntries(input.batches.map((g) => [g.id, g.reason]));
  const summary = (key) => ({
    ...metrics(rows, key),
    ...operations(run.calls.filter((c) => c.version === key)),
  });
  const v1 = summary('v1'),
    v2 = summary('v2');
  return {
    checked: run.checked,
    model: run.model,
    digest: run.digest,
    issuers: new Set(input.sources.map((r) => r.ticker)).size,
    cases: input.batches.length,
    v1,
    v2,
    selected: decision(v1, v2),
    wins: rows.filter((r) => r.v1 !== r.expected && r.v2 === r.expected).length,
    losses: rows.filter((r) => r.v1 === r.expected && r.v2 !== r.expected).length,
    sources,
    reasons,
    rows,
  };
}
async function build(write = false) {
  assert.equal(
    hash(fs.readFileSync(path.join(__dirname, 'recorded.json'))),
    '87dded19442c9c99a39dc9af580d4ed72f006b45d257c946cdcab846b4f96fc2'
  );
  await preflight();
  const review = score();
  const retrieval = report();
  const { anchor, history } = tasks()[0];
  let current;
  await reviewEvidence({
    anchor,
    history,
    mark() {},
    provider: {
      async eventSignals(system) {
        current = system;
        return '{"A":"unclear","B":"unclear","C":"unclear"}';
      },
    },
  });
  assert.equal(prompts[review.selected], current);
  const raw = JSON.stringify({ retrieval, review }) + '\n';
  if (write) fs.writeFileSync(output, raw);
  else assert(fs.readFileSync(output, 'utf8') === raw, 'Stale similarity dashboard');
  return { retrieval, review };
}
if (require.main === module) {
  assert(['--build', '--check'].includes(process.argv[2]));
  build(process.argv[2] === '--build')
    .then(({ retrieval, review }) => {
      for (const name of ['bounded', 'extended']) {
        for (const key of ['primary', 'strict']) {
          const r = retrieval[name][key];
          console.log(
            name,
            key,
            r.eligible,
            'eligible, top 1',
            r.before.hit1,
            '->',
            r.after.hit1,
            'top 3',
            r.before.hit3,
            '->',
            r.after.hit3
          );
        }
      }
      for (const v of ['v1', 'v2']) console.log(v, JSON.stringify(review[v]));
      console.log(
        'Paired gains and losses:',
        review.wins,
        review.losses,
        'deployed instruction:',
        review.selected
      );
    })
    .catch((e) => {
      console.error(e.message.slice(0, 250));
      process.exitCode = 1;
    });
}
module.exports = { metrics, operations, decision, score, build };
