"""Recompute with daily compounding and a constant-share book, independently of the builder."""

import hashlib, json, sys
from pathlib import Path
import numpy as np
import pandas as pd


def verify(archive, factors):
    root = Path(__file__).resolve().parents[3]
    data = json.loads((root / "backend/events/risk/catalog.json").read_text())
    panels = root / "frontend/src/pages/assistant/panels"
    vectors = {n: json.loads((panels / f"returns{n}.json").read_text()) for n in (1, 3, 5, 20)}
    assert hashlib.sha256(Path(archive).read_bytes()).hexdigest() == data["priceSha256"]
    source = pd.read_csv(archive, index_col=0, header=[0, 1], low_memory=False)
    source.index = pd.to_datetime(source.index)
    source = source.loc["2022-08-01" : data["lastClose"]]
    symbols = data["symbols"] + data["otherSymbols"]
    prices = source["Close"].where(source["Volume"] > 0)[symbols]
    assert prices.index.is_unique and prices.index.is_monotonic_increasing
    assert np.isfinite(prices[data["symbols"]]).all().all()
    reference = pd.read_csv(factors, skiprows=4, index_col=0, compression="zip")
    sessions = pd.to_datetime(reference.index, format="%Y%m%d", errors="coerce").dropna()
    overlap = sessions[(sessions >= prices.index.min()) & (sessions <= prices.index.max())]
    assert len(overlap) > 1000 and overlap.equals(prices.index[prices.index <= overlap.max()])
    growth = prices.to_numpy()[1:] / prices.to_numpy()[:-1]
    count = checked = missing = 0
    max_error = 0
    sample = (
        pd.Series(
            {
                "AAPL": 0.10,
                "AMZN": 0.10,
                "GOOGL": 0.08,
                "GOOG": 0.02,
                "NVDA": 0.19,
                "TSLA": 0.11,
                "META": 0.05,
                "MSFT": 0.10,
                "JPM": 0.15,
            }
        )
        .reindex(symbols, fill_value=0)
        .to_numpy()
    )
    # Remaining 10% stays flat.
    for r in data["events"]:
        at = pd.Timestamp(r["at"]).tz_convert("America/New_York").tz_localize(None)
        i = int((prices.index + pd.Timedelta("9h30m") <= at).sum()) - 1
        if r["base"] is None:
            assert not r["windows"] and at.date() > prices.index.max().date()
            continue
        assert str(prices.index[i].date()) == r["base"]
        for n, vector in vectors.items():
            window = r["windows"].get(str(n))
            if i + n >= len(prices):
                assert window is None
                continue
            assert str(prices.index[i + n].date()) == window["end"]
            assert vector["vintage"] == data["version"] and vector["horizon"] == n
            p = growth[i : i + n]
            expected = (p.prod(axis=0) - 1) * 100
            expected[(np.abs(p - 1) > 0.60).any(axis=0)] = np.nan
            actual = np.concatenate(
                (window["moves"], np.array(vector["moves"][r["base"]], dtype=float) / 1e6)
            )
            assert np.array_equal(np.isnan(expected), np.isnan(actual))
            error = np.nanmax(abs(actual - expected))
            assert error <= 5.01e-7
            max_error = max(error, max_error)
            checked += np.isfinite(actual).sum()
            missing += np.isnan(actual).sum()
            assert np.isfinite(actual[sample > 0]).all()
            shares = sample / prices.iloc[i].to_numpy()
            wealth = np.nansum(prices.iloc[i + n].to_numpy() * shares) + 0.10
            assert abs((wealth - 1) * 100 - np.nansum(actual * sample)) < 1e-7
            count += 1
    print(
        f"{count} portfolios and {checked} security returns verified. {missing} unavailable. Max error {max_error:.3g} pp."
    )
    print(f"Calendar matched {len(overlap)} daily Fama-French rows through {overlap.max().date()}.")


if __name__ == "__main__":
    verify(*sys.argv[1:])
