// Create a shareable offline packet. It has no key, predictions, pair groups,
// issuer-level scores, or server submission path. Never read a returned file as code.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { input, labels, hash } = require('./review.cjs');
const { topics } = require('../../../backend/events/risk/match');
function createReview(dataset, edition) {
  const sources = new Map(dataset.sources.map((d) => [d.id, d]));
  function entries() {
    return dataset.batches
      .flatMap((a) =>
        a.pairs.map((b) => ({
          code: hash([edition, a.id, b.id].join('|')).slice(0, 12),
          anchor: a.id,
          earlier: b.id,
          topic: topics[a.topic] || null,
          expected: b.expected,
        }))
      )
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  }
  function packet() {
    const document = (id) => {
      const { ticker, at, title, url, supplement } = sources.get(id);
      assert.match(url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\w.-]+\.html?$/);
      if (supplement) {
        const prefix = url.slice(0, url.lastIndexOf('/') + 1);
        assert(supplement.startsWith(prefix) && supplement !== url);
        assert.match(supplement.slice(prefix.length), /^[\w.-]+\.html?$/);
      }
      return { ticker, date: at.slice(0, 10), summary: title, url, ...(supplement ? { supplement } : {}) };
    };
    return entries().map((r) => ({
      code: r.code,
      topic: r.topic,
      reference: document(r.anchor),
      earlier: document(r.earlier),
    }));
  }
  function render() {
    const raw = JSON.stringify({ edition, rows: packet(), labels }).replaceAll('<', '\\u003c');
    return fs.readFileSync(path.join(__dirname, 'blind.html'), 'utf8').replace('/*PACKET*/', () => raw);
  }
  function compare(submission) {
    const rows = entries();
    assert(submission && submission.edition === edition, 'Wrong review sheet');
    assert(
      Array.isArray(submission.answers) && submission.answers.length === rows.length,
      'Complete all pairs'
    );
    const decisions = new Map();
    for (const a of submission.answers) {
      assert(a && typeof a.code === 'string' && labels.includes(a.label), 'Invalid response');
      assert(!decisions.has(a.code), 'Repeated response');
      decisions.set(a.code, a.label);
    }
    const disagreements = [];
    const table = Object.fromEntries(
      labels.map((label) => [label, Object.fromEntries(labels.map((l) => [l, 0]))])
    );
    for (const r of rows) {
      assert(decisions.has(r.code), 'Missing response');
      const submitted = decisions.get(r.code);
      table[r.expected][submitted]++;
      if (submitted !== r.expected)
        disagreements.push({
          code: r.code,
          reference: r.anchor,
          earlier: r.earlier,
          project: r.expected,
          submitted,
        });
    }
    const total = rows.length;
    const agree = total - disagreements.length;
    const coincidence =
      labels.reduce(
        (s, k) =>
          s + labels.reduce((v, l) => v + table[k][l], 0) * labels.reduce((v, l) => v + table[l][k], 0),
        0
      ) /
      (total * total);
    return {
      edition,
      total,
      agree,
      kappa:
        coincidence === 1 ? null : Number(((agree / total - coincidence) / (1 - coincidence)).toFixed(4)),
      table,
      disagreements,
    };
  }
  return { packet, compare, render, edition };
}
const original = createReview(input, 'public-summaries-2026-12-28');
function runCLI({ packet, render, compare }, args) {
  const [operation, file] = args;
  if (operation === '--create' && file?.endsWith('.html')) {
    fs.writeFileSync(file, render(), { flag: 'wx', mode: 0o600 });
    console.log('Created an unanswered offline review sheet for', packet().length, 'pairs');
  } else if (operation === '--compare' && file?.endsWith('.json')) {
    assert(fs.statSync(file).size <= 100000, 'Unexpected file size');
    const submission = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log(JSON.stringify(compare(submission), null, 2));
  } else throw new Error('Use --create sheet.html or --compare completed.json');
}
if (require.main === module) runCLI(original, process.argv.slice(2));
module.exports = { ...original, createReview, runCLI };
