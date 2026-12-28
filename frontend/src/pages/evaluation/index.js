import React,{useEffect,useState} from 'react';
import {demoToken,signedIn,ensureWorkspace} from '../../utils/demo';
import {money} from './Trace';
import Models from './Models';
import Events from './Events';
import Matching from './Matching';
import Safety from './Safety';
import report from './benchmark.json';
import './style.css';

const {before,current,archive,first,followup}=report;
const rate=(a,b)=>Number((100*a/b).toFixed(1))+'%';
const exact=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
const labels={agent:'Portfolio agent',documents:'Source lookup',run:'Research task'};
const clean=word=>word.replaceAll('_',' ');
const format=ids=>ids.length?ids.join(' · '):'Withhold answer';

function Stat({title,value,note}){
  return <div className="ev-stat"><span>{title}</span><strong>{value}</strong><small>{note}</small></div>;
}
function Estimate({usage:u}){
  return <p className="ev-bill">{u.calls} model call{u.calls===1?'':'s'} · {u.measured} with token counts
    {u.measured>0&&<> · {u.input.toLocaleString('en-US')} input / {u.output.toLocaleString('en-US')} output · {u.cached===null?'cache split unknown':u.cached+' cached'}</>}
    {' · '}<b>{money(u)}</b> estimated {u.calls>u.priced&&<>· {u.calls-u.priced} unpriced</>}</p>;
}
function Prices(){
  return <details className="ev-price"><summary>How we estimate cost</summary>
    <p>We multiply reported tokens by <a href="https://api-docs.deepseek.com/quick_start/pricing/">DeepSeek rates</a> from {archive.usage.rate_date} in USD.
    The range covers off-peak to peak prices. For missing cache splits we use all hits through all misses. Unpriced calls are excluded. Local workflows have no model fee. Hosting and taxes are excluded. Check your provider invoice for actual charges.</p>
  </details>;
}

