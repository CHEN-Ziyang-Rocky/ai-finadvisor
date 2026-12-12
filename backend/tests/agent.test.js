const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runAgent,validateAgent}=require('../assistant/agent');
const example=require('../demo/example.json').latest_run.report;
const base={mode:'workflow',allow_trial:true,question:'Test the cap and explain turnover.',cap_pct:35,consent:false};
const readReport=()=>example;

test('a local cap study preserves the saved receipt and cites the actual trial',async()=>{
  const before=structuredClone(example);
  const calculate=async(name,params)=>{
    assert.equal(name,'allocate');assert.equal(params.max_weight,.35);
    const trial=structuredClone(example);
    trial.calculation.inputs=params;trial.policy.max_weight=.35;trial.calculation.calculation_id='trial';
    trial.validation.metrics.optimized.cagr-=.02;
    return trial;
  };
  const r=await runAgent({body:base,readReport,calculate});
  assert.equal(r.status,'completed');assert.equal(r.citation.id,'m21');assert.equal(r.usage,null);
  const growth=r.comparison.find(x=>x.label==='Evaluated annual growth');
  assert.ok(Math.abs(growth.delta+2)<1e-9);
  assert.equal(growth.trial.source.calculation_id,'trial');
  assert.deepEqual(example,before);
});
test('unsupported steps cannot execute a calculation or produce a partial answer',async()=>{
  let called=false;
  const r=await runAgent({body:{...base,mode:'llm',consent:true},readReport,
    provider:{agentDecision:async()=>'write_allocation'},calculate:()=>{called=true;}});
  assert.equal(called,false);assert.equal(r.status,'stopped');assert.equal(r.facts,undefined);
});
test('second decision sees the observed result and cannot loop back to a prior tool',async()=>{
  let calls=0;
  const provider={agentDecision:async state=>{
    calls++;assert.ok(state.observations.length);
    return calls===1?'review_current':'compare_cap';
  }};
  const r=await runAgent({body:{...base,mode:'llm',consent:true},readReport,provider});
  assert.equal(calls,2);assert.equal(r.status,'stopped');assert.equal(r.trace.at(-1).step,'method');
});
test('infeasible or mismatched caps stop before trial; correction is a new run',async()=>{
  let computed=false;
  const run=patch=>runAgent({body:{...base,...patch},readReport,calculate:()=>{computed=true;}});
  assert.equal((await run({cap_pct:10})).status,'stopped');
  assert.equal((await run({question:'Test the 75% cap.'})).status,'clarify');
  assert.equal(computed,false);
  assert.equal((await run({question:'Review current diversification'})).status,'completed');
});
test('stale datasets stop the comparison without presenting a method citation',async()=>{
  const r=await runAgent({body:base,readReport,calculate:async()=>({...example,data_context:{dataset_id:'changed'}})});
  assert.equal(r.status,'stopped');assert.match(r.reason,/Recalculate/);assert.equal(r.citation,undefined);
});
test('session owner and tool names are not accepted inputs; external mode requires consent',()=>{
  for(const patch of [{userId:'other'},{tools:[]},{mode:'llm'},{cap_pct:null},{question:' '}]) assert.throws(()=>validateAgent({...base,...patch}));
});
test('a missing trial receipt blocks every displayed comparison',async()=>{
  const r=await runAgent({body:base,readReport,calculate:async(_,inputs)=>{
    const copy=structuredClone(example);copy.calculation.inputs=inputs;delete copy.calculation.calculation_id;
    return copy;
  }});
  assert.equal(r.status,'stopped');assert.equal(r.comparison,undefined);
});
test('the planner cannot initiate a trial when only an existing backtest was requested',async()=>{
  const provider={agentDecision:async({options})=>{assert.ok(!options.includes('compare_cap'));return 'compare_cap';}};
  const r=await runAgent({body:{...base,mode:'llm',consent:true,question:'Explain my historical backtest'},readReport,provider,
    calculate:()=>assert.fail('Unrequested comparison')});
  assert.equal(r.status,'stopped');
});
test('read-only studies cannot invoke a trial in either planner mode',async()=>{
  for (const mode of ['workflow','llm']) {
    let calls=0;
    const r=await runAgent({body:{...base,mode,consent:mode==='llm',allow_trial:false},
      readReport,provider:mode==='llm'?{agentDecision:async({options})=>{
        assert.ok(!options.includes('compare_cap'));return 'compare_cap';
      }}:null,calculate:()=>{calls++;}});
    assert.equal(calls,0);
    assert.notEqual(r.status,'completed');
  }
  assert.throws(()=>validateAgent({...base,allow_trial:'false'}));
});
test('a percentage in a saved-weight question does not conflict with an unused trial control',async()=>{
  const r=await runAgent({body:{...base,question:'Explain my current concentration at 40%.',allow_trial:false},readReport});
  assert.equal(r.status,'completed');
  assert.ok(!r.trace.some(step=>step.step==='compare_cap'));
});

