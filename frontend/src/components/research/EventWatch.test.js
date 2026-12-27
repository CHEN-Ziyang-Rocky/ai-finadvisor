import React from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {EventWatch} from './EventWatch';

const original=global.fetch;
const data={
  status:'ready',checked:Date.now(),sources:[{ticker:'GOOGL',name:'Company news',ok:true,success:Date.now()}],
  events:[{ticker:'GOOGL',id:'a',seenAt:10,kind:'news',title:'Example partnership',at:'2026-12-18T10:00:00Z',
    url:'https://blog.google/news',current:true,alert:true,signal:{channel:'partnership',tone:'mixed'}},
    {ticker:'AAPL',id:'b',seenAt:12,kind:'sec',title:'Unheld update',at:'2026-12-18T12:00:00Z',current:true,alert:true}]
};
beforeEach(()=>{global.fetch=jest.fn().mockResolvedValue({ok:true,json:async()=>data});});
afterEach(()=>{global.fetch=original;sessionStorage.clear();});

test('only positive holdings match, dual classes combine, changes stay local and read status survives remount',async()=>{
  const portfolio={tickers:['GOOG','GOOGL','JPM','AAPL'],weights:[.15,.25,.6,0]};
  const view=render(<EventWatch portfolio={portfolio}/>);
  await screen.findByText('40.00% held');
  expect(screen.queryByText(/Unheld update/)).toBeNull();
  expect(screen.getByText('-2.00 pp')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/What if this stock/),{target:{value:'10'}});
  expect(screen.getByText('+4.00 pp')).toBeTruthy();
  fireEvent.click(screen.getByText('Mark as read'));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('/api/events',expect.objectContaining({credentials:'omit'}));
  view.unmount();
  render(<EventWatch portfolio={portfolio}/>);
  await screen.findByText('Reviewed');
  expect(screen.queryByText('Mark as read')).toBeNull();
});

test('company filter and failed source coverage are explicit',async()=>{
  global.fetch.mockResolvedValueOnce({ok:true,json:async()=>({...data,status:'partial',sources:[{ticker:'AAPL',name:'SEC EDGAR',ok:false}]})});
  render(<EventWatch/>);
  await screen.findByText(/Partial coverage/);
  fireEvent.change(screen.getByLabelText('Company'),{target:{value:'TSLA'}});
  expect(screen.getByText(/Coverage is incomplete/)).toBeTruthy();
});

test('feed outage never appears as zero risk',async()=>{
  global.fetch.mockRejectedValueOnce(Error('offline'));
  render(<EventWatch/>);
  await screen.findByText(/Updates unavailable/);
  expect(screen.queryByText(/0 unread/)).toBeNull();
});

test('a delayed source and its last successful check are visible without expanding a panel',async()=>{
  const success=Date.parse('2026-12-19T03:12:00Z');
  const sources=[
    {ticker:'TSLA',name:'NHTSA · 2026 Model Y',ok:false,issue:'interrupted',retry:'timeout',success},
    {ticker:'TSLA',name:'NHTSA · 2026 Model 3',ok:true,issue:null,retry:'timeout',success},
    {ticker:'AAPL',name:'SEC EDGAR',ok:false,issue:'rate_limit',success:null}
  ];
  global.fetch.mockResolvedValueOnce({ok:true,json:async()=>({...data,status:'partial',sources,events:[]})});
  render(<EventWatch portfolio={{tickers:['TSLA'],weights:[1]}}/>);
  await screen.findByText(/1\/2 sources up/);
  const issue=screen.getAllByText(/Download interrupted on retry · Last success 2026-12-19 03:12 UTC/);
  expect(issue.some(x=>!x.closest('details')&&x.textContent.includes('Model Y'))).toBe(true);
  expect(screen.queryByText(/Source rate limit/)).toBeNull();
  fireEvent.click(screen.getByText(/Sources, alert rules/));
  expect(screen.getByText(/Recovered on retry · Last success 2026-12-19 03:12 UTC/)).toBeTruthy();
  expect(screen.queryByText(/Mark as read/)).toBeNull();
});

test('unknown failure codes are not rendered and no previous success is invented',async()=>{
  const sources=[{ticker:'AAPL',name:'SEC EDGAR',ok:false,issue:'private diagnostic',success:null}];
  global.fetch.mockResolvedValueOnce({ok:true,json:async()=>({...data,status:'unavailable',sources,events:[]})});
  render(<EventWatch/>);
  await screen.findByText(/Updates unavailable/);
  expect(screen.getAllByText(/Update unavailable · No successful check yet/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/private diagnostic/)).toBeNull();
});

test('dated recall evidence stays separate from current alerts and follows company and type filters',async()=>{
  const asOf=Date.parse('2026-12-27T08:04:14Z');
  const sources=[
    {ticker:'TSLA',name:'NHTSA · 2026 Model Y',ok:false,issue:'timeout',
     daily:{asOf,count:0,entries:[{id:'26V558000',day:'2026-08-31'}]}},
    {ticker:'TSLA',name:'NHTSA · 2026 Model 3',ok:true,success:asOf,
     daily:{asOf,count:1,entries:[{id:'26V001000',day:'2026-12-18'}]}}
  ];
  global.fetch.mockResolvedValueOnce({ok:true,json:async()=>({...data,status:'partial',sources,events:[]})});
  render(<EventWatch/>);
  await screen.findByText(/Daily file dated 2026-12-27/);
  expect(screen.getByText(/Latest older record/).closest('details').open).toBe(true);
  expect(screen.getByText(/26V558000/).getAttribute('href')).toBe('https://www.nhtsa.gov/recalls?nhtsaId=26V558000');
  expect(screen.getByText(/2026 Model 3 · 1 in 45 days/)).toBeTruthy();
  expect(screen.getByText(/0 unread for review · 1\/2 sources up/)).toBeTruthy();
  expect(screen.queryByText('Mark as read')).toBeNull();
  fireEvent.change(screen.getByLabelText('Company'),{target:{value:'AAPL'}});
  expect(screen.queryByText(/Daily file dated/)).toBeNull();
  fireEvent.change(screen.getByLabelText('Company'),{target:{value:'TSLA'}});
  fireEvent.change(screen.getByLabelText('Show'),{target:{value:'sec'}});
  expect(screen.queryByText(/Daily file dated/)).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
