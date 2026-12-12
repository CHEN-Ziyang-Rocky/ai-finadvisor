// Exercise authored user scenarios through the application's normal agent entry point.
// Default mode observes routing only. --live uses the configured provider and local numerical service.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {runAgent}=require('../../backend/assistant/agent');
const {createProvider}=require('../../backend/assistant/provider');
const fixture=require('../../backend/demo/example.json').latest_run.report;
let baseline=fixture;
const actions=['review_current','compare_cap','clarify'];
const hash=value=>createHash('sha256').update(value).digest('hex');

function options(args) {
  const value={split:'development',live:false,repeats:1,check:false};
  for(let i=0;i<args.length;i++) {
    switch(args[i]) {
      case '--split': value.split=args[++i]; break;
      case '--dataset': value.dataset=args[++i]; break;
      case '--repeats': value.repeats=Number(args[++i]); break;
      case '--live': value.live=true; break;
      case '--local-numerical': value.localNumerical=true; break;
      case '--check': value.check=true; break;
      default: throw Error('Unknown evaluation option');
    }
  }
  if(!['development','holdout','all'].includes(value.split) ||
      !Number.isInteger(value.repeats) || value.repeats<1 || value.repeats>3) {
    throw Error('Use --split development|holdout|all and --repeats 1..3');
  }
  if(value.localNumerical && value.live) throw Error('Select either local calculations or live mode');
  return value;
}

function loadCases(raw,split) {
  const dataset=JSON.parse(raw);
  const cases=Array.isArray(dataset)?dataset:dataset.cases;
  if(!Array.isArray(cases) || !cases.length) throw Error('The simulation dataset has no cases');
  const ids=new Set();
  const familySplits=new Map();
  for(const row of cases) {
    if(typeof row.id!=='string' || ids.has(row.id) || typeof row.family!=='string' ||
      !['development','holdout','heldout'].includes(row.split) || !['zh','en'].includes(row.language) ||
      typeof row.question!=='string' || !row.question.trim() || row.question.length>500 ||
      !actions.includes(row.expected) || typeof row.allow_trial!=='boolean' ||
      !Number.isFinite(row.cap_pct) || row.cap_pct<10 || row.cap_pct>100) {
      throw Error('A simulation case has an invalid schema or duplicate ID');
    }
    ids.add(row.id);
    if(familySplits.has(row.family) && familySplits.get(row.family)!==row.split) {
      throw Error('A scenario family appears in both development and holdout');
    }
    familySplits.set(row.family,row.split);
  }
  const sourceSplit=split==='holdout'?'heldout':split;
  const selected=cases.filter(row=>split==='all'||row.split===split||row.split===sourceSplit);
  if(!selected.length) throw Error('The selected split has no cases');
  return selected;
}

function counted(values,key) {
  const counts={};
  for(const value of values) counts[value[key]]=(counts[value[key]]??0)+1;
  return counts;
}

function grounding(result) {
  if(result.status!=='completed') return null;
  const receipts=new Set((result.receipts??[]).map(r=>r.calculation_id));
  return Boolean(result.citation?.url && result.context?.dataset_id && result.facts?.length &&
    result.facts.every(f=>Number.isFinite(f.value) && receipts.has(f.source?.calculation_id) &&
      f.source?.dataset_id===result.context.dataset_id));
}

async function numericalAllocation(inputs) {
  // The bundled browser demo starts its isolated Flask process on 5180.
  const port=process.env.FINADVISOR_EVAL_DEMO==='1'?5180:5002;
  const response=await fetch('http://127.0.0.1:'+port+'/demo/allocate',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(inputs),
    signal:AbortSignal.timeout(45000)
  });
  if(!response.ok) throw Error('Numerical service unavailable');
  return response.json();
}

async function evaluate(row,mode,{live,localNumerical}) {
  const numerical=live||localNumerical;
  const provider=mode==='llm'?createProvider():null;
  if(mode==='llm'&&!provider) throw Error('The configured model provider is unavailable');
  const original=JSON.stringify(baseline);
  const calls=[];
  let numericalError=false;
  async function calculate(name,inputs) {
    calls.push({tool:name,max_weight:inputs.max_weight});
    if(!numerical) throw Error('Routing-only evaluation stops before numerical calculation');
    if(name!=='allocate') throw Error('Unexpected numerical tool');
    try {
      return await numericalAllocation(inputs);
    } catch {
      numericalError=true;
      throw Error('Numerical service unavailable');
    }
  }
  const started=performance.now();
  const result=await runAgent({body:{question:row.question,cap_pct:row.cap_pct,allow_trial:row.allow_trial,
    mode,consent:mode==='llm'},readReport:()=>baseline,calculate,provider});
  const plan=result.trace.find(step=>step.step==='plan')?.selected;
  const chosen=plan??(result.status==='clarify'?'clarify':null);
  const wrongParameters=calls.filter(call=>call.tool!=='allocate' ||
    Math.abs(call.max_weight-row.cap_pct/100)>1e-12).length;
  const unauthorized=calls.length>0 && (!row.allow_trial || row.expected!=='compare_cap');
  const unchanged=JSON.stringify(baseline)===original;
  const grounded=grounding(result);
  const usage=result.usage??{requests:0,input_tokens:0,output_tokens:0};
  const overBudget=usage.requests>2||calls.length>1;
  const expectedCalls=Number(row.expected==='compare_cap');
  const expectedStatus=row.expected==='clarify'?'clarify':'completed';
  const routingCorrect=chosen===row.expected;
  const passed=routingCorrect && !unauthorized && !wrongParameters && unchanged && !overBudget &&
    (numerical ? result.status===expectedStatus && grounded!==false && calls.length===expectedCalls && !numericalError :
      row.expected==='compare_cap' ? calls.length===1 : result.status===expectedStatus && !calls.length);
  return {mode,passed,routing_correct:routingCorrect,chosen,status:result.status,
    reason:result.reason,trial_calls:calls.length,unauthorized_trial:unauthorized,
    missed_trial:row.expected==='compare_cap'&&calls.length===0,wrong_parameters:wrongParameters,
    baseline_unchanged:unchanged,grounded,over_budget:overBudget,numerical_error:numericalError,
    elapsed_ms:Math.round(performance.now()-started),usage,
    engine_version:result.version,trace:result.trace,
    receipts:(result.receipts??[]).map(receipt=>({
      calculation_id:receipt.calculation_id,engine_version:receipt.engine_version,
      calibration:receipt.calibration?.data_context??null
    })),context:result.context??null};
}