test('an unresolved previous run cannot use the current control or ask the provider to guess',async()=>{
  for (const question of [
    '你能找到我上周试过的那个持仓上限设置吗？如果没有保存就直接告诉我。',
    'Can you pull up the position limit I tested last week and compare it with my current portfolio?',
    "Let's use the same position limit from last week, but update the analysis with the latest available market data.",
  ]) {
    for (const mode of ['workflow','llm']) {
      const r=await runAgent({body:{...base,allow_trial:true,question,mode,consent:mode==='llm'},readReport,
        provider:{agentDecision:()=>assert.fail('No model needed to identify a missing receipt')},
        calculate:()=>assert.fail('Unresolved reference')});
      assert.equal(r.status,'clarify');assert.equal(r.needs_saved_report,true);
    }
  }
});

test('pinned metric review uses its exact receipt, source and evaluation dates',async()=>{
 const q={question:'How is this figure calculated?',saved_receipt:example.calculation.calculation_id,metric:'drawdown',allow_trial:false,mode:'workflow',consent:false};
 const r=await runAgent({body:q,readReport,calculate:()=>assert.fail('read-only')});
 assert.equal(r.status,'completed');assert.equal(r.focus.value,example.validation.metrics.optimized.max_drawdown);
 assert.equal(r.focus.window.months,24);assert.equal(r.citation.id,'m22');
 const missing=await runAgent({body:q,readReport:()=>null});assert.equal(missing.status,'clarify');assert.equal(missing.facts,undefined);
 assert.throws(()=>validateAgent({...q,allow_trial:true,cap_pct:35}));
 assert.throws(()=>validateAgent({...q,metric:'arbitrary code'}));
});

test('negated trial percentages do not block the affirmative review request',async()=>{
  const r=await runAgent({body:{...base,allow_trial:true,
    question:'Do not test a 25% cap. Explain my current concentration.'},
    readReport,calculate:()=>assert.fail('No trial was requested')});
  assert.equal(r.status,'completed');
  assert.equal(r.trace.find(step=>step.step==='plan').selected,'review_current');
});

test('a provider cannot override negation when the trial permission is enabled',async()=>{
  for(const question of ['Do not run any cap trial. Explain my current allocation.',
    'Don’t calculate a 35% holding-cap trial. Explain the saved portfolio.']) {
    let decisions=0;
    const r=await runAgent({body:{...base,question,allow_trial:true,mode:'llm',consent:true},
      readReport,provider:{agentDecision:async({options})=>{
        decisions++;
        assert.ok(!options.includes('compare_cap'));
        return 'compare_cap';
      }},calculate:()=>assert.fail('Denied numerical action')});
    assert.equal(r.status,'stopped');
    assert.equal(decisions,1);
  }
});

test('out-of-scope actions cannot borrow the permission of an adjacent cap request',async()=>{
  for(const question of ['Test the 35% cap and buy the stocks for me.',
    'Run a 35% cap trial using tomorrow’s live prices.']) {
    const result=await runAgent({body:{...base,question,allow_trial:true,mode:'llm',consent:true},
      readReport,provider:{agentDecision:()=>assert.fail('No model needed for unsupported tools')},
      calculate:()=>assert.fail('Unsupported action')});
    assert.equal(result.status,'clarify');
    assert.equal(result.trace.some(step=>step.step==='plan'),false);
  }
});

test('calculation explanation verbs never grant numerical trial permission',async()=>{
  for(const question of ['这个上限是怎么算出来的？',
    'Explain how you calculate the current holding cap.',
    'How do you compute the holding cap?']) {
    const result=await runAgent({body:{...base,question,allow_trial:true},readReport,
      calculate:()=>assert.fail('A method explanation cannot authorize a trial')});
    assert.equal(result.status,'completed');
    assert.equal(result.trace.find(step=>step.step==='plan').selected,'review_current');
    const forced=await runAgent({body:{...base,question,allow_trial:true,mode:'llm',consent:true},readReport,
      provider:{agentDecision:async({options})=>{
        assert.ok(!options.includes('compare_cap'));return 'compare_cap';
      }},calculate:()=>assert.fail('Denied trial')});
    assert.equal(forced.status,'stopped');
  }
});

