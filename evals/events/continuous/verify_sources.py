"""Verify the original public SEC documents, independently from the recorded model labels."""

import argparse
import hashlib
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/events"))
from collect import CIKS, fetch, body_hash

EDITIONS = ROOT / "backend/events/tracking/editions.json"


def sources(full=False):
    pairs = json.loads(Path(__file__).with_name("pairs.json").read_text())
    ids = {x["id"] for x in pairs} | {p["id"] for x in pairs for p in x["pairs"]}
    catalog = json.loads((ROOT / "backend/events/risk/catalog.json").read_text())
    by_id = {r["id"]: r for r in catalog["events"]}
    for key in sorted(by_id if full else ids):
        r = by_id[key]
        if not re.fullmatch(r"\d{10}-\d{2}-\d{6}", key):
            raise ValueError("Unknown accession")
        root = f"https://www.sec.gov/Archives/edgar/data/{CIKS[r['ticker']]}/{key.replace('-','')}/"
        for name, digest, suffix in (
            ("url", "sha256", ".html"),
            ("supplement", "supplementSha256", ".ex"),
        ):
            if name == "supplement" and r["topic"] != "deliveries":
                continue
            url = r[name]
            if not url.startswith(root) or not re.fullmatch(
                r"[\w.-]+\.htm", url[len(root) :], re.ASCII
            ):
                raise ValueError(f"Invalid SEC document location {key}")
            yield key + suffix, url, r[digest]


def verify(cache, online=False, full=False, freeze=False):
    primary = exhibits = rotated = 0
    editions = {} if freeze else json.loads(EDITIONS.read_text())
    for name, url, digest in sources(full or freeze):
        path = cache / name
        if not path.exists() and online:
            time.sleep(0.65)
            raw = fetch(url)
        else:
            raw = path.read_bytes()
        exact = hashlib.sha256(raw).hexdigest() == digest
        body = body_hash(raw)
        if freeze:
            if not exact:
                raise ValueError(f"Original bytes required to calibrate {name}")
            editions[name] = body
        elif editions.get(name) != body:
            raise ValueError(f"Source changed. Inspect {name} before rerunning.")
        if not exact:
            rotated += 1
        if name.endswith(".ex"):
            if b"production" not in raw.lower() or b"deliveries" not in raw.lower():
                raise ValueError(name)
            exhibits += 1
        else:
            if b"8-K" not in raw or len(raw) < 1000:
                raise ValueError(name)
            primary += 1
        if not path.exists():
            path.write_bytes(raw)
    if freeze:
        EDITIONS.write_text(json.dumps(editions, indent=2, sort_keys=True) + "\n")
    return primary, exhibits, rotated


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--all", action="store_true", help="Also verify sources outside the comparison test"
    )
    group.add_argument(
        "--freeze",
        action="store_true",
        help="Create filing fingerprints from exact archived originals only",
    )
    parser.add_argument(
        "--fetch", action="store_true", help="Download missing SEC sources, without redirects"
    )
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    n, extra, rotated = verify(args.cache, args.fetch, args.all, args.freeze)
    print(f"{n} original 8-Ks and {extra} exhibits verified. Footer-only differences: {rotated}.")
