// No live network or credentials required. The operator in review.cjs is separate.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { activeOrder } = require('../../../backend/events/risk/match');
const { report, tests, orders } = require('./retrieval.cjs');
const { score, metrics } = require('../similarity/run.cjs');
const study = require('./review.cjs');
const recording = require('./recorded.json');
const output = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/terms.json');
// Detect the role of the missing document from the frozen source descriptions,
// never from what either prompt predicted or which prompt was correct.
const pointer = (r) => /^(Other Events|Regulation FD disclosure)\./.test(r.title);
function analyze() {
  assert.equal(
    study.hash(fs.readFileSync(path.join(__dirname, 'recorded.json'))),
    'e9f1217d9f897c8eb471bdb8a823e74dc96cc57f2a4205b0656ea4ee1ae2e562'
  );
  const review = score(recording, study);
  const { sources, rows } = review;
  assert.equal(Object.values(sources).filter(pointer).length, 14);
  for (const row of rows) {
    const a = pointer(sources[row.anchor]),
      b = pointer(sources[row.id]);
    assert.equal(a || b, row.expected === 'unclear');
    assert(!row.excerpt && !['mixed'].includes(row.expected));
    row.missing = a ? (b ? 'both' : 'reference') : b ? 'earlier' : 'neither';
  }
  const by = (keys, predicate) =>
    Object.fromEntries(
      keys.map((k) => {
        const subset = rows.filter((r) => predicate(r, k));
        const tally = (v) => {
          const m = metrics(subset, v);
          return {
            strict: m.strict,
            invalid: m.invalid,
            unclear: m.recall.unclear.correct,
            falseMatches: m.falseMatches,
            misses: m.misses,
            extra: m.excessAbstentions,
          };
        };
        return [
          k,
          {
            n: subset.length,
            gaps: subset.filter((r) => r.expected === 'unclear').length,
            v1: tally('v1'),
            v2: tally('v2'),
          },
        ];
      })
    );
  review.location = by(['reference', 'earlier', 'both', 'neither'], (r, k) => r.missing === k);
  review.company = by(
    [...new Set(Object.values(sources).map((r) => r.ticker))].sort(),
    (r, k) => sources[r.id].ticker === k
  );
  assert.equal(review.selected, 'v1', 'The extension cannot authorize a prompt change');
  return review;
}
async function build(write = false) {
  await study.preflight();
  const retrieval = report();
  assert.equal(activeOrder, retrieval.selected, 'Ranker failed the preregistered gate');
  const review = analyze();
  const raw = JSON.stringify({ retrieval, review }) + '\n';
  if (write) fs.writeFileSync(output, raw);
  else assert(fs.readFileSync(output, 'utf8') === raw, 'Stale terms dashboard');
  return { retrieval, review };
}
if (require.main === module) {
  assert(['--build', '--check'].includes(process.argv[2]));
  build(process.argv[2] === '--build')
    .then(({ retrieval, review }) => {
      for (const [name, g] of Object.entries(retrieval.panels)) {
        for (const k of tests) {
          const r = g[k];
          console.log(
            name,
            k,
            r.eligible,
            'of',
            g.queries,
            'eligible, top 1 / 3',
            ...orders.map((m) => r[m].hit1 + '/' + r[m].hit3)
          );
        }
      }
      console.log(
        'Ranker',
        retrieval.selected,
        'Prompt',
        review.selected,
        'Correct',
        review.v1.strict,
        review.v2.strict,
        'Gains',
        review.wins,
        'Losses',
        review.losses
      );
    })
    .catch((e) => {
      console.error(e.message.slice(0, 220));
      process.exitCode = 1;
    });
}
module.exports = { analyze, build, pointer };
