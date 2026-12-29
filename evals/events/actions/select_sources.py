"""Rebuild the EDGAR screen from cached search results. This never opens a filing."""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LIMITS = {
    "plural": 20, "other": 24, "unclear": 24,
    "withdrawal": 10, "reinstatement": 7, "pause": 8, "lower": 7,
    "denial": 19, "contingent": 12, "higher": 8, "payout": 8,
}
NOTICE = {"plural", "other", "unclear"}


def read(path):
    return json.loads(path.read_bytes())


def excluded():
    # Includes five issuers from the initial exhibit screen that did not
    # reach either the six-company comparison or the 36 development examples.
    ciks = {1750, 1030192, 1590895, 1660334, 1822462}
    ciks.update(x["cik"] for x in read(HERE.parent / "subjects/manifest.json")["candidates"])
    for path, key in [
        (ROOT / "backend/events/risk/catalog.json", "events"),
        (HERE.parent / "terms/fresh.json", "sources"),
        (HERE.parent / "similarity/review.json", "sources"),
        (HERE.parent / "exhibits/panel.json", "sources"),
    ]:
        ciks.update(int(row["url"].split("/")[6]) for row in read(path)[key])
    for name in ("terms/notes", "terms/exclusions", "terms/archive-exclusions",
                 "similarity/notes", "similarity/excluded", "subjects/development"):
        ciks.update(int(row["url"].split("/")[6]) for row in read(HERE.parent / (name + ".json")))
    return ciks


def candidate(hit, query):
    meta = hit["_source"]
    form, kind = meta["form"], meta["file_type"]
    if (len(meta["ciks"]) != 1 or form not in ("8-K", "8-K/A") or
            kind not in (form, "EX-99.1") or (int(meta["sequence"]) == 1) != (kind == form)):
        return
    key, sep, file = hit["_id"].partition(":")
    if not (sep and key == meta["adsh"] and re.fullmatch(r"[0-9]{10}-[0-9]{2}-[0-9]{6}", key)
            and re.fullmatch(r"[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.html?", file)
            and query["start"] <= meta["file_date"] <= query["end"]):
        return
    items = sorted(meta.get("items", []))
    if query["group"] in NOTICE and (form != "8-K" or kind != form or
                                     set(items) - {"9.01"} not in ({"7.01"}, {"8.01"})):
        return
    return dict(id=key, cik=int(meta["ciks"][0]), filed=meta["file_date"], form=form, kind=kind,
                document=file, items=",".join(items), query=query["key"])


def select(cache, queries, online=False):
    if online:
        import sys
        sys.path.insert(0, str(HERE.parent / "subjects"))
        from extract import prior
    used = excluded()
    panels = {}
    for group, limit in LIMITS.items():
        queues = []
        for q in queries:
            if q["group"] != group or q["status"] != 200:
                continue
            if not re.fullmatch("[a-z0-9]+", q["key"]):
                raise ValueError("Invalid query key")
            path = cache / ("q" + q["key"] + ".json")
            if online:
                args = {"q": '"' + q["phrase"] + '"', "forms": "8-K", "dateRange": "custom",
                        "startdt": q["start"], "enddt": q["end"], "from": 0}
                prior.cached(path, "https://efts.sec.gov/LATEST/search-index?" + urlencode(args), True)
            hits = read(path)["hits"]["hits"]
            if len(hits) != q["hits"]:
                raise ValueError("Search index changed. Use the locked manifest.")
            rows = (candidate(hit, q) for hit in hits)
            queues.append(sorted((r for r in rows if r),
                                 key=lambda r: (r["filed"], r["id"], r["cik"], r["kind"] != "EX-99.1"),
                                 reverse=True))
        selection = []
        while len(selection) < limit:
            start = len(selection)
            for queue in queues:
                pick = next((x for x in queue if x["cik"] not in used), None)
                if pick:
                    selection.append(pick)
                    used.add(pick["cik"])
                if len(selection) == limit:
                    break
            if len(selection) == start:
                break
        panels[group] = selection
    return panels


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--create", action="store_true", help="Only if no manifest has yet been reserved")
    args = parser.parse_args()
    data = select(args.cache, read(HERE / "queries.json"), args.online)
    target = HERE / "manifest.json"
    if args.create:
        with target.open("x") as output:
            json.dump(data, output, indent=2)
            output.write("\n")
    elif data != read(target):
        raise ValueError("Different index results. The original reservation stands.")
    print(len(excluded()), "previous CIKs excluded.", {k: len(v) for k, v in data.items()})
