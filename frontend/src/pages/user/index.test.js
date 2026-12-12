import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import User from './index';
import {holdingsSummary,shockImpact} from '../../components/research/RiskCheck';
import api,{fetchAvailableAssets,fetchRiskTolerance} from '../../api';
const mockNavigate=jest.fn();
let mockState=null;
jest.mock('react-router-dom',()=>({useNavigate:()=>mockNavigate,useLocation:()=>({state:mockState})}));
jest.mock('../../api',()=>({__esModule:true,default:{post:jest.fn(),get:jest.fn()},fetchAvailableAssets:jest.fn(),fetchRiskTolerance:jest.fn()}));
jest.mock('./EfficientFrontierChart',()=>()=>null);
jest.mock('../../components/research/AllocationDonut',()=>()=>null);
const tickers=['AAPL','MSFT','AMZN','GOOGL','META','NVDA','TSLA'];
const weights=[.2,.2,.2,.1,.1,.1,.1];
const report={
    stock_tickers:tickers,allocations:weights,data_context:{start:'2021-10-31',end:'2026-09-30',observations:60,dataset_id:'current'},
    calculation:{calculation_id:'a'.repeat(64)},policy:{method:'target_return',max_weight:.5,lookback_months:60,cost_bps:10,risk_score:.3},
    diagnostics:{estimated_annual_return:.1,estimated_annual_volatility:.2,effective_holdings:6.25,warnings:[],industry_weights:{}},
    frontier:{efficient_curve:[]},validation:{available:false,reason:'Fixture evaluation unavailable'}
};
const saved={data:{latest_run:{report}}};
const button=name=>screen.getByRole('button',{name});
const click=name=>fireEvent.click(button(name));
beforeEach(()=>{
    jest.resetAllMocks();mockState=null;sessionStorage.clear();
    api.get.mockResolvedValue({data:{profile:null,portfolio:null,latest_run:null}});
    fetchAvailableAssets.mockResolvedValue({as_of:'2026-09-30',dataset:{dataset_id:'current'},catalog:tickers.map(ticker=>({ticker,industry:'Fixture',eligible:true,months:60}))});
    fetchRiskTolerance.mockResolvedValue({data:{risk_tolerance:.373,model_info:{holdout_mae:.1927,holdout_r2:.317,warnings:[]}}});
    api.post.mockRejectedValue({response:{data:{error:'fixture allocation stop'}}});
});
test('optional profile does not initialize preference or overwrite research', async()=>{
    render(<User/>);
    await waitFor(()=>expect(button('Load Magnificent Seven')).toBeEnabled());
    click('Load Magnificent Seven');
    fireEvent.change(screen.getByRole('slider'),{target:{value:'60'}});
    fireEvent.click(screen.getByText(/Optional household/));
    click('Save & estimate profile');
    await screen.findByText('37.3%');
    click('Preview allocation');
    await screen.findByText('fixture allocation stop');
    expect(api.post).toHaveBeenCalledWith('/allocate/preview',expect.objectContaining({risk_tolerance:.6,stock_tickers:tickers,method:'target_return'}));
    fireEvent.change(screen.getByLabelText('Age'),{target:{value:'35'}});
    expect(button('Preview allocation')).toBeEnabled();
});
test('minimum variance needs no profile or preference',async()=>{
    render(<User/>);await waitFor(()=>expect(button('Load Magnificent Seven')).toBeEnabled());
    click('Load Magnificent Seven');
    fireEvent.mouseDown(screen.getByLabelText('Allocation method'));
    fireEvent.click(screen.getByRole('option',{name:'Minimum variance only'}));
    click('Preview allocation');
    await screen.findByText('fixture allocation stop');
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('risk_tolerance');
    expect(fetchRiskTolerance).not.toHaveBeenCalled();
});
test('the demo only offers seven stocks and never loads a partial example',async()=>{
    sessionStorage.setItem('portfolio_demo_token','example');
    fetchAvailableAssets.mockResolvedValue({catalog:tickers.map(ticker=>({ticker,eligible:ticker!=='TSLA'}))});
    render(<User/>);
    expect(await screen.findByText(/full seven-stock example is unavailable/)).toHaveTextContent('TSLA');
    expect(button('Load Magnificent Seven')).toBeDisabled();
    expect(screen.getByText(/0 \/ 7 selected/)).toBeVisible();
});
test('saved reports warn on a changed source and cannot silently launch on newer data',async()=>{
    api.get.mockResolvedValue(saved);
    fetchAvailableAssets.mockResolvedValue({catalog:[],as_of:'2026-09-30',dataset:{dataset_id:'other'}});
    render(<User/>);await screen.findByText(/Saved calculation uses a different data version/);
    expect(screen.queryByRole('button',{name:/Explore outcomes/})).toBeNull();
    expect(button('Preview allocation')).toBeDisabled();
});
test('editing a saved profile leaves calculation available for review',async()=>{
    api.get.mockResolvedValue({data:{profile:{age:30,income:100000,asset:200000,education_level:4,married:false,kids:0,occupation:1,risk:1,risk_tolerance:null,updated_at:'2026-10-29T10:00:00Z'},latest_run:{created_at:'2026-10-28T10:00:00Z',report}}});
    render(<User/>);
    await screen.findByText(/profile was edited after this saved calculation/);
    expect(button('Preview allocation')).toBeEnabled();
});
test('retired saved selections must be removed before allocating',async()=>{
    api.get.mockResolvedValue({data:{portfolio:{tickers:['OLD'],weights:[1]}}});
    fetchAvailableAssets.mockResolvedValue({catalog:[{ticker:'OLD',eligible:false}]});
    render(<User/>);
    expect(await screen.findByText(/Remove stocks without current research history/)).toHaveTextContent('OLD');
    expect(button('Preview allocation')).toBeDisabled();
});
test('preview, discard, simulate and explicit save preserve base and guard revisions',async()=>{
    api.get.mockResolvedValue(saved);
    const next={...report,calculation:{calculation_id:'b'.repeat(64)},policy:{...report.policy,max_weight:.35}};
    api.post.mockResolvedValue({data:next});
    render(<User/>);
    await screen.findByText('Compare a 35% cap');
    click('Compare a 35% cap');await screen.findByText('Discard preview');
    click('Discard preview');
    expect(button('Compare a 35% cap')).toBeEnabled();
    expect(screen.getByLabelText('Holding cap (%)')).toHaveValue(50);
    expect(api.post).toHaveBeenCalledTimes(1);
    click('Compare a 35% cap');await screen.findByText('Simulate both');
    click('Simulate both');
    expect(mockNavigate).toHaveBeenCalledWith('/tools/simulator',expect.objectContaining({state:expect.objectContaining({comparePortfolio:expect.objectContaining({weights})})}));
    click('Save as new version');
    await screen.findByText(/Saved this allocation/);
    expect(api.post.mock.calls.map(c=>c[0])).toEqual(['/allocate/preview','/allocate/preview','/allocate']);
    expect(api.post.mock.calls[2][1]).toEqual({...api.post.mock.calls[1][1],expected_base_id:'a'.repeat(64),expected_calculation_id:'b'.repeat(64)});
});
test('manual review enforces total and never changes a saved allocation',async()=>{
    render(<User/>);await waitFor(()=>expect(button('Load Magnificent Seven')).toBeEnabled());
    click('Load Magnificent Seven');click('Use equal weights');
    fireEvent.change(screen.getByLabelText('AAPL (%)'),{target:{value:'80'}});
    expect(button('Check my portfolio')).toBeDisabled();
    click('Use equal weights');click('Check my portfolio');await screen.findByText('fixture allocation stop');
    expect(api.post).toHaveBeenCalledWith('/portfolio/review',expect.objectContaining({stock_tickers:tickers,reference_weights:expect.objectContaining({AAPL:.1429})}));
});
test('reviewed import wins over saved report and the file is excluded from the review request',async()=>{
    api.get.mockResolvedValue(saved);
    mockState={reviewedPortfolio:{tickers:['AAPL'],weights:[1],total:555,source:'reviewed_import'}};
    render(<User/>);await screen.findByText(/Reviewed USD longs/);
    click('Review these weights');await screen.findByText('fixture allocation stop');
    expect(api.post).toHaveBeenCalledWith('/portfolio/review',{stock_tickers:['AAPL'],reference_weights:{AAPL:1},lookback_months:60,cost_bps:10});
});
test('shock includes only the selected exposure and rejects invalid percentages',()=>{
    expect(shockImpact(.15,10)).toBeCloseTo(-.015);
    for(const v of ['',' ',NaN,-1,101])expect(shockImpact(.15,v)).toBeNull();
    expect(holdingsSummary(['A','B'],[.5,.5]).effective).toBe(2);
    expect(holdingsSummary(['A','A'],[.5,.5])).toBeNull();
});
