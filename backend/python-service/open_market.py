"""Weekly US equity snapshot. Only the pinned, public CC0 Kaggle dataset is eligible."""
import argparse
import csv
import fcntl
import hashlib
import io
import json
import os
import re
import tempfile
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener

import numpy as np
import pandas as pd
from dateutil.easter import easter

from download_market_history import (ALIASES, DATA, FIELDS, HERE, NY, activate_csv,
                                     atomic_json, last_friday, universe)
from market_data import catalog, load_market

REF = 'yash16jr/s-and-p500-daily-update-dataset'
SITE = 'https://www.kaggle.com/datasets/' + REF
PROVIDER = 'Yash · S&P 500 daily closes (Kaggle, CC0)'
API = 'https://api.kaggle.com/v1/datasets/'
BASE = HERE / 'stock_data_with_sector.csv'
CORE = {'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'NVDA', 'TSLA'}
DAY = timedelta(days=1)


def session_on_or_before(day):
    """NYSE recurring holidays. An extraordinary closure blocks publication for review."""
    while True:
        year = day.year
        def observed(m, d):
            holiday = date(year, m, d)
            if holiday.weekday() == 6:
                return holiday + DAY
            return holiday - DAY if holiday.weekday() == 5 and m != 1 else holiday
        holidays = {observed(1, 1), observed(6, 19), observed(7, 4), observed(12, 25),
                    easter(year) - 2 * DAY}
        if day.weekday() == 0 and ((day.month in (1, 2) and 15 <= day.day <= 21) or
                                   (day.month == 5 and day.day >= 25) or
                                   (day.month == 9 and day.day <= 7)):
            holidays.add(day)
        if day.weekday() == 3 and day.month == 11 and 22 <= day.day <= 28:
            holidays.add(day)
        if day.weekday() < 5 and day not in holidays:
            return day
        day -= DAY


def cutoffs(today):
    # A new month can complete before the following Friday. Never use a partial month.
    friday = last_friday(today)
    end = today.replace(day=1) - DAY
    return friday, end, max(session_on_or_before(friday), session_on_or_before(end))


class DatasetRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        dest = urlsplit(newurl)
        if dest.scheme != 'https' or dest.hostname not in {
                'api.kaggle.com', 'www.kaggle.com', 'storage.googleapis.com',
                'kaggle.com', 'www.kaggleusercontent.com'}:
            raise ValueError('Unexpected market download host')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(path, limit, output):
    digest = hashlib.sha256()
    req = Request(API + path, headers={'User-Agent': 'FinAdvisor/1.0'})
    with build_opener(DatasetRedirects()).open(req, timeout=75) as response:
        while chunk := response.read(1024 * 1024):
            limit -= len(chunk)
            if limit < 0:
                raise ValueError('Download exceeds size limit')
            output.write(chunk)
            digest.update(chunk)
    return digest.hexdigest()


def validate_license(meta):
    if (meta.get('ref') != REF or meta.get('id') != 6459880 or meta.get('isPrivate') is not False
            or meta.get('licenseName') != 'CC0: Public Domain'):
        raise ValueError('Dataset identity, public access or CC0 license changed')
    version = meta.get('currentVersionNumber')
    if type(version) is not int or version < 1:
        raise ValueError('Missing version')
    return version


def download(path):
    raw = io.BytesIO()
    fetch('view/' + REF, 2_000_000, raw)
    meta = json.loads(raw.getvalue())
    version = validate_license(meta)
    with path.open('wb') as f:
        digest = fetch('download/' + REF + '?datasetVersionNumber=' + str(version), 150_000_000, f)
    return meta, digest


def read_prices(path, meta, through):
    validate_license(meta)
    with zipfile.ZipFile(path) as z:
        if z.namelist() != ['SnP_daily_update.csv']:
            raise ValueError('Unexpected dataset layout')
        member = z.infolist()[0]
        if not 0 < member.file_size <= 300_000_000 or member.file_size != meta.get('totalBytes'):
            raise ValueError('Unexpected CSV size')
        with z.open(member) as f:
            header = [next(csv.reader([f.readline(100_000).decode('utf-8-sig')])) for _ in range(3)]
            if [h[0] for h in header] != ['Price','Ticker','Date'] or len(set(map(len,header))) != 1:
                raise ValueError('Invalid CSV header')
            pairs = list(zip(header[0][1:], header[1][1:]))
            symbols = set(header[1][1:])
            if (not 475 <= len(symbols) <= 550 or any(not re.fullmatch('[A-Z][A-Z0-9.-]{0,11}', t) for t in symbols)
                    or len(pairs) != len(set(pairs)) or set(pairs) != {(k,t) for k in FIELDS for t in symbols}):
                raise ValueError('Duplicate or incomplete OHLCV columns')
            data = pd.read_csv(f, header=None, index_col=0, dtype={i:float for i in range(1,len(pairs)+1)})
    data.columns = pd.MultiIndex.from_tuples(pairs)
    data.index = pd.to_datetime(data.index, format='%Y-%m-%d', errors='raise')
    if data.index.has_duplicates or not data.index.is_monotonic_increasing or (data.index.weekday >= 5).any():
        raise ValueError('Invalid trading dates')
    prices = data.loc[:str(through)]
    if prices.empty or prices.index[-1].date() != through or len(prices) < 3000:
        raise ValueError('Waiting for the required trading session or complete history')
    frames = {k:prices[k].sort_index(axis=1).copy() for k in FIELDS}
    for k, frame in frames.items():
        if np.isinf(frame.values).any() or (frame < 0).any().any() or (k != 'Volume' and (frame == 0).any().any()):
            raise ValueError('Invalid OHLCV value')
    # Never carry a placeholder zero-volume close into a monthly or weekly return.
    missing = ~(frames['Volume'] > 0) | frames['Close'].isna()
    for frame in frames.values():
        frame[missing] = np.nan
    bad = ((frames['High'] + 1e-6 < frames['Close']) | (frames['High'] + 1e-6 < frames['Open']) |
           (frames['Low'] - 1e-6 > frames['Close']) | (frames['Low'] - 1e-6 > frames['Open']))
    if bad.to_numpy().sum() > 100 or bad.tail(6).any().any():
        raise ValueError('OHLC values out of range')
    for k in ['High','Low','Open']:
        frames[k][bad] = np.nan
    return frames, int(bad.to_numpy().sum())


def remap(frames, previous):
    # Keep the application's original IDs for four documented changes of ticker.
    aliases = {new:old for old,new in ALIASES.items() if old in previous}
    for frame in frames.values():
        frame.rename(columns=aliases, inplace=True)
        if not frame.columns.is_unique:
            raise ValueError('Ambiguous issuer rename')
    return {old:new for new,old in aliases.items() if old in frames['Close']}


def verify_overlap(close, previous, old_inactive):
    if not CORE.issubset(close.columns) or close.iloc[-1].isna().any():
        raise ValueError('Missing required final closes')
    active = set(previous.columns) - set(old_inactive)
    # A newly listed name with fewer than three trading days cannot support a correlation.
    active -= set(previous.columns[previous.notna().sum() < 3])
    if not CORE.issubset(active):
        raise ValueError('Missing core history in prior release')
    common = sorted(active.intersection(close.columns))
    if len(common) < .90 * len(active) or len(common) < 430:
        raise ValueError('Excessive coverage loss')
    # Compare returns, not absolute price levels, to tolerate retrospective adjustments.
    pair_dates = previous.index.intersection(close.index)[-757:]
    before = previous.loc[pair_dates,common].pct_change(fill_method=None)
    after = close.loc[pair_dates,common].pct_change(fill_method=None)
    corr = before.corrwith(after)
    valid = (before.notna() & after.notna()).sum()
    # Recent IPOs have fewer comparisons. Never compare a recycled ticker across a gap.
    required = previous[common].notna().sum().sub(1).clip(lower=2, upper=60)
    too_short = (valid < required) | (valid < 2)
    failed = sorted(corr.index[too_short | ~np.isfinite(corr) | (corr < .95)])
    if failed:
        raise ValueError('Unverified issuer overlap: '+','.join(failed[:12]))
    return {'count':len(common),'min_correlation':float(corr.min()),'missing':sorted(active-set(common))}


def write_csv(frames, symbols, industries, path):
    # Retain the IDs of departed names without splicing any older prices into this release.
    with path.open('w',newline='') as f:
        w = csv.writer(f)
        w.writerow(['Price']+[k for k in FIELDS for _ in symbols])
        w.writerow(['Industry']+[industries.get(t,'Unknown') for t in symbols]*len(FIELDS))
        w.writerow(['Ticker']+symbols*len(FIELDS))
        w.writerow(['Date']+['']*(len(symbols)*len(FIELDS)))
        matrix = pd.concat([frames[k].reindex(columns=symbols) for k in FIELDS],axis=1)
        matrix.to_csv(f,header=False, date_format='%Y-%m-%d', float_format='%.12g',chunksize=50)
        f.flush()
        os.fsync(f.fileno())


def build(base, path, archive, meta, digest, today):
    version = validate_license(meta)
    friday, month, through = cutoffs(today)
    prior = json.loads(Path(str(base)+'.metadata.json').read_text())
    if version < prior.get('kaggle_version',0) or through < date.fromisoformat(prior.get('source_as_of',prior['requested_through'])):
        raise ValueError('Refusing to replace a newer dataset')
    if hashlib.sha256(base.read_bytes()).hexdigest() != prior['csv_sha256']:
        raise ValueError('Previous CSV failed checksum')
    existing, industries = universe(base)
    old = pd.read_csv(base,usecols=lambda k:k=='Price' or k.startswith('Close'),low_memory=False)
    previous = old.iloc[3:,1:].apply(pd.to_numeric,errors='coerce')
    previous.columns = existing
    previous.index = pd.to_datetime(old.iloc[3:,0],errors='raise')
    frames, quarantined = read_prices(archive,meta,through)
    aliases = remap(frames,existing)
    close = frames['Close']
    check = verify_overlap(close,previous,prior.get('inactive_or_stale_symbols',[]))
    symbols = sorted(set(existing).union(close.columns))
    inactive = set(symbols)-set(close.columns)
    # Do not re-enable a previously blocked ticker merely because the name reappears.
    inactive.update(prior.get('inactive_or_stale_symbols',[]))
    start, end = session_on_or_before(friday-7*DAY), session_on_or_before(friday)
    if any(pd.Timestamp(d) not in close.index for d in [start,end,session_on_or_before(month)]):
        raise ValueError('Incomplete calendar window')
    # On catch-up after a missed week inspect the entire newly covered interval.
    since = prior.get('source_as_of', prior['requested_through'])
    jumps = close.pct_change(fill_method=None).loc[min(str(start),since):].abs().max()
    inactive.update(jumps.index[jumps > .60])
    if CORE.intersection(inactive):
        raise ValueError('Core stock requires corporate action review')
    changes = (close.loc[str(end)] / close.loc[str(start)] - 1).dropna()
    weekly = {aliases.get(t,t):round(float(r),8) for t,r in changes.items() if t not in inactive}
    if len(weekly)<450 or not CORE.issubset(weekly):
        raise ValueError('Weekly price coverage incomplete')
    write_csv(frames,symbols,industries,path)
    metadata = dict(complete=True,provider=PROVIDER,price_adjustment='unverified_close',currency='USD',
        csv_sha256=hashlib.sha256(path.read_bytes()).hexdigest(), requested_start=str(close.index[0].date()),
        requested_through=str(friday),source_as_of=str(through),model_through=str(month),automatic_weekly_refresh=True,
        inactive_or_stale_symbols=sorted(inactive),kaggle_ref=REF,kaggle_version=version,
        license=meta['licenseName'],source_url=SITE,source_updated=meta.get('lastUpdated'),
        source_zip_sha256=digest,aliases=aliases,overlap=check,quarantined_ohlc=quarantined,
        weekly={'from':str(start),'through':str(end),'changes':weekly,'source':SITE,'version':version})
    atomic_json(Path(str(path)+'.metadata.json'),metadata)
    prices, sectors = load_market(path)
    eligible = {r['ticker'] for r in catalog(prices,sectors) if r['eligible']}
    if prices.index[-1].date()!=month or not CORE.issubset(eligible) or len(eligible)<450:
        raise ValueError('Too few complete histories')
    return {'version':version,'weekly_through':str(end),'as_of':str(month),'prices':len(close.columns),
            'eligible':len(eligible),'weekly':len(weekly),'overlap':check,'sha256':metadata['csv_sha256']}


def current(meta, today):
    friday, month, through = cutoffs(today)
    return (meta.get('kaggle_ref') == REF and meta.get('license') == 'CC0: Public Domain'
            and meta.get('requested_through') == str(friday) and meta.get('source_as_of') == str(through)
            and meta.get('model_through') == str(month))


def run(activate, base=BASE, directory=DATA, today=None):
    """The existing daily runner retries late data. Successful weeks need no network calls."""
    directory.mkdir(parents=True,exist_ok=True)
    with (directory/'download.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        today = today or datetime.now(NY).date()
        sidecar = Path(str(base)+'.metadata.json')
        previous = json.loads(sidecar.read_text())
        status_path = directory/'update-status.json'
        try:
            old = json.loads(status_path.read_text())
        except (OSError,ValueError):
            old = {}
        attempt = {'last_attempt':datetime.now(timezone.utc).isoformat(),'last_success':old.get('last_success'),
                   'dataset_id':previous['csv_sha256'],'as_of':previous.get('model_through',old.get('as_of')),
                   'source_as_of':previous.get('source_as_of',previous['requested_through'])}
        if current(previous,today):
            if activate:
                atomic_json(status_path, {**attempt,'state':'current'})
            return {'state':'current','as_of':attempt['as_of'],'source_as_of':attempt['source_as_of']}
        if activate:
            atomic_json(status_path,{**attempt,'state':'running'})
        try:
            with tempfile.TemporaryDirectory(dir=directory) as folder:
                archive, path = Path(folder)/'source.zip', Path(folder)/'prices.csv'
                meta, digest = download(archive)
                report = build(base,path,archive,meta,digest,today)
                if activate:
                    if json.loads(sidecar.read_text())['csv_sha256'] != previous['csv_sha256']:
                        raise ValueError('Market version changed during download')
                    result = activate_csv(path,base,restart=True,weekly=True)
                    report['backup'] = Path(result['backup']).name
                return {'state':'success' if activate else 'validated', **report}
        except Exception:
            if activate:
                atomic_json(status_path,{**attempt,'state':'failed',
                    'message':'Weekly dataset unavailable or rejected. Previous version retained.'})
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--activate',action='store_true')
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.activate)))
    except Exception as error:
        # Signed CDN redirects must never appear in logs.
        raise SystemExit('Open market refresh failed: '+type(error).__name__) from None
