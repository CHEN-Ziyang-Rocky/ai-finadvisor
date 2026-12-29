// Offline by default. The only remote operation is an explicit, bounded, operator-run study.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { reviewEvidence, reviewWithEvidence } = require('../../../backend/assistant/eventRisk');
const { reviewIndices } = require('../../../backend/events/risk/evidence');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const corpus = read('panel.json');
const prompt = read('../similarity/v1.txt');
assert.equal(hash(corpus), '7e3b333215c892ecc34afb4bf03b30253fc3c591be28eb5a4d1606db38aab388');
assert.equal(hash(prompt), 'e2d285406ee9b436a4dbf7771b0f2a1c41a2c08ad486d14899463af2a504b3fa');
assert.equal(hash(read('PROTOCOL.md')), '0d35d8c95a85dacb9226f00c9977cc74e687167a53d8fa0a4554cef05026ea98');
const panel = JSON.parse(corpus);
const sources = new Map(panel.sources.map((r) => [r.id, r]));
const labels = ['similar', 'different_scope', 'mixed', 'unclear'];
const digest = hash(JSON.stringify([hash(corpus), hash(prompt), hash(read('PROTOCOL.md'))]));
function tasks() {
  const modes = ['primary', 'guarded', 'exhibit'];
  const tasks = [];
  const unique = new Map();
  const describe = (r) => ({ date: r.at.slice(0, 10), summary: r.title });
  for (const [i, batch] of panel.batches.entries()) {
    for (let n = 0; n < 3; n++) {
      const mode = modes[(i + n) % 3];
      const summary = (id) => {
        const r = sources.get(id);
        const title = mode === 'exhibit' && r.attachment ? r.attachment.summary : r.title;
        return { ticker: r.ticker, at: r.at, title };
      };
      const anchor = summary(batch.id);
      const history = batch.pairs.map((p) => summary(p.id));
      const indices = mode === 'primary' ? [0, 1, 2] : reviewIndices(anchor, history);
      const payload = {
        issuer: anchor.ticker,
        reference: describe(anchor),
        comparisons: Object.fromEntries(indices.map((idx, j) => ['ABC'[j], describe(history[idx])])),
      };
      const key = indices.length ? hash(JSON.stringify(payload)) : null;
      const t = { index: i, mode, anchor, history, indices, payload, key };
      tasks.push(t);
      if (key && !unique.has(key)) unique.set(key, t);
    }
  }
  assert.equal(tasks.length, 54);
  assert(unique.size <= 42);
  return { tasks, unique: [...unique.values()] };
}

async function classify(t, transport, mark) {
  const provider = {
    eventSignals(system, records) {
      assert.equal(system, prompt.trim());
      assert.deepEqual(JSON.parse(JSON.stringify(records)), t.payload);
      assert.doesNotMatch(
        JSON.stringify(records),
        /primary|complete|mixed|different_scope|unclear|similar|expected|sha256|reference_id|accession|https?:|weights|holdings|\d{10}-\d{2}-\d{6}/i
      );
      return transport.eventSignals(system, records);
    },
  };
  const opts = { anchor: t.anchor, history: t.history, provider, mark };
  if (t.mode === 'primary') return reviewEvidence(opts);
  const results = await reviewWithEvidence(opts);
  return t.indices.map((i) => results[i].assessment);
}
async function preflight() {
  for (const t of tasks().tasks) {
    let calls = 0;
    const spy = {
      async eventSignals() {
        calls++;
        return JSON.stringify(Object.fromEntries(t.indices.map((_, i) => ['ABC'[i], labels[i]])));
      },
    };
    assert.deepEqual(await classify(t, spy, () => {}), labels.slice(0, t.indices.length));
    assert.equal(calls, t.indices.length ? 1 : 0);
  }
}

function verify(run, list = tasks().unique) {
  assert.equal(run.digest, digest);
  assert.equal(run.provider, 'deepseek');
  assert(['deepseek-flash', 'deepseek-v4-flash'].includes(run.model));
  assert(Number.isFinite(Date.parse(run.checked)));
  assert.equal(run.calls.length, list.length);
  for (const [i, c] of run.calls.entries()) {
    const t = list[i];
    assert.equal(c.payloadHash, t.key);
    assert.equal(c.usage.calls, 1);
    assert(
      c.labels === null ||
        (Array.isArray(c.labels) &&
          c.labels.length === t.indices.length &&
          c.labels.every((l) => labels.includes(l)))
    );
    for (const n of [
      c.duration_ms,
      c.usage.measured,
      c.usage.priced,
      c.usage.input,
      c.usage.output,
      c.usage.cached,
    ]) {
      assert(Number.isSafeInteger(n) && n >= 0);
    }
    if (c.usage.priced)
      assert(
        c.usage.usd.length === 2 &&
          c.usage.usd.every((n) => Number.isFinite(n) && n >= 0) &&
          c.usage.usd[1] >= c.usage.usd[0]
      );
  }
}
async function execute() {
  await preflight();
  const { unique } = tasks();
  if (process.argv[2] === '--dry' && process.argv.length === 3)
    return console.log('Offline comparison check passed for', unique.length, 'unique public requests');
  assert(process.argv[2] === '--live' && process.argv.length === 4);
  const dest = path.resolve(process.argv[3]);
  assert.notEqual(dest, path.join(__dirname, 'recorded.json'));
  const { createProvider } = require('../../../backend/assistant/provider');
  const { startRun } = require('../../../backend/assistant/observability');
  const run = { provider: 'deepseek', digest, calls: [] };
  fs.writeFileSync(dest, JSON.stringify(run), { flag: 'wx', mode: 0o600 });
  for (const t of unique) {
    const trace = startRun('agent');
    const transport = createProvider({ recordCall: trace.capture });
    assert(
      transport?.name === 'deepseek' && ['deepseek-flash', 'deepseek-v4-flash'].includes(transport.model)
    );
    if (run.model) assert.equal(run.model, transport.model);
    run.model = transport.model;
    let result = null;
    try {
      result = await classify(t, transport, trace.mark);
    } catch (e) {
      if (e.status !== 502) throw e;
    }
    const measure = trace.finish({ status: result ? 'completed' : 'rejected' }, result ? 200 : 502);
    assert.equal(measure.usage.calls, 1);
    run.calls.push({
      payloadHash: t.key,
      labels: result,
      duration_ms: measure.elapsed_ms,
      usage: measure.usage,
    });
    run.checked = new Date().toISOString();
    fs.writeFileSync(dest + '.tmp', JSON.stringify(run, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(dest + '.tmp', dest);
    if (run.calls.length % 14 === 0) console.log(run.calls.length, 'calls recorded');
    if (run.calls.length >= 2 && run.calls.slice(-2).every((c) => !c.labels))
      throw Error('Stopped after two failures');
  }
  verify(run, unique);
  console.log('Completed comparisons', unique.length);
}
if (require.main === module)
  execute().catch((e) => {
    console.error('Comparison failed', e.name, Number.isInteger(e.status) ? e.status : 'verify inputs');
    process.exitCode = 1;
  });
module.exports = { tasks, verify, preflight, panel, sources, hash };
