import React, { useEffect, useState } from 'react';
import { readExposure } from '../../utils/draft';
import api from '../../api';
import { useFeed } from '../../components/research/EventWatch';
import { events, horizons, topics, filingCutoff, verifiedFiling, currenciesFor } from './generated/match';
import { snapshotFor } from './eventPortfolio';
import { availableSources, searchEvents, sourceFor } from './eventSearch';
import EventRisk from './EventRisk';
import './eventRisk.css';

export { findBriefs, eventQuestion } from './eventSearch';

const latest = (ticker, topic, currency) =>
  events.find(
    (x) => x.ticker === ticker && x.topic === topic && (!currency || currenciesFor(x).join() === currency)
  )?.id;
const examples = [
  ['nvda-export', 'NVIDIA export limits'],
  [latest('TSLA', 'deliveries'), 'Tesla deliveries'],
  [latest('AAPL', 'earnings'), 'Apple earnings'],
  [latest('NVDA', 'ceo'), 'NVIDIA CEO change'],
  [latest('AMZN', 'notes', 'USD'), 'Amazon USD bonds'],
  [latest('GOOGL', 'notes', 'EUR'), 'Alphabet EUR bonds'],
  ['0001652044-25-000040', 'Alphabet dividend'],
];
function fromPortfolio(portfolio, label) {
  return { snapshot: snapshotFor(portfolio), label };
}
function describe(row, positions) {
  return (
    row.ticker +
    (positions?.has(row.ticker) ? ' · held' : '') +
    ' · ' +
    row.at.slice(0, 10) +
    ' · ' +
    (topics[row.topic] || row.title)
  );
}
// Ambiguous or unsupported numeric instructions need clarification. In
// particular, never report a 1D replay for a user who asked for 10D.
function schedule(q, requested) {
  if (requested != null) return horizons.includes(Number(requested)) ? Number(requested) : null;
  const unit =
    /(?:\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*-?\s*(?:d\b|(?:trading )?(?:day|session)s?\b|(?:个)?交易日|天|weeks?\b|months?\b|周|个月)/gi;
  const found = q.match(unit) || [];
  if (!found.length) return 1;
  if (
    found.length > 1 ||
    /(?<![\d.-])\d{1,3}\s*(?:\/|,|-|–|or|to|and|或|和|到|至)\s*\d+\s*(?:d\b|(?:trading )?(?:days?|sessions?)|个?交易日|天)/i.test(
      q
    )
  )
    return null;
  if (/(?:weeks?|months?|周|个月)/i.test(found[0])) return null;
  const amount = found[0].match(/^(?:[\d.]+|[一二两三四五六七八九十]+)/)[0];
  const n = { 一: 1, 三: 3, 五: 5, 二十: 20 }[amount] || Number(amount);
  return horizons.includes(n) ? n : null;
}
function assumedShock(q) {
  const error = {
    error:
      'Choose a single hypothetical move between −100% and +100%, for example “NVIDIA export limits, −5%”.',
  };
  const signs = q.match(/%/g);
  if (!signs)
    return /(?:跌|涨|下降|跌幅|涨幅|\b(?:drop|fall|rise|gain)s?(?: by)?)\s*[+-]?\d|\d\s*(?:bps?\b|basis points)/i.test(
      q
    )
      ? error
      : {};
  const figure = q.match(/([+-]?)\s*(\d+(?:\.\d+)?|\.\d+)\s*%/);
  if (signs.length !== 1 || !figure) return error;
  const prefix = q.slice(0, figure.index).trim();
  if (/[+−\-.]$/.test(prefix) || (/\d,$/.test(prefix) && !figure[1])) return error;
  const direction = prefix.match(
    /(?:\b(fall(?:s)?|fell|drop(?:s)?|decline(?:s)?|down|rise(?:s)?|rose|gain(?:s)?|up)\s*(?:by)?|下跌|跌|下降|上涨|涨|涨幅|跌幅)$/i
  );
  const sign = figure[1] && (figure[1] === '-' ? -1 : 1);
  const implied = direction && (/rise|rose|gain|up|涨/i.test(direction[0]) ? 1 : -1);
  if ((!sign && !implied) || (sign && implied && sign !== implied)) return error;
  const val = (sign || implied) * Number(figure[2]);
  return Number.isFinite(val) && Math.abs(val) <= 100 ? { assumed: String(val) } : error;
}
export default function EventResearch({
  question = '',
  eventId = '',
  exposure,
  capabilities,
  requestedHorizon,
}) {
  const { data, failed } = useFeed();
  const [workspace, setWorkspace] = useState(null);
  const [input, setInput] = useState(question);
  const [query, setQuery] = useState(question);
  const [selected, setSelected] = useState(eventId);
  const [chosenDays, setChosenDays] = useState(null);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState(!eventId && !question ? 'held' : 'all');
  useEffect(() => {
    if (exposure) {
      const snapshot = readExposure(exposure);
      setWorkspace(
        snapshot
          ? fromPortfolio(snapshot.portfolio, snapshot.label || 'Selected holdings')
          : { expired: true }
      );
      return;
    }
    let active = true;
    api
      .get('/overview')
      .then(({ data }) => {
        const report = data.latest_run?.report;
        const portfolio = report
          ? { tickers: report.stock_tickers, weights: report.allocations }
          : data.portfolio;
        if (active)
          setWorkspace(
            fromPortfolio(
              portfolio,
              data.example?.precomputed ? 'Sample portfolio' : 'Latest saved portfolio'
            )
          );
      })
      .catch(() => {
        if (active) setWorkspace({ snapshot: null });
      });
    return () => {
      active = false;
    };
  }, [exposure]);

  const historyLink = <a href="/evaluation#events">Historical event study</a>;
  if (workspace?.expired)
    return (
      <>
        <p role="alert">
          The temporary weights expired. Reopen the event from your portfolio to use those weights.
        </p>
        {historyLink}
      </>
    );
  if (!workspace || (!data && !failed))
    return (
      <>
        <p role="status">Checking sources and portfolio…</p>
        {historyLink}
      </>
    );
  const snapshot = workspace.snapshot;
  const positions = snapshot?.issuers;
  const sources = availableSources(data, failed);
  const offline = failed || data?.status === 'unavailable';
  const warming = !offline && (!data || data.status === 'warming');
  const search = searchEvents(query, sources, positions, data?.filingGuard);
  const pool = Array.from(new Map([...sources, ...events].map((x) => [x.id, x])).values());
  const scope = filter === 'held' && !positions?.size ? 'all' : filter;
  const list = query
    ? search.matches?.filter((r) => !r.hypothetical) || []
    : pool.filter(
        (r) => scope === 'all' || (scope === 'held' ? positions?.has(r.ticker) : r.ticker === scope)
      );
  const picked =
    sources.find((x) => x.id === selected) ||
    verifiedFiling(data?.events?.find((x) => x.id === selected && x.current && !offline));
  const starter =
    selected === 'risk'
      ? events.find((x) => x.topic === 'earnings' && positions?.has(x.ticker)) || null
      : null;
  const choice =
    selected === 'risk'
      ? starter
      : selected
        ? sourceFor(selected, sources) || picked
        : query
          ? search.matches?.[0]
          : list[0];
  const normalized = query.normalize('NFKC').replaceAll('−', '-');
  const { assumed, error } = assumedShock(normalized);
  const horizon = chosenDays ?? schedule(normalized, revision === 0 ? requestedHorizon : null);
  const row = error || !horizon ? null : choice;
  const delayed = data?.sources?.filter((s) => !s.ok).map((s) => s.ticker + ' · ' + s.name) || [];
  const guard = data?.filingGuard;

  function choose(id, scope = 'all') {
    setChosenDays(null);
    setInput('');
    setQuery('');
    setFilter(scope);
    setSelected(id);
    setRevision((r) => r + 1);
  }
  function submit(e) {
    e.preventDefault();
    setChosenDays(null);
    setQuery(input.trim());
    setFilter('all');
    setSelected('');
    setRevision((r) => r + 1);
  }
  return (
    <div className="eb-panel er-panel">
      <div className="er-head">
        <div className="er-kicker">EVENT RISK · MAGNIFICENT SEVEN</div>
        <span>{snapshot ? workspace.label : 'No portfolio loaded'}</span>
      </div>
      <form onSubmit={submit} aria-label="Find announcements">
        <input
          aria-label="Search event evidence"
          value={input}
          placeholder="Try “NVIDIA export limits” or “Amazon USD bonds”"
          maxLength={200}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit">Find evidence</button>
      </form>
      <div className="eb-choices">
        {examples
          .filter(([id]) => id)
          .map(([id, title]) => (
            <button type="button" key={id} aria-pressed={row?.id === id} onClick={() => choose(id)}>
              {title}
            </button>
          ))}
        {positions?.size > 0 && (
          <button type="button" onClick={() => choose('', 'held')} aria-pressed={scope === 'held'}>
            My holdings
          </button>
        )}
      </div>
      <div className="er-picker">
        {!query && (
          <select
            aria-label="Filter announcements by company"
            className="er-filter"
            value={scope}
            onChange={(e) => choose('', e.target.value)}
          >
            <option value="all">All seven companies</option>
            {positions?.size > 0 && <option value="held">My holdings</option>}
            {['AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'NVDA', 'TSLA'].map((x) => (
              <option value={x} key={x}>
                {x}
                {positions?.has(x) ? ' · held' : ''}
              </option>
            ))}
          </select>
        )}
        <select
          disabled={!list.length}
          aria-label="Choose announcement"
          value={list.some((x) => x.id === row?.id) ? row.id : ''}
          onChange={(e) => {
            setSelected(e.target.value);
            setRevision((r) => r + 1);
          }}
        >
          <option disabled value="">
            {row?.hypothetical
              ? 'Hypothetical event'
              : !list.length
                ? 'No matching filings'
                : 'Choose a filing or news item'}
          </option>
          {list.map((r) => (
            <option value={r.id} key={r.id}>
              {describe(r, positions)}
            </option>
          ))}
        </select>
        {query && (
          <button type="button" onClick={() => choose('risk')}>
            Clear search
          </button>
        )}
      </div>
      <small>
        {query ? (search.matches?.length || 0) + ' matches · ' : ''}
        {events.length} SEC filings indexed through {filingCutoff} · <a href="/events">News &amp; filings</a>{' '}
        · <a href="/events#history">Filing changes</a> · {historyLink}
      </small>
      {offline ? (
        <p role="alert" className="eb-warning">
          Live sources unavailable. Only the historical SEC collection can be checked.
        </p>
      ) : warming ? (
        <p role="status">Checking live sources…</p>
      ) : data?.status === 'partial' ? (
        <p className="eb-warning">
          Some feeds are delayed. {delayed.length > 0 && <span>{delayed.join(', ')}. </span>}Only current
          items and the dated SEC collection are available.
        </p>
      ) : null}
      {row && guard?.held?.includes(row.id) ? (
        <p className="er-note" role="alert">
          This filing needs verification. Comparisons are paused.{' '}
          <a href={'/events#history/' + row.id}>Inspect the change →</a>
        </p>
      ) : row ? (
        <EventRisk
          key={row.id + '-' + revision + '-' + (guard?.held || []).join(',')}
          row={row}
          guard={guard}
          assumed={assumed}
          initialHorizon={horizon}
          snapshot={snapshot}
          capabilities={capabilities}
        />
      ) : !horizon && choice && !error ? (
        <div className="er-note">
          <p role="alert">Choose one supported window to replay this event. No return has been calculated.</p>
          <div className="er-tabs" role="group" aria-label="Choose trading sessions">
            {horizons.map((n) => (
              <button type="button" key={n} onClick={() => setChosenDays(n)}>
                {n}D
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="er-note" role="status">
          {error ||
            (selected === 'risk'
              ? 'Select an announcement above to start.'
              : selected
                ? warming
                  ? 'Looking up this reference…'
                  : 'This reference is unavailable. Choose another event.'
                : search.error || 'Choose an event above.')}
        </p>
      )}
    </div>
  );
}
