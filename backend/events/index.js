const fs=require('node:fs');
const path=require('node:path');
const run=require('node:util').promisify(require('node:child_process').execFile);
const {createProvider}=require('../assistant/provider');
const briefs=require('./briefs');
const tracking=require('./tracking');
const recallFile=require('./recallFile');
const {classify,eligible}=require('./signals');
const HOUR=3600000,DAY=24*HOUR;
const cache=path.resolve(__dirname,'../data/events-cache.json');
const retryCodes=new Set(['timeout','interrupted','temporary']);
const issueCodes=new Set([...retryCodes,'rate_limit','backoff','http','network','invalid','collector']);
// Treat both old snapshots and collector output as untrusted for public diagnostics.
function diagnostics({issue,retry},ok){
  return {issue:ok?null:issueCodes.has(issue)?issue:'unavailable',retry:retryCodes.has(retry)?retry:null};
}

async function collect(includeFile){
  const args=[path.join(__dirname,'collect.py')];
  if(includeFile)args.push('--recall-file');
  const {stdout}=await run('python3',args,{
    timeout:115000,maxBuffer:1024*1024,env:{PATH:process.env.PATH,LANG:'C.UTF-8'}
  });
  return JSON.parse(stdout);
}
function save(state){
  fs.mkdirSync(path.dirname(cache),{recursive:true});
  const tmp=cache+'.'+process.pid;
  fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});
  fs.renameSync(tmp,cache);
}
function createWatch({load=collect,write=save,provider=createProvider,readArticles=null,now=Date.now,initial={}}={}){
  let state=initial,running=false;
  let guard=tracking.receipt(state.history,now()).guard;
  const fresh=(s,t)=>s.ok===true&&Number.isFinite(s.success)&&s.success<=t&&t-s.success<3*HOUR;
  function view(){
    const t=now(),sources=state.sources||[],events=new Map();
    for(const source of sources){
      for(const row of source.rows){
        const age=t-Date.parse(row.at);
        if(!(age>=0&&age<=(row.kind==='news'?14:45)*DAY))continue;
        const current=fresh(source,t);
        if(events.get(row.id)?.current)continue;
        const signal=row.signal||null;
        const review=row.kind!=='news'||signal?.review===true;
        const brief=row.brief?{...row.brief,delayed:!!row.brief.delayed||!current||t-row.brief.checked>8*HOUR}:null;
        events.set(row.id,{...row,brief,signal,current,alert:current&&review&&age<=7*DAY});
      }
    }
    const feeds=sources.map(source=>{
      const {name,ticker,success}=source;
      const ok=fresh(source,t);
      const status=source.ok&&!ok?{issue:'expired',retry:null}:diagnostics(source,ok);
      const daily=recallFile.summary(state.recalls,ticker,name,t);
      return {name,ticker,success,ok,...status,...(daily?{daily}:{})};
    });
    return {checked:state.checked||null,status:!state.checked?'warming':
      !feeds.some(s=>s.ok)?'unavailable':feeds.every(s=>s.ok)?'ready':'partial',
      sources:feeds,filingGuard:guard,events:[...events.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))};
  }
  async function refresh(){
    if(running)return;
    running=true;
    try{
      let results;
      try{results=await load(recallFile.due(state.recalls,now()));if(!Array.isArray(results)||!results.length)throw Error();}
      catch{results=(state.sources||[]).map(({ticker,name})=>({ticker,name,rows:null,issue:'collector'}));}
      const t=now(), previous=state.sources||[];
      const existing=new Map(previous.flatMap(s=>s.rows.map(r=>[r.id,r])));
      const sources=results.map(({ticker,name,rows,issue,retry})=>{
        const old=previous.find(s=>s.name===name&&s.ticker===ticker);
        const ok=Array.isArray(rows);
        const records=ok?rows.map(row=>{
          const last=existing.get(row.id);
          const unchanged=last?.title===row.title;
          return {...row,seenAt:unchanged?last.seenAt:t,signal:unchanged?last.signal:null,
            brief:unchanged?last.brief:null};
        }):old?.rows||[];
        return {ticker,name,ok,success:ok?t:old?.success||null,rows:records,...diagnostics({issue,retry},ok)};
      });
      const history=tracking.advance(state.history,results,t);
      const recalls=recallFile.update(state.recalls,results,t);
      const next={checked:t,sources,budget:state.budget,history,recalls};
      const nextGuard=tracking.receipt(history,t).guard;
      // Publish the snapshot even if AI is offline. A failed write must prevent spending.
      write(next);
      state=next;
      guard=nextGuard;
      const pending=view().events.filter(r=>r.current&&!r.signal&&eligible(r)&&t-Date.parse(r.at)<=7*DAY);
      const ai=provider();
      function reserve(){
        if(ai?.name!=='deepseek'||!['deepseek-flash','deepseek-v4-flash'].includes(ai.model))return false;
        const day=new Date(now()).toISOString().slice(0,10);
        if(state.budget?.day!==day)state.budget={day,calls:0};
        if(state.budget.calls>=4)return false;
        state.budget.calls++;
        write(state);
        return true;
      }
      if(pending.length&&reserve()){
        try{
          // Prioritize issuer diversity when the worker first starts.
          const priority=r=>Number(r.kind==='recall'||/\b(?:agreements?|partnerships?|acquir\w+|merger|invests?|investment|earnings|recall|lawsuit|outage|breach|dividend|guidance|resigns?|appoints?)\b/i.test(r.title));
          pending.sort((a,b)=>priority(b)-priority(a));
          const tickers=new Set();
          const rows=pending.filter(r=>!tickers.has(r.ticker)&&tickers.add(r.ticker));
          const batch=[...rows,...pending.filter(r=>!rows.includes(r))].slice(0,6);
          const signals=await classify(ai,batch);
          for(const src of sources)for(const row of src.rows){
            const i=batch.findIndex(r=>r.id===row.id);
            if(i>=0)row.signal=signals[i];
          }
          write(state);
        }catch{console.warn('Headline assessment unavailable.');}
      }
      if(!readArticles)return;
      const selected=sources.filter(s=>s.ok).flatMap(s=>s.rows)
        .filter(r=>r.kind==='news'&&r.signal?.review&&t-Date.parse(r.at)<=7*DAY&&
          (!r.brief||r.brief.delayed||t-r.brief.checked>=6*HOUR))
        .sort((a,b)=>(a.brief?.checked||0)-(b.brief?.checked||0)).slice(0,4);
      if(!selected.length)return;
      const docs=await readArticles(selected).catch(()=>[]);
      const candidates=[];
      for(const row of selected){
        const doc=docs.find(d=>d.id===row.id);
        // Other reviewed issuers can also be counterparties. Require both names
        // in the lead passages and a narrow publication window before comparing.
        const related=doc?docs.filter(d=>d.main.publisher!==doc.main.publisher&&
          Math.abs(Date.parse(d.main.date)-Date.parse(doc.main.date))<=3*DAY&&
          row.title.toLowerCase().includes(d.main.publisher.toLowerCase())).map(d=>d.main):[];
        const prepared=doc&&briefs.prepare(row,{main:doc.main,extra:[...doc.extra,...related]});
        if(!prepared){
          if(row.brief)row.brief={...row.brief,delayed:true};
          continue;
        }
        const same=row.brief?.digest===prepared.brief.digest;
        if(same&&row.brief.model){
          row.brief={...row.brief,checked:t,delayed:false};
          continue;
        }
        if(row.brief&&!same)row.seenAt=t;
        row.brief={...prepared.brief,checked:t};
        candidates.push({row,...prepared});
      }
      write(state);
      if(!candidates.length||!reserve())return;
      const answers=await briefs.select(ai,candidates);
      candidates.forEach(({row},i)=>{row.brief={...answers[i],checked:t};});
      write(state);
    }catch{console.warn('Event refresh incomplete. Check feed health, storage or model availability.');}
    finally{running=false;}
  }
  function history(){
    const output=tracking.receipt(state.history,now());
    const current=new Map(view().events.filter(r=>r.current&&r.kind==='sec').map(r=>[r.url,r.id]));
    for(const r of output.records)if(current.has(r.url))r.liveId=current.get(r.url);
    return output;
  }
  return {view,refresh,history,guard:()=>guard};
}

// One timer in the single FinAdvisor API process. HTTP requests only read snapshots.
let watch;
function start(){
  if(watch)return;
  let initial={};
  try{initial=JSON.parse(fs.readFileSync(cache,'utf8'));}
  catch(e){if(e.code!=='ENOENT'){console.warn('Event cache unreadable. Worker paused.');return;}}
  watch=createWatch({initial,readArticles:briefs.retrieve});
  watch.refresh();
  setInterval(watch.refresh,HOUR).unref();
}
function serve(_req,res){
  if(!watch)return res.status(503).json({error:'Event feed offline'});
  res.set('Cache-Control','public, max-age=30').json(watch.view());
}
function serveHistory(_req,res){
  res.set('Cache-Control','public, max-age=30').json(watch?.history()||tracking.receipt(null,Date.now()));
}
function currentGuard(){return watch?.guard();}
module.exports={createWatch,start,serve,serveHistory,currentGuard};
