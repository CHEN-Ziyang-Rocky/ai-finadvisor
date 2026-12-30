"""No network, paid models or real account data."""
import hashlib
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).with_name("actions")
sys.path.insert(0, str(HERE))
try:
    import confirmation
    import distributions
    import recheck_all
    import replication
    from select_sources import candidate, excluded, read
    from source_text import code, sentence
    from verify import filing_index, links
finally:
    sys.path.remove(str(HERE))


class ActionChecks(unittest.TestCase):
    def test_separate_ids_searches_and_document_editions(self):
        self.assertEqual(set(read(HERE / "excluded.json")), excluded())
        self.assertEqual(len(replication.reserved()), 292)
        self.assertEqual(len(confirmation.earlier()), 388)
        seen = set(excluded())
        codes = set()
        for file, count in [("manifest", 147), ("replication", 96), ("confirmation", 128)]:
            path = read(HERE / (file + ".json"))
            groups = path.get("panels", path)
            self.assertEqual(sum(map(len, groups.values())), count)
            for group in groups.values():
                for row in group:
                    self.assertNotIn(row["cik"], seen)
                    seen.add(row["cik"])
                    self.assertNotIn(code(row), codes)
                    codes.add(code(row))
                    path, idx = links(row)
                    self.assertIn("/" + row["id"].replace("-", "") + "/", path)
                    self.assertTrue(idx.endswith("-index.htm"))
        self.assertEqual(len(seen), 516)
        answers = [r for f in ["judgments", "replication-labels", "confirmation-labels"]
                   for r in read(HERE / (f + ".json"))]
        self.assertEqual(len(answers), len(codes))
        self.assertEqual({r["code"] for r in answers}, codes)

    def test_locks_and_gaps(self):
        for path in ["locks.json", "confirmation-locks.json"]:
            for key, expected in read(HERE / path).items():
                self.assertEqual(hashlib.sha256((HERE / key).read_bytes()).hexdigest(), expected, key)
        observed = read(HERE / "recorded.json")["observations"]
        absent = [r for r in observed if r["source"].get("unavailable")]
        self.assertEqual(len(absent), 2)
        for row in absent:
            self.assertEqual(row["source"]["panel"], "repeat")
            self.assertIsNone(row["before"])
            self.assertIsNone(row["after"])

    def test_no_swapping_issuer_form_date_or_attachment(self):
        row = dict(cik=123, id="0000000123-23-000004", document="statement.htm", form="8-K",
                   kind="EX-99.1", filed="2023-06-01")
        path = links(row)[0]
        index = (f'Form 8-K - Current report Accession No. {row["id"]} Filing Date {row["filed"]} '
                 '<span class="companyName">Example Co (Filer) CIK: 0000000123</span>'
                 f'<tr><td>2</td><td>Attachment</td><td><a href="{path}">SEC filing</a></td>'
                 '<td>EX-99.1</td><td>400</td></tr>').encode()
        self.assertEqual(filing_index(row, index), "Example Co")
        for field, value in [("document", "../bad.htm"), ("document", "other.htm"), ("form", "10-K"),
                             ("cik", 321), ("filed", "2022-12-01"), ("kind", "8-K")]:
            with self.assertRaises(ValueError):
                filing_index(dict(row, **{field: value}), index)
        with self.assertRaises(ValueError):
            filing_index(row, index.replace(b"<td>2", b"<td>1"))
        with self.assertRaises(ValueError):
            filing_index(row, index.replace(b'"/Archives', b'"https://example.org/Archives'))

    def test_dividend_sentence_omits_unrelated_content(self):
        raw = (b"<head>Cancelled the dividend.</head>The issuer denied the merger. "
               b"Company Inc. expects to <b>declare</b> a dividend of $0.44. More follows.")
        self.assertEqual(sentence(raw, "expects to declare"),
                         "Company Inc. expects to declare a dividend of $0.44.")
        with self.assertRaises(ValueError):
            sentence(raw, "cancelled the dividend")
        text = sentence(b"unused " * 90 + b"did not declare " + b"following " * 99, "did not declare")
        self.assertEqual(len(text.split()), 45 + 3 + 60)

    def test_reject_an_unlisted_type_and_multi_filer(self):
        key = "0000000123-23-000001"
        source = dict(adsh=key, form="8-K", sequence=1, file_type="8-K", items=["8.01", "9.01"],
                      ciks=["123"], file_date="2023-05-02")
        q = dict(key="demo", group="other", start="2023-05-01", end="2023-06-30")

        def select(**changes):
            return candidate({"_id": key + ":public.htm", "_source": dict(source, **changes)}, q)
        self.assertEqual(select()["id"], key)
        self.assertIsNone(select(ciks=["123", "456"]))
        self.assertIsNone(select(file_type="EX-99.2"))
        self.assertIsNone(select(items=["2.02", "8.01"]))
        self.assertIsNone(select(file_date="2022-05-02"))

    def test_share_classes_and_payment_dates(self):
        text = ("Item 8.01. Other Events. Alphabet's Board of Directors declared a quarterly cash dividend "
                "of $0.21 payable on June 16, 2025 to stockholders of record for each of the Company's "
                "Class A, Class B, and Class C shares as of June 9, 2025. Item 9.01.")

        def parse(text):
            return distributions.extract(text.encode(), "2025-04-23")
        self.assertEqual(parse(text), dict(action="declare", cents=21, classes=["A", "B", "C"],
                                          recordDate="2025-06-09", payableDate="2025-06-16"))
        for before, after in [("declared", "expects to declare"), ("Class C", "Class D"),
                              ("June 16", "May 16"), ("$0.21", "$0.00"),
                              ("Item 9.01.", "A second dividend. Item 9.01.")]:
            with self.assertRaises(ValueError):
                parse(text.replace(before, after))

    def test_large_exhibit_is_checked_and_bounded_before_caching(self):
        row = read(HERE / "confirmation.json")["panels"]["prospect"][6]
        path = links(row)[0]
        example = (f'<tr><td>2</td><td>Release</td><td><a href="{path}">SEC release</a></td>'
                   '<td>EX-99.1</td><td>6480145</td></tr>').encode()
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(recheck_all, "read", return_value={"panels": {"group": [row]}}), \
                patch.object(recheck_all.prior, "cached", return_value=example), \
                patch.object(recheck_all, "filing_index") as listing, \
                patch.object(recheck_all.prior, "fetch", return_value=b"truncated") as fetch, \
                patch("time.sleep"):
            with self.assertRaises(ValueError):
                recheck_all.cache_large_exhibits(Path(tmp))
            listing.assert_called_once_with(row, example)
            fetch.assert_called_once_with("https://www.sec.gov" + path, limit=8_000_000)
            self.assertFalse(list(Path(tmp).iterdir()))
