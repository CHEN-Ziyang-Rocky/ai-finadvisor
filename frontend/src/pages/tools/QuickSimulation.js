import React, { useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, LinearProgress, TextField, Typography } from '@mui/material';
import api from '../../api';
import { checkSnapshot, comparisonLabels, demoTickers, initialAmount, simulationLimits } from './simulationContext';

function asWeights(portfolio) {
    if (!portfolio?.tickers?.length || portfolio.tickers.length !== portfolio.weights?.length ||
        new Set(portfolio.tickers).size !== portfolio.tickers.length ||
        portfolio.weights.some(w => !Number.isFinite(w) || w < 0 || w > 1) ||
        Math.abs(portfolio.weights.reduce((a,b)=>a+b,0)-1)>1e-8) throw new Error('Build a valid portfolio first.');
    return {weights:Object.fromEntries(portfolio.tickers.map((t,i)=>[t,portfolio.weights[i]*100]))};
}

export function quickPayload(portfolio, amount, years, contribution, compare, goal, comparePortfolio) {
    const limits = simulationLimits();
    const values = [amount, years, contribution, goal].map(Number);
    if ([amount, years, contribution, goal].some(v => String(v).trim() === '') ||
        !values.every(Number.isFinite) || values[0] < 1 || values[0] > 1e9 ||
        !Number.isInteger(values[1]) || values[1] < 1 || values[1] > limits.years || values[2] < 0 || values[2] > 1e9 || values[3] < 0 || values[3] > 1e12)
        throw new Error(`Enter a positive starting amount, 1–${limits.years} whole years, and non-negative contributions and target.`);
    const portfolios = [asWeights(portfolio)];
    if (comparePortfolio) {
        if (portfolio.dataset_id && comparePortfolio.dataset_id && portfolio.dataset_id !== comparePortfolio.dataset_id)
            throw new Error('Select allocations based on the same market data.');
        portfolios.push(asWeights(comparePortfolio));
    } else if (compare) {
        portfolios.push({weights:Object.fromEntries(portfolio.tickers.map(t=>[t,100/portfolio.tickers.length]))});
    }
    const tickers = [...new Set(portfolios.flatMap(p => Object.keys(p.weights)))];
    if (tickers.length > limits.stocks || (limits.demo && tickers.some(t=>!demoTickers.includes(t))))
        throw new Error(limits.demo ? 'Choose from the seven demo stocks.' : 'Use up to ten stocks across both portfolios.');
    return { initial_amount:values[0], investment_years:values[1], contribution_amount:values[2], goal_amount:values[3],
        cashflow_type:values[2]>0?'contribute_fixed':'none', contribution_frequency:'monthly', inflation_adjusted:false,
        simulation_model:'historical', lookback_months:portfolio.lookback_months || 60, block_months:3,
        num_simulations:500, random_seed:42, scenarios:['baseline','optimistic','pessimistic'], inflation_rate:2.5,
        rebalancing_frequency:'annually', portfolios };
}

export default function QuickSimulation({ portfolio, comparePortfolio, onPredictionComplete }) {
    const [amount,setAmount]=useState(String(initialAmount(portfolio))), [years,setYears]=useState('10'), [contribution,setContribution]=useState('0');
    const [goal,setGoal]=useState(String(initialAmount(portfolio))), [compare,setCompare]=useState(false), [loading,setLoading]=useState(false), [error,setError]=useState('');
    const labels = comparisonLabels(portfolio, comparePortfolio);
    const limits = simulationLimits();
    const submit=async event=>{
        event.preventDefault(); setError('');
        try {
            const payload=quickPayload(portfolio,amount,years,contribution,compare,goal,comparePortfolio);
            setLoading(true);
            const {data}=await api.post('/simulator',payload,{timeout:120000});
            checkSnapshot(portfolio, comparePortfolio, data);
            onPredictionComplete({...data,
                portfolioLabels:comparePortfolio ? labels : compare ? [labels[0], 'Equal weights'] : [labels[0]],
                portfolioCompositions:payload.portfolios.map(p=>Object.entries(p.weights).map(([t,w])=>`${t} ${w.toFixed(2)}%`).join(', '))});
        } catch(e) { setError(e.response?.status===429?'Too many calculations. Wait a moment, then try again.':e.response?.data?.error || e.message || 'Simulation unavailable.'); }
        finally {setLoading(false);}
    };
    return <Box component="form" onSubmit={submit} className="research-card" sx={{my:3}}>
        <div className="eyebrow">QUICK START</div><Typography variant="h5" sx={{mb:1}}>Set your horizon and a meaningful target.</Typography>
        <Typography color="text.secondary" sx={{mb:2}}>{comparePortfolio
            ? 'Compare both allocations on the same market paths, with the same starting amount and cash flows.'
            : 'Review the weights below, then choose a target in today’s dollars.'}</Typography>
        {[portfolio, comparePortfolio].filter(Boolean).map((item, index) => <Box key={index} sx={{mb:3}}>
            <Typography sx={{fontWeight:600,mb:1}}>{labels[index]}{item.as_of && ` · ${item.as_of}`}</Typography>
            <Box sx={{display:'flex',gap:1,flexWrap:'wrap'}}>{item.tickers.map((t,i)=><Chip key={t} label={`${t} ${(item.weights[i]*100).toFixed(2)}%`}/>)}</Box>
        </Box>)}
        <Box className="quick-inputs">
            <TextField label="Starting amount (USD)" type="number" value={amount} onChange={e=>setAmount(e.target.value)} inputProps={{min:1,max:1e9,step:'any'}} required/>
            <TextField label="Years to explore" type="number" value={years} onChange={e=>setYears(e.target.value)} inputProps={{min:1,max:limits.years,step:1}} required/>
            <TextField label="Monthly contribution (USD)" type="number" value={contribution} onChange={e=>setContribution(e.target.value)} inputProps={{min:0,max:1e9,step:'any'}} required/>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{mt:2}}>Historical resampling · 500 paths · annual rebalancing · 2.5% assumed inflation. No fees or taxes. These are adjustable assumptions, not a forecast.</Typography>
        <Typography variant="body2" color="text.secondary" sx={{mt:1}}>Why this model? Resampling entire three-month blocks keeps assets moving together and retains short runs of market returns. The sensitivity cases add / subtract 1 percentage point of annual arithmetic return; they are sensitivity tests with no assigned likelihood.</Typography>
        <Box sx={{my:2}}>
            <TextField label="Target wealth (today's USD)" type="number" value={goal} onChange={e=>setGoal(e.target.value)} inputProps={{min:0,max:1e12,step:'any'}} helperText="The goal is met when ending wealth, adjusted for inflation, reaches this amount." fullWidth required/>
            {!comparePortfolio && <FormControlLabel control={<Checkbox checked={compare} onChange={e=>setCompare(e.target.checked)}/>} label="Compare equal weights in the same assets"/>}
        </Box>
        {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
        {loading&&<Box role="status" sx={{mb:2}}><LinearProgress/><Typography variant="body2">Simulating shared market paths and measuring the outcome range…</Typography></Box>}
        <Button type="submit" variant="contained" disabled={loading}>{loading?'Calculating…':comparePortfolio?'Simulate both portfolios':'Explore outcomes'}</Button>
    </Box>;
}
