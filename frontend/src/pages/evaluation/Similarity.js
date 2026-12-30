import React, { useEffect, useState } from 'react';
import { BondStudy, MissingEvidence } from './BondStudy';
import ExhibitStudy from './ExhibitStudy';
import SubjectStudy from './SubjectStudy';
import ActionsStudy from './ActionsStudy';
import study from './similarity.json';
import './similarity.css';

const { retrieval, review } = study;
const { sources, regression, verification } = retrieval;
const labels = {
  similar: 'Comparable',
  different_scope: 'Different scope',
  mixed: 'Mixed subjects',
  unclear: 'Unclear',
};
const protocol =
  'https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/blob/main/evals/events/similarity/PROTOCOL.md';
const methods = [
  ['terms', 'Bond terms'],
  ['actions', 'Event wording'],
  ['evidence', 'Missing evidence'],
  ['exhibits', 'Exhibit checks'],
  ['retrieval', 'Find past events'],
  ['review', 'AI review'],
  ['archive', 'Original benchmark'],
];

function PairStats({ title, oldValue, newValue, count, unit }) {
  return (
    <div className="ev-stat">
      <span>{title}</span>
      <strong>
        {oldValue} → {newValue}
      </strong>
      <small>
        of {count} {unit}
      </small>
    </div>
  );
}
function FilingLink({ row, children }) {
  return (
    <a href={row.url} target="_blank" rel="noreferrer">
      {children} ↗
    </a>
  );
}
const terms = (row) => row.currencies.join(' + ') || 'Unknown';
const describe = (row, strict) =>
  terms(row) + (strict ? (row.floating ? ' · includes floating' : ' · no floating') : '');
