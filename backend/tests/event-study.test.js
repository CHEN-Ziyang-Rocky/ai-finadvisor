// Offline regressions. Importing the operator-only evaluator must not start a request.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inputs, parse } = require('../../evals/events/study/live.cjs');
const reports = require('../../evals/events/study/cases.json');
const later = require('../../evals/events/study/later.json');

test('the extraction model sees public table fragments only', () => {
  const [first, second] = inputs(reports.slice(0, 2));
  assert.deepEqual(Object.keys(first).sort(), ['id', 'period', 'table', 'ticker']);
  assert.equal(first.id, 0);
  assert.equal(second.id, 1);
  assert.deepEqual(first.table, reports[0].table);
});
test('recorded numbers still pass the evidence check on their respective rows', () => {
  for (const [data, run] of [
    [reports, require('../../evals/events/study/replay.json')],
    [later, require('../../evals/events/study/validation.json')],
  ]) {
    const rows = run.score.map(({ values }, id) => ({ id, revenue: values[0], income: values[1] }));
    assert.deepEqual(
      parse(JSON.stringify({ rows }), data),
      run.score.map((s) => s.values)
    );
  }
});
test('reject misalignment, extra fields and non-integers and withhold unsupported numbers', () => {
  const batch = reports.slice(0, 1);
  const row = { id: 0, revenue: 69632, income: 24108 };
  const answer = (rows) => parse(JSON.stringify({ rows }), batch);
  for (const rows of [
    [],
    [row, row],
    [{ ...row, id: 5 }],
    [{ ...row, additional: 'text' }],
    [{ ...row, income: 24.108 }],
    [{ ...row, revenue: '69632' }],
  ]) {
    assert.throws(() => answer(rows));
  }
  assert.deepEqual(answer([{ ...row, revenue: 24108 }]), [[null, 24108]]);
  assert.deepEqual(answer([{ ...row, revenue: 999999, income: null }]), [[null, null]]);
});
