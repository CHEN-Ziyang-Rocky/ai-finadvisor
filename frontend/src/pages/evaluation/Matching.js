import React, { useState } from 'react';
import result from './matching.json';
import Similarity from './Similarity';
import './matching.css';

const names = {
  similar: 'Comparable',
  different_scope: 'Different scope',
  mixed: 'Mixed subjects',
  unclear: 'Unclear',
};
const methods = {
  item: 'Same first SEC item',
  topic: 'Same curated topic',
  raw: 'DeepSeek review',
  guarded: 'Review + filing rules',
};
const percent = (n) => (n == null ? '—' : (n * 100).toFixed(1) + '%');
const { scored, records, sources, productionSubset, shortlist } = result;
const cases = records.flatMap((group) =>
  group.rows.map((pair) => ({
    ...pair,
    anchor: sources[group.id],
    candidate: sources[pair.id],
    reason: group.reason,
  }))
);
const issuers = [...new Set(cases.map((p) => p.anchor.ticker))].sort();
function Source({ r, caption }) {
  return (
    <div className="em-source">
      <small>
        {caption} · {r.at.slice(0, 10)}
      </small>
      <p>
        {r.title} {r.additional || ''}
      </p>
      <a href={r.url} rel="noreferrer" target="_blank">
        8-K · Item {r.items.split(',').join(', ')} ↗
      </a>
      {r.supplement && (
        <>
          {' '}
          ·{' '}
          <a href={r.supplement} target="_blank" rel="noreferrer">
            Exhibit ↗
          </a>
        </>
      )}
    </div>
  );
}
const outcome = (p) =>
  p.guarded === null
    ? 'invalid'
    : p.guarded === (p.expected === 'similar')
      ? 'correct'
      : p.guarded
        ? 'fp'
        : 'fn';
