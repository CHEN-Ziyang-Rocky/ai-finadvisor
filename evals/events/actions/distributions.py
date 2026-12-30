"""Recheck explicitly bounded cash dividend disclosures on the existing Alphabet cards."""
import argparse
import re
from datetime import date, datetime
from pathlib import Path

from source_text import body, prior

ROOT = Path(__file__).resolve().parents[3] / "backend/events"
DATE = r"[A-Z][a-z]+ \d{1,2}, \d{4}"
SENTENCE = re.compile(
    r"(?:Alphabet (?P<announce>announced)|Alphabet[’']s Board of Directors (?:also )?(?P<declare>declared)) "
    r"a (?:quarterly )?cash dividend of \$(?P<amount>\d{1,4}\.\d{2}) (?:per share that will be paid|payable) "
    rf"on (?P<pay>{DATE}),? to stockholders of record"
    r"(?: for each of the Company[’']s Class A, Class B, and Class C shares)? "
    rf"as of (?P<record>{DATE})(?:, on each of the Company[’']s Class A, Class B, and Class C shares)?\."
)


def extract(raw, filed):
    sections = re.findall(r"\bItem 8\.01\. Other Events\. (.+?) Item 9\.01\.", body(raw))
    if len(sections) != 1 or len(re.findall(r"\bdividends?\b", sections[0], re.I)) != 1:
        raise ValueError("Expected one cash dividend in Item 8.01")
    sentence = SENTENCE.search(sections[0])
    if not sentence or sentence.group().count("Class A, Class B, and Class C shares") != 1:
        raise ValueError("Unsupported dividend wording or share class")
    record, pay = (datetime.strptime(sentence[key], "%B %d, %Y").date() for key in ("record", "pay"))
    cents = int(sentence["amount"].replace(".", ""))
    if not (date.fromisoformat(filed) <= record < pay and cents > 0):
        raise ValueError("Inconsistent dividend dates or amount")
    return dict(action="announce" if sentence["announce"] else "declare", cents=cents,
                recordDate=record.isoformat(), payableDate=pay.isoformat(), classes=["A", "B", "C"])


def collect(folder, online=False):
    data = {}
    editions = prior.read(ROOT / "tracking/editions.json")
    for row in prior.read(ROOT / "risk/catalog.json")["events"]:
        if row["ticker"] != "GOOGL" or "dividend" not in row.get("additional", "").lower():
            continue
        key = row["id"]
        expected = editions[key + ".html"]
        raw = prior.primary(row, folder, online, expected)
        facts = extract(raw, row["filed"])
        if not row["url"].startswith("https://www.sec.gov/Archives/edgar/data/1652044/"):
            raise ValueError("Unexpected SEC issuer")
        data[key] = dict(**facts, primary=row["url"], at=row["at"], bodySha256=expected,
                         catalogSha256=row["sha256"])
    if len(data) != 3:
        raise ValueError("Revisit the scope before adding issuers or filings")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--build", action="store_true")
    args = parser.parse_args()
    prior.save_or_check(ROOT / "risk/payouts.json", collect(args.folder, args.online), args.build)
    print("Verified three Alphabet Item 8.01 disclosures and planned payment dates.")
