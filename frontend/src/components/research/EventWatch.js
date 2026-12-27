import React,{useEffect,useState} from 'react';
import {matchFilings} from './FilingsWatch';
import EventBrief from './EventBrief';
import FilingHistory from './FilingHistory';
import './EventWatch.css';

const companies={AAPL:'Apple',MSFT:'Microsoft',AMZN:'Amazon',GOOGL:'Alphabet',META:'Meta',NVDA:'NVIDIA',TSLA:'Tesla'};
const questions={
    earnings:'Check revenue and margins against prior guidance. Growth can come with higher costs.',
    regulation:'Check which products and regions are affected, the timeline and potential compliance costs.',
    investment:'Look for upfront spending, financing needs and when the investment could generate revenue.',
    partnership:'Check contract size, rollout timing and how much revenue each partner keeps.',
    product:'Look for adoption, pricing and delivery costs before assuming a change in earnings.',
    governance:'Check the responsibilities, effective dates and any changes in strategy or compensation.',
    operations:'Check delivery interruptions, remediation costs and the number of customers affected.',
    other:'Check the original source for a measurable change in costs, cash flows or demand.'
};
const fmt=t=>t?new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC':'Never';
const feedMessages=new Map([
    ['timeout','Request timed out'],['interrupted','Download interrupted'],
    ['temporary','Temporary service issue'],['rate_limit','Source rate limit'],
    ['backoff','Source requested a pause'],['network','Connection failed'],
    ['http','Source did not provide the feed'],['invalid','Data failed validation'],
    ['collector','Refresh could not finish'],['expired','Snapshot is over three hours old']
]);
function feedStatus(feed){
    const last=feed.success?'Last success '+fmt(feed.success):'No successful check yet';
    if(feed.ok)return (feed.retry?'Recovered on retry · ':'')+last;
    const issue=feedMessages.get(feed.issue)||'Update unavailable';
    return issue+(feed.retry?' on retry':'')+' · '+last;
}
function RecallFile({feeds}){
    const models=feeds.filter(f=>f.ticker==='TSLA'&&f.daily?.entries?.length);
    if(!models.length)return null;
    const delayed=models.some(f=>!f.ok);
    return <details className="ew-daily" open={delayed}>
        <summary>Tesla recalls · Daily file dated {fmt(models[0].daily.asOf).slice(0,10)}</summary>
        <p>US vehicles only. Counts cover the 45 days ending with this file. A recall can cover both models.</p>
        {models.map(({name,daily})=><div className="ew-feed" key={name}>
            <b>{name.replace('NHTSA · ','')} · {daily.count} in 45 days</b>
            <span>{!daily.count&&'Latest older record · '}{daily.entries.map(({id,day},i)=>
                <React.Fragment key={id}>{i>0?' · ':''}<a href={'https://www.nhtsa.gov/recalls?nhtsaId='+id}
                    rel="noreferrer" target="_blank">{id} ↗</a> ({day})</React.Fragment>)}</span>
        </div>)}
        <p>The <a href="https://www.nhtsa.gov/nhtsa-datasets-and-apis#recalls" target="_blank" rel="noreferrer">NHTSA daily file ↗</a> uses
            report receipt dates, which can differ from the live feed. These records do not trigger alerts.
            {delayed&&' Newer reports may be missing while a live source is delayed.'}</p>
    </details>;
}
const percent=w=>(100*w).toFixed(2)+'%';
const readKey=r=>r.id+'-'+r.seenAt;
function readAlerts(){
    try{
        const ids=JSON.parse(sessionStorage.getItem('event-reads'));
        if(Array.isArray(ids))return new Set(ids);
    }catch{}
    return new Set();
}
export function useFeed(){
    const [data,setData]=useState(null);
    const [failed,setFailed]=useState(false);
    useEffect(()=>{
        let active=true,timer,controller;
        async function update(){
            let delay=300000;
            controller=new AbortController();
            const deadline=setTimeout(()=>controller.abort(),12000);
            try{
                const r=await fetch('/api/events',{credentials:'omit',signal:controller.signal,cache:'no-store'});
                if(!r.ok)throw Error();
                const body=await r.json();
                if(!Array.isArray(body.events)||!Array.isArray(body.sources))throw Error();
                if(active){setData(body);setFailed(false);}
                if(body.status==='warming')delay=8000;
            }catch{if(active)setFailed(true);delay=60000;}
            finally{clearTimeout(deadline);}
            if(active)timer=setTimeout(update,delay);
        }
        update();
        return ()=>{active=false;controller.abort();clearTimeout(timer);};
    },[]);
    return {data,failed};
}
function Story({row,position,unread,shock,onRead,onResearch}){
    const {ticker,kind,url,title,signal,at,items}=row;
    const source=kind==='sec'?'SEC EDGAR':kind==='recall'?'NHTSA':companies[ticker]+' news';
    return <article className={'ew-story'+(unread?' ew-new':'')}>
        <div className="ew-meta"><b>{ticker}</b>{position&&<strong>{percent(position.weight)} held</strong>}
            <span>{source} · {kind==='recall'?at.slice(0,10):fmt(at)}</span>
            {!row.current?<em>Cached · feed delayed</em>:unread?<em>New for review</em>:row.alert?<span>Reviewed</span>:null}
        </div>
        <h3><a href={url} target="_blank" rel="noreferrer">{title} ↗</a></h3>
        {kind==='sec'?<p>{items?.length>0?'Items '+items.join(', ')+'. ':''}Filing metadata only. {items?.includes('5.02')?'This code also covers compensation. It cannot confirm an executive departure.':'Open the filing for details.'}</p>:
          signal?<div className="ew-signal">
             <p><b>AI · {signal.channel}</b> · Possible investor sentiment <strong>{signal.tone}</strong></p>
             <p>{questions[signal.channel]}</p>
          </div>:<p>No AI assessment available. Check the source for context.</p>}
        {row.brief&&<details>
          <summary>Read evidence &amp; compare sources</summary>
          <EventBrief brief={row.brief}/>
        </details>}
        {row.current&&(onResearch?<button type="button" onClick={()=>onResearch(row.id)}>Research with these weights →</button>:
            <a href={'/tools/assistant?event='+encodeURIComponent(row.id)}>Open in Research Assistant →</a>)}
        <div className="ew-end">
          {position&&<span>{position.tickers.join(' + ')} at {shock>0?'+':''}{shock}% → <b>{shock>0?'+':''}{(shock*position.weight).toFixed(2)} pp</b> portfolio impact</span>}
          {unread&&<button type="button" onClick={onRead}>Mark as read</button>}
        </div>
    </article>;
}

