"""Recheck two screens against public SEC documents. Offline unless --online is given."""
import argparse
import csv
import hashlib
import html
import importlib.util
import json
import re
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("first_screen", HERE.parent / "similarity/verify.py")
prior = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prior)
BANKS = set("AXP COF SCHW FITB TFC".split())
EXTRA = set("SO D CVS LLY".split())
OTHER = set("LOW MCK SBUX ABT AEP GM F DAL TSN NOC".split())
END = "2026-12-23"
# Uses of proceeds discuss retired instruments, not the new issues.
CUTOFF = {"0001193125-23-159839": "the redemption in full", "0001552781-21-000083": "and to repay"}


def body(raw):
    text = re.sub(r"(?is)<(ix:header|style|script|head)\b.*?</\1>", " ", raw.decode("utf-8"))
    return " ".join(html.unescape(re.sub(r"(?s)<[^>]+>", " ", text)).split())


def issue_text(raw, accession):
    sections = re.split(r"(?i)\bitem\s*([1-9]\.\d\d)\b", body(raw))
    text = " ".join(
        re.split(r"(?i)\bSIGNATURES?\b", content, maxsplit=1)[0]
        for item, content in zip(sections[1::2], sections[2::2])
        if item != "9.01" and len(content) > 36
    )
    if accession in CUTOFF:
        text = text.split(CUTOFF[accession], 1)[0]
    return text.lower()


def check_terms(raw, accession, terms, currencies=None):
    """Check textual support for reviewed annotations. Admission and scope still need a reader."""
    text = issue_text(raw, accession)
    due = re.findall(r"(?:\bdue |maturing |mature on |maturity date: )(?:[a-z]+ \d{1,2},? )?(2\d{3})", text)
    if not due or max(map(int, due)) != terms["lastDue"]:
        raise ValueError(f"Review maturity {accession}")
    structure = ("floating" if "floating" in text else
                 "fixed-reset" if re.search(r"\bfixed.to.fixed", text) else "fixed")
    if structure != terms["structure"]:
        raise ValueError(f"Review coupon wording {accession}")
    tier = terms["priority"]
    support = {
        "unknown": (), "senior": ("senior",), "mixed": ("senior", "subordinated"),
        "subordinated": ("subordinated",), "junior-subordinated": ("junior", "subordinated"),
    }
    if not all(re.search(rf"\b{word}\b", text) for word in support[tier]):
        raise ValueError(f"Review priority {accession} {tier}")
    if currencies:
        if currencies not in (["USD"], ["EUR"]) or (("€" in text) != (currencies == ["EUR"])):
            raise ValueError(f"Review basket {accession}")
        if currencies == ["USD"] and "$" not in text:
            raise ValueError(f"Review principal {accession}")


def in_scope(ticker, form, date, items):
    if form != "8-K" or date > END:
        return False
    tags = set(items.split(","))
    if ticker in BANKS:
        return date >= "2022-01-01" and bool(tags & {"2.03", "8.01"})
    return (date >= "2020-01-01" and "2.03" in tags) or (
        ticker in EXTRA and date >= "2021-03-01" and "8.01" in tags
    )


def check_submissions(ticker, rows, cache, online):
    cik = int(rows[0]["url"].split("/")[6])
    url = f"https://data.sec.gov/submissions/CIK{cik:010d}.json"
    data = json.loads(prior.cached(cache / (ticker + ".json"), url, online))
    if int(data["cik"]) != cik or ticker not in data["tickers"]:
        raise ValueError(f"Unexpected issuer for {ticker}")
    recent = data["filings"]["recent"]
    # The default SEC response can start after the first day of the screen.
    # Extend it backwards with named pages from the same issuer's index only.
    start = ("2022-01-01" if ticker in BANKS else "2020-01-01") if ticker in (
        BANKS | EXTRA | OTHER) else min(r["filed"] for r in rows)
    for page in data["filings"]["files"]:
        if min(recent["filingDate"]) <= start:
            break
        name = page["name"]
        if not re.fullmatch(rf"CIK{cik:010d}-submissions-\d+\.json", name, re.ASCII):
            raise ValueError("Unexpected SEC submission page")
        archive = json.loads(prior.cached(cache / name, "https://data.sec.gov/submissions/" + name, online))
        if (min(archive["filingDate"]) != page["filingFrom"] or max(archive["filingDate"]) != page["filingTo"]
                or len(archive["accessionNumber"]) != page["filingCount"]):
            raise ValueError(f"Unexpected SEC page for {ticker}")
        for key in ("accessionNumber", "primaryDocument", "acceptanceDateTime", "form", "filingDate", "items"):
            recent[key].extend(archive[key])
    index = {x: i for i, x in enumerate(recent["accessionNumber"])}
    if len(index) != len(recent["accessionNumber"]):
        raise ValueError(f"Duplicate accession on SEC pages for {ticker}")
    if ticker in BANKS | EXTRA | OTHER:
        screened = {x for x, i in index.items() if in_scope(ticker, recent["form"][i],
                                                            recent["filingDate"][i], recent["items"][i])}
        if min(recent["filingDate"]) > start or screened != {r["id"] for r in rows}:
            raise ValueError(f"Changed screen or incomplete SEC history for {ticker}")
    for r in rows:
        i = index.get(r["id"])
        if i is None:
            raise ValueError(f"Missing SEC history {ticker} {r['id']}")
        stamp = datetime.fromisoformat(recent["acceptanceDateTime"][i].replace("Z", "+00:00"))
        if (not stamp.tzinfo or stamp.astimezone(prior.NY).isoformat(timespec="seconds") != r["at"]
                or int(r["url"].split("/")[6]) != cik
                or r["url"].split("/")[-1] != recent["primaryDocument"][i]
                or [recent[k][i] for k in ("form", "filingDate", "items")] != ["8-K", r["filed"], r["items"]]):
            raise ValueError(f"Changed SEC metadata for {r['id']}")


