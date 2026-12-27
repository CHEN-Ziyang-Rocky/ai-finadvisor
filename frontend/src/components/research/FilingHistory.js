import React, { useEffect, useState } from 'react';
import './filingHistory.css';

const filters = {
  pending: 'Review queue',
  amendment: 'Amendments',
  withdrawal: 'Withdrawal requests',
  check: 'Verify changes',
  studied: 'In study',
  all: 'All filings',
};
const names = { ...filters, reference: 'Reference', rescind: 'Request to reverse a withdrawal request' };
const statuses = {
  pending: 'Pending review',
  amendment: 'Amendment',
  withdrawal: 'Withdrawal requested',
  check: 'Needs verification',
  studied: 'In historical study',
};
const stamp = (n) => (n ? new Date(n).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'Not checked');
const source = (href) =>
  typeof href === 'string' &&
  /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/(?:\d{18}\/[\w.-]+|\d{10}-\d{2}-\d{6}\.txt)$/.test(
    href
  );
const categories = {
  '8-K': 'Current report',
  '10-Q': 'Quarterly report',
  '10-K': 'Annual report',
  'S-8 POS': 'Post-effective amendment to Form S-8',
  'POS AM': 'Post-effective registration amendment',
  POSASR: 'Post-effective shelf registration amendment',
  RW: 'Registration withdrawal request',
  AW: 'Amendment withdrawal request',
  'RW WD': 'Request to withdraw an RW',
  'AW WD': 'Request to withdraw an AW',
};
const changes = {
  changed: 'Index or document changed',
  absent: 'Missing from a covered index',
  recheck: 'Still absent on another check',
  restored: 'Seen again',
  footerVerified: 'Filing content verified',
};
const titles = {
  doc: 'Document',
  accepted: 'Acceptance',
  filed: 'Filing date',
  size: 'Submission bytes',
  file: 'File number',
  period: 'Report period',
  items: 'SEC items',
  sha256: 'Document SHA-256',
  bodySha256: 'Filing content SHA-256',
  form: 'Form',
};
const label = (r) =>
  r.title ||
  categories[r.form] ||
  (r.form.endsWith('/A')
    ? 'Amendment to ' + (categories[r.form.slice(0, -2)] || r.form.slice(0, -2)).toLowerCase()
    : 'Registration filing');
const describes = (r, key) =>
  key === 'all' ||
  (key === 'withdrawal'
    ? ['withdrawal', 'rescind'].includes(r.change)
    : key === 'amendment'
      ? r.change === 'amendment'
      : r.state === key);
