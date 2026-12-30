// The first release candidate failed its gates. Preserve the original outcome.
const { join, results } = require('./summary.cjs');
const rows = join(
  require('./records.json'),
  require('./inputs.json'),
  require('./sources.json'),
  require('./judgments.json')
);
const result = results(rows);
if (require.main === module) {
  require('node:assert/strict').deepEqual(result, require('./first.json'));
  for (const [name, p] of Object.entries(result.panels)) {
    console.log(name, p.methods[p.baseline].correct, '=>', p.methods.hybrid.correct, '/', p.total);
  }
  console.log(result.release);
}
module.exports = { rows, result };
