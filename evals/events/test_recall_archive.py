"""NHTSA cross-check tests. Tiny synthetic archives never need network access."""

from datetime import datetime, timedelta, timezone
from io import BytesIO
import importlib.util
from pathlib import Path
import time
import unittest
from unittest.mock import Mock, patch
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[2]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "backend/events" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


daily = load("recall_archive")
events = load("collect")
NOW = datetime(2026, 12, 27, 14, tzinfo=timezone.utc)
PUBLISHED = NOW - timedelta(hours=5)


def row(model="Y", year=2026, cid="26V001000", day="20261203"):
    fields = [""] * 29
    fields[:5] = ["1", cid, "TESLA", "MODEL " + model, str(year)]
    fields[7], fields[10], fields[15], fields[19] = "Tesla, Inc.", "V", day, "not retained"
    return "\t".join(fields).encode() + b"\n"


def archive(rows, name=daily.FILENAME, extra=False):
    data = BytesIO()
    with ZipFile(data, "w", ZIP_DEFLATED) as z:
        z.writestr(name, b"".join(rows))
        if extra:
            z.writestr("other.txt", "unrelated")
    data.seek(0)
    return data


class RecallFileTests(unittest.TestCase):
    def setUp(self):
        p = patch.object(daily, "MIN_ROWS", 2)
        p.start()
        self.addCleanup(p.stop)

    def test_keep_one_receipt_date_per_model_and_campaign(self):
        rows = [row(), row(), row("3"), row("3", 2025, "25V009000"), row("S")]
        file = daily.parse_archive(archive(rows), PUBLISHED, NOW, time.monotonic() + 5)
        self.assertEqual(file["byModel"], {m: {"26V001000": "2026-12-03"} for m in ["3", "Y"]})
        self.assertNotIn("not retained", str(file))

    def test_stale_future_incomplete_or_inconsistent_file_is_not_a_zero_count(self):
        good = [row(), row("3")]
        for stream, date in [
            (archive(good), NOW - timedelta(hours=48)),
            (archive(good), NOW + timedelta(seconds=1)),
            (archive(good, name="../wrong.txt"), PUBLISHED),
            (archive(good, extra=True), PUBLISHED),
            (archive(good + [b"unexpected\n"]), PUBLISHED),
            (archive([row(), row()]), PUBLISHED),
            (archive(good + [row(day="20261204")]), PUBLISHED),
            (archive(good + [row(cid="not-a-number")]), PUBLISHED),
            (archive(good + [row(day="20261230")]), PUBLISHED),
        ]:
            with self.subTest(date=date), self.assertRaises(ValueError):
                daily.parse_archive(stream, date, NOW, time.monotonic() + 4)
        with self.assertRaises(TimeoutError):
            daily.parse_archive(archive(good), PUBLISHED, NOW, 0)
        with patch.object(daily, "EXPANDED_LIMIT", 10), self.assertRaises(ValueError):
            daily.parse_archive(archive(good), PUBLISHED, NOW, time.monotonic() + 5)

    def test_download_bounded_with_or_without_declared_length(self):
        payload = archive([row(), row("3")]).getvalue()

        def download(declared):
            data = BytesIO(payload)
            data.length, data.status = declared, 200
            data.headers = {"Last-Modified": "Sun, 27 Dec 2026 09:00:00 GMT"}
            opener = Mock()
            opener.open.return_value = data
            return daily.download(opener, "fixture", NOW, time.monotonic() + 5)

        self.assertEqual(download(None), download(len(payload)))
        with self.assertRaises(ValueError):
            download(len(payload) + 1)
        with patch.object(daily, "COMPRESSED_LIMIT", 10), self.assertRaises(ValueError):
            download(None)

    def test_only_spare_budget_can_refresh_file_and_no_new_alerts_on_failure(self):
        def snapshot(error, elapsed, reader):
            def read(url):
                if "nhtsa.gov" in url:
                    if error:
                        raise error
                    return b'{"Count":0,"results":[]}'
                raise ValueError()

            with patch.object(events, "fetch", side_effect=read) as fetch, patch.object(
                events.time, "sleep"
            ), patch.object(events.time, "monotonic", side_effect=[0] + [elapsed] * 10):
                results = events.collect(reader)
            self.assertLessEqual(fetch.call_count + reader.call_count, 17)
            return results

        for error, elapsed in [
            (TimeoutError(), 7),
            (None, 75),
            (events.HTTPError("https://example.org", 429, "busy", {}, None), 1),
        ]:
            reader = Mock()
            results = snapshot(error, elapsed, reader)
            reader.assert_not_called()
            self.assertNotIn("recallFile", results[-1])
        reader = Mock(side_effect=ValueError("internal text"))
        results = snapshot(None, 12, reader)
        reader.assert_called_once()
        self.assertIsNone(results[-1]["recallFile"])
        self.assertEqual([s["rows"] for s in results[-2:]], [[], []])
        self.assertNotIn("internal text", str(results))
        valid = {"year": NOW.year}
        self.assertEqual(snapshot(None, 2, Mock(return_value=valid))[-1]["recallFile"], valid)

    def test_live_vehicle_and_model_year_must_match(self):
        import json

        item = dict(
            Manufacturer="Tesla, Inc.",
            Make="TESLA",
            Model="MODEL 3",
            ModelYear=2026,
            NHTSACampaignNumber="26V311000",
            ReportReceivedDate="13/12/2026",
            Component="Example",
        )
        raw = lambda: json.dumps({"Count": 1, "results": [item]})
        self.assertEqual(len(events.recalls(raw(), NOW, "3")), 1)
        with self.assertRaises(ValueError):
            events.recalls(raw(), NOW, "Y")
        item["ModelYear"] = 2025
        with self.assertRaises(ValueError):
            events.recalls(raw(), NOW, "3")
