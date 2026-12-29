"""Second SEC subject panel. Select from search metadata only."""
import argparse
import re
from pathlib import Path
from urllib.parse import urlencode

from select_sources import HERE, candidate, excluded, read

LIMITS = {"pointer": 64, "review": 32}


def reserved():
    return excluded() | {row["cik"] for rows in read(HERE / "manifest.json").values() for row in rows}


def select(cache, queries, online=False):
    used = reserved()
    panels = {}
    for group, limit in LIMITS.items():
        queues = []
        for q in queries:
            if q["group"] != group or q["status"] != 200:
                continue
            if not re.fullmatch("fresh[a-z0-9]+", q["key"]):
                raise ValueError("Unexpected search key")
            path = cache / ("q" + q["key"] + ".json")
            if online:
                from source_text import prior
                params = {"q": '"' + q["phrase"] + '"', "forms": "8-K", "dateRange": "custom",
                          "startdt": q["start"], "enddt": q["end"], "from": 0}
                prior.cached(path, "https://efts.sec.gov/LATEST/search-index?" + urlencode(params), True)
            hits = read(path)["hits"]["hits"]
            if len(hits) != q["hits"]:
                raise ValueError("Index drift. Use the reserved filing list.")
            # Apply the original Item 7.01/8.01 filter to both retrieval routes.
            rows = (candidate(hit, dict(q, group="unclear")) for hit in hits)
            queues.append(sorted((r for r in rows if r),
                                 key=lambda r: (r["filed"], r["id"], r["cik"]), reverse=True))
        selection = []
        while len(selection) < limit:
            start = len(selection)
            for queue in queues:
                pick = next((r for r in queue if r["cik"] not in used), None)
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
    args = parser.parse_args()
    original = read(HERE / "replication.json")
    panels = select(args.cache, original["queries"], args.online)
    if panels != original["panels"]:
        raise ValueError("Different search results. The original reservation stands.")
    print(len(reserved()), "previous CIKs excluded.", {k: len(v) for k, v in panels.items()})
