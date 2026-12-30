// Join only source material, never answer labels. Public documents stay in
// the local cache, while the repository holds provenance and request hashes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { sha, requestHash, safelyBounded, resolve, verifyRecord } = require('./measure.cjs');
const { events } = require('../../../backend/events/risk/catalog.json');
const { plain } = require('../../../backend/events/risk/semantics');

function inputs({ fresh, earlier, known }) {
  const packet = [],
    lock = [],
    sources = [];
  function add(id, cohort, text) {
    const d = resolve(text, null, cohort);
    const send = d.allowed && (cohort === 'fresh' || d.ask);
    packet.push({ id, cohort, text });
    lock.push({ id, cohort, sha: sha(text), digest: requestHash(text), send });
  }
  assert.deepEqual([fresh.length, earlier.length, known.length, events.length], [252, 292, 35, 168]);
  const previous = new Map(
    [...require('../actions/recorded.json').observations, ...require('../actions/confirmation-results.json')].map(
      (r) => [r.source.id, r.source]
    )
  );
  for (const { source, text } of fresh) {
    assert(!previous.has(source.id));
    if (text) assert.equal(sha(text), source.excerptSha256);
    else assert(source.unavailable);
    add(source.id, 'fresh', text);
    sources.push(source);
  }
  for (const { source, text } of earlier) {
    const old = previous.get(source.id);
    assert(old && old.bodySha256 === source.bodySha256);
    if (old.unavailable) assert(source.fallback);
    else assert.equal(old.excerptSha256, sha(text));
    add(source.id, 'earlier', text);
    if (source.fallback) sources.push(source);
  }
  const prior = new Map(
    require('../subjects/judgments.json').map((r) => [r.source.id, r.source.excerptSha256])
  );
  for (const { id, text } of known) {
    assert.equal(prior.get(id), sha(text));
    add(id, 'known', text);
  }
  for (const row of events)
    add(row.id, 'catalog', plain([row.title, row.additional].filter(Boolean).join(' ')));
  safelyBounded(packet, lock);
  return { packet, lock, sources };
}
function main() {
  const data = inputs(JSON.parse(fs.readFileSync(0, 'utf8')));
  const [mode, dest] = process.argv.slice(2);
  assert(['--bind', '--check', '--export'].includes(mode));
  for (const [name, value] of [
    ['inputs', data.lock],
    ['sources', data.sources],
  ]) {
    const f = path.join(__dirname, name + '.json'),
      s = JSON.stringify(value) + '\n';
    if (mode === '--bind') fs.writeFileSync(f, s, { flag: 'wx' });
    else assert.equal(sha(fs.readFileSync(f)), sha(s), 'Source or input mismatch: ' + name);
  }
  if (mode === '--check') {
    const records = require('./records.json');
    assert.equal(records.length, data.packet.length);
    records.forEach((r, i) => verifyRecord(r, data.packet[i], data.lock[i]));
    console.log('All request digests, local decisions, model references and fallbacks reproduced.');
  } else fs.writeFileSync(dest, JSON.stringify(data.packet), { flag: 'wx', mode: 0o600 });
}
if (require.main === module) main();
module.exports = { inputs };
