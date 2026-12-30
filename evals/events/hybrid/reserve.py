"""Recreate the selection from EDGAR search metadata without opening filings."""
import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "actions"))
try:
    from confirmation import earlier
    from select_sources import candidate, read
    from source_text import prior
    from verify import filing_index, links
finally:
    sys.path.pop(0)

QUOTAS = {"pointer": 48, "other": 32, "brief": 16,
          "refusal": 30, "future": 30, "change": 36,
          "context": 36, "parallel": 24}
PANEL = {k: "subject" if i < 3 else "wording" if i < 6 else "scope"
         for i, k in enumerate(QUOTAS)}
CODES = {"1.01", "1.02", "2.01", "2.02", "2.03", "5.02", "5.07", "7.01", "8.01"}


def excluded():
    sources = read(HERE.parent / "actions/confirmation.json")["panels"]
    used = earlier() | {r["cik"] for rows in sources.values() for r in rows}
    if len(used) != 516:
        raise ValueError("Check earlier issuer screens")
    return used


def eligible(r, group):
    if not r:
        return False
    if PANEL[group] == "wording":
        return True
    if r["form"] != "8-K" or r["kind"] != "8-K":
        return False
    items = set(r["items"].split(",")) - {"9.01"}
    if PANEL[group] == "subject":
        return items in ({"7.01"}, {"8.01"})
    return (len(items) == 2 and items <= CODES and
            (("2.02" in items and "8.01" in items) if group == "context"
             else ("2.02" in items and "7.01" in items)))


def select(cache, queries, online=False):
    used = excluded()
    result = {}
    if len({q["key"] for q in queries}) != len(queries):
        raise ValueError("Repeated EDGAR query")
    for group, count in QUOTAS.items():
        queues = []
        for q in queries:
            if q["group"] != group or q["status"] != 200:
                continue
            if not re.fullmatch(r"h[a-z0-9]+", q["key"]):
                raise ValueError("Invalid query ID")
            path = cache / ("q" + q["key"] + ".json")
            if online:
                params = {"q": '"' + q["phrase"] + '"', "forms": "8-K", "dateRange": "custom",
                          "startdt": q["start"], "enddt": q["end"], "from": 0}
                prior.cached(path, "https://efts.sec.gov/LATEST/search-index?" + urlencode(params), True)
            hits = read(path)["hits"]["hits"]
            if len(hits) != q["hits"]:
                raise ValueError("EDGAR page changed. Preserve the original manifest.")
            rows = (candidate(hit, q) for hit in hits)
            queues.append(sorted((r for r in rows if eligible(r, group)),
                                 key=lambda r: (r["filed"], r["id"], r["cik"], r["kind"] != "EX-99.1"),
                                 reverse=True))
        selected = []
        while len(selected) < count:
            n = len(selected)
            for queue in queues:
                row = next((r for r in queue if r["cik"] not in used), None)
                if row:
                    selected.append(row)
                    used.add(row["cik"])
                if len(selected) == count:
                    break
            if len(selected) == n:
                break
        result[group] = selected
    return result


def reserved():
    data = read(HERE / "manifest.json")
    queries = {q["key"]: q for q in data["queries"]}
    used = excluded()
    ids = set()
    if set(data["groups"]) != set(QUOTAS):
        raise ValueError("Unexpected group")
    for group, rows in data["groups"].items():
        if len(rows) != QUOTAS[group]:
            raise ValueError("Wrong group size")
        for r in rows:
            q = queries[r["query"]]
            if (q["group"] != group or q["status"] != 200 or not eligible(r, group) or
                    r["cik"] in used or r["id"] in ids or not q["start"] <= r["filed"] <= q["end"]):
                raise ValueError("Ineligible filing")
            links(r)
            used.add(r["cik"])
            ids.add(r["id"])
            yield r, q, PANEL[group]


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--online", action="store_true", help="Fetch missing first pages of EDGAR metadata")
    args = p.parse_args()
    data = read(HERE / "manifest.json")
    if select(args.cache, data["queries"], args.online) != data["groups"]:
        raise ValueError("Selection changed. Inspect archive dates.")
    print("Verified the frozen EDGAR search selection for", len(list(reserved())), "new issuers.")
