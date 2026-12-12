const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const express = require('express');
const { createPortfolioRouter } = require('../services/portfolioRoutes');
const { createDemoRouter } = require('../demo/router');
const original = require('../demo/example.json').latest_run.report;

const oldId = original.calculation.calculation_id;
const newId = 'c'.repeat(64);
const draft = {stock_tickers: original.stock_tickers, method: 'minimum_variance'};
const save = {...draft, expected_calculation_id: newId, expected_base_id: oldId};
const review = {stock_tickers: ['MSFT'], reference_weights: {MSFT: 1}};

function fakeUpstream() {
    const calls = [];
    return { calls, async post(url, payload) {
        calls.push({url, payload});
        if (url.endsWith('portfolio/review')) return { data: { allocations: [1], stock_tickers: ['MSFT'] } };
        const data = structuredClone(original);
        data.calculation.calculation_id = newId;
        return { data };
    }};
}

async function client(t, router) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.user = { id: 'owner' }; next(); });
    app.use(router);
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => {
        router.demoStore?.onModuleDestroy();
        server.close();
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    let token;
    async function send(path, body) {
        const response = await fetch(base + path, {
            method: body ? 'POST' : 'GET',
            headers: {'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {}),
                ...(path === '/session' ? {'Idempotency-Key': randomBytes(32).toString('hex')} : {})},
            body: body && JSON.stringify(body),
        });
        return { status: response.status, data: await response.json() };
    }
    if (router.demoStore) token = (await send('/session', {})).data.token;
    return send;
}

function database(saved = oldId) {
    const events = [];
    return { events, getConnection: async () => ({
        beginTransaction: async () => events.push('begin'),
        query: async (sql, args) => {
            if (sql.startsWith('SELECT')) assert.deepEqual(args, ['owner']);
            if (sql.includes('FROM portfolio_runs')) {
                assert.match(sql, /ORDER BY id DESC LIMIT 1 FOR UPDATE/);
                events.push('base');
                return [saved ? [{ receipt: saved }] : []];
            }
            if (sql.includes('INSERT INTO portfolio_runs')) {
                const report = JSON.parse(args[1]);
                saved = report.calculation.calculation_id;
                assert.equal(args[0], 'owner');
                events.push('report');
            } else {
                events.push(sql.split(' ')[0]);
            }
        },
        commit: async () => events.push('commit'),
        rollback: async () => events.push('rollback'),
        release: () => events.push('release'),
    }) };
}

test('private review and preview are read only and keep encryption and identity fields out of the model', async t => {
    const pool = database(), upstream = fakeUpstream();
    const send = await client(t, createPortfolioRouter({pool, upstream, serviceUrl: 'http://engine'}));
    const metadata = { user_id: 'other', _security: {}, SessionKeyId: 'transport', iv: 'test', authTag: 'test', encryptedMessage: 'test' };
    assert.equal((await send('/portfolio/review', {...review,...metadata})).status, 200);
    assert.equal((await send('/allocate/preview', {...draft,...metadata})).status, 200);
    assert.deepEqual(upstream.calls, [
        { url: 'http://engine/portfolio/review', payload: review },
        { url: 'http://engine/allocate', payload: draft },
    ]);
    assert.deepEqual(pool.events, []);
    assert.equal((await send('/allocate/preview', save)).status, 400);
    assert.equal((await send('/portfolio/review', draft)).status, 400);
    assert.equal((await send('/allocate', {...draft, expected_calculation_id: newId})).status, 400);
    assert.equal((await send('/allocate', {...save, expected_base_id: ''})).status, 400);
    assert.equal(upstream.calls.length, 2);
});

test('save reruns only original inputs and refuses outdated preview or base before replacing holdings', async t => {
    const pool = database(), upstream = fakeUpstream();
    const send = await client(t, createPortfolioRouter({pool, upstream, serviceUrl: 'http://engine'}));
    assert.equal((await send('/allocate', {...save, expected_calculation_id: oldId})).status, 409);
    assert.deepEqual(pool.events, []);
    assert.equal((await send('/allocate', {...save, expected_base_id: null})).status, 409);
    assert.deepEqual(pool.events, ['begin', 'SELECT', 'base', 'rollback', 'release']);
    pool.events.length = 0;
    assert.equal((await send('/allocate', {...save, user_id: 'other'})).status, 200);
    assert.deepEqual(pool.events.slice(0,4), ['begin', 'SELECT', 'base', 'DELETE']);
    assert.deepEqual(pool.events.slice(-3), ['report', 'commit', 'release']);
    pool.events.length = 0;
    assert.equal((await send('/allocate', save)).status, 409);
    assert.deepEqual(pool.events, ['begin', 'SELECT', 'base', 'rollback', 'release']);
    for (const { payload } of upstream.calls) assert.deepEqual(payload, draft);
});

test('an explicit empty base allows the first save, old payloads remain compatible', async t => {
    const pool = database(null), upstream = fakeUpstream();
    const send = await client(t, createPortfolioRouter({pool, upstream, serviceUrl:'http://engine'}));
    assert.equal((await send('/allocate', {...save, expected_base_id: null})).status, 200);
    assert.equal((await send('/allocate', draft)).status, 200);
    assert.equal(pool.events.filter(step => step === 'commit').length, 2);
});

test('demo previews, reviews and conflicts leave history, current allocation and simulation intact', async t => {
    const upstream = fakeUpstream();
    const send = await client(t, createDemoRouter({ upstream }));
    const before = (await send('/overview')).data;
    const simulation = (await send('/simulation')).data;
    const reports = (await send('/assistant/reports')).data;
    assert.equal((await send('/portfolio/review', review)).status, 200);
    assert.equal((await send('/portfolio/review', {...review, user_id: 'other'})).status, 400);
    assert.equal((await send('/allocate/preview', {...draft, stock_tickers: [...draft.stock_tickers, 'EXTRA']})).status, 400);
    assert.equal((await send('/allocate/preview', draft)).data.calculation.calculation_id, newId);
    assert.equal((await send('/allocate', {...save, expected_base_id: null})).status, 409);
    assert.equal((await send('/allocate', {...save, expected_calculation_id: oldId})).status, 409);
    assert.deepEqual((await send('/overview')).data, before);
    assert.deepEqual((await send('/simulation')).data, simulation);
    assert.deepEqual((await send('/assistant/reports')).data, reports);
    assert.equal((await send('/allocate', save)).status, 200);
    assert.equal((await send('/overview')).data.latest_run.report.calculation.calculation_id, newId);
    assert.equal((await send('/simulation')).data.result, null);
    assert.equal((await send('/assistant/reports')).data.reports.length, reports.reports.length + 1);
    assert.match(upstream.calls[0].url, /\/demo\/portfolio\/review$/);
    assert.deepEqual(upstream.calls.at(-1).payload, draft);
});
