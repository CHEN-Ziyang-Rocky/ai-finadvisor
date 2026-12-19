const {createHash,randomUUID}=require('node:crypto');
// USD per million tokens. Peak rates are twice off-peak across these models.
// https://api-docs.deepseek.com/quick_start/pricing/
const flash=[0.003,0.15,0.60];
const rates=new Map([['deepseek-flash',flash],['deepseek-v4-flash',flash],
  ['deepseek-v4-flash-vision-exp',flash],['deepseek-v4-pro',[0.022,0.66,1.98]]]);
const valid=x=>Number.isSafeInteger(x)&&x>=0&&x<=4294967295;
function summarize(rows){
  let input=0,output=0,cached=0,low=0,high=0,priced=0,measured=0,split=0;
  for(const row of rows){
    const {prompt_tokens:i,completion_tokens:o,cached_prompt_tokens:c}=row;
    if(row.outcome!=='received'||!valid(i)||!valid(o)||(c!=null&&(!valid(c)||c>i)))continue;
    measured++;input+=i;output+=o;
    if(c!=null){split++;cached+=c;}
    const rate=row.provider==='deepseek'&&rates.get(row.model);
    if(!rate)continue;
    const [hit,miss,generated]=rate;
    const cost=n=>(n*hit+(i-n)*miss+o*generated)/1e6;
    // With no cache split, bound the estimate by all-hit and all-miss.
    low+=cost(c??i);high+=2*cost(c??0);priced++;
  }
  return {calls:rows.length,measured,input,output,cached:split===measured?cached:null,
    priced,usd:priced||!rows.length?[low,high]:null,rate_date:'2026-12-19'};
}

const steps=new Set(('workspace instruction_block privacy_block trusted_sources document_block annual_lookup unsupported_scope retrieve retrieve_retry select_evidence verify_sources '+
  'model_start model_received model_failed calculate_start calculate_end inspect_allocation plan review_current clarify turnover concentration evaluation compare_cap method read_method '+
  'workflow_selection model_tool_call tool_execution verify_evidence stopped complete failed').split(' '));
function startRun(route){
  const started=performance.now(),at=new Date().toISOString(),events=[],calls=[];
  const mark=step=>{
    if(steps.has(step))events.push({step,at_ms:Math.round(performance.now()-started)});
  };
  async function capture({provider,model},send){
    mark('model_start');
    let response;
    try{return response=await send();}
    finally{
      mark(response?'model_received':'model_failed');
      const u=response?.data?.usage;
      calls.push({provider,model,outcome:response?'received':'unknown',prompt_tokens:u?.prompt_tokens,
        completion_tokens:u?.completion_tokens,cached_prompt_tokens:u?.prompt_cache_hit_tokens??u?.prompt_tokens_details?.cached_tokens});
    }
  }
  function finish(result,code){
    const blocked=events.some(e=>e.step.endsWith('_block'));
    const status=blocked?'blocked':code>=400?'failed':result.status;
    mark(status==='failed'?'failed':status==='stopped'?'stopped':'complete');
    return {id:randomUUID(),route,at,code,status,grounding:result.grounding,
      elapsed_ms:events.at(-1).at_ms,events,usage:summarize(calls)};
  }
  return {capture,mark,finish};
}

// Process-local only. Keys never contain bearer tokens. Evict idle workspaces
// on access and cap both workspace count and per-workspace trace count.
function createHistory(now=Date.now){
  const entries=new Map();
  function access(owner,run){
    const key=createHash('sha256').update(String(owner)).digest('hex'),time=now(),cut=time-3600000;
    for(const [id,rows] of entries)if(rows[0].time<=cut)entries.delete(id);
    const rows=(entries.get(key)||[]).filter(x=>x.time>cut);
    if(run){
      rows.unshift({run,time});entries.delete(key);
      if(entries.size>=500)entries.delete(entries.keys().next().value);
      entries.set(key,rows.slice(0,30));
    }
    return rows.map(x=>x.run);
  }
  return {add:access,list:owner=>access(owner)};
}
module.exports={summarize,startRun,createHistory};
