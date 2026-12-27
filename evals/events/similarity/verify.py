"""Check immutable SEC evidence. Only --online can download missing public documents."""

import argparse
import csv
import hashlib
import html
import json
import re
import sys
import time
from bisect import bisect_left
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RISK = ROOT / "backend/events/risk"
sys.path.insert(0, str(ROOT / "backend/events"))
from collect import body_hash, fetch

NY = ZoneInfo("America/New_York")
CALENDAR = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500&cosd=2018-12-01&coed=2026-12-23"
DENOMINATIONS = {"$": "USD", "US$": "USD", "C$": "CAD", "CAD$": "CAD", "€": "EUR", "£": "GBP", "¥": "JPY"}
# Limited to reviewed US issuers and principal amounts. Ignore market moves,
# proceeds and incidental dollar figures, including currency conversions.
PRINCIPAL = re.compile(
    r"(?<![\w$])(?P<symbol>CAD\$|C\$|US\$|[$€£¥])\s*\d[\d,.]*"
    r"(?:\s+(?:billion|million))?\s+(?:(?:in\s+)?(?:aggregate\s+)?principal\s+amount\b"
    r"|of\s+(?:its\s+)?(?=[^.;]{0,25}(?:\d|floating))[^;]{0,76}?\bnotes\b)",
    re.I,
)


def amounts(raw):
    """Read the body of an already admitted issue. This isn't an 8-K topic classifier."""
    text = raw.decode("utf-8")
    text = re.sub(r"(?is)<(ix:header|style|script|head)\b.*?</\1>", " ", text)
    text = " ".join(html.unescape(re.sub(r"(?s)<[^>]+>", " ", text)).split())
    # Some 8-Ks include an Item 9.01 entry in their table of contents.
    # Scan each substantive section, including those following that entry.
    sections = re.split(r"(?i)\bitem\s*([1-9]\.\d\d)\b", text)
    found = set()
    for item, body in zip(sections[1::2], sections[2::2]):
        if item not in {"1.01", "2.03", "8.01"}:
            continue
        body = re.split(r"(?i)\bSIGNATURES?\b", body, maxsplit=1)[0]
        found.update(DENOMINATIONS[m["symbol"].upper()] for m in PRINCIPAL.finditer(body))
    return sorted(found)


def read(path):
    return json.loads(path.read_text())


def cached(path, url, online):
    if path.exists():
        return path.read_bytes()
    if not online:
        raise FileNotFoundError(path)
    time.sleep(0.8)
    data = fetch(url, limit=5_000_000)
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_bytes(data)
    return data


def primary(row, folder, online, expected):
    key = row["id"]
    url = row["url"]
    if not re.fullmatch(r"\d{10}-\d\d-\d{6}", key) or not re.fullmatch(
        rf"https://www\.sec\.gov/Archives/edgar/data/\d+/{key.replace('-', '')}/[\w.-]+\.html?", url, re.ASCII
    ):
        raise ValueError("Unexpected SEC reference")
    raw = cached(folder / (key + ".html"), url, online)
    if len(raw) < 1000 or b"8-K" not in raw or body_hash(raw) != expected:
        raise ValueError(f"Changed SEC body for {key}. Review before publishing.")
    return raw


def save_or_check(path, data, build):
    snapshot = json.dumps(data, indent=2, sort_keys=True) + "\n"
    if build:
        path.write_text(snapshot)
    elif path.read_text() != snapshot:
        raise ValueError(f"Rebuild mismatch at {path.name}")


def interval(days, timestamp):
    date = timestamp[:10]
    i = bisect_left(days, date)
    if not i or i >= len(days):
        raise ValueError("Outside observation dates")
    if days[i] != date or timestamp[11:16] < "09:30":
        i -= 1
    return days[i], days[i + 5] if i + 5 < len(days) else None


