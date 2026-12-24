import React, { useEffect, useState } from 'react';
import { readExposure } from '../../utils/draft';
import api from '../../api';
import { useFeed } from '../../components/research/EventWatch';
import { events, horizons, topics, filingCutoff, verifiedFiling } from './generated/match';
import { snapshotFor } from './eventPortfolio';
import { availableSources, searchEvents, sourceFor } from './eventSearch';
import EventRisk from './EventRisk';
import './eventRisk.css';

export { findBriefs, eventQuestion } from './eventSearch';

const latest = (ticker, topic) => events.find((x) => x.ticker === ticker && x.topic === topic).id;
const examples = [
  ['nvda-export', 'NVIDIA export limits'],
  [latest('TSLA', 'deliveries'), 'Tesla deliveries'],
  [latest('AAPL', 'earnings'), 'Apple earnings'],
  [latest('NVDA', 'ceo'), 'NVIDIA CEO change'],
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
function schedule(question, requested) {
  const n = Number(
    question
      .match(
        /\b(1|3|5|20)\s*[- ]?(?:d\b|(?:trading )?(?:day|session)s?\b)|(?<!\d)(1|3|5|20)\s*(?:个)?交易日/i
      )?.[0]
      .match(/\d+/)?.[0]
  );
  return horizons.includes(n) ? n : horizons.includes(requested) ? requested : 1;
}
function assumedShock(q) {
  const figures = q.match(/[+-]?\d+(?:\.\d+)?\s*[%％]/g);
  if (!figures) return {};
  const m = q.match(
    /(fall(?:s)?|fell|drop(?:s)?|decline(?:s)?|rise(?:s)?|rose|gain(?:s)?|下跌|跌|下降|上涨|涨)\s*(?:by\s+)?(\d+(?:\.\d+)?)\s*[%％]/i
  );
  const val = m
    ? (/rise|rose|gain|涨/i.test(m[1]) ? 1 : -1) * Number(m[2])
    : Number(figures[0].replace(/[\s%％]/g, ''));
  if (
    figures.length !== 1 ||
    (!m && !/^[+-]/.test(figures[0])) ||
    !Number.isFinite(val) ||
    Math.abs(val) > 100
  )
    return {
      error:
        'Choose a single hypothetical move between −100% and +100%, for example “NVIDIA export limits, −5%”.',
    };
  return { assumed: String(val) };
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
  if (!workspace)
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
  const search = searchEvents(query, sources, positions);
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
  const { assumed, error } = assumedShock(query.replaceAll('−', '-'));
  const row = error ? null : choice;

  function choose(id, scope = 'all') {
    setInput('');
    setQuery('');
    setFilter(scope);
    setSelected(id);
    setRevision((r) => r + 1);
  }
  function submit(e) {
    e.preventDefault();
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
          placeholder="Try “NVIDIA export limits” or “Apple news”"
          maxLength={200}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit">Find evidence</button>
      </form>
      <div className="eb-choices">
        {examples.map(([id, title]) => (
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
        · {historyLink}
      </small>
      {offline ? (
        <p role="alert" className="eb-warning">
          Live sources unavailable. Only the historical SEC collection can be checked.
        </p>
      ) : warming ? (
        <p role="status">Checking live sources…</p>
      ) : data?.status === 'partial' ? (
        <p className="eb-warning">
          Some feeds are delayed. Only current items and the dated SEC collection are available.
        </p>
      ) : null}
      {row ? (
        <EventRisk
          key={row.id + '-' + revision}
          row={row}
          assumed={assumed}
          initialHorizon={schedule(query, revision === 0 ? requestedHorizon : null)}
          snapshot={snapshot}
          capabilities={capabilities}
        />
      ) : (
        <p className="er-note">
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
