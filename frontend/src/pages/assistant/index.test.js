import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import Assistant from './index';
import api from '../../api';
import {demoToken} from '../../utils/demo';
jest.mock('../../utils/demo',()=>({demoToken:jest.fn()}));
jest.mock('../../api',()=>({__esModule:true,default:{get:jest.fn(),post:jest.fn()}}));
const openPanel=name=>fireEvent.click(screen.getByText(name,{selector:'summary'}));
const skills=[{id:'allocation_review',title:'Review allocation'},{id:'goal_check',title:'Check goal'},{id:'cap_comparison',title:'Compare cap'}];
beforeEach(()=>{jest.clearAllMocks();demoToken.mockReturnValue(null);api.get.mockResolvedValue({data:{live_enabled:false,skills}});});
test('one click retrieves portfolio figures and preserves the source disclosure',async()=>{
 api.post.mockResolvedValue({data:{mode:'workflow',skill:skills[0],notice:'No model was called.',evidence:{context:{start:'2021-10',end:'2026-09',observations:60}},answer:[{id:'largest_holding',value:.413,text:'Largest stock weight: 41.3%.',source:{path:'max(allocations)',calculation_id:'receipt-123'}}],limitations:[{id:'l',text:'Historical results are not forecasts.'}],trace:[],version:'test',elapsed_ms:10}});
 render(<Assistant/>);
 const button=screen.getByRole('button',{name:/How concentrated is my portfolio/});
 await waitFor(()=>expect(button).not.toBeDisabled());
 expect(api.post).not.toHaveBeenCalled();
 fireEvent.click(button);
 expect(await screen.findByText('41.3%')).toBeVisible();
 expect(screen.getByText('Local calculation · no model called')).toBeVisible();
 expect(api.post).toHaveBeenCalledWith('/assistant/run',expect.objectContaining({skill:'allocation_review',mode:'workflow',question:'',consent:false}),expect.any(Object));
 expect(screen.getByText('Historical results are not forecasts.')).toBeInTheDocument();
 openPanel('Figures, sources and calculation details');
 expect(screen.getByText(/Evidence: max/)).toBeInTheDocument();
});

test('annual report shortcut shows a citation with a single local request',async()=>{
 api.post.mockResolvedValue({data:{mode:'workflow',status:'matches',evidence:[
  {id:'apple',text:'Apple reported USD 478,834 million.',url:'https://www.sec.gov/example',title:'Apple Form 10-K',version:'FY2026',locator:'Item 8'}
 ]}});
 render(<Assistant/>);
 const button=screen.getByRole('button',{name:/What was Apple/});
 await waitFor(()=>expect(button).not.toBeDisabled());
 fireEvent.click(button);
 expect(await screen.findByText('Apple reported USD 478,834 million.')).toBeVisible();
 expect(screen.getByRole('link',{name:'Apple Form 10-K · FY2026 · Item 8'})).toHaveAttribute('href','https://www.sec.gov/example');
 expect(api.post).toHaveBeenCalledTimes(1);
 expect(api.post).toHaveBeenCalledWith('/assistant/documents',expect.objectContaining({mode:'workflow',consent:false,question:expect.stringContaining('FY2026')}),expect.any(Object));
});

test('trial shortcut runs the labeled cap directly and offers an input adjustment',async()=>{
 api.post.mockResolvedValue({data:{mode:'workflow',skill:skills[2],answer:[],limitations:[],evidence:{inputs:{max_weight:.35}}}});
 render(<Assistant/>);
 const button=screen.getByRole('button',{name:/What if I cap each stock at 35%/});
 await waitFor(()=>expect(button).not.toBeDisabled());
 fireEvent.click(button);
 expect(await screen.findByText(/Trial holding cap 35%/)).toBeVisible();
 expect(api.post).toHaveBeenCalledWith('/assistant/run',expect.objectContaining({skill:'cap_comparison',cap_pct:35,mode:'workflow',consent:false}),expect.any(Object));
 fireEvent.click(screen.getByRole('button',{name:'Change the trial cap'}));
 expect(screen.getByRole('spinbutton',{name:'Trial holding cap (%)'})).toHaveValue(35);
});