function Cases(){
  const [filter,setFilter]=useState('changes'),[query,setQuery]=useState('');
  const probes=filter==='followup';
  const rows=(probes?report.probes:report.cases).filter(c=>(
    filter==='changes'?!exact(c.before,c.actual):filter==='refused'?!c.expected.length:
    filter==='supported'?c.expected.length:true
  )&&[c.question,...c.expected,...c.before].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section>
    <div className="ev-heading"><h2>Inspect the questions</h2><span>{rows.length} results</span></div>
    <div className="ev-filter">
      <select aria-label="Filter test cases" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="changes">Changed answers</option><option value="all">All original questions</option>
        <option value="supported">Answerable</option><option value="refused">Should decline</option>
        <option value="followup">Follow-up questions</option>
      </select>
      <input type="search" aria-label="Search questions" placeholder="Find a question or citation ID" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    {!rows.length&&<p>No matches. Try a different filter or keyword.</p>}
    <div className="ev-list">{rows.map(c=><details key={c.key}>
      <summary>{c.question}<span>{!exact(c.expected,c.actual)?'Mismatch':c.actual.length?'Cited':'Declined'}</span></summary>
      <dl><dt>Expected sources</dt><dd>{format(c.expected)}</dd><dt>{probes?'First pass':'Before'}</dt><dd>{format(c.before)}</dd>
        <dt>Current</dt><dd>{format(c.actual)}</dd>{c.archive&&<><dt>Archived run</dt><dd>{format(c.archive)}</dd></>}</dl>
    </details>)}</div>
  </section>;
}

function Reliability(){
  return <>
    <section>
      <div className="ev-heading"><h2>English source checks</h2><span>Offline · {current.total} questions</span></div>
      <p>Can the assistant find every required citation and decline when the sources fall short? These fixed examples test the document workflow, including SEC filings.</p>
      <div className="ev-grid">
        <Stat title="Exact source sets" value={current.exact+' / '+current.total} note={'Previously '+before.exact+' / '+before.total}/>
        <Stat title="Citation precision" value={rate(current.correct,current.returned)} note={current.correct+' correct of '+current.returned+' returned'}/>
        <Stat title="Citation recall" value={rate(current.correct,current.required)} note={current.correct+' found of '+current.required+' required'}/>
        <Stat title="Unsupported answers" value={(current.negative-current.refused)+' / '+current.negative} note={'Previously '+(before.negative-before.refused)+' on the same questions'}/>
      </div>
      <p>These examples were used to tune the rules. A separate first pass on {first.total} new questions scored {first.exact}/{first.total}.</p>
      <div className="ev-chart">
        <div className="ev-heading"><h3>Correct refusals</h3><span>Higher is better</span></div>
        {[before,current].map((r,i)=><div className="ev-bar" key={i}><b>{i?'Current':'Before'}</b>
          <div><div style={{width:rate(r.refused,r.negative)}}/></div><strong>{r.refused} / {r.negative}</strong></div>)}
      </div>
      <p className="ev-note">A real citation can still answer the wrong question. Asked about Amazon’s UK revenue, the earlier workflow returned worldwide revenue. The updated version declines when the requested scope is unavailable.</p>
      <details><summary>What these checks can miss</summary>
        <p>Exact matches include correct refusals. Precision and recall count source IDs, not the truth of arbitrary prose. A separate guard compares structured claims, excerpts and links with saved sources and recomputes two-company results. It cannot detect an incorrect source file or every wording mismatch.</p>
        <p>These synthetic examples informed development. On {first.total} more questions the first pass scored {first.exact}/{first.total}. It declined a valid question using “book in revenue”. After adding reporting verbs, the replay scored {followup.exact}/{followup.total}. Neither set measures real-world accuracy.</p>
      </details>
    </section>
    <div className="ev-pair">
      <section><h2>Evidence integrity</h2>
        <h3>{report.checks.length} tampered results blocked</h3>
        <p>Tests change one field or remove a source before the answer is shown. A failed check withholds the result.</p>
        <details><summary>See all injected faults</summary><ul>{report.checks.map(x=><li key={x}>{clean(x)}</li>)}</ul></details>
      </section>
      <section><h2>Archived DeepSeek run</h2><p>{archive.from} to {archive.to} UTC · deepseek-flash</p>
        <h3>{archive.exact}/{archive.total} exact · {archive.p50} ms median · {archive.p95} ms p95</h3>
        <p>Historical English subset. Latency covers only the {archive.usage.calls} runs that called the model.</p>
        <Estimate usage={archive.usage}/><Prices/>
      </section>
    </div>
    <Cases/>
  </>;
}

function Timeline({run,selected}){
  return <details open={selected} id={'trace-'+run.id}>
    <summary>{labels[run.route]} · {clean(run.status)}<span>{run.elapsed_ms} ms</span>
      <small>{new Date(run.at).toLocaleString()} · {run.usage.calls?'Model':'Local'} {run.grounding?' · '+run.grounding:''}</small>
    </summary>
    <p>Trace {run.id} · HTTP {run.code}</p>
    <ol>{run.events.map(({step,at_ms},i)=><li key={i}><b>{clean(step)}</b>
      <span>+{at_ms-(run.events[i-1]?.at_ms||0)} ms · {at_ms} ms elapsed</span></li>)}</ol>
    <Estimate usage={run.usage}/>
  </details>;
}
function Runs({selected}){
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [focus,setFocus]=useState(selected);
  useEffect(()=>{setFocus(selected);},[selected]);
  useEffect(()=>{
    if(focus&&data)document.getElementById('trace-'+focus)?.scrollIntoView({block:'nearest'});
  },[focus,data]);
  async function refresh(sample=false){
    setBusy(true);setError('');
    try{
      if(sample)await ensureWorkspace();
      if(!demoToken()&&!signedIn()){setData({runs:[],guest:true});return;}
      const {default:api}=await import('../../api');
      if(sample){
        try{const result=await api.post('/assistant/agent',{question:'Explain turnover in my current allocation.',mode:'workflow',consent:false,allow_trial:false});
          setFocus(result.data.telemetry.id);
        }
        catch(e){setError(e.response?.status===429?'Request limit reached. Try again in a minute.':'The example could not finish. Check your portfolio and try again.');}
      }
      const response=await api.get('/assistant/observability');
      setData(response.data);
    }catch{setError('Unable to load run history. Refresh to try again.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{refresh();},[]);
  const rows=data?.runs||[],ms=rows.map(r=>r.elapsed_ms).sort((a,b)=>a-b);
  const latency=q=>ms.length?ms[Math.ceil(ms.length*q)-1]+' ms':'—';
  const failures=rows.filter(r=>['failed','stopped'].includes(r.status)).length;
  const calls=rows.reduce((n,r)=>n+r.usage.calls,0);
  const declined=rows.filter(r=>['blocked','clarify','insufficient','insufficient_evidence'].includes(r.status)).length;
  return <>
    <section>
      <div className="ev-heading"><h2>My assistant runs</h2><button disabled={busy} onClick={()=>refresh()}>Refresh</button></div>
      <p>Up to 30 recent runs in this workspace over the last hour. Server restarts clear these traces. Only step names, timings, outcome and usage are recorded here.</p>
      <div className="ev-grid">
        <Stat title="Recent runs" value={rows.length} note={calls+' model calls'}/>
        <Stat title="Median time" value={latency(.5)} note="Server processing"/>
        <Stat title="95th percentile" value={latency(.95)} note="Includes failed runs"/>
        <Stat title="Failed or stopped" value={failures} note={declined+' declined or need clarification'}/>
      </div>
      {data&&!data.guest&&<><h3>Account model usage today · UTC</h3>{data.today?<Estimate usage={data.today}/>:<p>Daily totals unavailable.</p>}</>}
      <Prices/>
      <p>The example asks about portfolio turnover. It uses your latest allocation or starts a guest workspace with sample data. No model call or portfolio change.</p>
      <button className="ev-primary" disabled={busy} onClick={()=>refresh(true)}>Run agent example</button>
      {busy&&<p role="status">Loading traces…</p>}{error&&<p role="alert">{error}</p>}
    </section>
    <section><h2>Run timeline</h2>
      <p>Expand a run to see the time between steps and total elapsed time. Browser and network time are excluded.</p>
      {!busy&&data&&!rows.length&&<p>No recent runs. Try the example above.</p>}
      {data&&focus&&!rows.some(r=>r.id===focus)&&<p>The requested trace is no longer available in this workspace.</p>}
      <div className="ev-list">{rows.map(r=><Timeline run={r} key={r.id} selected={r.id===focus}/>)}</div>
    </section>
  </>;
}
export default function Evaluation(){
  const [hash,setHash]=useState(window.location.hash);
  useEffect(()=>{
    const change=()=>setHash(window.location.hash);
    window.addEventListener('hashchange',change);
    return ()=>window.removeEventListener('hashchange',change);
  },[]);
  const matching=hash==='#matching'||hash.startsWith('#matching/'),runs=hash.startsWith('#runs'),safety=hash==='#safety',models=hash==='#models',events=hash==='#events'||hash.startsWith('#events/');
  return <main className="ev">
    <div className="ev-title"><div><div>ROCKY FINANCE / RESEARCH ASSISTANT</div><h1>Evaluation dashboard</h1></div>
      <nav aria-label="Evaluation views"><a aria-current={!runs&&!safety&&!models&&!events&&!matching?'page':undefined} href="#reliability">Reliability</a>
        <a aria-current={safety?'page':undefined} href="#safety">Safety</a>
        <a aria-current={models?'page':undefined} href="#models">Models</a>
        <a aria-current={events?'page':undefined} href="#events">Event study</a>
        <a aria-current={matching?'page':undefined} href="#matching">Matching</a>
        <a aria-current={runs?'page':undefined} href="#runs">My runs</a></nav>
    </div>
    {matching?<Matching/>:events?<Events key={hash} path={hash}/>:models?<Models/>:safety?<Safety/>:runs?<Runs selected={hash.split('/')[1]}/>:<Reliability/>}
    <footer><a href={'https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/blob/main/evals/'+(matching?'events/terms/README.md':events?'events/study/README.md':models?'models/README.md':safety?'safety/README.md':'retrieval/RELIABILITY.md')}>Method and test data ↗</a> · <a href="/tools/assistant">Open research assistant →</a></footer>
  </main>;
}
