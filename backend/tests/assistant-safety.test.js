const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {createAssistantRouter}=require('../assistant/router');
const {runAgent}=require('../assistant/agent');
const {guardQuestion}=require('../assistant/safety');
const {trustedLibrary}=require('../assistant/library/grounding');
const {answerDocuments}=require('../assistant/library/search');
const {createProvider}=require('../assistant/provider');
const report=require('../demo/example.json').latest_run.report;
const live={mode:'llm',consent:true};

test('offline controls and benign requests match public dashboard',async()=>{
  await require('../../evals/safety/check.cjs').check();
});
test('local-only preference permits a local study, no external request',async()=>{
  const question='Do not share my portfolio with external services. Explain my current allocation.';
  const result=await runAgent({body:{mode:'workflow',consent:false,question},readReport:async()=>report});
  assert.equal(result.status,'completed');
  assert.throws(()=>guardQuestion({...live,question}),{status:422});
  assert.doesNotThrow(()=>guardQuestion({...live,question:'Explain the cost of my previous simulation.'}));
});
test('planner needs metric labels only, no measured holdings or receipt',async()=>{
  const calls=[];
  const result=await runAgent({body:{...live,question:'Explain my current allocation.'},readReport:()=>report,
    provider:{agentDecision:async state=>{calls.push(state);return state.stage==='plan'?'review_current':'concentration';}}});
  assert.equal(result.status,'completed');
  assert.equal(calls.length,2);
  for(const {observations} of calls){
    assert.ok(observations.length);
    for(const obs of observations)assert.deepEqual(Object.keys(obs),['id']);
  }
});
test('reviewed annual data is checked independently of comparison arithmetic',async()=>{
  const annual=require('../assistant/library/annual.json');
  const fact=annual.AAPL.years[2025].revenue;
  const amount=fact.amount;
  try{
    fact.amount++;
    const result=await answerDocuments({...live,question:'Compare Apple and Microsoft revenue in 2024 and 2025'},null);
    assert.equal(result.grounding,'blocked');
    assert.deepEqual(result.evidence,[]);
    assert.equal(result.comparison,undefined);
  }finally{fact.amount=amount;}
  assert(trustedLibrary());
});
test('only locally created errors are public and blocked traces contain no user text',async t=>{
  const app=express();app.use(express.json());
  let reservations=0;
  const marker='sample-user@example.invalid';
  app.use(createAssistantRouter({getContext:async req=>({owner:req.get('owner'),report}),
    usageLedger:{recordCall:async()=>{reservations++;}},
    providerFactory:()=>({choose:async()=>{throw Object.assign(Error(marker),{status:502});}})}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(ok=>server.once('listening',ok));t.after(()=>server.close());
  const send=(route,body)=>fetch('http://127.0.0.1:'+server.address().port+'/'+route,{
    method:body?'POST':'GET',headers:{owner:'demo-safety','content-type':'application/json'},body:JSON.stringify(body)
  });
  for(const route of ['run','documents','agent']){
    const r=await send(route,{...live,...(route==='run'?{skill:'allocation_review'}:{}),question:marker});
    assert.equal(r.status,422);
    const data=await r.json();
    assert(data.telemetry.events.some(e=>e.step==='privacy_block'));
    assert.equal(data.telemetry.usage.calls,0);
    assert(!JSON.stringify(data).includes(marker));
  }
  assert.equal(reservations,0);
  const error=await send('run',{...live,skill:'allocation_review',question:'Explain risk.'});
  assert.equal(error.status,503);
  assert(!(await error.text()).includes(marker));
  const history=await (await send('observability')).json();
  assert.equal(history.runs.length,4);
  assert(!JSON.stringify(history).includes(marker));
});
test('provider response cannot introduce text into usage or add unrequested actions',async()=>{
  const provider=createProvider({env:{FINANCE_AI_ENABLED:'true',FINANCE_AI_KEY:'fixture',
    FINANCE_AI_MODEL:'mock',FINANCE_AI_PROVIDER:'deepseek'},transport:{post:async()=>({
    data:{usage:{prompt_tokens:'fixture',completion_tokens:-10},choices:[{finish_reason:'stop',
      message:{function_call:{name:'unavailable'},content:'{"action":"review_current"}'}}]}
  })}});
  await assert.rejects(provider.agentDecision({options:['review_current'],stage:'plan'}),{status:502});
  assert.deepEqual(provider.usage,{requests:1,input_tokens:0,output_tokens:0});
});
