import React, { useState } from 'react';
import study from './subjects.json';

const { rows, test, named, multi, earlier, previous, dev } = study;
const groups = {
  errors: ['Paused unnecessarily', (r) => r.subject !== 'gap' && r.after],
  recovered: ['Newly eligible', (r) => r.before && !r.after],
  gaps: ['Subject missing', (r) => r.subject === 'gap'],
  multi: ['Multiple subjects', (r) => r.subject === 'multi'],
  all: ['All filings', () => true],
};
const labels = { named: 'One subject', multi: 'Multiple subjects', gap: 'Subject missing' };

function Decision({ label, paused, expected }) {
  const agrees = paused === expected;
  return (
    <div>
      <span>{label}</span>
      <b className={agrees ? 'es-good' : 'es-error'}>{paused ? 'Paused' : 'Eligible for review'}</b>
      <span>
        {agrees ? 'Agrees with project label' : paused ? 'Unnecessary pause' : 'Missing subject overlooked'}
      </span>
    </div>
  );
}

function Filings() {
  const [filter, setFilter] = useState(test.after.falsePauses ? 'errors' : 'all');
  const [pos, setPos] = useState(0);
  const selected = rows.filter(groups[filter][1]);
  const row = selected[pos];
  const missing = row.subject === 'gap';
  return (
    <section aria-label="Subject decisions">
      <h2>Inspect a filing</h2>
      <div className="es-settings">
        <label>
          Show filings
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPos(0);
            }}
          >
            {Object.entries(groups).map(([id, [name, include]]) => (
              <option key={id} value={id} disabled={!rows.some(include)}>
                {name} ({rows.filter(include).length})
              </option>
            ))}
          </select>
        </label>
        <label>
          Company at filing
          <select value={pos} onChange={(e) => setPos(Number(e.target.value))}>
            {selected.map((r, i) => (
              <option key={r.id} value={i}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ev-filter es-picker">
        <button type="button" disabled={!pos} onClick={() => setPos(pos - 1)}>
          Previous
        </button>
        <span role="status">
          {pos + 1} of {selected.length}
        </span>
        <button type="button" disabled={pos + 1 === selected.length} onClick={() => setPos(pos + 1)}>
          Next
        </button>
      </div>
      <div aria-live="polite">
        <div className="es-example">
          <h3>{row.name}</h3>
          <a href={row.url} target="_blank" rel="noreferrer">
            SEC 8-K · {row.filed} ↗
          </a>
          <small>
            {' '}
            · Item {row.item} · {row.words} words checked
          </small>
          <p>{row.rationale}</p>
        </div>
        <div className="es-labels ex-verdicts">
          <div>
            <span>Project label</span>
            <b>{labels[row.subject]}</b>
            <span>{missing ? 'Pause and seek details' : 'Enough to start a review'}</span>
          </div>
          <Decision label="Before" paused={row.before} expected={missing} />
          <Decision label="Earlier subject rule" paused={row.after} expected={missing} />
        </div>
      </div>
    </section>
  );
}

export default function SubjectStudy() {
  return (
    <>
      <section aria-label="Filing subject check">
        <div className="ev-heading">
          <h2>When does a filing get paused?</h2>
          <a href="#matching/exhibits">← Back to the 54 AI comparisons</a>
        </div>
        <p className="ev-note">
          This earlier study found nine unnecessary pauses.{' '}
          <a href="#matching/actions">See the new wording check and all nine repairs →</a>
        </p>
        <p>
          Before an optional AI comparison, the assistant checks whether each summary names a subject. A press
          release about a debt offering can go forward. A notice saying only “see Exhibit 99.1” needs more
          evidence.
        </p>
        <div className="es-stats">
          <div className="ev-stat">
            <span>Unnecessary pauses</span>
            <strong>
              {test.before.falsePauses} → {test.after.falsePauses}
            </strong>
            <small>Among {test.clear} filings with a clear subject</small>
          </div>
          <div className="ev-stat">
            <span>Missing subjects caught</span>
            <strong>
              {test.after.caught} / {test.gaps}
            </strong>
            <small>Both checks paused all {test.gaps} vague notices</small>
          </div>
          <div className="ev-stat">
            <span>Correct decisions</span>
            <strong>
              {test.before.correct} → {test.after.correct}
            </strong>
            <small>Across {test.total} new companies · no AI calls</small>
          </div>
        </div>
        <p>
          The updated check let {test.wins} more filings through. It still paused {test.after.falsePauses}{' '}
          clear filings, including two debt tender announcements. You can inspect every error below.
        </p>
        <p className="bt-sub">
          Eligibility only means there is a topic to discuss. The check cannot tell whether a proposal went
          ahead, whether two events match or how a stock might move.
        </p>
        <details>
          <summary>How we tested the rule and where it can fail</summary>
          <p>
            We fixed the rule before opening one 8-K from each of {test.total} additional companies. Both
            checks saw up to 120 words from the start of Item 7.01 or 8.01, including the heading. The text
            below explains each project label in our own words. No attachments were used.
          </p>
          <table className="es-table es-issuers bt-table">
            <caption>Unnecessary pauses by subject count</caption>
            <thead>
              <tr>
                <th scope="col">Subject count</th>
                <th scope="col">Before</th>
                <th scope="col">Earlier rule</th>
              </tr>
            </thead>
            <tbody>
              {[
                [named, 'One'],
                [multi, 'Several'],
              ].map(([group, label]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>
                    {group.before.falsePauses} / {group.total}
                  </td>
                  <td>
                    {group.after.falsePauses} / {group.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            This small sample targets English release notices. Only {test.gaps} lacked a subject, and an
            independent reader has yet to verify the labels. Live comparisons use reviewed summaries, so the
            counts here cannot estimate the error rate for visitors.
          </p>
          <p>
            We used {dev.total} other summaries to develop the rule. On earlier examples, it paused{' '}
            {earlier.notices.join(' of ')} vague pairs and {earlier.clear.join(' of ')} clear pairs. It caught{' '}
            {earlier.shortened.join(' of ')} deliberately shortened cases, up from {previous.shortened[0]}. We
            had seen those cases during development. They are excluded from the {test.total} above.
          </p>
          <a
            href="https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/tree/main/evals/events/subjects"
            target="_blank"
            rel="noreferrer"
          >
            Study design, labels and reproduction steps ↗
          </a>
        </details>
      </section>
      <Filings />
    </>
  );
}
