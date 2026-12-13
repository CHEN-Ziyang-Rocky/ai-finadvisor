// Score exact sets. A partial comparison is a failure even with one correct citation.
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {answerDocuments}=require('../../backend/assistant/library/search');
const raw=readFileSync(require.resolve('./zh-filings.json'));
async function main(){
  const rows=[];
  for(const {id,question,required} of JSON.parse(raw)){
    const result=await answerDocuments({mode:'workflow',question,consent:false},null);
    const actual=result.evidence.map(p=>p.id);
    const passed=result.status===(required.length?'matches':'insufficient') &&
      actual.length===required.length && required.every(k=>actual.includes(k));
    rows.push({id,actual,passed,rewritten:Boolean(result.review?.rewritten),
      group:required.length===0?'abstain':/^[ac]/.test(id)?'two_periods':'other_supported'});
  }
  const groups={};
  for(const key of new Set(rows.map(r=>r.group))){
    const items=rows.filter(r=>r.group===key);
    groups[key]=[items.filter(r=>r.passed).length,items.length];
  }
  const passed=rows.filter(r=>r.passed).length;
  console.log(JSON.stringify({dataset_sha256:createHash('sha256').update(raw).digest('hex'),
    mode:'workflow',passed,total:rows.length,groups,rewritten:rows.filter(r=>r.rewritten).length,rows},null,2));
  if(process.argv.includes('--check') && passed!==rows.length) process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
