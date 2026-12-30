import React, { useState } from 'react';
import studies from './actions.json';
import confirmation from './confirmation.json';
import StatementDemo, { actions, states } from './StatementDemo';
import './actions.css';

const panels = {
  confirm: 'New wording test',
  repeat: 'Extra subject test',
  notice: 'First subject test',
  replay: 'Earlier filings',
  action: 'Earlier wording test',
};
const methods = 'https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/tree/main/evals/events/actions';
const sourceRows = { confirm: confirmation.rows };
for (const key of ['repeat', 'notice', 'replay', 'action'])
  sourceRows[key] = studies.rows.filter((r) => r.panel === key);
const isAction = (r) => r.panel === 'action' || r.panel === 'confirm';
const correct = (r, k) =>
  isAction(r) ? r[k]?.state === r.state && r[k]?.action === r.action : r[k] === (r.subject === 'gap');
// The revised reader is compared directly with the first reader. Both
// recorded summary objects use the keyword reference as their baseline.
const previouslyCorrect = (r) => correct(r, r.panel === 'confirm' ? 'first' : 'before');
const corrected = (r) => correct(r, 'after') && !previouslyCorrect(r);
const regressed = (r) => !correct(r, 'after') && previouslyCorrect(r);
const num = (a, b) => a + ' / ' + b;

function Count({ label, old, now, unit }) {
  return (
    <div className="ev-stat">
      <span>{label}</span>
      <strong>
        {old} → {now}
      </strong>
      <small>{unit}</small>
    </div>
  );
}

