"""Test the SEC screen and fail closed when older index pages are unavailable."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location("verify_term_screen", Path(__file__).with_name("terms") / "verify.py")
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class TermScreenTests(unittest.TestCase):
    def test_dates_and_form(self):
        self.assertFalse(verify.in_scope("AEP", "8-K", "2019-12-31", "2.03"))
        self.assertTrue(verify.in_scope("AEP", "8-K", "2020-01-01", "2.03"))
        self.assertFalse(verify.in_scope("LLY", "8-K", "2021-02-28", "8.01"))
        self.assertTrue(verify.in_scope("LLY", "8-K", "2021-03-01", "8.01"))
        self.assertFalse(verify.in_scope("AXP", "8-K", "2021-12-31", "2.03"))
        self.assertTrue(verify.in_scope("AXP", "8-K", "2022-01-01", "8.01,9.01"))
        self.assertFalse(verify.in_scope("AXP", "8-K/A", "2022-01-01", "2.03"))
        self.assertFalse(verify.in_scope("AXP", "8-K", "2026-12-24", "8.01"))

    def test_archived_pages_must_be_present_and_appear_in_the_screen(self):
        row = verify.prior.read(verify.HERE / "archive-exclusions.json")[1]
        name = "CIK0000059478-submissions-001.json"
        keys = ("accessionNumber", "primaryDocument", "acceptanceDateTime", "form", "filingDate", "items")
        page = {"name": name, "filingFrom": "2019-12-20", "filingTo": row["filed"], "filingCount": 2}
        recent = dict(zip(keys, [["recent"], ["doc.htm"], ["2023-02-07T15:00:00Z"], ["10-Q"], ["2023-02-07"], [""]]))
        data = {"cik": "0000059478", "tickers": ["LLY"], "filings": {"recent": recent, "files": [page]}}
        first = [row["id"], row["url"].split("/")[-1], row["at"], "8-K", row["filed"], row["items"]]
        archive = {k: [v, ""] for k, v in zip(keys, first)}
        archive["filingDate"][1] = page["filingFrom"]
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory)
            (cache / "LLY.json").write_text(json.dumps(data))
            with self.assertRaises(FileNotFoundError):
                verify.check_submissions("LLY", [row], cache, False)
            (cache / name).write_text(json.dumps(archive))
            verify.check_submissions("LLY", [row], cache, False)
            archive["items"][0] = "1.01"
            (cache / name).write_text(json.dumps(archive))
            with self.assertRaisesRegex(ValueError, "Changed screen"):
                verify.check_submissions("LLY", [row], cache, False)
            page["name"] = "CIK0000059479-submissions-001.json"
            (cache / "LLY.json").write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError, "submission page"):
                verify.check_submissions("LLY", [row], cache, False)

    def test_skip_covers_and_refinancing_and_keep_priority_unknown(self):
        text = b"Senior Floating Notes due 2090. Item 8.01 The Company issued $500 million of Fixed Notes due 2052 and to repay floating debt due 2057. Item 9.01 Senior Notes due 2070"
        attrs = {"structure": "fixed", "lastDue": 2052, "priority": "unknown"}
        verify.check_terms(text, "0001552781-21-000083", attrs, ["USD"])
        for key, value in [("lastDue", 2090), ("priority", "senior"), ("structure", "floating")]:
            with self.assertRaises(ValueError):
                verify.check_terms(text, "0001552781-21-000083", {**attrs, key: value})
        with self.assertRaisesRegex(ValueError, "basket"):
            verify.check_terms(text, "0001552781-21-000083", attrs, ["EUR"])
