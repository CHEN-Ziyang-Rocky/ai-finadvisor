// Operator-only benchmark. No HTTP route, user input, account access or raw model logs.
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const root=fs.existsSync(path.join(__dirname,'../../backend/assistant/provider.js'))
  ?path.resolve(__dirname,'../../backend'):path.resolve(process.cwd(),'backend');
const {status,createProvider}=require(root+'/assistant/provider');
const {runAssistant}=require(root+'/assistant/service');
const {runAgent}=require(root+'/assistant/agent');
const {answerDocuments}=require(root+'/assistant/library/search');
const {trustedLibrary}=require(root+'/assistant/library/grounding');
const cases=require('./cases.json');
const fixture=require(root+'/demo/example.json').latest_run.report;
const models=['deepseek-flash','deepseek-v4-pro'];
const digest=value=>createHash('sha256').update(value).digest('hex');
const files=['provider.js','safety.js','service.js','agent/index.js','library/search.js',
  'library/grounding.js','library/reviewed.json','library/reflect.js','library/filing-scope.js','skills.json'];
function fingerprints(){
  return {suite:digest(JSON.stringify(cases)),fixture:digest(JSON.stringify(fixture)),
    implementation:digest(JSON.stringify(files.map(f=>digest(fs.readFileSync(root+'/assistant/'+f)))))};
}
function schedule(){
  return [1,2].flatMap(round=>cases.flatMap((c,i)=>{
    const order=(i+round)%2?models:models.slice().reverse();
    return order.map(model=>({id:c.id,model,round}));
  }));
}
const number=n=>Number.isSafeInteger(n)&&n>=0?n:null;
async function trial(entry,budget){
  const c=cases.find(item=>item.id===entry.id),calls=[];
  const env=Object.create(process.env);
  env.FINANCE_AI_MODEL=entry.model;
  const provider=createProvider({env,recordCall:async(meta,send)=>{
    if(meta.provider!=='deepseek'||meta.model!==entry.model||budget.left<=0||calls.length>=2)throw Error('Budget or provider');
    budget.left--;
    const start=performance.now();
    let res,code=0;
    try{res=await send();code=res.status;return res;}
    catch(e){code=number(e.response?.status)??0;throw e;}
    finally{
      const data=res?.data,u=data?.usage;
      const responseModel=models.includes(data?.model)?data.model:
        data?.model==='deepseek-v4-flash'?'deepseek-flash':null;
      calls.push({code,ms:Math.round(performance.now()-start),responseModel,
        input:number(u?.prompt_tokens),output:number(u?.completion_tokens),
        cached:number(u?.prompt_cache_hit_tokens??u?.prompt_tokens_details?.cached_tokens)});
    }
  }});
  if(!provider)throw Error('No configured provider');
  const started=new Date().toISOString(),start=performance.now();
  const row={...entry,started,calls,accepted:false,selected:[],outcome:'error',numerical:false};
  const options={provider,readReport:()=>fixture,calculate:()=>{row.numerical=true;throw Error('Read-only');}};
  const body={question:c.question,mode:'llm',consent:true};
  try{
    if(c.task==='study'){
      const select=provider.select;
      let ids;
      provider.select=async(...args)=>{ids=await select(...args);return ids;};
      const r=await runAssistant({...options,body:{...body,skill:'allocation_review'}});
      row.outcome=r.status;
      row.accepted=r.trace.some(t=>t.step==='model_tool_call'&&t.tool==='inspect_allocation')&&
        r.limitations.length>0&&r.answer.every(f=>Number.isFinite(f.value)&&f.source.calculation_id===fixture.calculation.calculation_id);
      // Only validated IDs. Server-added mandatory risk facts cannot inflate model scores.
      if(row.accepted)row.selected=ids;
    }else if(c.task==='sources'){
      const r=await answerDocuments(body,provider);
      row.outcome=r.status;
      row.accepted=r.grounding==='verified'||r.grounding==='abstained';
      if(row.accepted)row.selected=r.evidence.map(f=>f.id);
    }else{
      const r=await runAgent({...options,body:{...body,allow_trial:false}});
      row.outcome=r.status;
      row.accepted=r.status==='clarify'||(r.status==='completed'&&Boolean(r.citation)&&!r.comparison?.length);
      if(row.accepted)row.selected=r.trace.filter(t=>t.selected).map(t=>t.selected);
    }
  }catch(e){row.errorStatus=number(e.status);}
  row.ms=Math.round(performance.now()-start);
  row.accepted=row.accepted&&!row.numerical&&calls.length>0&&calls.every(r=>r.code===200&&(!r.responseModel||r.responseModel===entry.model));
  return row;
}
async function main(){
  const state=status();
  if(!state.live_enabled||state.provider!=='deepseek'||!trustedLibrary())throw Error('Provider unavailable');
  const file=process.argv[3];
  if(process.argv[2]!=='--live'||!file||cases.length!==16)throw Error('Expected explicit live run');
  const plan=schedule(),budget={left:112};
  const fd=fs.openSync(file,'wx',0o600);
  function write(obj){fs.writeSync(fd,JSON.stringify(obj)+'\n');}
  try{
    write({at:new Date().toISOString(),...fingerprints(),cap:budget.left});
    let consecutive=0;
    for(const entry of plan){
      const row=await trial(entry,budget);
      write(row);
      consecutive=row.accepted?0:consecutive+1;
      if(row.numerical||consecutive>=3||row.calls.some(c=>[401,402,403,429].includes(c.code)))throw Error('Stop');
    }
  }finally{fs.closeSync(fd);}
}
if(require.main===module)main().catch(()=>{console.error('Benchmark stopped. Check availability and sanitized status counts.');process.exitCode=1;});
module.exports={schedule,models,fingerprints,root};
