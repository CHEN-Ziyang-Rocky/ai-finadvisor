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
