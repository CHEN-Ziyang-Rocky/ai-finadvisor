"""Offline builder for a reviewed historical snapshot. No model or network calls."""

from bisect import bisect_left, bisect_right
import csv, hashlib, io, json, math, re, sys, zipfile
from contextlib import ExitStack
from collections import Counter
from datetime import datetime, date, time
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "frontend/src/pages/evaluation/events.json"
# Pin the market series itself so a new monthly ZIP can be used only when all
# 522 dates and daily market returns used from it are unchanged.
MARKET_SERIES = "80c8b32fa9ff8c8f59bad41475d867998eb0b3680cb8c5553beaefbc04485013"
CSV = "1c50c961abe6e20b29a7c1661ede2b717b2269cd94a32c93e9193a0fe5a6974d"
ARCHIVE = "3992fab9908eed57de48ccec0412e7df6075eab89bb4657a251bd76c43394d8e"
WINDOWS = (1, 3, 5, 20)
CLASSES = ("positive", "negative", "mixed", "unclear")


def sha(path):
    with path.open("rb") as f:
        h = hashlib.sha256()
        for b in iter(lambda: f.read(1048576), b""):
            h.update(b)
    return h.hexdigest()


def prices(path, symbols):
    digest = sha(path)
    with ExitStack() as stack:
        if digest == CSV:
            rows = csv.reader(stack.enter_context(path.open()))
            fields, _, tickers, _ = [next(rows) for _ in range(4)]
        elif digest == ARCHIVE:
            archive = stack.enter_context(zipfile.ZipFile(path))
            raw = stack.enter_context(archive.open("SnP_daily_update.csv"))
            rows = csv.reader(stack.enter_context(io.TextIOWrapper(raw, encoding="utf-8-sig")))
            fields, tickers, _ = [next(rows) for _ in range(3)]
        else:
            raise ValueError("Unexpected price vintage")
        idx = {
            t: [i for i, s in enumerate(tickers) if s == t and fields[i] == "Close"] for t in symbols
        }
        if not all(len(x) == 1 for x in idx.values()):
            raise ValueError("Missing or ambiguous ticker")
        result = {}
        for row in rows:
            if not "2024-01-01" <= row[0] < "2026-02-01":
                continue
            day = date.fromisoformat(row[0])
            if day in result:
                raise ValueError("Duplicate trading day")
            # Normalize public archive to the 12 significant digits of open_market.py.
            result[day] = {t: float(format(float(row[col[0]]), ".12g")) for t, col in idx.items()}
    return result


def market(path):
    result = {}
    with zipfile.ZipFile(path) as f:
        if len(f.infolist()) != 1 or f.infolist()[0].file_size > 5_000_000:
            raise ValueError("Unexpected factor archive")
        content = f.read(f.namelist()[0]).decode("utf-8-sig")
    if ",Mkt-RF,SMB,HML,RF" not in content.splitlines():
        raise ValueError("Unexpected factor columns")
    for r in csv.reader(io.StringIO(content)):
        if not r or not re.fullmatch("[0-9]{8}", r[0]) or not "20240101" <= r[0] < "20260201":
            continue
        d = datetime.strptime(r[0], "%Y%m%d").date()
        value = (float(r[1]) + float(r[4])) / 100
        if d in result or not abs(value) < 0.35:
            raise ValueError("Unexpected market row")
        # A Fama-French daily row is quoted in percentage points to two decimals.
        if abs(value - round(value, 8)) > 1e-12:
            raise ValueError("Unexpected factor precision")
        result[d] = value
    raw = json.dumps(
        sorted((k.isoformat(), round(v, 8)) for k, v in result.items()), separators=(",", ":")
    ).encode()
    if hashlib.sha256(raw).hexdigest() != MARKET_SERIES:
        raise ValueError("Study-period market series changed. Review the vintage before rebuilding.")
    return result


