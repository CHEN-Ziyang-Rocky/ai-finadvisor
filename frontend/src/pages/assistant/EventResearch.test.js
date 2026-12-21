import React from 'react';
import {render,fireEvent,screen} from '@testing-library/react';
import EventResearch,{findBriefs} from './EventResearch';
import ResearchAgent from './ResearchAgent';
import api from '../../api';
import {readExposure} from '../../utils/draft';
jest.mock('../../api',()=>({__esModule:true,default:{get:jest.fn(),post:jest.fn()}}));
jest.mock('../../utils/draft',()=>({readExposure:jest.fn()}));
const original=global.fetch;
const brief={source:{publisher:'Apple',date:'2026-12-16',paragraphs:6,url:'https://www.apple.com/newsroom/'},
 lead:{text:'An example agreement about memory.',paragraph:1},check:'shared',model:'deepseek-flash',checked:Date.now(),lens:'supply'};
const row={id:'e1',at:'2026-12-16T12:00:00Z',ticker:'AAPL',current:true,title:'Apple and Micron announcement',brief};
beforeEach(()=>{
 jest.clearAllMocks();
 global.fetch=jest.fn().mockResolvedValue({ok:true,json:async()=>({sources:[],events:[row],status:'ready'})});
 api.get.mockResolvedValue({data:{portfolio:{tickers:['AAPL','OTHER'],weights:[.2,.8]}}});
});
afterEach(()=>{global.fetch=original;});

test('typed event request routes to local evidence and scenario, never sends question to agent',async()=>{
 render(<ResearchAgent capabilities={{live_enabled:true}}/>);
 fireEvent.change(screen.getByLabelText('Research question'),{target:{value:'Apple news'}});
 fireEvent.submit(screen.getByLabelText('Research question').closest('form'));
 expect(await screen.findByText(/Shared wording/)).toBeVisible();
 expect(screen.getByText(/20.00% held × -5% = -1.00 pp/)).toBeVisible();
 fireEvent.change(screen.getByLabelText('Event scenario move'),{target:{value:'10'}});
 expect(screen.getByText(/20.00% held × 10% = 2.00 pp/)).toBeVisible();
 expect(api.post).not.toHaveBeenCalled();
 expect(global.fetch).toHaveBeenCalledWith('/api/events',expect.objectContaining({credentials:'omit'}));
});
test('temporary weights are preserved, including when an event was selected directly',async()=>{
 readExposure.mockReturnValue({label:'Unsaved',portfolio:{tickers:['AAPL','OTHER'],weights:[.7,.3]}});
 render(<EventResearch eventId="e1" exposure="temporary"/>);
 expect(await screen.findByText(/70.00% held × -5% = -3.50 pp/)).toBeVisible();
 expect(api.get).not.toHaveBeenCalled();
});
test('missing temporary context never falls through to saved data',async()=>{
 readExposure.mockReturnValue(null);
 render(<EventResearch exposure="expired"/>);
 expect(await screen.findByText(/temporary weights expired/)).toBeVisible();
 expect(api.get).not.toHaveBeenCalled();
});
test('evidence search abstains on unsupported, ambiguous or predictive requests',()=>{
 for(const q of ['Apple bankruptcy news','Apple and Amazon news','should I buy Apple','苹果裁员新闻','NVIDIA news'])
   expect(findBriefs(q,[row]).error).toBeTruthy();
 for(const q of ['苹果新闻','AAPL','Apple news','Micron memory'])
   expect(findBriefs(q,[row]).matches).toHaveLength(1);
});

test.each(['warming','unavailable'])('study stays accessible during a %s feed',async status=>{
 global.fetch=jest.fn().mockResolvedValue({ok:true,json:async()=>({sources:[],events:[],status})});
 render(<EventResearch/>);
 const notice=await screen.findByRole(status==='warming'?'status':'alert');
 expect(notice).toBeVisible();
 expect(screen.getByRole('link',{name:'Historical event study'})).toHaveAttribute('href','/evaluation#events');
 expect(api.post).not.toHaveBeenCalled();
});