function Source({ record: r, children }) {
  return !r.missing && source(r.url) ? (
    <a href={r.url} target="_blank" rel="noreferrer">
      {children} ↗
    </a>
  ) : (
    <span>Verify source in EDGAR</span>
  );
}
function Detail({ record: r, data }) {
  const get = (id) => data.records.find((x) => x.id === id);
  const notice = data.links.find((l) => l.id === r.id);
  const sameDocument = notice?.group
    ? data.links
        .filter((l) => l.group === notice.group && l.id !== r.id)
        .map((l) => get(l.id))
        .filter(Boolean)
    : [];
  const updates = data.links.filter((l) => l.targets.includes(r.id));
  const dates = [...(notice?.targets || []), r.id, ...updates.map((x) => x.id)]
    .map(get)
    .filter(Boolean)
    .sort((a, b) => (a.accepted || a.filed).localeCompare(b.accepted || b.filed));
  return (
    <article className="fh-detail" aria-label="Filing details">
      <div className="fh-top">
        <strong>
          {r.ticker} · {r.form}
        </strong>
        <span>{r.filed}</span>
      </div>
      <h3>{label(r)}</h3>
      <span className={'fh-tag fh-' + r.state}>{statuses[r.state] || names[r.state]}</span>
      {r.archival && <span className="fh-tag">Historical example</span>}
      {r.state === 'check' && (
        <p role="alert" className="fh-warning">
          {r.missing
            ? 'The index no longer shows this entry. This does not establish withdrawal.'
            : r.drift
              ? 'The evidence differs from the reviewed version.'
              : r.items.includes('4.02')
                ? 'A non-reliance item requires review.'
                : notice && !notice.verified
                  ? 'This notice still needs a verified link to its original.'
                  : 'A related filing needs verification.'}{' '}
          Historical matching is paused for this record.
        </p>
      )}
      {notice && (
        <div className="fh-callout">
          <strong>
            {notice.verified
              ? 'Verified link to original'
              : notice.targets.length
                ? 'Possible original · needs review'
                : 'Original not verified'}
          </strong>
          {notice.note && <p>{notice.note}</p>}
          {sameDocument.length > 0 && (
            <details>
              <summary>Same amendment · {sameDocument.length + 1} SEC filings</summary>
              <p>
                One document covers multiple registrations. Each link follows the SEC file number for that
                submission.
              </p>
              {sameDocument.map((other) => (
                <div className="fh-row" key={other.id}>
                  <a href={'#history/' + other.id}>
                    {other.file} · {other.id} →
                  </a>
                </div>
              ))}
            </details>
          )}
          {notice.kind === 'withdrawal' && <p>A request was filed. Its final disposition is unconfirmed.</p>}
          {notice.kind === 'rescind' && (
            <p>This concerns a previous withdrawal request. It does not establish a final outcome.</p>
          )}
          {!notice.verified && (
            <p>
              Check the filing text before relying on this relationship. A shared date or file number alone is
              insufficient.
            </p>
          )}
          {notice.locator && <small>Source location · {notice.locator}</small>}
        </div>
      )}
      {r.state === 'pending' && (
        <p>
          {r.form === '8-K'
            ? 'Queued for subject, timing and market data checks. Portfolio replay is unavailable until review.'
            : 'Queued for financial report review. Only reviewed 8-K filings are eligible for historical portfolio replay.'}
        </p>
      )}
      <div className="fh-links">
        <Source record={r}>Open SEC {r.form}</Source>
        {r.state === 'studied' && <a href={'/tools/assistant?event=' + r.id}>Replay with my portfolio →</a>}
        {r.liveId && r.state !== 'studied' && r.state !== 'check' && (
          <a href={'/tools/assistant?event=' + r.liveId}>Check direct exposure →</a>
        )}
        <a href={'#history/' + r.id} aria-label="Filing permalink">
          Permalink
        </a>
      </div>
      {dates.length > 1 && (
        <section aria-label="Version links" className="fh-links-block">
          <h4>Filing timeline</h4>
          {dates.map((row) => {
            const { id } = row;
            if (id === r.id)
              return (
                <div className="fh-row fh-here" key={id}>
                  <strong>
                    {r.filed} · {r.form}
                  </strong>
                  <small>Viewing now</small>
                </div>
              );
            const reviewed = (updates.find((l) => l.id === id) || notice)?.verified;
            return (
              <div key={id} className="fh-row">
                <a href={'#history/' + id}>
                  {row.filed} · {row.form} {reviewed ? '' : '· Proposed link'} →
                </a>
                <Source record={row}>SEC {row.form}</Source>
              </div>
            );
          })}
        </section>
      )}
      <dl className="fh-meta">
        <dt>Accession</dt>
        <dd>{r.id}</dd>
        {r.file && (
          <>
            <dt>SEC file</dt>
            <dd>{r.file}</dd>
          </>
        )}
        {r.period && (
          <>
            <dt>Report date</dt>
            <dd>{r.period}</dd>
          </>
        )}
        {!!r.items.length && (
          <>
            <dt>Items</dt>
            <dd>{r.items.join(', ')}</dd>
          </>
        )}
        {r.first && (
          <>
            <dt>First observed</dt>
            <dd>{stamp(r.first)}</dd>
          </>
        )}
        <dt>Last indexed</dt>
        <dd>{r.last ? stamp(r.last) : 'Initial archive'}</dd>
      </dl>
      <details className="fh-audit" open={Boolean(r.checks.length)}>
        <summary>
          Index and document checks
          {r.checks.length ? ' · ' + r.checks.length + (r.checks.length === 1 ? ' entry' : ' entries') : ''}
        </summary>
        <p>
          Filing date · {r.filed}.{' '}
          {r.first ? 'Discovered during a scheduled refresh.' : 'Backfilled from the initial SEC archive.'}
        </p>
        {r.checks.map((c, i) => (
          <div className="fh-check" key={i}>
            <strong>{changes[c.kind]}</strong> · {stamp(c.at)}
            {c.kind === 'footerVerified' && (
              <p>
                The earlier alert came from a rotating SEC page script. A second download matched the reviewed
                filing after excluding that empty script tag.
              </p>
            )}
            {Object.entries(c.changes || {}).map(([field, values]) => (
              <p key={field}>
                {titles[field]} · {values.map((v) => String(v) || 'empty').join(' → ')}
              </p>
            ))}
          </div>
        ))}
        {r.bodyChecked && <p>Last primary document check · {stamp(r.bodyChecked)}</p>}
        {r.digest && (
          <p>
            {r.bodyChecked ? 'Last observed' : 'Archive'} SHA-256 · <code>{r.digest}</code>
          </p>
        )}
        {r.reviewedDigest && (
          <p>
            Reviewed file SHA-256 · <code>{r.reviewedDigest}</code>
          </p>
        )}
        {r.bodyDigest && (
          <p>
            Filing content SHA-256 · <code>{r.bodyDigest}</code>
            <br />
            The file checksum includes the entire download. The content check ignores a rotating SEC script
            address at the end of the page.
          </p>
        )}
      </details>
    </article>
  );
}

