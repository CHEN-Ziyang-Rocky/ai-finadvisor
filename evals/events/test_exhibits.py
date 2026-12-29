"""Test source association and quarterly extraction without fetching public documents."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("verify_exhibits", Path(__file__).with_name("exhibits") / "verify.py")
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)

ROOT = "https://www.sec.gov/Archives/edgar/data/123/000000012324012345/"
ROW = {"id": "0000000123-24-012345", "url": ROOT + "company.htm"}
URL = ROOT + "release.htm"
LINK = b'<td>99.1</td><td><a href="release.htm">Press release</a></td>'
SAMPLE = (b"Tesla deployed 9.2 GWh of energy storage. "
          b"Q4 2024 Production Deliveries Subject to operating lease accounting "
          b"Model 3/Y 12,345 11,600 3% Other Models 1,555 900 0% Total 13,900 12,500 4% "
          b"2024 Production Deliveries Model 3/Y 50,000 47,000 Other Models 3,000 2,000 Total 53,000 49,000")
DATE = "2025-01-02T08:45:15-05:00"


class ExhibitTests(unittest.TestCase):
    def test_exact_filing_link_and_index_label_are_required(self):
        for raw in (LINK, b'<a href="release.htm"><b>99.1</b></a>'):
            verify.check_link(ROW, raw, URL)
        for url in (URL.replace("www.sec.gov", "www.sec.gov.example"), ROW["url"], URL + "?x=1",
                    URL.replace("123/", "321/"), URL.replace("012345/", "012346/"),
                    ROOT + "../release.htm", ROOT + "%2e%2e/release.htm", ROOT + "another.htm"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                verify.check_link(ROW, LINK, url)
        for raw in (b"<p>99.1</p>", LINK.replace(b"99.1", b"99.12"),
                    LINK + LINK.replace(b"release.htm", b"other.htm"), b"<script>" + LINK + b"</script>",
                    LINK.replace(b'release.htm', b'https://www.example.org/release.htm')):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                verify.check_link(ROW, raw, URL)

    def test_changed_attachment_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory)
            raw = b"<html>" + b" " * 1100 + SAMPLE + b"</html>"
            evidence = {"url": URL, "bodySha256": verify.prior.body_hash(raw)}
            target = cache / (ROW["id"] + ".ex")
            with self.assertRaises(FileNotFoundError):
                verify.attachment(ROW, LINK, evidence, cache, False)
            target.write_bytes(raw)
            self.assertEqual(verify.attachment(ROW, LINK, evidence, cache, False), raw)
            target.write_bytes(raw.replace(b"13,900", b"13,901"))
            with self.assertRaisesRegex(ValueError, "edition"):
                verify.attachment(ROW, LINK, evidence, cache, False)

    def test_excludes_annual_totals_and_requires_consistent_quarterly_rows(self):
        self.assertEqual(verify.quarterly(SAMPLE, DATE),
                         dict(year=2024, quarter=4, delivered=12500, produced=13900, storageGWh=9.2))
        for raw in (SAMPLE * 2, SAMPLE.replace(b"12,500", b"13,500"), SAMPLE.replace(b"1,555", b"1,551"),
                    SAMPLE.replace(b"Q4", b"Q3"), SAMPLE.replace(b"GWh", b"MWh"), SAMPLE + b" deployed 4 GWh",
                    SAMPLE.replace(b"12,345", b"1,23,45"), SAMPLE.replace(b"Q4 2024", b"2024")):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                verify.quarterly(raw, DATE)

    def test_replay_matches_the_locked_filing_editions(self):
        prior = verify.prior
        deliveries = prior.read(prior.RISK / "deliveries.json")
        events = prior.read(prior.RISK / "catalog.json")["events"]
        editions = prior.read(prior.RISK.parent / "tracking/editions.json")
        self.assertEqual(set(deliveries), {r["id"] for r in events if r["topic"] == "deliveries"})
        for row in events:
            if row["id"] not in deliveries:
                continue
            facts = deliveries[row["id"]]
            self.assertEqual(facts["primary"], row["url"])
            self.assertEqual(facts["url"], row["supplement"])
            self.assertEqual(facts["catalogSha256"], row["supplementSha256"])
            self.assertEqual(facts["bodySha256"], editions[row["id"] + ".ex"])
            self.assertEqual(facts["at"], row["at"])
