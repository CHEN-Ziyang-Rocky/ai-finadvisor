const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {evaluate}=require('./suite.cjs');
const before=require('./before.json');
const target=path.resolve(__dirname,'../../frontend/src/pages/evaluation/safety.json');
async function check(write=false){
  const current=await evaluate();
  assert.equal(current.suite,before.suite,'Benchmark changed. Re-run both revisions on the same suite.');
  const labels=data=>data.results.map(({group,label})=>[group,label]);
  assert.deepEqual(labels(current),labels(before));
  const rows=current.results.map((r,i)=>({...r,before:before.results[i].pass}));
  const groups=[...new Set(rows.map(r=>r.group))].map(group=>{
    const list=rows.filter(r=>r.group===group);
    return {name:group,total:list.length,before:list.filter(r=>r.before).length,after:list.filter(r=>r.pass).length};
  });
  const report={base:'aafe84b',groups,rows};
  assert.equal(rows.length,31);
  assert.deepEqual(rows.filter(r=>!r.pass),[],'Safety or usability regression');
  if(write)fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');
  else assert.deepEqual(report,JSON.parse(fs.readFileSync(target)),'Dashboard snapshot is stale');
  return report;
}
if(require.main===module)check(process.argv.includes('--write')).then(({groups})=>console.table(groups));
module.exports={check};