const groupNames = {
  fp: 'False match',
  fn: 'Missed match',
  invalid: 'Invalid response',
  correct: 'Binary decision correct',
};
function Review({ r }) {
  return (
    <details className="em-case">
      <summary>
        {r.anchor.ticker} · {r.anchor.at.slice(0, 10)} vs {r.candidate.at.slice(0, 10)}{' '}
        <span className={outcome(r) === 'correct' ? '' : 'em-bad'}>{groupNames[outcome(r)]}</span>
      </summary>
      <div className="ev-pair">
        <Source r={r.anchor} caption="Reference" />
        <Source r={r.candidate} caption="Earlier filing" />
      </div>
      <dl>
        <dt>Reference label</dt>
        <dd>{names[r.expected]}</dd>
        <dt>Model label</dt>
        <dd>{names[r.observed] || 'No valid answer'}</dd>
        <dt>After filing rules</dt>
        <dd>
          {names[r.assessment] || 'No valid answer'}
          {r.basis === 'filing' ? ' · SEC rule applied' : ''}
        </dd>
        <dt>5-day shortlist</dt>
        <dd>{r.picked ? 'Included' : 'Outside the usual comparison list'}</dd>
      </dl>
      <p>
        <b>Reference rationale.</b> {r.reason}
      </p>
      <a href={'/tools/assistant?event=' + r.anchor.id + '&sessions=5'}>Open the current comparison →</a>
    </details>
  );
}
export default function Matching() {
  return (
    <Similarity>
      <Archive />
    </Similarity>
  );
}
function Archive() {
  const [mode, setMode] = useState('error');
  const [ticker, setTicker] = useState('');
  const rows = cases.filter(
    (r) =>
      (!ticker || r.anchor.ticker === ticker) &&
      (mode === 'all' ||
        (mode === 'error' && outcome(r) !== 'correct') ||
        (mode === 'strict' && r.expected !== r.observed) ||
        (mode === 'missed' && !r.picked && r.expected === 'similar') ||
        (mode === 'picked' && r.picked))
  );
  const { raw, guarded } = scored;
  return (
    <>
      <section aria-label="Matching accuracy">
        <div className="ev-heading">
          <h2>Original benchmark · seven issuers</h2>
          <span>
            {result.model} · {result.checked.slice(0, 10)}
          </span>
        </div>
        <p>
          Each question pairs a filing with an earlier one from the same company. The model sees the subject
          and public summaries. Prices, investor holdings and reference labels stay out.
        </p>
        <div className="ev-grid">
          <div className="ev-stat">
            <span>Comparable or not</span>
            <strong>{percent(raw.accuracy)}</strong>
            <small>
              {raw.tp + raw.tn} of {raw.n} pairs correct
            </small>
          </div>
          <div className="ev-stat">
            <span>False matches</span>
            <strong>{raw.fp}</strong>
            <small>Among {raw.fp + raw.tp} marked comparable</small>
          </div>
          <div className="ev-stat">
            <span>Exact label accuracy</span>
            <strong>{percent(result.strict / raw.n)}</strong>
            <small>
              {result.strict} of {raw.n} decisions
            </small>
          </div>
          <div className="ev-stat">
            <span>Sources</span>
            <strong>{Object.keys(sources).length}</strong>
            <small>Distinct 8-Ks across {issuers.length} companies</small>
          </div>
        </div>
        <p className="ev-note">
          These are internally labelled test cases. Many reuse the same filings. The score measures how well a
          reviewer distinguishes comparable subjects in this set. It does not measure price prediction or the
          quality of every retrieved result.
        </p>
        <div className="em-matrix" role="table" aria-label="Comparison methods">
          <div role="row" className="em-head">
            {['Approach', 'Accuracy', 'Precision', 'Recall', 'F1'].map((s) => (
              <span role="columnheader" key={s}>
                {s}
              </span>
            ))}
          </div>
          {Object.entries(methods).map(([key, name]) => (
            <div role="row" key={key}>
              <b role="cell">{name}</b>
              {['accuracy', 'precision', 'recall', 'f1'].map((k) => (
                <span key={k} role="cell" data-title={k === 'f1' ? 'F1' : k}>
                  {percent(scored[key][k])}
                </span>
              ))}
            </div>
          ))}
        </div>
        <p>
          The model marked {raw.tp} comparable pairs correctly and missed {raw.fn}. A match requires similar
          scope. Different roles, products or legal cases can share one SEC item or topic.
        </p>
        <p>
          {guarded.fp === raw.fp && guarded.fn === raw.fn
            ? 'The filing rules did not change binary accuracy in this run. '
            : ''}
          This archived run used a time-ordered shortlist. The newer ranking and external AI review are
          reported separately above.
        </p>
        <p className="ev-note">
          <b>Before the fix</b> · The original 5-day shortlist contained {shortlist.tp} of the{' '}
          {shortlist.tp + shortlist.fn} reference matches in these test pairs ({percent(shortlist.recall)}).
          The other {shortlist.fn} were shown to the model only for this test. Both now appear in the updated
          shortlist. Inspect the original misses under “Missed by shortlist”.
        </p>
        <details>
          <summary>How the test works, latency and cost</summary>
          <p>
            Each of {records.length} reference filings had three preselected candidates. Each candidate’s{' '}
            {result.session}-session price window ended before the reference date. Some are intentionally
            outside the former shortlist. The original selection rules included {productionSubset.n} tested
            pairs. Of these, {productionSubset.tp + productionSubset.tn} were classified correctly in this
            replay.
          </p>
          <p>
            Comparable is the only positive label. Different scope, mixed subjects and unclear all count as
            negative. The exact-label metric requires the specific label to agree. Precision measures how many
            predicted matches were correct. Recall measures how many reference matches were found. F1 balances
            both. None of the reference labels was unclear, so this run cannot measure recognition of
            genuinely ambiguous cases.
          </p>
          <p>
            {result.calls} recorded calls · median {result.p50_ms} ms · 95th percentile {result.p95_ms} ms.
            Total tokens · {result.input.toLocaleString('en-US')} in and{' '}
            {result.output.toLocaleString('en-US')} out. Estimated USD {result.cost[0].toFixed(5)} to{' '}
            {result.cost[1].toFixed(5)} for {result.priced} calls at the recorded rates. This page makes no
            model requests.
          </p>
        </details>
      </section>
      <section aria-label="Comparison evidence">
        <div className="ev-heading">
          <h2>Inspect the decisions</h2>
          <a href="/events#history">Filing history →</a>
        </div>
        <div className="ev-filter em-filters">
          <select aria-label="Decision filter" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="error">Incorrect decisions</option>
            <option value="strict">All label disagreements</option>
            <option value="missed">Missed by shortlist</option>
            <option value="picked">5-day shortlist only</option>
            <option value="all">All tested pairs</option>
          </select>
          <select aria-label="Test company" value={ticker} onChange={(e) => setTicker(e.target.value)}>
            <option value="">All companies</option>
            {issuers.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <span role="status">
            {rows.length} of {cases.length} pairs
          </span>
        </div>
        {rows.length === 0 && (
          <p>
            No pairs match both filters.{' '}
            <button
              type="button"
              onClick={() => {
                setMode('all');
                setTicker('');
              }}
            >
              Show all
            </button>
          </p>
        )}
        {rows.map((r) => (
          <Review key={r.anchor.id + r.id} r={r} />
        ))}
      </section>
    </>
  );
}
