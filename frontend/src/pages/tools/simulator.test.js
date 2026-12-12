import React from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import Simulator from './simulator';
import api from '../../api';
import {demoToken} from '../../utils/demo';
import {canRestoreSimulation,linkedResearch} from './simulationContext';
import {useLocation} from 'react-router-dom';
jest.mock('react-router-dom',()=>({useLocation:jest.fn(),Link:require('react').forwardRef(({to,state,children,...props},ref)=><a ref={ref} href={to} data-state={JSON.stringify(state)} {...props}>{children}</a>)}));
jest.mock('../../utils/demo',()=>({demoToken:jest.fn()}));
jest.mock('../../holdings/HoldingsImport',()=>({onUse})=><button onClick={()=>onUse({
 tickers:['AAPL'],weights:[1],total:987.65,as_of:'2026-07-31',checked:[{qty:123}],filename:'statement.pdf'
})}>Use reviewed holdings</button>);
jest.mock('../../api',()=>({get:jest.fn(),post:jest.fn()}));
jest.mock('./InvestorForm',()=>()=> <div>Advanced form loaded</div>);
jest.mock('./PredictionChart',()=>()=> <div>Chart</div>);
beforeEach(()=>{useLocation.mockReturnValue({state:null});});
test('revisit restores server portfolio and keeps advanced controls collapsed',async()=>{
 api.get.mockResolvedValue({data:{portfolio:{tickers:['AAPL','MSFT'],weights:[.4,.6]}}});
 render(<Simulator/>);
 expect(await screen.findByText('AAPL 40.00%')).toBeInTheDocument();
 expect(api.get).toHaveBeenCalledWith('/saved-portfolio');
 expect(screen.queryByText('Advanced form loaded')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Advanced lab/}));
 expect(await screen.findByText('Advanced form loaded')).toBeInTheDocument();
});
test('empty saved portfolio offers a profile link instead of silently picking stocks',async()=>{
 api.get.mockResolvedValue({data:{portfolio:null}});
 render(<Simulator/>);
 expect(await screen.findByRole('link',{name:'Build a portfolio'})).toHaveAttribute('href','/user');
 expect(screen.queryByRole('button',{name:'Explore outcomes'})).not.toBeInTheDocument();
});
test('three scenario summaries remain visible while detail charts switch',async()=>{
 api.get.mockResolvedValue({data:{portfolio:{tickers:['AAPL'],weights:[1]}}});
 const summary={percentiles:{p5:[1],p25:[2],p50:[3],p75:[4],p95:[5]},expected:[3],
  probability_intervals:{probability_goal_met_real:[.4,.6]},
  performance_metrics:{median_real_final:10000,probability_goal_met_real:.5,terminal_wealth_p5:1000}};
 api.post.mockResolvedValue({data:{scenarios:Object.fromEntries(['baseline','optimistic','pessimistic'].map(s=>[s,{portfolioResults:{portfolio_1:summary}}]))}});
 render(<Simulator/>);
 fireEvent.click(await screen.findByRole('button',{name:'Explore outcomes'}));
 expect(await screen.findByRole('button',{name:'Mean +1 pp scenario'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Mean −1 pp scenario'})).toBeInTheDocument();
 expect(screen.getByText('Baseline scenario · portfolios')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:'Mean −1 pp details'}));
 expect(screen.getByText('Mean −1 pp scenario · portfolios')).toBeInTheDocument();
 expect(screen.queryByText('Baseline scenario · portfolios')).not.toBeInTheDocument();
 expect(screen.getByText(/95% simulation sampling interval/)).toHaveTextContent('40.0% – 60.0%');
});

const portfolio={tickers:['AAPL','MSFT'],weights:[.4,.6],as_of:'2026-09-30',dataset_id:'market-A',lookback_months:60};
const market={dataset_id:portfolio.dataset_id,end:portfolio.as_of,start:'2021-10-31'};
const profile={percentiles:{p5:[1],p25:[2],p50:[3],p75:[4],p95:[5]},expected:[3],
 performance_metrics:{median_real_final:10000,probability_goal_met_real:.5,terminal_wealth_p5:1000}};
const run={
 calibration:{data_context:market},scenarios:{baseline:{portfolioResults:{portfolio_1:profile}}},
 calculation:{calculation_id:'simulation-id',inputs:{portfolios:[{weights:{MSFT:60,AAPL:40}}],lookback_months:60,simulation_model:'historical'}},
};

test('restore requires matching holdings, source, window and receipt, independent of ticker order',()=>{
 expect(canRestoreSimulation(portfolio,run)).toBe(true);
 for (const patch of [{weights:[.41,.59]},{tickers:['AMZN','MSFT']},{as_of:'2026-08-31'},{lookback_months:48},{dataset_id:'other'}]) {
  expect(canRestoreSimulation({...portfolio,...patch},run)).toBe(false);
 }
 expect(canRestoreSimulation(portfolio,null)).toBe(false);
 expect(canRestoreSimulation(portfolio,{...run,calculation:null})).toBe(false);
});

test('a matched demo opens Results, but saving changed weights leaves the next visit in Configure',async()=>{
 demoToken.mockReturnValue('demo');
 api.get.mockResolvedValueOnce({data:{portfolio}}).mockResolvedValueOnce({data:{result:run}});
 const {unmount}=render(<Simulator/>);
 expect(await screen.findByText(/Restored saved demo result/)).toBeInTheDocument();
 expect(screen.getByRole('tab',{name:'Results'})).toHaveAttribute('aria-selected','true');
 unmount();
 api.get.mockResolvedValueOnce({data:{portfolio:{...portfolio,weights:[.3,.7]}}}).mockResolvedValueOnce({data:{result:run}});
 render(<Simulator/>);
 expect(await screen.findByText('AAPL 30.00%')).toBeInTheDocument();
 expect(screen.getByRole('tab',{name:'Results'})).toBeDisabled();
 expect(screen.queryByText(/Restored saved demo result/)).not.toBeInTheDocument();
});

test('import link opens the reader directly and transfers only confirmed aggregate holdings',async()=>{
 demoToken.mockReturnValue('demo');
 useLocation.mockReturnValue({search:'?import=1'});
 api.get.mockResolvedValueOnce({data:{portfolio}});
 render(<Simulator/>);
 fireEvent.click(await screen.findByRole('button',{name:'Use reviewed holdings'}));
 const link=screen.getByRole('link',{name:'Review portfolio risks'});
 expect(link).toHaveAttribute('href','/user');
 expect(JSON.parse(link.dataset.state)).toEqual({reviewedPortfolio:{tickers:['AAPL'],weights:[1],total:987.65,as_of:'2026-07-31',source:'reviewed_import',lookback_months:60}});
 expect(screen.getByLabelText(/Starting amount/)).toHaveValue(987.65);
 expect(screen.getByLabelText(/Target wealth/)).toHaveValue(987.65);
 expect(api.get).not.toHaveBeenCalledWith('/simulation');
});

test('explicit portfolio comparisons always open Configure, run both weights and print matched research',async()=>{
 demoToken.mockReturnValue('demo');
 const trial={...portfolio,weights:[.35,.65],label:'Trial B'};
 const researchReport={
  calculation:{calculation_id:'trial-id'},data_context:market,diagnostics:{effective_holdings:1.8,estimated_annual_volatility:.21},
  allocations:trial.weights,stock_tickers:trial.tickers,private_annotation:'omit',
  validation:{available:true,test_months:24,cost_bps:10,metrics:{optimized:{cagr:.12}}},
 };
 const result={...run,calculation:{...run.calculation,inputs:{...run.calculation.inputs,
  portfolios:[...run.calculation.inputs.portfolios,{weights:{AAPL:35,MSFT:65}}]}},
  scenarios:{baseline:{portfolioResults:{portfolio_1:profile,portfolio_2:profile}}}};
 expect(linkedResearch(researchReport,result,0)).toBeNull();
 expect(linkedResearch({...researchReport,data_context:{...market,dataset_id:'older'}},result,1)).toBeNull();
 expect(linkedResearch(researchReport,result,1)).not.toHaveProperty('private_annotation');
 useLocation.mockReturnValue({state:{portfolio,comparePortfolio:trial,researchReport}});
 api.post.mockResolvedValueOnce({data:result});
 render(<Simulator/>);
 expect(api.get).not.toHaveBeenCalled();
 expect(screen.queryByRole('checkbox',{name:/equal weights/i})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Simulate both portfolios'}));
 expect(await screen.findByText('Trial B · risk and historical comparison')).toBeInTheDocument();
 expect(api.post.mock.calls[0][1].portfolios).toEqual(result.calculation.inputs.portfolios);
 expect(screen.getByRole('button',{name:'Print or save PDF'})).toBeEnabled();
 expect(screen.getByRole('table',{name:'Historical comparison'})).toHaveTextContent('12.0%');
 fireEvent.click(screen.getByRole('tab',{name:'Configure'}));
 fireEvent.change(screen.getByLabelText(/Starting amount/),{target:{value:'12000'}});
 api.post.mockResolvedValueOnce({data:{...result,calculation:{...result.calculation,calculation_id:'new-id'}}});
 fireEvent.click(screen.getByRole('button',{name:'Simulate both portfolios'}));
 expect(await screen.findByText('Calculation: new-id')).toBeInTheDocument();
 expect(screen.getByText('Trial B · risk and historical comparison')).toBeVisible();
 expect(screen.getByText('Trial B · median final wealth')).toBeVisible();
 expect(api.post.mock.calls[1][1]).toMatchObject({portfolios:result.calculation.inputs.portfolios,initial_amount:12000});
});
