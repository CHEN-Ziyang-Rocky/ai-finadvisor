"""Read the fixed test corpus locally. Only --online fetches missing SEC documents."""
import argparse
import hashlib
import importlib.util
import json
import re
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("subject_sources", HERE.parent / "terms/verify.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
prior = base.prior
HEADER = re.compile(r"\bitem\s*([1-9]\s*\.\s*\d\d)\b|\bsignatures?\b", re.I)


def fragment(raw, items):
    expected = set(items.split(",")) - {"9.01"}
    if expected not in ({"7.01"}, {"8.01"}):
        raise ValueError("Ineligible item")
    text = base.body(raw).replace("\u200b", "").replace("\ufeff", "")
    start = None
    end = len(text)
    for marker in HEADER.finditer(text):
        tag = re.sub(r"\s+", "", marker.group(1) or "")
        if start is None:
            if tag in expected:
                start = marker.start()
        elif tag not in expected:
            end = marker.start()
            break
    if start is None:
        raise ValueError("Missing item heading")
    words = text[start:end].split()
    if len(words) < 6:
        raise ValueError("Empty section")
    return " ".join(words[:120])


def test_source(meta, cache, online):
    cik, ticker, key = meta["cik"], meta["ticker"], meta["id"]
    if not (isinstance(cik, int) and 0 < cik < 10**10 and re.fullmatch(r"[A-Z]{1,7}", ticker)
            and re.fullmatch(r"\d{10}-\d\d-\d{6}", key, re.ASCII)):
        raise ValueError("Invalid accession")
    link = f"https://data.sec.gov/submissions/CIK{cik:010d}.json"
    data = json.loads(prior.cached(cache / (ticker + ".json"), link, online))
    if int(data["cik"]) != cik or ticker not in data["tickers"]:
        raise ValueError("Unexpected issuer")
    index = data["filings"]["recent"]
    if key not in index["accessionNumber"]:
        for page in data["filings"]["files"]:
            if not page["filingFrom"] <= meta["filed"] <= page["filingTo"]:
                continue
            name = page["name"]
            if not re.fullmatch(rf"CIK{cik:010d}-submissions-\d+\.json", name, re.ASCII):
                raise ValueError("Invalid archive name")
            page_data = json.loads(prior.cached(cache / name, "https://data.sec.gov/submissions/" + name, online))
            if key in page_data["accessionNumber"]:
                index = page_data
                break
    i = index["accessionNumber"].index(key)
    if index["form"][i] != "8-K" or index["filingDate"][i] != meta["filed"]:
        raise ValueError("Changed SEC entry")
    name = index["primaryDocument"][i]
    if not re.fullmatch(r"[A-Za-z0-9_-][\w.-]*\.html?", name, re.ASCII):
        raise ValueError("Unsupported primary document")
    url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{key.replace('-', '')}/{name}"
    at = datetime.fromisoformat(index["acceptanceDateTime"][i].replace("Z", "+00:00"))
    if not at.tzinfo:
        raise ValueError("Missing time zone")
    data = prior.cached(cache / (key + ".html"), url, online)
    if len(data) < 1000 or b"8-K" not in data:
        raise ValueError("Incomplete filing")
    items = index["items"][i]
    content = fragment(data, items)
    row = dict(meta, at=at.astimezone(prior.NY).isoformat(timespec="seconds"), url=url, items=items,
               bodySha256=prior.body_hash(data), excerptSha256=hashlib.sha256(content.encode()).hexdigest())
    return row, content


def check_development(cache, online=False):
    for row in prior.read(HERE / "development.json"):
        base.check_submissions(row["ticker"], [row], cache, online)
        prior.primary(row, cache, online, row["bodySha256"])


def extract(cache, online=False):
    manifest = prior.read(HERE / "manifest.json")
    rows = manifest["candidates"]
    if len(rows) != 35 or len({r["cik"] for r in rows}) != 35:
        raise ValueError("Unexpected panel")
    return [test_source(r, cache, online) for r in rows]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("development", type=Path)
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--inspect", action="store_true", help="Print the public text fragments for local review")
    opts = parser.parse_args()
    check_development(opts.development, opts.online)
    result = extract(opts.cache, opts.online)
    if opts.inspect:
        for item, text in result:
            print(item["ticker"], text)
    else:
        frozen = prior.read(HERE / "judgments.json")
        if len(frozen) != len(result) or any(item != r["source"] for r, (item, _) in zip(frozen, result)):
            raise ValueError("Different SEC content or labels out of order")
        print("Verified 36 development filings and 35 unseen-company document editions and excerpts")
