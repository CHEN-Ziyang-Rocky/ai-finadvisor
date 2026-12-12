const express = require('express');
const { cleanTransport } = require('../assistant/router');
const { replaceAllocations, staleCalculation } = require('./allocationService');

const commonFields = ['stock_tickers', 'reference_weights', 'lookback_months', 'cost_bps'];
const allocationFields = [...commonFields, 'risk_tolerance', 'max_weight', 'method'];
const receipt = /^[a-f0-9]{64}$/;
const isReceipt = value => typeof value === 'string' && receipt.test(value);

// Save preconditions belong to the gateway, never to the numerical model
// or its calculation fingerprint. Older clients may omit both fields.
function portfolioInputs(body, operation, limit = 10) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Provide a portfolio object.');
    const { expected_base_id: base, expected_calculation_id: trial, ...inputs } = body;
    if (base !== undefined || trial !== undefined) {
        if (operation !== 'save' || !isReceipt(trial) || (base !== null && !isReceipt(base))) {
            throw Error('Provide the preview identifier and the previous saved calculation when saving.');
        }
    }
    const allowed = operation === 'review' ? commonFields : allocationFields;
    if (Object.keys(inputs).some(key => !allowed.includes(key))) throw Error('Unsupported portfolio field.');
    const tickers = inputs.stock_tickers;
    if (!Array.isArray(tickers) || !tickers.length || tickers.length > limit ||
        tickers.some(t => typeof t !== 'string' || !t) || new Set(tickers).size !== tickers.length) {
        throw Error(`Select 1–${limit} distinct stocks.`);
    }
    if (operation === 'review' && !inputs.reference_weights) throw Error('Supply the weights to review.');
    return inputs;
}

function checkPreview(report, body) {
    if (body.expected_calculation_id !== undefined &&
        report.calculation?.calculation_id !== body.expected_calculation_id) {
        throw staleCalculation();
    }
}

function createPortfolioRouter({ pool, upstream, serviceUrl }) {
    const router = express.Router();
    const run = operation => async (req, res) => {
        res.set('Cache-Control', 'no-store');
        let inputs;
        try {
            // The authenticated transport attaches its own keys alongside the decrypted payload.
            inputs = portfolioInputs(cleanTransport(req.body), operation);
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
        try {
            const path = operation === 'review' ? 'portfolio/review' : 'allocate';
            const { data } = await upstream.post(`${serviceUrl}/${path}`, inputs, { timeout: 60000 });
            if (operation === 'save') {
                checkPreview(data, req.body);
                await replaceAllocations(pool, req.user.id, inputs.stock_tickers, data.allocations, data,
                    req.body.expected_base_id);
            }
            res.json(data);
        } catch (error) {
            if (error.status === 409) return res.status(409).json({ error: error.message });
            if (error.response?.status === 400) return res.status(400).json({
                error: error.response.data?.error || 'Check the selected stocks and settings.'
            });
            res.status(503).json({ error: 'Portfolio calculation unavailable. Please try again.' });
        }
    };
    router.post('/portfolio/review', run('review'));
    router.post('/allocate/preview', run('preview'));
    router.post('/allocate', run('save'));
    return router;
}

module.exports = { createPortfolioRouter, portfolioInputs, checkPreview };
