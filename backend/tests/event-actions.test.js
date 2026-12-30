const test = require('node:test');
const assert = require('node:assert/strict');
const { needsSubject, reviewIndices, dividendNotice } = require('../events/risk/evidence');
const { events, planFor } = require('../events/risk/match');
const { readStatement } = require('../events/risk/statement');
const { restrictReview, wordingLimit, wordingNote } = require('../events/risk/reading');
const { reviewEvents } = require('../assistant/eventRisk');
const study = require('../../evals/events/actions/run.cjs');
const { decisions } = require('../../evals/events/actions/score.cjs');
const d = require('../../evals/events/actions/confirmation.cjs');
const row = (title) => ({ id: 'test', title });
const reference = row('The directors declared a dividend.');

test('plural offers and specific actions have a topic, including an explicit non-action', () => {
  for (const title of [
    'Early results for cash tender offers.',
    'The issuer announced the launch of a new online platform.',
    'An investor webinar is attached as Exhibit 99.1.',
    'The releases cover multiple private placements.',
    'The release announces a memorandum of understanding.',
    'We did not commence exchange offers.',
    'We plan to commence cash tender offers.',
    'The news release provides an update on preclinical studies.',
  ])
    assert.equal(needsSubject(row(title)), false, title);
  for (const title of [
    'The board approved certain changes.',
    'Other events.',
    'See the attachment.',
    'The issuer released a statement.',
    'The company provided a corporate update.',
    'More information will follow.',
    'A press release is attached as Exhibit 99.1.',
    '',
    '   ',
    'A'.repeat(6001),
    {},
    null,
  ])
    assert.equal(
      needsSubject({ ...row(title), topic: 'notes', ticker: 'AAPL', additional: 'Tender offers' }),
      true,
      String(title).slice(0, 90)
    );
  const vague = row('Review the attached press release.');
  const offers = row('The release discusses cash tender offers.');
  assert.deepEqual(reviewIndices(offers, [vague, offers, reference]), [1, 2]);
  assert.deepEqual(reviewIndices(vague, [offers]), []);
});

test('a denied, conditional or ambiguous action cannot be emitted as a positive comparison', () => {
  const similar = { id: 'test', basis: 'model', assessment: 'similar' };
  for (const [text, state, action] of [
    ['The board did not declare a dividend.', 'negated', 'declare'],
    ['The board did not cancel the dividend.', 'negated', 'cancel'],
    ['The issuer will not pay a dividend.', 'negated', 'pay'],
    ['The issuer has not ruled out a dividend cut.', 'tentative', 'reduce'],
    ['The board has not yet decided whether to increase dividends.', 'tentative', 'increase'],
    ['We plan to resume the quarterly dividend.', 'tentative', 'resume'],
    ['The board may declare dividends.', 'tentative', 'declare'],
    ['The cash dividend was suspended and later reinstated.', 'unclear', 'multiple'],
    ['The board has no plans to approve the offer.', 'negated', 'none'],
    ['The company did not commence exchange offers.', 'negated', 'none'],
    ['The company issued a press release.', 'unclear', 'none'],
  ]) {
    assert.deepEqual(readStatement(text), { state, action }, text);
    for (const [a, b] of [
      [reference, row(text)],
      [row(text), reference],
    ]) {
      const out = restrictReview(a, b, similar);
      assert.deepEqual(out, {
        id: b.id,
        assessment: 'unclear',
        model_assessment: 'similar',
        basis: 'wording',
      });
      assert(wordingNote(a, b));
      for (const assessment of ['mixed', 'unclear', 'different_scope']) {
        const existing = { ...similar, assessment };
        assert.equal(restrictReview(a, b, existing), existing);
      }
    }
  }
  assert.equal(
    wordingLimit(
      row('The company gave an investor presentation and planned to post it online.'),
      row('The company held an investor presentation.')
    ),
    null
  );
  assert.equal(
    wordingLimit(
      row('The company planned to give an investor presentation.'),
      row('The issuer held an investor presentation.')
    ),
    'unclear'
  );
});

