// Offline by default. Live execution only accepts an audit-locked bundle of
// public excerpts. The operator never receives judgments or account inputs.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { startRun } = require('../../../backend/assistant/observability');
const { requestFor, interpret, instruction } = require('../../../backend/assistant/disclosure');
const { previous, planReading, combine, validEvidence } = require('../../../backend/events/risk/hybrid');
const { plain } = require('../../../backend/events/risk/semantics');
const sha = (value) => createHash('sha256').update(value).digest('hex');
const requestHash = (text) => sha(JSON.stringify([instruction, requestFor(text)]));
const priceStop = 0.74; // Allow room for the separate protocol pilot.
const maxRequests = 730;
const acceptedModels = ['deepseek-flash', 'deepseek-v4-flash'];
function timeUs(fn) {
  for (let i = 0; i < 4; i++) fn();
  const t = performance.now();
  for (let i = 0; i < 20; i++) fn();
  return Math.max(0.01, Math.round((performance.now() - t) * 5000) / 100);
}
function resolve(text, candidate, cohort) {
  if (!text)
    return { reason: 'unavailable', allowed: false, ask: false, previous: null, local: null, hybrid: null };
  const plan = planReading(text);
  const allowed = !!requestFor(text);
  const ask = allowed && plan.request;
  return {
    reason: plan.reason,
    allowed,
    ask,
    previous: plan.earlier,
    local: plan.local,
    hybrid: combine(text, ask ? candidate : null),
  };
}
function safelyBounded(packet, lock) {
  assert.equal(packet.length, lock.length);
  const seen = new Set();
  let n = 0;
  for (let i = 0; i < packet.length; i++) {
    const { id, text, cohort } = packet[i];
    assert(/^\d{10}-\d{2}-\d{6}$/.test(id) && !seen.has(id));
    seen.add(id);
    assert.equal(typeof text, 'string');
    assert(text.length <= 5000);
    const f = lock[i];
    assert.equal(id, f.id);
    assert.equal(cohort, f.cohort);
    assert.equal(sha(text), f.sha);
    assert.equal(requestHash(text), f.digest);
    const judgment = resolve(text, null, cohort);
    const send = judgment.allowed && (cohort === 'fresh' || judgment.ask);
    assert.equal(send, f.send);
    if (send) n++;
  }
  assert(n > 0 && n <= maxRequests);
  return n;
}

function verifyRecord(row, input, meta, checkTime = true) {
  const { text } = input;
  assert.equal(row.id, meta.id);
  assert.equal(row.digest, meta.digest);
  if (row.candidate) assert(validEvidence(plain(text), row.candidate));
  const decision = resolve(text, row.candidate, input.cohort);
  assert.deepEqual(row.decision, decision);
  if (!meta.send) assert(!row.candidate && !row.call);
  else {
    const c = row.call;
    assert(c && c.ms >= 0 && Number.isSafeInteger(c.ms) && Number.isFinite(Date.parse(c.at)));
    assert(acceptedModels.includes(c.model));
    assert(['ok', 'invalid', 'error'].includes(c.outcome));
    assert.equal(c.outcome === 'ok', !!row.candidate);
    assert(c.usage.calls === 1);
  }
  if (checkTime) for (const v of Object.values(row.us)) assert(Number.isFinite(v) && v >= 0);
}
async function measure(entry, f) {
  const { text, id, cohort } = entry;
  let candidate = null,
    call = null;
  const us = { previous: 0, local: 0, hybrid: 0 };
  if (text) {
    us.previous = timeUs(() => previous(text));
    us.local = timeUs(() => planReading(text));
  }
  if (f.send) {
    const { createProvider } = require('../../../backend/assistant/provider');
    const trace = startRun('agent');
    const p = createProvider({ recordCall: trace.capture });
    assert(p?.name === 'deepseek' && acceptedModels.includes(p.model));
    let outcome = 'error';
    try {
      candidate = await interpret(text, p);
      outcome = candidate ? 'ok' : 'invalid';
    } catch {
      candidate = null;
    }
    const m = trace.finish({ status: candidate ? 'completed' : 'rejected' }, candidate ? 200 : 502);
    assert.equal(m.usage.calls, 1);
    call = { at: m.at, ms: m.elapsed_ms, model: p.model, outcome, usage: m.usage };
  }
  if (text) us.hybrid = timeUs(() => resolve(text, candidate, cohort));
  const out = { id, digest: f.digest, candidate, call, us, decision: resolve(text, candidate, cohort) };
  verifyRecord(out, entry, f);
  return out;
}
async function execute() {
  const [mode, source, path] = process.argv.slice(2);
  assert(['--dry', '--live', '--resume'].includes(mode));
  const packet = JSON.parse(fs.readFileSync(source, 'utf8'));
  const lock = require('./inputs.json');
  const total = safelyBounded(packet, lock);
  console.log('Bound inputs', lock.length, 'requests', total);
  if (mode === '--dry') return;
  assert(typeof path === 'string' && path.endsWith('.jsonl'));
  const rows =
    mode === '--resume'
      ? fs.readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
      : [];
  assert(rows.length <= packet.length);
  rows.forEach((r, i) => verifyRecord(r, packet[i], lock[i]));
  const fd = fs.openSync(path, mode === '--resume' ? 'a' : 'wx', 0o600);
  let calls = rows.filter((r) => r.call);
  let upper = calls.reduce((s, r) => s + (r.call.usage.usd?.[1] ?? 0.006), 0);
  try {
    for (let i = rows.length; i < packet.length; i++) {
      if (upper + 0.006 >= priceStop) throw Error('Operator limit');
      const row = await measure(packet[i], lock[i]);
      fs.writeSync(fd, JSON.stringify(row) + '\n');
      if (row.call) {
        calls.push(row);
        upper += row.call.usage.usd?.[1] ?? 0.006;
        if (calls.length > 2 && calls.slice(-3).every((r) => r.call.outcome === 'error'))
          throw Error('Transport halted');
      }
      if ((i + 1) % 30 === 0 || i + 1 === packet.length)
        console.log(
          'Checked',
          i + 1,
          'requests',
          calls.length,
          'accepted',
          calls.filter((r) => r.candidate).length
        );
    }
    assert.equal(calls.length, total);
  } finally {
    fs.closeSync(fd);
  }
}
if (require.main === module)
  execute().catch((e) => {
    console.error('Check input integrity, limits or provider availability.', e.name);
    process.exitCode = 1;
  });
module.exports = { sha, requestHash, safelyBounded, verifyRecord, resolve };
