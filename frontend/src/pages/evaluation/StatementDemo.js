import React, { useState } from 'react';
import { readStatement } from '../assistant/generated/statement';
import { plain, subjectCheck } from '../assistant/generated/semantics';

export const states = {
  reported: 'Stated as a fact or decision',
  negated: 'Explicitly denied or ruled out',
  tentative: 'Planned or conditional',
  unclear: 'Unclear',
};
export const actions = {
  declare: 'Declaration',
  announce: 'Announcement',
  increase: 'Increase',
  reduce: 'Reduction',
  suspend: 'Suspension',
  cancel: 'Cancellation',
  resume: 'Resumption',
  initiate: 'First dividend',
  maintain: 'Unchanged rate',
  pay: 'Payment',
  mention: 'Mention only',
  multiple: 'Several actions',
  none: 'No dividend identified',
};
const samples = [
  ['No declaration', 'The board did not declare a dividend.'],
  [
    'Awaiting approval',
    'The company expects to reinstate its quarterly dividend, subject to board approval.',
  ],
  ['Suspended', 'The board suspended its quarterly cash dividend.'],
  ['Cancelled', 'The board cancelled the dividend that was previously declared.'],
  ['Tender offers', 'The company launched cash tender offers for its outstanding notes.'],
  ['Exhibit only', 'A press release is attached as Exhibit 99.1.'],
];

function meaning(subject, { state, action }) {
  if (subject === 'missing')
    return 'Open the original filing or exhibit. This passage gives too little information to start a comparison.';
  if (state === 'negated' && action === 'declare')
    return 'The board did not make this declaration. That alone does not cancel a dividend declared earlier.';
  if (state === 'negated') return 'The wording denies the action. A positive match needs more evidence.';
  if (state === 'tentative')
    return 'The action is still conditional. Look for a later decision before treating it as having happened.';
  if (state === 'unclear' || action === 'multiple')
    return 'Check the surrounding paragraph. Several meanings are possible.';
  if (action === 'suspend')
    return 'A pause is an affirmative decision. It does not set a date for payments to restart.';
  if (action === 'cancel') return 'The text describes a withdrawal. Check which distribution it affects.';
  if (action === 'mention') return 'The passage mentions a dividend. Check what changed, if anything.';
  if (action === 'none')
    return 'A named subject can be reviewed. The wording alone cannot establish that two events are comparable.';
  return 'A decision or schedule does not establish that cash reached investors.';
}

export default function StatementDemo() {
  const [text, setText] = useState(samples[0][1]);
  const value = plain(text);
  const subject = subjectCheck(value);
  const result = readStatement(value);
  return (
    <section className="wa-demo" aria-label="Wording checker">
      <div className="ev-heading">
        <h2>What did the company actually say?</h2>
        <a href="/tools/assistant?event=0001652044-25-000040&sessions=5">See an Alphabet filing →</a>
      </div>
      <p>Try an example or paste one English sentence. This rule-based check runs in your browser.</p>
      <div className="wa-buttons" role="group" aria-label="Illustrative examples">
        {samples.map(([title, example]) => (
          <button key={title} type="button" aria-pressed={text === example} onClick={() => setText(example)}>
            {title}
          </button>
        ))}
      </div>
      <div className="wa-demo-grid">
        <div>
          <label>
            Announcement wording
            <textarea
              spellCheck={false}
              autoComplete="off"
              maxLength={1000}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste an English announcement here"
            />
          </label>
          <small>Illustrations only · No model call or saved text.</small>
        </div>
        <div aria-live="polite" className="wa-reading">
          {!value ? (
            <strong>Choose an example or enter a sentence.</strong>
          ) : (
            <>
              <small>
                {subject === 'missing'
                  ? 'Subject missing'
                  : subject === 'named'
                    ? 'Subject identified'
                    : 'Subject unverified'}
              </small>
              <strong>{states[result.state]}</strong>
              {result.action !== 'none' && <div>Dividend topic · {actions[result.action]}</div>}
              <p>{meaning(subject, result)}</p>
            </>
          )}
        </div>
      </div>
      <small>
        Check the SEC original. This tool can misread complex clauses and cannot verify a payment, recommend a
        trade or predict a price.
      </small>
    </section>
  );
}
