import React, {useState} from 'react';
import {Button, MenuItem, Paper, TextField} from '@mui/material';
import {percent, downloadCalculation} from './CalculationRecord';
import './risk-check.css';

export function asPortfolio(report, source) {
    return {tickers:report.stock_tickers,weights:report.allocations,source,
        lookback_months:report.policy.lookback_months,as_of:report.data_context.end,
        dataset_id:report.data_context.dataset_id,calculation_id:report.calculation?.calculation_id};
}

export function holdingsSummary(tickers, weights) {
    if (!tickers?.length || !Array.isArray(weights) || tickers.length!==weights.length ||
        new Set(tickers).size!==tickers.length || weights.some(w=>!Number.isFinite(w)||w<0||w>1) ||
        Math.abs(weights.reduce((n,w)=>n+w,0)-1)>1e-6) return null;
    const rows = tickers.map((ticker,i)=>({ticker,w:weights[i],index:i})).sort((a,b)=>b.w-a.w);
    const held = rows.filter(x=>x.w>1e-8);
    return {rows,held,largest:held[0],top:held.slice(0,3).reduce((n,x)=>n+x.w,0),
        effective:1/weights.reduce((n,w)=>n+w*w,0)};
}

export function shockImpact(weight, change) {
    if(!Number.isFinite(weight)||weight<0||weight>1||String(change).trim()===''||
        !Number.isFinite(Number(change))||change<0||change>100) return null;
    return -(weight*Number(change))/100;
}

const exact = value => Number.isFinite(value)?(value*100).toFixed(2)+'%':'—';
function Shock({positions}) {
    const [symbol,setSymbol]=useState(positions[0].ticker);
    const [change,setChange]=useState('20');
    const stock=positions.find(p=>p.ticker===symbol) || positions[0];
    const effect=shockImpact(stock.w,change);
    return <div className="shock-box">
        <div className="risk-actions">
            <TextField label="Stock" select value={stock.ticker} onChange={e=>setSymbol(e.target.value)}>
                {positions.map(x=><MenuItem key={x.ticker} value={x.ticker}>{x.ticker}</MenuItem>)}
            </TextField>
            <TextField type="number" label="Price drop (%)" inputProps={{min:0,max:100,step:'any'}} value={change} onChange={e=>setChange(e.target.value)} error={effect===null}/>
            <strong role="status">{effect===null?'Enter a drop from 0 to 100%.':exact(effect)+' portfolio change'}</strong>
        </div>
        <p>{effect!==null && <>{stock.ticker} makes up {exact(stock.w)} of this portfolio. Multiply that share by a {Number(change)}% drop. </>}All other prices stay fixed. This is a hypothetical instant shock before costs.</p>
    </div>;
}

