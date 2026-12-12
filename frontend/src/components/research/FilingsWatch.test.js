import React from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import FilingsWatch, {matchFilings} from './FilingsWatch';

test('only invested issuers count, Alphabet classes share one set of filings',()=>{
    const matched = matchFilings({tickers:['GOOG','GOOGL','MSFT','JPM'], weights:[.35,.15,0,.50]});
    expect(matched.covered.size).toBe(1);
    expect(matched.covered.get('GOOGL').weight).toBe(.5);
    expect(matched.outside).toEqual(['JPM']);
    expect(matched.rows.map(row=>row.ticker)).toEqual(['GOOGL','GOOGL']);
    expect(matchFilings({tickers:['NVDA'],weights:[0]})).toBeNull();
});

test('filing filters distinguish zero disclosures from uncovered holdings and reset after a portfolio change',()=>{
    const view=render(<FilingsWatch portfolio={{tickers:['NVDA','AMZN'],weights:[.2,.8]}}/>);
    fireEvent.click(screen.getByText(/SEC filing archive · 3 matches/));
    expect(screen.getByText(/no live alerts/)).toBeInTheDocument();
    const links=screen.getAllByRole('link');
    expect(links).toHaveLength(3);
    expect(links[0].href).toBe('https://www.sec.gov/Archives/edgar/data/1045810/000104581026000090/nvda-20261122.htm');
    expect(links[0]).toHaveAttribute('rel','noopener noreferrer');
    expect(screen.getAllByText(/First observed 2026-11-26.*5.02,9.01/)).toHaveLength(2);
    fireEvent.change(screen.getByRole('combobox'),{target:{value:'AMZN'}});
    expect(screen.getByText(/No matching 8-K/)).toBeInTheDocument();
    view.rerender(<FilingsWatch portfolio={{tickers:['MSFT'],weights:[1]}}/>);
    expect(screen.getAllByRole('link')).toHaveLength(2);
    view.rerender(<FilingsWatch portfolio={{tickers:['JPM'],weights:[1]}}/>);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/Outside the seven-company sample/)).toBeInTheDocument();
});
