"""Dated NHTSA evidence for the two monitored models, separate from current alerts."""

from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import re
from tempfile import TemporaryFile
import time
from urllib.request import Request
from zipfile import ZipFile, ZIP_DEFLATED

ARCHIVE = "https://static.nhtsa.gov/odi/ffdd/rcl/FLAT_RCL_POST_2010.zip"
FILENAME = "FLAT_RCL_POST_2010.txt"
COMPRESSED_LIMIT = 24 * 1024**2
EXPANDED_LIMIT = 420 * 1024**2
LINE_LIMIT = 18000
MIN_ROWS = 200_000
UTC = timezone.utc


def parse_archive(source, published, now, deadline):
    """Stream the tab-separated file without extracting any paths, text or PII."""
    if not published.tzinfo or not timedelta(0) <= now - published < timedelta(hours=48):
        raise ValueError("Undated, future or stale daily file")
    year = str(now.year).encode()
    campaigns = {"3": {}, "Y": {}}
    with ZipFile(source) as archive:
        if archive.namelist() != [FILENAME]:
            raise ValueError("Unexpected daily file")
        info = archive.getinfo(FILENAME)
        if (
            info.flag_bits & 1
            or info.compress_type != ZIP_DEFLATED
            or info.file_size > EXPANDED_LIMIT
            or info.compress_size > COMPRESSED_LIMIT
        ):
            raise ValueError("Unsupported daily file")
        with archive.open(info) as rows:
            count = total = 0
            while True:
                if count % 1024 == 0 and time.monotonic() >= deadline:
                    raise TimeoutError()
                line = rows.readline(LINE_LIMIT + 1)
                if not line:
                    break
                count += 1
                total += len(line)
                if len(line) > LINE_LIMIT or line.count(b"\t") != 28 or total > EXPANDED_LIMIT:
                    raise ValueError("Unexpected NHTSA row layout")
                if b"\tTESLA\tMODEL " not in line:
                    continue
                # NHTSA RCL.txt fields 2–5, 8, 11 and 16. Repeated component
                # rows share a campaign. RCDATE may differ from the API date.
                f = line.split(b"\t", 16)
                if f[2] != b"TESLA" or f[3] not in (b"MODEL Y", b"MODEL 3") or f[4] != year:
                    continue
                if not (
                    re.fullmatch(rb"\d{2}V\d{6}", f[1])
                    and f[7].lower().startswith(b"tesla")
                    and f[10] == b"V"
                    and re.fullmatch(rb"\d{8}", f[15])
                ):
                    raise ValueError("Unverified vehicle row")
                received = datetime.strptime(f[15].decode("ascii"), "%Y%m%d").date()
                by_number = campaigns[f[3][-1:].decode("ascii")]
                entry = by_number.setdefault(f[1].decode("ascii"), received.isoformat())
                if (
                    received > published.date()
                    or entry != received.isoformat()
                    or len(by_number) > 100
                ):
                    raise ValueError("Inconsistent campaign")
            # A short export or missing model is not evidence of no recalls.
            if total != info.file_size or count < MIN_ROWS or not all(campaigns.values()):
                raise ValueError("Incomplete NHTSA archive")
    return {"asOf": int(published.timestamp() * 1000), "year": now.year, "byModel": campaigns}


def download(opener, user_agent, now, deadline):
    req = Request(ARCHIVE, headers={"User-Agent": user_agent})
    # The only retained data is a small list of public campaign numbers and dates.
    with opener.open(req, timeout=8) as response, TemporaryFile() as tmp:
        expected = response.length
        if response.status != 200 or (
            expected is not None and not 0 < expected <= COMPRESSED_LIMIT
        ):
            raise ValueError("Invalid daily file size")
        published = parsedate_to_datetime(response.headers["Last-Modified"])
        received = 0
        while True:
            if time.monotonic() >= deadline:
                raise TimeoutError()
            chunk = response.read(min(128 * 1024, COMPRESSED_LIMIT + 1 - received))
            if not chunk:
                break
            received += tmp.write(chunk)
            if received > COMPRESSED_LIMIT:
                raise ValueError("Oversize daily download")
        if expected is not None and received != expected:
            raise ValueError("Short daily download")
        tmp.seek(0)
        return parse_archive(tmp, published, now, deadline)
