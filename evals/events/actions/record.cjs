/* Re-evaluate the frozen inputs with the exact same readers. The input pipe
   contains public text, the checked-in recording only decisions and hashes. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { hash, checkLocks: priorLocks } = require('../subjects/record.cjs');
const previous = require('../../../backend/events/risk/subject');
const candidate = require('../../../backend/events/risk/semantics');
const file = (name) => path.join(__dirname, name);
const read = (name) => fs.readFileSync(file(name));

function checkLocks() {
  priorLocks();
  for (const [name, expected] of Object.entries(require('./locks.json')))
    assert.equal(hash(read(name)), expected, 'Changed frozen input ' + name);
}

function reservations() {
  const index = new Map();
  const seen = new Set();
  const add = (r, panel) => {
    assert(!index.has(r.id) && !seen.has(r.cik));
    assert.match(r.id, /^\d{10}-\d{2}-\d{6}$/);
    assert.match(r.document, /^[\w-][\w.-]*\.html?$/);
    assert(Number.isSafeInteger(r.cik) && r.cik > 0);
    index.set(r.id, { ...r, panel });
    seen.add(r.cik);
  };
  for (const [group, rows] of Object.entries(require('./manifest.json'))) {
    const panel = ['plural', 'other', 'unclear'].includes(group) ? 'notice' : 'action';
    rows.forEach((r) => add(r, panel));
  }
  for (const rows of Object.values(require('./replication.json').panels))
    rows.forEach((r) => add(r, 'repeat'));
  assert.equal(index.size, 243);
  return index;
}

function validate(source, index) {
  const { id, code, panel, company, bodySha256, words, excerptSha256 } = source;
  const item = index.get(id);
  assert(item && panel === item.panel);
  assert.equal(code, hash('finadvisor-actions-v1|' + id).slice(0, 12));
  const root = 'https://www.sec.gov/Archives/edgar/data/' + item.cik + '/' + id.replaceAll('-', '') + '/';
  assert.equal(source.index, root + id + '-index.htm');
  assert.equal(source.url, root + item.document);
  assert(typeof company === 'string' && company.length > 0 && company.length <= 160);
  assert.match(bodySha256, /^[0-9a-f]{64}$/);
  if (source.unavailable) {
    assert(!words && !excerptSha256);
  } else {
    assert.match(excerptSha256, /^[0-9a-f]{64}$/);
    assert(Number.isInteger(words) && words > 0 && words <= 120);
  }
  index.delete(id);
  return item;
}

function decide(panel, text) {
  if (!text) return { before: null, after: null };
  if (panel === 'action') return { before: candidate.firstCue(text), after: candidate.readAction(text) };
  const row = { title: text };
  return { before: previous.needsSubject(row), after: candidate.needsSubject(row) };
}

function record({ inputs, old }) {
  checkLocks();
  const index = reservations();
  const observations = inputs.map(({ source, text }) => {
    validate(source, index);
    assert.equal(typeof text, 'string');
    if (source.unavailable) assert.equal(text, '');
    else {
      assert.equal(hash(text), source.excerptSha256);
      assert.equal(text.trim().split(/\s+/).length, source.words);
    }
    // An issuer, source category or answer is never supplied to the parser.
    return { source, ...decide(source.panel, text) };
  });
  assert.equal(index.size, 0);
  const earlier = require('../subjects/judgments.json');
  assert.equal(old.length, earlier.length);
  const replay = old.map(({ id, text }, i) => {
    assert.equal(earlier[i].source.id, id);
    assert.equal(hash(text), earlier[i].source.excerptSha256);
    return { id, ...decide('notice', text) };
  });
  return { replay, observations };
}

if (require.main === module) {
  assert(['--record', '--check'].includes(process.argv[2]));
  const data = record(JSON.parse(fs.readFileSync(0, 'utf8')));
  const output = JSON.stringify(data, null, 2) + '\n';
  if (process.argv[2] === '--record') fs.writeFileSync(file('recorded.json'), output, { flag: 'wx' });
  else assert(read('recorded.json').toString() === output, 'The recorded source or decision changed.');
  console.log('Matched 35 earlier excerpts and ' + data.observations.length + ' new SEC records.');
}
module.exports = { checkLocks, reservations, validate, decide, record, read, hash };
