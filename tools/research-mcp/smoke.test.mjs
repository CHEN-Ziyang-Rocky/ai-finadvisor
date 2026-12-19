import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const here=path.dirname(fileURLToPath(import.meta.url));
test('packaged plugin launches its MCP connector and executes the public evidence workflow',async()=>{
  const temp=mkdtempSync(path.join(tmpdir(),'finadvisor-plugin-'));
  const root=path.join(temp,'plugin');
  const client=new Client({name:'verification',version:'1'});
  try {
    execFileSync(process.execPath,[path.join(here,'../finadvisor-plugin/package.cjs'),root]);
    const manifest=JSON.parse(readFileSync(path.join(root,'plugin.json'),'utf8'));
    const skill=readFileSync(path.join(root,'skills/review-portfolio-evidence/SKILL.md'),'utf8');
    const config=JSON.parse(readFileSync(path.join(root,'mcp.json'),'utf8')).mcpServers['finadvisor-public'];
    assert.equal(manifest.name,'finadvisor-research');
    assert.equal(config.type,'stdio');
    symlinkSync(path.join(here,'node_modules'),path.join(root,'tools/research-mcp/node_modules'),'dir');
    const transport=new StdioClientTransport({
      command:config.command==='node'?process.execPath:config.command,
      args:config.args.map(arg=>arg.replace('${PLUGIN_ROOT}',root)),
      cwd:root
    });
    await client.connect(transport);
    const {tools}=await client.listTools();
    assert.equal(tools.length,4);
    const skills=[skill,...['financial-filing-research','portfolio-scenario-comparison'].map(name=>
      readFileSync(path.join(root,'skills',name,'SKILL.md'),'utf8'))];
    assert.ok(tools.every(t=>t.annotations.readOnlyHint && skills.some(s=>s.includes(t.name))));
    const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text);
    const shock=await call('simulate_example_shock',{ticker:'AAPL',drop_pct:20});
    assert.ok(Math.abs(shock.portfolio_change_fraction + .0826506680212761)<1e-10);
    assert.equal((await client.callTool({name:'simulate_example_shock',arguments:{ticker:'AAPL',drop_pct:101}})).isError,true);
    const caps=await call('compare_example_caps',{});
    assert.equal(caps.months,24);
    assert.equal(caps.baseline.holding_cap,.5);
    assert.equal(caps.trial.holding_cap,.35);
    assert.ok(caps.trial.rolling.cagr<caps.baseline.rolling.cagr);
    assert.notEqual(caps.baseline.receipt,caps.trial.receipt);
    const allocation=await call('read_example_allocation',{});
    assert.equal(allocation.scope,'public example');
    assert.ok(allocation.facts.some(f=>f.id==='effective_holdings' && f.source.calculation_id));
    assert.equal((await call('search_research_library',{question:'Apple FY2026 revenue'})).evidence[0].id,'aapl-revenue-2026');
    const comparison=await call('search_research_library',{question:'Compare Apple, Microsoft and Costco FY2026 consolidated revenue.'});
    assert.deepEqual(comparison.evidence.map(row=>row.id).sort(),[
      'aapl-revenue-2026','cost-revenue-2026','msft-revenue-2026'
    ]);
    const pair=await call('search_research_library',{question:'Compare Apple and Microsoft revenue FY2024 and FY2025'});
    assert.equal(pair.comparison.rows[0].delta,25126);
    assert.equal(pair.evidence.length,4);
    const quarterly=await call('search_research_library',{question:'Costco FY2026 total revenue, Q3 vs. YTD'});
    assert.deepEqual(quarterly.evidence.map(row=>row.weeks).sort((a,b)=>a-b),[12,36]);
    assert.ok(quarterly.evidence.every(row=>new URL(row.url).pathname.endsWith('cost-20260510.htm')));
    const apple=await call('search_research_library',{question:'Apple FY2026 Q3 total net sales, Q3 vs. YTD'});
    assert.deepEqual(apple.evidence.map(row=>row.weeks).sort((a,b)=>a-b),[13,39]);
    assert.ok(apple.evidence.every(row=>row.fiscal_period_end==='2026-06-27'));
    const bilingual=await call('search_research_library',{question:'苹果2026财年第三季度的收入和前三季度累计收入各是多少？'});
    assert.equal(bilingual.review.attempts,2);
    assert.deepEqual(bilingual.evidence.map(row=>row.weeks),[13,39]);
    const unsupported=await call('search_research_library',{question:'What was Tesla FY2030 revenue?'});
    assert.deepEqual(unsupported.evidence,[]);
  } finally {
    await client.close();
    rmSync(temp,{recursive:true,force:true});
  }
});
