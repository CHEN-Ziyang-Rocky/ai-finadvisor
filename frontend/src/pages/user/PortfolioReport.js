import React from 'react';
import {Button,Paper} from '@mui/material';
import CalculationRecord,{percent} from '../../components/research/CalculationRecord';
import AllocationAudit from '../../components/research/AllocationAudit';
import PortfolioComparison from '../../components/research/PortfolioComparison';
import AllocationDonut from '../../components/research/AllocationDonut';
import EfficientFrontierChart from './EfficientFrontierChart';
import { LineChart, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts';

const labels={optimized:'Selected strategy',reference:'Fixed weights',equal_weight:'Equal weights',minimum_variance:'Minimum variance'};
export default function PortfolioReport({report, explain}) {
    const {validation:v,diagnostics:d,policy:p,data_context:c}=report;
    const fixed=v.kind==='fixed_weight_replay';
    const weights=report.allocations;
    return <Paper className="research-card" sx={{mb:3}}>
        <div className="review-row"><h2>{fixed?'Historical replay':'Strategy performance'}</h2>
            <Button variant="outlined" onClick={()=>window.print()}>Print report / PDF</Button></div>
        <p>Estimation window · {c.start} to {c.end} · {c.observations} months · Estimated annual arithmetic mean {percent(d.estimated_annual_return)} {explain?.('mean','estimated annual mean')}</p>
        {v.available ? <>
            <p>{fixed?'Today’s weights are restored every month in retrospect. The replay overlaps the estimation window and does not represent account history.':
            'Each strategy uses only the preceding '+v.lookback_months+' months. Fixed weights, when shown, restore today’s weights every month in retrospect.'} Last {v.test_months} months · {v.cost_bps} bps on buys and sells, including entry. Starting value 100.</p>
            <ResponsiveContainer width="100%" height={270}><LineChart data={v.series} margin={{top:25,right:10,bottom:10,left:0}}><CartesianGrid vertical={false} stroke="#e8edf1"/><XAxis dataKey="date" tickFormatter={x=>x.slice(0,7)} minTickGap={45}/><YAxis domain={['auto','auto']}/><Tooltip formatter={x=>Number(x).toFixed(2)}/><Legend/>{[['optimized','#087f80'],['equal_weight','#9c751e'],['minimum_variance','#667caa'],['reference','#97729d']].filter(([k])=>v.metrics[k]).map(([k,color])=><Line key={k} dataKey={k} name={labels[k]} stroke={color} strokeWidth={2} dot={false}/>)}</LineChart></ResponsiveContainer>
            <div className="trial-metrics"><table><thead><tr><th>Strategy</th><th>Annual growth</th><th>Volatility</th><th>Worst drawdown</th><th>Monthly turnover</th></tr></thead>
                <tbody>{Object.entries(v.metrics).map(([k,m])=><tr key={k}><td>{labels[k]||k}</td><td>{percent(m.cagr)} {k==='optimized' && explain?.('growth','annual growth')}</td><td>{percent(m.annual_volatility)}</td><td>{percent(m.max_drawdown)} {k==='optimized' && explain?.('drawdown','maximum drawdown')}</td><td>{percent(m.average_monthly_turnover)}</td></tr>)}</tbody></table></div>
            <p>Monthly observations can miss losses between month ends. Today’s stock selection introduces selection and survivorship bias.</p>
        </>:<p>{v.reason} No rolling performance claim is available.</p>}
        <p>{fixed?'Fixed weights':(p.method==='minimum_variance'?'Minimum variance':'Target return and minimum variance')+' · '+percent(p.max_weight)+' holding cap'} · Historical estimates only.</p>
        <CalculationRecord result={report}/>
        <details className="method-details"><summary>Weights, industries and estimation details</summary>
            <AllocationDonut tickers={report.stock_tickers} weights={weights} industries={d.industry_weights}/>
            <p>Mean shrinkage {percent(p.mean_shrinkage)} · Ledoit–Wolf covariance shrinkage {percent(p.covariance_shrinkage)}. Shrinking noisy sample estimates reduces their influence on the fitted portfolio.</p>
            {!fixed&&<PortfolioComparison report={report}/>}
        </details>
        {!fixed&&<>
            <details className="method-details"><summary>Stability, costs and calculation methods</summary><AllocationAudit report={report} hideReceipt/></details>
            {report.frontier&&<details className="method-details"><summary>Estimated risk–return frontier</summary><EfficientFrontierChart efficientCurve={report.frontier.efficient_curve} selectedPortfolio={{risk:d.estimated_annual_volatility,return:d.estimated_annual_return}}/></details>}
        </>}
    </Paper>;
}
