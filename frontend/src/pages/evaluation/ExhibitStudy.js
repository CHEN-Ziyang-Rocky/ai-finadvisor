import React, { useState } from 'react';
import study from './exhibits.json';

const { sources, rows, recovered, totals, usage, gate, wins, losses } = study;
const protocol =
  'https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/blob/de39bc05f8a7077386c606a47630efae66c8004a/evals/events/exhibits/PROTOCOL.md';
const labels = {
  similar: 'Comparable',
  different_scope: 'Different scope',
  unclear: 'Unclear',
  mixed: 'Mixed subjects',
};
const count = (r) => r.strict + ' / ' + r.total;
const groups = {
  both: ['Both subjects missing', (r) => r.missing === 'both'],
  recovered: ['At least one missing', (r) => r.withheld],
  complete: ['Both subjects stated', (r) => !r.withheld],
  losses: [
    'Correct before, wrong after the check',
    (r) => r.guarded !== r.primaryTarget && r.primary === r.primaryTarget,
  ],
  misses: ['Wrong with exhibits', (r) => r.exhibit !== r.exhibitTarget],
  all: ['All comparisons', () => true],
};
function Attachment({ source }) {
  return (
    <div className="ex-fact">
      <a href={source.url} rel="noreferrer" target="_blank">
        SEC Exhibit 99.1 ↗
      </a>
      <p>{source.summary}</p>
    </div>
  );
}

export function RecoveredEvidence({ id }) {
  const [show, setShow] = useState(false);
  if (!Object.hasOwn(recovered, id)) return null;
  return (
    <div className="ex-recovered">
      <button type="button" aria-expanded={show} onClick={() => setShow(!show)}>
        {show ? 'Hide attachment' : 'What was in the attachment?'}
      </button>
      {show && (
        <>
          <Attachment source={recovered[id]} />
          <small>Added after the earlier test. Neither prompt received this summary.</small>
        </>
      )}
    </div>
  );
}

