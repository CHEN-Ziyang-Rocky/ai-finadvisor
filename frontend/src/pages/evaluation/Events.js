import React, { useEffect, useState } from 'react';
import study from './events.json';
import './events.css';

const { results, summary, others, later } = study;
const classes = ['positive', 'negative', 'mixed', 'unclear'];
const categories = [...new Set(others.map((r) => r.category))].sort();
const symbols = [...new Set(results.map((r) => r.ticker))].sort();
const sessions = [1, 3, 5, 20];
const all = [...results, ...others];
const permalink = (row, n) => '#events/' + row.accession + '/' + n;
const example = others.find((r) => r.accession === '0001045810-25-000082');
const number = (n, unit = '%') => (n > 0 ? '+' : '') + n.toFixed(2) + unit;
const percent = (n, d) => ((100 * n) / d).toFixed(1) + '%';
const dollars = (n) => (n === null ? 'No answer' : '$' + n.toLocaleString('en-US') + 'm');
const statementUrl = (row) =>
  row.exhibit.split('/').slice(0, -2).join('/') +
  '/' +
  row.statement.replaceAll('-', '') +
  '/' +
  row.statement +
  '-index.htm';
const go = (id) =>
  requestAnimationFrame(() => {
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'start' });
  });
function Stat({ name, value, note }) {
  return (
    <div className="ev-stat">
      <span>{name}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
export function statistics(rows, n) {
  const sample = rows.map((r) => r.windows[n]);
  if (!sample.length) return null;
  const spread = sample.map((x) => x.spread).sort((a, b) => a - b);
  const mean = (k) => sample.reduce((a, x) => a + x[k], 0) / sample.length;
  return {
    stock: mean('stock'),
    market: mean('market'),
    spread: mean('spread'),
    car: mean('car'),
    median: (spread[Math.floor((spread.length - 1) / 2)] + spread[Math.floor(spread.length / 2)]) / 2,
    wins: spread.filter((x) => x > 0).length,
  };
}
function EarningsEvidence({ row }) {
  return (
    <>
      <h3>One excerpt from the release</h3>
      <blockquote>{row.text}</blockquote>
      <p>
        Reference <b>{row.label}</b> · Model <b>{row.tone || 'unavailable'}</b> ·{' '}
        {row.tone === row.label ? 'Match' : 'Disagreement'}
      </p>
      <h3>Quarter ended {row.period} · USD millions</h3>
      <div className="es-facts">
        <span>GAAP measure</span>
        <b>SEC value</b>
        <b>Model</b>
        {['Revenue', 'Net income'].map((title, i) => (
          <React.Fragment key={title}>
            <span>{title}</span>
            <b>{dollars(row.gold[i])}</b>
            <b>{dollars(row.values[i])}</b>
          </React.Fragment>
        ))}
      </div>
      <a href={statementUrl(row)} target="_blank" rel="noreferrer">
        Check the 10-Q or 10-K ↗
      </a>
      <small>
        Q4 flows use annual less nine-month amounts. Statements were used for scoring. The model saw only
        the excerpt or selected table rows, without stock returns.
      </small>
    </>
  );
}
function Review({ row, n }) {
  const { stock, market, spread, end } = row.windows[n];
  const { acceptedET: stamp, fit } = row;
  return (
    <section id="es-choice" tabIndex="-1" aria-label="Selected announcement" className="es-case">
      <div className="ev-heading">
        <h2>
          {row.ticker} · {stamp.slice(0, 10)}
        </h2>
        <a target="_blank" rel="noreferrer" href={row.exhibit}>
          {row.statement ? 'SEC earnings release' : 'SEC Form 8-K'} ↗
        </a>
      </div>
      <a href={'/tools/assistant?event=' + row.accession + '&sessions=' + n}>Replay with my portfolio →</a>
      {row.title && (
        <p>
          <b>{row.title}</b> Form items {row.items}.
        </p>
      )}
      <p>
        {row.timing} · Accepted by the SEC at {stamp.slice(11, 19)} New York time. {n}D from the {row.base}{' '}
        close through {end}.
      </p>
      <div className="es-formula">
        {number(stock)} stock − ({number(market)} market) ≈ <b>{number(spread, ' pp')} excess</b>
      </div>
      <small>Calculated before rounding. Other news can also move the price.</small>
      <details>
        <summary>Compare horizons and market sensitivity</summary>
        <table className="ev-checks es-horizons">
          <thead>
            <tr>
              <th>Days</th>
              <th>Stock</th>
              <th>Market</th>
              <th>Excess (pp)</th>
              <th>CAR</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((day) => {
              const x = row.windows[day];
              return (
                <tr key={day}>
                  <th>{day}</th>
                  <td>{number(x.stock)}</td>
                  <td>{number(x.market)}</td>
                  <td>{number(x.spread, '')}</td>
                  <td>{number(x.car)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p>
          The stock usually moves with the market. We fit that relationship over 120 trading days from{' '}
          {fit.start} through {fit.end}, leaving 20 sessions out before the first reaction day.
        </p>
        <p>
          Fitted daily return = {fit.alpha.toFixed(4)}% + {fit.beta.toFixed(3)} × daily market return.
          Cumulative abnormal return (CAR) adds up each day’s stock return minus its fitted return. The
          simple excess above compares two compounded returns.
        </p>
      </details>
      {row.statement && <EarningsEvidence row={row} />}
      <div className="ev-heading es-actions">
        <button type="button" className="es-link" onClick={() => go('es-list')}>
          ↑ Back to announcements
        </button>
        <a href={permalink(row, n)}>Link to this {n}D result</a>
      </div>
    </section>
  );
}
function LaterCheck() {
  const diff = later.rows.find((x) => x.gold[0] !== x.released[0]);
  return (
    <>
      <h3>Later check · 21 releases from January to September 2026</h3>
      <p>
        We kept the table locator and prompt unchanged. {later.statement}/42 fields matched the financial
        statement check. A separate review of the original release columns found {later.source}/42 exact
        matches.
      </p>
      {diff && (
        <details className="es-conflict">
          <summary>Why the $1 million difference at Alphabet?</summary>
          <p>
            In USD millions, the <a href={diff.exhibit}>Q4 release</a> reported {dollars(diff.released[0])}{' '}
            of revenue. The model read {dollars(diff.values[0])}. Subtracting{' '}
            <a href="https://www.sec.gov/Archives/edgar/data/1652044/000165204425000091/goog-20250930.htm">
              nine months
            </a>{' '}
            ($289,007m) from the <a href={statementUrl(diff)}>annual total</a> ($402,836m) gives{' '}
            {dollars(diff.gold[0])}. We keep both checks. The difference alone does not establish a model
            error.
          </p>
        </details>
      )}
      <details>
        <summary>Inspect all 21 later releases</summary>
        <div className="ev-list">
          {later.rows.map((r) => (
            <div className="es-later" key={r.accession}>
              <a href={r.exhibit} target="_blank" rel="noreferrer">
                {r.ticker} · {r.period} ↗
              </a>
              <div>Revenue / net income · Model {r.values.map(dollars).join(' / ')}</div>
              <small>
                Release {r.released.map(dollars).join(' / ')} · <a href={statementUrl(r)}>Filing check</a>{' '}
                {r.gold.map(dollars).join(' / ')}
              </small>
            </div>
          ))}
        </div>
      </details>
    </>
  );
}
function Accuracy({ inspect }) {
  const positive = results.filter((r) => r.tone === 'positive');
  const error = results.find((r) => r.label !== r.tone);
  return (
    <section id="es-accuracy" tabIndex="-1">
      <div className="ev-heading">
        <h2>How well did DeepSeek Flash read the releases?</h2>
        <span>{study.measured.slice(0, 10)} UTC</span>
      </div>
      <p>
        Fixed test set · All 28 earnings releases in 2025, regardless of filters. One selected English
        excerpt and two quarterly fields per release.
      </p>
      <div className="ev-grid">
        <Stat
          name="Tone agreement"
          value={summary.tone + ' / 28'}
          note={percent(summary.tone, 28) + ' · single reference label'}
        />
        <Stat name="Macro F1" value={summary.macroF1.toFixed(3)} note="Equal weight per class" />
        <Stat name="Exact fields" value={summary.facts + ' / 56'} note="Revenue & net income" />
        <Stat name="Both fields right" value={summary.exact + ' / 28'} note="Preselected table rows" />
      </div>
      <div className="es-classes">
        {classes.map((c) => {
          const group = results.filter((r) => r.label === c);
          return (
            <div key={c}>
              {c}
              <b>
                {group.filter((r) => r.tone === c).length} / {group.length}
              </b>
            </div>
          );
        })}
      </div>
      <p>
        Always choosing the largest reference class would match {summary.majority}/28. Each excerpt had one
        project label set before the run. There was no independent review panel or test of unrestricted
        search across a whole filing.
      </p>
      <p className="ev-note">
        Only {statistics(positive, 1).wins} of the {positive.length} excerpts tagged positive by the model
        were followed by a stock beating the market in one session. Tone describes a selected passage. It
        does not predict the stock price.
      </p>
      {error && (
        <button type="button" onClick={() => inspect(error)}>
          Inspect the {error.ticker} disagreement →
        </button>
      )}
      <LaterCheck />
    </section>
  );
}
function ReactionChart({ rows, n, current, selectRow }) {
  const s = statistics(rows, n);
  if (!s)
    return (
      <p role="status">No events match both filters. Try all seven stocks or clear the second filter.</p>
    );
  const width = Math.max(1, ...rows.map((r) => Math.abs(r.windows[n].spread)));
  const flips = rows.filter((r) => r.windows[n].spread * r.windows[n].car < 0);
  return (
    <>
      <div aria-live="polite" className="ev-grid">
        <Stat
          name="Avg. stock return"
          value={number(s.stock)}
          note={rows.length + ' disclosures · ' + n + 'D'}
        />
        <Stat name="Avg. market return" value={number(s.market)} note="US value-weighted market" />
        <Stat
          name="Avg. excess return"
          value={number(s.spread, ' pp')}
          note={'Median ' + number(s.median, ' pp')}
        />
        <Stat name="Beat the market" value={s.wins + ' / ' + rows.length} note="Strictly positive excess" />
      </div>
      <h3>Excess return by announcement</h3>
      <p>
        Choose a row to check the source and calculation. Bars show percentage points (pp) above or below
        the market.
      </p>
      <div className="es-chart" role="group" aria-label="Event excess returns">
        {rows.map((r) => {
          const value = r.windows[n].spread;
          return (
            <button
              type="button"
              key={r.accession}
              aria-pressed={r === current}
              onClick={() => selectRow(r)}
            >
              <span>{r.ticker}</span>
              <span>{r.acceptedET.slice(5, 10)}</span>
              <span className="es-track" aria-hidden="true">
                <i
                  style={{
                    width: (Math.abs(value) / width) * 49 + '%',
                    [value < 0 ? 'right' : 'left']: '50%',
                    background: value < 0 ? '#aa5539' : '#087977',
                  }}
                />
              </span>
              <span>{number(value, ' pp')}</span>
              {r.title && <small>{r.title}</small>}
            </button>
          );
        })}
      </div>
      <details>
        <summary>Does adjusting for market sensitivity change the result?</summary>
        <p>
          Average cumulative abnormal return (CAR) was {number(s.car)}. For {flips.length} of {rows.length}{' '}
          disclosures, its sign was opposite to the simple excess return. Select a case to compare both
          calculations.
        </p>
        <div className="es-days">
          {flips.map((r) => (
            <button type="button" key={r.accession} onClick={() => selectRow(r)}>
              {r.ticker} · {r.acceptedET.slice(5, 10)}
            </button>
          ))}
        </div>
      </details>
    </>
  );
}
function Method() {
  return (
    <section>
      <h2>How to read this study</h2>
      <p>
        Each filing has equal weight. We include all 72 original 8-K filings in 2025 from these seven
        issuers, with earnings and other filings shown separately. Amendments are excluded. A single
        development can have multiple filings.
      </p>
      <p>
        Timing uses{' '}
        <a href="https://www.sec.gov/search-filings/edgar-application-programming-interfaces">SEC EDGAR</a>{' '}
        acceptance, which may follow the first public release. Before the open, the prior session’s close is
        the starting value. After the close, we start at that day’s close. 1D ends at the first subsequent
        trading close.
      </p>
      <p>
        Excess return in percentage points equals the stock’s close-to-close change minus the compounded US
        market return over the same sessions. We add the daily risk-free rate back to Mkt−RF before
        compounding. The broad market includes these firms.
      </p>
      <p>
        Sources include the{' '}
        <a href="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html">
          Kenneth French Data Library
        </a>{' '}
        and{' '}
        <a href="https://www.kaggle.com/datasets/yash16jr/s-and-p500-daily-update-dataset">
          community daily closes, version 685
        </a>
        . Price adjustments and dividend treatment are not fully documented.
      </p>
      <a href="/events">Open current company news →</a>
    </section>
  );
}
export default function Events({ path = '#events' }) {
  const [, accession, horizon] = path.split('/');
  const linked = all.find((r) => r.accession === accession);
  useEffect(() => {
    if (linked) go('es-choice');
  }, [linked]);
  const [n, setN] = useState(linked && sessions.includes(+horizon) ? +horizon : 1),
    [ticker, setTicker] = useState(''),
    [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState(linked?.accession),
    [earnings, setEarnings] = useState(!linked?.category);
  const rows = (earnings ? results : others).filter(
    (r) => (!ticker || r.ticker === ticker) && (!filter || (earnings ? r.tone : r.category) === filter)
  );
  const current = rows.find((r) => r.accession === chosen) || rows[0];
  const selectRow = (r) => {
    setChosen(r.accession);
    go('es-choice');
  };
  const switchGroup = (value) => {
    setEarnings(value);
    setFilter('');
    setChosen(null);
  };
  return (
    <div className="es">
      <section id="es-list" tabIndex="-1">
        <div className="ev-heading">
          <h2>How did stocks move after a filing?</h2>
          <span>2025 · Magnificent Seven</span>
        </div>
        <p>
          Compare stock returns with the US market over the next 1, 3, 5 or 20 trading days.{' '}
          <button type="button" className="es-link" onClick={() => go('es-accuracy')}>
            See the AI accuracy check ↓
          </button>
        </p>
        <div className="es-days es-groups" role="group" aria-label="Filing group">
          <button type="button" aria-pressed={earnings} onClick={() => switchGroup(true)}>
            Earnings · 28
          </button>
          <button type="button" aria-pressed={!earnings} onClick={() => switchGroup(false)}>
            Other filings · 44
          </button>
          {example && (
            <button
              type="button"
              className="es-link"
              onClick={() => {
                switchGroup(false);
                setTicker('NVDA');
                selectRow(example);
              }}
            >
              Try NVIDIA’s H20 disclosure →
            </button>
          )}
        </div>
        <small>
          {earnings
            ? '28 after-close earnings announcements across 18 dates. Filter by the tone of one excerpt per release.'
            : '44 other filings, including four Tesla delivery updates. Categories summarize the filings. AI tone was assessed on earnings only.'}
        </small>
        <div className="ev-filter">
          <div className="es-days" role="group" aria-label="Trading sessions">
            {sessions.map((d) => (
              <button type="button" key={d} aria-pressed={n === d} onClick={() => setN(d)}>
                {d}D
              </button>
            ))}
          </div>
          <label>
            Stock{' '}
            <select
              value={ticker}
              onChange={(e) => {
                setTicker(e.target.value);
                setChosen(null);
              }}
            >
              <option value="">All seven</option>
              {symbols.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            {earnings ? 'AI tone' : 'Type'}{' '}
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setChosen(null);
              }}
            >
              <option value="">{earnings ? 'All tones' : 'All types'}</option>
              {(earnings ? classes : categories).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <ReactionChart key={[earnings, ticker, filter].join('-')} {...{ rows, n, current, selectRow }} />
        <small>
          Other news, overlapping windows and shared dates limit interpretation. These returns cannot
          isolate the effect of a filing.
        </small>
      </section>
      {current && <Review row={current} n={n} />}
      <Accuracy
        inspect={(r) => {
          switchGroup(true);
          setTicker('');
          selectRow(r);
        }}
      />
      <Method />
    </div>
  );
}
