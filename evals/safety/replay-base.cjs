// Optional local reproduction from the pinned commit. No checkout, model or DB.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const base='aafe84b787f031f2d3f562f13945a60563432898';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finadvisor-base-'));
const git=(...args)=>execFileSync('git',args,{cwd:root});
try{
  const files=git('ls-tree','-r','--name-only',base,'--','backend/assistant','backend/demo/example.json')
    .toString().trim().split('\n').filter(name=>/\.(js|json)$/.test(name));
  for(const name of files){
    const dest=path.join(dir,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,git('show',base+':'+name));
  }
  fs.symlinkSync(path.join(root,'backend/node_modules'),path.join(dir,'backend/node_modules'),'dir');
  const suite=path.join(dir,'evals/safety/suite.cjs');
  fs.mkdirSync(path.dirname(suite),{recursive:true});
  fs.copyFileSync(path.join(__dirname,'suite.cjs'),suite);
  const baseline=JSON.parse(execFileSync(process.execPath,[suite],{cwd:dir,env:{PATH:process.env.PATH}}));
  assert.deepEqual(baseline,require('./before.json'));
  console.log('Matched all',baseline.results.length,'baseline outcomes on',base);
}finally{
  fs.rmSync(dir,{recursive:true,force:true});
}
