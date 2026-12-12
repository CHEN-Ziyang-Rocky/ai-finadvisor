// Integration test for an empty, disposable database on a socket-only test server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const mysql = createRequire(path.resolve(__dirname, '../../backend/package.json'))('mysql2/promise');
const { replaceAllocations } = require('../../backend/services/allocationService');
const socketPath = process.env.FIN_ASSISTANT_TEST_MYSQL_SOCKET;

test('concurrent saves can replace a given portfolio version only once', {skip: !socketPath}, async () => {
    const db = mysql.createPool({socketPath, user: 'root', database: 'finadvisor_versions_test'});
    try {
        await db.query('CREATE TABLE users(id INT PRIMARY KEY)');
        await db.query('CREATE TABLE allocations(id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id INT, asset VARCHAR(10), allocation DOUBLE)');
        await db.query('CREATE TABLE portfolio_runs(id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id INT, report JSON)');
        await db.query('INSERT INTO users VALUES(1)');
        const save = (id, base, weight) => replaceAllocations(db, 1, ['AAPL','MSFT'], [weight, 1-weight],
            {calculation:{calculation_id:id.repeat(64)}}, base);
        await save('a', null, 0.6);
        const versions = ['b','c','d','e'];
        const outcomes = await Promise.allSettled(versions.map((id,i) => save(id, 'a'.repeat(64), (i+1)/10)));
        assert.equal(outcomes.filter(o => o.status === 'fulfilled').length, 1);
        assert.equal(outcomes.filter(o => o.reason?.status === 409).length, 3);
        const winner = outcomes.findIndex(o => o.status === 'fulfilled');
        const [rows] = await db.query('SELECT report FROM portfolio_runs ORDER BY id');
        assert.equal(rows.length, 2);
        assert.equal(rows[1].report.calculation.calculation_id, versions[winner].repeat(64));
        const [holdings] = await db.query('SELECT asset, allocation FROM allocations ORDER BY id');
        assert.deepEqual(holdings.map(h => h.asset), ['AAPL','MSFT']);
        assert.equal(holdings[0].allocation, (winner+1)/10);
        assert.equal(holdings[0].allocation + holdings[1].allocation, 1);
    } finally {
        await db.end();
    }
});