export function EventWatch({portfolio,onResearch}){
    const {data,failed}=useFeed();
    const [read,setRead]=useState(readAlerts);
    const [filter,setFilter]=useState('');
    const [type,setType]=useState('all');
    const [limit,setLimit]=useState(portfolio?2:6);
    const [shock,setShock]=useState(-5);
    const matched=portfolio&&matchFilings(portfolio);
    const symbols=portfolio?Array.from(matched?.covered.keys()||[]):Object.keys(companies);
    const include=r=>symbols.includes(r.ticker);
    const feeds=data?.sources.filter(include)||[];
    const delayed=feeds.filter(s=>!s.ok);
    const events=(data?.events||[]).filter(include);
    const unread=r=>!failed&&r.alert&&!read.has(readKey(r));
    const count=events.filter(unread).length;
    const rows=events.filter(r=>(!filter||r.ticker===filter)&&(type==='all'||(type==='new'?unread(r):type===r.kind)))
        .sort((a,b)=>Number(unread(b))-Number(unread(a)));
    const offline=failed||data?.status==='unavailable';
    const warming=!data||data.status==='warming';
    function mark(row){
        const next=new Set([...read,readKey(row)]);
        setRead(next);
        try{sessionStorage.setItem('event-reads',JSON.stringify([...next].slice(-250)));}catch{}
    }
    return <section aria-label="Company event watch" className="ew-box no-print">
        <div className="ew-head">
            <div><div className="ew-kicker">MAGNIFICENT SEVEN · EVENT WATCH</div>
                <h2>{portfolio?'Events affecting your holdings':'Company news & filings'}</h2></div>
            {portfolio?<a href="/events" target="_blank" rel="noreferrer">All seven companies ↗</a>:<a href="/">Check my holdings →</a>}
        </div>
        {onResearch?<button type="button" onClick={()=>onResearch('risk')}>Replay past announcements with these weights →</button>:
          <a href="/tools/assistant?event=risk">Explore event risk and historical examples →</a>}
        {portfolio&&!symbols.length?<p>No matching positions. This watch covers the seven companies only.</p>:<>
        {matched&&<p><b>{percent([...matched.covered.values()].reduce((s,p)=>s+p.weight,0))} of this portfolio covered</b>
            {matched.outside.length>0?' · Outside coverage: '+matched.outside.join(', '):''}</p>}
        <p role="status" className={offline||delayed.length?'ew-warn':''}>
            {offline?'Updates unavailable. Treat any displayed records as historical.':warming?'Checking public sources…':
             (delayed.length?'Partial coverage · ':'')+count+' unread for review · '+(feeds.length-delayed.length)+'/'+feeds.length+' sources up · Checked '+fmt(data.checked)}</p>
        {!warming&&<>
          {!failed&&delayed.slice(0,2).map(s=><p key={s.ticker+s.name}>
            <b className="ew-warn">{s.ticker} · {s.name}</b> — {feedStatus(s)}
          </p>)}
          {!failed&&delayed.length>2&&<p>{delayed.length-2} more delayed. See “Sources, alert rules &amp; limits” below.</p>}
          <div className="ew-controls">
            <label>Company<select value={filter} onChange={e=>{setFilter(e.target.value);setLimit(6);}}>
              <option value="">{portfolio?'All held companies':'All seven'}</option>
              {symbols.map(t=><option key={t} value={t}>{companies[t]} · {t}</option>)}</select></label>
            <label>Show<select value={type} onChange={e=>{setType(e.target.value);setLimit(6);}}>
              <option value="all">All events</option><option value="new">Unread for review ({count})</option>
              <option value="sec">SEC filings</option><option value="news">Company news</option><option value="recall">Tesla recalls</option></select></label>
            {portfolio&&<label>What if this stock moves…<select value={shock} onChange={e=>setShock(Number(e.target.value))}>
              {[-10,-5,-2,2,5,10].map(x=><option value={x} key={x}>{x>0?'+':''}{x}%</option>)}</select></label>}
          </div>
          {!failed&&(!filter||filter==='TSLA')&&(type==='all'||type==='recall')&&<RecallFile feeds={feeds}/>}
          {portfolio&&<p>One issuer at a time, all others flat. Weight × assumed move gives percentage points (pp). This is a scenario, not a prediction.</p>}
          <p>DeepSeek reviews selected public headlines and article passages. Sentiment is an interpretation of wording, not observed trading or investor opinion.</p>
          {rows.slice(0,limit).map(r=><Story key={r.id} onResearch={onResearch} row={failed?{...r,current:false}:r} position={matched?.covered.get(r.ticker)} shock={shock} unread={unread(r)} onRead={()=>mark(r)}/>)}
          {!rows.length&&<p>{offline||delayed.length?'No matches in available records. Coverage is incomplete.':'No matching records in this view. Try another filter.'}</p>}
          {limit<rows.length&&<button className="ew-more" type="button" onClick={()=>setLimit(limit+6)}>Show more events ({rows.length-limit} left)</button>}
          <details><summary>Sources, alert rules &amp; limits</summary>
            <p>Checked hourly. SEC 8-K, 10-Q, 10-K and amendments cover 45 days. Tesla recall reports cover the current model year for US Model 3 and Y only, over 45 days. Other issuers have selected company posts from the last 14 days. Dates reflect SEC acceptance, recall receipt or feed publication/update.</p>
            <p>Review flags cover the last seven days of filings, recalls and company posts flagged by DeepSeek Flash for possible business impact. AI may miss events or misread promotional language. Questions below each assessment use a fixed checklist. Review original sources before drawing conclusions.</p>
            <p>Read status lasts for this browser tab. No email or push messages. Matching runs in your browser. No holdings are sent to the model.</p>
            {failed&&<p className="ew-warn">These checks are from the last available snapshot.</p>}
            {feeds.map(s=><div className="ew-feed" key={s.ticker+s.name}><b>{s.ticker} · {s.name}</b>
              <span className={s.ok?'':'ew-warn'}>{feedStatus(s)}</span></div>)}
          </details>
        </>}
        </>}
    </section>;
}
export default function EventsPage(){
    const [hash,setHash]=useState(window.location.hash);
    useEffect(()=>{
        const change=()=>{setHash(window.location.hash);window.scrollTo(0,0);};
        window.addEventListener('hashchange',change);
        return ()=>window.removeEventListener('hashchange',change);
    },[]);
    const history=hash==='#history'||hash.startsWith('#history/');
    return <main className="ew-page"><h1>Event watch</h1>
        <p>Follow company announcements and check for revisions before comparing past events.</p>
        <nav className="fh-nav" aria-label="Event tools">
          <a href="#news" aria-current={!history?'page':undefined}>News &amp; filings</a>
          <a href="#history" aria-current={history?'page':undefined}>Filing history &amp; review queue</a>
          <a href="/evaluation#matching">Matching accuracy ↗</a>
        </nav>
        {history?<FilingHistory path={hash}/>:<><EventWatch/><a href="/evaluation#events">Explore 72 historical filings →</a></>}
    </main>;
}
