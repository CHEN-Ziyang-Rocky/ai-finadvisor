"""Compare locally captured NHTSA vehicle API responses with one dated official daily file."""
import argparse
from datetime import datetime
from email.utils import parsedate_to_datetime
import hashlib
import json
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend" / "events"))
from collect import recalls
from recall_archive import ARCHIVE, parse_archive


def compare(folder, checked):
    header = (folder / "daily-info.txt").read_text().splitlines()
    date = next(line.split(":", 1)[1] for line in header if line.lower().startswith("last-modified:"))
    published = parsedate_to_datetime(date.strip())
    if checked.tzinfo is None:
        raise ValueError("Include the time zone of the capture")
    archive = folder / "daily.zip"
    data = parse_archive(archive, published, checked, time.monotonic() + 30)
    out = {
        "capturedAt": checked.isoformat(),
        "publishedAt": published.isoformat(),
        "url": ARCHIVE,
        "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "models": {},
    }
    for key, dates in sorted(data["byModel"].items()):
        api = (folder / f"api-{key}.json").read_bytes()
        recalls(api, checked, key)  # Same vehicle identity and record checks as the live worker.
        observed = {}
        for r in json.loads(api)["results"]:
            day = datetime.strptime(r["ReportReceivedDate"], "%d/%m/%Y").date().isoformat()
            if observed.setdefault(r["NHTSACampaignNumber"], day) != day:
                raise ValueError("Conflicting live dates")
        rows = [
            {"id": k, "apiDate": observed.get(k), "fileDate": dates.get(k)}
            for k in sorted(observed.keys() | dates.keys())
        ]
        out["models"][key] = {
            "url": f"https://api.nhtsa.gov/recalls/recallsByVehicle?make=TESLA&model=MODEL%20{key}&modelYear={checked.year}",
            "sha256": hashlib.sha256(api).hexdigest(),
            "campaigns": rows,
        }
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--at", required=True, type=datetime.fromisoformat)
    args = parser.parse_args()
    print(json.dumps(compare(args.folder, args.at), indent=2))
