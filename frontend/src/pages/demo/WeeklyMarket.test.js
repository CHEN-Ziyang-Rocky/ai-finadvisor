import React from 'react';
import {render,fireEvent,screen} from '@testing-library/react';
import {WeeklySnapshot} from './WeeklyMarket';

const sample={weekly:{from:'2026-12-04',through:'2026-12-11',version:685,changes:{AAPL:-.02,MSFT:.04,XYZ:0}},
    freshness:{expected_week:'2026-12-11'},as_of:'2026-11-30'};
test('current weekly moves are separate from monthly calibration and a frozen demo',()=>{
    render(<WeeklySnapshot market={sample}/>);
    expect(screen.getByText('-2.00%')).toBeInTheDocument();
    expect(screen.getByText('+4.00%')).toBeInTheDocument();
    expect(screen.getByText(/completed months through 2026-11-30/)).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    const box=screen.getByRole('searchbox');
    fireEvent.change(box,{target:{value:'xyz'}});
    expect(screen.getByText('0.00%')).toBeInTheDocument();
    expect(screen.queryByText('AAPL')).toBeNull();
    fireEvent.change(box,{target:{value:'missing'}});
    expect(screen.getByText(/No matching ticker/)).toBeInTheDocument();
});
test('old weeks are labeled and absent snapshots never produce synthetic numbers',()=>{
    const {rerender}=render(<WeeklySnapshot market={{...sample,freshness:{expected_week:'2026-12-18'}}}/>);
    expect(screen.getByRole('status')).toHaveTextContent('Refresh delayed');
    rerender(<WeeklySnapshot market={{}}/>);
    expect(screen.queryByText('-2.00%')).toBeNull();
});