export default function RiskCheck({portfolio,report,heading,children,initialPanel,explain,onSimulate}) {
    const [panel,setPanel]=useState(initialPanel||'');
    const summary=holdingsSummary(portfolio.tickers,portfolio.weights);
    if(!summary) return <p>Check the weights and stock symbols before reviewing risk.</p>;
    const {rows,held,largest,top,effective}=summary;
    const diagnostics=report?.diagnostics;
    const variance=diagnostics?.risk_contributions;
    const riskLeader=variance && held.filter(r=>Number.isFinite(variance[r.index])).sort((a,b)=>variance[b.index]-variance[a.index])[0];
    const validation=report?.validation;
    const evaluated=validation?.metrics?.optimized || validation?.metrics?.reference;
    const sectors=Object.entries(diagnostics?.industry_weights||{}).sort((a,b)=>b[1]-a[1]);
    const toggle = name=>()=>setPanel(panel===name?'':name);
    return <Paper className="risk-check" component="section" aria-label="Portfolio health check">
        <header><div className="eyebrow">{heading}</div>
            <span>{held.length} held · {rows.length} selected {report?.data_context?.end && ' · Through '+report.data_context.end}</span>
        </header>
        <h2>{held.length===1?'All capital is in '+largest.ticker+'.':held.slice(0,2).map(x=>x.ticker).join(' and ')+' make up '+percent(held[0].w+held[1].w)+' of the portfolio.'}</h2>
        <div className="risk-band" aria-hidden="true">{held.map(({ticker,w})=><span key={ticker} style={{flex:w}}/>)}</div>
        <div className="risk-key">{held.map(x=><span key={x.ticker}>{x.ticker} <b>{percent(x.w)}</b></span>)}</div>
        <div className="health-stats">
            <div>Largest holding<strong>{percent(largest.w)}</strong><small>{largest.ticker} · top {Math.min(3,held.length)} total {percent(top)}</small></div>
            <div>Effective holdings<strong>{effective.toFixed(2)}</strong><small>By weight concentration</small></div>
            <div>Estimated volatility<strong>{percent(diagnostics?.estimated_annual_volatility)}</strong><small>{diagnostics?'Annualized · '+report.data_context.observations+' months':'Requires market history'}</small></div>
            <div>Max drawdown<strong>{percent(evaluated?.max_drawdown)}</strong><small>{evaluated?(validation.metrics.optimized?'Rolling strategy':'Fixed weights')+' · '+validation.test_months+' months':'No evaluation available'}</small></div>
        </div>
        <div className="risk-actions no-print">
            {children}
            <Button variant="outlined" aria-expanded={panel==='why'} onClick={toggle('why')}>Explain my risk</Button>
            <Button variant="outlined" aria-expanded={panel==='shock'} onClick={toggle('shock')}>Stress test a stock</Button>
            {onSimulate&&<Button onClick={onSimulate}>Explore outcomes →</Button>}
        </div>
        {panel==='shock'&&<Shock positions={held}/>}
        <div className="health-explanation" hidden={panel!=='why'}>
            <h3>Where does the risk come from?</h3>
            <p>Squaring each weight gives larger positions more influence. Divide one by the sum of those squares and you get {effective.toFixed(2)} equally weighted positions with the same concentration. Stocks that move together can still fall together.</p>
            {riskLeader&&<p><b>{riskLeader.ticker}</b> has the largest estimated share of variance at <b>{percent(variance[riskLeader.index])}</b>. Each share combines a stock’s weight with how its returns move with the portfolio. Negative shares can reflect offsets.</p>}
            {sectors.length>0&&<p>Industry weights · {sectors.filter(([,w])=>w>1e-8).map(([s,w])=>s+' '+percent(w)).join(' · ')}</p>}
            <table><thead><tr><th>Stock</th><th>Weight</th><th>Variance share</th></tr></thead>
                <tbody>{rows.map(({ticker,w,index})=><tr key={ticker}><td>{ticker}</td><td>{exact(w)}</td><td>{exact(variance?.[index])}</td></tr>)}</tbody>
            </table>
            {diagnostics?.correlation_matrix && held.length>1&&<details><summary>How closely do holdings move together?</summary>
                <div style={{overflowX:'auto'}}><table><thead><tr><th>Correlation</th>{held.map(p=><th key={p.ticker}>{p.ticker}</th>)}</tr></thead>
                    <tbody>{held.map(p=><tr key={p.ticker}><td>{p.ticker}</td>{held.map(q=><td key={q.ticker}>{p===q?'—':diagnostics.correlation_matrix[p.index][q.index]?.toFixed(2)}</td>)}</tr>)}</tbody>
                </table></div>
                <p>Values near +1 indicate similar movements. The fitted estimate uses the displayed historical window.</p></details>}
            {diagnostics?.warnings?.map(w=><p key={w}>{w}</p>)}
            {evaluated&&<p>Maximum drawdown measures the largest peak-to-trough loss at month ends in this illustration. Actual account history and intramonth losses can differ.</p>}
            <div className="risk-actions no-print">{explain}{report?.calculation&&<Button onClick={()=>downloadCalculation(report)}>Download evidence</Button>}</div>
        </div>
        {report?.calculation&&<footer>Calculation {report.calculation.calculation_id.slice(0,12)} · {report.data_context.provider || 'Historical data'} · {report.data_context.price_adjustment?.replaceAll('_',' ')}</footer>}
    </Paper>;
}
