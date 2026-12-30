import React, { useEffect, useRef, useState } from 'react';
import api from '../../api';
import { TraceLink } from '../evaluation/Trace';
import EventBrief from '../../components/research/EventBrief';
import {
  events,
  topics,
  planFor,
  currenciesFor,
  currencyRelation,
  termsFor,
  termRelation,
  horizons,
  filingCutoff,
  lastClose,
  version,
  symbols,
  otherSymbols,
} from './generated/match';
import { downloadCalculation } from '../../components/research/CalculationRecord';
import { scenario, replay, eventRecord, priceSource } from './eventPortfolio';
import { rateNames, tierNames } from './bondLabels';
import { deliveryComparison, dividendNotice, reviewIndices } from './generated/evidence';
import { wordingNote } from './generated/reading';

const percent = (n) => (n > 0 && n < 0.00005 ? '<0.01%' : (100 * n).toFixed(2) + '%');
const signed = (n, unit = '%') =>
  n == null ? '—' : (n >= 0.005 ? '+' : '') + (Math.abs(n) < 0.005 ? 0 : n).toFixed(2) + unit;
const money = (n) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const sourceLabel = (row) =>
  row.topic
    ? 'SEC 8-K'
    : row.kind === 'sec'
      ? 'SEC filing'
      : row.kind === 'recall'
        ? 'NHTSA recall'
        : 'Company news';
const stamp = (row) => row.at.slice(0, 16).replace('T', ' ') + (row.topic ? ' ET' : ' UTC');
const labels = {
  similar: 'Similar disclosure',
  different_scope: 'Terms or scope may differ',
  mixed: 'Several developments together',
  unclear: 'Not enough detail',
};
const interpretation = {
  export: 'Check the chips, destinations, exemptions and dates covered by each license requirement.',
  earnings:
    'Compare the quarter, expectations and guidance. A change in earnings alone cannot explain the stock move.',
  deliveries:
    'Compare vehicle volumes with expectations and margins. Deliveries alone do not measure profits.',
  ceo: 'Check the effective date, interim role and later board decisions.',
  'ceo-return': 'Read the earlier announcement too. A return to a role differs from a departure.',
  pay: 'Changes to compensation can affect incentives. They do not establish a change in leadership.',
  notes: 'Compare currency, maturities, interest costs and the use of proceeds.',
};
function Source({ row }) {
  return (
    <>
      {row.url && (
        <a href={row.url} target="_blank" rel="noreferrer">
          {sourceLabel(row)} ↗
        </a>
      )}
      {row.supplement && (
        <>
          {' '}
          ·{' '}
          <a href={row.supplement} target="_blank" rel="noreferrer">
            Delivery release ↗
          </a>
        </>
      )}
    </>
  );
}
function Changes({ row, guard }) {
  const updates = guard?.related?.[row.id];
  return updates?.length ? (
    <p className="er-overlap">
      A later notice is linked to this filing.{' '}
      <a href={'/events#history/' + updates[0]}>Review the original and update →</a>
    </p>
  ) : null;
}
function Evidence({ row, plan, guard }) {
  return (
    <header className="er-evidence">
      <div className="er-kicker">
        {row.ticker} · {topics[row.topic] || sourceLabel(row)} ·{' '}
        {row.hypothetical ? 'Hypothetical' : stamp(row)}
      </div>
      <h3>{row.title}</h3>
      {row.topic === 'notes' && (
        <>
          <div className="er-currency">Issue currency · {currenciesFor(row).join(' + ') || 'Unverified'}</div>
          <IssueTerms row={row} />
        </>
      )}
      <Changes row={row} guard={guard} />
      {!row.hypothetical && (
        <div className="er-links">
          <Source row={row} />{' '}
          {row.items?.length > 0 && (
            <span>Items {Array.isArray(row.items) ? row.items.join(', ') : row.items}</span>
          )}
          {row.topic && <span>Accession {row.id}</span>}
        </div>
      )}
      {row.additional && (
        <p className="er-note">
          Also disclosed · {row.additional} The stock move cannot isolate the earnings release.
        </p>
      )}
      {row.hypothetical && <p>This is a stress test. The filings below document past restrictions.</p>}
      {['competition', 'litigation'].includes(row.topic) && (
        <p className="er-overlap">
          Check the jurisdiction, parties and remedy before comparing legal events. Two filings about lawsuits
          can concern different cases. <a href="/evaluation#matching">See matching errors →</a>
        </p>
      )}
      {plan?.related.map((r) => (
        <div className="er-related" key={r.id}>
          <b>
            {r.at > row.at ? 'Later update' : 'Earlier disclosure'} · {r.at.slice(0, 10)}
          </b>{' '}
          {r.title} <Source row={r} />
        </div>
      ))}
      {row.episode === 'nv-ceo' && (
        <small>
          These filings describe a resignation and reinstatement. They do not establish a dismissal or explain
          a market-wide move.
        </small>
      )}
      {row.signal && (
        <small>
          AI headline interpretation · {row.signal.tone}. Wording alone cannot measure market sentiment.
        </small>
      )}
      {row.kind === 'sec' && !plan && (
        <p>Only filing metadata is available. Open the source before drawing conclusions from a form code.</p>
      )}
      {row.brief && <EventBrief brief={row.brief} />}
    </header>
  );
}

