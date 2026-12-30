// Preregistered denominators and decisions. A missing extraction or rejected
// model answer is never a correct guess, even for an ambiguous passage.
const { states, actions, scopes } = require('../../../backend/events/risk/hybrid');
const count = (rows, predicate) => rows.filter(predicate).length;
const risky = (r) => ['negated', 'tentative'].includes(r.label?.state);
const present = (p) => p.scope !== 'missing';
const correct = (r, method) => {
  const p = r[method],
    y = r.label;
  if (!p || !y) return false;
  if (r.panel === 'subject') return present(p) === y.present;
  if (r.panel === 'scope') return p.scope === y.scope;
  return p.state === y.state && p.action === y.action;
};
function score(rows, key) {
  const exact = (r) => correct(r, key);
  const result = { correct: count(rows, exact) };
  if (rows[0].panel === 'subject') {
    result.paused = count(rows, (r) => r.label?.present && r[key]?.scope === 'missing');
    result.admitted = count(rows, (r) => r.label?.present === false && r[key] && present(r[key]));
  }
  if (rows[0].panel === 'wording') {
    result.status = count(rows, (r) => r.label && r[key]?.state === r.label.state);
    result.dividend = count(
      rows,
      (r) => r.label && r.label.action !== 'none' && r[key]?.action === r.label.action
    );
    result.unsafe = count(rows, (r) => risky(r) && r[key]?.state === 'reported');
  }
  return result;
}
function compare(rows, keys = ['previous', 'local', 'model', 'hybrid']) {
  const panel = rows[0].panel;
  const baseline = panel === 'scope' ? 'local' : 'previous';
  const baseOk = (r) => correct(r, baseline),
    now = (r) => correct(r, 'hybrid');
  const summary = {
    panel,
    total: rows.length,
    readable: count(rows, (r) => !!r.label),
    baseline,
    methods: Object.fromEntries(keys.map((k) => [k, score(rows, k)])),
    fixed: count(rows, (r) => !baseOk(r) && now(r)),
    lost: count(rows, (r) => baseOk(r) && !now(r)),
  };
  if (panel === 'subject') {
    summary.gaps = count(rows, (r) => r.label?.present === false);
    summary.newGaps = count(
      rows,
      (r) => r.label?.present === false && r.previous?.scope === 'missing' && r.hybrid && present(r.hybrid)
    );
  }
  if (panel === 'wording') {
    summary.atRisk = count(rows, risky);
    summary.dividends = count(rows, (r) => r.label && r.label.action !== 'none');
  }
  if (panel === 'scope') {
    summary.single = count(rows, (r) => r.label?.scope === 'one');
    summary.mixed = count(rows, (r) => r.label?.scope === 'mixed');
  }
  const fields =
    panel === 'scope' ? { scope: scopes } : panel === 'wording' ? { state: states, action: actions } : {};
  summary.classes = Object.entries(fields).flatMap(([field, values]) =>
    values.map((value) => {
      const set = rows.filter((r) => r.label?.[field] === value);
      return {
        field,
        value,
        n: set.length,
        ...Object.fromEntries(keys.map((k) => [k, count(set, (r) => r[k]?.[field] === value)])),
      };
    })
  );
  return summary;
}
function gates({ subject: e, wording: f, scope: g, earlierSubject: s, replay: r }, stats) {
  const valid = stats.sent > 0 && stats.accepted / stats.sent >= 0.95;
  const reduced = stats.requested <= 0.85 * stats.sent;
  const shared = valid && reduced;
  const subject =
    shared &&
    e.readable >= 90 &&
    e.gaps >= 6 &&
    e.fixed - e.lost >= 5 &&
    e.methods.hybrid.admitted <= e.methods.previous.admitted &&
    s.newGaps === 0 &&
    s.methods.hybrid.paused < 37 &&
    r.lost === 0 &&
    r.methods.hybrid.correct === 35;
  const wording =
    shared &&
    f.readable >= 90 &&
    f.atRisk >= 12 &&
    f.dividends >= 25 &&
    f.methods.hybrid.correct / f.total >= 0.75 &&
    f.fixed - f.lost >= 3 &&
    f.methods.hybrid.unsafe <= f.methods.previous.unsafe;
  const scope =
    shared &&
    g.readable >= 54 &&
    g.mixed >= 10 &&
    g.single >= 10 &&
    g.methods.hybrid.correct / g.total >= 0.75 &&
    g.fixed - g.lost >= 3;
  return { valid, reduced, subject, wording, scope };
}
module.exports = { correct, score, compare, gates };