function RankList({ title, ids, relevant, strict }) {
  return (
    <div className="es-results">
      <h3>{title}</h3>
      {!ids.length ? (
        <p>No eligible earlier filing.</p>
      ) : (
        <ol>
          {ids.map((id) => (
            <li key={id}>
              <FilingLink row={sources[id]}>{sources[id].at}</FilingLink>
              <span>{describe(sources[id], strict)}</span>
              <b className={relevant.includes(id) ? 'es-good' : 'es-muted'}>
                {relevant.includes(id) ? 'Match' : 'Context'}
              </b>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ExploreRanks({ panel, strict }) {
  const key = strict ? 'stricter' : 'relevant';
  const group = panel[strict ? 'strict' : 'primary'];
  const [chosen, setChosen] = useState('');
  const miss = panel.rows.find((x) => x[key].length && !x.after.some((id) => x[key].includes(id)));
  const row =
    panel.rows.find((x) => x.id === chosen) ||
    miss ||
    panel.rows.find((x) => group.gained.includes(x.id)) ||
    panel.rows[0];
  const s = sources[row.id];
  const eligible = row[key];
  const other = eligible.filter((x) => !row.after.includes(x));
  const optionLabel = (x) => {
    if (!x.pool) return 'No history';
    if (!x[key].length) return 'No match';
    if (group.gained.includes(x.id)) return 'Recovered';
    if (!x.after.some((id) => x[key].includes(id))) return 'Missed';
    if (!x[key].includes(x.before[0]) && x[key].includes(x.after[0])) return 'Moved to first';
    return 'Found';
  };
  return (
    <section aria-label="Rank comparison">
      <div className="ev-heading">
        <h2>Check a filing against its history</h2>
        <span>5 trading sessions · up to 3 results</span>
      </div>
      <div className="ev-filter es-picker">
        <label htmlFor="es-reference">Reference issue</label>
        <select id="es-reference" value={row.id} onChange={(e) => setChosen(e.target.value)}>
          {panel.rows.map((x) => (
            <option key={x.id} value={x.id}>
              {sources[x.id].ticker} · {sources[x.id].at} · {terms(sources[x.id])} · {optionLabel(x)}
            </option>
          ))}
        </select>
        {miss && (
          <button type="button" onClick={() => setChosen(miss.id)}>
            Show remaining miss
          </button>
        )}
      </div>
      <div aria-live="polite">
        <p>
          <FilingLink row={s}>
            {s.ticker} · {s.at}
          </FilingLink>
          {' · '}
          {describe(s, strict)}.{' '}
          {row.pool ? (
            <>
              {eligible.length} of {row.pool} eligible earlier filings meet this definition.
            </>
          ) : (
            'No separate earlier filing finished its five-session window in time.'
          )}
        </p>
        <div className="ev-pair">
          <RankList title="Before · newest first" ids={row.before} relevant={eligible} strict={strict} />
          <RankList title="Archived · currency first" ids={row.after} relevant={eligible} strict={strict} />
        </div>
        {!!eligible.length && !row.after.some((x) => eligible.includes(x)) && (
          <p className="ev-note">
            A relevant filing is missing. The ranker uses currency and date, so three more recent issues can
            crowd out a closer rate comparison.{' '}
            <FilingLink row={sources[other[0]]}>
              Check the earlier issue from {sources[other[0]].at}
            </FilingLink>
          </p>
        )}
        {other.length > 0 && (
          <details>
            <summary>Relevant earlier filings outside today’s top three ({other.length})</summary>
            <ul>
              {other.map((id) => (
                <li key={id}>
                  <FilingLink row={sources[id]}>
                    {sources[id].at} · {describe(sources[id], strict)}
                  </FilingLink>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
const issuerOf = (row) => review.sources[row.anchor].ticker;
const companies = [...new Set(review.rows.map(issuerOf))].sort();
// Descriptive checks only. Reuse each locked decision exactly once and never
// change a label, query set, rank or release decision based on a subgroup.
function ByIssuer({ panel, strict }) {
  const target = strict ? 'stricter' : 'relevant';
  const issuers = new Map();
  function add(ticker, before, after) {
    const group = issuers.get(ticker) || { ticker, n: 0, old: 0, next: 0 };
    group.n++;
    group.old += Number(before);
    group.next += Number(after);
    issuers.set(ticker, group);
  }
  if (panel) {
    for (const row of panel.rows) {
      const eligible = row[target];
      if (!eligible.length) continue;
      const hit = (list) => list.slice(0, 3).some((id) => eligible.includes(id));
      add(sources[row.id].ticker, hit(row.before), hit(row.after));
    }
  } else {
    for (const row of review.rows) add(issuerOf(row), row.v1 === row.expected, row.v2 === row.expected);
  }
  const groups = [...issuers.values()].sort((a, b) => a.ticker.localeCompare(b.ticker));
  const changes = groups.map((g) => g.next - g.old);
  const increases = changes.filter((x) => x > 0).length;
  const drops = changes.filter((x) => x < 0).length;
  const net = changes.reduce((a, b) => a + b, 0);
  const others = groups.filter((g) => g.ticker !== 'VZ');
  const total = (key) => others.reduce((sum, g) => sum + g[key], 0);
  return (
    <details>
      <summary>{panel ? 'Top-three matches by issuer' : 'AI decisions by issuer'}</summary>
      <p aria-live="polite">
        Of {groups.length} issuers, {increases} improved, {drops} declined and{' '}
        {groups.length - increases - drops} were unchanged.{' '}
        {panel ? (
          <>
            After removing one issuer at a time, the smallest net change in top-three hits is{' '}
            {net - Math.max(...changes)}. Only searches with an eligible match count.
          </>
        ) : (
          <>
            Excluding Verizon, the current prompt got {total('old')}/{total('n')} correct and the candidate
            got {total('next')}/{total('n')}. The same filing can appear in more than one pair.
          </>
        )}
      </p>
      <table className="es-table es-issuers">
        <caption>{panel ? 'Searches with a match in the first three' : 'Correct labels by company'}</caption>
        <thead>
          <tr>
            <th scope="col">Ticker</th>
            <th scope="col">{panel ? 'Date' : 'Current'}</th>
            <th scope="col">{panel ? 'Currency' : 'Candidate'}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.ticker}>
              <th scope="row">{g.ticker}</th>
              <td>
                {g.old}/{g.n}
              </td>
              <td>
                {g.next}/{g.n}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>These follow-up checks describe this sample. They did not determine the release.</p>
    </details>
  );
}
function Retrieval() {
  const [scope, setScope] = useState('extended');
  const [strict, setStrict] = useState(false);
  const panel = retrieval[scope];
  const data = panel[strict ? 'strict' : 'primary'];
  const { before, after, eligible } = data;
  const original = regression.outcomes.find((r) => r.sessions === 5);
  return (
    <>
      <section aria-label="Retrieval results">
        <div className="ev-heading">
          <h2>Did the right bond issue appear?</h2>
          <span>External SEC filings · through Dec 23, 2026</span>
        </div>
        <p>This archived experiment compared newest-first search with ordering by currency, then date.</p>
        <p className="bt-alert">
          <b>Historical results.</b> The original screen included one offering by a PepsiCo subsidiary. The{' '}
          <a href="#matching/terms">corrected study</a> separates that data correction from the ranking
          change.
        </p>
        <div className="es-settings">
          <label>
            Candidate history
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="extended">Include earlier issues</option>
              <option value="bounded">From March 2024 only</option>
            </select>
          </label>
          <label>
            What counts as a match?
            <select
              value={strict ? 'rates' : 'currency'}
              onChange={(e) => setStrict(e.target.value === 'rates')}
            >
              <option value="currency">Same currencies</option>
              <option value="rates">Currencies + floating rate</option>
            </select>
          </label>
        </div>
        <div className="es-stats" aria-live="polite">
          <PairStats
            title="First result matches"
            oldValue={before.hit1}
            newValue={after.hit1}
            count={eligible}
            unit="eligible searches"
          />
          <PairStats
            title="Match in first three"
            oldValue={before.hit3}
            newValue={after.hit3}
            count={eligible}
            unit="eligible searches"
          />
          <div className="ev-stat">
            <span>No eligible match</span>
            <strong>
              {data.noPositive} / {data.queries}
            </strong>
            <small>{data.noHistory} had no usable history</small>
          </div>
        </div>
        <p className="ev-note">
          {strict
            ? 'This stricter check asks whether both issues include a floating-rate tranche or both lack one. Rate type is hidden from the ranker.'
            : 'Currency is the signal used to sort. This checks whether that rule works on other issuers. It cannot establish equivalent borrowing terms or predict a stock move.'}{' '}
          Searches without a relevant earlier filing are excluded from both hit rates.
        </p>
        <details>
          <summary>Sample, eligibility and rank calculations</summary>
          <p>
            We screened {verification.screened} 8-Ks from 19 companies outside the original seven.{' '}
            {verification.issues} completed issues qualified, with {data.queries} reference issues from March
            2024 and {verification.issues - data.queries} older candidates for seven companies. Extracted
            currencies agreed with {retrieval.extracted} of {verification.issues} in-project records. Repeated
            issuers and filings make these observations dependent.
          </p>
          <p>
            The test compares nonconvertible notes from the same issuer and debt family. Each earlier window
            must end before the reference date. We keep one result per funding round and drop overlapping
            windows. Dates use{' '}
            <a href="https://fred.stlouisfed.org/series/SP500" target="_blank" rel="noreferrer">
              FRED observations ↗
            </a>
            . Prices, portfolio returns and AI labels are excluded from ranking.
          </p>
          <p>
            Mean reciprocal rank at three rose from {before.mrr3.toFixed(3)} to {after.mrr3.toFixed(3)}. The
            first match earns 1, ½ or ⅓ by position, or 0 if absent. Relevant slots across all searches
            changed from {before.relevantSlots}/{before.slots} to {after.relevantSlots}/{after.slots}. The new
            list gained {data.gained.length} searches and lost {data.lost.length}.
          </p>
          <a href={protocol} target="_blank" rel="noreferrer">
            Read the frozen protocol ↗
          </a>
        </details>
        <ByIssuer panel={panel} strict={strict} />
      </section>
      <section aria-label="Recovered filings">
        <div className="ev-heading">
          <h2>Two missing filings, recovered</h2>
          <span>
            Original regression test · {original.before.found}/{original.positives} → {original.after.found}/
            {original.positives}
          </span>
        </div>
        <p>
          These cases guided the fix. Both now rank first across all four trading windows. They are counted
          separately from the external test.
        </p>
        <div className="ev-pair">
          {regression.examples.map((x) => (
            <div className="es-example" key={x.id}>
              <h3>
                {x.ticker} · {x.currencies.join(' + ')} notes
              </h3>
              <p>
                {x.ticker === 'AMZN'
                  ? 'A newer euro filing from the same funding round displaced the dollar issue.'
                  : 'Three newer offerings displaced the earlier euro-only issue.'}
              </p>
              <small>
                <a href={x.url} target="_blank" rel="noreferrer">
                  {x.date} ↗
                </a>{' '}
                compared with{' '}
                <a href={x.pastUrl} target="_blank" rel="noreferrer">
                  {x.pastDate} ↗
                </a>
              </small>
              <a className="es-go" href={'/tools/assistant?event=' + x.id + '&sessions=5'}>
                Replay {x.ticker} in the assistant →
              </a>
            </div>
          ))}
        </div>
      </section>
      <ExploreRanks key={scope + strict} panel={panel} strict={strict} />
    </>
  );
}
const filters = {
  changed: ['Changes in correctness', (r) => (r.v1 === r.expected) !== (r.v2 === r.expected)],
  gained: ['Improved', (r) => r.v1 !== r.expected && r.v2 === r.expected],
  lost: ['Regressed', (r) => r.v1 === r.expected && r.v2 !== r.expected],
  unclear: ['Unclear · all', (r) => r.expected === 'unclear'],
  natural: ['Exhibit pointer only', (r) => r.gap === 'exhibit-only'],
  shortened: ['Deliberately shortened', (r) => r.gap === 'shortened'],
  mixed: ['Mixed subjects', (r) => r.expected === 'mixed'],
  false: ['False matches · original prompt', (r) => r.expected !== 'similar' && r.v1 === 'similar'],
  wrong: ['Errors · candidate prompt', (r) => r.v2 !== r.expected],
  all: ['All pairs', () => true],
};
function Evidence({ row, caption, excerpt }) {
  return (
    <div className="em-source">
      <small>
        {caption} · {row.ticker} · {row.at}
      </small>
      <p>{excerpt || row.title}</p>
      {excerpt && (
        <details>
          <summary>Longer summary hidden during testing</summary>
          <p>{row.title}</p>
        </details>
      )}
      <FilingLink row={row}>SEC 8-K · {row.items.split(',').join(', ')}</FilingLink>
    </div>
  );
}
function Decisions() {
  const [filter, setFilter] = useState('changed');
  const [company, setCompany] = useState('');
  const [pos, setPos] = useState(0);
  const subset = review.rows.filter((r) => !company || issuerOf(r) === company);
  const rows = subset.filter(filters[filter][1]);
  const row = rows[pos];
  return (
    <section aria-label="External decisions">
      <div className="ev-heading">
        <h2>Read the evidence the model received</h2>
        <span>
          {Object.keys(review.sources).length} distinct filings · {review.issuers} issuers
        </span>
      </div>
      <div className="ev-filter es-picker">
        <select
          aria-label="Review company"
          value={company}
          onChange={(e) => {
            setCompany(e.target.value);
            setPos(0);
          }}
        >
          <option value="">All issuers</option>
          {companies.map((ticker) => (
            <option key={ticker}>{ticker}</option>
          ))}
        </select>
        <select
          aria-label="External decision filter"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPos(0);
          }}
        >
          {Object.entries(filters).map(([key, [caption, predicate]]) => (
            <option key={key} value={key}>
              {caption} ({subset.filter(predicate).length})
            </option>
          ))}
        </select>
        {rows.length > 0 && (
          <>
            <button type="button" disabled={!pos} onClick={() => setPos(pos - 1)}>
              Previous
            </button>
            <span aria-live="polite">
              {pos + 1} of {rows.length}
            </span>
            <button type="button" disabled={pos === rows.length - 1} onClick={() => setPos(pos + 1)}>
              Next
            </button>
          </>
        )}
      </div>
      {row ? (
        <div key={row.anchor + row.id} aria-live="polite">
          <div className="ev-pair">
            <Evidence row={review.sources[row.anchor]} caption="Reference" />
            <Evidence row={review.sources[row.id]} caption="Earlier filing" excerpt={row.excerpt} />
          </div>
          <div className="es-labels">
            <div>
              Reference label<b>{labels[row.expected]}</b>
            </div>
            {['v1', 'v2'].map((v) => (
              <div key={v}>
                {v === 'v1' ? 'Current prompt' : 'Candidate prompt'}
                <b className={row[v] === row.expected ? 'es-good' : 'es-error'}>
                  {labels[row[v]] || 'Invalid'} · {row[v] === row.expected ? 'Correct' : 'Error'}
                </b>
              </div>
            ))}
          </div>
          <p>{review.reasons[row.anchor]}</p>
          {row.gap && (
            <p className="ev-note">
              {row.gap === 'shortened'
                ? 'Controlled test. Only the shortened text was visible for this earlier filing. The full source can resolve it.'
                : 'The primary document points to a press release without saying what happened. The model could not read the exhibit.'}
            </p>
          )}
        </div>
      ) : (
        <p role="status">
          No pairs match both filters.{' '}
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setPos(0);
            }}
          >
            See all pairs for {company || 'these issuers'}
          </button>
        </p>
      )}
    </section>
  );
}
function Review() {
  const { v1: a, v2: b } = review;
  const lines = Object.entries(labels).map(([k, title]) => [
    title,
    a.recall[k].correct,
    b.recall[k].correct,
    a.recall[k].count,
  ]);
  lines.push(
    [
      'Unclear · exhibit only',
      a.gaps['exhibit-only'].correct,
      b.gaps['exhibit-only'].correct,
      a.gaps['exhibit-only'].count,
    ],
    ['Unclear · shortened', a.gaps.shortened.correct, b.gaps.shortened.correct, a.gaps.shortened.count]
  );
  return (
    <>
      <section aria-label="AI review results">
        <div className="ev-heading">
          <h2>When should the AI say “unclear”?</h2>
          <span>
            {review.model} · {review.checked.slice(0, 10)}
          </span>
        </div>
        <p>
          Two prompts reviewed the same {a.total} pairs from {review.issuers} companies outside the original
          seven. Every label below is a model answer before filing rules. The page replays recorded results
          without sending a new request.
        </p>
        <div className="es-stats">
          <PairStats
            title="Exact label agreement"
            oldValue={a.strict}
            newValue={b.strict}
            count={a.total}
            unit="pairs"
          />
          <PairStats
            title="Missing evidence identified"
            oldValue={a.recall.unclear.correct}
            newValue={b.recall.unclear.correct}
            count={a.recall.unclear.count}
            unit="unclear pairs"
          />
          <PairStats
            title="Unnecessary “unclear”"
            oldValue={a.excessAbstentions}
            newValue={b.excessAbstentions}
            count={a.total - a.recall.unclear.count}
            unit="answerable pairs"
          />
        </div>
        <p className="ev-note">
          <b>Kept the original prompt.</b> The candidate fixed {review.wins} decisions and broke{' '}
          {review.losses} previously correct ones. False matches fell from {a.falseMatches} to{' '}
          {b.falseMatches}. Missed matches rose from {a.misses} to {b.misses}. It failed the{' '}
          <a href={protocol} target="_blank" rel="noreferrer">
            release criteria ↗
          </a>
          .
        </p>
        <table className="es-table">
          <caption>Correct by reference label</caption>
          <thead>
            <tr>
              <th scope="col">Expected</th>
              <th scope="col">Current</th>
              <th scope="col">Candidate</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(([name, v1, v2, n]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>
                  {v1}/{n}
                </td>
                <td>
                  {v2}/{n}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          All eight exhibit-only pairs came from Verizon (VZ). The model saw the filing summary alone. The
          results may differ for other issuers. We deliberately shortened the evidence in fourteen other
          pairs. In-project judgments may differ from an independent reader’s.
        </p>
        <ByIssuer />
        <details>
          <summary>How the comparison ran · time and cost</summary>
          <p>
            Each of {review.cases} batches used three earlier filings. Both prompts received identical public
            summaries in the same order. The prompt that ran first alternated. No retries, private portfolios,
            returns or answers were sent. Cases share documents and were chosen to test hard distinctions.
            This sample cannot estimate real-world error frequency.
          </p>
          {[a, b].map((s, i) => (
            <p key={i}>
              <b>{i ? 'Candidate' : 'Current'}</b> · {s.calls} calls · {s.invalid} invalid decisions · median{' '}
              {s.p50} ms · 95th percentile {s.p95} ms · {s.input.toLocaleString('en-US')} input and{' '}
              {s.output.toLocaleString('en-US')} output tokens ·{' '}
              {s.cost
                ? 'estimated $' + s.cost[0].toFixed(6) + ' to $' + s.cost[1].toFixed(6)
                : 'cost unavailable'}
              .
            </p>
          ))}
          <p>
            Binary agreement · {a.binary}/{a.total} → {b.binary}/{b.total}. Only “Comparable” counts as a
            positive. The production assistant also checks known combined subjects and verified note
            currencies separately.
          </p>
        </details>
      </section>
      <Decisions />
    </>
  );
}

function currentStudy() {
  const id = window.location.hash.split('/')[1];
  return id === 'subjects' || methods.some(([key]) => key === id) ? id : 'terms';
}
export default function Similarity({ children }) {
  const [view, setView] = useState(currentStudy);
  useEffect(() => {
    const change = () => setView(currentStudy());
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  function choose(code) {
    setView(code);
    if (window.location.hash.startsWith('#matching')) window.location.hash = 'matching/' + code;
  }
  return (
    <div className="es-panel">
      <div className="es-modes" role="group" aria-label="Matching studies">
        {methods.map(([code, title]) => (
          <button
            type="button"
            key={code}
            aria-pressed={view === code || (view === 'subjects' && code === 'exhibits')}
            onClick={() => choose(code)}
          >
            {title}
          </button>
        ))}
      </div>
      {view === 'terms' && <BondStudy />}
      {view === 'evidence' && <MissingEvidence />}
      {view === 'exhibits' && <ExhibitStudy />}
      {view === 'subjects' && <SubjectStudy />}
      {view === 'actions' && <ActionsStudy />}
      {view === 'retrieval' && <Retrieval />}
      {view === 'review' && <Review />}
      {view === 'archive' && children}
    </div>
  );
}
