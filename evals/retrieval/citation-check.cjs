const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {reviewQuestions}=require('../../tools/research-desk/review.cjs');
const suite=process.argv.includes('--apple-quarterly')?'apple-quarterly-cases.json':
    process.argv.includes('--quarterly')?'quarterly-cases.json':
    process.argv.includes('--costco')?'costco-cases.json':'citation-cases.json';
const raw=readFileSync(require.resolve('./'+suite));
const cases=JSON.parse(raw);

async function main() {
    const live=process.argv.includes('--live');
    const report=await reviewQuestions(cases.map(x=>x.question),{live});
    const results=report.rows.map((row,index)=>{
        const test=cases[index];
        const ids=row.evidence.map(e=>e.id);
        const outcome=test.required.length?(live?'supported':'matches'):'insufficient';
        const passed=row.status===outcome && !row.fallback
            && ids.length===test.required.length && test.required.every(id=>ids.includes(id));
        return {id:test.id,required:test.required,status:row.status,selected:ids,passed,
            fallback:row.fallback??null,usage:row.usage,elapsed_ms:row.elapsed_ms};
    });
    console.log(JSON.stringify({at:new Date().toISOString(),suite_sha256:createHash('sha256').update(raw).digest('hex'),
        mode:report.mode,model:report.rows.find(r=>r.model)?.model??null,totals:report.totals,
        passed:results.filter(x=>x.passed).length,total:results.length,results},null,2));
    if(results.some(x=>!x.passed)) process.exitCode=1;
}
main().catch(()=>{console.error('Citation evaluation failed.');process.exitCode=1;});
