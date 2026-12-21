"""Cross-check the published windows independently of build.py. Requires pandas & NumPy."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd


def verify(stock_csv, factor_zip):
    root = Path(__file__).resolve().parents[3]
    report = json.loads((root / "frontend/src/pages/evaluation/events.json").read_text())
    raw = Path(stock_csv).suffix == ".zip"
    prices = pd.read_csv(stock_csv, index_col=0, header=[0, 1] if raw else [0, 1, 2], low_memory=False)[
        "Close"
    ]
    if not raw:
        prices.columns = prices.columns.get_level_values("Ticker")
    prices.index = pd.to_datetime(prices.index)
    returns = prices.pct_change(fill_method=None)
    factors = pd.read_csv(factor_zip, skiprows=4, index_col=0, compression="zip")
    factors.index = pd.to_datetime(factors.index, format="%Y%m%d", errors="coerce")
    market = (factors["Mkt-RF"] + factors["RF"]) / 100
    errors = []
    for row in report["results"] + report["others"]:
        # First close later than acceptance. All sampled sessions use regular hours.
        cutoff = pd.Timestamp(row["acceptedET"]).tz_convert("America/New_York").tz_localize(None)
        closes = returns.index + pd.Timedelta(hours=16)
        first = int((closes <= cutoff).sum())
        if returns.index[first - 1].date().isoformat() != row["base"]:
            raise ValueError("Closing-time mismatch")
        data = pd.concat([market.reindex(returns.index), returns[row["ticker"]]], axis=1)
        train = data.iloc[first - 140 : first - 20].to_numpy()
        beta, alpha = np.linalg.lstsq(
            np.column_stack([train[:, 0], np.ones(120)]), train[:, 1], rcond=None
        )[0]
        np.testing.assert_allclose(
            [beta, alpha * 100], [row["fit"]["beta"], row["fit"]["alpha"]], rtol=0, atol=5.1e-9
        )
        for n, result in row["windows"].items():
            frame = data.iloc[first : first + int(n)]
            if frame.index[-1].date().isoformat() != result["end"]:
                raise ValueError("Window mismatch")
            x, y = frame.to_numpy().T
            benchmark, stock = np.expm1(np.log1p([x, y]).sum(axis=1))
            car = np.sum(y - (alpha + beta * x))
            calculated = np.array([stock, benchmark, stock - benchmark, car]) * 100
            published = np.array([result[k] for k in ("stock", "market", "spread", "car")])
            errors.append(np.abs(calculated - published))
    if len(errors) != 288 or not np.isfinite(errors).all() or np.max(errors) > 0.00000051:
        raise ValueError("Published window audit failed")
    print("Windows checked:", len(errors), "Maximum error in pp:", float(np.max(errors)))


if __name__ == "__main__":
    verify(*sys.argv[1:])
