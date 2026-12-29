import React, { useState } from 'react';
import { rateNames, tierNames } from '../assistant/bondLabels';
import study from './terms.json';
import { RecoveredEvidence } from './ExhibitStudy';
import './bondStudy.css';

const { retrieval, review } = study;
const { correction, panels, sources, selected } = retrieval;
const methods = {
  currency: 'A · Currency, then date',
  structure: 'B · Add priority and rate type',
  term: 'C · Also compare original term',
};
const names = {
  fresh: 'New companies',
  recent: 'New companies · 2026',
  financial: 'New · Financial companies',
  other: 'New · Other companies',
  corrected: 'Earlier study · corrected',
};
const checks = {
  tight: 'Currency, floating, priority and term',
  rate: 'Currency and floating interest',
  basket: 'Same currencies',
};
const criteria = {
  basket: 'The two offerings must use exactly the same set of currencies.',
  rate: 'With identical currencies, both offerings must include a floating tranche or both must lack one.',
  tight:
    'Same currencies and same presence of floating interest, no known conflict in repayment priority and longest original terms within five years. Unknown priority is allowed.',
};
const protocol =
  'https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/blob/7e427f90ca67f7b678624152ce4d872792610d1c/evals/events/terms/PROTOCOL.md';
const labels = {
  similar: 'Comparable',
  different_scope: 'Different scope',
  mixed: 'Mixed subjects',
  unclear: 'Unclear',
};
const status = {
  reference: 'Reference only',
  earlier: 'Earlier filing only',
  both: 'Both filings',
  neither: 'Neither',
};
function Link({ doc, children }) {
  return (
    <a href={doc.url} target="_blank" rel="noreferrer">
      {children || doc.ticker + ' · ' + doc.at} ↗
    </a>
  );
}
function Stat({ title, children, note }) {
  return (
    <div className="ev-stat">
      <span>{title}</span>
      <strong>{children}</strong>
      <small>{note}</small>
    </div>
  );
}
function Select({ title, values, value, onChange }) {
  return (
    <label>
      {title}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(values).map(([k, v]) => (
          <option value={k} key={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}
function Terms({ id }) {
  const r = sources[id];
  return (
    <>
      <Link doc={r} />
      <span>
        {r.currencies.join(' + ')} · {rateNames[r.structure]}
      </span>
      <span>
        {tierNames[r.priority]} · ≈ {r.years} years · Due {r.lastDue}
      </span>
    </>
  );
}
function Correction() {
  const { id, archived, restored, source, excluded, selected: live } = correction;
  return (
    <details className="bt-correction">
      <summary>PepsiCo · Why a missed match became the first result</summary>
      <p>
        The <Link doc={sources[id]}>July 2024 offering</Link> had fixed rates and a longest term of about 30
        years. The earlier screen included a <Link doc={source}>Singapore subsidiary issue</Link> guaranteed
        by the parent. We removed it before comparing rankers.
      </p>
      <div className="bt-columns">
        {[
          [archived, 'Published history', 'No fixed-rate match'],
          [restored, 'After issuer correction', 'Fixed-rate match in third'],
          [live, 'With term ranking', '30-year match in first'],
        ].map(([list, title, outcome]) => (
          <div key={title} className="es-results">
            <h3>{title}</h3>
            <ol>
              {list.map((key) => {
                const r = key === excluded ? source : sources[key];
                return (
                  <li key={key}>
                    <Link doc={r} />
                    <span>
                      {key === excluded
                        ? 'Subsidiary · excluded'
                        : rateNames[r.structure] + ' · ≈ ' + r.years + ' years'}
                    </span>
                  </li>
                );
              })}
            </ol>
            <strong>{outcome}</strong>
          </div>
        ))}
      </div>
      <p>
        Two July 18 filings cover different tranches of the same financing. Only one can appear per list. The
        original top-three miss was fixed by correcting the issuer. Moving the closer tranche to first is a
        ranking change.
      </p>
    </details>
  );
}
function Examples({ panel, criterion }) {
  const best = panel[criterion][selected];
  const [pick, setPick] = useState(best.gains1[0] || panel.rows[0].id);
  const q = panel.rows.find((x) => x.id === pick);
  const hit = (list) => list.findIndex((id) => q[criterion].includes(id)) + 1;
  return (
    <section aria-label="Bond comparison">
      <h2>Inspect the filings</h2>
      <div className="es-picker ev-filter">
        <label htmlFor="bt-query">Reference filing</label>
        <select id="bt-query" value={q.id} onChange={(e) => setPick(e.target.value)}>
          {panel.rows.map((x) => (
            <option key={x.id} value={x.id}>
              {sources[x.id].ticker} · {sources[x.id].at} ·{' '}
              {x[criterion].length
                ? best.gains1.includes(x.id)
                  ? 'New first hit'
                  : best.losses1.includes(x.id)
                    ? 'Lost first hit'
                    : 'Has a match'
                : 'No match'}{' '}
              · {x.id.slice(-6)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!best.gains1.length}
          onClick={() => setPick(best.gains1[(best.gains1.indexOf(pick) + 1) % best.gains1.length])}
        >
          Next improvement
        </button>
      </div>
      <div className="bt-reference">
        <Terms id={pick} />
      </div>
      <p aria-live="polite">
        {q.pool === 0
          ? 'No earlier eligible filing.'
          : !q[criterion].length
            ? 'No earlier issue meets this test. Results below are context only.'
            : q[criterion].length +
              ' of ' +
              q.pool +
              ' earlier disclosures meet this test before combining related issues.'}
      </p>
      <div className="bt-columns">
        {Object.entries(methods).map(([k, title]) => (
          <div className="es-results" key={k}>
            <h3>{title}</h3>
            {q[k].length > 0 ? (
              <ol>
                {q[k].map((id) => (
                  <li key={id}>
                    <Terms id={id} />
                    <b className={q[criterion].includes(id) ? 'es-good' : 'es-muted'}>
                      {q[criterion].includes(id)
                        ? 'Meets test'
                        : q.conflicts.includes(id)
                          ? 'Different priority'
                          : 'Context only'}
                    </b>
                  </li>
                ))}
              </ol>
            ) : (
              <p>No results</p>
            )}
            {!!q[criterion].length && (
              <strong>{hit(q[k]) ? 'First match at rank ' + hit(q[k]) : 'Outside the first three'}</strong>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
function Sensitivity({ data }) {
  return (
    <details>
      <summary>What if we require confirmed repayment priority?</summary>
      <p>
        With a confirmed match in priority on both sides, {data.eligible} queries still have a qualifying
        result. The first result meets that test in {data.before} searches with A and {data.after} with C.
        This follow-up check did not affect the choice of search order.
      </p>
      <table className="es-table es-issuers bt-table">
        <caption>First matches by company · Original test allowing unknown priority</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">A</th>
            <th scope="col">C</th>
          </tr>
        </thead>
        <tbody>
          {data.byIssuer.map((r) => (
            <tr key={r.ticker}>
              <th scope="row">
                {r.ticker}{' '}
                <small>
                  {r.queries} {r.queries === 1 ? 'query' : 'queries'}
                </small>
              </th>
              <td>{r.eligible ? r.before + '/' + r.eligible : '—'}</td>
              <td>{r.eligible ? r.after + '/' + r.eligible : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Each fraction counts only queries with a match. A dash means none qualified. Removing one company at a
        time leaves a minimum net gain of {data.withoutOne} first-place matches.
      </p>
    </details>
  );
}
export function BondStudy() {
  const [group, chooseGroup] = useState('fresh');
  const [criterion, chooseTest] = useState('tight');
  const panel = panels[group],
    row = panel[criterion],
    a = row.currency,
    c = row[selected];
  return (
    <>
      <section aria-label="Bond ranking study">
        <div className="ev-heading">
          <h2>Which past bond issue is closest?</h2>
          <span>SEC filings · Through Dec 23, 2026</span>
        </div>
        <p>
          We rank the same company’s earlier offerings by currency, repayment priority, interest structure and
          original term. These checks measure similarity of terms. They cannot predict a price move.
        </p>
        <div className="es-settings">
          <Select title="Study sample" values={names} value={group} onChange={chooseGroup} />
          <Select title="Match definition" values={checks} value={criterion} onChange={chooseTest} />
        </div>
        <div className="es-stats" aria-live="polite">
          <Stat title="First result matches" note={'of ' + row.eligible + ' with a match'}>
            {a.hit1} → {c.hit1}
          </Stat>
          <Stat title="Match in first three" note={'of ' + row.eligible + ' with a match'}>
            {a.hit3} → {c.hit3}
          </Stat>
          <Stat title="No comparable issue" note={panel.noHistory + ' had no usable history'}>
            {row.absent} / {panel.queries}
          </Stat>
        </div>
        <p>
          {criteria[criterion]} The arrows compare A with C. Queries without a match are excluded from both
          counts.
        </p>
        <table className="es-table es-issuers bt-table">
          <caption>
            Same {panel.queries} queries · {panel.issuers} companies
          </caption>
          <thead>
            <tr>
              <th scope="col">Search order</th>
              <th scope="col">First</th>
              <th scope="col">Top 3</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(methods).map(([k, title]) => (
              <tr key={k} className={k === selected ? 'bt-selected' : ''}>
                <th scope="row">
                  {title}
                  {k === selected && <small>In use</small>}
                </th>
                <td>
                  {row[k].hit1}/{row.eligible}
                </td>
                <td>
                  {row[k].hit3}/{row.eligible}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="bt-sub">
          {c.gains1.length} first-place gains · {c.losses1.length} losses · {panel.unknownTier} references
          with unconfirmed priority · {panel.conflictQueries} with a known priority conflict in the candidate
          pool.
        </p>
        <Correction />
        {criterion === 'tight' && <Sensitivity data={panel.sensitivity} />}
        <details>
          <summary>How the search works and where it was tested</summary>
          <p>
            We screened 377 filings from 19 additional companies, including three exclusions found on archived
            index pages. There were 93 confirmed issues from 13 firms. We queried all 40 filed from March 2024
            and used eligible earlier history. The financial, other and 2026 views are subsets. The original
            study now uses 101 issues after one issuer correction.
          </p>
          <p>
            We checked individual SEC filings for priority, rate type and the last maturity year. The longest
            term is that year minus the issue year. It is approximate. A fixed-to-fixed reset differs from a
            plain fixed coupon for ranking, but neither counts as floating in the match test.
          </p>
          <p>
            Only identical currency baskets get the extra ranking steps. Known priority conflicts move down.
            We then prefer the same rate structure, confirmed equal priority and the smallest term difference.
            Recency breaks ties. Each five-session window must have closed before the query date. Overlapping
            windows and repeat funding rounds cannot fill multiple slots.
          </p>
          <p>
            These tests deliberately use some of the same facts as the ranker. Cases share issuers and are not
            independent. The results validate a rule on selected filings. They do not establish general
            accuracy or economic equivalence.
          </p>
          <p>
            In the seven-company collection, all 28 previously known matches were retained over five sessions.
            Ordering stayed the same for all existing filings over 1, 3, 5 and 20 sessions.{' '}
            <a href={protocol} rel="noreferrer" target="_blank">
              Read the frozen criteria ↗
            </a>
          </p>
        </details>
      </section>
      <Examples key={group + criterion} panel={panel} criterion={criterion} />
    </>
  );
}

const filters = {
  all: 'All decisions',
  gap: 'Missing subject',
  clear: 'Both subjects known',
  gains: 'Improved',
  losses: 'Regressed',
  invalid: 'Invalid responses',
  false: 'False matches',
  miss: 'Missed comparisons',
};
function Judgment({ row }) {
  const explanation = {
    reference: 'The reference never names the subject. The earlier filing cannot supply it.',
    earlier:
      'The earlier summary points to an exhibit without naming the subject. The reference cannot fill that gap.',
    both: 'Neither summary identifies the subject. Similar wording alone does not establish a match.',
    neither:
      row.expected === 'similar'
        ? 'Both summaries identify the same type of event. Dates and reporting periods may differ.'
        : 'Both subjects are identified, but the two actions differ.',
  };
  return (
    <>
      <p>{explanation[row.missing]}</p>
      <details>
        <summary>Reviewer notes on all three comparisons in this batch</summary>
        <p>{review.reasons[row.anchor]}</p>
      </details>
    </>
  );
}
function EvidenceExplorer() {
  const [view, choose] = useState('gap');
  const [company, chooseCompany] = useState('');
  const [pos, move] = useState(0);
  const rows = review.rows.filter((r) => {
    if (company && review.sources[r.id].ticker !== company) return false;
    return {
      all: true,
      gap: !!r.gap,
      clear: !r.gap,
      gains: r.v1 !== r.expected && r.v2 === r.expected,
      losses: r.v1 === r.expected && r.v2 !== r.expected,
      invalid: !r.v1 || !r.v2,
      false: r.expected !== 'similar' && [r.v1, r.v2].includes('similar'),
      miss: r.expected === 'similar' && [r.v1, r.v2].some((v) => v !== 'similar'),
    }[view];
  });
  const row = rows[pos];
  return (
    <section aria-label="Evidence review">
      <h2>Check a decision</h2>
      <div className="es-settings">
        <Select
          title="Evidence filter"
          values={filters}
          value={view}
          onChange={(v) => {
            choose(v);
            move(0);
          }}
        />
        <Select
          title="Filing company"
          values={{
            '': 'All companies',
            ...Object.fromEntries(Object.keys(review.company).map((k) => [k, k])),
          }}
          value={company}
          onChange={(v) => {
            chooseCompany(v);
            move(0);
          }}
        />
      </div>
      <div className="ev-filter es-picker">
        <button type="button" disabled={!pos} onClick={() => move(pos - 1)}>
          Previous
        </button>
        <span role="status">{row ? pos + 1 + ' of ' + rows.length : 'No cases for these filters'}</span>
        <button type="button" disabled={pos + 1 >= rows.length} onClick={() => move(pos + 1)}>
          Next
        </button>
      </div>
      {row && (
        <>
          <div className="ev-pair">
            {[row.anchor, row.id].map((id, i) => {
              const doc = review.sources[id];
              return (
                <div key={id} className="es-example">
                  <h3>
                    {i ? 'Earlier' : 'Reference'} · {doc.ticker} · {doc.at}
                  </h3>
                  <p>{doc.title}</p>
                  <small>
                    <Link doc={doc}>SEC 8-K · Items {doc.items}</Link>
                  </small>
                  <RecoveredEvidence key={row.anchor + row.id + id} id={id} />
                </div>
              );
            })}
          </div>
          <div className="es-labels">
            {['expected', 'v1', 'v2'].map((key, i) => (
              <div key={key}>
                {['Project judgment', 'In use', 'Candidate'][i]}
                <b className={row[key] === row.expected ? 'es-good' : 'es-error'}>
                  {labels[row[key]] || 'Invalid batch'}
                </b>
              </div>
            ))}
          </div>
          <Judgment row={row} key={row.anchor + row.id} />
          {(!row.v1 || !row.v2) && (
            <p>The whole three-pair response failed validation. No individual label was used or retried.</p>
          )}
        </>
      )}
    </section>
  );
}
function Breakdown({ data, subjects, caption }) {
  return (
    <table className="es-table es-issuers bt-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Group</th>
          <th scope="col">In use</th>
          <th scope="col">Candidate</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(data).map(([k, r]) => (
          <tr key={k}>
            <th scope="row">{subjects?.[k] || k}</th>
            <td>
              {r.v1.strict}/{r.n}
            </td>
            <td>
              {r.v2.strict}/{r.n}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
export function MissingEvidence() {
  const { v1: a, v2: b } = review;
  const gap = a.recall.unclear.count;
  return (
    <>
      <section aria-label="Missing evidence study">
        <div className="ev-heading">
          <h2>Does the AI know when evidence is missing?</h2>
          <span>DeepSeek Flash · Dec 28, 2026</span>
        </div>
        <p>
          We compared 60 pairs from ten new issuers. In 28 pairs, at least one filing points to a release
          without naming its subject. Both prompts saw the same public summaries, without attachments or
          deliberate cuts. <a href="#matching/exhibits">See the later exhibit checks →</a>
        </p>
        <div className="es-stats">
          <Stat title="Missing evidence identified" note={'of ' + gap + ' incomplete pairs'}>
            {a.recall.unclear.correct} → {b.recall.unclear.correct}
          </Stat>
          <Stat title="Correct on clear evidence" note={'of ' + (a.total - gap) + ' clear pairs'}>
            {review.location.neither.v1.strict} → {review.location.neither.v2.strict}
          </Stat>
          <Stat title="Correct decisions overall" note={'of ' + a.total + ' pairs'}>
            {a.strict} → {b.strict}
          </Stat>
        </div>
        <p className="bt-alert">
          <b>Kept the current prompt.</b> The candidate fixed {review.wins} decisions but lost {review.losses}
          . It missed four real comparisons and returned one invalid batch. Both prompts still make mistakes
          when the subject is missing. Open the filing before relying on a comparison.
        </p>
        <table className="es-table es-issuers bt-table">
          <caption>What went wrong</caption>
          <thead>
            <tr>
              <th scope="col">Error</th>
              <th scope="col">In use</th>
              <th scope="col">Candidate</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['False matches', 'falseMatches'],
              ['Missed matches', 'misses'],
              ['Unnecessary “unclear”', 'excessAbstentions'],
              ['Invalid decisions', 'invalid'],
            ].map(([name, k]) => (
              <tr key={k}>
                <th scope="row">{name}</th>
                <td>{a[k]}</td>
                <td>{b[k]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="bt-sub">
          Error types overlap. A missed comparison can also count as an unnecessary “unclear”.
        </p>
        <Breakdown data={review.location} subjects={status} caption="Correct decisions by missing subject" />
        <details>
          <summary>Results by company</summary>
          <Breakdown data={review.company} caption="Correct decisions by ticker" />
        </details>
        <details>
          <summary>Evidence, cost and limitations</summary>
          <p>
            We used {review.cases} batches of three comparisons. The serving order alternated. Each prompt ran
            once per batch, with no retries. The study includes 18 comparable pairs, 14 with different scope
            and 28 with insufficient evidence. No mixed-subject cases were in this extension. Sources repeat
            across pairs.
          </p>
          {[a, b].map((r, i) => (
            <p key={i}>
              <b>{i ? 'Candidate' : 'In use'}</b> · {r.calls} requests · median {r.p50} ms · 95th percentile{' '}
              {r.p95} ms · {r.input + r.output} tokens · estimated ${r.cost[0].toFixed(6)} to $
              {r.cost[1].toFixed(6)}.
            </p>
          ))}
          <p>
            Four-way labels were prepared within the project. A separate reviewer has not yet checked them.
            The earlier evaluation is separate. No funds, positions or market returns entered the model.{' '}
            <a href={protocol} rel="noreferrer" target="_blank">
              Read the evaluation design ↗
            </a>
          </p>
        </details>
      </section>
      <EvidenceExplorer />
    </>
  );
}