test('goal controls use explicit real target and errors do not pretend success',async()=>{
 api.post.mockRejectedValue({response:{data:{error:'Recalculate baseline first.'}}});render(<Assistant/>);openPanel('Choose a task and change its settings');
 await waitFor(()=>expect(screen.getByRole('button',{name:'Run custom study'})).not.toBeDisabled());
 fireEvent.mouseDown(screen.getByLabelText('Research task'));fireEvent.click(screen.getByRole('option',{name:'Check goal'}));
 fireEvent.change(screen.getByRole('spinbutton',{name:/Target wealth/}),{target:{value:'50000'}});fireEvent.click(screen.getByRole('button',{name:'Run custom study'}));
 await screen.findByText('Recalculate baseline first.');expect(api.post).toHaveBeenCalledWith('/assistant/run',expect.objectContaining({skill:'goal_check',goal_amount:50000,years:10}),expect.any(Object));
 expect(screen.queryByRole('button',{name:'Download assistant evidence'})).not.toBeInTheDocument();
});

test('live model mode requires explicit consent and sends the selected question',async()=>{
 api.get.mockResolvedValue({data:{live_enabled:true,provider:'deepseek',skills}});
 api.post.mockRejectedValue({response:{data:{error:'Fixture stopped before provider.'}}});
 render(<Assistant/>);openPanel('Choose a task and change its settings');const run=screen.getByRole('button',{name:'Run custom study'});await waitFor(()=>expect(run).not.toBeDisabled());
 fireEvent.mouseDown(screen.getByLabelText('Execution mode'));fireEvent.click(screen.getByRole('option',{name:'Ask deepseek to select evidence'}));
 expect(run).toBeDisabled();fireEvent.change(screen.getByLabelText('Question about the selected task'),{target:{value:'Explain concentration'}});
 fireEvent.click(screen.getByRole('checkbox',{name:/Send this question/}));expect(run).not.toBeDisabled();fireEvent.click(run);
 await screen.findByText('Fixture stopped before provider.');
 expect(api.post).toHaveBeenCalledWith('/assistant/run',expect.objectContaining({mode:'llm',consent:true,question:'Explain concentration'}),expect.any(Object));
});

test('library search shows passage citations and sends only the public question',async()=>{
 api.post.mockResolvedValue({data:{question:'How is turnover calculated?',mode:'workflow',status:'matches',evidence:[{id:'turnover',title:'Methods',version:'v1',locator:'Line 21',text:'Gross turnover formula.',url:'https://example.org/method#L21'}]}});
 render(<Assistant/>);openPanel('Search financial sources');
 fireEvent.change(screen.getByLabelText('Document question'),{target:{value:'How is turnover calculated?'}});
 const search=screen.getByRole('button',{name:'Search sources'});
 await waitFor(()=>expect(search).not.toBeDisabled());fireEvent.click(search);
 expect(await screen.findByRole('link',{name:'Methods · v1 · Line 21'})).toHaveAttribute('href','https://example.org/method#L21');
 expect(api.post).toHaveBeenCalledWith('/assistant/documents',{question:'How is turnover calculated?',mode:'workflow',consent:false});
});

test('multi-step study sends the displayed cap and offers correction after clarification',async()=>{
 api.post.mockResolvedValue({data:{run_id:'run123',mode:'workflow',question:'Test 25%',cap_pct:35,status:'clarify',reason:'Align the percentages.',elapsed_ms:1,trace:[]}});
 render(<Assistant/>);openPanel('Ask about my portfolio');const run=screen.getByRole('button',{name:'Run with local workflow'});
 await waitFor(()=>expect(run).not.toBeDisabled());
 fireEvent.click(screen.getByLabelText('Allow a holding-cap simulation for this run'));
 fireEvent.change(screen.getByLabelText('Research question'),{target:{value:'Test 25%'}});
 fireEvent.click(run);
 expect(await screen.findByText('Align the percentages.')).toBeInTheDocument();
 expect(api.post).toHaveBeenCalledWith('/assistant/agent',{question:'Test 25%',cap_pct:35,allow_trial:true,mode:'workflow',consent:false},expect.any(Object));
 expect(run).not.toBeDisabled();
});

