"""Prepare a fixed, auditable sample. Raw issuer documents stay outside Git."""

import json, hashlib, re, sys, time
from pathlib import Path
from datetime import date
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "backend/events"))
from collect import CIKS


def get(url, p):
    if not p.is_file():
        time.sleep(0.4)
        with urlopen(
            Request(
                url, headers={"User-Agent": "Rocky Finance research (https://finance.imrocky.com)"}
            ),
            timeout=45,
        ) as r:
            p.write_bytes(r.read())
    return p.read_bytes()


def fact(data, tags, announcement):
    """First contemporaneous Q/K. Q4 flows use that FY less the first nine months."""
    rows = [
        x
        for tag in tags
        for x in data.get(tag, {}).get("units", {}).get("USD", [])
        if x["form"] in ("10-K", "10-Q") and "start" in x
    ]

    def days(a, b):
        return (date.fromisoformat(a) - date.fromisoformat(b)).days

    candidates = [
        x
        for x in rows
        if 0 <= days(x["filed"], announcement) <= 40
        and 0 < days(announcement, x["end"]) < 80
        and (
            (x["form"] == "10-Q" and 75 <= days(x["end"], x["start"]) <= 105)
            or (x["form"] == "10-K" and 350 <= days(x["end"], x["start"]) <= 375)
        )
    ]
    if not candidates:
        raise ValueError("Missing contemporaneous financial statement: " + announcement)
    x = min(candidates, key=lambda r: r["filed"])
    value = x["val"]
    if x["form"] == "10-K":
        prior = {
            r["val"]
            for r in rows
            if r["start"] == x["start"]
            and r["filed"] <= x["filed"]
            and r["form"] == "10-Q"
            and 75 <= days(x["end"], r["end"]) <= 105
        }
        if len(prior) != 1:
            raise ValueError("Non-unique nine-month amount")
        value -= prior.pop()
    if value % 1000000:
        raise ValueError("Unexpected monetary scale")
    return value // 1000000, x["end"], x["accn"]


def table(text, ticker, rows):
    if ticker == "TSLA":
        labels = [
            "Q[1-4]-20\\d\\d(?: Q[1-4]-20\\d\\d){4} YoY",
            r"Total revenues(?: [\d,]+){5} -?\d+%",
            r"Net income attributable to common stockholders \(GAAP\)(?: \(1\))?(?: [\d,]+){5} -?\d+%",
        ]
        return [re.search(regex, text)[0] for regex in labels]
    i = next(
        i
        for i, s in enumerate(rows)
        if re.match(r"^(?:total )?(?:net sales|revenues?) [$(\d]", s, re.I)
    )
    j = next(k for k in range(i + 1, len(rows)) if re.match(r"Net income [$(\d]", rows[k], re.I))
    header = max(k for k in range(i) if re.search(r"(?:20\d\d|FY\d\d)", rows[k]))
    return [rows[header], rows[i], rows[j]]


# Delivery counts only. No quarterly financial statements in these 2026 updates.
PRODUCTION = {"0001628280-26-046717", "0001628280-26-022956", "0001628280-26-000016"}


def quarterly(folder, ticker, base, cover, acc, at, facts):
    from bs4 import BeautifulSoup

    filename = next(
        n for n in re.findall('href="([^"]+)"', cover.decode()) if re.fullmatch(r"[\w.-]+\.htm", n)
    )
    raw = get(base + filename, folder / (acc + ".ex"))
    h = BeautifulSoup(raw, "html.parser")
    text = " ".join(" ".join(h.stripped_strings).split())
    rows = [" ".join(" ".join(n.stripped_strings).split()) for n in h.find_all("tr")]
    try:
        lines = table(text, ticker, [x for x in rows if x])
    except (StopIteration, TypeError, ValueError):
        lines = []  # keep a miss in the denominator
    rev, end, filing = fact(
        facts, ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues"], at[:10]
    )
    net, period, other = fact(facts, ["NetIncomeLoss"], at[:10])
    if end != period or filing != other:
        raise ValueError("Ambiguous reference period")
    return (
        dict(
            ticker=ticker,
            accession=acc,
            accepted=at,
            period=end,
            exhibit=base + filename,
            sha256=hashlib.sha256(raw).hexdigest(),
        ),
        text,
        dict(table=lines, gold=[rev, net], statement=filing),
    )


def annotations(name):
    lines = (HERE / name).read_text().splitlines()
    records = {a: (l, s) for a, l, s in (line.split("\t") for line in lines)}
    if len(records) != len(lines):
        raise ValueError("Duplicate accession")
    return records


def prepare(folder):
    labels, notes = annotations("labels.tsv"), annotations("other.tsv")
    if set(labels) & set(notes):
        raise ValueError("Overlapping cohorts")
    cases, others, later = [], [], []
    for ticker, cik in CIKS.items():
        f = json.loads(
            get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", folder / (ticker + ".json"))
        )["filings"]["recent"]
        facts = json.loads(
            get(
                f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json",
                folder / (ticker + "-facts.json"),
            )
        )["facts"]["us-gaap"]
        if min(f["filingDate"]) >= "2025-01-01":
            raise ValueError(
                "SEC recent index no longer covers 2025. Supply the archived source index."
            )
        for i, acc in enumerate(f["accessionNumber"]):
            filed, items, at = f["filingDate"][i], f["items"][i], f["acceptanceDateTime"][i]
            if not ("2025-01-01" <= filed < "2026-10-01" and f["form"][i] == "8-K"):
                continue
            if filed.startswith("2026") and ("2.02" not in items or acc in PRODUCTION):
                continue
            base = f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace('-','')}/"
            url = base + f["primaryDocument"][i]
            cover = get(url, folder / (acc + ".html"))
            if acc in notes:
                category, title = notes[acc]
                others.append(
                    dict(
                        ticker=ticker,
                        accession=acc,
                        accepted=at,
                        exhibit=url,
                        items=items,
                        sha256=hashlib.sha256(cover).hexdigest(),
                        category=category,
                        title=title,
                    )
                )
                continue
            if "2.02" not in items:
                raise ValueError("Unexpected filing " + acc)
            header, text, fields = quarterly(folder, ticker, base, cover, acc, at, facts)
            if filed.startswith("2026"):
                later.append({**header, **fields})
                continue
            label, phrase = labels[acc]
            if phrase not in text or len(phrase.split()) > 25:
                raise ValueError("Excerpt does not match " + acc)
            cases.append({**header, "text": phrase, "label": label, **fields})
    for rows, size, name in [(cases, 28, "cases"), (others, 44, "other"), (later, 21, "later")]:
        if len({r["accession"] for r in rows}) != size or len(rows) != size:
            raise ValueError("Incomplete sample for " + name)
        rows.sort(key=lambda c: c["accepted"])
        (HERE / (name + ".json")).write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    d = Path(sys.argv[1])
    d.mkdir(exist_ok=True, parents=True)
    prepare(d)
