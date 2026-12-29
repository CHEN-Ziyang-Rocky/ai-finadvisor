"""Locked input definitions. No learned labels, company overrides or retrieval scores."""
import hashlib
import importlib.util
import re
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("prior_fragments", HERE.parent / "subjects/extract.py")
old = importlib.util.module_from_spec(spec)
spec.loader.exec_module(old)
body, prior = old.base.body, old.prior

# End a sentence at punctuation plus whitespace. Do not break on abbreviations
# embedded in disclosure dates, titles, company names, percents or decimals.
END = re.compile(r"""[.!?](?:["”']{0,2})\s+""")
ABBR = re.compile(r"""(?:\b(?:inc|ltd|corp|co|mr|ms|dr|llc|no|jr|sr|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)|(?:\b[A-Z]\.)+[a-z])\.$""", re.I)


def sentence(raw, phrase):
    text = unicodedata.normalize("NFKC", body(raw)).replace("\u200b", "").replace("\ufeff", "")
    words = re.findall(r"\w+", phrase)
    if not words:
        raise ValueError("Empty phrase")
    found = re.search(r"\b" + r"[\W_]+".join(map(re.escape, words)) + r"\b", text, re.I)
    if not found:
        raise ValueError("Phrase unavailable")
    start, end = 0, len(text)
    for mark in END.finditer(text):
        if ABBR.search(text[max(0, mark.start() - 12):mark.start() + 1]):
            continue
        if mark.end() <= found.start():
            start = mark.end()
        elif mark.start() >= found.end():
            end = mark.end()
            break
    first = list(re.finditer(r"\S+", text[start:found.start()]))
    last = list(re.finditer(r"\S+", text[found.end():end]))
    if len(first) > 45:
        start += first[-45].start()
    if len(last) > 60:
        end = found.end() + last[59].end()
    return " ".join(text[start:end].split())


def fragment(row, raw, query, panel):
    if panel == "notice":
        return old.fragment(raw, row["items"])
    if panel == "action":
        return sentence(raw, query["phrase"])
    raise ValueError("Unexpected panel")


def code(row):
    return hashlib.sha256(("finadvisor-actions-v1|" + row["id"]).encode()).hexdigest()[:12]