test('opening a metric pins its receipt and shows its evaluation window without a planning call',async()=>{
 const receipt='b'.repeat(64);
 window.history.replaceState({},'',`/tools/assistant?receipt=${receipt}&metric=drawdown`);
 try{
  api.get.mockImplementation(async path=>({data:path.endsWith(receipt)?{receipt,figures:[
   {id:'drawdown',label:'Backtested maximum drawdown',value:-.16,unit:'percent',explanation:'Monthly closes',window:{start:'2024-10-31',end:'2026-09-30',months:24},path:'validation.metrics.optimized.max_drawdown'}
  ]}:path.endsWith('/reports')?{reports:[]}:{live_enabled:false,skills}}));
  render(<Assistant/>);
  expect(await screen.findByText('Backtested maximum drawdown · -16.00%')).toBeInTheDocument();
  expect(screen.getByText(/2024-10-31 – 2026-09-30 · 24 months/)).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
 }finally{window.history.replaceState({},'','/');}
});

test('an insufficient-evidence response explains why there are no answer figures',async()=>{
 api.post.mockResolvedValue({data:{status:'insufficient_evidence',mode:'llm',provider:'fixture',model:'fixture',skill:skills[0],
  notice:'No recorded figure answers this question.',evidence:{context:{start:'2025-01',end:'2026-01',observations:12}},
  answer:[],limitations:[],trace:[],version:'fixture',elapsed_ms:1}});
 render(<Assistant/>);openPanel('Choose a task and change its settings');const run=screen.getByRole('button',{name:'Run custom study'});
 await waitFor(()=>expect(run).not.toBeDisabled());fireEvent.click(run);
 expect(await screen.findByText('Insufficient evidence')).toBeInTheDocument();
 expect(screen.getByText('No recorded figure answers this question.')).toBeInTheDocument();
});


test('wealth goal shortcut displays disclosed assumptions without enabling the model',async()=>{
 api.post.mockResolvedValue({data:{mode:'workflow',skill:skills[1],answer:[
  {id:'probability_goal_met_real',value:.68,text:'Fraction: 68%.',source:{path:'probability',calculation_id:'receipt'}}
 ],limitations:[],evidence:{inputs:{initial_amount:10000,goal_amount:100000,investment_years:10,num_simulations:500}}}});
 render(<Assistant/>);
 const button=screen.getByRole('button',{name:/Can \$10,000 reach \$100,000/});
 await waitFor(()=>expect(button).not.toBeDisabled());
 fireEvent.click(button);
 expect(await screen.findByText('68.0%')).toBeVisible();
 expect(screen.getByText(/\$10,000 start.*500 paths/)).toBeVisible();
 expect(api.post).toHaveBeenCalledWith('/assistant/run',expect.objectContaining({
  skill:'goal_check',goal_amount:100000,years:10,mode:'workflow',consent:false
 }),expect.any(Object));
});

test('library comparison shortcut uses local search even with a live opt-in checked',async()=>{
 api.get.mockResolvedValue({data:{live_enabled:true,provider:'deepseek',skills}});
 api.post.mockResolvedValue({data:{question:'Compare three companies',mode:'workflow',status:'matches',evidence:[
  {id:'cost-revenue-2026',text:'Costco reported USD 303,154 million.',title:'Costco Form 10-K',
    version:'FY2026',locator:'Item 8',url:'https://www.sec.gov/example'}
 ]}});
 render(<Assistant/>);
 openPanel('Search financial sources');
 const compare=screen.getByRole('button',{name:'Compare three companies'});
 await waitFor(()=>expect(compare).not.toBeDisabled());
 fireEvent.click(screen.getByRole('checkbox',{name:/Let deepseek read this question/}));
 fireEvent.click(compare);
 expect(await screen.findByText('Costco reported USD 303,154 million.')).toBeVisible();
 expect(api.post).toHaveBeenCalledWith('/assistant/documents',expect.objectContaining({
  question:expect.stringMatching(/Apple, Microsoft and Costco/),mode:'workflow',consent:false
 }));
 expect(screen.getByRole('checkbox',{name:/Let deepseek read this question/})).not.toBeChecked();
});

