import csv
from datetime import date, timedelta
import json
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from risk import build_catalog as risk


class PortfolioRiskTests(unittest.TestCase):
    def setUp(self):
        self.days = [
            date(2026, 3, 6),
            date(2026, 3, 9),
            date(2026, 3, 10),
            date(2026, 3, 11),
            date(2026, 3, 12),
        ]
        self.prices = {d: {"NVDA": p} for d, p in zip(self.days, [100, 110, 121, 110, 105])}

    def compute(self, stamp):
        return risk.calculate(stamp, self.days, self.prices, ["NVDA"])

    def test_new_york_daylight_saving_and_first_full_session(self):
        monday = self.compute("2026-03-09T13:29:59+00:00")
        self.assertEqual(monday["base"], "2026-03-06")
        self.assertEqual(monday["windows"]["1"], {"end": "2026-03-09", "moves": [10.0]})
        self.assertEqual(monday, self.compute("2026-03-07T15:00:00+00:00"))
        for stamp in [
            "2026-03-09T13:30:00+00:00",
            "2026-03-09T17:29:59+00:00",
            "2026-03-09T20:05:00+00:00",
        ]:
            self.assertEqual(self.compute(stamp)["base"], "2026-03-09")
        self.assertEqual(
            self.compute("2026-03-09T17:29:59+00:00")["windows"]["3"]["end"], "2026-03-12"
        )

    def test_no_incomplete_windows_or_missing_price_substitution(self):
        self.assertEqual(self.compute("2026-03-12T17:30:00-04:00")["windows"], {})
        self.assertEqual(self.compute("2026-03-16T17:30:00-04:00"), {"base": None, "windows": {}})
        with self.assertRaises(ValueError):
            self.compute("2026-03-09T09:01:52")
        for p in [0, -10, math.nan, 999]:
            self.prices[self.days[2]]["NVDA"] = p
            with self.assertRaises(ValueError):
                self.compute("2026-03-09T09:29:59-04:00")

    def test_whole_universe_and_specific_primary_sources(self):
        data = json.loads(risk.OUTPUT.read_text())
        with (risk.HERE / "filings.tsv").open() as f:
            labels = {r["accession"]: r for r in csv.DictReader(f, delimiter="\t")}
        self.assertEqual(set(labels), set(r["id"] for r in data["events"]))
        self.assertEqual(
            [sum(r["filed"].startswith(str(y)) for r in data["events"]) for y in [2025, 2026]],
            [72, 92],
        )
        self.assertEqual({r["id"] for r in data["events"] if r["filed"] < "2025"}, risk.EXTRA)
        self.assertEqual(data["priceSha256"], risk.VINTAGE["sha256"])
        for r in data["events"]:
            self.assertEqual(
                (r["topic"], r["title"]), (labels[r["id"]]["topic"], labels[r["id"]]["summary"])
            )
            self.assertEqual(r.get("additional", "-"), labels[r["id"]]["additional"])
            self.assertRegex(r["sha256"], r"^[0-9a-f]{64}$")
            self.assertTrue(
                r["url"].startswith(
                    f"https://www.sec.gov/Archives/edgar/data/{risk.CIKS[r['ticker']]}/{r['id'].replace('-','')}/"
                )
            )
            self.assertLessEqual(r["filed"], data["filingCutoff"])
            if r["topic"] == "deliveries":
                self.assertEqual(r["ticker"], "TSLA")
                self.assertEqual(r["supplement"].rsplit("/", 1)[0], r["url"].rsplit("/", 1)[0])
                self.assertRegex(r["supplementSha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(sum(r["topic"] == "deliveries" for r in data["events"]), 8)

    def test_days_panels_and_existing_study_do_not_silently_diverge(self):
        data = json.loads(risk.OUTPUT.read_text())
        prior = json.loads((risk.ROOT / "frontend/src/pages/evaluation/events.json").read_text())
        study = {e["accession"]: e for e in prior["results"] + prior["others"]}
        count = missing = 0
        for n in risk.WINDOWS:
            panel = json.loads((risk.PANELS / f"returns{n}.json").read_text())
            self.assertEqual((panel["horizon"], panel["vintage"]), (n, data["version"]))
            for r in data["events"]:
                w = r["windows"].get(str(n))
                if not w:
                    self.assertEqual(n, 20)
                    continue
                count += 1
                self.assertTrue(r["base"] < w["end"] <= data["lastClose"])
                self.assertEqual(len(w["moves"]), len(data["symbols"]))
                moves = panel["moves"][r["base"]]
                self.assertEqual(len(moves), len(data["otherSymbols"]))
                self.assertTrue(
                    all(m is None or (isinstance(m, int) and m >= -100000000) for m in moves)
                )
                missing += moves.count(None)
                if r["id"] in study:
                    old = study[r["id"]]
                    self.assertEqual(
                        (r["base"], w["end"]), (old["base"], old["windows"][str(n)]["end"])
                    )
                    k = data["symbols"].index(r["ticker"])
                    self.assertAlmostEqual(
                        w["moves"][k], old["windows"][str(n)]["stock"], delta=0.001
                    )
        self.assertEqual((count, missing), (663, 1931))


if __name__ == "__main__":
    unittest.main()
