"""Rebuild the frozen EDGAR starting point and verify the reviewed change notices."""

import argparse
import hashlib
import json
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DEST = ROOT / "backend/events/tracking/seed.json"
sys.path.insert(0, str(ROOT / "backend/events"))
from collect import CIKS, fetch, filing_index, index_record, body_hash

AS_OF = "2026-12-24T17:58:00+00:00"
# Manually reviewed relationships. Form, registrant, accession and source text
# must agree. A request does not by itself document a final disposition.
LINKS = [
    (
        "0001140361-26-035325",
        "0001140361-26-015711",
        "8-K/A",
        "Item 5.02",
        "Apple added compensation arrangements for its CEO transition. The original announcement otherwise stands.",
        "Original Form 8-K",
    ),
    (
        "0001193125-18-154948",
        "0001193125-18-154515",
        "8-K/A",
        "Item 8.01",
        "Apple corrected the deadline for written settlement objections from June 29 to July 6, 2018.",
        "July 6, 2018",
    ),
    (
        "0001193125-24-062997",
        "0001193125-24-011295",
        "8-K/A",
        "Explanatory note and Item 1.05",
        "Microsoft added information about access to source code repositories and internal systems.",
        "source code repositories",
    ),
    (
        "0000950170-23-052618",
        "0001564590-23-007379",
        "8-K/A",
        "Explanatory note and Item 5.07",
        "Tesla added its decision on the frequency of future executive pay votes.",
        "how frequently",
    ),
    (
        "0001104659-26-053166",
        "0001628280-26-003952",
        "10-K/A",
        "Explanatory note",
        "Tesla supplied Part III information omitted from the original FY2025 annual report.",
        "January 29, 2026",
    ),
    (
        "0001104659-25-042659",
        "0001628280-25-003063",
        "10-K/A",
        "Explanatory note",
        "Tesla supplied Part III information omitted from the original FY2024 annual report.",
        "January 30, 2025",
    ),
    (
        "0001012870-00-005325",
        "0001012870-00-001681",
        "RW",
        "Request letter, first paragraph",
        "NVIDIA requested withdrawal of its March 2000 S-3 registration. This does not withdraw a financial report.",
        "333-33546",
    ),
    (
        "0001012870-98-001201",
        "0001032210-98-000344",
        "RW",
        "8-A12G submission and request letter",
        "The letter names both 1998 registrations. This submission identifies the April 3 Form 8-A12G.",
        "April 3, 1998",
    ),
    (
        "0001012870-98-001200",
        "0001012870-98-000716",
        "RW",
        "8-A12B submission and request letter",
        "The letter names both 1998 registrations. This submission identifies the March 23 Form 8-A12B.",
        "March 23, 1998",
    ),
    (
        "0001104659-26-096195",
        "0001104659-26-089294",
        "S-4/A",
        "Cover page, registration 333-297911",
        "Amazon filed its first amendment to the July 2026 S-4 registration. This is a registration update.",
        "AMENDMENT NO. 1 TO FORM S-4",
    ),
]

# Each submission has a distinct SEC file number. The same amendment text
# covers several registration statements, not several independent events.
POST_EFFECTIVE = [
    ("0001193125-25-337091", "0001193125-17-357423"),
    ("0001193125-25-337081", "0001032210-00-002406"),
    ("0001326801-25-000098", "0001326801-23-000028"),
    ("0001326801-25-000097", "0001326801-22-000023"),
    ("0001326801-25-000096", "0001326801-21-000017"),
    ("0001326801-25-000095", "0001326801-20-000015"),
    ("0001326801-25-000094", "0001326801-19-000012"),
    ("0001326801-25-000093", "0001326801-18-000013"),
    ("0001326801-25-000092", "0001193125-13-034740"),
    ("0001326801-25-000091", "0001193125-12-241917"),
]
for child, original in POST_EFFECTIVE:
    meta = child.startswith("0001326801")
    LINKS.append(
        (
            child,
            original,
            "S-8 POS",
            "Cover page and explanatory note",
            (
                "Meta updated eight registrations for shares rolling into its 2025 incentive plan."
                if meta
                else "Microsoft updated two registrations to cover shares under the 2026 Stock Plan."
            ),
            "Rollover Shares" if meta else "Microsoft Corporation 2026 Stock Plan",
        )
    )


def get(cache, name, url, online):
    path = cache / name
    if not path.exists() and online:
        time.sleep(0.6)
        path.write_bytes(fetch(url, limit=6_000_000))
    return path.read_bytes()


