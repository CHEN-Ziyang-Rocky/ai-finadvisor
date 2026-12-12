"""Regression cases for read-only reviews, diagnostics and preference-free allocations."""
import json
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from flask import Flask

import app as service
from demo_research import create_demo_blueprint
from portfolio import allocation_report, portfolio_review


def prices(second_sign=-1):
    r = np.sin(np.arange(120)) * .04
    rows = np.column_stack([r, second_sign*r])
    return pd.DataFrame(100*np.vstack([np.ones(2), np.cumprod(1 + rows, axis=0)]),
                        columns=['A', 'B'], index=pd.date_range('2010-01-31', periods=121, freq='ME'))


class PortfolioReviewTests(unittest.TestCase):
    def setUp(self):
        self.inputs = dict(stock_tickers=['A', 'B'], reference_weights={'B': .25, 'A': .75})
        self.prices = prices()

    def test_nonpositive_pairs_never_trigger_a_self_correlation_warning(self):
        d = portfolio_review(self.prices, {}, self.inputs)['diagnostics']
        self.assertLess(d['correlation_matrix'][0][1], -.8)
        self.assertEqual(d['industry_weights'], {'Unknown': 1})
        self.assertFalse(any('exceeds' in w or 'More than 60%' in w for w in d['warnings']))
        self.assertTrue(any('incomplete' in w for w in d['warnings']))
        zero = self.prices * 0 + 1
        constant = portfolio_review(zero, {}, self.inputs)['diagnostics']
        self.assertEqual(constant['risk_contributions'], [None, None])
        self.assertFalse(any('exceeds' in w for w in constant['warnings']))

    def test_positive_pair_and_known_industry_alerts_require_invested_names(self):
        industries = {'A': 'Software', 'B': None}
        d = portfolio_review(prices(1), industries, self.inputs)['diagnostics']
        self.assertTrue(any('A/B' in w for w in d['warnings']))
        self.assertTrue(any('More than 60%' in w for w in d['warnings']))
        alone = dict(self.inputs, reference_weights={'A': 1, 'B': 0})
        d = portfolio_review(prices(1), industries, alone)['diagnostics']
        self.assertFalse(any('A/B' in w for w in d['warnings']))
        self.assertTrue(any('single stock' in w for w in d['warnings']))

    def test_review_does_not_optimize_or_constrain_current_weights(self):
        with patch('portfolio.optimize_weights', side_effect=AssertionError('Unexpected optimization')):
            report = portfolio_review(self.prices, {}, self.inputs)
        self.assertEqual(report['allocations'], [.75, .25])
        self.assertEqual(report['diagnostics']['largest_weight'], .75)
        self.assertAlmostEqual(report['diagnostics']['effective_holdings'], 1/.625)
        self.assertAlmostEqual(sum(report['diagnostics']['risk_contributions']), 1)
        self.assertEqual(report['calculation']['inputs']['reference_weights'], self.inputs['reference_weights'])
        self.assertEqual(report['validation']['kind'], 'fixed_weight_replay')
        self.assertEqual(report['validation']['test_months'], 24)
        self.assertEqual(set(report['validation']['metrics']), {'reference', 'equal_weight'})
        json.dumps(report, allow_nan=False)
        allocation = allocation_report(self.prices, {}, dict(self.inputs, method='minimum_variance'))
        self.assertEqual(allocation['allocations'], [.5, .5])
        self.assertEqual(allocation['reference_diagnostics'], report['diagnostics'])
        for name in ['reference', 'equal_weight']:
            self.assertEqual(report['validation']['metrics'][name], allocation['validation']['metrics'][name])
        changed = portfolio_review(self.prices, {}, dict(self.inputs, cost_bps=0))
        self.assertNotEqual(report['calculation']['calculation_id'], changed['calculation']['calculation_id'])
        self.assertLess(report['validation']['metrics']['reference']['cagr'],
                        changed['validation']['metrics']['reference']['cagr'])

    def test_single_holding_replays_with_36_months_without_profile_or_feasible_cap(self):
        data = dict(stock_tickers=['A'], reference_weights={'A': 1})
        r = portfolio_review(self.prices.tail(37), {}, data)
        self.assertEqual(r['diagnostics']['effective_holdings'], 1)
        self.assertTrue(r['validation']['available'])
        self.assertEqual(r['data_context']['observations'], 36)
        self.assertTrue(any('only 36' in w for w in r['diagnostics']['warnings']))
        with self.assertRaisesRegex(ValueError, '36 consecutive'):
            portfolio_review(self.prices.tail(36), {}, data)

    def test_unknown_extra_invalid_and_missing_weights_rejected(self):
        for weights in [None, {'A': .4}, {'A': .4, 'C': .6}, {'A': .4, 'B': .6, 'C': 0},
                        {'A': True, 'B': 0}, {'A': -.1, 'B': 1.1}, {'A': .3, 'B': .6},
                        {'A': np.nan, 'B': 1}]:
            with self.assertRaises(ValueError):
                portfolio_review(self.prices, {}, dict(self.inputs, reference_weights=weights))
        for cost in [-1, np.inf, True, 101]:
            with self.assertRaises(ValueError):
                portfolio_review(self.prices, {}, dict(self.inputs, cost_bps=cost))

    def test_regular_and_demo_routes_support_read_only_review_and_minimum_variance(self):
        demo = Flask(__name__)
        demo.register_blueprint(create_demo_blueprint())
        with patch.object(service, 'assets_monthly', self.prices):
            for client, prefix, tickers in [(demo.test_client(), '/demo', ['AAPL', 'MSFT']),
                                            (service.app.test_client(), '', ['A', 'B'])]:
                payload = dict(stock_tickers=tickers, reference_weights=dict(zip(tickers, [.75, .25])))
                review = client.post(prefix+'/portfolio/review', json=payload)
                self.assertEqual(review.status_code, 200)
                self.assertEqual(review.json['allocations'], [.75, .25])
                self.assertEqual(client.post(prefix+'/allocate', json=payload).status_code, 400)
                payload['method'] = 'minimum_variance'
                self.assertEqual(client.post(prefix+'/allocate', json=payload).status_code, 200)
                self.assertEqual(client.post(prefix+'/portfolio/review', json={}).status_code, 400)