def fit_market(x, y):
    """Daily intercept and slope. Require 120 prior sessions and nonconstant market."""
    if len(x) != 120 or len(y) != len(x) or not all(map(math.isfinite, x + y)):
        raise ValueError("Incomplete estimation period")
    mx, my = math.fsum(x) / len(x), math.fsum(y) / len(y)
    xx = math.fsum((v - mx) ** 2 for v in x)
    if xx < 1e-12:
        raise ValueError("Degenerate benchmark")
    beta = math.fsum((v - mx) * (w - my) for v, w in zip(x, y)) / xx
    return my - beta * mx, beta


def reaction(case, closes, factors, *, fit=False):
    stamp = datetime.fromisoformat(case["accepted"].replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Unknown time zone")
    local = stamp.astimezone(ZoneInfo("America/New_York"))
    day = local.date()
    if day not in factors or set(factors) != set(closes):
        raise ValueError("Requires matched calendars and acceptance on a trading day")
    sessions = sorted(factors)
    if local.time() < time(9, 30):
        timing = "Before open"
        i = bisect_left(sessions, day)
    elif local.time() >= time(16):
        timing = "After close"
        i = bisect_right(sessions, day)
    else:
        raise ValueError("Intraday disclosure outside the scope of this study")
    if i < 1 or i + max(WINDOWS) > len(sessions):
        raise ValueError("Incomplete price window")
    ticker = case["ticker"]

    def close(k):
        value = closes[sessions[k]][ticker]
        if not math.isfinite(value) or value <= 0:
            raise ValueError("Missing close")
        return value

    def daily(k):
        return close(k) / close(k - 1) - 1

    meta = dict(
        acceptedET=local.isoformat(timespec="seconds"), base=sessions[i - 1].isoformat(), timing=timing
    )
    if fit:
        if i < 141:
            raise ValueError("Insufficient pre-event history")
        # Session i is t=0. Skip t=-20 through -1 to avoid fitting on the run-up.
        sample = range(i - 140, i - 20)
        alpha, beta = fit_market([factors[sessions[k]] for k in sample], [daily(k) for k in sample])
        meta["fit"] = dict(
            start=sessions[sample[0]].isoformat(),
            end=sessions[sample[-1]].isoformat(),
            alpha=round(alpha * 100, 8),
            beta=round(beta, 8),
        )
    # Validate every intervening close even where endpoint ratios alone would be finite.
    stock_returns = [daily(k) for k in range(i, i + max(WINDOWS))]
    outcomes = {}
    for n in WINDOWS:
        window = sessions[i : i + n]
        stock = close(i + n - 1) / close(i - 1) - 1
        benchmark = math.prod(1 + factors[d] for d in window) - 1
        if not math.isfinite(benchmark):
            raise ValueError("Missing market return")
        result = {
            "end": window[-1].isoformat(),
            "stock": round(stock * 100, 6),
            "market": round(benchmark * 100, 6),
            "spread": round((stock - benchmark) * 100, 6),
        }
        if fit:
            car = math.fsum(stock_returns[j] - alpha - beta * factors[d] for j, d in enumerate(window))
            result["car"] = round(car * 100, 6)
        outcomes[str(n)] = result
    return {**meta, "windows": outcomes}


def score(rows):
    counts = Counter(r["label"] for r in rows)
    f1 = []
    for label in CLASSES:
        predicted = sum(r["tone"] == label for r in rows)
        tp = sum(r["label"] == label == r["tone"] for r in rows)
        f1.append(2 * tp / (counts[label] + predicted) if counts[label] + predicted else 0)
    return dict(
        tone=sum(r["label"] == r["tone"] for r in rows),
        majority=max(counts.values()),
        macroF1=round(sum(f1) / 4, 6),
        facts=sum(sum(x == y for x, y in zip(r["gold"], r["values"])) for r in rows),
        exact=sum(r["gold"] == r["values"] for r in rows),
    )


def snapshot(file):
    return json.loads((HERE / (file + ".json")).read_text())


def align(cases, run, count):
    checksum = hashlib.sha256(
        json.dumps(cases, separators=(",", ":"), ensure_ascii=False).encode()
    ).hexdigest()
    if (
        checksum != run["hash"]
        or run["model"] != "deepseek-flash"
        or len(run["score"]) != len(cases)
        or Counter(c["ticker"] for c in cases)
        != Counter({t: count for t in ("AAPL", "AMZN", "GOOGL", "META", "MSFT", "NVDA", "TSLA")})
    ):
        raise ValueError("Replay mismatch")
    for c, s in zip(cases, run["score"]):
        if (
            c["accession"] != s["accession"]
            or len(s["values"]) != 2
            or len(c["gold"]) != 2
            or s["tone"] not in CLASSES + (None,)
        ):
            raise ValueError("Misaligned records")
        for i, value in enumerate(s["values"]):
            if value is None:
                continue
            tokens = re.findall(r"\d+", c["table"][i + 1].replace(",", ""))
            if type(value) != int or str(value) not in tokens:
                raise ValueError("Unsupported answer")
        yield c, s


def validate_later():
    """Score the frozen reference first. Audit the release's own columns separately."""
    run = snapshot("validation")
    rows = []
    for c, s in align(snapshot("later"), run, 3):
        # Layout review after scoring, independent of the model's numeric output.
        # In these 21 releases TSLA orders five quarters oldest first. GOOGL and
        # AMZN put the prior-year quarter first. Others lead with the latest quarter.
        column = {"TSLA": 4, "AMZN": 1, "GOOGL": 1}.get(c["ticker"], 0)
        fields = [re.findall(r"\d[\d,]*", re.sub(r"\(1\)", "", line)) for line in c["table"][1:]]
        released = [int(field[column].replace(",", "")) for field in fields]
        if len(released) != 2:
            raise ValueError("Audit the missing source rows separately")
        rows.append(
            {k: c[k] for k in ("ticker", "period", "exhibit", "statement", "gold")}
            | dict(accession=c["accession"], values=s["values"], released=released)
        )

    def matches(key):
        return sum(sum(x == y for x, y in zip(r[key], r["values"])) for r in rows)

    return dict(
        measured=run["finished"], statement=matches("gold"), source=matches("released"), rows=rows
    )


def build(price_path, ff_path, *, check=False):
    cases, run, other = snapshot("cases"), snapshot("replay"), snapshot("other")
    symbols = {c["ticker"] for c in cases}
    if len(other) != 44 or len({x["accession"] for x in cases + other}) != 72:
        raise ValueError("Invalid filing cohort")
    daily = prices(price_path, symbols)
    factors = market(ff_path)
    if sum(d.year == 2025 for d in factors) != 250 or set(daily) != set(factors):
        raise ValueError("Unexpected trading calendar")
    results = []
    for c, s in align(cases, run, 4):
        public = {
            k: c[k] for k in ("ticker", "period", "exhibit", "text", "label", "gold", "statement")
        }
        row = {**public, **s, **reaction(c, daily, factors, fit=True)}
        if row["timing"] != "After close":
            raise ValueError("Unexpected earnings time")
        results.append(row)
    others = []
    for c in other:
        public = {k: c[k] for k in ("ticker", "accession", "exhibit", "items", "title", "category")}
        others.append({**public, **reaction(c, daily, factors, fit=True)})
    summary = score(results)
    later = validate_later()
    print(
        "Earnings", summary, "Other filings", len(others), "Later", later["statement"], later["source"]
    )
    data = dict(
        model=run["model"],
        measured=run["finished"],
        results=results,
        summary=summary,
        others=others,
        later=later,
    )
    published = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if check:
        if published != OUT.read_text():
            raise ValueError("Published snapshot differs")
        print("Byte-for-byte match")
    else:
        OUT.write_text(published)


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4) or len(sys.argv) == 4 and sys.argv[-1] != "--check":
        raise SystemExit("build.py STOCK_INPUT FACTOR_ZIP [--check]")
    build(Path(sys.argv[1]), Path(sys.argv[2]), check="--check" in sys.argv)
