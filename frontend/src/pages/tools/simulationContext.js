import { demoToken } from '../../utils/demo';

export const demoTickers = ['AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'NVDA', 'TSLA'];

export function simulationLimits() {
    return demoToken()
        ? { demo: true, years: 20, paths: 500, portfolios: 2, stocks: demoTickers.length }
        : { demo: false, years: 50, paths: 1000, portfolios: 3, stocks: 10 };
}

export function initialAmount(portfolio) {
    return portfolio?.source === 'reviewed_import' && Number.isFinite(portfolio.total)
        ? Number(portfolio.total.toFixed(2)) : 10000;
}

// Only carry the reviewed aggregate. Raw rows, quantities and file metadata stay in the reader.
export function reviewedHoldings({ tickers, weights, as_of, total }) {
    return { tickers, weights, as_of, total, source: 'reviewed_import', lookback_months: 60 };
}

export function comparisonLabels(portfolio, comparison) {
    const original = {
        reviewed_import: 'Reviewed holdings', trial: 'Trial portfolio',
        manual: 'Fixed weights', saved: 'Saved portfolio',
        demo_calculation: 'Saved portfolio', precomputed_demo: 'Example portfolio',
    }[portfolio?.source] || 'Original portfolio';
    return [portfolio?.label || original, comparison?.label || 'Trial portfolio'];
}

// Never associate an arbitrary advanced run, an older snapshot or a comparison with a new allocation.
export function canRestoreSimulation(portfolio, result) {
    const inputs = result?.calculation?.inputs;
    const data = result?.calibration?.data_context;
    if (!portfolio?.dataset_id || portfolio.dataset_id !== data?.dataset_id ||
        portfolio.as_of !== data.end || portfolio.lookback_months !== inputs?.lookback_months ||
        !result?.calculation?.calculation_id || inputs?.portfolios?.length !== 1 ||
        !result?.scenarios || !Object.keys(result.scenarios).length) return false;
    return sameWeights(portfolio.tickers, portfolio.weights, inputs.portfolios[0]?.weights);
}

function sameWeights(tickers, proportions, percentages) {
    return Boolean(tickers?.length && tickers.length === proportions?.length && percentages &&
        new Set(tickers).size === tickers.length && Object.keys(percentages).length === tickers.length &&
        tickers.every((ticker, i) => Number.isFinite(percentages[ticker]) && Number.isFinite(proportions[i]) &&
            Math.abs(percentages[ticker] - proportions[i] * 100) < 1e-8));
}

// This is a display-only cross-check on two calculation receipts. Never persist a navigation payload.
export function linkedResearch(report, result, index) {
    const market = result?.calibration?.data_context;
    const weights = result?.calculation?.inputs?.portfolios?.[index]?.weights;
    if (!report?.calculation?.calculation_id || !report.diagnostics || !report.validation ||
        !market?.dataset_id || report.data_context?.dataset_id !== market.dataset_id ||
        report.data_context.end !== market.end ||
        !sameWeights(report.stock_tickers, report.allocations, weights)) return null;

    const { calculation, policy, data_context, diagnostics, validation } = report;
    const metrics = {};
    for (const strategy of ['optimized', 'reference', 'equal_weight', 'minimum_variance']) {
        const values = validation.metrics?.[strategy];
        if (!values) continue;
        const {cagr, annual_volatility, max_drawdown, average_monthly_turnover} = values;
        metrics[strategy] = {cagr, annual_volatility, max_drawdown, average_monthly_turnover};
    }
    return {
        portfolio_index: index,
        calculation_id: calculation.calculation_id, engine_version: calculation.engine_version,
        dataset_id: data_context.dataset_id, start: data_context.start, end: data_context.end,
        method: policy?.method, max_weight: policy?.max_weight,
        estimated_annual_volatility: diagnostics.estimated_annual_volatility,
        effective_holdings: diagnostics.effective_holdings,
        holdings: report.stock_tickers.map((ticker,i) => ({
            ticker, weight: report.allocations[i], variance_share: diagnostics.risk_contributions?.[i]
        })),
        validation: {
            available: validation.available, test_months: validation.test_months, cost_bps: validation.cost_bps,
            kind: validation.kind, metrics
        },
    };
}

export function checkSnapshot(portfolio, comparison, result) {
    const context = result?.calibration?.data_context;
    if ([portfolio, comparison].some(p => p?.dataset_id && p.dataset_id !== context?.dataset_id))
        throw new Error('Market history changed. Refresh the portfolio analysis before comparing these results.');
}