function DividendFacts({ row, guard, compact = false }) {
  const f = dividendNotice(row, guard);
  if (!f) return null;
  const label = f.action === 'declare' ? 'Board declared' : 'Company announced';
  const amount = '$' + (f.cents / 100).toFixed(2);
  if (compact)
    return (
      <p>
        {label} {amount} per share · scheduled for {f.payableDate}
      </p>
    );
  return (
    <section className="er-deliveries" aria-label="Dividend notice">
      <div className="er-topline">
        <h4>{label} a cash dividend</h4>
        <a href={f.primary} target="_blank" rel="noreferrer">
          SEC Item 8.01 ↗
        </a>
      </div>
      <dl>
        <div>
          <dt>Per share · USD</dt>
          <dd>{amount}</dd>
        </div>
        <div>
          <dt>Record date</dt>
          <dd>{f.recordDate}</dd>
        </div>
        <div>
          <dt>Scheduled payment</dt>
          <dd>{f.payableDate}</dd>
        </div>
      </dl>
      <p>
        Applies to classes {f.classes.join(', ')}. The filing gives a schedule. It does not confirm payment or
        isolate the dividend’s effect on the share price.
      </p>
      <a href="/evaluation#matching/actions">How we check dividend wording →</a>
    </section>
  );
}
const units = (n) => n.toLocaleString('en-US');
const quarter = (fact) => 'Q' + fact.quarter + ' ' + fact.year;
function DeliveryFacts({ row, guard }) {
  const facts = deliveryComparison(row, events, guard);
  if (!facts) return null;
  const { current, previousQuarter, previousYear } = facts;
  const periods = [
    ['Previous quarter', previousQuarter],
    ['Year earlier', previousYear],
  ];
  return (
    <section className="er-deliveries" aria-label="Quarterly delivery figures">
      <div className="er-topline">
        <h4>Tesla · {quarter(current)}</h4>
        <a href={current.url} target="_blank" rel="noreferrer">
          SEC Exhibit 99.1 ↗
        </a>
      </div>
      <dl>
        <div>
          <dt>Vehicles delivered</dt>
          <dd>{units(current.delivered)}</dd>
        </div>
        <div>
          <dt>Vehicles produced</dt>
          <dd>{units(current.produced)}</dd>
        </div>
        <div>
          <dt>Storage deployed</dt>
          <dd>{current.storageGWh.toFixed(1)} GWh</dd>
        </div>
      </dl>
      <strong>Change in deliveries</strong>
      {periods.map(([name, change]) => (
        <div className="er-period" key={name}>
          <span>{name}</span>
          {change ? (
            <>
              <a href={change.previous.url} target="_blank" rel="noreferrer">
                {quarter(change.previous)} · {units(change.previous.delivered)} ↗
              </a>
              <b>{signed(change.fraction * 100)}</b>
            </>
          ) : (
            <span>No verified comparison</span>
          )}
        </div>
      ))}
      <details>
        <summary>How we compare quarters</summary>
        {periods.map(
          ([name, change]) =>
            change && (
              <p key={name}>
                {name} · ({units(current.delivered)} − {units(change.previous.delivered)}) ÷{' '}
                {units(change.previous.delivered)} = {signed(change.fraction * 100)}
              </p>
            )
        )}
        <p>
          The SEC exhibits give quarterly vehicle counts. We check the totals against the two model groups and
          skip any period without a verified release. These changes describe deliveries only. They do not
          predict the share price.
        </p>
        <a href="/evaluation#matching/exhibits">See how we check exhibits →</a>
      </details>
    </section>
  );
}

