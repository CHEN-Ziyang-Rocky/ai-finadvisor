import unittest
from pathlib import Path
from datetime import date, timedelta
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from study import build as study_build


class EventStudyTests(unittest.TestCase):
    def setUp(self):
        self.days = [
            date(2025, 3, 7) + timedelta(days=i)
            for i in range(31)
            if (date(2025, 3, 7) + timedelta(days=i)).weekday() < 5
        ]
        self.stock = {d: {"MSFT": 100 + i} for i, d in enumerate(self.days)}
        self.market = {d: 0.01 for d in self.days}
        self.case = {"ticker": "MSFT", "accepted": "2025-03-07T21:05:00Z"}

    def test_after_close_weekend_and_compounding(self):
        result = study_build.reaction(self.case, self.stock, self.market)
        self.assertEqual(result["windows"]["1"]["end"], "2025-03-10")
        self.assertAlmostEqual(result["windows"]["3"]["market"], 3.0301)
        self.assertAlmostEqual(result["windows"]["3"]["spread"], -0.0301)
        self.assertAlmostEqual(result["windows"]["20"]["stock"], 20)

    def test_reject_missing_or_misaligned_data(self):
        with self.assertRaises(ValueError):
            study_build.reaction(
                {**self.case, "accepted": "2025-03-07T20:05:00Z"}, self.stock, self.market
            )
        self.stock[self.days[2]]["MSFT"] = float("nan")
        with self.assertRaises(ValueError):
            study_build.reaction(self.case, self.stock, self.market)
        del self.stock[self.days[2]]
        with self.assertRaises(ValueError):
            study_build.reaction(self.case, self.stock, self.market)

    def test_published_snapshot_matches_frozen_answers_and_external_checks(self):
        report = json.loads(study_build.OUT.read_text())
        rows = report["results"]
        self.assertEqual(len(rows), 28)
        self.assertEqual(len({r["acceptedET"][:10] for r in rows}), 18)
        self.assertEqual(study_build.score(rows), report["summary"])
        cases = json.loads((study_build.HERE / "cases.json").read_text())
        replay = json.loads((study_build.HERE / "replay.json").read_text())
        self.assertEqual(len(replay["score"]), 28)
        for row, c, s in zip(rows, cases, replay["score"]):
            for k in ["ticker", "gold", "label", "period", "accession", "text", "exhibit"]:
                self.assertEqual(row[k], c[k])
            for k in ["tone", "values", "accession"]:
                self.assertEqual(row[k], s[k])
            for w in row["windows"].values():
                self.assertAlmostEqual(w["stock"] - w["market"], w["spread"], places=5)
        # AP and Reuters closing reports linked in study/README.md, rounded to 0.1 pp.
        expected = {
            "2025-01-30": {"MSFT": -6.2, "TSLA": 2.9, "META": 1.6},
            "2025-02-27": {"NVDA": -8.5},
            "2025-08-01": {"AAPL": -2.5, "AMZN": -8.3},
            "2025-10-30": {"META": -11.3, "GOOGL": 2.5, "MSFT": -2.9},
        }
        for day, values in expected.items():
            actual = {
                r["ticker"]: round(r["windows"]["1"]["stock"], 1)
                for r in rows
                if r["windows"]["1"]["end"] == day
            }
            self.assertEqual(actual, values)

    def test_before_open_dst_and_prior_close(self):
        case = {**self.case, "accepted": "2025-03-10T13:10:00Z"}
        result = study_build.reaction(case, self.stock, self.market)
        self.assertEqual(result["base"], "2025-03-07")
        self.assertEqual(result["timing"], "Before open")
        self.assertEqual(result["windows"]["1"]["end"], "2025-03-10")
        self.assertAlmostEqual(result["windows"]["1"]["stock"], 1)
        for stamp in (
            "2025-03-10T13:30:00Z",
            "2025-03-10T15:01:00",
            "2025-03-09T12:00:00Z",
            "2025-03-07T12:15:00Z",
        ):
            with self.assertRaises(ValueError):
                study_build.reaction({**case, "accepted": stamp}, self.stock, self.market)

    def test_market_model_known_coefficients_and_gap(self):
        days = [date(2024, 1, 1) + timedelta(days=i) for i in range(174)]
        shares = {days[0]: {"AAPL": 100}}
        market = {d: 0.01 if k % 2 else -0.02 for k, d in enumerate(days)}
        for k, d in enumerate(days[1:], 1):
            extra = 0.1 if k == 150 else 0.07 if k == 145 else 0
            shares[d] = {"AAPL": shares[days[k - 1]]["AAPL"] * (1 + 0.001 + 1.2 * market[d] + extra)}
        case = {"ticker": "AAPL", "accepted": days[149].isoformat() + "T21:30:00Z"}
        record = study_build.reaction(case, shares, market, fit=True)
        self.assertAlmostEqual(record["fit"]["alpha"], 0.1)
        self.assertAlmostEqual(record["fit"]["beta"], 1.2)
        self.assertEqual(record["fit"]["start"], days[10].isoformat())
        self.assertEqual(record["fit"]["end"], days[129].isoformat())
        self.assertAlmostEqual(record["windows"]["20"]["car"], 10)
        self.assertAlmostEqual(record["windows"]["1"]["car"], 10)
        with self.assertRaises(ValueError):
            study_build.fit_market([0.01] * 120, [0.02] * 120)
        with self.assertRaises(ValueError):
            study_build.reaction(self.case, self.stock, self.market, fit=True)

    def test_non_earnings_census_consecutive_sessions_and_reports(self):
        report = json.loads(study_build.OUT.read_text())
        rows = report["others"]
        self.assertEqual(len(rows), 44)
        self.assertEqual(len({r["accession"] for r in rows + report["results"]}), 72)
        self.assertEqual(sum(r["timing"] == "Before open" for r in rows), 7)
        for c, row in zip(study_build.snapshot("other"), rows):
            for k in ("ticker", "category", "title", "exhibit", "accession", "items"):
                self.assertEqual(c[k], row[k])
            self.assertNotIn("tone", row)
            self.assertTrue(row["exhibit"].startswith("https://www.sec.gov/Archives/edgar/"))
        by_date = {(r["ticker"], r["acceptedET"][:10]): r for r in rows}
        tsla = by_date["TSLA", "2025-01-02"]
        self.assertEqual(tsla["base"], "2024-12-31")
        self.assertEqual(tsla["windows"]["1"]["end"], "2025-01-02")
        self.assertEqual(round(tsla["windows"]["1"]["stock"], 1), -6.1)
        self.assertEqual(round(by_date["NVDA", "2025-04-15"]["windows"]["1"]["stock"], 1), -6.9)
        self.assertEqual(by_date["GOOGL", "2025-04-17"]["windows"]["1"]["end"], "2025-04-21")
        for r in rows + report["results"]:
            self.assertLess(r["fit"]["end"], r["base"])
            self.assertEqual(list(r["windows"]), ["1", "3", "5", "20"])
            last = r["base"]
            for window in r["windows"].values():
                self.assertGreater(window["end"], last)
                last = window["end"]
                self.assertAlmostEqual(window["stock"] - window["market"], window["spread"], places=5)
                self.assertTrue(abs(window["car"]) < 100)

    def test_reference_mismatch_stays_visible(self):
        later = study_build.validate_later()
        self.assertEqual(later, json.loads(study_build.OUT.read_text())["later"])
        self.assertEqual(len(later["rows"]), 21)
        self.assertEqual((later["statement"], later["source"]), (41, 42))
        conflicts = [c for c in later["rows"] if c["gold"] != c["released"]]
        self.assertEqual([c["accession"] for c in conflicts], ["0001652044-26-000012"])
        self.assertEqual(conflicts[0]["gold"][0], 402836 - 289007)
        self.assertEqual(conflicts[0]["values"][0], 113828)
        run = study_build.snapshot("validation")
        cases = study_build.snapshot("later")
        cases[0]["table"][1] = "replaced input"
        with self.assertRaises(ValueError):
            list(study_build.align(cases, run, 3))

    def test_missing_model_outputs_cannot_improve_score(self):
        cases = study_build.snapshot("cases")
        run = study_build.snapshot("replay")
        rows = [{**c, **s} for c, s in study_build.align(cases, run, 4)]
        rows[0].update(tone=None, values=[None, None])
        self.assertEqual(study_build.score(rows)["facts"], 54)
        self.assertEqual(study_build.score(rows)["tone"], 26)
        run["score"][0]["values"][0] = 888888888888
        with self.assertRaises(ValueError):
            list(study_build.align(cases, run, 4))

    def test_reject_changed_or_truncated_market_series(self):
        import tempfile, zipfile

        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "factors.zip"
            with zipfile.ZipFile(path, "w") as z:
                z.writestr("daily.csv", ",Mkt-RF,SMB,HML,RF\n20250102,0.05,0.00,0.00,0.01\n")
            with self.assertRaisesRegex(ValueError, "series changed"):
                study_build.market(path)
            with self.assertRaisesRegex(ValueError, "price vintage"):
                study_build.prices(path, {"AAPL"})

    def test_annual_reconciliation_skips_rolling_totals_and_rejects_conflicts(self):
        from study.prepare import fact

        def period(form, end, filed, value):
            return dict(
                start="2024-01-01", end=end, filed=filed, val=value * 1000000, form=form, accn=form
            )

        year = period("10-K", "2024-12-31", "2025-02-02", 125)
        interim = period("10-Q", "2024-09-30", "2024-10-29", 102)
        rolling = period("10-Q", "2024-12-31", "2025-02-01", 104)
        data = {"Revenues": {"units": {"USD": [year, interim, rolling]}}}
        self.assertEqual(fact(data, ["Revenues"], "2025-01-30"), (23, "2024-12-31", "10-K"))
        data["Revenues"]["units"]["USD"].append({**interim, "val": 105000000})
        with self.assertRaisesRegex(ValueError, "Non-unique"):
            fact(data, ["Revenues"], "2025-01-30")
