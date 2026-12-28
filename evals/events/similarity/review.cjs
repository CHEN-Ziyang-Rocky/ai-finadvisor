// Fixed, operator-only crossover experiment. No caller-supplied text, tools or credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { reviewEvidence } = require('../../../backend/assistant/eventRisk');
const { events, topics } = require('../../../backend/events/risk/match');
const labels = ['similar', 'different_scope', 'mixed', 'unclear'];
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const prompts = { v1: read('v1.txt').trim(), v2: read('v2.txt').trim() };
function experiment(fresh) {
  const source = fresh ? '../terms/fresh.json' : 'review.json';
  const raw = read(source);
  const corpus = hash(raw);
  assert.equal(
    corpus,
    fresh
      ? '571f9d4c75bed3b144a2e032800379b06cd9ad5caf80d709b3fbfa7fdc3499b2'
      : '3353e45455ba1a0447ff291f210c21f92d9c688a7abdb1638dbca6f82e976974'
  );
  const input = JSON.parse(raw);
  const digest = hash(JSON.stringify({ corpus, prompts }));
  const order = (i) => (i % 2 ? ['v2', 'v1'] : ['v1', 'v2']);
  const sources = new Map(input.sources.map((s) => [s.id, s]));
  function tasks() {
    assert.equal(sources.size, fresh ? 60 : 95);
    assert.equal(new Set(input.batches.map((x) => x.id)).size, fresh ? 20 : 28);
    const cases = new Set();
    const all = [];
    for (const [i, g] of input.batches.entries()) {
      const a = sources.get(g.id);
      assert.ok(a && (g.topic === null || Object.hasOwn(topics, g.topic)));
      const anchor = { ticker: a.ticker, at: a.at, title: a.title, topic: g.topic };
      assert.equal(g.pairs.length, 3);
      const history = g.pairs.map((p) => {
        const b = sources.get(p.id);
        assert(b && b.ticker === a.ticker && b.at.slice(0, 10) < a.at.slice(0, 10));
        assert(labels.includes(p.expected));
        assert.equal(p.expected === 'unclear', Boolean(p.gap));
        assert.equal(p.gap === 'shortened', Boolean(p.excerpt));
        cases.add(g.id + ':' + p.id);
        return { ticker: b.ticker, at: b.at, title: p.excerpt ?? b.title };
      });
      for (const version of order(i)) {
        all.push({ id: a.id, ids: g.pairs.map((p) => p.id), version, anchor, history });
      }
    }
    assert.equal(cases.size, fresh ? 60 : 84);
    assert.equal(new Set(input.sources.map((r) => r.ticker)).size, fresh ? 10 : 9);
    // The baseline cohort is immutable. A future catalogue may grow, so keep the
    // cohort pinned rather than excluding companies added after the experiment.
    const original = new Set(['AMZN', 'AAPL', 'TSLA', 'META', 'MSFT', 'GOOGL', 'GOOG', 'NVDA']);
    for (const r of input.sources) {
      assert(!original.has(r.ticker) && !events.some((x) => x.id === r.id));
      assert(r.url.startsWith('https://www.sec.gov/Archives/edgar/data/'));
    }
    return all;
  }
  const describe = (r) => ({ date: r.at.slice(0, 10), summary: r.title });
  function payload(t) {
    const p = {
      issuer: t.anchor.ticker,
      topic: topics[t.anchor.topic],
      reference: describe(t.anchor),
      comparisons: Object.fromEntries(t.history.map((r, i) => ['ABC'[i], describe(r)])),
    };
    return JSON.parse(JSON.stringify(p));
  }
  // Exercise the production serializer and strict label validator. Replace only the
  // instruction, inside the offline process, after checking the exact outbound data.
  async function classify(t, transport, mark) {
    const provider = {
      eventSignals(system, records) {
        assert(Object.values(prompts).includes(system));
        assert.deepEqual(JSON.parse(JSON.stringify(records)), payload(t));
        return transport.eventSignals(prompts[t.version], records);
      },
    };
    return reviewEvidence({ anchor: t.anchor, history: t.history, provider, mark });
  }
  function verify(run, list, partial = false) {
    assert.equal(run.digest, digest);
    assert.equal(run.provider, 'deepseek');
    assert(['deepseek-flash', 'deepseek-v4-flash'].includes(run.model));
    assert(Number.isFinite(Date.parse(run.checked)));
    assert(partial ? run.calls.length < list.length : run.calls.length === list.length);
    for (const [i, c] of run.calls.entries()) {
      const t = list[i];
      assert.equal(c.version, t.version);
      assert.equal(c.id, t.id);
      assert.deepEqual(c.ids, t.ids);
      assert.equal(c.payloadHash, hash(JSON.stringify(payload(t))));
      assert.equal(c.usage.calls, 1);
      assert(
        c.labels === null ||
          (Array.isArray(c.labels) && c.labels.length === 3 && c.labels.every((l) => labels.includes(l)))
      );
      for (const n of [
        c.duration_ms,
        c.usage.measured,
        c.usage.priced,
        c.usage.input,
        c.usage.output,
        c.usage.cached,
      ])
        assert(Number.isSafeInteger(n) && n >= 0);
      if (c.usage.priced)
        assert(
          c.usage.usd.length === 2 &&
            c.usage.usd.every((n) => Number.isFinite(n) && n >= 0) &&
            c.usage.usd[1] >= c.usage.usd[0]
        );
    }
  }
  async function preflight() {
    for (const t of tasks()) {
      let count = 0;
      const spy = {
        async eventSignals(system, p) {
          assert.equal(system, prompts[t.version]);
          assert.doesNotMatch(
            JSON.stringify(p),
            /expected|reason|[Ss]ha256|accession|unclear|different_scope|mixed|similar|exhibit-only|weights|windows|https:|shortened/
          );
          count++;
          return '{"A":"mixed","B":"unclear","C":"different_scope"}';
        },
      };
      assert.deepEqual(await classify(t, spy, () => {}), ['mixed', 'unclear', 'different_scope']);
      assert.equal(count, 1);
    }
  }
  async function execute() {
    await preflight();
    if (process.argv[2] === '--dry' && process.argv.length === 3)
      return console.log(tasks().length, 'offline payload checks passed');
    assert(process.argv[2] === '--live' && process.argv.length === 4);
    const dest = path.resolve(process.argv[3]);
    assert(
      !['recorded.json', '../terms/recorded.json'].some((file) => dest === path.resolve(__dirname, file))
    );
    const { createProvider } = require('../../../backend/assistant/provider');
    const { startRun } = require('../../../backend/assistant/observability');
    const list = tasks();
    const run = fs.existsSync(dest)
      ? JSON.parse(fs.readFileSync(dest, 'utf8'))
      : { digest, provider: 'deepseek', calls: [] };
    if (run.calls.length) verify(run, list, true);
    for (const t of list.slice(run.calls.length)) {
      const trace = startRun('agent');
      const transport = createProvider({ recordCall: trace.capture });
      assert(
        transport?.name === 'deepseek' && ['deepseek-flash', 'deepseek-v4-flash'].includes(transport.model)
      );
      if (run.model) assert.equal(run.model, transport.model);
      run.model = transport.model;
      let answer = null;
      try {
        answer = await classify(t, transport, trace.mark);
      } catch (error) {
        if (error.status !== 502) throw error;
      }
      const traceResult = trace.finish({ status: answer ? 'completed' : 'rejected' }, answer ? 200 : 502);
      assert.equal(traceResult.usage.calls, 1);
      run.calls.push({
        id: t.id,
        ids: t.ids,
        version: t.version,
        payloadHash: hash(JSON.stringify(payload(t))),
        labels: answer,
        duration_ms: traceResult.elapsed_ms,
        usage: traceResult.usage,
      });
      run.checked = new Date().toISOString();
      fs.writeFileSync(dest + '.tmp', JSON.stringify(run, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(dest + '.tmp', dest);
      if (run.calls.length % 14 === 0) console.log(run.calls.length, 'calls recorded');
      if (run.calls.length >= 2 && run.calls.slice(-2).every((c) => !c.labels))
        throw Error('Stopped after two failures');
    }
    verify(run, list);
    console.log('Completed paired test', run.calls.length);
  }
  return { verify, preflight, classify, tasks, sources, input, prompts, hash, labels, digest, execute };
}
const originalStudy = experiment(false);
if (require.main === module)
  originalStudy.execute().catch((e) => {
    console.error('Comparison check failed', e.name, Number.isInteger(e.status) ? e.status : 'verify inputs');
    process.exitCode = 1;
  });
module.exports = { ...originalStudy, naturalGaps: () => experiment(true) };
