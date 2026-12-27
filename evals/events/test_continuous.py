"""Offline tests. SEC-like input is fabricated except for the checked-in evidence references."""

from datetime import datetime, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    obj = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj


collector = module("index_collector", "backend/events/collect.py")
checks = module("compare_sources", "evals/events/continuous/verify_sources.py")
NOW = datetime(2026, 12, 24, 18, tzinfo=timezone.utc)


def submissions():
    f = {
        "form": ["8-K", "8-K/A", "RW", "S-8 POS", "S-4/A", "4", "8-K", "10-Q"],
        "filingDate": [
            "2026-12-30",
            "2026-12-23",
            "2026-10-01",
            "2026-07-14",
            "2026-02-06",
            "2026-01-01",
            "2025-10-31",
            "2024-07-31",
        ],
    }
    n = len(f["form"])
    f.update(
        accessionNumber=[f"0000001000-26-{i:06d}" for i in range(n)],
        reportDate=[""] * n,
        acceptanceDateTime=[x + "T10:30:00Z" for x in f["filingDate"]],
        primaryDocument=["example.htm"] * n,
        items=["", "5.02,not an item,9.01,5.02", "", "", "", "", "2.02", ""],
        fileNumber=["001-50000"] * n,
        size=[21000] * n,
        privateField=["not retained"] * n,
    )
    return f


def data(f):
    return json.dumps({"cik": "0000320193", "tickers": ["AAPL"], "filings": {"recent": f}})


class ContinuousTests(unittest.TestCase):
    def test_new_sweep_keeps_full_history_separate_from_short_alert_window(self):
        source = {}
        stories = collector.filings(data(submissions()), "AAPL", NOW, source)
        records = source["index"]["records"]
        self.assertEqual(source["index"]["since"], "2025-01-01")
        self.assertEqual([r["form"] for r in records], ["8-K/A", "RW", "S-8 POS", "S-4/A", "8-K"])
        self.assertEqual(records[0]["items"], ["5.02", "9.01"])
        self.assertNotIn("not retained", json.dumps(source))
        self.assertEqual(len(stories), 1)
        self.assertIn("8-K/A", stories[0]["title"])
        with self.assertRaises(ValueError):
            collector.filings(data(submissions()), "MSFT", NOW, {})

    def test_torn_snapshot_is_isolated_and_the_oldest_day_is_not_covered(self):
        f = submissions()
        for v in f.values():
            v.pop()
        self.assertEqual(collector.filing_index(f, NOW)["since"], "2025-11-01")
        for key, bad_value in [
            ("size", "bad"),
            ("primaryDocument", "../other.htm"),
            ("primaryDocument", None),
            ("accessionNumber", "invalid"),
            ("acceptanceDateTime", "unknown"),
        ]:
            f = submissions()
            f[key][2] = bad_value
            with self.subTest(key=key):
                s = {}
                self.assertEqual(len(collector.filings(data(f), "AAPL", NOW, s)), 1)
                self.assertIsNone(s["index"])
        f = submissions()
        f["fileNumber"].pop()
        with self.assertRaises(ValueError):
            collector.filing_index(f, NOW)
        f = submissions()
        f["accessionNumber"][2] = f["accessionNumber"][1]
        with self.assertRaises(ValueError):
            collector.filing_index(f, NOW)

    def test_body_rotation_is_fixed_origin_bounded_and_no_negative_evidence_on_failure(self):
        index = collector.filing_index(submissions(), NOW)
        s = {"ticker": "AAPL", "index": index, "rows": []}
        html = b"<html>8-K" + b"a" * 1300 + b"</html>"
        with patch.object(collector, "fetch", return_value=html) as request:
            collector.check_document([s], NOW)
            request.assert_called_once()
            self.assertRegex(
                request.call_args.args[0],
                r"^https://www\.sec\.gov/Archives/edgar/data/320193/\d{18}/example\.htm$",
            )
        marked = [r for r in index["records"] if "sha256" in r]
        self.assertEqual(len(marked), 1)
        self.assertEqual(marked[0]["sha256"], hashlib.sha256(html).hexdigest())
        before = json.dumps(s)
        with patch.object(collector, "fetch", side_effect=TimeoutError) as req:
            collector.check_document([s], NOW)
            collector.check_document([dict(s, rows=None)], NOW)
            collector.check_document([dict(s, index=None)], NOW)
            req.assert_called_once()
        with patch.object(collector, "fetch", return_value=b"<html>busy</html>"):
            collector.check_document([s], NOW)
        self.assertEqual(json.dumps(s), before)

    def test_evaluation_includes_only_fixed_document_paths_with_source_hashes(self):
        inputs = list(checks.sources())
        self.assertEqual(len({url for _, url, _ in inputs}), 85)
        self.assertEqual(sum(key.endswith(".ex") for key, _, _ in inputs), 3)
        for key, url, digest in inputs:
            self.assertRegex(digest, r"^[a-f0-9]{64}$")
            self.assertIn("/" + key.split(".")[0].replace("-", "") + "/", url)

    def test_independent_server_check_matches_every_reviewed_filing_body(self):
        report = json.loads((ROOT / "evals/events/continuous/source-recheck.json").read_text())[
            "files"
        ]
        archived = json.loads(checks.EDITIONS.read_text())
        originals = {name: digest for name, _, digest in checks.sources(full=True)}
        self.assertEqual(len(originals), 176)
        self.assertEqual(set(report), set(originals))
        self.assertEqual(set(archived), set(originals))
        for name, row in report.items():
            self.assertGreater(row["bytes"], 1000)
            self.assertRegex(row["sha256"], r"^[a-f0-9]{64}$")
            self.assertNotEqual(row["sha256"], originals[name])
            self.assertEqual(row["bodySha256"], archived[name])

    def test_only_the_specific_edgar_footer_is_ignored(self):
        official = b"<html><body>8-K Revenue 29.5 million"
        end = b"</body>\n</html>\n</TEXT>\n</DOCUMENT>\n"

        def tag(symbol):
            return (
                b'<script type="text/javascript"  src="' + (b"/" + symbol * 10) * 6 + b'"></script>'
            )

        rotated = tag(b"a")
        original = official + rotated + end
        variant = official + tag(b"b") + end
        self.assertNotEqual(hashlib.sha256(original).digest(), hashlib.sha256(variant).digest())
        self.assertEqual(collector.body_hash(original), collector.body_hash(variant))
        self.assertEqual(collector.body_hash(original), collector.body_hash(official + end))
        hyphen = original.replace(b"/aaaa", b"/ab-c", 1)
        self.assertEqual(collector.body_hash(original), collector.body_hash(hyphen))
        for changed in (
            hyphen.replace(b"29.5", b"29.6"),
            hyphen.replace(b"million", b"billion"),
            hyphen.replace(b"/ab-c", b"//ab-c"),
            hyphen.replace(b"/ab-c", b"/a.js"),
            hyphen.replace(b"/ab-c", b"/a?bc"),
            hyphen.replace(b"</script>", b"content</script>"),
            variant.replace(b"29.5", b"29.6"),
            variant.replace(b"million", b"billion"),
            official + rotated + b"New disclosure" + end,
            official + rotated + rotated + end,
            variant.replace(b"</script>", b"changed</script>"),
            variant.replace(b'src="/', b'src="https://example.org/'),
            official + b'<script type="text/javascript"  src="/real-reference.js"></script>' + end,
        ):
            self.assertNotEqual(collector.body_hash(changed), collector.body_hash(original))
        self.assertEqual(collector.body_hash(official), hashlib.sha256(official).hexdigest())