test('Costco quarterly shortcut requests both reporting periods and displays their citations',async()=>{
 const url='https://www.sec.gov/Archives/edgar/data/909832/000090983226000051/cost-20260510.htm';
 api.post.mockResolvedValue({data:{question:'Costco FY2026 Q3 and year to date',mode:'workflow',status:'matches',evidence:[
  {id:'cost-revenue-2026-q3',text:'12 weeks: USD 70,527 million.',title:'Costco Form 10-Q',version:'FY2026 Q3',locator:'12 weeks',url},
  {id:'cost-revenue-2026-q3-ytd',text:'36 weeks: USD 207,431 million.',title:'Costco Form 10-Q',version:'FY2026 Q3',locator:'36 weeks',url}
 ]}});
 render(<Assistant/>);
 openPanel('Search financial sources');
 const button=screen.getByRole('button',{name:'Costco Q3 vs. year to date'});
 await waitFor(()=>expect(button).not.toBeDisabled());
 fireEvent.click(button);
 expect(await screen.findByText(/USD 70,527 million/)).toBeVisible();
 expect(screen.getByText(/USD 207,431 million/)).toBeVisible();
 expect(screen.getAllByRole('link',{name:/Costco Form 10-Q/}).map(link=>link.getAttribute('href'))).toEqual([url,url]);
 expect(api.post).toHaveBeenCalledWith('/assistant/documents',expect.objectContaining({
  question:expect.stringMatching(/12-week.*36-week/),mode:'workflow',consent:false
 }));
});

