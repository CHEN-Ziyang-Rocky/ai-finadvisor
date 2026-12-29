"""Compare the two locked checks on real text locally. No provider or raw text export."""
import argparse
import json
import re
import subprocess
from pathlib import Path

from extract import HERE, base, check_development, extract, prior


def registrant(raw):
    # Names and tickers can change after the filing. Prefer the historical cover.
    match = re.search(rb'(?is)<ix:nonnumeric\b[^>]*name="dei:EntityRegistrantName"[^>]*>(.*?)</ix:nonnumeric>', raw)
    if match:
        return base.body(match[1])
    # Anchor this fallback to the cover date. Earlier SEC address and statute
    # numbers may be four digits as well.
    name = re.search(r"\b[A-Za-z]+ \d{1,2}, (?:19|20)\d{2}\s+([^():]{1,95}?)\s+\(Exact name of registrant",
                     base.body(raw)[:1000], re.I)
    if not name:
        raise ValueError("Check historical filing name")
    return name[1]


def check(cache, development, online=False, record=False):
    check_development(development, online)
    pairs = extract(cache, online)
    inputs = []
    judgments = prior.read(HERE / "judgments.json")
    if len(judgments) != len(pairs):
        raise ValueError("Missing data")
    for (row, text), label in zip(pairs, judgments):
        if row != label["source"] or len(text.split()) != label["words"]:
            raise ValueError(f"Changed source or extraction for {row['id']}")
        cover = registrant((cache / (row["id"] + ".html")).read_bytes())
        inputs.append({"id": row["id"], "name": cover, "title": text})
    subprocess.run(["node", str(HERE / "record.cjs"), "--record" if record else "--check"],
                   check=True, input=json.dumps(inputs), text=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("development", type=Path)
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--record", action="store_true")
    check(**vars(parser.parse_args()))
