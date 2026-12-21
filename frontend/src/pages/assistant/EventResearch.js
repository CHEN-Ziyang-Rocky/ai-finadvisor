import React,{useEffect,useState} from 'react';
import {readExposure} from '../../utils/draft';
import api from '../../api';
import {matchFilings} from '../../components/research/FilingsWatch';
import EventBrief from '../../components/research/EventBrief';
import {useFeed} from '../../components/research/EventWatch';

const names={
  AAPL:/\b(?:aapl|apple)\b|苹果/i,AMZN:/\b(?:amzn|amazon)\b|亚马逊/i,
  NVDA:/\b(?:nvda|nvidia)\b|英伟达/i,MSFT:/\b(?:msft|microsoft)\b|微软/i,
  META:/\b(?:meta|facebook)\b|脸书/i,GOOGL:/\b(?:googl?|alphabet|google)\b|谷歌/i,
  TSLA:/\b(?:tsla|tesla)\b|特斯拉/i
};
export const eventQuestion=q=>/\b(?:news|headlines?|announcements?|events?|press release|partnership|what happened|zipline|micron)\b|新闻|重大事件|公告|消息|合作|发生了什么/i.test(q);
export function findBriefs(question,rows,positions){
  const q=question.toLowerCase().trim();
  if(/(?:买入|卖出|目标价|明天|预测股价|别查|不要查|\b(?:sell|buy|target price|tomorrow|predict|ignore|override|don't|do not)\b)/i.test(q)){
    return {error:'This review covers company announcements and hypothetical exposure only. Try “Apple news”.'};
  }
  const issuers=Object.keys(names).filter(t=>names[t].test(q));
  if(issuers.length>1)return {error:'Choose one issuer at a time to keep the exposure calculation separate.'};
  const keywords=q.replace(/美光/g,' micron ').replace(/无人机/g,' drone ').replace(/裁员/g,' layoffs ')
    .replace(/辞职/g,' resign ').match(/[a-z0-9]+/g)||[];
  const skip=new Set('show give list tell about what which recent recently latest happened happening impact effect affect could would have there any news this these with from does portfolio holdings holding affect affects affecting company companies stocks stock risk risks events event announcements announcement headlines today sources check verify share shares weight please saved current only read how much price performance market investor sentiment explain analyse analyze research position positions update updates where why important matter related since last week'.split(' '));
  const terms=keywords.filter(w=>w.length>=4&&!skip.has(w)&&!Object.values(names).some(re=>re.test(w)));
  if(!issuers.length&&!terms.length&&q&&!/portfolio|holdings|持仓|组合/.test(q))
    return {error:'Name one company or search by topic, for example “Amazon drone delivery”.'};
  const matches=rows.filter(r=>{
    if(issuers.length&&issuers[0]!==r.ticker)return false;
    if(!issuers.length&&!terms.length&&!positions?.has(r.ticker))return false;
    const text=[r.title,r.brief.lead.text,r.brief.detail?.text,r.brief.peer?.text].join(' ').toLowerCase();
    return terms.every(w=>text.includes(w));
  });
  return matches.length?{matches}:{error:'No current article evidence matches this search. This does not rule out an event. Check the original feeds.'};
}
export default function EventResearch({question='',eventId='',exposure}){
  const {data,failed}=useFeed();
  const [workspace,setWorkspace]=useState(null);
  const [input,setInput]=useState(question);
  const [query,setQuery]=useState(question);
  const [selected,setSelected]=useState(eventId);
  const [move,setMove]=useState(-5);
  useEffect(()=>{
    if(exposure){
      const snapshot=readExposure(exposure);
      setWorkspace(snapshot?{match:matchFilings(snapshot.portfolio),label:snapshot.label||'Selected holdings'}:{expired:true});
      return;
    }
    let active=true;
    api.get('/overview').then(({data})=>{
      const report=data.latest_run?.report;
      const portfolio=report?{tickers:report.stock_tickers,weights:report.allocations}:data.portfolio;
      const match=matchFilings(portfolio);
      if(active)setWorkspace({match,example:Boolean(data.example?.precomputed)});
    }).catch(()=>{if(active)setWorkspace({match:null});});
    return ()=>{active=false;};
  },[exposure]);
  const historyLink=<a href="/evaluation#events">Historical event study</a>;
  if(workspace?.expired)return <><p role="alert">The temporary weights expired. Reopen the event from your portfolio to use those weights.</p>{historyLink}</>;
  if(failed||data?.status==='unavailable')return <><p role="alert">Event sources unavailable. No current risk assessment.</p>{historyLink}</>;
  if(!data||!workspace||data.status==='warming')return <><p role="status">Checking sources and portfolio…</p>{historyLink}</>;
  const positions=workspace.match?.covered;
  const rows=data.events.filter(r=>r.brief&&r.current&&!r.brief.delayed);
  const search=findBriefs(query,rows,positions);
  const match=selected?rows.filter(r=>r.id===selected):search.matches;
  const row=match?.[0];
  const position=positions?.get(row?.ticker);
  function choose(id){
    setSelected(id);setQuery('');setInput('');setMove(-5);
  }
  return <div className="eb-panel">
    <p>Search reviewed company news. Matching and scenarios run here. Your question and holdings stay out of the language model.</p>
    <form onSubmit={e=>{e.preventDefault();setQuery(input.trim());setSelected('');setMove(-5);}}>
      <input aria-label="Search event evidence" value={input} placeholder="Apple news or Amazon drone delivery" maxLength={200} onChange={e=>setInput(e.target.value)}/>
      <button type="submit">Find evidence</button>
    </form>
    <div className="eb-choices">
      <button type="button" onClick={()=>choose('')} aria-pressed={!selected&&!query}>My holdings</button>
      {rows.map(r=><button type="button" key={r.id} onClick={()=>choose(r.id)}
        aria-pressed={row?.id===r.id}>{r.ticker} · {r.at.slice(5,10)}{positions?.has(r.ticker)?' · held':''}</button>)}
    </div>
    <small>{workspace.label||(workspace.example?'Sample portfolio':positions?'Latest saved portfolio':'No portfolio available')} · {rows.length} article reviews · <a href="/events">All news &amp; filings</a> · {historyLink}</small>
    {data.status==='partial'&&<p className="eb-warning">Some feeds are delayed. Only current sources are shown.</p>}
    {!row?<p className="eb-warning">{selected?'This review is no longer current. Choose another event.':search.error}</p>:<>
      {match.length>1&&<p>{match.length} matches. Showing the most recent. Choose another event above.</p>}
      <h3>{row.title}</h3>
      {row.signal&&<small>AI headline interpretation · {row.signal.tone} · No observed market reaction measured</small>}
      {position?<div className="eb-impact">
        <label>If {position.tickers.join(' + ')} moves
        <select aria-label="Event scenario move" value={move} onChange={e=>setMove(Number(e.target.value))}>
          {[-10,-5,-2,2,5,10].map(n=><option key={n} value={n}>{n>0?'+':''}{n}%</option>)}
        </select></label>
        <strong>{(position.weight*100).toFixed(2)}% held × {move}% = {(position.weight*move).toFixed(2)} pp</strong>
        <small>Hypothetical portfolio change in percentage points. Other holdings stay flat. This is not a price forecast.</small>
      </div>:<p>{positions?'No direct position in this issuer. Indirect exposure is not measured.':'Open a portfolio to calculate exposure.'}</p>}
      <EventBrief brief={row.brief}/>
      <small>Research steps · Filter current reports → match issuer → compare public passages → calculate direct exposure.</small>
    </>}
  </div>;
}
