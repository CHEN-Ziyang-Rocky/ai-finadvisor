const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createAssistantRouter } = require('../assistant/router');
const { createProvider } = require('../assistant/provider');
const { validateEventRisk, reviewEvents } = require('../assistant/eventRisk');
const {
  events,
  topics,
  planFor,
  symbols,
  otherSymbols,
  horizons,
  verifiedFiling,
} = require('../events/risk/match');
const body = { kind: 'event_risk', event_id: 'nvda-export', horizon: 5, mode: 'llm', consent: true };

test('every filing and horizon uses only earlier complete non-overlapping same-topic cases', () => {
  assert.equal(events.length, 168);
  assert.equal(new Set(events.map((x) => x.id)).size, events.length);
  assert.equal(new Set([...symbols, ...otherSymbols]).size, 503);
  for (const n of horizons) {
    let withHistory = 0;
    for (const row of events) {
      assert.ok(Object.hasOwn(topics, row.topic));
      assert.equal(new URL(row.url).origin, 'https://www.sec.gov');
      assert.equal(row.url.split('/').at(-2), row.id.replaceAll('-', ''));
      const plan = planFor(row.id, n);
      if (plan.history.length) withHistory++;
      assert.ok(plan.history.length <= 3);
      const episodes = new Set([row.episode ?? row.id]);
      const windows = [];
      for (const past of plan.history) {
        assert.equal(past.ticker, row.ticker);
        assert.equal(past.topic, row.topic);
        assert.ok(past.at.slice(0, 10) < plan.date);
        assert.ok(past.base && past.base < past.windows[n].end && past.windows[n].end < plan.date);
        for (const [start,end] of windows) {
          assert.ok(past.windows[n].end <= start || end <= past.base);
        }
        windows.push([past.base,past.windows[n].end]);
        assert.ok(!episodes.has(past.episode ?? past.id));
        episodes.add(past.episode ?? past.id);
      }
    }
    assert.equal(withHistory, 96);
  }
});
test('hypothetical query includes H20 but a dated H20 case never sees its own future', () => {
  const hypothetical = planFor('nvda-export', 1);
  const h20 = planFor('0001045810-25-000082', 1);
  assert.deepEqual(
    hypothetical.history.map((x) => x.at.slice(0, 10)),
    ['2025-04-15', '2023-10-17', '2022-08-31']
  );
  assert.deepEqual(h20.history, hypothetical.history.slice(1));
  assert.deepEqual(planFor('0001045810-26-000082', 1).history, []);
  assert.equal(planFor('0001045810-26-000082', 1).related[0].topic, 'ceo-return');
  const sec = { kind: 'sec', ticker: 'NVDA', url: h20.anchor.url };
  assert.equal(verifiedFiling(sec), h20.anchor);
  for (const override of [
    { ticker: 'AAPL' },
    { kind: 'news' },
    { url: sec.url + '?other' },
    { url: 'https://example.org/' + h20.anchor.id },
  ])
    assert.equal(verifiedFiling({ ...sec, ...override }), undefined);
});
test('anonymous runs, foreign inputs, ineligible events and invalid labels fail closed', async () => {
  for (const override of [
    { mode: 'workflow' },
    { kind: 'other' },
    { consent: false },
    { consent: 'true' },
    { holdings: [] },
    { question: 'hi' },
    { event_id: '0001045810-26-000082' },
    { event_id: '__proto__' },
    { horizon: 2 },
    { horizon: '5' },
  ])
    assert.throws(() => validateEventRisk({ ...body, ...override }), { status: 400 });
  for (const raw of [
    'bad',
    null,
    '{}',
    '[1,2,3]',
    '{"A":"similar","B":"mixed","D":"unclear"}',
    '{"A":"similar","B":"mixed","C":"call_tool"}',
    '{"A":"mixed","A":"similar","B":"mixed","C":"similar"}',
    '{"A":"similar","B":"mixed","C":"unclear","comment":"unverified"}',
  ])
    await assert.rejects(
      reviewEvents({ body, mark: () => {}, provider: { eventSignals: async () => raw } }),
      { status: 502 }
    );
});
async function harness(t, isDemo = false) {
  const app = express();
  app.use(express.json());
  const calls = [];
  app.use(
    createAssistantRouter({
      isDemo,
      getContext: async (_req, publicOnly) => {
        assert.equal(publicOnly, true);
        return { owner: 'private-test-owner' };
      },
      usageLedger: {
        recordCall: async (meta, send) => {
          assert.equal(meta.route, 'agent');
          assert.equal(meta.account, 'private-test-owner');
          return send();
        },
      },
      providerFactory: ({ recordCall }) =>
        createProvider({
          env: {
            FINANCE_AI_ENABLED: 'true',
            FINANCE_AI_PROVIDER: 'deepseek',
            FINANCE_AI_MODEL: 'deepseek-flash',
            FINANCE_AI_KEY: 'test-double',
          },
          recordCall,
          transport: {
            post: async (_, request) => {
              calls.push(request.messages);
              return {
                data: {
                  choices: [
                    {
                      message: {
                        role: 'assistant',
                        content: '{"A":"similar","B":"different_scope","C":"unclear"}',
                      },
                      finish_reason: 'stop',
                    },
                  ],
                  usage: { prompt_tokens: 87, completion_tokens: 14 },
                },
              };
            },
          },
        }),
    })
  );
  const server = app.listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  t.after(() => server.close());
  const submit = (payload) =>
    fetch('http://127.0.0.1:' + server.address().port + '/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  return { calls, submit };
}
test('review requires sign-in before account or model access', async (t) => {
  const { calls, submit } = await harness(t, true);
  assert.equal((await submit(body)).status, 403);
  assert.equal(calls.length, 0);
});
test('one metered model call, public summary fields only, and all labels bound to server citations', async (t) => {
  const { calls, submit } = await harness(t);
  assert.equal((await submit({ ...body, weights: [1] })).status, 400);
  const reply = await submit(body);
  const value = await reply.json();
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get('cache-control'), /no-store/);
  assert.equal(calls.length, 1);
  const payload = JSON.parse(calls[0][1].content);
  assert.deepEqual(Object.keys(payload).sort(), ['comparisons', 'issuer', 'reference', 'topic']);
  assert.deepEqual(Object.keys(payload.comparisons), ['A', 'B', 'C']);
  for (const r of [payload.reference, ...Object.values(payload.comparisons)])
    assert.deepEqual(Object.keys(r).sort(), ['date', 'summary']);
  assert.doesNotMatch(
    JSON.stringify(calls),
    /private-test-owner|windows|weights|event_id|accession|portfolio|priceSha256/
  );
  assert.deepEqual(
    value.reviews.map((x) => x.id),
    planFor(body.event_id, 5).history.map((x) => x.id)
  );
  assert.equal(value.telemetry.usage.calls, 1);
  assert.equal(value.telemetry.usage.input, 87);
  assert.ok(value.telemetry.events.some((x) => x.step === 'verify_evidence'));
  assert.doesNotMatch(JSON.stringify(value.telemetry), /NVDA|private-test-owner|H20/);
});
test('a model cannot remove a multi-subject disclosure warning in either direction', async () => {
  const { reviewedLabel } = require('../events/risk/match');
  const results = events.filter((x) => x.topic === 'earnings' && x.additional);
  assert.equal(results.length, 5);
  for (const r of results) {
    const plain = events.find((x) => x.ticker === r.ticker && x.topic === 'earnings' && !x.additional);
    assert.equal(reviewedLabel(plain, r, 'similar').basis, 'filing');
    assert.equal(reviewedLabel(r, plain, 'different_scope').assessment, 'mixed');
  }
  const answer = await reviewEvents({
    body: { ...body, event_id: '0001628280-26-066700' },
    mark: () => {},
    provider: {
      eventSignals: async () => JSON.stringify({ A: 'similar', B: 'similar', C: 'similar' }),
    },
  });
  assert.ok(answer.reviews.every((r) => r.assessment === 'mixed' && r.basis === 'filing'));
});
