// Reproduce the score without a provider or an SEC connection. Recheck.py
// separately reproduces the decisions against the exact source documents.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkLocks, classify, hash } = require('./record.cjs');
const { events } = require('../../../backend/events/risk/match');
// Preserve the shipped version of this particular study. The new language
// study compares its own rule against this same, frozen module.
const { needsSubject } = require('../../../backend/events/risk/subject');
const exhibits = require('../exhibits/run.cjs');
const development = require('./development.json');
const { candidates } = require('./manifest.json');
const judgments = require('./judgments.json');
const output = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/subjects.json');

function checkIssuers() {
  // A company may have several share classes or change its ticker.
  const cik = ({ url }) => {
    const match = /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/(\d+)\//.exec(url);
    assert(match, 'Expected SEC filing URL');
    return Number(match[1]);
  };
  const used = new Set(
    [
      ...events,
      ...require('../terms/fresh.json').sources,
      ...require('../similarity/review.json').sources,
      ...require('../exhibits/panel.json').sources,
      ...require('../terms/notes.json'),
      ...require('../terms/exclusions.json'),
      ...require('../terms/archive-exclusions.json'),
      ...require('../similarity/notes.json'),
      ...require('../similarity/excluded.json'),
    ].map(cik)
  );
  for (const source of [...development, ...judgments.map((j) => j.source)]) {
    const id = cik(source);
    if (source.cik) assert.equal(source.cik, id);
    assert(!used.has(id), 'Repeated SEC issuer ' + id);
    used.add(id);
  }
}

function rowsFromRecord() {
  checkLocks();
  checkIssuers();
  const raw = fs.readFileSync(path.join(__dirname, 'recorded.json'));
  assert.equal(hash(raw), '569ebe1f59b3a6827681d265edbc8b032c6156b2328e5cecb2b2324c4d9b72a8');
  const data = JSON.parse(raw);
  assert.equal(data.length, judgments.length);
  assert.equal(data.length, candidates.length);
  return judgments.map(({ source, subject, words, rationale }, i) => {
    const { id, name, before, after } = data[i];
    const { url, filed, items } = source;
    for (const [key, value] of Object.entries(candidates[i])) assert.equal(source[key], value);
    assert.equal(source.id, id);
    assert(url.includes('/' + id.replaceAll('-', '') + '/'));
    assert(Number.isInteger(words) && words >= 6 && words <= 120);
    assert(['named', 'gap', 'multi'].includes(subject));
    assert.equal(typeof before, 'boolean');
    assert.equal(typeof after, 'boolean');
    // Deliberately omit current symbols, source text and model inputs.
    return { id, name, filed, url, item: items.split(',')[0], words, subject, rationale, before, after };
  });
}

function stats(rows) {
  const isGap = (r) => r.subject === 'gap';
  const gaps = rows.filter(isGap).length;
  const clear = rows.length - gaps;
  const count = (key) => {
    const caught = rows.filter((r) => r[key] && isGap(r)).length;
    const falsePauses = rows.filter((r) => r[key] && !isGap(r)).length;
    return { caught, falsePauses, correct: clear - falsePauses + caught };
  };
  const wins = rows.filter((r) => r.before !== isGap(r) && r.after === isGap(r)).length;
  const losses = rows.filter((r) => r.before === isGap(r) && r.after !== isGap(r)).length;
  return { total: rows.length, clear, gaps, before: count('before'), after: count('after'), wins, losses };
}

// Constructed controls are diagnostics, never mixed into the filing counts.
const controls = [
  ['The company issued a press release.', true],
  ['The board approved certain changes.', true],
  ['Board materials.', true],
  ['Acquisition Corp. filed a release on Friday.', true],
  ['The press release says the board did not declare a dividend.', false],
  ['The issuer has not commenced a tender offer, according to its release.', false],
  ['Exhibit 99.1 covers a proposed debt offering and a buyback.', false],
  ['The release discusses a clinical trial and the appointment of a director.', false],
];

function eligible({ test, dev, earlier, controlsPassed, preserved }) {
  const improved = (group, minimum) =>
    group.after.caught === group.gaps &&
    group.losses === 0 &&
    group.before.falsePauses - group.after.falsePauses >= minimum;
  return (
    test.total === 35 &&
    test.clear >= 10 &&
    test.gaps >= 3 &&
    improved(test, 3) &&
    dev.total === 36 &&
    dev.gaps === 7 &&
    improved(dev, 1) &&
    earlier.notices[0] === 36 &&
    earlier.notices[1] === 36 &&
    earlier.clear[0] === 0 &&
    earlier.clear[1] === 94 &&
    earlier.shortened[0] >= 10 &&
    earlier.shortened[1] === 14 &&
    controlsPassed &&
    preserved
  );
}

async function build(write = false) {
  const rows = rowsFromRecord();
  const dev = stats(
    development.map(({ title, unresolved, multi }) => ({
      subject: unresolved ? 'gap' : multi ? 'multi' : 'named',
      ...classify({ title }),
    }))
  );
  // Includes exact payload digest checks and byte-level dashboard comparison.
  const previous = await exhibits.build(false);
  const result = {
    test: stats(rows),
    named: stats(rows.filter((r) => r.subject === 'named')),
    multi: stats(rows.filter((r) => r.subject === 'multi')),
    dev,
    previous: previous.earlier,
    earlier: exhibits.earlierChecks(needsSubject),
    controlsPassed: controls.every(([title, paused]) => needsSubject({ title }) === paused),
    plans: previous.live,
    preserved: previous.live === previous.unchanged && previous.rows.length === 54,
    rows,
  };
  assert(eligible(result), 'Subject check failed the pre-registered release criteria');
  const json = JSON.stringify(result) + '\n';
  if (write) fs.writeFileSync(output, json);
  else assert(fs.readFileSync(output, 'utf8') === json, 'Stale subject study dashboard');
  return result;
}

if (require.main === module) {
  assert(['--check', '--build'].includes(process.argv[2]));
  build(process.argv[2] === '--build')
    .then(({ test, dev, earlier, plans }) => console.log(JSON.stringify({ test, dev, earlier, plans })))
    .catch((e) => {
      console.error(e.message.slice(0, 280));
      process.exitCode = 1;
    });
}
module.exports = { build, eligible, stats };
