"""Offline boundary and integrity tests for the fixed event ranking study."""

import importlib.util
import tempfile
import unittest
from pathlib import Path


def load():
    src = Path(__file__).with_name("similarity") / "verify.py"
    spec = importlib.util.spec_from_file_location("verify_similar_events", src)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


verify = load()


class Snapshot(unittest.TestCase):
    def test_principal_amounts_and_toc(self):
        self.assertEqual(
            verify.amounts(
                b"""<head>$999 aggregate principal amount</head>
                <ix:header>Item 8.01. $999 aggregate principal amount</ix:header>
                ITEM 8.01 Other Events 3 ITEM 9.01 Exhibits 4
                <div>Item 8.01</div> <script>$999 principal amount</script>
                &euro; 5.5 billion aggregate principal amount
                C$2,000,000 in aggregate principal amount of notes
                CAD$ 1,000,000 principal amount
                Equivalent to $1.5 billion of proceeds.
                ITEM 9.01 $5,000,000 principal amount"""
            ),
            ["CAD", "EUR"],
        )

    def test_curated_issue_variants_only(self):
        cases = [
            ("US$1,000,000 of its 5.0% Notes due 2050", ["USD"]),
            ("£1.5 billion aggregate principal amount", ["GBP"]),
            ("¥5,000,000 aggregate principal amount", ["JPY"]),
            ("USD stock rose 5% and the firm earned $50 million", []),
            ("AUD$5,000,000 principal amount of notes", []),
            ("$1 million of common shares and a release about notes", []),
        ]
        for phrase, expected in cases:
            with self.subTest(phrase=phrase):
                self.assertEqual(verify.amounts(("Item 8.01. " + phrase).encode()), expected)
        self.assertEqual(verify.amounts(b"Item 5.02. $1 million aggregate principal amount"), [])

    def test_real_calendar_convention(self):
        days = ["2025-06-06", "2025-06-09", "2025-06-10", "2025-06-11",
                "2025-06-12", "2025-06-13", "2025-06-16"]
        self.assertEqual(verify.interval(days, "2025-06-07T12:00:00-04:00"), (days[0], days[5]))
        self.assertEqual(verify.interval(days, "2025-06-09T09:29:59-04:00"), (days[0], days[5]))
        self.assertEqual(verify.interval(days, "2025-06-09T09:30:00-04:00"), (days[1], days[6]))
        self.assertEqual(verify.interval(days, "2025-06-10T12:00:00-04:00"), (days[2], None))

    def test_invalid_location_or_changed_body_blocks_rebuild(self):
        row = verify.read(verify.HERE / "notes.json")[0]
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / (row["id"] + ".html")).write_bytes(b"8-K" * 400)
            with self.assertRaisesRegex(ValueError, "Changed SEC body"):
                verify.primary(row, folder, False, row["bodySha256"])
            for override in [dict(id="../0001104659"), dict(url=row["url"] + "?other"),
                             dict(url=row["url"].replace("www.sec.gov", "example.org"))]:
                with self.assertRaisesRegex(ValueError, "Unexpected SEC reference"):
                    verify.primary({**row, **override}, folder, False, row["bodySha256"])


if __name__ == "__main__":
    unittest.main()
