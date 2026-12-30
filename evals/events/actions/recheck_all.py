"""Replay all four panels and their source decisions. No AI calls."""
import argparse
import subprocess
import sys
from pathlib import Path

from confirmation import earlier
from verify import HERE, filing_index, links, prior, read


def cache_large_exhibits(cache):
    """The previous SEC reader caps bodies at 5 MB. Honor its limit except
    for verified 99.1 exhibits from this frozen set with a larger declared size.
    SEC can insert a short footer. Full normalized digests are checked on replay.
    """
    import re
    import time
    rows = read(HERE / "confirmation.json")["panels"]
    for row in (r for group in rows.values() for r in group):
        if row["kind"] != "EX-99.1":
            continue
        key = row["id"]
        path = cache / (key + ".html")
        if path.exists():
            continue
        url, listing = links(row)
        root = "https://www.sec.gov"
        index = prior.cached(cache / (key + ".index.html"), root + listing, True)
        filing_index(row, index)
        sizes = []
        for tr in re.findall(rb"(?is)<tr\b[^>]*>(.*?)</tr>", index):
            if url.encode() not in tr:
                continue
            cells = re.findall(rb"(?is)<td\b[^>]*>(.*?)</td>", tr)
            if len(cells) == 5 and cells[-1].strip().isdigit():
                sizes.append(int(cells[-1]))
        if len(sizes) != 1 or sizes[0] <= 5_000_000:
            continue
        if sizes[0] > 8_000_000:
            raise ValueError("Unexpectedly large document")
        time.sleep(0.8)
        data = prior.fetch(root + url, limit=8_000_000)
        if abs(len(data)-sizes[0]) > 2048 or b"</html>" not in data[-4096:].lower():
            raise ValueError("Check SEC exhibit size or incomplete body")
        with path.open("xb") as out:
            out.write(data)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path, help="SEC document directory for the 371 new filings")
    p.add_argument("previous", type=Path, help="SEC document directory for the earlier 35 filings")
    p.add_argument("catalog", type=Path, help="Directory containing the Alphabet 8-Ks")
    p.add_argument("--online", action="store_true", help="Fetch missing official documents only")
    args = p.parse_args()
    if len(earlier()) != 388:
        raise ValueError("Unexpected number of previous filers")
    if args.online:
        cache_large_exhibits(args.cache)
    for script, params in [
        ("verify.py", [args.cache, "--previous", args.previous]),
        ("confirmation.py", [args.cache]),
        ("distributions.py", [args.catalog]),
    ]:
        cmd = [sys.executable, "-B", HERE / script, *params]
        subprocess.run(cmd + (["--online"] if args.online else []), check=True)
    for script in ["run.cjs", "confirmation.cjs"]:
        subprocess.run(["node", HERE / script, "--check"], check=True, stdout=subprocess.DEVNULL)
    print("Reproduced all four study panels, 35 earlier cases and three dividend notices.")


if __name__ == "__main__":
    main()
