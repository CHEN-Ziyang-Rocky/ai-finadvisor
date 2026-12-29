"""Verify reviewed exhibit pairs and reproduce the published quarterly facts. Offline by default."""
import argparse
import csv
import hashlib
import importlib.util
import re
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("terms_check", HERE.parent / "terms/verify.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
prior = base.prior
NUMBER = r"([1-9]\d{0,2}(?:,\d{3})*)"
TABLE = re.compile(
    r"\bQ([1-4]) (20\d\d) Production Deliveries Subject to operating lease accounting "
    rf"Model 3/Y {NUMBER} {NUMBER} \d+% Other Models {NUMBER} {NUMBER} \d+% Total {NUMBER} {NUMBER} \d+%"
)


class ExhibitLinks(HTMLParser):
    """Only the 99.1 label itself or links immediately following that label in the exhibit index."""

    def __init__(self):
        super().__init__()
        self.tail = ""
        self.link = None
        self.targets = set()
        self.ignored = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "head", "ix:header"}:
            self.ignored += 1
        if self.ignored or tag != "a":
            return
        urls = [v for k, v in attrs if k == "href"]
        if len(urls) == 1 and urls[0]:
            self.link = (urls[0], self.tail, "")

    def handle_data(self, data):
        if self.ignored:
            return
        self.tail = (self.tail + " " + data.strip())[-96:].strip()
        if self.link:
            url, before, label = self.link
            self.link = (url, before, label + data)

    def handle_endtag(self, tag):
        if tag in {"script", "style", "head", "ix:header"}:
            self.ignored = max(0, self.ignored - 1)
        if tag == "a" and self.link:
            url, before, label = self.link
            if label.strip() == "99.1" or re.search(r"(?:^|\s)99\.1$", before):
                self.targets.add(url)
            self.link = None


def check_link(row, raw, url):
    key = row["id"]
    if not re.fullmatch(r"[0-9]{10}-[0-9]{2}-[0-9]{6}", key):
        raise ValueError("Invalid accession")
    folder = rf"https://www\.sec\.gov/Archives/edgar/data/[0-9]+/{key.replace('-', '')}/"
    if not all(re.fullmatch(folder + r"[A-Za-z0-9_-][A-Za-z0-9_.-]*\.html?", x)
               for x in (url, row["url"])) or url == row["url"] or url.rsplit("/", 1)[0] != row["url"].rsplit("/", 1)[0]:
        raise ValueError(f"Wrong SEC filing path for {key}")
    links = ExhibitLinks()
    links.feed(raw.decode("utf-8"))
    links.close()
    if links.targets != {url.rsplit("/", 1)[1]}:
        raise ValueError(f"Missing or ambiguous Exhibit 99.1 for {key}")


def attachment(row, raw, evidence, cache, online):
    key, url = row["id"], evidence["url"]
    check_link(row, raw, url)
    data = prior.cached(cache / (key + ".ex"), url, online)
    if len(data) < 1000 or prior.body_hash(data) != evidence["bodySha256"]:
        raise ValueError(f"Changed exhibit edition for {key}")
    return data


def quarterly(raw, timestamp):
    text = base.body(raw)
    rows = TABLE.findall(text)
    gwh = re.findall(r"\bdeployed (\d+(?:\.\d+)?) GWh\b", text)
    if len(rows) != 1 or len(gwh) != 1 or len(re.findall(r"\bQ[1-4] 20\d\d Production Deliveries\b", text)) != 1:
        raise ValueError("Missing or ambiguous quarterly release")
    quarter, year, *counts = [int(s.replace(",", "")) for s in rows[0]]
    release = date.fromisoformat(timestamp[:10])
    if (release.year, release.month) != (year + (quarter == 4), quarter * 3 % 12 + 1):
        raise ValueError("Quarter does not precede release")
    if counts[0] + counts[2] != counts[4] or counts[1] + counts[3] != counts[5]:
        raise ValueError("Inconsistent vehicle totals")
    return dict(year=year, quarter=quarter, produced=counts[4], delivered=counts[5], storageGWh=float(gwh[0]))


def verify(cache, previous, production, calendar, online=False, build=False):
    panel = prior.read(HERE / "panel.json")
    recovered = prior.read(HERE / "recovered.json")
    old = prior.read(base.HERE / "fresh.json")["sources"]
    index = {r["id"]: r for r in panel["sources"]}
    tickers = {r["ticker"] for r in index.values()}
    if len(index) != len(panel["sources"]) or len(index) != 37 or len(tickers) != 6:
        raise ValueError("Unexpected primary sample")
    dates = list(csv.reader(prior.cached(calendar, prior.CALENDAR, online).decode("utf-8-sig").splitlines()))
    days = [r[0] for r in dates[1:] if r[1] not in ("", ".")]
    if hashlib.sha256("\n".join(days).encode()).hexdigest() != prior.read(prior.HERE / "verification.json")["sessionDateDigest"]:
        raise ValueError("Changed session dates")
    for ticker in sorted(tickers):
        base.check_submissions(ticker, [r for r in index.values() if r["ticker"] == ticker], cache, online)
    for group in panel["batches"]:
        ref = index[group["id"]]
        for pair in group["pairs"]:
            past = index[pair["id"]]
            end = prior.interval(days, past["at"])[1]
            if ref["ticker"] != past["ticker"] or not end or end >= ref["at"][:10]:
                raise ValueError("Ineligible prior filing")
    if set(recovered) != {r["id"] for r in old if r["title"].startswith(("Regulation FD disclosure.", "Other Events."))}:
        raise ValueError("Different recovery cohort")
    exhibits = 0
    for row in list(index.values()) + [r for r in old if r["id"] in recovered]:
        key = row["id"]
        raw = prior.primary(row, previous if key in recovered else cache, online, row["bodySha256"])
        evidence = recovered.get(key) or row.get("attachment")
        if evidence:
            attachment(row, raw, evidence, cache, online)
            exhibits += 1
    if exhibits != 23:
        raise ValueError("Unexpected attachment count")
    editions = prior.read(prior.RISK.parent / "tracking/editions.json")
    facts = {}
    for row in prior.read(prior.RISK / "catalog.json")["events"]:
        if row["ticker"] != "TSLA" or row["topic"] != "deliveries":
            continue
        key = row["id"]
        raw = prior.primary(row, production, online, editions[key + ".html"])
        meta = dict(url=row["supplement"], bodySha256=editions[key + ".ex"])
        data = attachment(row, raw, meta, production, online)
        facts[key] = dict(**quarterly(data, row["at"]), **meta, at=row["at"],
                          primary=row["url"], catalogSha256=row["supplementSha256"])
    if len(facts) != 8 or len({(f["year"], f["quarter"]) for f in facts.values()}) != 8:
        raise ValueError("Unexpected production quarters")
    prior.save_or_check(prior.RISK / "deliveries.json", facts, build)
    print(f"Verified {len(index)} primary filings, {exhibits} exhibit links (9 new + 14 prior) "
          f"and {len(facts)} Tesla quarterly filings with exhibits")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("cache", "previous", "production", "calendar"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--build", action="store_true")
    verify(**vars(parser.parse_args()))
