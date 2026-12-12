"""Rebuild or verify the packaged 35% trial using only the public seven-stock snapshot."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys

import pandas as pd

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[1] / 'backend'
sys.path.insert(0, str(BACKEND / 'python-service'))
from portfolio import allocation_report  # noqa: E402


def select(report):
    """Package only the fields consumed by the web evidence validator and MCP."""
    validation = report['validation']
    return {
        'stock_tickers': report['stock_tickers'], 'allocations': report['allocations'],
        'data_context': report['data_context'], 'policy': {'max_weight': report['policy']['max_weight']},
        'diagnostics': {k: report['diagnostics'][k] for k in ('effective_holdings', 'estimated_annual_volatility')},
        'calculation': {k: report['calculation'][k] for k in
                        ('calculation_id', 'engine_version', 'kind', 'inputs', 'selected_returns_sha256')},
        'validation': {
            'available': validation['available'],
            'periods': [{'test_month': month['test_month']} for month in validation['periods']],
            'metrics': {'optimized': validation['metrics']['optimized']}
        },
    }


def verify(expected, actual, path='report'):
    # BLAS builds can differ slightly. Verify the stored receipt separately below.
    if path == 'report.calculation.calculation_id':
        return
    if isinstance(expected, dict) and isinstance(actual, dict) and expected.keys() == actual.keys():
        for key in expected:
            verify(expected[key], actual[key], f'{path}.{key}')
    elif isinstance(expected, list) and isinstance(actual, list) and len(expected) == len(actual):
        for index, (left, right) in enumerate(zip(expected, actual)):
            verify(left, right, f'{path}[{index}]')
    elif type(expected) is float and type(actual) is float and math.isclose(expected, actual, abs_tol=1e-7):
        return
    elif expected != actual:
        raise ValueError(f'Unexpected value in {path}')


def check_receipt(report, calibration):
    fields = {**report['calculation'], 'calibration': calibration}
    recorded = fields.pop('calculation_id')
    digest = hashlib.sha256(json.dumps(fields, sort_keys=True, allow_nan=False, separators=(',', ':')).encode())
    if digest.hexdigest() != recorded:
        raise ValueError('Receipt does not match the original inputs and shared calibration')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='verify without writing files')
    args = parser.parse_args()
    source = json.loads((BACKEND / 'demo/monthly-prices.json').read_text())
    base = json.loads((BACKEND / 'demo/example.json').read_text())['latest_run']['report']
    frame = source['frame']
    prices = pd.DataFrame(frame['data'], columns=frame['columns'], index=pd.to_datetime(frame['index']))
    prices.attrs.update(source['attrs'])
    inputs = base['calculation']['inputs']
    calibration = base['calculation']['calibration']
    if inputs['max_weight'] != .50:
        raise ValueError('The public example must have a 50% baseline cap')
    check_receipt(select(base), calibration)
    verify(select(base), select(allocation_report(prices, source['industries'], inputs)))
    trial = select(allocation_report(prices, source['industries'], {**inputs, 'max_weight': .35}))
    path = HERE / 'example-trial.json'
    if args.check:
        stored = json.loads(path.read_text())
        check_receipt(stored, calibration)
        verify(stored, trial)
        print('Verified both public receipts, allocations and evaluation metrics.')
    else:
        check_receipt(trial, calibration)
        path.write_text(json.dumps(trial, indent=2, allow_nan=False) + '\n')
        print(path)


if __name__ == '__main__':
    main()
