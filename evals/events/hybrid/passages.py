"""Verify bounded excerpts against filing metadata. Only --online retrieves public bytes."""
import argparse
import hashlib
import json
import re
import sys
import time
from pathlib import Path

from reserve import HERE, PANEL, filing_index, links, prior, read, reserved
from source_text import body, old, sentence

# Some headings have split HTML spans ("I tem"), or the section number and
# official caption without "Item". Never treat any decimal as a section.
HEAD = re.compile(
    r"(?i)(?<![A-Za-z0-9.])(?:i\s*t\s*e\s*m\s*([1-9]\s*\.\s*\d\d)(?!\d)|"
    r"((?:7\.01(?=\.?\s+regulation\s+fd)|8\.01(?=\.?\s+other\s+events)|"
    r"2\.02(?=\.?\s+results\s+of\s+operations)|9\.01(?=\.?\s+financial\s+statements)))"
    r"|\bsignatures?\b)"
)
CAPTION = {"7.01": r"regulation fd", "8.01": r"other events",
           "2.02": r"results of operations"}


def normalized(raw):
    return body(raw).replace("\u200b", "").replace("\ufeff", "")


def sections(raw, items, limit):
    wanted = sorted(set(items.split(",")) - {"9.01"})
    if not wanted or any(code not in CAPTION for code in wanted):
        raise ValueError("Unexpected section request")
    text = normalized(raw)
    marks = list(HEAD.finditer(text))
    available = {}
    for i, mark in enumerate(marks):
        tag = re.sub(r"\s+", "", mark[1] or mark[2] or "")
        if not tag:
            if available:
                break
            continue
        if tag not in wanted:
            continue
        bound = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        rest = text[mark.end():bound].strip(" .:–—-")
        # Exclude cross references and empty table-of-contents entries.
        if not re.match(CAPTION[tag], rest, re.I) or len(rest.split()) < 6:
            continue
        if len(rest) > len(available.get(tag, "")):
            available[tag] = rest
    if set(available) != set(wanted):
        raise ValueError("Unavailable section")
    return " ".join(" ".join(("Item " + t + " " + available[t]).split()[:limit]) for t in wanted)


def excerpt(r, q, panel, raw):
    if panel == "scope":
        return sections(raw, r["items"], 84), False
    if panel == "wording":
        return sentence(raw, q["phrase"]), False
    if panel != "subject":
        raise ValueError("Unknown panel")
    try:
        return old.fragment(raw, r["items"]), False
    except ValueError as exc:
        if str(exc) not in ("Missing item heading", "Empty section"):
            raise
        return sections(raw, r["items"], 120), True


def fingerprint(text):
    return hashlib.sha256(text.encode()).hexdigest()


def source(cache, r, q, panel, online=False):
    key = r["id"]
    path, index_path = links(r)
    root = "https://www.sec.gov"
    index = prior.cached(cache / (key + ".index.html"), root + index_path, online)
    company = filing_index(r, index)
    f = cache / (key + ".html")
    if online and not f.exists():
        time.sleep(0.8)
        raw = prior.fetch(root + path, limit=8_000_000)
        if b"</html>" not in raw[-4096:].lower():
            raise ValueError("Incomplete HTML")
        f.parent.mkdir(parents=True, exist_ok=True)
        with f.open("xb") as stream:
            stream.write(raw)
    raw = f.read_bytes()
    if not 500 <= len(raw) <= 8_000_000 or b"<html" not in raw[:3000].lower():
        raise ValueError("Invalid HTML")
    meta = dict(id=key, code=fingerprint("hybrid-reading-v1|" + key)[:12], company=company,
                panel=panel, filed=r["filed"], kind=r["kind"], url=root+path,
                index=root+index_path, bodySha256=prior.body_hash(raw))
    try:
        text, fallback = excerpt(r, q, panel, raw)
    except ValueError as exc:
        if str(exc) not in ("Unavailable section", "Phrase unavailable"):
            raise
        return {"source": dict(**meta, unavailable=str(exc)), "text": ""}
    if not text or len(text) > 5000:
        raise ValueError("Invalid passage")
    return {"source": dict(**meta, words=len(text.split()), excerptSha256=fingerprint(text),
                           fallback=fallback), "text": text}


def collect(cache, online=False, previous=False):
    if previous:
        folder = HERE.parent / "actions"
        for name in ("manifest", "replication", "confirmation"):
            data = read(folder / (name + ".json"))
            queries = {q["key"]: q for q in (read(folder / "queries.json") if name == "manifest" else data["queries"])}
            groups = data if name == "manifest" else data["panels"]
            panel = "wording" if name == "confirmation" else "subject"
            for group, rows in groups.items():
                if name == "manifest" and group not in ("plural", "other", "unclear"):
                    continue
                for r in rows:
                    yield source(cache, r, queries[r["query"]], panel, online)
    else:
        for r, q, panel in reserved():
            yield source(cache, r, q, panel, online)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--online", action="store_true")
    p.add_argument("--previous", action="store_true", help="Reuse the older A, C and D public files")
    p.add_argument("--blind", choices=set(PANEL.values()), help="Show only shuffled passages and opaque keys")
    args = p.parse_args()
    rows = sorted(collect(args.cache, args.online, args.previous), key=lambda x: x["source"]["code"])
    if args.blind:
        for row in rows:
            if row["source"]["panel"] == args.blind:
                print(row["source"]["code"], row["text"] or "(section missing)")
    else:
        print(json.dumps(rows))


if __name__ == "__main__":
    main()
