"""Build the read-only event index. Fetch only fixed SEC paths, never a user URL."""

import argparse, csv, hashlib, json, math, re, sys, time
from bisect import bisect_left
from datetime import date, datetime, time as clock
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(ROOT / "backend/events"))
from collect import CIKS, fetch
from study.build import WINDOWS

OUTPUT = ROOT / "backend/events/risk/catalog.json"
SYMBOLS = list(CIKS) + ["GOOG"]
CUTOFF = "2026-12-23"
NY = ZoneInfo("America/New_York")
EXTRA = {
    "0001045810-22-000146",
    "0001045810-22-000151",
    "0001045810-23-000217",
    "0001045810-23-000221",
}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def get(cache, name, url, online):
    path = cache / name
    if not path.is_file():
        if not online:
            raise FileNotFoundError(name)
        time.sleep(0.6)
        path.write_bytes(fetch(url))
    return path.read_bytes()


def disclosures(cache, online):
    with (HERE / "filings.tsv").open() as f:
        labels = list(csv.DictReader(f, delimiter="\t"))
    pending = {x["accession"]: x for x in labels}
    if len(pending) != len(labels):
        raise ValueError("Duplicate reviewed accession")
    for ticker, cik in CIKS.items():
        f = json.loads(
            get(
                cache,
                ticker + ".json",
                f"https://data.sec.gov/submissions/CIK{cik:010d}.json",
                online,
            )
        )["filings"]["recent"]
        # Refuse to silently truncate coverage as filings move to EDGAR history.
        if min(f["filingDate"]) > ("2022-08-31" if ticker == "NVDA" else "2025-01-01"):
            raise ValueError(f"Extend {ticker} submissions from the SEC archive")
        for i, day in enumerate(f["filingDate"]):
            a = f["accessionNumber"][i]
            if f["form"][i] != "8-K" or not ("2025-01-01" <= day <= CUTOFF or a in EXTRA):
                continue
            if a not in pending or not re.fullmatch(r"\d{10}-\d\d-\d{6}", a):
                raise ValueError(f"Unreviewed or duplicate accession {a}")
            label = pending.pop(a)
            fn = f["primaryDocument"][i]
            if not re.fullmatch(r"[\w.-]+\.htm", fn):
                raise ValueError(a)
            base = f"https://www.sec.gov/Archives/edgar/data/{cik}/{a.replace('-','')}/"
            raw = get(cache, a + ".html", base + fn, online)
            if len(raw) < 1000 or b"8-K" not in raw:
                raise ValueError(f"Missing 8-K document {a}")
            timestamp = datetime.fromisoformat(f["acceptanceDateTime"][i].replace("Z", "+00:00"))
            if timestamp.tzinfo is None:
                raise ValueError("Missing SEC time zone")
            row = dict(
                id=a,
                ticker=ticker,
                at=timestamp.astimezone(NY).isoformat(timespec="seconds"),
                filed=day,
                items=f["items"][i],
                url=base + fn,
                sha256=sha(raw),
                topic=label["topic"],
                title=label["summary"],
            )
            if label["additional"] != "-":
                row["additional"] = label["additional"]
            if label["topic"] == "earnings" and (
                bool(set(row["items"].split(",")) - {"2.02", "9.01"}) != ("additional" in row)
            ):
                raise ValueError(f"Check additional disclosure subjects for {a}")
            if label["episode"] != "-":
                row["episode"] = label["episode"]
            if label["topic"] == "deliveries":
                # Form item 2.02 alone cannot distinguish production from earnings.
                links = {
                    x for x in re.findall('href="([\\w.-]+\\.htm)"', raw.decode()) if "99" in x
                }
                if ticker != "TSLA" or len(links) != 1:
                    raise ValueError(a)
                row["supplement"] = base + links.pop()
                exhibit = get(cache, a + ".ex", row["supplement"], online)
                if b"deliveries" not in exhibit.lower() or b"production" not in exhibit.lower():
                    raise ValueError(a)
                row["supplementSha256"] = sha(exhibit)
            yield row
    if pending:
        raise ValueError(f"Missing filings {sorted(pending)}")


