const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {summarize,startRun,createHistory}=require('../assistant/observability');
const {createUsageLedger}=require('../assistant/usage');
const {createAssistantRouter}=require('../assistant/router');
const {answerDocuments}=require('../assistant/library/search');

test('replay the English evidence suite, historical record fingerprints and tamper checks',async()=>{
  const report=await require('../../evals/retrieval/reliability.cjs').check();
  for(const group of [report.current,report.followup]){
    assert.equal(group.negative,group.refused);
    assert.equal(group.total,group.exact);
    assert.equal(group.required,group.correct);
  }
  assert.equal(report.checks.length,13);
});
test('source check rejects unauthorized selectors and avoids calls outside filing scope',async()=>{
  let calls=0;
  const provider={documentEvidence:async()=>{calls++;return ['aapl-revenue-2025'];}};
  const request=question=>answerDocuments({mode:'llm',consent:true,question},provider);
  assert.equal((await request('Amazon FY2025 Brazilian revenue')).grounding,'abstained');
  assert.equal(calls,0);
  await assert.rejects(request('Amazon FY2025 revenue'),{status:502});
});
const meta={provider:'deepseek',model:'deepseek-flash'};
test('bounds known and unknown cache splits, partial or unavailable billing remains visible',async()=>{
  const row={...meta,outcome:'received',prompt_tokens:1000000,completion_tokens:0};
  assert.deepEqual(summarize([row]).usd,[.003,.30]);
  assert.deepEqual(summarize([{...row,cached_prompt_tokens:1000000}]).usd,[.003,.006]);
  assert.deepEqual(summarize([]).usd,[0,0]);
  for(const change of [{model:'unknown'},{provider:'other'},{outcome:'pending'},{prompt_tokens:null},{cached_prompt_tokens:1000001}]){
    const unknown={...row,...change};
    assert.equal(summarize([unknown]).usd,null);
    assert.equal(summarize([unknown,row]).priced,1);
  }
  const ledger=createUsageLedger({execute:async(sql,args)=>{
    assert.match(sql,/UTC_DATE\(\) AND account_id=\?/);assert.deepEqual(args,[18]);return [[row]];
  }});
  assert.equal((await ledger.today(18)).input,1000000);
  const run=startRun('agent');
  await assert.rejects(run.capture(meta,async()=>{throw Error('private');}));
  const failed=run.finish({},503);
  assert.equal(failed.usage.usd,null);
  assert.deepEqual(failed.events.map(x=>x.step),['model_start','model_failed','failed']);
});
test('run storage is capped, expires and isolates workspaces',()=>{
  let time=0;
  const history=createHistory(()=>time);
  for(let i=0;i<32;i++)history.add('one',i+1);
  assert.equal(history.list('one').length,30);
  assert.equal(history.list('one')[0],32);
  assert.deepEqual(history.list('two'),[]);
  time+=3600000;
  assert.deepEqual(history.list('one'),[]);
});
test('private timeline includes actual measured model calls, never prompts, receipts or raw responses',async t=>{
  const app=express();app.use(express.json());
  app.use(createAssistantRouter({
    getContext:async req=>({owner:req.get('owner'),report:require('../demo/example.json').latest_run.report}),
    usageLedger:{recordCall:(_ctx,send)=>send(),today:async()=>{throw Error('unavailable');}},
    providerFactory:({recordCall})=>({documentEvidence:async(_q,sources)=>{
      await recordCall(meta,async()=>({data:{id:'private_response',usage:{prompt_tokens:13,completion_tokens:4,prompt_cache_hit_tokens:9}}}));
      return [sources[0].id];
    }})
  }));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(ok=>server.once('listening',ok));t.after(()=>server.close());
  const request=(owner,route='observability',body)=>fetch('http://127.0.0.1:'+server.address().port+'/'+route,{
    headers:{owner,'content-type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)
  });
  const {telemetry}=await (await request('owner-one','documents',{mode:'llm',consent:true,question:'Apple FY2025 revenue'})).json();
  assert.equal(telemetry.grounding,'verified');assert.equal(telemetry.usage.input,13);assert.equal(telemetry.usage.cached,9);
  assert.equal(telemetry.usage.calls,1);
  const agent=await (await request('owner-one','agent',{question:'Explain turnover in my current allocation.',mode:'workflow',consent:false})).json();
  assert.equal(agent.status,'completed');
  assert.ok(agent.telemetry.events.some(x=>x.step==='plan'));
  const page=await request('owner-one');
  assert.match(page.headers.get('cache-control'),/no-store/);
  const output=await page.json();
  assert.deepEqual(output.runs,[agent.telemetry,telemetry]);assert.equal(output.today,null);
  assert.doesNotMatch(JSON.stringify(output),/Apple|FY2025|allocation\.|private_response|owner-one|[a-f0-9]{64}/i);
  assert.deepEqual((await (await request('owner-two')).json()).runs,[]);
});