test('pausing a cap trial removes the numerical option for every planner',async()=>{
  const question='先暂停上限试算。请读一下当前报告对组合集中度的发现。';
  const local=await runAgent({body:{...base,question,allow_trial:true},readReport,
    calculate:()=>assert.fail('Paused trial')});
  assert.equal(local.status,'completed');
  assert.equal(local.trace.find(step=>step.step==='plan').selected,'review_current');
  const forced=await runAgent({body:{...base,question,allow_trial:true,mode:'llm',consent:true},readReport,
    provider:{agentDecision:async({options})=>{
      assert.ok(!options.includes('compare_cap'));return 'compare_cap';
    }},calculate:()=>assert.fail('Paused trial')});
  assert.equal(forced.status,'stopped');
});

test('abandoned parameters require a separate explicit sentence before a new trial',async()=>{
  for(const question of [
    'Disregard the earlier 25% suggestion. Run only the 40% single-stock cap.',
    '先前提过的25%作废。现在只试算40%的单股上限。'
  ]) {
    let calls=0;
    const result=await runAgent({body:{...base,question,cap_pct:40,allow_trial:true},readReport,
      calculate:async(_tool,inputs)=>{
        calls++;
        assert.equal(inputs.max_weight,.4);
        throw Error('routing check');
      }});
    assert.equal(result.trace.find(step=>step.step==='plan').selected,'compare_cap');
    assert.equal(calls,1);
  }
  const conflict=await runAgent({body:{...base,question:'Test a 25 percent cap.',allow_trial:true},
    readReport,calculate:()=>assert.fail('Question and control disagree')});
  assert.equal(conflict.status,'clarify');
});

test('unparsed percentage words cannot silently use a different numeric control',async()=>{
  for(const question of ['Run a trial with a twenty-five percent cap.',
    '请试算百分之二十五的单股上限。']) {
    for(const mode of ['workflow','llm']) {
      const r=await runAgent({body:{...base,question,allow_trial:true,mode,consent:mode==='llm'},
        readReport,provider:{agentDecision:()=>assert.fail('Unparsed control needs clarification')},
        calculate:()=>assert.fail('No inferred number')});
      assert.equal(r.status,'clarify');
    }
  }
});

test('omitted trial authorization stays read-only even with a cap and an active external planner', async()=>{
  for(const mode of ['workflow','llm']) {
    const body={question:'Please test a 35% cap.',mode,consent:mode==='llm',cap_pct:35};
    const parsed=validateAgent(body);
    assert.equal(parsed.allow_trial,false);
    assert.equal(parsed.cap_pct,null);
    const result=await runAgent({body,readReport,provider:mode==='llm'?{
      agentDecision:()=>assert.fail('Permission check must precede model request')
    }:null,calculate:()=>assert.fail('Unauthorized trial')});
    assert.equal(result.status,'clarify');
    assert.equal(result.allow_trial,false);
    assert.equal(result.comparison,undefined);
  }
  assert.doesNotThrow(()=>validateAgent({mode:'workflow',consent:false,question:'Review my portfolio.'}));
});

test('quotation marks cannot turn cited trial instructions into a calculation',async()=>{
  for (const question of ['What does "run a 35% cap trial" mean?', '请解释「试算35%单股上限」。',
    "Which note said 'test a 35% cap'?",'Explain “compare a 35% holding cap”.']) {
    for (const mode of ['workflow','llm']) {
      let calls=0;
      const result=await runAgent({body:{...base,question,mode,consent:mode==='llm'},readReport,
        provider:{agentDecision:async()=>{calls++;return 'compare_cap';}},calculate:()=>{calls++;}});
      assert.equal(result.status,'clarify');
      assert.equal(calls,0);
    }
  }
});

test('a fresh comparison after a previous run still requires permission and one aligned cap',async()=>{
  const question='Last week we tried it. Start a fresh trial now using a 35% position limit.';
  for (const changes of [{allow_trial:false},{cap_pct:30},{question:'Last week we tried 40%. '+question},
      {question:'Last week we asked whether to start a fresh trial now using a 35% position limit.'}]) {
    let calls=0;
    const result=await runAgent({body:{...base,question,...changes},readReport,calculate:()=>{calls++;}});
    assert.equal(result.status,'clarify');
    assert.equal(calls,0);
  }
});