describe('authorization and saved-report scope',()=>{
 const first='a'.repeat(64), second='b'.repeat(64), different='c'.repeat(64);
 const fixture=(receipt,value,overrides={})=>({
  receipt,saved_at:'2026-02-01T00:00:00Z',tickers:['AAPL','MSFT'],cap:.6,
  dataset:'snapshot',engine:'v1',cost_bps:10,
  figures:[{id:'mean',label:'Estimated annual mean',value,unit:'percent',path:'diagnostics.estimated_annual_return',
   explanation:'Fixture estimate',window:{start:'2021-01-31',end:'2025-12-31',months:60}}],
  ...overrides
 });
 const reports=[fixture(first,.07),fixture(second,.095),fixture(different,.1,{dataset:'new-snapshot'})];
 function historyApi(){
  api.get.mockImplementation(async path=>({data:path.endsWith('/capabilities')?{skills,live_enabled:false}:
   path.endsWith('/reports')?{reports}:reports.find(r=>path.endsWith(r.receipt))}));
 }
 function review(receipt){
  return {data:{mode:'workflow',skill:skills[0],limitations:[],answer:[
   {id:'largest_holding',value:.513,text:'Largest stock weight 51.3%.',source:{path:'max(allocations)',calculation_id:receipt}}
  ],evidence:{baseline_calculation:{calculation_id:receipt}}}};
 }
 afterEach(()=>window.history.replaceState({},'','/'));

 test('model and trial consent apply to one agent request even when it fails',async()=>{
  api.get.mockResolvedValue({data:{live_enabled:true,provider:'deepseek',skills}});
  api.post.mockRejectedValue({response:{data:{error:'Service unavailable.'}}});
  render(<Assistant/>);
  openPanel('Ask about my portfolio');
  const external=await screen.findByRole('checkbox',{name:/Let deepseek plan/});
  const trial=screen.getByLabelText('Allow a holding-cap simulation for this run');
  fireEvent.click(trial);
  fireEvent.click(external);
  fireEvent.click(screen.getByRole('button',{name:'Run with model planner'}));
  expect(await screen.findByText('Service unavailable.')).toBeVisible();
  expect(external).not.toBeChecked();
  expect(trial).not.toBeChecked();
  expect(screen.queryByLabelText(/Trial cap/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Run with local workflow'}));
  await screen.findByText('Service unavailable.');
  expect(api.post.mock.calls[0][1]).toMatchObject({mode:'llm',consent:true,allow_trial:true,cap_pct:35});
  expect(api.post.mock.calls[1][1]).toMatchObject({mode:'workflow',consent:false,allow_trial:false});
  expect(api.post.mock.calls[1][1]).not.toHaveProperty('cap_pct');
 });

 test('a completed study also consumes both permissions',async()=>{
  api.get.mockResolvedValue({data:{live_enabled:true,provider:'deepseek',skills}});
  api.post.mockResolvedValueOnce({data:{status:'completed',mode:'llm',model:'fixture',question:'Test my cap.',
   reason:'Comparison complete.',trace:[{step:'compare_cap',receipt:'trial'}],cap_pct:35}});
  render(<Assistant/>);
  openPanel('Ask about my portfolio');
  const external=await screen.findByRole('checkbox',{name:/Let deepseek plan/});
  const trial=screen.getByLabelText('Allow a holding-cap simulation for this run');
  fireEvent.click(trial);
  fireEvent.click(external);
  fireEvent.click(screen.getByRole('button',{name:'Run with model planner'}));
  expect(await screen.findByText('Comparison complete.')).toBeVisible();
  expect(external).not.toBeChecked();
  expect(trial).not.toBeChecked();
  expect(screen.getByRole('button',{name:'Run with local workflow'})).toBeEnabled();
 });

 test('pinned shortcuts, settings and agent target the selected receipt until explicitly unpinned',async()=>{
  historyApi();
  api.post.mockResolvedValueOnce(review(first)).mockResolvedValueOnce(review(first))
   .mockResolvedValueOnce({data:{status:'clarify',trace:[],reason:'Read only.',question:'Method?'}});
  render(<Assistant/>);
  openPanel('Open a saved report');
  await screen.findByRole('option',{name:/aaaaaaaa/});
  fireEvent.change(screen.getByLabelText('Saved allocation'),{target:{value:first}});
  expect(await screen.findByText('Estimated annual mean · 7.00%')).toBeVisible();
  expect(screen.queryByRole('button',{name:/What if I cap|Can \$10,000/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/How concentrated/}));
  expect(await screen.findByText('51.3%')).toBeVisible();
  openPanel('Review this saved report');
  fireEvent.click(screen.getByRole('button',{name:'Run custom study'}));
  expect(await screen.findByText('51.3%')).toBeVisible();
  for (const [path,data] of api.post.mock.calls) {
   expect(path).toBe('/assistant/run');
   expect(data).toMatchObject({skill:'allocation_review',saved_receipt:first});
  }
  openPanel('Ask about my portfolio');
  expect(screen.getByLabelText('Allow a holding-cap simulation for this run')).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Run with local workflow'}));
  expect(await screen.findByText('Read only.')).toBeVisible();
  expect(api.post.mock.calls[2][1]).toMatchObject({saved_receipt:first,metric:'mean',allow_trial:false});
  fireEvent.click(screen.getByRole('button',{name:'Use latest allocation'}));
  expect(screen.queryByText('51.3%')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:/What if I cap/})).toBeEnabled();
  expect(window.location.search).not.toContain('receipt=');
 });

 test('saved comparisons are read-only and suppress deltas across datasets',async()=>{
  historyApi();
  window.history.replaceState({},'','/tools/assistant?receipt='+first);
  render(<Assistant/>);
  const select=await screen.findByLabelText('Compare with another saved report');
  fireEvent.change(select,{target:{value:second}});
  expect(await screen.findByText('2.50 pp')).toBeVisible();
  fireEvent.change(select,{target:{value:different}});
  expect(await screen.findByText(/Coverage, costs, dates/)).toBeVisible();
  expect(screen.queryByText('2.50 pp')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Saved allocation')).toHaveValue(first);
  expect(api.post).not.toHaveBeenCalled();
 });

 test('a stale reply cannot displace another report or appear under the wrong receipt',async()=>{
  historyApi();
  let resolveSlow;
  api.post.mockImplementationOnce(()=>new Promise(resolve=>{resolveSlow=resolve;}))
   .mockResolvedValueOnce(review(first));
  render(<Assistant/>);
  openPanel('Open a saved report');
  await screen.findByRole('option',{name:/bbbbbbbb/});
  fireEvent.click(screen.getByRole('button',{name:/How concentrated/}));
  fireEvent.change(screen.getByLabelText('Saved allocation'),{target:{value:second}});
  await screen.findByText('Estimated annual mean · 9.50%');
  fireEvent.click(screen.getByRole('button',{name:/How concentrated/}));
  expect(await screen.findByText(/result did not match/)).toBeVisible();
  await resolveSlow(review(first));
  await waitFor(()=>expect(screen.queryByText('51.3%')).not.toBeInTheDocument());
  expect(screen.getByText(/result did not match/)).toBeVisible();
 });
});

test('recorded DeepSeek replay is optional, guest only and never submits a prompt',async()=>{
 const label='Recorded demo · DeepSeek and local workflow';
 const signed=render(<Assistant/>);
 await waitFor(()=>expect(screen.getByRole('button',{name:/How concentrated/})).toBeEnabled());
 expect(screen.queryByText(label)).not.toBeInTheDocument();
 signed.unmount();
 demoToken.mockReturnValue('test-guest');
 render(<Assistant/>);
 await waitFor(()=>expect(screen.getByRole('button',{name:/How concentrated/})).toBeEnabled());
 expect(screen.getByText(label).parentElement.open).toBe(false);
 const existingReads=api.get.mock.calls.length;
 openPanel(label);
 expect(screen.getByText(/Recorded 9 Dec 2026 UTC · deepseek-flash/)).toBeVisible();
 expect(screen.getByText(/35% cap trial/)).toBeVisible();
 expect(screen.getByText('849 / 13')).toBeVisible();
 expect(screen.getByText(/99 requests in total/)).toBeVisible();
 expect(screen.getByRole('link',{name:'Recorded decisions and receipts'}).href).toMatch(/phase5-simulation-followup-live-final.json#L358$/);
 fireEvent.click(screen.getByRole('button',{name:'Decline a trial'}));
 expect(screen.getByText(/Neither started a new trial/)).toBeVisible();
 expect(screen.getByText('854 / 12')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Ask about earlier settings'}));
 expect(screen.getByText(/before contacting a model/)).toBeVisible();
 expect(screen.getByText('Model skipped')).toBeVisible();
 expect(screen.getByRole('link',{name:'Recorded decisions and receipts'}).href).toMatch(/phase5-simulation-followup-live-final.json#L2876$/);
 expect(api.post).not.toHaveBeenCalled();
 expect(api.get).toHaveBeenCalledTimes(existingReads);
});

test('Chinese filing shortcut runs locally and separates single-quarter and cumulative evidence',async()=>{
 api.post.mockResolvedValue({data:{question:'苹果第三季度',mode:'workflow',status:'matches',
   review:{requested:'quarter_and_ytd',attempts:2,initial_count:1,rewritten:true},
   evidence:['quarter','ytd'].map((period_kind,i)=>({id:period_kind,period_kind,metric:'revenue',
     issuer:'aapl',year:2026,quarter:3,weeks:i?39:13,locator:period_kind,title:'Apple',version:'Q3',
     text:'Example USD '+(i?'4,567':'1,234')+' million '+period_kind,url:'https://www.sec.gov/Archives/example'}))}});
 render(<Assistant/>);
 openPanel('Search financial sources');
 const button=screen.getByRole('button',{name:'苹果 · 单季与累计营收'});
 await waitFor(()=>expect(button).not.toBeDisabled());
 fireEvent.click(button);
 expect(await screen.findByText(/累计金额已包含本季度/)).toBeVisible();
 expect(screen.getByText('1,234 百万美元')).toBeVisible();
 expect(screen.getByText(/季度单季（13 周）/)).toBeVisible();
 expect(screen.getByText(/季度累计（39 周）/)).toBeVisible();
 fireEvent.click(screen.getByText(/查看检索过程/));
 expect(screen.getByText(/初次找到 1 条/)).toBeVisible();
 expect(api.post).toHaveBeenCalledWith('/assistant/documents',expect.objectContaining({mode:'workflow',consent:false}));
});