def calculate(at, days, closes, symbols):
    instant = datetime.fromisoformat(at)
    if instant.tzinfo is None:
        raise ValueError("Missing SEC time zone")
    local = instant.astimezone(NY)
    i = bisect_left(days, local.date())
    if i == 0:
        raise ValueError("Missing prior close")
    if i >= len(days):
        return {"base": None, "windows": {}}
    # Begin at the last close before the first FULL regular session. An
    # intraday announcement can already have affected that day's close.
    if days[i] != local.date() or local.time() < clock(9, 30):
        i -= 1
    start = days[i]
    windows = {}
    for n in WINDOWS:
        if i + n >= len(days):
            continue
        end = days[i + n]
        values = []
        for ticker in symbols:
            p = [closes[d][ticker] for d in days[i : i + n + 1]]
            if not all(math.isfinite(x) and x > 0 for x in p) or any(
                abs(y / x - 1) > 0.6 for x, y in zip(p, p[1:])
            ):
                raise ValueError(f"Missing {ticker} close")
            values.append(round(100 * (p[-1] / p[0] - 1), 8))
        windows[str(n)] = {"end": end.isoformat(), "moves": values}
    return {"base": start.isoformat(), "windows": windows}


PANELS = ROOT / "frontend/src/pages/assistant/panels"
VINTAGE = json.loads((HERE / "price-vintage.json").read_text())


def extended(prices, rows, symbols, n):
    """Store derived moves, never raw OHLCV. No interpolation across gaps."""
    data = prices[symbols]
    invalid = data.isna()
    jumps = data.pct_change(fill_method=None).abs().gt(0.60)
    result = {}
    for r in rows:
        start = r["base"]
        window = r["windows"].get(str(n))
        if not window or start in result:
            continue
        end = window["end"]
        panel = data.loc[start:end]
        if len(panel) != n + 1:
            raise ValueError("Price calendar drift")
        unusable = invalid.loc[start:end].any() | jumps.loc[start:end].iloc[1:].any()
        changes = panel.iloc[-1] / panel.iloc[0] - 1
        result[start] = [
            None if miss else round(1e8 * x) for miss, x in zip(unusable, changes, strict=True)
        ]
    return {"horizon": n, "vintage": VINTAGE["currentVersionNumber"], "moves": result}


def build(cache, price_file, online):
    sys.path.insert(0, str(ROOT / "backend/python-service"))
    from open_market import read_prices, ALIASES

    if sha(price_file.read_bytes()) != VINTAGE["sha256"]:
        raise ValueError("Unexpected price archive")
    frames, _ = read_prices(price_file, VINTAGE, date.fromisoformat(VINTAGE["through"]))
    prices = frames["Close"].loc["2022-08-01":]
    if any(x in prices or y not in prices for x, y in ALIASES.items()):
        raise ValueError("Review ticker remapping")
    rows = list(disclosures(cache, online))
    closes = {d.date(): c for d, c in prices[SYMBOLS].to_dict("index").items()}
    days = sorted(closes)
    if len(rows) != 168:
        raise ValueError("Unexpected SEC vintage")
    for r in rows:
        r.update(calculate(r["at"], days, closes, SYMBOLS))
    others = sorted(set(prices.columns) - set(SYMBOLS))
    panels = {PANELS / f"returns{n}.json": extended(prices, rows, others, n) for n in WINDOWS}
    catalog = {
        "filingCutoff": CUTOFF,
        "lastClose": days[-1].isoformat(),
        "priceSha256": VINTAGE["sha256"],
        "version": VINTAGE["currentVersionNumber"],
        "symbols": SYMBOLS,
        "otherSymbols": others,
        "aliases": ALIASES,
        "events": sorted(rows, key=lambda r: (r["at"], r["id"]), reverse=True),
    }
    return catalog, panels


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument(
        "--fetch", action="store_true", help="Download missing SEC files into the specified cache"
    )
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    catalog, panels = build(args.cache, args.archive, args.fetch)
    for output, result in {OUTPUT: catalog, **panels}.items():
        raw = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
        if args.check:
            if output.read_text() != raw:
                raise ValueError(f"Snapshot drift at {output.name}")
        else:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(raw)
    print(
        "8-K records",
        len(catalog["events"]),
        "windows",
        sum(len(x["windows"]) for x in catalog["events"]),
    )