function Source({ doc, name }) {
  return (
    <div className="es-example">
      <h3>
        {name} · {doc.ticker}
      </h3>
      <a href={doc.url} target="_blank" rel="noreferrer">
        SEC 8-K · {doc.at.slice(0, 10)} ↗
      </a>
      <p>{doc.title}</p>
      {doc.attachment ? (
        <Attachment source={doc.attachment} />
      ) : (
        <small>The filing already names the subject. We kept its summary unchanged.</small>
      )}
    </div>
  );
}
function Verdict({ name, value, target }) {
  return (
    <div>
      <span>{name}</span>
      <b className={value === target ? 'es-good' : 'es-error'}>{labels[value] || 'Invalid'}</b>
      <span>
        {value === target ? 'Agrees with' : 'Differs from'} project label · {labels[target]}
      </span>
    </div>
  );
}
function Examples() {
  const [filter, setFilter] = useState('both');
  const [pos, setPos] = useState(0);
  const selected = rows.filter(groups[filter][1]);
  const row = selected[pos];
  const ticker = sources[row.anchor].ticker;
  return (
    <section aria-label="Exhibit comparison">
      <h2>Check the two filings yourself</h2>
      <p>
        Start with two notices that point to attachments. Compare the public summaries with the facts in the
        exhibits.
      </p>
      <div className="es-settings">
        <label>
          Cases to review
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPos(0);
            }}
          >
            {Object.entries(groups).map(([k, [name, f]]) => (
              <option key={k} value={k} disabled={!rows.some(f)}>
                {name} ({rows.filter(f).length})
              </option>
            ))}
          </select>
        </label>
        <label>
          Filing pair
          <select value={pos} onChange={(e) => setPos(Number(e.target.value))}>
            {selected.map((r, i) => (
              <option key={r.anchor + r.id} value={i}>
                {sources[r.anchor].ticker} · {sources[r.anchor].at.slice(0, 10)} vs{' '}
                {sources[r.id].at.slice(0, 10)}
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
        <button type="button" disabled={pos + 1 >= selected.length} onClick={() => setPos(pos + 1)}>
          Next
        </button>
      </div>
      <div className="ev-pair">
        <Source doc={sources[row.anchor]} name="Reference" />
        <Source doc={sources[row.id]} name="Earlier" />
      </div>
      <div aria-live="polite" className="es-labels ex-verdicts">
        <Verdict name="8-K alone · AI" target={row.primaryTarget} value={row.primary} />
        <Verdict
          name={row.withheld ? 'Local check · AI skipped' : 'Local check · AI ran'}
          target={row.primaryTarget}
          value={row.guarded}
        />
        <Verdict
          name={row.withheld ? 'With exhibits · experiment' : 'Same summaries · experiment'}
          target={row.exhibitTarget}
          value={row.exhibit}
        />
      </div>
      {row.missing === 'both' && (
        <p className="bt-sub">
          {
            {
              FCAP: 'Both attachments set a date for a shareholder meeting. A notice of the date is distinct from a report of the votes.',
              UG: 'Both concern cash dividends. Our study groups a declaration with an increase. The model treated the two actions as different.',
              FAST: 'One release names an executive. The other declares a dividend. The original AI review paired them based on the notices alone.',
            }[ticker]
          }
        </p>
      )}
      {row.primary === row.primaryTarget && row.guarded !== row.primaryTarget && (
        <p className="bt-alert">
          A regression on a clear pair. Removing an unrelated notice changed the rest of the batch. The model
          then labelled a single subject as mixed. One run cannot isolate the cause.
        </p>
      )}
    </section>
  );
}
function Performance({ name, stats }) {
  return (
    <p>
      <b>{name}</b> · {stats.calls} requests · median {stats.p50} ms · 95th percentile {stats.p95} ms ·{' '}
      {stats.input + stats.output} tokens
      {stats.cost && (
        <>
          {' '}
          · estimated ${stats.cost[0].toFixed(6)} to ${stats.cost[1].toFixed(6)}.
        </>
      )}
    </p>
  );
}

export default function ExhibitStudy() {
  const { primary: a, guarded: b, exhibit: c } = totals;
  return (
    <>
      <section aria-label="Exhibit evidence study">
        <div className="ev-heading">
          <h2>When should the assistant pause?</h2>
          <span>DeepSeek Flash · Dec 29, 2026</span>
        </div>
        <p>
          Some SEC notices say only that a release is attached. The assistant checks for an identifiable
          subject before sending summaries for review. If either side lacks one, the pair stays unclear.
        </p>
        <div className="bt-reference">
          <b>Can this check block useful filings?</b>
          <a href="#matching/subjects">See the follow-up on 35 new companies →</a>
        </div>
        <div className="es-stats">
          <div className="ev-stat">
            <span>Correct decisions</span>
            <strong>
              {a.all.strict} → {b.all.strict}
            </strong>
            <small>Same {b.all.total} pairs, before and after the check</small>
          </div>
          <div className="ev-stat">
            <span>False matches</span>
            <strong>
              {a.all.falseMatches} → {b.all.falseMatches}
            </strong>
            <small>Using the 8-K summaries alone</small>
          </div>
          <div className="ev-stat">
            <span>Model requests</span>
            <strong>
              {a.usage.calls} → {b.usage.calls}
            </strong>
            <small>Skipped {a.usage.calls - b.usage.calls} entire batches</small>
          </div>
        </div>
        <p>
          {wins} decisions improved and {losses} got worse. On pairs that already named both subjects, correct
          answers fell from {a.clear.strict} to {b.clear.strict} out of {a.clear.total}. This check targets
          missing subjects.
        </p>
        <details>
          <summary>Compare errors on the same 54 pairs</summary>
          <table className="es-table es-issuers bt-table">
            <caption>Before and after the local check</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col">Before</th>
                <th scope="col">After</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Gaps caught', count(a.missing), count(b.missing)],
                ['Both missing, caught', count(a.both), count(b.both)],
                ['Both clear, correct', count(a.clear), count(b.clear)],
                ['False matches', a.all.falseMatches, b.all.falseMatches],
                ['Missed matches', a.all.misses, b.all.misses],
                ['Unnecessary pauses', a.all.excessAbstentions, b.all.excessAbstentions],
                ['Invalid decisions', a.all.invalid, b.all.invalid],
              ].map(([name, left, right]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{left}</td>
                  <td>{right}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="es-table es-issuers bt-table">
            <caption>Correct decisions by issuer</caption>
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Before</th>
                <th scope="col">After</th>
              </tr>
            </thead>
            <tbody>
              {study.breakdown.map(({ ticker, total, before, after }) => (
                <tr key={ticker}>
                  <th scope="row">{ticker}</th>
                  <td>
                    {before} / {total}
                  </td>
                  <td>
                    {after} / {total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Excluding any one company still leaves at least{' '}
            {Math.min(...study.breakdown.map((r) => r.netWithout))} more correct decisions. This is a
            follow-up check on the same sample.
          </p>
        </details>
        <h3>What changes when we read the attachment?</h3>
        <p>
          We replaced nine vague descriptions with checked summaries of Exhibit 99.1. This changes the answer
          key for {c.missing.total} pairs. The experimental review got {c.missing.strict} of these right and{' '}
          {c.all.strict} of {c.all.total} overall.
        </p>
        {!gate.eligible && (
          <p className="bt-alert">
            <b>Attachment-based AI review stays off.</b> It handled {c.both.strict} of {c.both.total} pairs
            with two missing subjects. It missed the link between two cash dividends. You can still check each
            source below.
          </p>
        )}
        <details>
          <summary>Sample, model cost and limitations</summary>
          <p>
            <b>How did the first rule perform?</b> It paused {study.earlier.notices.join(' of ')} pairs with
            vague release notices in two earlier studies, but only {study.earlier.shortened.join(' of ')}{' '}
            deliberately shortened pairs. It paused {study.earlier.clear.join(' of ')} clear pairs. These
            counts describe the earlier check. The follow-up tests a revised rule separately.
          </p>
          <p>
            We chose {Object.keys(sources).length} filings from six additional companies and grouped
            comparisons in batches of three. Each earlier five-session window closed before the reference
            filing. Some filings recur. No mixed-subject cases were included. These results describe a
            targeted sample. The wording rules were developed with access to the summaries.
          </p>
          <p>
            We fixed both sets of labels before testing. A correction following a judgment counts separately
            from routine earnings. Both declaring and increasing a dividend count as cash dividend events. The
            labels still need an independent reader.
          </p>
          <p>
            All three tests used the same prompt. Requests contained only public summaries, dates and issuer
            tickers. We alternated order and reused identical requests. Per-test totals overlap. Only the last
            row counts unique calls.
          </p>
          <Performance name="Original" stats={a.usage} />
          <Performance name="Local check" stats={b.usage} />
          <Performance name="With exhibits" stats={c.usage} />
          <Performance name="Unique calls" stats={usage} />
          <p>
            <a href={protocol} rel="noreferrer" target="_blank">
              Read the frozen protocol ↗
            </a>{' '}
            · <a href="#matching/evidence">Earlier study with ten other companies</a>
          </p>
        </details>
        <p className="bt-sub">
          For a working example of verified figures,{' '}
          <a href="/tools/assistant?event=0001628280-26-064366&amp;sessions=5">
            compare Tesla deliveries by quarter →
          </a>
        </p>
      </section>
      <Examples />
    </>
  );
}
