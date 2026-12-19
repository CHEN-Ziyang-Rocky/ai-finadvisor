// Assemble the local plugin from an explicit list of public project assets.
const fs=require('node:fs');
const path=require('node:path');

const root=path.resolve(__dirname,'../..');
if (!process.argv[2]) {
    console.error('Supply a new output directory.');
    process.exit(1);
}
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out);
const manifestFiles=['plugin.json','mcp.json','skills/review-portfolio-evidence/SKILL.md',
    ...['financial-filing-research','portfolio-scenario-comparison'].flatMap(name=>[
        'skills/'+name+'/SKILL.md','skills/'+name+'/agents/openai.yaml'
    ])];
const runtimeFiles=[
    'tools/research-mcp/server.mjs','tools/research-mcp/example-trial.json','tools/research-mcp/package.json','tools/research-mcp/package-lock.json',
    'backend/assistant/safety.js','backend/assistant/library/reviewed.json',
    'backend/assistant/service.js','backend/assistant/skills.json','backend/demo/example.json',
    'backend/assistant/library/reflect.js','backend/assistant/library/search.js','backend/assistant/library/filing-scope.js',
    'backend/assistant/library/grounding.js','backend/assistant/library/annual.js','backend/assistant/library/annual.json','backend/assistant/library/annual-question.js',
    'backend/assistant/library/passages.json','backend/assistant/library/filings.json'
];
for (const [base,files] of [[__dirname,manifestFiles],[root,runtimeFiles]]) {
    for (const file of files) {
        const dest=path.join(out,file);
        fs.mkdirSync(path.dirname(dest),{recursive:true});
        fs.copyFileSync(path.join(base,file),dest);
    }
}
console.log(out);
