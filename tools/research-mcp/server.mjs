import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import engine from '../../backend/assistant/service.js';
import * as runtime from '@langchain/langgraph';
import library from '../../backend/assistant/library/search.js';
import example from '../../backend/demo/example.json' with {type:'json'};

import trial from './example-trial.json' with {type:'json'};

const search=library.createSearch(runtime);
const base=example.latest_run.report;
const server=new McpServer({name:'finadvisor-public-research',version:'1.1.0'});
const annotations={readOnlyHint:true,destructiveHint:false,openWorldHint:false};
const output=data=>({content:[{type:'text',text:JSON.stringify(data)}]});
server.registerTool('read_example_allocation',{
  description:'Read numerical facts from the frozen public demonstration portfolio.',inputSchema:{},annotations
},async()=>{
  const ev=await engine.execute(engine.skills.find(s=>s.id==='allocation_review'),{},example.latest_run.report);
  return output({scope:'public example',facts:ev.facts,limitations:ev.limitations,context:ev.context});
});
server.registerTool('search_research_library',{
  description:'Find public methodology and filing passages with verifiable citations.',
  inputSchema:{question:z.string().trim().min(1).max(500)},annotations
},async({question})=>output(await search({question,mode:'workflow'},null)));
server.registerTool('simulate_example_shock',{
  description:'Estimate the immediate impact of one price decline in the frozen sample. All other prices stay fixed.',
  inputSchema:{ticker:z.enum(base.stock_tickers),drop_pct:z.number().finite().min(0).max(100)},annotations
},async({ticker,drop_pct})=>{
  const index=base.stock_tickers.indexOf(ticker);
  const weight=base.allocations[index];
  return output({scope:'public example',ticker,drop_pct,weight,portfolio_change_fraction:-weight*drop_pct/100,
    context:base.data_context,calculation_id:base.calculation.calculation_id,
    assumption:'Instantaneous price change before costs. All other prices fixed. No trades or forecast.'});
});
server.registerTool('compare_example_caps',{
  description:'Compare the frozen public 50% and 35% caps using the same historical months and costs.',
  inputSchema:{},annotations
},async()=>{
  const evidence=await engine.execute(engine.skills.find(s=>s.id==='cap_comparison'),{cap_pct:35},base,async()=>trial);
  const summarize=r=>({receipt:r.calculation.calculation_id,holding_cap:r.policy.max_weight,
    effective_holdings:r.diagnostics.effective_holdings,rolling:r.validation.metrics.optimized});
  return output({scope:'public example',context:evidence.context,months:base.validation.test_months,
    cost_bps:base.policy.cost_bps,baseline:summarize(base),trial:summarize(trial),limitations:evidence.limitations});
});
await server.connect(new StdioServerTransport());