test('the type of dividend action matters, not the sign of a sentiment word', () => {
  for (const [title, action] of [
    ['The board declared a quarterly dividend of $0.25 per share.', 'declare'],
    ['The company increased its quarterly dividend.', 'increase'],
    ['The board reduced the dividend.', 'reduce'],
    ['The firm announced a cash dividend of $0.30.', 'announce'],
    ['The board has suspended dividend payments.', 'suspend'],
    ['The dividend has been cancelled.', 'cancel'],
    ['The company reinstated its quarterly dividend.', 'resume'],
    ['The company initiated a regular quarterly dividend.', 'initiate'],
    ['The company maintained its quarterly dividend.', 'maintain'],
    ['The dividend will be paid on June 5.', 'pay'],
    ['The company did not approve the merger but declared a dividend.', 'declare'],
    ['The company declared a dividend but did not approve the merger.', 'declare'],
  ]) {
    assert.deepEqual(readStatement(title), { state: 'reported', action }, title);
    assert.equal(wordingLimit(reference, row(title)), action === 'declare' ? null : 'different_scope');
  }
  assert.equal(readStatement('The board suspended its dividend reinvestment program.').action, 'mention');
  assert.equal(readStatement('The company cancelled its earnings call.').action, 'none');
  assert.equal(readStatement('The company increased revenues and declared a dividend.').action, 'declare');
  assert.deepEqual(readStatement('a'.repeat(6001)), { state: 'unclear', action: 'none' });
});

test('archived 54-pair provider records are preserved even after the local check', () => {
  const { rows } = require('../../frontend/src/pages/evaluation/exhibits.json');
  const sources = new Map(require('../../evals/events/exhibits/panel.json').sources.map((r) => [r.id, r]));
  assert.equal(rows.length, 54);
  for (const mode of ['guarded', 'exhibit']) {
    const get = (id) => {
      const r = sources.get(id);
      return { id, title: mode === 'exhibit' && r.attachment ? r.attachment.summary : r.title };
    };
    for (const r of rows) {
      const review = {
        id: r.id,
        assessment: r[mode],
        basis: r.withheld && mode === 'guarded' ? 'missing' : 'model',
      };
      assert.deepEqual(restrictReview(get(r.anchor), get(r.id), review), review, r.id);
    }
  }
});

test('review API keeps the raw label when an intention needs verification and never changes the plan', async () => {
  const id = '0001045810-26-000060';
  const before = planFor(id, 5);
  let calls = 0;
  const reply = await reviewEvents({
    body: { kind: 'event_risk', mode: 'llm', event_id: id, horizon: 5, consent: true },
    guard: { held: [] },
    mark() {},
    provider: {
      model: 'test',
      eventSignals: async () => {
        calls++;
        return '{"A":"similar"}';
      },
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(reply.reviews, [
    { id: before.history[0].id, assessment: 'unclear', basis: 'wording', model_assessment: 'similar' },
  ]);
  assert.deepEqual(planFor(id, 5), before);
});

test('verified dividend schedules require the exact historical document. Never infer receipt', () => {
  const rows = events.filter((r) => dividendNotice(r));
  assert.equal(rows.length, 3);
  for (const r of rows) {
    const f = dividendNotice(r);
    assert.equal(f.primary, r.url);
    assert.equal(f.paymentConfirmed, false);
    assert(f.recordDate < f.payableDate);
    assert.equal(dividendNotice(r, { held: [r.id] }), null);
    for (const key of ['url', 'at', 'id', 'items', 'ticker', 'sha256', 'topic', 'additional'])
      assert.equal(dividendNotice({ ...r, [key]: null }), null);
    assert.equal(dividendNotice({ ...r, hypothetical: true }), null);
  }
  assert.deepEqual(
    rows.map((r) => dividendNotice(r).action),
    ['declare', 'declare', 'announce']
  );
});

test('release checks separate development, earlier mistakes and all four new panels', async () => {
  const s = await study.build();
  assert.deepEqual(s.gates, { original: false, replication: true, subject: true, wording: false });
  assert.deepEqual([s.replay.fixed, s.replay.lost, s.initial.fixed, s.repeat.fixed], [9, 0, 21, 11]);
  assert.deepEqual(
    [s.initial.after.missed, s.repeat.after.missed, s.repeat.total - s.repeat.verified],
    [0, 0, 2]
  );
  assert.deepEqual([s.withoutLinked.total, s.withoutLinked.fixed, s.plans], [93, 11, 676]);
  for (const a of [{ gaps: 3 }, { newlyAcceptedGaps: 1 }, { verified: 59 }, { lost: 9 }])
    assert.equal(decisions({ ...s, repeat: { ...s.repeat, ...a } }).subject, false);
  const c = d.build();
  assert(c.passed);
  assert.deepEqual(
    [
      c.test.before.joint,
      c.first.after.joint,
      c.test.after.joint,
      c.unique.test.total,
      c.unique.test.after.joint,
    ],
    [68, 88, 97, 126, 95]
  );
  assert.equal(new Set([...s.rows, ...c.rows].map((r) => r.id)).size, 406);
  assert(!JSON.stringify(c.rows).includes('"text":'));
  for (const failure of [{ state: 94 }, { joint: 83 }, { dividend: 63 }, { unsafe: 1 }])
    assert(!d.eligible({ ...c.test, after: { ...c.test.after, ...failure } }, c.first));
  assert.throws(() => d.record([]));
});
