import React, { useState, useEffect } from 'react';
import {
    Box,
    Typography,
    IconButton,
    TextField,
    FormControl,
    InputLabel,
    Select,
    MenuItem,
    Button,
    Switch,
    FormControlLabel,
    Grid,
    Card,
    Alert,
    LinearProgress,
    Accordion, AccordionSummary, AccordionDetails,
} from '@mui/material';
import { AddCircle, RemoveCircle } from '@mui/icons-material';
import api from '../../api';
import { checkSnapshot, comparisonLabels, demoTickers, initialAmount, simulationLimits } from './simulationContext';

const predefinedTickers = [
    { label: 'Apple (AAPL)', value: 'AAPL' },
    { label: 'Tesla (TSLA)', value: 'TSLA' },
    { label: 'Microsoft (MSFT)', value: 'MSFT' },
    { label: 'Amazon (AMZN)', value: 'AMZN' },
    { label: 'NVIDIA (NVDA)', value: 'NVDA' },
    { label: 'Alphabet (GOOGL)', value: 'GOOGL' },
    { label: 'Meta (META)', value: 'META' },
    { label: 'Netflix (NFLX)', value: 'NFLX' },
    { label: 'Custom...', value: 'custom' },
];

const simulationModels = [
    { label: 'Historical Returns', value: 'historical' },
    { label: 'Statistical Returns', value: 'statistical' },
    { label: 'Parameterized Returns', value: 'parameterized' },
];

const cashflowOptions = [
    { label: 'None (no contributions or withdrawals)', value: 'none' },
    { label: 'Withdraw Fixed Amount', value: 'withdraw_fixed' },
    { label: 'Contribute Fixed Amount', value: 'contribute_fixed' },
    { label: 'Withdraw Percentage', value: 'withdraw_percentage' },
];

const scenarioOptions = [
    { label: 'Baseline', value: 'baseline' },
    { label: 'Mean +1 pp', value: 'optimistic' },
    { label: 'Mean −1 pp', value: 'pessimistic' },
];

const rebalancingOptions = [
    { label: 'None', value: 'none' },
    { label: 'Monthly', value: 'monthly' },
    { label: 'Quarterly', value: 'quarterly' },
    { label: 'Semiannually', value: 'semiannually' },
    { label: 'Annually', value: 'annually' },
];

const withdrawalFrequencyOptions = [
    { label: 'Monthly', value: 'monthly' },
    { label: 'Quarterly', value: 'quarterly' },
    { label: 'Annually', value: 'annually' },
];

const contributionFrequencyOptions = [
    { label: 'Monthly', value: 'monthly' },
    { label: 'Quarterly', value: 'quarterly' },
    { label: 'Annually', value: 'annually' },
];

const allocationLimits = {
    min: 0,
    max: 100,
    step: 'any',
};

function portfolioRows(original, trial) {
    const tickers = [...new Set([...original.tickers, ...(trial?.tickers || [])])];
    function percentage(portfolio, ticker) {
        const i = portfolio.tickers.indexOf(ticker);
        return i === -1 ? 0 : portfolio.weights[i] * 100;
    }
    return tickers.map(ticker => ({
        ticker, isCustom: false, customValue: '',
        allocation1: percentage(original, ticker),
        allocation2: trial ? percentage(trial, ticker) : 100 / tickers.length,
        allocation3: trial ? 100 / tickers.length : percentage(original, ticker),
    }));
}

function WeightField({value,onChange,...props}) {
    const [editing,setEditing]=useState(false),[draft,setDraft]=useState('');
    useEffect(()=>{if(!editing)setDraft(Number(value).toFixed(2));},[value,editing]);
    return <TextField {...props} value={draft} onFocus={()=>{setEditing(true);setDraft(String(value));}}
        onBlur={()=>setEditing(false)} onChange={e=>{setDraft(e.target.value);onChange(e);}}/>;
}

