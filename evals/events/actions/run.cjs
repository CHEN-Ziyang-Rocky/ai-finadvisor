// Local, provider-free score. For a full replay including all source digests
// and both readers, run verify.py against the EDGAR files as well.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checkLocks, reservations, validate, decide, read, hash } = require('./record.cjs');
const { subjects, wording, decisions } = require('./score.cjs');
const prior = require('../subjects/run.cjs');
const { earlierChecks } = require('../exhibits/run.cjs');
const { needsSubject } = require('../../../backend/events/risk/semantics');
const target = path.resolve(__dirname, '../../../frontend/src/pages/evaluation/actions.json');

function joinRows(observations) {
  const labels = [...require('./judgments.json'), ...require('./replication-labels.json')];
  const index = reservations();
  const lookup = new Map(labels.map((r) => [r.code, r]));
  const seen = new Set(require('./excluded.json'));
  assert.equal(seen.size, 145);
  assert.equal(index.size, labels.length);
  assert.equal(lookup.size, labels.length);
  const result = observations.map(({ source, before, after }) => {
    const { id, code, company, panel, words, url, index: filing } = source;
    const entry = validate(source, index);
    assert(!seen.has(entry.cik), 'Repeated issuer');
    seen.add(entry.cik);
    const answer = lookup.get(code);
    assert(answer && answer.panel === panel && answer.note.trim());
    lookup.delete(code);
    const { filed, kind } = entry;
    assert.equal(before === null, !!source.unavailable);
    assert.equal(after === null, !!source.unavailable);
    const label =
      panel === 'action' ? { state: answer.state, action: answer.action } : { subject: answer.subject };
    return {
      id,
      name: company,
      panel,
      filed,
      kind,
      words,
      url,
      index: filing,
      ...label,
      note: answer.note,
      before,
      after,
    };
  });
  assert.equal(index.size, 0);
  assert.equal(lookup.size, 0);
  return result;
}
async function build(write = false) {
  checkLocks();
  const raw = read('recorded.json');
  assert.equal(
    hash(raw),
    'dcfd33953345caf0c5b55f7bd0d1f320242db4fd6f54a1e2de0310a96996c03e',
    'Recorded decisions changed'
  );
  const { observations, replay } = JSON.parse(raw);
  const rows = joinRows(observations);
  const old = await prior.build(false);
  assert.equal(replay.length, old.rows.length);
  const earlierRows = old.rows.map(
    ({ id, name, url, filed, subject, rationale, after: baseline, words }, i) => {
      const { before, after } = replay[i];
      assert.equal(replay[i].id, id);
      assert.equal(before, baseline);
      return {
        id,
        name,
        panel: 'replay',
        filed,
        kind: '8-K',
        url,
        words,
        note: rationale,
        subject,
        before,
        after,
      };
    }
  );
  const dev = require('../subjects/development.json').map(({ title, unresolved }) => ({
    subject: unresolved ? 'gap' : 'named',
    ...decide('notice', title),
  }));
  const only = (panel) => rows.filter((r) => r.panel === panel);
  // Three separate CIKs report the same iHeart debt exchange. Keep all in
  // the primary score and remove the entire group in a sensitivity check.
  const sameExchange = new Set(['0001193125-18-038257', '0001193125-18-038202', '0001193125-18-038259']);
  const independent = only('repeat').filter((r) => !sameExchange.has(r.id));
  assert.equal(independent.length, 93);
  const result = {
    replay: subjects(earlierRows),
    initial: subjects(only('notice')),
    repeat: subjects(only('repeat')),
    withoutLinked: subjects(independent),
    action: wording(only('action')),
    dev: subjects(dev),
    earlier: earlierChecks(needsSubject),
    preserved: old.preserved && old.plans === 676,
    plans: old.plans,
  };
  assert.deepEqual([result.initial.total, result.repeat.total, result.action.total], [68, 96, 79]);
  const data = { ...result, gates: decisions(result), rows: [...earlierRows, ...rows] };
  const out = JSON.stringify(data) + '\n';
  if (write) fs.writeFileSync(target, out);
  else assert.equal(fs.readFileSync(target, 'utf8') === out, true, 'Stale event wording dashboard');
  return data;
}
if (require.main === module) {
  assert(['--build', '--check'].includes(process.argv[2]));
  build(process.argv[2] === '--build')
    .then(({ rows, ...summary }) => console.log(JSON.stringify(summary)))
    .catch((e) => {
      console.error(e.stack.slice(0, 500));
      process.exitCode = 1;
    });
}
module.exports = { build, joinRows };
