const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { priorHistory } = require('./recency.cjs');
const {
  events,
  anchorFor,
  horizons,
  selectHistory,
  currenciesFor,
} = require('../../../backend/events/risk/match');
const development = require('../continuous/pairs.json');
const cases = require('./notes.json');
const rejected = require('./excluded.json');
const facts = require('./extracted.json');
const verification = require('./verification.json');
const original = new Set(events.flatMap((x) => [x.id, x.ticker]));
const start = '2024-03-01';
// The archived comparison must keep using the original currency/date order.
function planFor(id, horizon) {
  return selectHistory(anchorFor(id), horizon, events, undefined, undefined, {}, 'currency');
}
const ids = (rows) => rows.map((x) => x.id);
const external = new Map(cases.map((row) => [row.id, row]));
const round = (n) => Number(n.toFixed(6));
const freeze = {
  'notes.json': '3c9467d2a47a23a15cc2e89a1d39b94aaa71638064f3da709abf052d74efd12d',
  'excluded.json': '25ea01f88866873ef6806828f7bef261fb7574cad55891780db7bd2ba142ae58',
};
function audit() {
  for (const [file, expected] of Object.entries(freeze)) {
    assert.equal(
      createHash('sha256')
        .update(fs.readFileSync(path.join(__dirname, file)))
        .digest('hex'),
      expected
    );
  }
  const all = cases.concat(rejected);
  assert.equal(all.length, 335);
  assert.equal(new Set(ids(all)).size, 335);
  assert.equal(new Set(all.map((x) => x.ticker)).size, 19);
  for (const x of all) {
    assert(!original.has(x.id) && !original.has(x.ticker));
    assert.match(x.url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\w.-]+\.html?$/);
    assert(x.url.split('/').at(-2) === x.id.replaceAll('-', ''));
    assert.match(x.bodySha256, /^[0-9a-f]{64}$/);
  }
  assert.deepEqual(Object.keys(facts).sort(), ids(cases).sort());
  for (const r of cases) {
    assert(r.base < r.end && r.base <= r.at.slice(0, 10));
    if (r.episode) assert.equal(external.get(r.episode).ticker, r.ticker);
    assert.deepEqual(facts[r.id], [...new Set(facts[r.id])].sort());
    assert(facts[r.id].every((c) => /^[A-Z]{3}$/.test(c)));
  }
  assert.equal(verification.productionNotes, events.filter((x) => x.topic === 'notes').length);
  assert.equal(
    verification.externalDocuments,
    new Set([...ids(all), ...ids(require('./review.json').sources)]).size
  );
}
function asCandidate(r) {
  // No filing text, labels, rate type, return, risk or held-out expectation
  // can reach the selector from this input.
  return {
    id: r.id,
    ticker: r.ticker,
    topic: 'notes',
    at: r.at,
    base: r.base,
    episode: r.episode,
    windows: { 5: { end: r.end } },
  };
}
function validPool(anchor, r) {
  return (
    r.id !== anchor.id &&
    r.ticker === anchor.ticker &&
    r.at.slice(0, 10) < anchor.at.slice(0, 10) &&
    r.windows[5].end < anchor.at.slice(0, 10) &&
    (!r.episode || r.episode !== anchor.episode)
  );
}
function reference(a, b, strict) {
  const x = external.get(a.id),
    y = external.get(b.id);
  return (
    x.family === y.family &&
    x.reference.currencies.join(',') === y.reference.currencies.join(',') &&
    (!strict || x.reference.floating === y.reference.floating)
  );
}
function validateSelection(anchor, pool, rows) {
  assert(rows.length <= 3);
  assert.equal(new Set(rows.map((x) => x.episode || x.id)).size, rows.length);
  for (const r of rows) {
    assert(pool.includes(r) && validPool(anchor, r));
    assert(rows.every((b) => b === r || b.base >= r.windows[5].end || b.windows[5].end <= r.base));
  }
}
function summarize(rows, strict = false) {
  const key = strict ? 'stricter' : 'relevant';
  const eligible = rows.filter((r) => r[key].length);
  const rank = (q, mode) => q[mode].findIndex((id) => q[key].includes(id)) + 1;
  const score = (mode) => {
    const ranks = eligible.map((r) => rank(r, mode));
    return {
      hit1: ranks.filter((n) => n === 1).length,
      hit3: ranks.filter(Boolean).length,
      mrr3: ranks.length ? round(ranks.reduce((s, n) => s + (n ? 1 / n : 0), 0) / ranks.length) : null,
      slots: rows.reduce((s, r) => s + r[mode].length, 0),
      relevantSlots: rows.reduce((s, r) => s + r[mode].filter((id) => r[key].includes(id)).length, 0),
    };
  };
  const changes = (m, n) => eligible.filter((r) => rank(r, m) > 0 && !rank(r, n)).map((r) => r.id);
  return {
    queries: rows.length,
    eligible: eligible.length,
    noHistory: rows.filter((r) => !r.pool).length,
    noPositive: rows.length - eligible.length,
    before: score('before'),
    after: score('after'),
    gained: changes('after', 'before'),
    lost: changes('before', 'after'),
  };
}
function screen(extended) {
  const list = cases
    .filter((r) => extended || r.filed >= start)
    .map(asCandidate)
    .sort((a, b) => b.at.localeCompare(a.at));
  const rows = list
    .filter((x) => external.get(x.id).filed >= start)
    .map((a) => {
      const pool = list.filter((b) => validPool(a, b));
      const before = priorHistory(a, 5, list);
      const after = selectHistory(a, 5, list, {}, facts, {}, 'currency').history;
      validateSelection(a, pool, before);
      validateSelection(a, pool, after);
      return {
        id: a.id,
        pool: pool.length,
        before: ids(before),
        after: ids(after),
        relevant: ids(pool.filter((b) => reference(a, b, false))),
        stricter: ids(pool.filter((b) => reference(a, b, true))),
      };
    });
  assert.equal(rows.length, 49);
  const primary = summarize(rows);
  const strict = summarize(rows, true);
  assert(primary.after.hit3 >= primary.before.hit3);
  return { primary, strict, rows };
}
function regression() {
  const outcomes = [];
  let checked = 0;
  for (const n of horizons) {
    for (const r of events) {
      const previous = priorHistory(r, n, events);
      const current = planFor(r.id, n).history;
      if (r.topic !== 'notes') {
        assert.deepEqual(ids(previous), ids(current));
        checked++;
      }
    }
    const pairs = development.flatMap((q) => {
      const a = anchorFor(q.id);
      const before = ids(priorHistory(a, n, events));
      const after = ids(planFor(a.id, n).history);
      return q.pairs.map((p) => ({
        id: q.id,
        past: p.id,
        expected: p.expected,
        before: before.includes(p.id),
        after: after.includes(p.id),
      }));
    });
    const positives = pairs.filter((p) => p.expected === 'similar');
    const changed = positives.filter((p) => p.after !== p.before);
    const recovered = changed.filter((p) => p.after).map(({ id, past }) => ({ id, past }));
    const lost = changed.filter((p) => p.before);
    const totals = (key) => ({
      included: pairs.filter((p) => p[key]).length,
      found: positives.filter((p) => p[key]).length,
    });
    outcomes.push({
      sessions: n,
      tested: pairs.length,
      positives: positives.length,
      before: totals('before'),
      after: totals('after'),
      recovered,
      lost,
    });
  }
  const result = outcomes.find((x) => x.sessions === 5);
  assert.equal(result.before.found, 26);
  assert.equal(result.after.found, 28);
  assert.equal(result.lost.length, 0);
  assert.equal(result.recovered.length, 2);
  const examples = result.recovered.map(({ id, past }) => {
    const a = anchorFor(id);
    const b = anchorFor(past);
    const currencies = currenciesFor(a);
    assert.deepEqual(currencies, currenciesFor(b));
    assert(horizons.every((n) => planFor(id, n).history[0]?.id === past));
    return {
      id,
      past,
      ticker: a.ticker,
      date: a.at.slice(0, 10),
      pastDate: b.at.slice(0, 10),
      currencies,
      url: a.url,
      pastUrl: b.url,
      before: ids(priorHistory(a, 5, events)),
      after: ids(planFor(id, 5).history),
    };
  });
  return { checked, examples, outcomes };
}
function report() {
  audit();
  const extracted = cases.filter((r) => facts[r.id].join(',') === r.reference.currencies.join(',')).length;
  const sources = Object.fromEntries(
    cases.map(({ id, at, ticker, url, reference, base, end, episode }) => [
      id,
      {
        at: at.slice(0, 10),
        ticker,
        url,
        currencies: facts[id],
        floating: reference.floating,
        base,
        end,
        episode,
      },
    ])
  );
  return {
    verification,
    extracted,
    sources,
    regression: regression(),
    bounded: screen(false),
    extended: screen(true),
  };
}
module.exports = { report, screen, summarize, regression, asCandidate, validPool, validateSelection };
