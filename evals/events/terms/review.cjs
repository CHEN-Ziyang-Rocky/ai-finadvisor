// This operator runs the same two pinned instructions on the new panel only.
const experiment = require('../similarity/review.cjs').naturalGaps();
if (require.main === module) {
  experiment.execute().catch((err) => {
    console.error('Pair review failed', err.name, Number.isInteger(err.status) ? err.status : 'check inputs');
    process.exitCode = 1;
  });
}
module.exports = experiment;
