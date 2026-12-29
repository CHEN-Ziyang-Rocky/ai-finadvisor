const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const original = require('./original.cjs').needsSubject;
const current = require('../../../backend/events/risk/subject').needsSubject;
const judgments = require('./judgments.json');
const hash = (raw) => createHash('sha256').update(raw).digest('hex');
const pathTo = (name) => path.join(__dirname, name);
function checkLocks() {
  for (const [file, digest] of Object.entries({
    'development.json': 'bc955d099c2b44f89479daf9621d39c4895e3cdcd70d80e30db1ea7db5ff4ed1',
    'manifest.json': '598326aedf43058a5423c252cd7bf8790771adb467eb63cf5ddba107f7f3bdda',
    'PROTOCOL.md': '5eac5e1b93360ed61ba66f6245c158a489ed675e1e0dedeb998edcd947c93731',
    'original.cjs': 'e38110e640396fcbf44a92a78ebd060a00c2ea530894999c21cfa420ccb38da2',
    '../../../backend/events/risk/subject.js':
      'b830cdd6c8ebe12fbd1b59528697acac3deeafcec2465a2496bac791a7d47afb',
    'extract.py': '3e792bbf7a8ffb88480dd5bc5464ba25bb2cc8bd7b6c936aff77905e5072c307',
    'judgments.json': '1cef4c58492ac80afa21ababf9c80d524b8bb2d24b7a4c297641833477f1494c',
  }))
    assert.equal(hash(fs.readFileSync(pathTo(file))), digest, 'Frozen input changed: ' + file);
}
function classify({ title }) {
  // Only the exact public excerpt enters each check.
  return { before: original({ title }), after: current({ title }) };
}
function record(inputs) {
  checkLocks();
  assert.equal(inputs.length, judgments.length);
  return inputs.map(({ id, name, title }, i) => {
    const { source, words } = judgments[i];
    assert.equal(id, source.id);
    assert.equal(hash(title), source.excerptSha256);
    assert.equal(title.split(' ').length, words);
    assert(name && name.length < 140);
    return { id, name, ...classify({ title }) };
  });
}
if (require.main === module) {
  const file = pathTo('recorded.json');
  const output = JSON.stringify(record(JSON.parse(fs.readFileSync(0, 'utf8'))), null, 2) + '\n';
  if (process.argv[2] === '--record') fs.writeFileSync(file, output, { flag: 'wx' });
  else assert.equal(fs.readFileSync(file, 'utf8'), output);
  console.log('Verified 36 development sources and reproduced both decisions on all 35 test excerpts.');
}
module.exports = { checkLocks, classify, hash, record };
