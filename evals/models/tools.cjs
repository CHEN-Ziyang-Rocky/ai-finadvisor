// Separate protocol smoke test for the two numerical tools using a demo calculation only.
const {models,root}=require('./live.cjs');
const {createProvider,status}=require(root+'/assistant/provider');
const {runAssistant}=require(root+'/assistant/service');
const sample=require(root+'/demo/example.json').latest_run.report;

const scenarios=[
 {skill:'cap_comparison',name:'compare_holding_cap',tool:'allocate',cap_pct:25,question:'Show the original and trial holding caps.',expected:['baseline_cap','trial_cap']},
 {skill:'goal_check',name:'simulate_goal',tool:'simulator',years:3,goal_amount:15000,question:'What fraction of paths reached the target, and what is the target in today’s dollars?',expected:['probability_goal_met_real','goal_amount']}
];
async function main(live){
  const state=status();
  if(live&&(!state.live_enabled||state.provider!=='deepseek'))throw Error('Unavailable');
  const prepared=[];
  for(const {name,tool,expected,...params} of scenarios){
    let payload,data;
    const result=await runAssistant({body:{...params,mode:'workflow'},readReport:()=>sample,calculate:async(route,input)=>{
      if(route!==tool)throw Error('Wrong calculation');
      payload=JSON.stringify(input);
      const r=await fetch('http://127.0.0.1:5002/demo/'+tool,{method:'POST',headers:{'Content-Type':'application/json'},body:payload,signal:AbortSignal.timeout(45000)});
      if(!r.ok)throw Error('Numerical service unavailable');
      data=await r.json();return data;
    }});
    if(!expected.every(id=>result.answer.some(a=>a.id===id)))throw Error('Fixture unavailable');
    prepared.push({payload,data,params,expected,tool,name});
  }
  if(!live){console.log('Demo calculations verified');return;}
  for(const {payload,data,params,expected,tool,name} of prepared)for(const model of models){
    const env=Object.create(process.env);env.FINANCE_AI_MODEL=model;
    const calls=[];
    const provider=createProvider({env,recordCall:async(meta,send)=>{
      if(meta.provider!=='deepseek'||meta.model!==model||calls.length>=2)throw Error('Call limit');
      const r=await send(),u=r.data.usage;
      const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
      calls.push({code:r.status,responseModel:r.data.model===model?model:null,
        input:count(u?.prompt_tokens),cached:count(u?.prompt_cache_hit_tokens),output:count(u?.completion_tokens)});
      return r;
    }});
    const select=provider.select;let ids,invocations=0;
    provider.select=async(...args)=>{ids=await select(...args);return ids;};
    const started=new Date().toISOString(),start=performance.now();
    const result=await runAssistant({body:{...params,mode:'llm',consent:true},provider,readReport:()=>sample,calculate:async(route,input)=>{
      if(++invocations!==1||route!==tool||JSON.stringify(input)!==payload)throw Error('Unexpected controls');
      return data;
    }});
    const verified=result.status==='answered'&&result.trace.some(t=>t.step==='model_tool_call'&&t.tool===name)&&
      invocations===1&&result.limitations.length>0&&calls.length===2&&calls.every(c=>c.code===200&&c.responseModel===model);
    console.log(JSON.stringify({model,skill:params.skill,started,ms:Math.round(performance.now()-start),verified,expected,selected:ids,calls}));
  }
}
if(require.main===module)main(process.argv[2]==='--live').catch(()=>{console.error('Tool check stopped. No raw errors exported.');process.exitCode=1;});
module.exports={scenarios};
