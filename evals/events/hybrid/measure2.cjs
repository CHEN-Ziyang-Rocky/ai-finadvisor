// Replication operator. Accept just the locked public text bundle. No automatic
// retries, cache reads from another model or passage, or recording raw answers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const { createHash } = require('node:crypto');
const { startRun } = require('../../../backend/assistant/observability');
const { requestFor, instruction, interpret } = require('../../../backend/assistant/eventReader');
const { previous, planReading, combine, validEvidence } = require('../../../backend/events/risk/selective');
const { planReading: firstPlan } = require('../../../backend/events/risk/hybrid');
const { plain } = require('../../../backend/events/risk/semantics');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const models = ['deepseek-flash', 'deepseek-v4-flash'];
function resolve(text, candidate) {
  if (!text)
    return {
      reason: 'unavailable',
      allowed: false,
      ask: false,
      previous: null,
      local: null,
      rules: null,
      hybrid: null,
    };
  const p = planReading(text),
    allowed = !!requestFor(text),
    ask = allowed && p.request;
  return {
    reason: p.reason,
    allowed,
    ask,
    previous: p.earlier,
    local: firstPlan(text).local,
    rules: p.local,
    hybrid: combine(text, ask ? candidate : null),
  };
}
function bind(packet) {
  assert.equal(packet.length, 767);
  const seen = new Set();
  const bound = packet.map(({ id, text, cohort }) => {
    assert(/^\d{10}-\d{2}-\d{6}$/.test(id) && !seen.has(id));
    seen.add(id);
    assert(['fresh', 'known', 'earlier', 'catalog'].includes(cohort));
    assert(typeof text === 'string' && text.length <= 5000);
    const request = requestFor(text);
    const digest = sha(JSON.stringify([instruction, request]));
    const send = !!request && (cohort === 'fresh' || planReading(text).request);
    return { id, cohort, digest, sha: sha(text), send };
  });
  const n = bound.filter((r) => r.send).length;
  assert(n > 0 && n <= 740);
  return bound;
}
function check(row, entry, meta) {
  assert.equal(row.id, meta.id);
  assert.equal(row.digest, meta.digest);
  assert.equal(!!row.call, meta.send);
  if (row.candidate) assert(validEvidence(plain(entry.text), row.candidate));
  assert.deepEqual(row.decision, resolve(entry.text, row.candidate));
  if (row.call) {
    assert(models.includes(row.call.model) && ['ok', 'invalid', 'error'].includes(row.call.outcome));
    assert.equal(row.call.usage.calls, 1);
    assert.equal(row.call.outcome === 'ok', !!row.candidate);
  } else assert(!row.candidate);
  for (const name of ['previous', 'local', 'rules', 'hybrid'])
    assert(Number.isFinite(row.us[name]) && row.us[name] >= 0);
}
function us(fn) {
  for (let i = 0; i < 4; i++) fn();
  const t = performance.now();
  for (let i = 0; i < 20; i++) fn();
  return Math.max(0.01, Math.round((performance.now() - t) * 5000) / 100);
}
async function measure(entry, meta) {
  const { text, id } = entry;
  let candidate = null,
    call = null;
  if (meta.send) {
    const { createProvider } = require('../../../backend/assistant/provider');
    const trace = startRun('agent');
    const provider = createProvider({ recordCall: trace.capture });
    assert(provider?.name === 'deepseek' && models.includes(provider.model));
    let outcome = 'error';
    try {
      candidate = await interpret(text, provider);
      outcome = candidate ? 'ok' : 'invalid';
    } catch {
      candidate = null;
    }
    const t = trace.finish({ status: candidate ? 'completed' : 'rejected' }, candidate ? 200 : 502);
    call = { at: t.at, ms: t.elapsed_ms, model: provider.model, outcome, usage: t.usage };
  }
  const time = (fn) => (text ? us(fn) : 0);
  const timing = {
    previous: time(() => previous(text)),
    local: time(() => firstPlan(text)),
    rules: time(() => planReading(text)),
    hybrid: time(() => {
      const p = planReading(text);
      return combine(text, p.request && requestFor(text) ? candidate : null);
    }),
  };
  const row = { id, digest: meta.digest, candidate, call, us: timing, decision: resolve(text, candidate) };
  check(row, entry, meta);
  return row;
}
async function execute() {
  const [mode, input, dest] = process.argv.slice(2);
  assert(['--dry', '--live', '--resume'].includes(mode));
  const packet = JSON.parse(fs.readFileSync(input, 'utf8'));
  const lock = require('./inputs2.json');
  assert.deepEqual(bind(packet), lock);
  console.log('Locked inputs', lock.length, 'calls', lock.filter((x) => x.send).length);
  if (mode === '--dry') return;
  assert(dest.endsWith('.jsonl'));
  const rows =
    mode === '--resume'
      ? fs.readFileSync(dest, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
      : [];
  assert(rows.length <= lock.length);
  rows.forEach((r, i) => check(r, packet[i], lock[i]));
  const calls = rows.flatMap((r) => (r.call ? [r.call] : []));
  const price = (c) => c.usage.usd?.[1] ?? 0.006;
  let upper = calls.reduce((sum, c) => sum + price(c), 0);
  const fd = fs.openSync(dest, mode === '--resume' ? 'a' : 'wx', 0o600);
  try {
    for (let i = rows.length; i < lock.length; i++) {
      if (upper + 0.006 >= 0.74) throw Error('Study limit');
      const row = await measure(packet[i], lock[i]);
      fs.writeSync(fd, JSON.stringify(row) + '\n');
      if (row.call) {
        calls.push(row.call);
        upper += price(row.call);
        if (calls.length >= 3 && calls.slice(-3).every((c) => c.outcome === 'error'))
          throw Error('Transport stopped');
      }
      if ((i + 1) % 50 === 0 || i === lock.length - 1)
        console.log(
          'Checked',
          i + 1,
          'calls',
          calls.length,
          'valid',
          calls.filter((c) => c.outcome === 'ok').length
        );
    }
  } finally {
    fs.closeSync(fd);
  }
}
if (require.main === module)
  execute().catch((e) => {
    console.error('Verify inputs, budget or provider availability.', e.name);
    process.exitCode = 1;
  });
module.exports = { bind, check, resolve, sha };