export default function InvestorForm({ onPredictionComplete, initialPortfolio, comparePortfolio }) {
    const limits = simulationLimits();
    const [portfolioCount, setPortfolioCount] = useState(2);
    const columns = Array.from({length: portfolioCount}, (_, i) => i + 1);
    const choices = limits.demo ? predefinedTickers.filter(t => demoTickers.includes(t.value)) : predefinedTickers;
    const originalRows = initialPortfolio ? portfolioRows(initialPortfolio, comparePortfolio) : [];
    const availableTickers = [...choices, ...originalRows.filter(row => !limits.demo && !choices.some(t => t.value === row.ticker))
        .map(row => ({label: row.ticker, value: row.ticker}))];
    const labels = comparisonLabels(initialPortfolio, comparePortfolio);
    if (!comparePortfolio) labels[1] = 'Equal weights';
    const [formData, setFormData] = useState({
        initial_amount: initialAmount(initialPortfolio),
        goal_amount: initialAmount(initialPortfolio),
        random_seed: 42,
        num_simulations: 500,
        lookback_months: initialPortfolio?.lookback_months || 60,
        investment_years: 10,
        inflation_rate: 2.5,
        base_interest_rate: 3.0,
        simulation_model: 'historical',
        cashflow_type: 'none',
        // For withdraw_fixed:
        withdrawal_amount: 100,
        withdrawal_frequency: 'annually',
        // For contribute_fixed:
        contribution_amount: 100,
        contribution_frequency: 'annually',
        // For withdraw_percentage:
        cashflow_amount: 0,
        inflation_adjusted: true,
        selectedScenarios: ['baseline', 'optimistic', 'pessimistic'],
        rebalancing_frequency: 'annually',
        // New field for Statistical Returns
        time_series_model: 'normal',
        // New fields for Parameterized Returns: Expected Return and Volatility
        mu: 0.05,       // Default: 5%
        sigma: 0.10,    // Default: 10%
        stocks: initialPortfolio ? originalRows : [
            { ticker: 'AAPL', isCustom: false, customValue: '', allocation1: 20, allocation2: 50, allocation3: 30 },
            { ticker: 'AMZN', isCustom: false, customValue: '', allocation1: 30, allocation2: 20, allocation3: 50 },
            { ticker: 'TSLA', isCustom: false, customValue: '', allocation1: 50, allocation2: 30, allocation3: 20 },
        ],
    });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const totals = columns.map(i=>formData.stocks.reduce((sum, stock) => sum + Number(stock[`allocation${i}`] || 0), 0));

    const addStock = () => {
        const nextTicker = limits.demo ? demoTickers.find(t=>!formData.stocks.some(row=>row.ticker===t)) : 'custom';
        setFormData(prev => ({ ...prev, stocks: [...prev.stocks,
            { ticker: nextTicker, isCustom: !limits.demo, customValue: '', allocation1: 0, allocation2: 0, allocation3: 0 }
        ] }));
    };

    const handleStockChange = (index, field, value) => {
        setFormData((prev) => {
            const newStocks = prev.stocks.map((stock, i) => {
                if (i !== index) return stock;
                const updated = { ...stock };
                if (field === 'ticker') {
                    updated.ticker = value;
                    updated.isCustom = value === 'custom';
                    if (value === 'custom') updated.customValue = '';
                } else if (field === 'customValue') {
                    updated.customValue = value.replace(/[^A-Z0-9.-]/gi, '').toUpperCase();
                } else {
                    updated[field] = Number(value);
                }
                return updated;
            });
            return { ...prev, stocks: newStocks };
        });
    };

    const validateForm = () => {
        const errors = [];
        if (Number(formData.initial_amount) <= 0) {
            errors.push('Initial investment must be greater than 0.');
        }
        const years = Number(formData.investment_years);
        if (!Number.isInteger(years) || years < 1 || years > limits.years) {
            errors.push(`Choose 1–${limits.years} whole years.`);
        }
        if (!Number.isInteger(formData.num_simulations) || formData.num_simulations < 10 || formData.num_simulations > limits.paths) {
            errors.push(`Choose 10–${limits.paths} simulation paths.`);
        }
        if (formData.stocks.length > limits.stocks || (limits.demo && formData.stocks.some(s => !demoTickers.includes(s.ticker)))) {
            errors.push(limits.demo ? 'Choose from the seven demo stocks.' : 'Use at most ten stocks.');
        }
        const customError = formData.stocks.some(
            (s) => s.isCustom && !/^[A-Z0-9][A-Z0-9.-]{0,9}$/.test(s.customValue)
        );
        if (customError) {
            errors.push('Custom ticker format is invalid (1-10 letters, digits, dots or hyphens).');
        }
        if (totals.some(total => Math.abs(total - 100) > 1e-6)) {
            errors.push('Each portfolio allocation must sum to 100%.');
        }
        const tickers = formData.stocks.map(s => s.isCustom ? s.customValue : s.ticker);
        if (new Set(tickers).size !== tickers.length) errors.push('Each ticker must be unique.');
        if (formData.selectedScenarios.length === 0) {
            errors.push('At least one scenario must be selected.');
        }
        if (formData.cashflow_type === 'withdraw_percentage' && Number(formData.cashflow_amount) > 100) {
            errors.push('Withdrawal Percentage cannot exceed 100%.');
        }
        return errors;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        const validationErrors = validateForm();
        if (validationErrors.length > 0) {
            setError(validationErrors.join(' '));
            return;
        }
        setLoading(true);
        try {
            const portfolios = columns.map((portIdx) => {
                const weights = {};
                formData.stocks.forEach((stock) => {
                    const ticker = stock.isCustom ? stock.customValue : stock.ticker;
                    const allocation = stock[`allocation${portIdx}`];
                    weights[ticker] = Number(allocation);
                });
                return { weights };
            });

            const portfolioCompositions = portfolios.map(p => Object.entries(p.weights)
                .map(([ticker, weight]) => `${ticker} ${weight.toFixed(2)}%`).join(', '));
            const portfolioLabels = portfolios.map(({weights}, i) => {
                const matches = originalRows.length === Object.keys(weights).length &&
                    originalRows.every(row => row[`allocation${i + 1}`] === weights[row.ticker]);
                return matches && labels[i] ? labels[i] : `Portfolio ${i + 1}`;
            });

            const payload = {
                initial_amount: Number(formData.initial_amount),
                goal_amount: Number(formData.goal_amount),
                num_simulations: Number(formData.num_simulations),
                random_seed: Number(formData.random_seed),
                lookback_months: Number(formData.lookback_months),
                calibration: formData.simulation_model === 'parameterized' ? 'manual' : 'historical',
                investment_years: Number(formData.investment_years),
                inflation_rate: Number(formData.inflation_rate),
                base_interest_rate: Number(formData.base_interest_rate),
                simulation_model: formData.simulation_model,
                cashflow_type: formData.cashflow_type,
                inflation_adjusted: formData.inflation_adjusted,
                rebalancing_frequency: formData.rebalancing_frequency,
                scenarios: formData.selectedScenarios,
                portfolios,
            };

            // Add simulation-specific parameters for cashflows
            if (formData.cashflow_type === 'withdraw_fixed') {
                payload.withdrawal_amount = Number(formData.withdrawal_amount);
                payload.withdrawal_frequency = formData.withdrawal_frequency;
            } else if (formData.cashflow_type === 'contribute_fixed') {
                payload.contribution_amount = Number(formData.contribution_amount);
                payload.contribution_frequency = formData.contribution_frequency;
            } else if (formData.cashflow_type === 'withdraw_percentage') {
                payload.cashflow_amount = Number(formData.cashflow_amount);
                payload.withdrawal_frequency = formData.withdrawal_frequency;
            }

            // If Statistical Returns is selected, include the Time Series Model choice
            if (formData.simulation_model === 'statistical') {
                payload.time_series_model = formData.time_series_model || 'normal';
            }
            // If Parameterized Returns is selected, include the expected return and volatility
            if (formData.simulation_model === 'parameterized') {
                payload.mu = formData.mu;
                payload.sigma = formData.sigma;
            }

            const response = await api.post('/simulator', payload, {
                timeout: 120000,
                headers: { 'Content-Type': 'application/json' },
            });

            if (payload.calibration === 'historical')
                checkSnapshot(initialPortfolio, portfolioCount > 1 ? comparePortfolio : null, response.data);
            onPredictionComplete({
                ...response.data,
                portfolioLabels,
                portfolioCompositions,
            });
        } catch (err) {
            setError(err.response?.data?.error || (err.message?.startsWith('Market history changed') ? err.message : 'Simulation failed. Please check inputs or sign in again.'));
        }
        setLoading(false);
    };

    return (
        <Box component="form" className="simulation-form" onSubmit={handleSubmit} sx={{ mt: 2 }}>
            <Alert severity="info" sx={{mb:2}}>This is a new configuration. Existing results keep their original settings until you run another simulation. Displayed weights use two decimals; untouched values retain full precision.</Alert>
            <Accordion sx={{mb:3}}>
                <AccordionSummary expandIcon={<span>+</span>}>How the simulation models differ</AccordionSummary>
                <AccordionDetails><Typography variant="body2">Historical resamples joint blocks of past monthly returns. Statistical estimates asset-specific means, volatilities and correlations; GARCH additionally models changing volatility. Parameterized uses your assumed mean and volatility with independent assets. Outcomes are conditional scenarios, not forecasts.</Typography></AccordionDetails>
            </Accordion>
            {initialPortfolio && <Alert severity="info" sx={{mb:2}}>
                Starting weights for portfolio 1 come from {labels[0]}{initialPortfolio.as_of && ` dated ${initialPortfolio.as_of}`}.
                {portfolioCount > 1 && ` Portfolio 2 starts with ${labels[1]}.`} Editing weights here leaves the saved allocation unchanged.
            </Alert>}
            <Typography variant="body2" color="text.secondary" sx={{mb:3}}>All portfolios use the same market paths. The target is measured in today’s USD.</Typography>
            <TextField select label="Portfolios to simulate" sx={{minWidth:220,mb:3}} value={portfolioCount} onChange={event => setPortfolioCount(Number(event.target.value))}>
                {Array.from({length: limits.portfolios}, (_, i) => <MenuItem key={i} value={i+1}>{i+1}</MenuItem>)}
            </TextField>
            <Grid container spacing={2} sx={{mb:2}}>
                {[['goal_amount','Target wealth (today dollars)',0,1e12],['lookback_months','History window (months)',36,120],['num_simulations','Simulation paths',10,limits.paths],['random_seed','Random seed',0,4294967295]].map(([key,label,min,max])=><Grid item xs={12} sm={6} key={key}><TextField fullWidth type="number" label={label} value={formData[key]} inputProps={{min,max,step:key==='goal_amount'?'any':1}} required onChange={e=>setFormData({...formData,[key]:Number(e.target.value)})}/></Grid>)}
            </Grid>
            <Card sx={{ mb: 3 }} variant="outlined">
                <Typography variant="h6" sx={{ mb: 2 }}>
                    Simulation Parameters
                </Typography>
                <Grid container spacing={2}>
                    <Grid item xs={12} sm={6} md={4}>
                        <TextField
                            label="Initial Investment"
                            type="number"
                            fullWidth
                            value={formData.initial_amount}
                            onChange={(e) => setFormData({ ...formData, initial_amount: e.target.value })}
                            inputProps={{ min: 1, max: 1e9, step: 'any' }} required
                        />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <TextField
                            label="Investment Years"
                            type="number"
                            fullWidth
                            value={formData.investment_years}
                            onChange={(e) => setFormData({ ...formData, investment_years: e.target.value })}
                            inputProps={{ min: 1, max: limits.years, step: 1 }} required
                        />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <TextField
                            label="Inflation Rate (%)"
                            type="number"
                            fullWidth
                            value={formData.inflation_rate}
                            onChange={(e) => setFormData({ ...formData, inflation_rate: e.target.value })}
                            inputProps={{ min: 0, max: 20, step: 0.1 }}
                        />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <TextField
                            label="Sharpe benchmark rate (%)"
                            helperText="For performance comparison; not earned on the portfolio"
                            type="number"
                            fullWidth
                            value={formData.base_interest_rate}
                            onChange={(e) => setFormData({ ...formData, base_interest_rate: e.target.value })}
                            inputProps={{ min: 0, max: 15, step: 0.1 }}
                        />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <FormControl fullWidth>
                            <InputLabel>Simulation Model</InputLabel>
                            <Select
                                value={formData.simulation_model}
                                label="Simulation Model"
                                onChange={(e) => setFormData({ ...formData, simulation_model: e.target.value })}
                            >
                                {simulationModels.map((m) => (
                                    <MenuItem key={m.value} value={m.value}>
                                        {m.label}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Grid>
                    {/* For Statistical Returns */}
                    {formData.simulation_model === 'statistical' && (
                        <Grid item xs={12} sm={6} md={4}>
                            <FormControl fullWidth>
                                <InputLabel>Time Series Model</InputLabel>
                                <Select
                                    value={formData.time_series_model}
                                    label="Time Series Model"
                                    onChange={(e) => setFormData({ ...formData, time_series_model: e.target.value })}
                                >
                                    <MenuItem value="normal">Normal Returns</MenuItem>
                                    <MenuItem value="garch">GARCH Model</MenuItem>
                                </Select>
                            </FormControl>
                        </Grid>
                    )}
                    {/* For Parameterized Returns */}
                    {formData.simulation_model === 'parameterized' && (
                        <>
                            <Grid item xs={12} sm={6} md={4}>
                                <TextField
                                    label="Expected Return (%)"
                                    type="number"
                                    fullWidth
                                    value={formData.mu * 100}
                                    onChange={(e) => setFormData({ ...formData, mu: e.target.value / 100 })}
                                    inputProps={{ min: 0, step: 0.1 }}
                                />
                            </Grid>
                            <Grid item xs={12} sm={6} md={4}>
                                <TextField
                                    label="Volatility (%)"
                                    type="number"
                                    fullWidth
                                    value={formData.sigma * 100}
                                    onChange={(e) => setFormData({ ...formData, sigma: e.target.value / 100 })}
                                    inputProps={{ min: 0, step: 0.1 }}
                                />
                            </Grid>
                        </>
                    )}
                    <Grid item xs={12} sm={6} md={4}>
                        <FormControl fullWidth>
                            <InputLabel>Rebalancing Frequency</InputLabel>
                            <Select
                                value={formData.rebalancing_frequency}
                                label="Rebalancing Frequency"
                                onChange={(e) => setFormData({ ...formData, rebalancing_frequency: e.target.value })}
                            >
                                {rebalancingOptions.map((option) => (
                                    <MenuItem key={option.value} value={option.value}>
                                        {option.label}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <FormControl fullWidth>
                            <InputLabel>Cashflow Type</InputLabel>
                            <Select
                                value={formData.cashflow_type}
                                label="Cashflow Type"
                                onChange={(e) => setFormData({ ...formData, cashflow_type: e.target.value })}
                            >
                                {cashflowOptions.map((o) => (
                                    <MenuItem key={o.value} value={o.value}>
                                        {o.label}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Grid>
                    {formData.cashflow_type !== 'none' && (
                        <>
                            {formData.cashflow_type === 'withdraw_fixed' && (
                                <>
                                    <Grid item xs={12} sm={6} md={4}>
                                        <TextField
                                            label="Withdrawal Amount"
                                            type="number"
                                            fullWidth
                                            value={formData.withdrawal_amount}
                                            onChange={(e) =>
                                                setFormData({ ...formData, withdrawal_amount: e.target.value })
                                            }
                                        />
                                    </Grid>
                                    <Grid item xs={12} sm={6} md={4}>
                                        <FormControl fullWidth>
                                            <InputLabel>Withdrawal Frequency</InputLabel>
                                            <Select
                                                value={formData.withdrawal_frequency}
                                                label="Withdrawal Frequency"
                                                onChange={(e) =>
                                                    setFormData({ ...formData, withdrawal_frequency: e.target.value })
                                                }
                                            >
                                                {withdrawalFrequencyOptions.map((option) => (
                                                    <MenuItem key={option.value} value={option.value}>
                                                        {option.label}
                                                    </MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>
                                    </Grid>
                                </>
                            )}
                            {formData.cashflow_type === 'contribute_fixed' && (
                                <>
                                    <Grid item xs={12} sm={6} md={4}>
                                        <TextField
                                            label="Contribution Amount"
                                            type="number"
                                            fullWidth
                                            value={formData.contribution_amount}
                                            onChange={(e) =>
                                                setFormData({ ...formData, contribution_amount: e.target.value })
                                            }
                                        />
                                    </Grid>
                                    <Grid item xs={12} sm={6} md={4}>
                                        <FormControl fullWidth>
                                            <InputLabel>Contribution Frequency</InputLabel>
                                            <Select
                                                value={formData.contribution_frequency}
                                                label="Contribution Frequency"
                                                onChange={(e) =>
                                                    setFormData({ ...formData, contribution_frequency: e.target.value })
                                                }
                                            >
                                                {contributionFrequencyOptions.map((option) => (
                                                    <MenuItem key={option.value} value={option.value}>
                                                        {option.label}
                                                    </MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>
                                    </Grid>
                                </>
                            )}
                            {formData.cashflow_type === 'withdraw_percentage' && (
                                <>
                                    <Grid item xs={12} sm={6} md={4}>
                                        <TextField
                                            label="Withdrawal Percentage"
                                            type="number"
                                            fullWidth
                                            value={formData.cashflow_amount}
                                            onChange={(e) =>
                                                setFormData({ ...formData, cashflow_amount: e.target.value })
                                            }
                                            inputProps={{ min: 0, max: 100, step: 0.1 }}
                                        />
                                    </Grid>
                                    <Grid item xs={12} sm={6} md={4}>
                                        <FormControl fullWidth>
                                            <InputLabel>Withdrawal Frequency</InputLabel>
                                            <Select
                                                value={formData.withdrawal_frequency}
                                                label="Withdrawal Frequency"
                                                onChange={(e) =>
                                                    setFormData({ ...formData, withdrawal_frequency: e.target.value })
                                                }
                                            >
                                                {withdrawalFrequencyOptions.map((option) => (
                                                    <MenuItem key={option.value} value={option.value}>
                                                        {option.label}
                                                    </MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>
                                    </Grid>
                                </>
                            )}
                        </>
                    )}
                    <Grid item xs={12} sm={6} md={4}>
                        <FormControlLabel
                            control={
                                <Switch
                                    disabled={!['withdraw_fixed','contribute_fixed'].includes(formData.cashflow_type)}
                                    checked={formData.inflation_adjusted}
                                    onChange={(e) =>
                                        setFormData({ ...formData, inflation_adjusted: e.target.checked })
                                    }
                                />
                            }
                            label="Adjust fixed cash flows for inflation"
                        />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <FormControl fullWidth>
                            <InputLabel>Scenarios</InputLabel>
                            <Select
                                multiple
                                value={formData.selectedScenarios}
                                label="Scenarios"
                                onChange={(e) =>
                                    setFormData({ ...formData, selectedScenarios: e.target.value })
                                }
                            >
                                {scenarioOptions.map((option) => (
                                    <MenuItem key={option.value} value={option.value}>
                                        {option.label}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Grid>
                </Grid>
            </Card>

            <Card sx={{ mb: 3 }} variant="outlined">
                <Typography variant="h6" sx={{ mb: 2 }}>
                    Portfolio weights
                </Typography>
                {formData.stocks.map((stock, index) => (
                    <Box key={index} className="asset-row" sx={{'&&':{
                        gridTemplateColumns: {xs:'repeat(3,minmax(0,1fr))',md:`minmax(148px,1.5fr) repeat(${portfolioCount},minmax(96px,1fr)) 36px`},
                        '& > :first-child': {gridColumn:{xs:'1 / -1',md:'auto'}},
                        '& > button': {gridColumn:{xs:3,md:'auto'}}
                    }}}>
                        <FormControl sx={{ minWidth:0 }}>
                            <InputLabel>Select Ticker</InputLabel>
                            <Select
                                value={stock.isCustom ? 'custom' : stock.ticker}
                                label="Select Ticker"
                                onChange={(e) => handleStockChange(index, 'ticker', e.target.value)}
                            >
                                {availableTickers.map(({ label, value }) => (
                                    <MenuItem key={value} value={value}>
                                        {label}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                        {stock.isCustom && (
                            <TextField
                                label="Custom Ticker"
                                value={stock.customValue}
                                onChange={(e) => handleStockChange(index, 'customValue', e.target.value)}
                                sx={{ flex: 1 }}
                                inputProps={{ pattern: '^[A-Z0-9][A-Z0-9.\\-]{0,9}$' }}
                            />
                        )}
                        {columns.map(i => <WeightField
                            key={i}
                            label={`Portfolio ${i} (%)`}
                            type="number"
                            value={stock[`allocation${i}`]}
                            onChange={(e) => handleStockChange(index, `allocation${i}`, e.target.value)}
                            sx={{ flex: 1 }}
                            inputProps={{ ...allocationLimits }}
                        />)}
                        <IconButton
                            onClick={() =>
                                setFormData((prev) => ({
                                    ...prev,
                                    stocks: prev.stocks.filter((_, i) => i !== index),
                                }))
                            }
                            aria-label={`Remove asset ${index + 1}`}
                            disabled={formData.stocks.length === 1 || loading}
                        >
                            <RemoveCircle />
                        </IconButton>
                    </Box>
                ))}
                <Box sx={{ mt: 2 }}>
                    <Button
                        variant="outlined"
                        startIcon={<AddCircle />}
                        onClick={addStock}
                        disabled={formData.stocks.length >= limits.stocks}
                    >
                        Add Asset
                    </Button>
                </Box>
                <Box className="totals" sx={{mt:3}}>
                    {totals.map((total,i) => <Typography key={i} variant="subtitle1">
                        Portfolio {i+1} Total: {total.toFixed(1)}%
                    </Typography>)}
                </Box>
            </Card>

            {error && (
                <Alert severity="error" sx={{ mb: 2 }}>
                    {error}
                </Alert>
            )}

            <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={loading}
                fullWidth
            >
                {loading ? <LinearProgress sx={{ width: '100%' }} /> : 'Run Simulation'}
            </Button>
        </Box>
    );
}
