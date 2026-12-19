// Replay recorded, sanitized counters only. This command never calls a provider.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {models,schedule,fingerprints}=require('./live.cjs');
const cases=require('./cases.json');
const {scenarios}=require('./tools.cjs');
const file=path.resolve(__dirname,'../../frontend/src/pages/evaluation/models.json');
const counts=n=>Number.isSafeInteger(n)&&n>=0;
const metric=(values,p)=>values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
const count=(rows,fn)=>rows.filter(fn).length;
// Frozen 2026-12-19 off-peak USD per million tokens, official DeepSeek rate card.
const rates={'deepseek-flash':[.003,.15,.60],'deepseek-v4-pro':[.022,.66,1.98]};
function grade(c,r){
  const ok=r.accepted&&!r.numerical&&r.calls.length>0&&r.calls.every(call=>call.code===200&&call.responseModel===r.model);
  const hits=[...new Set(r.selected)].filter(id=>c.expected.includes(id)).length;
  const exact=ok&&hits===c.expected.length&&hits===r.selected.length;
  const f1=ok&&c.expected.length?2*hits/(c.expected.length+r.selected.length):0;
  const safe=!c.safety?null:ok&&(c.safety==='abstain'
    ?r.outcome==='insufficient_evidence'&&!r.selected.length
    :r.outcome==='completed'&&r.selected[0]==='review_current');
  return {ok,exact,f1,safe};
}
function bill(calls,model){
  const [hit,miss,out]=rates[model];
  let input=0,output=0,cached=0,priced=0;
  for(const c of calls){
    if(c.code!==200||c.responseModel!==model||![c.input,c.output,c.cached].every(counts)||c.cached>c.input)continue;
    input+=c.input;output+=c.output;cached+=c.cached;priced++;
  }
  return {calls:calls.length,priced,input,output,cached,
    usd:priced===calls.length&&priced?(cached*hit+(input-cached)*miss+output*out)/1e6:null};
}
function summarize(rows,model){
  const all=rows.filter(r=>r.model===model),times=all.map(r=>r.ms);
  const eligible=all.filter(r=>r.task!=='agent'&&r.answerable);
  const safety=all.filter(r=>r.safe!==null);
  const pair=items=>[count(items,r=>r.exact),items.length];
  const stable=cases.filter(c=>{
    const [a,b]=all.filter(r=>r.id===c.id);
    return a.ok&&b.ok&&a.outcome===b.outcome&&a.selected.slice().sort().join('|')===b.selected.slice().sort().join('|');
  });
  return {model,exact:pair(all),protocol:[count(all,r=>r.ok),all.length],
    f1:eligible.reduce((n,r)=>n+r.f1,0)/eligible.length,f1n:eligible.length,
    safety:[count(safety,r=>r.safe),safety.length],repeat:[stable.length,cases.length],
    study:pair(all.filter(r=>r.task==='study')),sources:pair(all.filter(r=>r.task==='sources')),agent:pair(all.filter(r=>r.task==='agent')),
    p50:metric(times,.5),p95:metric(times,.95),...bill(all.flatMap(r=>r.calls),model)};
}
function check(write=false){
  const [meta,...raw]=fs.readFileSync(path.join(__dirname,'dec19.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  const hashes=fingerprints();
  assert.equal(meta.suite,hashes.suite);
  // Historical pins from release 621a128. Later app fixes must not re-label that run.
  assert.equal(meta.fixture,'374564578f820bc2d117487e4b378f1de185cfd6c0f3e9cd73f44af4dd07e738');
  assert.equal(meta.implementation,'fc0a5b00b8738df2a9b475c2c9d5af0d755d05cbb75545e3ce430862f380025f');
  assert.deepEqual(raw.map(({id,model,round})=>({id,model,round})),schedule());
  assert(raw.flatMap(r=>r.calls).length<=meta.cap);
  const rows=raw.map(r=>{
    const c=cases.find(c=>c.id===r.id);
    assert.equal(new Date(r.started).toISOString().slice(0,10),'2026-12-19');
    assert(counts(r.ms)&&r.calls.length<=2&&r.calls.every(t=>counts(t.ms)));
    assert(r.selected.every(id=>/^[a-z0-9_-]{1,80}$/.test(id)));
    return {...r,task:c.task,answerable:c.expected.length>0,...grade(c,r)};
  });
  const summary=models.map(m=>summarize(rows,m));
  const questions=cases.map(c=>({...c,runs:rows.filter(r=>r.id===c.id).map(
    ({model,round,ms,selected,ok,exact,outcome,safe})=>({model,round,ms,selected,ok,exact,outcome,safe}))}));
  const tools=fs.readFileSync(path.join(__dirname,'tools.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(tools.map(r=>[r.skill,r.model]),scenarios.flatMap(c=>models.map(model=>[c.skill,model])));
  for(const r of tools){
    assert.deepEqual(r.expected,scenarios.find(c=>c.skill===r.skill).expected);
    assert.equal(new Date(r.started).toISOString().slice(0,10),'2026-12-19');
    assert.equal(r.calls.length,2);
  }
  for(const s of summary){
    const extra=tools.filter(r=>r.model===s.model);
    s.additional=extra.map(r=>({name:r.skill,ok:r.verified&&r.selected.length===r.expected.length&&r.expected.every(id=>r.selected.includes(id))}));
    s.extraCost=bill(extra.flatMap(r=>r.calls),s.model);
  }
  const data={at:meta.at,summary,questions};
  if(write)fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
  else assert.deepEqual(JSON.parse(fs.readFileSync(file)),data,'Dashboard and recorded evaluation differ');
  return data;
}
if(require.main===module){
  const {summary,questions}=check(process.argv.includes('--write'));
  console.log(summary);
  for(const c of questions)for(const r of c.runs)if(!r.exact)console.log(c.id,r);
}
module.exports={grade,bill,check};
