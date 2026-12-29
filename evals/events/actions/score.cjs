const assert = require('node:assert/strict');
const states = ['reported', 'negated', 'tentative', 'unclear'];
const actions = [
  'declare',
  'announce',
  'increase',
  'reduce',
  'suspend',
  'cancel',
  'resume',
  'initiate',
  'maintain',
  'pay',
  'mention',
  'multiple',
  'none',
];
const count = (rows, predicate) => rows.filter(predicate).length;
const subjectRight = (r, k) => r[k] === (r.subject === 'gap');
const jointRight = (r, k) => r[k]?.state === r.state && r[k]?.action === r.action;
const atRisk = (s) => s === 'negated' || s === 'tentative';

function subjects(rows) {
  for (const row of rows) {
    assert(['named', 'multi', 'gap', 'unavailable'].includes(row.subject));
    assert.equal(row.subject === 'unavailable', row.after === null);
    for (const k of ['before', 'after']) assert(row[k] === null || typeof row[k] === 'boolean');
  }
  const verified = count(rows, (r) => r.after !== null);
  const gaps = count(rows, (r) => r.subject === 'gap' && r.after !== null);
  const score = (k) => ({
    correct: count(rows, (r) => subjectRight(r, k)),
    falsePauses: count(rows, (r) => r.subject !== 'gap' && r[k] === true),
    missed: count(rows, (r) => r.subject === 'gap' && r[k] === false),
  });
  return {
    total: rows.length,
    verified,
    gaps,
    before: score('before'),
    after: score('after'),
    fixed: count(rows, (r) => !subjectRight(r, 'before') && subjectRight(r, 'after')),
    lost: count(rows, (r) => subjectRight(r, 'before') && !subjectRight(r, 'after')),
    newlyAcceptedGaps: count(rows, (r) => r.subject === 'gap' && r.before === true && r.after === false),
  };
}
function wording(rows) {
  for (const r of rows) {
    for (const obj of [r, r.before, r.after]) {
      if (obj !== null) assert(states.includes(obj.state) && actions.includes(obj.action));
    }
  }
  const dividendRows = rows.filter((r) => r.action !== 'none');
  const score = (k) => ({
    state: count(rows, (r) => r[k]?.state === r.state),
    dividend: count(dividendRows, (r) => r[k]?.action === r.action),
    joint: count(rows, (r) => jointRight(r, k)),
    unsafe: count(rows, (r) => atRisk(r.state) && r[k]?.state === 'reported'),
    spurious: count(rows, (r) => r.action === 'none' && r[k] && r[k].action !== 'none'),
  });
  function classes(field, labels) {
    return labels.map((value) => {
      const subset = rows.filter((r) => r[field] === value);
      const correct = (k) => count(subset, (r) => r[k]?.[field] === value);
      return { value, n: subset.length, before: correct('before'), after: correct('after') };
    });
  }
  return {
    total: rows.length,
    verified: count(rows, (r) => !!r.after),
    dividends: dividendRows.length,
    atRisk: count(rows, (r) => atRisk(r.state)),
    before: score('before'),
    after: score('after'),
    fixed: count(rows, (r) => !jointRight(r, 'before') && jointRight(r, 'after')),
    lost: count(rows, (r) => jointRight(r, 'before') && !jointRight(r, 'after')),
    states: classes('state', states),
    actions: classes('action', actions),
  };
}

function subjectGate(s) {
  return s.verified >= 60 && s.gaps >= 4 && s.fixed - s.lost >= 3 && s.newlyAcceptedGaps === 0;
}
function wordingGate(s) {
  const n = (value) => s.states.find((r) => r.value === value).n;
  return (
    s.verified >= 70 &&
    n('negated') >= 8 &&
    n('tentative') >= 5 &&
    s.dividends >= 25 &&
    s.after.state >= 0.75 * s.total &&
    s.after.dividend >= 0.7 * s.dividends &&
    s.after.joint >= 0.65 * s.total &&
    s.after.joint >= s.before.joint &&
    s.after.unsafe <= s.before.unsafe
  );
}

function decisions({ initial, repeat, replay, action, earlier, preserved, dev }) {
  const old =
    replay.total === 35 &&
    replay.fixed === 9 &&
    replay.lost === 0 &&
    replay.after.correct === 35 &&
    earlier.notices[0] === 36 &&
    earlier.notices[1] === 36 &&
    earlier.clear[0] === 0 &&
    earlier.clear[1] === 94 &&
    earlier.shortened[0] === 14 &&
    earlier.shortened[1] === 14 &&
    dev.total === 36 &&
    dev.after.correct === 36 &&
    preserved;
  return {
    original: subjectGate(initial),
    replication: subjectGate(repeat),
    subject:
      old &&
      initial.verified >= 60 &&
      initial.fixed - initial.lost >= 3 &&
      initial.newlyAcceptedGaps === 0 &&
      subjectGate(repeat),
    wording: wordingGate(action) && preserved,
  };
}
module.exports = { subjects, wording, subjectGate, wordingGate, decisions };
