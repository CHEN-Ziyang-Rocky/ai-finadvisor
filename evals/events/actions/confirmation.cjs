// The first reader missed its status gate. D is a separate, issuer-disjoint
// evaluation with the same excerpts for all three readers.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checkLocks, read, hash, reservations, validate, decide } = require('./record.cjs');
const { wording, wordingGate } = require('./score.cjs');
const { readStatement } = require('../../../backend/events/risk/statement');
const file = path.join(__dirname, 'confirmation-results.json');
const dashboard = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/confirmation.json');

function reserved() {
  checkLocks();
  for (const [name, digest] of Object.entries(require('./confirmation-locks.json')))
    assert.equal(hash(read(name)), digest, 'Changed confirmation input ' + name);
  const earlier = reservations();
  const ciks = new Set([...require('./excluded.json'), ...Array.from(earlier.values(), (r) => r.cik)]);
  assert.equal(ciks.size, 388);
  const index = new Map();
  for (const r of Object.values(require('./confirmation.json').panels).flat()) {
    assert(!earlier.has(r.id) && !index.has(r.id) && !ciks.has(r.cik));
    index.set(r.id, { ...r, panel: 'confirm' });
    ciks.add(r.cik);
  }
  assert.equal(index.size, 128);
  return index;
}
function record(inputs) {
  const index = reserved();
  const rows = inputs.map(({ source, text }) => {
    validate(source, index);
    assert.equal(hash(text), source.excerptSha256);
    assert.equal(text.trim().split(/\s+/).length, source.words);
    const { before, after } = decide('action', text);
    return { source, before, first: after, after: readStatement(text) };
  });
  assert.equal(index.size, 0);
  return rows;
}
function eligible(s, first) {
  return (
    s.total === 128 &&
    s.verified >= 115 &&
    wordingGate(s) &&
    s.after.state >= first.after.state &&
    s.after.joint >= first.after.joint
  );
}
function score(rows) {
  const test = wording(rows);
  const first = wording(rows.map((r) => ({ ...r, after: r.first })));
  return { test, first, passed: eligible(test, first) };
}
function build(write = false) {
  const index = reserved();
  const raw = fs.readFileSync(file);
  assert.equal(
    hash(raw),
    '1439e986887e1b903a9ed68080d0e84d814c45b4dc4e4200c984cbfb5052a69a',
    'Changed confirmation record'
  );
  const labels = new Map(require('./confirmation-labels.json').map((r) => [r.code, r]));
  assert.equal(labels.size, 128);
  const seen = new Set();
  const rows = JSON.parse(raw).map(({ source, before, first, after }) => {
    const { id, code, company, excerptSha256, panel, url, index: listing, words } = source;
    const { kind, filed } = validate(source, index);
    const answer = labels.get(code);
    labels.delete(code);
    assert(answer?.panel === panel && answer.note.trim());
    const { state, action, note } = answer;
    const duplicate = seen.has(excerptSha256);
    seen.add(excerptSha256);
    return {
      id,
      name: company,
      panel,
      filed,
      kind,
      words,
      url,
      index: listing,
      state,
      action,
      note,
      before,
      first,
      after,
      duplicate,
    };
  });
  assert.equal(index.size, 0);
  assert.equal(labels.size, 0);
  const data = { ...score(rows), unique: score(rows.filter((r) => !r.duplicate)), rows };
  const out = JSON.stringify(data) + '\n';
  if (write) fs.writeFileSync(dashboard, out);
  else assert(fs.readFileSync(dashboard, 'utf8') === out, 'Stale wording confirmation dashboard');
  return data;
}
if (require.main === module) {
  const arg = process.argv[2];
  if (['--record', '--verify'].includes(arg)) {
    const inputs = JSON.parse(fs.readFileSync(0, 'utf8'));
    const json = JSON.stringify(record(inputs), null, 2) + '\n';
    if (arg === '--record') fs.writeFileSync(file, json, { flag: 'wx' });
    else assert(fs.readFileSync(file, 'utf8') === json, 'The SEC text or predictions changed.');
    console.log('Matched the 128 additional documents, input digests and all three readings.');
  } else {
    assert(['--build', '--check'].includes(arg));
    const { test, first, unique, passed } = build(arg === '--build');
    console.log(
      JSON.stringify({
        test,
        original: first.after,
        unique: {
          n: unique.test.total,
          ref: unique.test.before,
          first: unique.first.after,
          after: unique.test.after,
        },
        passed,
      })
    );
  }
}
module.exports = { reserved, record, score, build, eligible };
