// Operator-only smoke test. Fixed public examples. A normal user request always
// goes through the account-scoped usage ledger and per-run consent in the router.
const { createProvider } = require('../../../backend/assistant/provider');
const { reviewEvents } = require('../../../backend/assistant/eventRisk');
const { startRun } = require('../../../backend/assistant/observability');
const { planFor } = require('../../../backend/events/risk/match');
const assert = require('node:assert/strict');
async function check() {
  assert.deepEqual(process.argv.slice(2), ['--live']);
  const cases = [];
  for (const event_id of ['nvda-export', '0000320193-26-000024', '0001628280-26-066700']) {
    const run = startRun('agent');
    const provider = createProvider({ recordCall: run.capture });
    if (!provider || provider.name !== 'deepseek') throw Error('No configured provider');
    const body = { kind: 'event_risk', event_id, horizon: 5, consent: true, mode: 'llm' };
    const { reviews, model } = await reviewEvents({ body, provider, mark: run.mark });
    const trace = run.finish({ status: 'completed' }, 200);
    assert.deepEqual(
      reviews.map((r) => r.id),
      planFor(event_id, 5).history.map((r) => r.id)
    );
    assert.equal(trace.usage.calls, 1);
    cases.push({ event_id, horizon: 5, model, reviews, duration_ms: trace.elapsed_ms, usage: trace.usage });
  }
  console.log(JSON.stringify({ checked: new Date().toISOString(), cases }, null, 2));
}
check().catch((error) => {
  console.error(
    'Review smoke test did not complete.',
    Number.isInteger(error.status) ? error.status : 'check setup'
  );
  process.exitCode = 1;
});
