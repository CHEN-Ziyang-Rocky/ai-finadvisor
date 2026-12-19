import React,{useEffect,useState} from 'react';
import AnnualComparison from './AnnualComparison';
import catalog from './catalog.json';
import {rank} from './rank';
import './style.css';

const names={AAPL:'Apple',MSFT:'Microsoft',COST:'Costco',AMZN:'Amazon',GOOGL:'Alphabet',META:'Meta',NVDA:'NVIDIA',TSLA:'Tesla'};
function SectionLink({doc,row}){
 return <a className="sec-item" target="_blank" rel="noreferrer" href={doc.url+'#'+row.anchor}>
   <b>Item {row.item}</b><span>{row.title}</span><span aria-hidden="true">↗</span>
 </a>;
}
function Search({doc}){
 const [index,setIndex]=useState(null),[query,setQuery]=useState(''),[picked,setPicked]=useState('Risk factors');
 const [submitted,setSubmitted]=useState('');
 useEffect(()=>{
    const controller=new AbortController();
    fetch('/sec/'+doc.index,{signal:controller.signal}).then(r=>{
      if(!r.ok)throw Error();
      return r.json();
    }).then(setIndex).catch(()=>{if(!controller.signal.aborted)setIndex(false);});
    return ()=>controller.abort();
 },[doc]);
 const ids=picked?doc.topics[picked]:index?rank(index,submitted):[];
 const label=picked||submitted;
 return <>
   <div className="sec-topics" role="group" aria-label="Suggested topics">{Object.keys(doc.topics).map(topic=>
    <button key={topic} aria-pressed={picked===topic} onClick={()=>{setPicked(topic);setQuery('');}}>{topic}</button>)}</div>
   <form role="search" onSubmit={e=>{e.preventDefault();if(index&&query.trim()){setPicked('');setSubmitted(query.trim());}}}>
     <input type="search" aria-label="Search this filing" placeholder="Try supply chain, liquidity or 现金流" value={query}
       maxLength={160} onChange={e=>setQuery(e.target.value)}/>
     <button type="submit" disabled={!index||!query.trim()}>Search</button>
   </form>
   {index===false&&<p role="alert">Keyword search is unavailable. Use a topic or open the original filing.</p>}
   <div className="sec-matches" aria-live="polite">
     <h2>Sections for “{label}”</h2>
     <p>{picked?'Ranked in advance using keyword and semantic search plus a reranker.':'Keyword matches in this report, with selected Chinese term translations.'} Open the SEC source to verify.</p>
     {!ids.length&&<p>No section matched. Try English terms or browse the contents below.</p>}
     {ids.map(item=><SectionLink key={item} doc={doc} row={doc.sections.find(s=>s.item===item)}/>)}
   </div>
 </>;
}
export default function Filings(){
 const comparing=new URLSearchParams(window.location.search).has('compare');
 const [doc,setDoc]=useState(catalog[0]);
 return <main className="sec-explorer">
    <div className="demo-tag">RESEARCH LIBRARY · 8 COMPANIES</div>
    <h1>{comparing?'Compare annual results':'Explore SEC filings'}</h1>
    <nav className="filing-views" aria-label="Filing tools">
      <a href="/filings" aria-current={!comparing?'page':undefined}>Search a filing</a>
      <a href="/filings?compare" aria-current={comparing?'page':undefined}>Compare companies</a>
    </nav>
    {comparing?<><p>Choose two companies and two consecutive fiscal years. See the change in reported revenue or operating income and verify each figure on SEC.</p>
    <AnnualComparison/>
    <p>Coverage uses one selected 10-K per company. Available periods reflect the reports in this library. Historical growth does not predict future results.</p>
    </>:<>
    <p>Choose a report and a topic to find relevant sections in the original filing. For specific figures, <a href="/tools/assistant#financial-sources">ask the research assistant</a>.</p>
    <section className="sec-panel">
       <div className="sec-row">
         <label>Company and filing
           <select value={doc.id} onChange={e=>setDoc(catalog.find(d=>d.id===e.target.value))}>
             {catalog.map(d=><option key={d.id} value={d.id}>{names[d.issuer]} · {d.version} · {d.form}</option>)}
           </select>
         </label>
         <a href={doc.url} target="_blank" rel="noreferrer">Full report on SEC ↗</a>
       </div>
       <Search key={doc.id} doc={doc}/>
       <details key={doc.id+'toc'}><summary>All {doc.sections.length} filing items</summary>
        {doc.sections.map(row=><SectionLink key={row.item} doc={doc} row={row}/>)}</details>
    </section>
    <p>Search runs in this browser. Coverage includes eight annual and two quarterly reports. Results link to sections of each primary document. Exhibits linked from those documents are outside the index.</p></>}
    <a href="/">← Portfolio health check</a>
 </main>;
}
