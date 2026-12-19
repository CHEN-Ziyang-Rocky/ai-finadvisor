const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const mysql=require('mysql2/promise');
const {createUsageLedger}=require('../assistant/usage');
const {createProvider}=require('../assistant/provider');
const {skills}=require('../assistant/service');

const context={account:'example-a',route:'run',provider:'deepseek',model:'test-model'};

test('a budget storage error denies the call without exposing SQL diagnostics',async()=>{
    const ledger=createUsageLedger({getConnection:async()=>{throw Error('internal SQL diagnostics');}});
    let sent=false;
    const provider=createProvider({
        env:{FINANCE_AI_ENABLED:'true',FINANCE_AI_PROVIDER:'deepseek',FINANCE_AI_MODEL:'test-model',FINANCE_AI_KEY:'fixture'},
        recordCall:(metadata,send)=>ledger.recordCall({...context,...metadata},send),
        transport:{post:async()=>{sent=true;}}
    });
    await assert.rejects(provider.choose(skills[0],{question:'fixture'}),
        error=>error.status===503 && /usage recording/.test(error.message) && !error.message.includes('SQL'));
    assert.equal(sent,false);
});

const socketPath=process.env.FIN_ASSISTANT_TEST_MYSQL_SOCKET;
test('real MySQL enforces account and site limits across independent pools and records unknowns', {skip:!socketPath}, async()=>{
    // The fixture server is a locally initialized, socket-only MySQL instance.
    const options={socketPath,user:'root',database:'finadvisor_usage_test'};
    const first=mysql.createPool(options), second=mysql.createPool(options);
    try {
        const file=await readFile(require.resolve('../db/migrations/assistant-usage.sql'),'utf8');
        for(const stmt of file.split(';').map(s=>s.trim()).filter(Boolean)) await first.query(stmt);
        const settings={siteLimit:4,accountLimit:2};
        const a=createUsageLedger(first,settings), b=createUsageLedger(second,settings);
        let sent=0;
        const success=async()=>{sent++;return {status:200,data:{id:'call-fixture',usage:{prompt_tokens:34,completion_tokens:5,prompt_cache_hit_tokens:7}}};};
        const concurrent=await Promise.allSettled(Array.from({length:6},(_,i)=>
            (i%2?a:b).recordCall({...context,route:i%2?'agent':'run'},success)
        ));
        assert.equal(sent,2);
        assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,2);
        assert.ok(concurrent.filter(r=>r.status==='rejected').every(r=>r.reason.status===429));
        await first.end();
        await assert.rejects(b.recordCall(context,success),{status:429});
        await assert.rejects(b.recordCall({...context,account:'example-b',route:'documents'},async()=>{
            throw Error('simulated transport timeout');
        }),/timeout/);
        await b.recordCall({...context,account:'example-b'},success);
        await assert.rejects(b.recordCall({...context,account:'example-c'},success),{status:429});
        const [rows]=await second.query('SELECT outcome,route,prompt_tokens,completion_tokens,cached_prompt_tokens,provider_response_id FROM assistant_model_calls');
        assert.equal(rows.length,4);
        const received=rows.filter(r=>r.outcome==='received');
        assert.equal(received.length,3);
        assert.ok(received.every(r=>r.prompt_tokens===34 && r.completion_tokens===5 && r.cached_prompt_tokens===7 && r.provider_response_id==='call-fixture'));
        assert.equal(rows.find(r=>r.route==='documents').outcome,'unknown');
        await second.query("UPDATE assistant_model_calls SET outcome='pending' WHERE outcome='unknown'");
        await assert.rejects(b.recordCall({...context,account:'example-c'},success),{status:429});
        assert.equal(sent,3);
    } finally {
        await Promise.allSettled([first.end(),second.end()]);
    }
});

test('the three signed-in assistant endpoints record model calls under the server-resolved account',async t=>{
    const express=require('express');
    const {createAssistantRouter}=require('../assistant/router');
    const fixture=require('../demo/example.json').latest_run.report;
    const seen=[];
    const app=express();
    app.use(express.json());
    app.use('/assistant',createAssistantRouter({
        getContext:async()=>({owner:'server-resolved',report:fixture}),
        usageLedger:{recordCall:async(metadata,send)=>{seen.push(metadata);return send();}},
        providerFactory:({recordCall})=>createProvider({
            env:{FINANCE_AI_ENABLED:'true',FINANCE_AI_PROVIDER:'deepseek',FINANCE_AI_MODEL:'test-model',FINANCE_AI_KEY:'fixture'},
            recordCall,
            transport:{post:async(_url,request)=>{
                const instruction=request.messages[0].content;
                const message=request.tools ? {tool_calls:[{type:'function',id:'fixture-call',function:{name:'inspect_allocation',arguments:'{}'}}]} :
                    {content:instruction.startsWith('Classify')?'{"action":"clarify"}':
                        instruction.startsWith('Select up to')?'{"ids":["aapl-revenue-2026"]}':'{"fact_ids":["largest_holding"]}'};
                return {status:200,data:{choices:[{finish_reason:request.tools?'tool_calls':'stop',message}]}};
            }}
        })
    }));
    const server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    t.after(()=>server.close());
    const send=(route,body)=>fetch('http://127.0.0.1:'+server.address().port+'/assistant/'+route,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    const live={mode:'llm',consent:true};
    assert.equal((await send('run',{...live,skill:'allocation_review',user_id:'client-supplied'})).status,200);
    assert.equal((await send('documents',{...live,question:'Apple FY2026 revenue'})).status,200);
    assert.equal((await send('agent',{...live,question:'Explain my current portfolio.',allow_trial:false})).status,200);
    const vague=await send('agent',{...live,question:'Can you help?',allow_trial:false});
    assert.equal(vague.status,200);
    assert.equal((await vague.json()).status,'clarify');
    assert.deepEqual(seen.map(x=>x.route),['run','run','documents','agent']);
    assert.ok(seen.every(x=>x.account==='server-resolved' && x.provider==='deepseek'));
});
