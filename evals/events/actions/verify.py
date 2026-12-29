"""Check the SEC filing index, selected document, and exact local input. No LLM."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

from select_sources import HERE, LIMITS, NOTICE, excluded, read
from source_text import body, code, fragment, prior


def links(row):
    cik, key, name = row["cik"], row["id"], row["document"]
    if (type(cik) is not int or not 0 < cik < 10**10 or
            not re.fullmatch(r"[0-9]{10}-[0-9]{2}-[0-9]{6}", key) or
            not re.fullmatch(r"[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.html?", name) or
            row["form"] not in ("8-K", "8-K/A") or row["kind"] not in (row["form"], "EX-99.1")):
        raise ValueError("Invalid filing metadata")
    path = f"/Archives/edgar/data/{cik}/{key.replace('-', '')}/"
    return path + name, path + key + "-index.htm"


def filing_index(row, index):
    path, _ = links(row)
    text = body(index)
    if (f"Form {row['form']} -" not in text or f"Accession No. {row['id']}" not in text or
            f"Filing Date {row['filed']} " not in text):
        raise ValueError("Filing header mismatch")
    names = re.findall(rb'(?is)<span\s+class="companyName"[^>]*>(.+?)</span>', index)
    registrants = [body(n).split(" (Filer)")[0] for n in names
                   if re.search(rf"\(Filer\)\s*CIK\s*:\s*0*{row['cik']}\b", body(n))]
    if len(registrants) != 1 or not 1 <= len(registrants[0]) <= 160:
        raise ValueError("Filing company mismatch")
    docs = []
    for tr in re.findall(rb"(?is)<tr\b[^>]*>(.*?)</tr>", index):
        cells = re.findall(rb"(?is)<td\b[^>]*>(.*?)</td>", tr)
        if len(cells) != 5:
            continue
        refs = re.findall(rb'(?i)href="([^"]+)"', cells[2])
        if len(refs) != 1:
            continue
        href = refs[0].decode()
        if href in (path, "/ix?doc=" + path, "/ixviewer/doc/action?doc=" + path):
            docs.append((body(cells[0]), body(cells[3])))
    if (len(docs) != 1 or docs[0][1] != row["kind"] or
            (docs[0][0] == "1") != (row["form"] == row["kind"])):
        raise ValueError("Document does not match SEC index entry")
    return registrants[0]


def verify(cache, online=False, repeat=False):
    if repeat:
        import replication
        data = read(HERE / "replication.json")
        manifest, search = data["panels"], data["queries"]
        used, limits = replication.reserved(), replication.LIMITS
    else:
        manifest, search = read(HERE / "manifest.json"), read(HERE / "queries.json")
        used, limits = excluded(), LIMITS
    queries = {q["key"]: q for q in search}
    entries = []
    for group, rows in manifest.items():
        if len(rows) != limits[group]:
            raise ValueError("Changed reservation")
        panel = "repeat" if repeat else ("notice" if group in NOTICE else "action")
        for row in rows:
            q = queries[row["query"]]
            if q["group"] != group or row["cik"] in used or q["status"] != 200:
                raise ValueError("Repeated or ineligible company")
            used.add(row["cik"])
            key = row["id"]
            path, index_path = links(row)
            root = "https://www.sec.gov"
            index = prior.cached(cache / (key + ".index.html"), root + index_path, online)
            name = filing_index(row, index)
            raw = prior.cached(cache / (key + ".html"), root + path, online)
            if len(raw) < 500 or b"<html" not in raw[:3000].lower():
                raise ValueError(f"Incomplete filing {key}")
            meta = dict(code=code(row), panel=panel, id=key, company=name, url=root + path,
                        index=root + index_path, bodySha256=prior.body_hash(raw))
            try:
                text = fragment(row, raw, q, "notice" if repeat else panel)
            except ValueError as exc:
                if str(exc) not in ("Phrase unavailable", "Missing item heading", "Empty section"):
                    raise
                meta["unavailable"] = str(exc)
                text = ""
            if text:
                meta.update(words=len(text.split()), excerptSha256=hashlib.sha256(text.encode()).hexdigest())
            entries.append((meta, text))
    if len({row["code"] for row, _ in entries}) != sum(limits.values()):
        raise ValueError("Missing or duplicate entries")
    return sorted(entries, key=lambda pair: pair[0]["code"])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--online", action="store_true")
    p.add_argument("--panel", choices=("notice", "action", "repeat"), help="Show shuffled unlabeled public excerpts")
    p.add_argument("--record", action="store_true", help="Write a new recording once after labeling")
    p.add_argument("--previous", type=Path, help="Directory with the 35 earlier issuers")
    args = p.parse_args()
    entries = verify(args.cache, args.online, args.panel == "repeat")
    if args.panel:
        for row, text in entries:
            if row["panel"] == args.panel:
                print(row["code"], text or "Unavailable")
        return
    if not args.previous:
        p.error("The previous source directory is required to reproduce the original check")
    entries.extend(verify(args.cache, args.online, True))
    from source_text import old
    old_rows = old.extract(args.previous, args.online)
    payload = {"inputs": [{"source": row, "text": text} for row, text in entries],
               "old": [{"id": row["id"], "text": text} for row, text in old_rows]}
    subprocess.run(["node", str(HERE / "record.cjs"), "--record" if args.record else "--check"],
                   input=json.dumps(payload), text=True, check=True)


if __name__ == "__main__":
    main()
