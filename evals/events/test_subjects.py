"""Small local examples for the fixed SEC excerpt and historical cover reader."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).with_name("subjects")))
try:
    from extract import fragment
    from recheck import registrant
finally:
    sys.path.pop(0)


class SubjectTests(unittest.TestCase):
    def test_first_item_stops_before_other_material(self):
        item = b"Item 7.01 Regulation FD. The company furnished a release."
        for rest in (b"Item 9.01 Exhibits", b"Signatures", b"Item 8.01 Results"):
            raw = b"<head>Item 7.01 A dividend</head>Cover <p>" + item + b"</p>" + rest
            self.assertEqual(fragment(raw, "7.01,9.01"), item.decode())

    def test_heading_counts_toward_word_limit(self):
        raw = b"Cover. <b>Item 8.01</b> " + b"word " * 118 + b"dividend"
        self.assertEqual(fragment(raw, "8.01").split(), ["Item", "8.01"] + ["word"] * 118)

    def test_missing_empty_or_multiple_items_fail(self):
        for raw, items in ((b"No heading appears in the filing.", "7.01"),
                           (b"Item 8.01 Report", "8.01"),
                           (b"Item 7.01 and Item 8.01 describe a matter.", "7.01,8.01")):
            with self.subTest(items=items), self.assertRaises(ValueError):
                fragment(raw, items)

    def test_cover_uses_historical_entity_instead_of_current_symbol(self):
        self.assertEqual(registrant(b'<ix:nonNumeric name="dei:EntityRegistrantName">'
                                    b'Old &amp; Co.</ix:nonNumeric>'), "Old & Co.")
        raw = (b"Washington, D.C. 20549 Securities Exchange Act of 1934 "
               b"Date of Report (Date of earliest event reported): June 2, 2025 "
               b"<span>INDIVIOR PLC</span> (Exact name of registrant as specified in its charter)")
        self.assertEqual(registrant(raw), "INDIVIOR PLC")
        with self.assertRaises(ValueError):
            registrant(b"Current ticker only")
