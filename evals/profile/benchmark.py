"""Offline only. Select by grouped 2019 CV, then score all frozen candidates on 2022."""
import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupKFold

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'backend/python-service'))
from risk_model import FEATURES, make_pipeline


def source(path):
    columns = FEATURES + ['YY1', 'LIQ', 'CDS', 'SAVBND', 'CASHLI', 'NMMF', 'STOCKS', 'BOND']
    data = pd.read_csv(path, usecols=columns).dropna()
    risky = data[['NMMF', 'STOCKS', 'BOND']].sum(axis=1)
    safe = data[['LIQ', 'CDS', 'SAVBND', 'CASHLI']].sum(axis=1)
    data['RT'] = risky / (risky + safe)
    return data[(data.INCOME > 0) & (data.ASSET > 0) & data.RT.between(0, 1)].copy()


def candidate(name):
    pipe = make_pipeline()
    options = {
        'mean': DummyRegressor(), 'linear': LinearRegression(), 'ridge': Ridge(alpha=1),
        'random_forest': RandomForestRegressor(n_estimators=100, min_samples_leaf=2, random_state=42, n_jobs=2),
        'extra_trees': pipe.named_steps['regressor'],
        'hist_gradient_boosting': HistGradientBoostingRegressor(random_state=42, early_stopping=False)
    }
    return pipe.set_params(regressor=options[name])


def scores(y, predictions):
    return {'mae': mean_absolute_error(y, predictions), 'rmse': float(np.sqrt(mean_squared_error(y, predictions))),
            'r2': r2_score(y, predictions), 'outside_unit_interval': int(((predictions < 0) | (predictions > 1)).sum())}


def benchmark(train_path, test_path):
    if train_path.read_bytes() == test_path.read_bytes():
        raise ValueError('Two distinct survey waves are required')
    train, test = source(train_path), source(test_path)
    folds = list(GroupKFold(n_splits=5).split(train, groups=train.YY1))
    for first, second in folds:
        assert not set(train.iloc[first].YY1).intersection(train.iloc[second].YY1)
    results = {}
    for name in ['mean', 'linear', 'ridge', 'random_forest', 'extra_trees', 'hist_gradient_boosting']:
        errors = []
        for a, b in folds:
            fit = candidate(name).fit(train.iloc[a][FEATURES], train.iloc[a].RT)
            errors.append(mean_absolute_error(train.iloc[b].RT, fit.predict(train.iloc[b][FEATURES])))
        results[name] = {'fold_mae': errors, 'cv_mae': float(np.mean(errors))}
    selected = min(results, key=lambda k: results[k]['cv_mae'])
    for name, result in results.items():
        start = time.perf_counter()
        model = candidate(name).fit(train[FEATURES], train.RT)
        fitted = time.perf_counter()
        pred = model.predict(test[FEATURES])
        elapsed = time.perf_counter()
        result.update(test=scores(test.RT, pred), train_seconds=round(fitted-start, 4),
                      predict_batch_seconds=round(elapsed-fitted, 4))
        if name == selected:
            importance = permutation_importance(model, test[FEATURES], test.RT, scoring='neg_mean_absolute_error',
                                                n_repeats=5, random_state=42)
            result['permutation_mae_increase'] = dict(zip(FEATURES, importance.importances_mean))
            result['slices'] = {}
            for column, edges in [('AGE', [35, 55]), ('INCOME', [50000, 150000])]:
                slices = pd.cut(test[column], [-np.inf, *edges, np.inf], right=False)
                result['slices'][column] = {str(interval): {
                    'rows': int((slices == interval).sum()),
                    'mae': mean_absolute_error(test.RT[slices == interval], pred[slices == interval])}
                    for interval in slices.cat.categories if (slices == interval).any()}
    return {'protocol': '2019 grouped 5-fold selection by mean fold MAE, frozen candidates evaluated on 2022. '
            'Unweighted imputation rows. No clipping or production model replacement. Timing is hardware dependent.',
            'sklearn': sklearn.__version__, 'selected_on_2019': selected, 'waves': {
                str(year): {'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                            'url': f'https://www.federalreserve.gov/econres/files/scfp{year}excel.zip',
                            'rows': len(data), 'households': int(data.YY1.nunique())}
                for year, path, data in [(2019, train_path, train), (2022, test_path, test)]}, 'models': results}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scf_2019', type=Path)
    parser.add_argument('scf_2022', type=Path)
    args = parser.parse_args()
    print(json.dumps(benchmark(args.scf_2019, args.scf_2022), indent=2, allow_nan=False))