function Shock({ position, snapshot, ticker, trial, setTrial }) {
  const { move, custom, origin } = trial;
  const heading = useRef(null);
  useEffect(() => {
    if (origin) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [origin]);
  const [capital, setCapital] = useState('');
  const result = scenario(position?.weight, move, capital);
  if (!snapshot)
    return (
      <p className="er-note">
        No valid portfolio is loaded. <a href="/user">Open a portfolio</a> to see exposure and replay your
        holdings.
      </p>
    );
  if (!position)
    return (
      <p className="er-note">
        No direct position in {ticker}. Supplier, industry and fund exposures are outside this calculation.
      </p>
    );
  return (
    <section className="er-shock" aria-label="Direct stock scenario" ref={heading} tabIndex={-1}>
      <div className="er-controls">
        <label>
          If {position.tickers.join(' + ')} moves
          <select
            aria-label="Event scenario move"
            value={custom ? 'custom' : move}
            onChange={(e) => {
              setTrial({
                custom: e.target.value === 'custom',
                move: e.target.value === 'custom' ? '' : e.target.value,
              });
            }}
          >
            {[-20, -10, -5, -2, 2, 5, 10, 20].map((x) => (
              <option key={x} value={x}>
                {x > 0 ? '+' : ''}
                {x}%
              </option>
            ))}
            <option value="custom">Custom %</option>
          </select>
        </label>
        {custom && (
          <label>
            Change (%)
            <input
              type="number"
              value={move}
              min="-100"
              max="100"
              step="any"
              placeholder="-7.5"
              onChange={(e) => setTrial({ custom: true, move: e.target.value })}
            />
          </label>
        )}
        <label>
          Portfolio value (USD)
          <input
            type="number"
            min=".01"
            max="1000000000000"
            step="any"
            placeholder="Optional"
            value={capital}
            onChange={(e) => setCapital(e.target.value)}
          />
        </label>
      </div>
      <div className="er-answer" aria-live="polite">
        <span>Direct portfolio change</span>
        {origin && (
          <small>
            Reusing the rounded {ticker} return over {origin.n}D after{' '}
            <a href={origin.row.url} rel="noreferrer" target="_blank">
              {origin.row.at.slice(0, 10)} ↗
            </a>
            . Only this issuer moves here.
          </small>
        )}
        {result.impact == null ? (
          <p>Enter a move from −100% to +100%.</p>
        ) : (
          <>
            <strong>
              {percent(position.weight)} held × {result.move}% = {result.impact.toFixed(2)} pp
            </strong>
            {result.amount != null && (
              <span>
                {money(result.amount)} on {money(result.usd)}
              </span>
            )}
          </>
        )}
        {capital !== '' && result.usd == null && <p>Use a positive value up to $1 trillion.</p>}
        <small>
          Hypothetical change in percentage points (pp). All other stocks stay flat. No trades or saved
          changes.{result.amount != null && ' Dollar amounts use the full weight before rounding.'}
        </small>
      </div>
    </section>
  );
}

function ReviewButton({ plan, capabilities, onReviewed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reply, setReply] = useState(null);
  const eligible = reviewIndices(plan.anchor, plan.history);
  const checks = (
    <>
      <a href="/evaluation#matching/subjects">How we check for a clear subject →</a>
      {' · '}
      <a href="/evaluation#matching/actions">Check event wording →</a>
    </>
  );
  if (!eligible.length)
    return (
      <small>
        No model review. Open the SEC filing to check what was announced. {plan.history.length > 0 && checks}
      </small>
    );
  if (!capabilities?.live_enabled)
    return (
      <small>
        Local matching · No model call. Signed-in accounts with AI enabled can request a separate comparison
        review. {checks}
      </small>
    );
  async function review() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(
        '/assistant/agent',
        { kind: 'event_risk', event_id: plan.anchor.id, horizon: plan.horizon, mode: 'llm', consent: true },
        { timeout: 30000 }
      );
      if (
        data.kind !== 'event_risk' ||
        data.event_id !== plan.anchor.id ||
        data.horizon !== plan.horizon ||
        !Array.isArray(data.reviews) ||
        data.reviews.length !== plan.history.length ||
        !plan.history.every(
          (row, i) =>
            data.reviews[i]?.id === row.id &&
            Object.hasOwn(labels, data.reviews[i].assessment) &&
            (eligible.includes(i)
              ? data.reviews[i].basis !== 'missing'
              : data.reviews[i].basis === 'missing' && data.reviews[i].assessment === 'unclear')
        )
      )
        throw Error();
      setReply(data);
      onReviewed(data.reviews);
    } catch (e) {
      setError(
        e.response?.status === 429
          ? 'Review limit reached. Try again later.'
          : 'AI review unavailable. Your local comparisons are still here.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="er-ai">
      {eligible.length < plan.history.length && (
        <p>
          Only {eligible.length} of {plan.history.length} comparisons identify both subjects. The others stay
          out of the model review. {checks}
        </p>
      )}
      {reply ? (
        <>
          <strong>{reply.model} · comparison review</strong>
          <p>
            AI labels compare public summaries. A local check can flag a denial, a plan or a different
            dividend action. All prior cases remain visible.{' '}
            <a href="/evaluation#matching/actions">See examples →</a>
          </p>
          <TraceLink data={reply} />
        </>
      ) : (
        <>
          <button type="button" disabled={busy} onClick={review}>
            {busy ? 'Checking summaries…' : 'Review comparisons with ' + capabilities.provider}
          </button>
          <small>
            One model call uses your account allowance. Only public summaries, issuer, topic and dates go to
            the provider. Holdings, amounts, price moves and your question stay out.
          </small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function IssueTerms({ row, anchor }) {
  const fact = termsFor(row);
  if (!fact) return <p>Bond terms have not been verified.</p>;
  const relation = anchor && termRelation(anchor, row);
  return (
    <div className="er-terms">
      <span>
        {rateNames[fact.structure]} · {tierNames[fact.priority]}
      </span>
      <span>
        Longest original term ≈ {fact.years} years · Last maturity {fact.lastDue}
      </span>
      {relation && (
        <strong>
          {relation.sameRate ? 'Same rate type' : 'Different rate type'}
          {' · '}
          {relation.distance
            ? 'Term gap ≈ ' + relation.distance + (relation.distance === 1 ? ' year' : ' years')
            : 'Same approximate term'}
          {relation.tier === 'different' && ' · Different priority'}
          {relation.tier === 'unknown' && ' · Priority comparison unavailable'}
        </strong>
      )}
    </div>
  );
}

function ReplayCard({ row, anchor, n, snapshot, panel, review, selected, onTest, guard }) {
  const result = replay(snapshot, row, n, panel);
  const caution = !selected && wordingNote(anchor, row);
  const relation = anchor && currencyRelation(anchor, row);
  const driver = result?.parts
    .filter((x) => x.change != null)
    .sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp))[0];
  const joint = row.ticker === 'GOOGL' && snapshot?.issuers.get('GOOGL')?.tickers.includes('GOOG');
  const sameIssuer = events.filter(
    (x) =>
      x.id !== row.id &&
      !guard?.held?.includes(x.id) &&
      x.ticker === row.ticker &&
      x.at.slice(0, 10) >= row.base &&
      x.at.slice(0, 10) <= result?.end &&
      x.at >= row.at
  );
  return (
    <article
      className="er-card"
      aria-label={(selected ? 'Selected event' : 'Prior event') + ' ' + row.at.slice(0, 10)}
    >
      <div className="er-topline">
        <b>
          {row.at.slice(0, 10)} · {selected ? 'Selected event' : 'Prior event'}
        </b>
        <div>
          <Source row={row} />
        </div>
      </div>
      {relation && (
        <div className={'er-currency er-currency-' + relation}>
          {currenciesFor(row).join(' + ') || 'Unverified'} ·{' '}
          {
            {
              exact: 'Same currencies',
              partial: 'Some currencies in common',
              different: 'Different currencies · context only',
              unknown: 'Missing terms · context only',
            }[relation]
          }
        </div>
      )}
      {!selected && row.topic === 'notes' && <IssueTerms row={row} anchor={anchor} />}
      {!selected && <p>{row.title}</p>}
      {!selected && <Changes row={row} guard={guard} />}
      {!selected && row.additional && <p className="er-overlap">Also disclosed · {row.additional}</p>}
      {!selected && row.additional && <DividendFacts row={row} guard={guard} compact />}
      {caution && (
        <p className="er-overlap">
          <b>Check the wording.</b> {caution} <a href="/evaluation#matching/actions">See why →</a>
        </p>
      )}
      {review && (
        <strong className="er-flag">
          {review.basis === 'missing'
            ? 'Skipped locally'
            : review.basis === 'filing'
              ? 'SEC cross-check'
              : review.basis === 'wording'
                ? 'Wording check'
                : 'AI review'}{' '}
          · {labels[review.assessment]}
          {review.basis === 'wording' &&
            review.model_assessment === 'similar' &&
            ' (AI initially marked comparable)'}
        </strong>
      )}
      {result ? (
        <>
          <small>
            Closing prices · {row.base} → {result.end} · {n} session{n === 1 ? '' : 's'}
          </small>
          {snapshot && result.outside.length > 0 && (
            <div className="er-overlap">
              {percent(result.coverage)} covered · {result.outside.join(', ')} held flat because verified
              moves are unavailable. No reweighting.
              {!result.coverage && ' Only the issuer return is shown.'}
            </div>
          )}
          <div className="er-stats">
            <div>
              {row.ticker} return<strong>{signed(result.move)}</strong>
            </div>
            {result.total != null && (
              <>
                <div>
                  {joint ? 'Alphabet' : 'Issuer'} contribution<strong>{signed(result.issuer, ' pp')}</strong>
                </div>
                <div className="er-total">
                  Portfolio replay<strong>{signed(result.total)}</strong>
                </div>
              </>
            )}
          </div>
          {driver && Math.abs(driver.pp) >= 0.005 && (
            <small>
              Largest contribution by size ·{' '}
              <b>
                {driver.ticker} {signed(driver.pp, ' pp')}
              </b>
              . All other positions combined {signed(result.total - driver.pp, ' pp')}.
            </small>
          )}
          {sameIssuer.length > 0 && (
            <div className="er-overlap">
              Other {row.ticker} filings near this window ·{' '}
              {sameIssuer.map((x) => (
                <a key={x.id} href={x.url} target="_blank" rel="noreferrer">
                  {topics[x.topic]} {x.at.slice(5, 10)} ↗{' '}
                </a>
              ))}
            </div>
          )}
          {result.parts.length > 0 && (
            <details>
              <summary>How each holding contributed</summary>
              <div className="er-table">
                <table>
                  <thead>
                    <tr>
                      <th>Stock</th>
                      <th>Weight</th>
                      <th>Return</th>
                      <th>Impact</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.parts.map((x) => (
                      <tr key={x.ticker}>
                        <th scope="row">{x.ticker}</th>
                        <td>{percent(x.weight)}</td>
                        <td>{x.change == null ? 'Held flat' : signed(x.change)}</td>
                        <td>{signed(x.pp, ' pp')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <small>
                Sum each starting weight × its own return. Figures are rounded for display.{' '}
                {joint && 'Both Alphabet share classes use their own closing prices.'}
              </small>
            </details>
          )}
          <div className="er-case-actions">
            {snapshot?.issuers.has(row.ticker) && Math.abs(result.move) <= 100 && (
              <button
                type="button"
                onClick={() => onTest({ move: result.move.toFixed(2), custom: true, origin: { n, row } })}
              >
                Test {signed(result.move)} on {joint ? 'Alphabet' : row.ticker} alone
              </button>
            )}
            {row.at.startsWith('2025') && (
              <a className="er-study" href={'/evaluation#events/' + row.id + '/' + n}>
                2025 market study · earlier data edition ↗
              </a>
            )}
          </div>
        </>
      ) : (
        <p className="er-muted">
          The {n}-session window is incomplete at {lastClose}. No return is shown.
        </p>
      )}
    </article>
  );
}

// Request a single horizon-wide panel, never a symbol or a list of user holdings.
const loaders = {
  1: () => import('./panels/returns1.json'),
  3: () => import('./panels/returns3.json'),
  5: () => import('./panels/returns5.json'),
  20: () => import('./panels/returns20.json'),
};
function Comparisons({ plan, snapshot, capabilities, onTest, trial, guard }) {
  const [reviews, setReviews] = useState([]);
  const { anchor, history, horizon: n, date, skipped } = plan;
  const [panel, setPanel] = useState(null);
  const [retry, setRetry] = useState(0);
  const load = Boolean(snapshot?.extended);
  useEffect(() => {
    if (!load) return;
    let mounted = true;
    loaders[n]()
      .then(({ default: value }) => {
        if (value?.vintage !== version || value?.horizon !== n) throw Error();
        if (mounted) setPanel(value);
      })
      .catch(() => {
        if (mounted) setPanel(false);
      });
    return () => {
      mounted = false;
    };
  }, [load, n, retry]);
  if (load && panel === null) return <p role="status">Loading the {n}-session stock returns…</p>;
  return (
    <>
      {load && panel === false && (
        <div className="er-note" role="alert">
          Additional stock returns are unavailable. Only the seven issuers can be replayed.{' '}
          <button
            type="button"
            onClick={() => {
              setPanel(null);
              setRetry((r) => r + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}
      {snapshot && (
        <div className="er-coverage">
          Each covered stock uses its own price change. Any unpriced positions are listed with each result.
        </div>
      )}
      {history.length > 0 ? (
        <>
          {anchor.topic === 'notes' ? (
            <div className="er-bond-reason">
              <b>
                {history.some((r) => currencyRelation(anchor, r) === 'exact')
                  ? 'Same currencies first'
                  : 'No earlier offering with the same verified currencies'}
              </b>
              <p>
                For the same currencies, we check repayment priority, rate type and the longest original term.
                Each window ended before {date}. Similar terms cannot predict the stock move.
              </p>
              <a href="/evaluation#matching/terms">See how this rule was tested →</a>
            </div>
          ) : (
            <p>
              Up to three earlier {anchor.ticker} announcements tagged “{topics[anchor.topic]}”, most recent
              first. Each window ended before {date}.
            </p>
          )}
          <div className="er-card-list">
            {history.map((r, i) => (
              <ReplayCard
                key={r.id}
                guard={guard}
                row={r}
                anchor={anchor}
                n={n}
                snapshot={snapshot}
                panel={panel}
                onTest={onTest}
                review={reviews[i]}
              />
            ))}
          </div>
          <ReviewButton plan={plan} capabilities={capabilities} onReviewed={setReviews} />
        </>
      ) : (
        <p className="er-note">
          No comparable earlier {anchor.ticker} disclosure has a separate, complete {n}-session window in this
          collection before {date}. No proxy was substituted.
        </p>
      )}
      {Object.values(skipped).some(Boolean) && (
        <small>
          Excluded earlier cases · {skipped.incomplete} incomplete at the time · {skipped.episode} same
          episode · {skipped.overlap} overlapping · {skipped.older} outside the first three.
          {skipped.held > 0 && (
            <>
              {' '}
              {skipped.held} on hold. <a href="/events#history/check">See pending verification →</a>
            </>
          )}
        </small>
      )}
      {!anchor.hypothetical && (
        <div className="er-actual">
          <h4>What followed the selected filing</h4>
          <p>Shown separately with hindsight. These returns played no part in matching.</p>
          <ReplayCard
            row={anchor}
            n={n}
            snapshot={snapshot}
            panel={panel}
            onTest={onTest}
            guard={guard}
            selected
          />
        </div>
      )}
      <div className="er-export">
        <button
          type="button"
          onClick={() => downloadCalculation(eventRecord(plan, snapshot, panel, trial, reviews, guard))}
        >
          Download calculation (JSON)
        </button>
        <small>
          Created on this device. Includes citations, assumptions and{' '}
          {snapshot ? 'your exact holding weights. Keep this file private.' : 'the available returns.'} Your
          dollar amount stays out of the file.
        </small>
      </div>
    </>
  );
}

export default function EventRisk({ row, snapshot, capabilities, initialHorizon = 1, assumed, guard }) {
  const [n, setN] = useState(initialHorizon);
  const [trial, setTrial] = useState({ move: assumed || '-5', custom: Boolean(assumed) });
  const plan = planFor(row.id, n, guard);
  return (
    <div className="er-result">
      <Evidence row={row} plan={plan} guard={guard} />
      {plan && row.additional && <DividendFacts row={row} guard={guard} />}
      {plan && row.topic === 'deliveries' && <DeliveryFacts row={row} guard={guard} />}
      <Shock
        position={snapshot?.issuers.get(row.ticker)}
        snapshot={snapshot}
        ticker={row.ticker}
        trial={trial}
        setTrial={setTrial}
      />
      {plan ? (
        <section className="er-history" aria-label="Historical portfolio replay">
          <div className="er-topline">
            <h3>Replay past events with today’s weights</h3>
            <div className="er-tabs" role="group" aria-label="Trading sessions">
              {horizons.map((h) => (
                <button key={h} aria-pressed={h === n} type="button" onClick={() => setN(h)}>
                  {h}D
                </button>
              ))}
            </div>
          </div>
          <p>
            {interpretation[row.topic] ||
              'Compare the circumstances, terms and effective dates in the filings.'}
          </p>
          <Comparisons
            key={[n, plan.anchor.id, ...plan.history.map((r) => r.id)].join('/')}
            guard={guard}
            plan={plan}
            onTest={setTrial}
            trial={trial}
            snapshot={snapshot}
            capabilities={capabilities}
          />
          <details className="er-method">
            <summary>Sources, matching rules and calculations</summary>
            <p>
              We indexed {events.length} original Form 8-K filings for seven US issuers, from 2025 through{' '}
              {filingCutoff}, plus four earlier NVIDIA disclosures included in that count. Each label was
              assigned from the filing or exhibit.{' '}
              <a
                href="https://www.sec.gov/search-filings/edgar-application-programming-interfaces"
                rel="noreferrer"
                target="_blank"
              >
                SEC EDGAR ↗
              </a>
            </p>
            <p>
              We require the same issuer and event type. Linked updates count once. Candidate windows cannot
              overlap each other. The comparison uses SEC acceptance in New York, which may follow the first
              public news. If trading has started, the window begins at that day’s close and misses any
              earlier move.
            </p>
            {row.topic === 'notes' && (
              <p>
                For notes, we read principal currencies in the SEC filing. The full currency set ranks first,
                then partial overlap, then other or unverified currencies. For identical sets we move known
                priority conflicts down, prefer the same rate type, then confirmed equal priority, then a
                closer term. The newest filing breaks ties. A single floating tranche counts as floating. Term
                is the final maturity year minus the issue year, an approximation unrelated to remaining life.
                We never infer seniority from silence. Prices and AI answers cannot change this order.
              </p>
            )}
            <p>
              Return = (end close ÷ start close − 1) × 100. Replay uses fixed starting weights, with no
              rebalancing, taxes or fees. The issuer contribution is part of the total. For a direct test both
              Alphabet classes take the chosen shock.
            </p>
            <p>
              <a href={priceSource} target="_blank" rel="noreferrer">
                Daily close data · version {version} ↗
              </a>{' '}
              through {lastClose}. The panel covers up to {symbols.length + otherSymbols.length} stocks.
              Missing closes, zero volume and daily moves above 60% in magnitude are excluded. Community
              series. Dividend and split treatment is unverified.{' '}
              <a
                href="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html"
                target="_blank"
                rel="noreferrer"
              >
                Trading dates cross-checked ↗
              </a>{' '}
              through 2026-10-30.
            </p>
            <a
              href="https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/tree/main/evals/events/risk"
              target="_blank"
              rel="noreferrer"
            >
              Reproduce this study ↗
            </a>{' '}
            · <a href="/evaluation#matching">Inspect matching accuracy →</a>
          </details>
        </section>
      ) : (
        <p className="er-note">
          There is no verified event type for this source in the SEC collection. Historical matching is
          unavailable. Try one of the reviewed filings above.
        </p>
      )}
      <small>
        Other news and market moves can affect every window. A replay cannot establish cause, predict prices
        or reconstruct what you actually held then.
      </small>
    </div>
  );
}