def build(cache, online=False):
    from html import unescape
    import re

    ids = {a for pair in LINKS for a in pair[:2]}
    rows = {}
    archive = "https://www.sec.gov/Archives/edgar/data"
    for ticker, cik in CIKS.items():
        base = "https://data.sec.gov/submissions/"
        obj = json.loads(get(cache, ticker + ".json", base + f"CIK{cik:010d}.json", online))
        if int(obj["cik"]) != cik or ticker not in obj["tickers"]:
            raise ValueError(ticker)
        f = obj["filings"]["recent"]
        index = filing_index(f, datetime.fromisoformat(AS_OF))
        if index["since"] > "2025-01-01":
            raise ValueError("Use the older submission archives as well")
        for rec in index["records"]:
            if rec["id"] in rows:
                raise ValueError("Ambiguous accession")
            rows[rec["id"]] = {**rec, "ticker": ticker}
        files = [f]
        if ticker in {"NVDA", "META", "MSFT"}:
            for entry in obj["filings"]["files"]:
                name = entry["name"]
                if not re.fullmatch(rf"CIK{cik:010d}-submissions-\d{{3}}\.json", name):
                    raise ValueError(name)
                files.append(json.loads(get(cache, name, base + name, online)))
        for data in files:
            for i, acc in enumerate(data["accessionNumber"]):
                if acc in ids:
                    rec = index_record(data, i)
                    rows[acc] = {**rec, "ticker": ticker}

    links = []
    for key, orig, form, location, note, phrase in LINKS:
        child = rows[key]
        parent = rows[orig]
        t = child["ticker"]
        if not (
            form == child["form"]
            and parent["ticker"] == t
            and parent["file"] == child["file"]
            and parent["filed"] < child["filed"]
            and (
                form == "RW"
                or (form == "S-8 POS" and parent["form"] == "S-8")
                or (parent["form"] + "/A" == form and parent["period"] == child["period"])
            )
        ):
            raise ValueError(key)
        url = f"{archive}/{CIKS[t]}/" + (
            key + ".txt" if form == "RW" else key.replace("-", "") + "/" + child["doc"]
        )
        raw = get(cache, key + ".data", url, online)
        text = " ".join(
            unescape(re.sub("<[^>]*>", " ", raw.decode("utf-8", errors="replace"))).split()
        )
        if phrase not in text or (form == "RW" and "withdrawal" not in text.lower()):
            raise ValueError(key)
        if form in {"S-4/A", "S-8 POS"}:
            if not child["file"] or child["file"] not in text[:1200]:
                raise ValueError("Cover page registration mismatch " + key)
            if form == "S-8 POS" and "POST-EFFECTIVE AMENDMENT" not in text[:1200]:
                raise ValueError(key)
            original_path = (
                orig + ".txt"
                if parent["filed"] < "2001"
                else orig.replace("-", "") + "/" + parent["doc"]
            )
            doc = get(cache, orig + ".data", f"{archive}/{CIKS[t]}/{original_path}", online)
            if parent["form"].encode() not in doc[:10000]:
                raise ValueError(orig)
        links.append(
            dict(
                id=key,
                target=orig,
                locator=location,
                note=note,
                sha256=hashlib.sha256(raw).hexdigest(),
                bodySha256=body_hash(raw),
                **({"group": f"{t}-{child['filed']}-rollover"} if form == "S-8 POS" else {}),
            )
        )
        if form == "RW":
            doc = get(cache, orig + ".data", f"{archive}/{CIKS[t]}/{orig}.txt", online)
            if orig.encode() not in doc or parent["form"].encode() not in doc:
                raise ValueError(orig)
    return dict(
        asOf=AS_OF, issuers=CIKS, records=sorted(rows.values(), key=lambda r: r["id"]), links=links
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    data = build(args.cache, args.fetch)
    raw = json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n"
    if args.check:
        prior = json.loads(DEST.read_text())
        # Compare the reviewed filing and every index field. Preserve the
        # original transport checksum in the snapshot on a footer-only shift.
        expected = {l["id"]: l for l in prior["links"]}
        for link in data["links"]:
            original = expected.get(link["id"])
            if original and original.get("bodySha256") == link["bodySha256"]:
                link["sha256"] = original["sha256"]
        if data != prior:
            raise SystemExit("Submission snapshot or evidence changed. Review before publishing.")
    else:
        DEST.parent.mkdir(exist_ok=True)
        DEST.write_text(raw)
    print(len(data["records"]), "accessions with", len(data["links"]), "reviewed links")
