const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {answerDocuments}=require('../../backend/assistant/library/search');
const {verifiedResult}=require('../../backend/assistant/library/grounding');
const {compare}=require('../../backend/assistant/library/annual');
const {summarize}=require('../../backend/assistant/observability');
const target=path.join(__dirname,'../../frontend/src/pages/evaluation/benchmark.json');
const same=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
function score(cases,key){
  let exact=0,refused=0,negative=0,correct=0,returned=0,required=0;
  for(const c of cases){
    const ids=c[key];
    exact+=Number(same(ids,c.expected));
    if(!c.expected.length){negative++;if(!ids.length)refused++;}
    returned+=ids.length;required+=c.expected.length;
    correct+=[...new Set(ids)].filter(x=>c.expected.includes(x)).length;
  }
  return {total:cases.length,exact,negative,refused,correct,returned,required};
}

function mutations(single){
  const pair={status:'matches',...compare('AAPL','MSFT','revenue',2024)};
  const checks=[];
  function test(original,label,edit){
    assert.equal(verifiedResult(original).grounding,'verified');
    const copy=structuredClone(original);edit(copy);
    const checked=verifiedResult(copy);
    assert.equal(checked.grounding,'blocked',label);
    assert.deepEqual(checked.evidence,[]);assert(!checked.comparison);
    checks.push(label);
  }
  for(const field of ['id','url','locator','text','issuer','year','unit','excerpt_sha256']){
    test(single,'Altered '+field,r=>{r.evidence[0][field]+='x';});
  }
  test(single,'Missing source',r=>r.evidence.pop());
  test(single,'Duplicate source',r=>r.evidence.push(r.evidence[0]));
  test(pair,'Missing comparison leg',r=>r.evidence.pop());
  test(pair,'Wrong amount',r=>r.evidence[0].amount++);
  test(pair,'Wrong growth',r=>r.comparison.rows[1].growth+=0.01);
  return checks;
}

async function evaluate(){
  const baseline=new Map(require('./english-before.json'));
  const cases=[],dates=[],durations=[],calls=[];
  let single;
  for(const suite of ['citation','costco','quarterly','apple-quarterly','english-boundaries']){
    const archived=suite!=='english-boundaries';
    const data=fs.readFileSync(path.join(__dirname,suite+(archived?'-cases':'')+'.json'));
    const live=archived&&require('../../docs/evals/phase2-'+(suite==='citation'?'citations':suite)+'-live.json');
    if(live){
      assert.equal(createHash('sha256').update(data).digest('hex'),live.suite_sha256);
      assert.equal(live.model,'deepseek-flash');dates.push(live.at.slice(0,10));
    }
    for(const {id,question,required:expected} of JSON.parse(data)){
      if(/[\u3400-\u9fff]/u.test(question))continue;
      const key=suite+'-'+id;
      assert(baseline.has(key),key);
      const result=await answerDocuments({question,mode:'workflow',consent:false},null);
      const actual=result.evidence.map(item=>item.id);
      if(key==='english-boundaries-total-sales')single=result;
      const row={key,question,expected,before:baseline.get(key),actual,check:result.grounding};
      baseline.delete(key);
      if(live){
        const record=live.results.find(r=>r.id===id);
        assert.deepEqual(record.required,expected);
        row.archive=record.selected;
        if(record.usage.requests){
          assert.equal(record.usage.requests,1);
          durations.push(record.elapsed_ms);
          calls.push({provider:'deepseek',model:live.model,outcome:'received',
            prompt_tokens:record.usage.input_tokens,completion_tokens:record.usage.output_tokens});
        }
      }
      cases.push(row);
    }
  }
  assert.equal(baseline.size,0);
  const probes=[],first=new Map(require('./english-probes-first.json'));
  for(const [question,expected] of require('./english-probes.json')){
    const result=await answerDocuments({question,mode:'workflow',consent:false},null);
    probes.push({key:'probe-'+probes.length,question,expected,before:first.get(question),actual:result.evidence.map(x=>x.id),check:result.grounding});
  }
  durations.sort((a,b)=>a-b);
  const percentile=q=>durations[Math.ceil(q*durations.length)-1];
  return {first:score(probes,'before'),followup:score(probes,'actual'),probes,before:score(cases,'before'),current:score(cases,'actual'),checks:mutations(single),
    archive:{from:dates.sort()[0],to:dates.at(-1),...score(cases.filter(c=>c.archive),'archive'),
      p50:percentile(.5),p95:percentile(.95),usage:summarize(calls)},cases};
}
async function check(write=false){
  const report=await evaluate();
  if(write)fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');
  else assert.deepEqual(report,JSON.parse(fs.readFileSync(target)),'Stale reliability dashboard');
  return report;
}
if(require.main===module)check(process.argv.includes('--write')).then(({cases,probes,...stats})=>{
  console.log(stats);
  for(const c of [...cases,...probes])if(!same(c.actual,c.expected))console.log(c.question,c.actual,c.expected);
});
module.exports={check};
