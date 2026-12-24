// Paid, operator-only. Public filing metadata and summaries only, no user input.
// Fixed 28 calls, sequential, no retries. An interrupted run can be resumed.
// Offline CI uses --check. The public dashboard only reads recorded outputs.
const fs = require('node:fs');
const path = require('node:path');
const { createProvider } = require('../../../backend/assistant/provider');
const { startRun } = require('../../../backend/assistant/observability');
const { reviewEvidence } = require('../../../backend/assistant/eventRisk');
const { loadCases, datasetDigest, evaluate } = require('./benchmark.cjs');
const assert = require('node:assert/strict');
async function execute() {
  const mode = process.argv[2],
    recorded = path.join(__dirname, 'recorded.json');
  const dest = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/matching.json');
  if (mode === '--live') {
    assert.equal(process.argv.length, 4);
    const output = process.argv[3],
      digest = datasetDigest(),
      input = loadCases();
    const run = fs.existsSync(output)
      ? JSON.parse(fs.readFileSync(output, 'utf8'))
      : { digest, provider: 'deepseek', calls: [] };
    assert.equal(run.digest, digest);
    assert(run.calls.length < input.length && run.calls.every((c, i) => c.id === input[i].anchor.id));
    for (const { anchor, history } of input.slice(run.calls.length)) {
      const trace = startRun('agent');
      const provider = createProvider({ recordCall: trace.capture });
      if (provider?.name !== 'deepseek' || !['deepseek-flash', 'deepseek-v4-flash'].includes(provider.model))
        throw Error('No operator model configured');
      if (run.model && run.model !== provider.model) throw Error('Different provider on resume');
      run.model = provider.model;
      let labels = null;
      try {
        labels = await reviewEvidence({ anchor, history, provider, mark: trace.mark });
      } catch (e) {
        if (e.status !== 502) throw e;
      }
      const summary = trace.finish({ status: labels ? 'completed' : 'rejected' }, labels ? 200 : 502);
      assert.equal(summary.usage.calls, 1);
      run.calls.push({
        id: anchor.id,
        ids: history.map((h) => h.id),
        labels,
        duration_ms: summary.elapsed_ms,
        usage: summary.usage,
      });
      run.checked = new Date().toISOString();
      fs.writeFileSync(output + '.tmp', JSON.stringify(run, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(output + '.tmp', output);
      if (run.calls.slice(-2).length === 2 && run.calls.slice(-2).every((c) => c.labels === null))
        throw Error('Consecutive failures');
    }
    console.log('Public cases recorded', run.calls.length);
    return;
  }
  assert(['--check', '--build'].includes(mode));
  const data = evaluate(JSON.parse(fs.readFileSync(recorded, 'utf8')));
  const raw = JSON.stringify(data) + '\n';
  if (mode === '--build') fs.writeFileSync(dest, raw);
  else if (fs.readFileSync(dest, 'utf8') !== raw) throw Error('Recorded benchmark changed');
  console.log(data.model, data.calls, 'calls,', Object.keys(data.sources).length, 'sources');
  console.log(data.scored, data.productionSubset);
}
execute().catch((e) => {
  console.error('Comparison check failed', e.name, Number.isInteger(e.status) ? e.status : 'verify inputs');
  process.exitCode = 1;
});