def verify(cache, production, calendar, online=False, build=False):
    catalog = read(RISK / "catalog.json")
    editions = read(RISK.parent / "tracking/editions.json")
    prod = {}
    for row in catalog["events"]:
        if row["topic"] != "notes":
            continue
        key = row["id"]
        raw = primary(row, production, online, editions[key + ".html"])
        prod[key] = amounts(raw)
        if not prod[key]:
            raise ValueError(f"Unresolved principal terms in {key}")
    notes = read(HERE / "notes.json")
    excluded = read(HERE / "excluded.json")
    panel = read(HERE / "review.json")
    index = {}
    for row in notes + excluded + panel["sources"]:
        key = row["id"]
        if key in index and not all(index[key][k] == row[k] for k in ("bodySha256", "ticker", "url", "at", "filed", "items")):
            raise ValueError(f"Conflicting SEC reference {key}")
        index.setdefault(key, row)
    if len(index) != 420 or any(k + ".html" in editions for k in index):
        raise ValueError("Unexpected source overlap")
    raw_dates = cached(calendar, CALENDAR, online)
    data = list(csv.reader(raw_dates.decode().splitlines()))
    days = [r[0] for r in data[1:] if r[1] not in ("", ".")]
    if data[0] != ["observation_date", "SP500"] or days != sorted(set(days)) or days[-1] != "2026-12-23":
        raise ValueError("Unexpected calendar")
    results, submissions, filings = {}, {}, {}
    for key, r in index.items():
        raw = primary(r, cache, online, r["bodySha256"])
        t = r["ticker"]
        cik = int(r["url"].split("/")[6])
        if t not in submissions:
            obj = json.loads(cached(cache / (t + ".json"), f"https://data.sec.gov/submissions/CIK{cik:010d}.json", online))
            if int(obj["cik"]) != cik or t not in obj["tickers"]:
                raise ValueError(f"Unexpected issuer {t}")
            submissions[t] = obj["filings"]["recent"]
            filings[t] = {a: i for i, a in enumerate(submissions[t]["accessionNumber"])}
        f = submissions[t]
        i = filings[t].get(key)
        if i is None:
            raise ValueError(f"Need historical SEC submissions archive for {t} {key}")
        instant = datetime.fromisoformat(f["acceptanceDateTime"][i].replace("Z", "+00:00"))
        if (instant.tzinfo is None or instant.astimezone(NY).isoformat(timespec="seconds") != r["at"]
                or r["url"].split("/")[-1] != f["primaryDocument"][i]
                or [f[k][i] for k in ("form", "filingDate", "items")] != ["8-K", r["filed"], r["items"]]):
            raise ValueError(f"Metadata conflict {key}")
        if "base" in r:
            if interval(days, r["at"]) != (r["base"], r["end"]):
                raise ValueError(f"Unexpected five-session dates {key}")
            results[key] = amounts(raw)
    for g in panel["batches"]:
        for p in g["pairs"]:
            end = interval(days, index[p["id"]]["at"])[1]
            if not end or end >= index[g["id"]]["at"][:10]:
                raise ValueError("Ineligible review pair")
    for t in {r["ticker"] for r in notes + excluded}:
        start = {"HON": "2020-06-01", "T": "2022-09-01"}.get(
            t, "2019-01-01" if t in {"PM", "KO", "PEP", "JNJ", "CMCSA"} else "2024-03-01"
        )
        f = submissions[t]
        screened = {
            a for i, a in enumerate(f["accessionNumber"])
            if f["form"][i] == "8-K" and start <= f["filingDate"][i] <= "2026-12-23"
            and set(f["items"][i].split(",")) & {"8.01", "1.01", "2.03"}
        }
        if min(f["filingDate"]) > start or screened != {r["id"] for r in notes + excluded if r["ticker"] == t}:
            raise ValueError(f"Screen changed for {t}")
    # References are only read for scoring after this feature file has been created.
    save_or_check(RISK / "denominations.json", prod, build)
    save_or_check(HERE / "extracted.json", results, build)
    save_or_check(HERE / "verification.json", {
        "externalDocuments": len(index), "externalFilers": len(submissions),
        "screened": len(notes) + len(excluded), "issues": len(results), "productionNotes": len(prod),
        "sessionCalendar": CALENDAR, "sessionCount": len(days),
        "sessionDateDigest": hashlib.sha256("\n".join(days).encode()).hexdigest()
    }, build)
    print(f"Verified {len(index)} external 8-K bodies, {len(prod)} production issues and {len(days)} session dates")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("production", type=Path)
    p.add_argument("calendar", type=Path)
    p.add_argument("--online", action="store_true")
    p.add_argument("--build", action="store_true")
    verify(**vars(p.parse_args()))