export default function FilingHistory({ path }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [company, setCompany] = useState('');
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(7);
  const [selected, setSelected] = useState('');
  const slug = path.split('/')[1] || 'pending';
  const target = /^\d{10}-\d{2}-\d{6}$/.test(slug) ? slug : null;
  const requestedSection = target ? 'all' : Object.hasOwn(filters, slug) ? slug : 'pending';
  useEffect(() => {
    if (target) {
      setCompany('');
      setQuery('');
    }
    setSelected('');
    setCount(7);
  }, [path, target]);
  useEffect(() => {
    let timer,
      abort,
      active = true;
    async function load() {
      abort = new AbortController();
      const deadline = setTimeout(() => abort.abort(), 12000);
      try {
        const response = await fetch('/api/events/history', {
          signal: abort.signal,
          credentials: 'omit',
          cache: 'no-store',
        });
        if (!response.ok) throw Error();
        const next = await response.json();
        if (next.version !== 1 || ![next.records, next.sources, next.links].every(Array.isArray))
          throw Error();
        if (active && !abort.signal.aborted) {
          setData(next);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      } finally {
        clearTimeout(deadline);
      }
      if (active) timer = setTimeout(load, 300000);
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
      abort.abort();
    };
  }, [reload]);
  const rows = data?.records || [];
  const q = query.trim().toLowerCase();
  const exactId = /^\d{10}-?\d{2}-?\d{6}$/.test(q) ? q.replaceAll('-', '') : '';
  const section = exactId ? 'all' : requestedSection;
  const matches = rows.filter(
    (r) =>
      (!company || r.ticker === company) &&
      (!q ||
        (exactId
          ? r.id.replaceAll('-', '') === exactId
          : [r.ticker, r.form, r.id, r.file, r.filed, label(r)].join(' ').toLowerCase().includes(q)))
  );
  const visible = matches.filter((r) => describes(r, section));
  const focused = selected || (!query && !company ? target : null);
  const record = focused ? visible.find((r) => r.id === focused) : visible[0];
  const sorted =
    record && visible.indexOf(record) >= count ? [record, ...visible.filter((r) => r !== record)] : visible;
  const checked = data?.sources.filter((x) => x.ok) || [];
  const latest = checked.length ? Math.max(...checked.map((s) => s.at)) : null;
  return (
    <section className="fh-wrap" aria-label="Filing history">
      <div className="fh-top">
        <h2>Filing history</h2>
        <a href="/evaluation#matching">How reliable is matching? →</a>
      </div>
      <p>
        New filings enter the queue automatically. Select a report to check its source and follow later
        changes.
      </p>
      {error && (
        <p role="alert" className="fh-warning">
          The latest index is unavailable. {data && 'Showing the last loaded snapshot.'}{' '}
          <button type="button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Checking public filings…</p>}
      {data && (
        <>
          <div className={'fh-sync ' + (data.status === 'ready' && !error ? '' : 'fh-warning')}>
            {data.status === 'snapshot' ? (
              'Offline sample · ' + stamp(data.snapshotAt)
            ) : (
              <>
                {checked.length} of 7 SEC indexes current · Latest check {stamp(latest)}
              </>
            )}
            {data.status !== 'ready' && data.status !== 'snapshot' && (
              <span>
                {' '}
                · Retained history for{' '}
                {data.sources
                  .filter((x) => !x.ok)
                  .map((s) => s.ticker)
                  .join(', ')}
              </span>
            )}
          </div>
          <div className="fh-filters">
            <label>
              Company
              <select
                value={company}
                onChange={(e) => {
                  setCompany(e.target.value);
                  setCount(7);
                  setSelected('');
                }}
              >
                <option value="">All seven</option>
                {data.sources.map((s) => (
                  <option key={s.ticker}>{s.ticker}</option>
                ))}
              </select>
            </label>
            <label>
              Find a filing
              <input
                type="search"
                value={query}
                maxLength={100}
                placeholder="Ticker, filing number or date"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCount(7);
                  setSelected('');
                }}
              />
            </label>
            {(query || company) && (
              <button
                type="button"
                onClick={() => {
                  setCompany('');
                  setQuery('');
                  setSelected('');
                }}
              >
                Clear
              </button>
            )}
          </div>
          <nav aria-label="Filing status" className="fh-tabs">
            {Object.entries(filters).map(([key, name]) => (
              <a
                key={key}
                aria-current={section === key ? 'page' : undefined}
                href={'#history/' + key}
                onClick={() => {
                  if (exactId) setQuery('');
                  setCount(7);
                  setSelected('');
                }}
              >
                {name} <b>{matches.filter((r) => describes(r, key)).length}</b>
              </a>
            ))}
          </nav>
          <div className="fh-count" role="status">
            {visible.length} {visible.length === 1 ? 'filing' : 'filings'} in view ·{' '}
            {exactId
              ? 'Exact accession across categories'
              : sorted !== visible
                ? 'Linked filing first'
                : 'Most recent first'}
          </div>
          {(!record || !visible.length) && (
            <p className="fh-warning">
              {target && !record ? (
                'This accession is not in this edition. Select a filing below.'
              ) : matches.length && (query || company) ? (
                <>
                  No matches in this category.{' '}
                  <a href="#history/all">See all {matches.length} matching entries →</a>
                </>
              ) : section === 'check' ? (
                'No unresolved changes in the available records.'
              ) : (
                'No matching filings. Try another category or clear the filters.'
              )}
            </p>
          )}
          {!!visible.length && (
            <div className="fh-columns">
              <div className="fh-list">
                <label className="fh-mobile">
                  Select filing
                  <select
                    aria-label="Select filing"
                    value={record?.id || ''}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    <option disabled value="">
                      Choose a filing
                    </option>
                    {sorted.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.filed} · {r.ticker} · {r.form} · {r.id}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="fh-desktop">
                  {sorted.slice(0, count).map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      aria-pressed={r.id === record?.id}
                      onClick={() => setSelected(r.id)}
                    >
                      <span>
                        {r.ticker} · {r.form}
                      </span>
                      <small>{r.filed}</small>
                      <strong>{label(r)}</strong>
                      {r.change && r.file && <small>File {r.file}</small>}
                    </button>
                  ))}
                  {sorted.length > count && (
                    <button className="fh-more" type="button" onClick={() => setCount((c) => c + 7)}>
                      Show more filings
                    </button>
                  )}
                </div>
              </div>
              {record && <Detail key={record.id} record={record} data={data} />}
            </div>
          )}
          <details className="fh-audit">
            <summary>Coverage and review rules</summary>
            <p>
              Hourly SEC checks cover seven issuers and selected forms since January 2025, plus selected older
              examples. EDGAR acceptance can differ from publication. A registration withdrawal request does
              not retract an earnings report. A missing entry needs verification.
            </p>
            <p>
              The index tracks metadata and linked amendments. The worker also rechecks one 8-K document per
              sweep. Other text edits may be missed. Unresolved changes stay out of historical comparisons
              until checked.
            </p>
            <ul>
              {data.sources.map((s) => (
                <li key={s.ticker}>
                  {s.ticker} · {s.ok ? 'Current' : 'Retained'} · {stamp(s.at)}
                </li>
              ))}
            </ul>
            <div className="fh-links">
              <a
                href="https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data"
                target="_blank"
                rel="noreferrer"
              >
                SEC correction process ↗
              </a>
              <a
                href="https://www.sec.gov/submit-filings/filer-support-resources/how-do-i-guides/withdraw-registration-or-certification-statement"
                target="_blank"
                rel="noreferrer"
              >
                Withdrawal types ↗
              </a>
              <a href="/api/events/history" target="_blank" rel="noreferrer">
                Public history (JSON) ↗
              </a>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
