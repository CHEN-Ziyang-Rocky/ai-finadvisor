import React, {useState} from 'react';
import {holdingsSummary} from './RiskCheck';
import snapshot from './FilingsWatchSnapshot.json';
import './FilingsWatch.css';

const labels = {'10-K': 'Annual report', '10-Q': 'Quarterly report', '8-K': 'Current report'};
const time = stamp => stamp.slice(0, 16).replace('T', ' ') + ' UTC';
const percent = value => (100 * value).toFixed(2) + '%';

export function matchFilings(portfolio) {
    const summary = holdingsSummary(portfolio?.tickers, portfolio?.weights);
    if (!summary) return null;
    const covered = new Map();
    const outside = [];
    for (const {ticker,w} of summary.held) {
        // Alphabet has two share classes and one SEC issuer.
        const issuer = ticker === 'GOOG' ? 'GOOGL' : ticker;
        if (!Object.hasOwn(snapshot.checked, issuer)) {
            outside.push(ticker);
            continue;
        }
        const position = covered.get(issuer) || {tickers:[], weight:0};
        position.tickers.push(ticker);
        position.weight += w;
        covered.set(issuer,position);
    }
    return {covered, outside, rows:snapshot.filings.filter(row => covered.has(row.ticker))};
}

function FilingsList({covered, outside, rows}) {
    const [issuer,setIssuer] = useState('');
    const filtered = issuer ? rows.filter(row => row.ticker === issuer) : rows;
    return <div className="filings-body">
        <p>Historical SEC filings accepted in this window. Weights reflect the selected portfolio today, even if it was created after a filing. This view has no live alerts.</p>
        {outside.length > 0 && <p>Outside the seven-company sample · {outside.join(', ')}</p>}
        {covered.size > 0 && <label>Company{' '}
            <select value={issuer} onChange={event=>setIssuer(event.target.value)}>
                <option value="">All matched companies ({rows.length})</option>
                {[...covered].map(([symbol,position])=><option key={symbol} value={symbol}>
                    {position.tickers.join(' + ')} ({rows.filter(row => row.ticker===symbol).length})
                </option>)}
            </select>
        </label>}
        {!filtered.length && <p role="status">{covered.size
            ? 'No matching 8-K, 10-Q or 10-K filings in this sample. Other company news may exist.'
            : 'This archive covers AAPL, MSFT, AMZN, Alphabet, META, NVDA and TSLA.'}</p>}
        {filtered.length>0 && <ul>{filtered.map(row=>{
            const position = covered.get(row.ticker);
            const form = row.form.split('/')[0];
            const topic = row.categories.join(' · ');
            return <li key={row.accession}>
                <strong>{position.tickers.join(' + ')} · {percent(position.weight)}</strong>
                <div>
                    <a href={row.url} target="_blank" rel="noopener noreferrer"
                        aria-label={position.tickers.join(' + ')+' '+row.form+' accepted '+time(row.accepted)+' at SEC'}>
                        {row.form} · {topic || labels[form]} ↗
                    </a>
                    <small>SEC accepted {time(row.accepted)} · First observed {time(row.firstSeen)}
                        {row.items && ' · Items '+row.items}</small>
                </div>
            </li>;
        })}</ul>}
        <small>Categories follow SEC item codes. Open the original filing for details. The list includes amendments and makes no price prediction.</small>
    </div>;
}

export default function FilingsWatch({portfolio}) {
    const matches = matchFilings(portfolio);
    if (!matches) return null;
    const count = matches.rows.length;
    return <details className="filings-watch no-print">
        <summary>SEC filing archive · {count} {count===1?'match':'matches'}
            <span>{snapshot.from} to {snapshot.through} UTC</span>
        </summary>
        <FilingsList key={portfolio.tickers.join(',')+'|'+portfolio.weights.join(',')} {...matches}/>
    </details>;
}
