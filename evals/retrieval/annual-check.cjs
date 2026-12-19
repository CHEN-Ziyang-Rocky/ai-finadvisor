const assert=require('node:assert/strict');
const library=require('../../backend/assistant/library/search');
const {buildReviewer}=require('../../backend/assistant/library/reflect');
const reports=require('../../backend/assistant/library/annual.json');
const cases=require('./annual-pairs.json');
const catalog=require('../../frontend/src/pages/filings/catalog.json');

function grade(result,target) {
  if(target===null)return result.status==='insufficient' && !result.evidence.length && !result.comparison;
  if(!result.comparison || result.evidence.length!==4)return false;
  const [a,b,metric,year]=target.split(' ');
  const {comparison,evidence}=result;
  assert.equal(comparison.metric,metric);
  assert.equal(comparison.start,+year);
  assert.equal(comparison.end,+year+1);
  for(const [i,ticker] of [a,b].entries()){
    const filing=catalog.find(d=>d.issuer===ticker && d.form==='10-K');
    const amounts=[];
    for(const j of [0,1]){
      const cell=evidence[2*i+j];
      const period=reports[ticker].years[+year+j];
      assert.equal(cell.id,ticker.toLowerCase()+'-'+metric+'-'+(+year+j));
      assert.equal(cell.fiscal_period_end,period.end);
      assert.equal(cell.fiscal_period_start,period.start);
      assert.equal(cell.url,filing.url+'#'+period[metric].anchor);
      assert.equal(cell.amount,period[metric].amount);
      assert.equal(cell.unit,'USD millions');
      amounts.push(cell.amount);
    }
    const row=comparison.rows[i];
    assert.equal(row.ticker,ticker);
    assert.equal(row.delta,amounts[1]-amounts[0]);
    assert.ok(Math.abs(row.growth-(amounts[1]/amounts[0]-1))<1e-12);
  }
  return true;
}

async function evaluate(){
  // Baseline: original bounded graph and original three-candidate retrieval.
  const review=buildReviewer(require('node:module').createRequire(require.resolve('../../backend/package.json'))('@langchain/langgraph'),library.retrieve);
  const totals={answerable:0,unsupported:0,oldComplete:0,newComplete:0,oldAbstained:0,newAbstained:0};
  for(const [question,target] of cases){
    const baseline=await review(question);
    const result=await library.answerDocuments({question,mode:'workflow',consent:false},null);
    const prior=baseline.candidates;
    if(target){
      totals.answerable++;
      if(prior.length===4 && prior.every(p=>result.evidence.some(e=>e.id===p.id)))totals.oldComplete++;
      if(grade(result,target))totals.newComplete++;
    }else{
      totals.unsupported++;
      if(!prior.length)totals.oldAbstained++;
      if(grade(result,target))totals.newAbstained++;
    }
    assert.ok(grade(result,target),question);
  }
  return totals;
}
if(require.main===module)evaluate().then(console.log).catch(e=>{console.error(e);process.exitCode=1;});
module.exports={evaluate};