function ClassBreakdown({ rows, first, label, words }) {
  return (
    <table className="es-table es-issuers wa-table">
      <caption>{label} · number correct</caption>
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Cases</th>
          <th scope="col">Keyword</th>
          {first && <th scope="col">First rule</th>}
          <th scope="col">{first ? 'Revised' : 'First rule'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.value}>
            <th scope="row">{words[r.value]}</th>
            <td data-label="Cases">{r.n}</td>
            <td data-label="Keyword">{r.before}</td>
            {first && <td data-label="First rule">{first[i].after}</td>}
            <td data-label={first ? 'Revised' : 'First rule'}>{r.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ActionResults({ confirm }) {
  const s = confirm ? confirmation.test : studies.action;
  const first = confirm ? confirmation.first : null;
  const before = first?.after || s.before;
  const after = s.after;
  const unique = confirmation.unique;
  return (
    <>
      <p>
        {confirm
          ? 'First rule → revised rule on the same 128 new SEC passages. The first rule fell short on a separate set of 79. Those examples were then used to develop the revision.'
          : 'Keyword reference → first rule. This study predates the revision. The reference looks for the first matching verb and checks the sentence for signs of uncertainty.'}
      </p>
      <div className="es-stats">
        <Count
          label="Both fields correct"
          old={before.joint}
          now={after.joint}
          unit={'of ' + s.total + ' passages'}
        />
        <Count
          label="Statement status"
          old={before.state}
          now={after.state}
          unit={'of ' + s.total + ' passages'}
        />
        <Count
          label="Dividend action"
          old={before.dividend}
          now={after.dividend}
          unit={'of ' + s.dividends + ' with dividends'}
        />
      </div>
      {confirm ? (
        <p>
          The revision fixed {sourceRows.confirm.filter(corrected).length} cases and introduced{' '}
          {sourceRows.confirm.filter(regressed).length} new errors.{' '}
          It identified 19 of 19 denials and 20 of 22 tentative statements. It recognized only 12 of
          20 unclear passages. It also recognized fewer stated facts or decisions, down from 59 to 55 of 67.
        </p>
      ) : (
        <p>
          The first rule failed the 75% status requirement with {num(after.state, s.total)}. One denial or
          tentative statement was read as an assertion. This version was kept out of live decisions.
        </p>
      )}
      <details>
        <summary>Breakdown by action and statement status</summary>
        <p>
          Each reader saw the same passage. The keyword reference got {num(s.before.joint, s.total)} fully
          correct. {after.unsafe} of {s.atRisk} denials or tentative statements were read as assertions by{' '}
          {confirm ? 'the revision' : 'the first rule'}. A decision or payment schedule can count as stated
          without confirming that a payment occurred.
        </p>
        <ClassBreakdown rows={s.states} first={first?.states} label="Status" words={states} />
        <ClassBreakdown rows={s.actions} first={first?.actions} label="Action" words={actions} />
        {confirm && (
          <p>
            Removing exact duplicate passages leaves {unique.test.total} distinct texts. Both fields agree for{' '}
            {unique.test.before.joint} with the keyword reference, {unique.first.after.joint} with the first
            rule and {unique.test.after.joint} with the revision.
          </p>
        )}
        <p>
          The action total excludes passages with no dividend. A change in policy takes precedence over a
          routine declaration. Some categories have only a few examples.
        </p>
      </details>
    </>
  );
}

function SubjectResults({ panel }) {
  const s = panel === 'notice' ? studies.initial : studies[panel];
  return (
    <>
      <p>
        {panel === 'replay'
          ? 'The nine original errors were known during development. We replayed all 35 filings to check for regressions.'
          : 'Previous check → expanded check on Item 7.01 or 8.01 of each 8-K. A clear subject means a comparison may begin, even if the company denied the event.'}
      </p>
      <div className="es-stats">
        <Count
          label="Unnecessary pauses"
          old={s.before.falsePauses}
          now={s.after.falsePauses}
          unit={'among ' + (s.verified - s.gaps) + ' clear filings'}
        />
        <Count
          label="Missing subjects let through"
          old={s.before.missed}
          now={s.after.missed}
          unit={'of ' + s.gaps + ' vague notices'}
        />
        <Count
          label="Correct decisions"
          old={s.before.correct}
          now={s.after.correct}
          unit={'of ' + s.total + ' filings'}
        />
      </div>
      {panel === 'replay' ? (
        <p>
          All nine now reach review. The 26 other decisions were preserved.{' '}
          <a href="#matching/subjects">Original study →</a>
        </p>
      ) : panel === 'notice' ? (
        <p>
          This panel had only three missing subjects. We required at least four, so it could not qualify by
          itself. We reserved a second set before scoring either one.
        </p>
      ) : (
        <p>
          Two of 96 filings had no readable section heading and count as errors. Among the 94 readable
          filings, {s.after.correct} decisions matched the project labels. Removing all three related iHeart
          filings leaves {studies.withoutLinked.before.correct} → {studies.withoutLinked.after.correct}{' '}
          correct out of {studies.withoutLinked.total}.
        </p>
      )}
    </>
  );
}

function choice(r, k) {
  if (r[k] === null) return 'Section unavailable';
  if (!isAction(r)) return r[k] ? 'Pause for evidence' : 'Eligible for review';
  return states[r[k].state] + ' · ' + actions[r[k].action];
}
function Examples({ panel }) {
  const rows = sourceRows[panel];
  const action = isAction(rows[0]);
  const filters = {
    all: ['All cases', () => true],
    errors: ['Remaining errors', (r) => !correct(r, 'after')],
    fixed: ['Corrected', corrected],
    losses: ['New errors', regressed],
    ...(action
      ? Object.fromEntries([
          ...Object.entries(states).map(([k, v]) => [k, [v, (r) => r.state === k]]),
          ...Object.entries(actions).map(([k, v]) => [k, [v, (r) => r.action === k]]),
        ])
      : {
          missing: ['Missing subject', (r) => r.subject === 'gap'],
          unread: ['Unavailable', (r) => r.after === null],
        }),
  };
  const [filter, setFilter] = useState(panel === 'replay' ? 'fixed' : 'errors');
  const [index, setIndex] = useState(0);
  const selected = rows.filter(filters[filter][1]);
  const row = selected[index];
  return (
    <section aria-label="Check a decision">
      <h2>Check a decision against the filing</h2>
      <div className="es-settings">
        <label>
          Show cases
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setIndex(0);
            }}
          >
            {Object.entries(filters).map(([k, [title, predicate]]) => {
              const n = rows.filter(predicate).length;
              return (
                <option key={k} value={k} disabled={!n}>
                  {title} ({n})
                </option>
              );
            })}
          </select>
        </label>
        <label>
          Filing company
          <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {selected.map((r, i) => (
              <option key={r.id} value={i}>
                {r.name} · {r.filed}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ev-filter es-picker">
        <button type="button" disabled={!index} onClick={() => setIndex(index - 1)}>
          Previous
        </button>
        <span role="status">
          {index + 1} of {selected.length}
        </span>
        <button type="button" disabled={index + 1 >= selected.length} onClick={() => setIndex(index + 1)}>
          Next
        </button>
      </div>
      {row && (
        <div aria-live="polite">
          <div className="es-example">
            <h3>{row.name}</h3>
            <p>{row.note}</p>
            <div>
              <a href={row.url} target="_blank" rel="noreferrer">
                SEC {row.kind} · {row.filed} ↗
              </a>
              {row.index && (
                <>
                  {' '}
                  ·{' '}
                  <a href={row.index} target="_blank" rel="noreferrer">
                    Filing index ↗
                  </a>
                </>
              )}
            </div>
            <small>
              {row.id}
              {row.words ? ' · ' + row.words + ' words checked' : ' · No passage extracted'}
              {row.duplicate && ' · Repeated passage'}
            </small>
          </div>
          <div className={'es-labels wa-labels' + (row.first ? ' wa-four' : '')}>
            <div>
              <span>Project judgment</span>
              <b>
                {action
                  ? states[row.state] + ' · ' + actions[row.action]
                  : row.subject === 'gap'
                    ? 'Missing subject'
                    : row.subject === 'unavailable'
                      ? 'Unscored text'
                      : 'Subject present'}
              </b>
            </div>
            {['before', ...(row.first ? ['first'] : []), 'after'].map((k) => (
              <div key={k}>
                <span>
                  {k === 'before'
                    ? action
                      ? 'Keyword'
                      : 'Previous check'
                    : k === 'first'
                      ? 'First rule'
                      : panel === 'action'
                        ? 'First rule'
                        : 'Revised check'}
                </span>
                <b className={correct(row, k) ? 'es-good' : 'es-error'}>{choice(row, k)}</b>
                <span>
                  {row[k] === null ? 'Counted as an error' : correct(row, k) ? 'Agrees' : 'Disagrees'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function ActionsStudy() {
  const [panel, setPanel] = useState('confirm');
  return (
    <div className="wa">
      <StatementDemo />
      <section aria-label="SEC wording results">
        <div className="ev-heading">
          <h2>How often did it get the wording right?</h2>
          <a href={methods} target="_blank" rel="noreferrer">
            Protocol &amp; data ↗
          </a>
        </div>
        <p>
          English SEC filings and exhibits, selected by phrase. Each test uses different filing IDs and issuer
          IDs. Results are compared with project labels, without independent human review.
        </p>
        <div className="wa-buttons" role="group" aria-label="SEC test panels">
          {Object.entries(panels).map(([k, title]) => (
            <button key={k} type="button" aria-pressed={panel === k} onClick={() => setPanel(k)}>
              {title} · {sourceRows[k].length}
            </button>
          ))}
        </div>
        <div key={panel} aria-live="polite">
          {panel === 'confirm' || panel === 'action' ? (
            <ActionResults confirm={panel === 'confirm'} />
          ) : (
            <SubjectResults panel={panel} />
          )}
        </div>
        <p className="bt-sub">
          These targeted tests measure wording. AI responses and stock predictions require separate evidence.
          The assistant can flag a comparison for review. It cannot promote a match, change the ranking or
          adjust your holdings.
        </p>
      </section>
      <Examples key={panel} panel={panel} />
    </div>
  );
}
