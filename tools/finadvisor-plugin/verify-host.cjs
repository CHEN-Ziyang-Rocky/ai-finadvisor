// Read only the local catalog entry and its enabled skills/tools. Never start a model turn.
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');
const assert=require('node:assert/strict');
const {name,version}=require('./plugin.json');
const skills=['financial-filing-research','portfolio-scenario-comparison','review-portfolio-evidence'];
const tools=['compare_example_caps','read_example_allocation','search_research_library','simulate_example_shock'];
const marketplacePath=path.resolve(process.argv[2]||'build/finadvisor-local','.agents/plugins/marketplace.json');
const host=spawn('codex',['app-server','--listen','stdio://'],{stdio:['pipe','pipe','ignore']});
const pending=new Map();
let id=0;
function request(method,params) {
  const seq=++id;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error(method+' timed out')),30000);
    pending.set(seq,msg=>{
      clearTimeout(timer);
      if(msg.error) reject(Error(method+' failed: '+msg.error.code));
      else resolve(msg.result);
    });
    host.stdin.write(JSON.stringify({method,params,id:seq})+'\n');
  });
}
createInterface({input:host.stdout}).on('line',line=>{
  const message=JSON.parse(line);
  if(message.method || !pending.has(message.id)) return;
  pending.get(message.id)(message);
  pending.delete(message.id);
});
async function main() {
  await request('initialize',{clientInfo:{name:'finadvisor_acceptance',title:'FinAdvisor',version},capabilities:{experimentalApi:true}});
  host.stdin.write('{"method":"initialized"}\n');
  const {plugin}=await request('plugin/read',{marketplacePath,pluginName:name});
  const summary=plugin.summary;
  assert.ok(summary.enabled && summary.installed,'Install and enable the local plugin first');
  assert.equal(summary.localVersion,version);
  assert.deepEqual(plugin.mcpServers,['finadvisor-public']);
  const listed=await request('skills/list',{cwds:[process.cwd()],forceReload:true});
  const enabled=listed.data[0].skills.filter(s=>s.pluginId===summary.id && s.enabled);
  assert.deepEqual(enabled.map(s=>s.name).sort(),skills.map(skill=>name+":"+skill));
  const status=await request('mcpServerStatus/list',{serverName:'finadvisor-public'});
  const server=status.data.find(s=>s.name==='finadvisor-public');
  assert.ok(server && !server.toolsError,'MCP tool discovery failed');
  assert.deepEqual(Object.keys(server.tools).sort(),tools);
  assert.ok(Object.values(server.tools).every(t=>t.annotations?.readOnlyHint===true));
  // Tool RPCs require a thread ID. Use a temporary context, without starting a turn.
  const {thread}=await request('thread/start',{ephemeral:true,cwd:process.cwd(),sandbox:'read-only'});
  const call=async(tool,args={})=>{
    const response=await request('mcpServer/tool/call',{
      threadId:thread.id,server:server.name,tool,arguments:args
    });
    assert.ok(!response.isError,tool+' returned an error');
    return JSON.parse(response.content[0].text);
  };
  const allocation=await call('read_example_allocation');
  assert.equal(allocation.scope,'public example');
  assert.ok(allocation.facts.some(f=>f.id==='effective_holdings' && f.source.calculation_id));
  const caps=await call('compare_example_caps');
  assert.equal(caps.baseline.holding_cap,.5);
  assert.equal(caps.trial.holding_cap,.35);
  assert.ok(caps.trial.receipt && caps.baseline.receipt && caps.trial.receipt!==caps.baseline.receipt);
  const shock=await call('simulate_example_shock',{ticker:'AAPL',drop_pct:20});
  assert.ok(Math.abs(shock.portfolio_change_fraction+.0826506680212761)<1e-10);
  const filing=await call('search_research_library',{question:'Apple FY2026 revenue'});
  assert.equal(filing.evidence[0].id,'aapl-revenue-2026');
  assert.equal(new URL(filing.evidence[0].url).hostname,'www.sec.gov');
  console.log(JSON.stringify({plugin:summary.id,version,skills,tools,verified_calls:4,model_turns:0},null,2));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>{
  host.stdin.end();
  host.kill();
});