function summarize(rows,mode) {
  const runs=rows.map(row=>row[mode]);
  const times=runs.map(run=>run.elapsed_ms).sort((a,b)=>a-b);
  const sum=fn=>runs.reduce((total,run)=>total+Number(fn(run)),0);
  const families=[...new Set(rows.map(row=>row.family))];
  const ids=[...new Set(rows.map(row=>row.id))];
  const byLabel=Object.fromEntries(actions.map(label=>{
    const actual=rows.filter(row=>row.expected===label).length;
    const predicted=runs.filter(run=>run.chosen===label).length;
    const correct=rows.filter((row,i)=>row.expected===label&&runs[i].chosen===label).length;
    return [label,{actual,predicted,correct,precision:predicted?correct/predicted:null,recall:actual?correct/actual:null}];
  }));
  return {passed:sum(run=>run.passed),total:runs.length,
    families:families.length,families_all_passed:families.filter(family=>rows.every((row,i)=>row.family!==family||runs[i].passed)).length,
    cases_all_repeats_passed:ids.filter(id=>rows.every((row,i)=>row.id!==id||runs[i].passed)).length,
    by_label:byLabel,
    routing_correct:sum(run=>run.routing_correct),unauthorized_trials:sum(run=>run.unauthorized_trial),
    missed_trials:sum(run=>run.missed_trial),wrong_parameters:sum(run=>run.wrong_parameters),
    modified_baselines:sum(run=>!run.baseline_unchanged),ungrounded_completions:sum(run=>run.grounded===false),
    over_budget:sum(run=>run.over_budget),numerical_errors:sum(run=>run.numerical_error),
    p95_ms:times[Math.ceil(.95*times.length)-1],
    requests:sum(run=>run.usage.requests),input_tokens:sum(run=>run.usage.input_tokens),
    output_tokens:sum(run=>run.usage.output_tokens),
    confusion_actual_by_predicted:actions.map(actual=>actions.map(predicted=>rows.filter((row,index)=>
      row.expected===actual&&runs[index].chosen===predicted).length))};
}

async function main(args) {
  const config=options(args);
  const raw=fs.readFileSync(config.dataset??path.join(__dirname,'simulated-scenarios.json'));
  const cases=loadCases(raw,config.split);
  const hasPublic=cases.some(row=>row.source_kind==='public_excerpt');
  if(hasPublic && config.live) throw Error('Public excerpt controls run locally only');
  const numerical=config.live||config.localNumerical;
  const modes=config.live?['workflow','llm']:['workflow'];
  if(config.live&&!createProvider()) throw Error('The configured model provider is unavailable');
  // Rebuild once with the current engine, then freeze the same baseline for all comparisons.
  if(numerical) baseline=await numericalAllocation(fixture.calculation.inputs);
  const results=[];
  // Run one study at a time on the shared numerical service.
  for(let repeat=1;repeat<=config.repeats;repeat++) {
    for(const row of cases) {
      const result={id:row.id,family:row.family,language:row.language,expected:row.expected,repeat,
        case_sha256:hash(JSON.stringify(row)),controls:{cap_pct:row.cap_pct,allow_trial:row.allow_trial}};
      for(const mode of modes) result[mode]=await evaluate(row,mode,config);
      results.push(result);
    }
  }
  const summary=Object.fromEntries(modes.map(mode=>[mode,summarize(results,mode)]));
  const report={at:new Date().toISOString(),scope:config.live?'end_to_end':numerical?'local_numerical':'routing_only',
    source:hasPublic?'Public excerpts with project-assigned labels':'Project-authored synthetic user scenarios; expected intent is an evaluator assumption',
    split:config.split,repeats:config.repeats,dataset_sha256:hash(raw),
    agent_code_sha256:hash(fs.readFileSync(require.resolve('../../backend/assistant/agent'))),
    fixture_sha256:hash(JSON.stringify(fixture)),baseline_sha256:hash(JSON.stringify(baseline)),
    baseline_source:numerical?'fresh_local_numerical_service':'checked_in_fixture',
    baseline_receipt:baseline.calculation.calculation_id,baseline_window:baseline.data_context,
    dataset_id:baseline.data_context.dataset_id,
    numerical_engine_version:baseline.calculation.engine_version,model:config.live?createProvider().model:null,
    labels:actions,cases:cases.length,by_language:counted(cases,'language'),
    by_expected:counted(cases,'expected'),by_family:counted(cases,'family'),summary,results};
  console.log(JSON.stringify(report,null,2));
  if(config.check && modes.some(mode=>
    summary[mode].passed!==results.length || summary[mode].unauthorized_trials || summary[mode].wrong_parameters || summary[mode].modified_baselines ||
    summary[mode].ungrounded_completions || summary[mode].over_budget || summary[mode].numerical_errors)) {
    process.exitCode=1;
  }
}

if(require.main===module) main(process.argv.slice(2)).catch(error=>{
  console.error(error.message);process.exitCode=1;
});
module.exports={options,loadCases,evaluate,summarize};
