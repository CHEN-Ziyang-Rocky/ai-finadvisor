const test=require('node:test');
const assert=require('node:assert/strict');
const {evaluate}=require('../../evals/retrieval/annual-check.cjs');
const {answerDocuments}=require('../assistant/library/search');
const {compare,companies}=require('../assistant/library/annual');
const catalog=require('../assistant/library/annual.json');

test('complete two-company annual comparisons and explicit abstention',async()=>{
  const t=await evaluate();
  assert.equal(t.newComplete,12);
  assert.equal(t.newAbstained,16);
});
test('all pairs, periods and measures require all four SEC facts',()=>{
  let answered=0;
  for(const a of Object.keys(companies))for(const b of Object.keys(companies)){
    for(const metric of ['revenue','operating'])for(const start of [2023,2024,2025]){
      const result=compare(a,b,metric,start);
      if(a===b || ![a,b].every(k=>catalog[k].years[start]&&catalog[k].years[start+1])){
        assert.equal(result,null);continue;
      }
      answered++;
      assert.equal(new Set(result.evidence.map(e=>e.url)).size,4);
      assert.ok(result.evidence.every(e=>new URL(e.url).hostname==='www.sec.gov'));
    }
  }
  assert.equal(answered,164);
  assert.equal(compare('AAPL','MSFT','earnings',2024),null);
});
test('calculation needs no model and gives cited amounts even with consent',async()=>{
  const reply=await answerDocuments({question:'Compare AAPL and MSFT FY2024 and FY2025 revenue',mode:'llm',consent:true},
    {documentEvidence:()=>assert.fail('unexpected model call')});
  assert.equal(reply.mode,'workflow');
  assert.equal(reply.model,null);
  assert.deepEqual(reply.evidence.map(e=>e.amount),[391035,416161,245122,281724]);
  assert.deepEqual(reply.comparison.rows.map(e=>e.delta),[25126,36602]);
});
test('ambiguous scopes never yield a partial comparison',async()=>{
  for(const question of [
    'Compare Apple and Ford FY2024 and FY2025 revenue',
    'Compare Ford and Apple FY2024 and FY2025 revenue',
    '比较苹果和福特2024和2025财年营收',
    'Compare Apple FY2024 vs Microsoft FY2025 revenue',
    'Apple and Microsoft revenue FY2024 and FY2025 excluding services',
    '比较苹果和微软2024年和2025年的云收入',
    'Compare Apple and Microsoft FY2024 and FY2025 revenue, not operating income'
  ]){
    const reply=await answerDocuments({question,mode:'workflow'},null);
    assert.equal(reply.status,'insufficient',question);
    assert.deepEqual(reply.evidence,[]);
  }
});