def verify(cache, previous, production, calendar, online=False):
    prior.verify(previous, production, calendar, online)
    data = list(csv.reader(calendar.read_text().splitlines()))
    days = [r[0] for r in data[1:] if r[1] not in ("", ".")]
    expected = prior.read(prior.HERE / "verification.json")["sessionDateDigest"]
    if hashlib.sha256("\n".join(days).encode()).hexdigest() != expected:
        raise ValueError("Unexpected session dates")
    notes = prior.read(HERE / "notes.json")
    excluded = prior.read(HERE / "exclusions.json") + prior.read(HERE / "archive-exclusions.json")
    panel = prior.read(HERE / "fresh.json")
    all_rows = notes + excluded + panel["sources"]
    index = {r["id"]: r for r in all_rows}
    if len(index) != 437 or {r["ticker"] for r in notes + excluded} != BANKS | EXTRA | OTHER:
        raise ValueError("Unexpected screen")
    for ticker in sorted({r["ticker"] for r in all_rows}):
        check_submissions(ticker, [x for x in all_rows if x["ticker"] == ticker], cache, online)
    pointers = set()
    for key, row in index.items():
        raw = prior.primary(row, cache, online, row["bodySha256"])
        if "base" in row:
            if prior.interval(days, row["at"]) != (row["base"], row["end"]):
                raise ValueError(f"Changed window {key}")
            check_terms(raw, key, row, row["currencies"])
        if row.get("title", "").startswith(("Other Events.", "Regulation FD disclosure.")):
            if (row["items"] not in {"8.01,9.01", "7.01,9.01"} or not
                    re.search(r"(?i)(?:press release|news release|issued a release)", body(raw))):
                raise ValueError(f"Check exhibit description {key}")
            pointers.add(key)
    if len(pointers) != 14:
        raise ValueError("Unexpected exhibit count")
    for g in panel["batches"]:
        a = index[g["id"]]
        for p in g["pairs"]:
            b = index[p["id"]]
            end = prior.interval(days, b["at"])[1]
            if b["ticker"] != a["ticker"] or not end or end >= a["at"][:10]:
                raise ValueError("Ineligible comparator")
            if (p["expected"] == "unclear") != bool(pointers & {a["id"], b["id"]}):
                raise ValueError("Unsupported gap")
    retained = prior.read(HERE / "original.json")
    for r in prior.read(prior.HERE / "notes.json"):
        key = r["id"]
        raw = prior.primary(r, previous, online, r["bodySha256"])
        if key == "0001104659-24-024927":
            if key in retained or not all(w in body(raw) for w in ("Singapore", "subsidiary", "guaranteed")):
                raise ValueError("Review PepsiCo subsidiary correction")
        else:
            check_terms(raw, key, retained[key])
    editions = prior.read(prior.RISK.parent / "tracking/editions.json")
    prod = prior.read(prior.RISK / "terms.json")
    for row in prior.read(prior.RISK / "catalog.json")["events"]:
        if row["topic"] == "notes":
            key = row["id"]
            check_terms(prior.primary(row, production, online, editions[key + ".html"]), key, prod[key])
    print(f"Verified {len(index)} new bodies, {len(notes)} new issues, {len(retained)} corrected, "
          f"{len(prod)} production annotations and {len(pointers)} exhibit pointers")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("cache", "previous", "production", "calendar"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--online", action="store_true")
    verify(**vars(parser.parse_args()))
