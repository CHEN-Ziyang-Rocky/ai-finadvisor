"""A separate test of the revised wording aid after the first candidate failed."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urlencode

from replication import reserved
from select_sources import HERE, read, candidate
from source_text import prior, fragment, code
from verify import links, filing_index

SIZES = {"refusal": 23, "prospect": 23, "commence": 10, "ongoing": 8, "withdraw": 12,
         "resume": 8, "change": 14, "declare": 14, "context": 16}


def earlier():
    return reserved() | {r["cik"] for rows in read(HERE / "replication.json")["panels"].values() for r in rows}


def select(cache, queries, online=False):
    used = earlier()
    sources = {}
    for group, limit in SIZES.items():
        queues = []
        for q in queries:
            if q["group"] != group or q["status"] != 200:
                continue
            if not re.fullmatch("w[a-z0-9]+", q["key"]):
                raise ValueError("Invalid search key")
            path = cache / ("q" + q["key"] + ".json")
            if online:
                params = {"q": '"' + q["phrase"] + '"', "forms": "8-K", "dateRange": "custom",
                          "startdt": q["start"], "enddt": q["end"], "from": 0}
                prior.cached(path, "https://efts.sec.gov/LATEST/search-index?" + urlencode(params), True)
            hits = read(path)["hits"]["hits"]
            if len(hits) != q["hits"]:
                raise ValueError("The EDGAR search changed. Keep the original manifest.")
            rows = (candidate(hit, q) for hit in hits)
            queues.append(sorted((r for r in rows if r),
                                 key=lambda r: (r["filed"], r["id"], r["cik"], r["kind"] != "EX-99.1"),
                                 reverse=True))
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
        sources[group] = selection
    return sources


def verify(cache, online=False):
    data = read(HERE / "confirmation.json")
    queries = {q["key"]: q for q in data["queries"]}
    used = earlier()
    if len(used) != 388:
        raise ValueError("Unexpected issuer pool")
    records = []
    for group, rows in data["panels"].items():
        if len(rows) != SIZES[group]:
            raise ValueError("Inconsistent reservation")
        for row in rows:
            q = queries[row["query"]]
            if q["group"] != group or row["cik"] in used or q["status"] != 200:
                raise ValueError("Repeated or ineligible search result")
            used.add(row["cik"])
            key = row["id"]
            path, index_path = links(row)
            root = "https://www.sec.gov"
            index = prior.cached(cache / (key + ".index.html"), root + index_path, online)
            name = filing_index(row, index)
            raw = prior.cached(cache / (key + ".html"), root + path, online)
            if len(raw) < 500 or b"<html" not in raw[:3000].lower():
                raise ValueError(f"Incomplete filing {key}")
            meta = dict(code=code(row), panel="confirm", id=key, company=name, url=root + path,
                        index=root + index_path, bodySha256=prior.body_hash(raw))
            try:
                text = fragment(row, raw, q, "action")
            except ValueError as exc:
                if str(exc) != "Phrase unavailable":
                    raise
                meta["unavailable"] = str(exc)
                text = ""
            if text:
                meta.update(words=len(text.split()), excerptSha256=hashlib.sha256(text.encode()).hexdigest())
            records.append(dict(source=meta, text=text))
    if len({r["source"]["code"] for r in records}) != sum(SIZES.values()):
        raise ValueError("Unexpected document count")
    return sorted(records, key=lambda r: r["source"]["code"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--online", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--search", action="store_true")
    group.add_argument("--inspect", action="store_true")
    group.add_argument("--record", action="store_true")
    args = parser.parse_args()
    if args.search:
        original = read(HERE / "confirmation.json")
        if select(args.cache, original["queries"], args.online) != original["panels"]:
            raise ValueError("Different EDGAR results. Use the reserved manifest.")
        print("Reconstructed the preselected additional wording panel.")
    else:
        result = verify(args.cache, args.online)
        if args.inspect:
            for entry in result:
                print(entry["source"]["code"], entry["text"] or "Unavailable")
        else:
            subprocess.run(["node", str(HERE / "confirmation.cjs"), "--record" if args.record else "--verify"],
                           input=json.dumps(result), text=True, check=True)
