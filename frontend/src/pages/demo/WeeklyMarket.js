import React,{useEffect,useState} from 'react';
import {API_BASE} from '../../api/base';

const seven=['AAPL','MSFT','AMZN','GOOGL','META','NVDA','TSLA'];
const change=new Intl.NumberFormat('en-US',{style:'percent',signDisplay:'exceptZero',minimumFractionDigits:2});

export function WeeklySnapshot({market}){
    const [query,setQuery]=useState('');
    const {weekly,as_of:month,freshness}=market;
    if(!weekly?.changes)return null;
    const term=query.trim().toUpperCase();
    const tickers=Object.keys(weekly.changes).sort();
    const selected=term?tickers.filter(t=>t.startsWith(term)).slice(0,7):seven;
    const delayed=freshness?.update_status==='failed'||weekly.through<freshness?.expected_week;
    return <section className="weekly-market" id="weekly" aria-label="Weekly market snapshot">
        <div className="weekly-head">
            <div><h2>Weekly market snapshot</h2>
                <p>{weekly.from} to {weekly.through} · {tickers.length} US stocks</p>
            </div>
            <label>Find a ticker
                <input type="search" maxLength={12} placeholder="e.g. AAPL" value={query}
                    onChange={event=>setQuery(event.target.value)}/>
            </label>
        </div>
        {delayed&&<p className="weekly-delay" role="status">Refresh delayed. Showing the last verified week.</p>}
        <div className="weekly-quotes" aria-live="polite">
            {selected.length===0&&<p>No matching ticker in this week’s data.</p>}
            {selected.map(t=>{
                const r=weekly.changes[t];
                return <div key={t}><b>{t}</b>
                    <span className={r>0?'week-up':r<0?'week-down':''}>{Number.isFinite(r)?change.format(r):'Unavailable'}</span>
                </div>;
            })}
        </div>
        <small>Change between published closes. Split and dividend adjustments are unconfirmed.
            Signed-in research uses completed months through {month}. The demo stays fixed for comparison.
            {' '}<a href="https://www.kaggle.com/datasets/yash16jr/s-and-p500-daily-update-dataset"
                target="_blank" rel="noreferrer">Yash on Kaggle · CC0 · v{weekly.version} ↗</a></small>
    </section>;
}

export default function WeeklyMarket(){
    const [data,setData]=useState();
    useEffect(()=>{
        const controller=new AbortController();
        fetch(API_BASE+'/assets',{signal:controller.signal,cache:'no-store',credentials:'omit'})
            .then(r=>r.ok&&r.status!==204?r.json():null)
            .then(d=>{if(!controller.signal.aborted)setData(d);})
            .catch(()=>{if(!controller.signal.aborted)setData(null);});
        return ()=>controller.abort();
    },[]);
    useEffect(()=>{
        if(data?.weekly&&window.location.hash==='#weekly')document.getElementById('weekly')?.scrollIntoView();
    },[data]);
    if(data===undefined)return null;
    if(data===null)return <p className="weekly-offline">Weekly prices are unavailable. You can still explore the fixed sample.</p>;
    return <WeeklySnapshot market={data}/>;
}
