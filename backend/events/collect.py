"""One bounded snapshot of fixed public feeds. No credentials or portfolio inputs."""
import hashlib
import json
import re
import socket
import sys
import time
import unicodedata
from http.client import IncompleteRead, RemoteDisconnected
from urllib.error import HTTPError, URLError
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from urllib.parse import urlsplit, urlunsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from xml.etree import ElementTree as ET

UTC = timezone.utc
USER_AGENT = 'Rocky Finance research (https://finance.imrocky.com)'
CIKS = {'AAPL':320193, 'MSFT':789019, 'AMZN':1018724, 'GOOGL':1652044,
        'META':1326801, 'NVDA':1045810, 'TSLA':1318605}
FEEDS = {
    'AAPL': ('https://www.apple.com/newsroom/rss-feed.rss', ['www.apple.com']),
    'MSFT': ('https://news.microsoft.com/source/feed/', ['news.microsoft.com','blogs.microsoft.com','www.microsoft.com','azure.microsoft.com']),
    'NVDA': ('https://nvidianews.nvidia.com/rss.xml', ['nvidianews.nvidia.com','blogs.nvidia.com','www.nvidia.com']),
    'GOOGL': ('https://blog.google/rss/', ['blog.google']),
    'META': ('https://about.fb.com/news/feed/', ['about.fb.com']),
    'AMZN': ('https://www.aboutamazon.com/rss/feed.rss', ['www.aboutamazon.com']),
}
ITEMS = {
    '1.01':'Material agreement', '1.02':'Agreement termination', '1.03':'Bankruptcy or receivership',
    '1.05':'Cybersecurity incident', '2.01':'Acquisition or disposition', '2.02':'Financial results',
    '2.03':'Financial obligation', '2.05':'Exit or disposal costs', '2.06':'Impairment',
    '3.01':'Listing notice', '3.02':'Unregistered share sale', '4.01':'Auditor change',
    '4.02':'Prior financial statements', '5.02':'Leadership or compensation',
    '5.07':'Shareholder vote', '7.01':'Regulation FD disclosure', '8.01':'Other events',
}
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def fetch(url, *, limit=3_000_000):
    req = Request(url, headers={'User-Agent':USER_AGENT})
    with build_opener(NoRedirect).open(req, timeout=6) as response:
        # A bounded read may return early at EOF without raising IncompleteRead.
        # HTTPResponse.length changes during read and is None for chunked bodies.
        expected = getattr(response, 'length', None)
        if response.status != 200 or (expected is not None and expected > limit):
            raise ValueError('Invalid response')
        data = response.read(limit+1)
        if len(data) > limit:
            raise ValueError('Invalid response')
        if expected is not None and len(data) < expected:
            raise IncompleteRead(b'', expected-len(data))
        if not data:
            raise ValueError('Empty response')
        return data

def issue_for(error):
    """Return a fixed public code. Exception text can include response bodies or URLs."""
    if isinstance(error, HTTPError):
        if error.code == 429:
            return 'rate_limit'
        if any(k.lower() == 'retry-after' for k in (error.headers or {})):
            return 'backoff'
        if error.code in (408, 500, 502, 503, 504):
            return 'temporary'
        return 'http'
    if isinstance(error, URLError):
        error = error.reason
        if not isinstance(error, (OSError, IncompleteRead)):
            return 'network'
    if isinstance(error, TimeoutError):
        return 'timeout'
    if isinstance(error, (ConnectionResetError, ConnectionAbortedError, RemoteDisconnected, IncompleteRead)):
        return 'interrupted'
    if isinstance(error, socket.gaierror) and error.errno == socket.EAI_AGAIN:
        return 'temporary'
    if isinstance(error, OSError):
        return 'network'
    return 'invalid'

def transient(error):
    return issue_for(error) in ('timeout', 'interrupted', 'temporary')

def clean(text):
    text = unicodedata.normalize('NFKC', unescape(text))
    text = ''.join(' ' if unicodedata.category(c).startswith('C') else c for c in text)
    return ' '.join(text.split())

def stamp(s):
    try:
        dt = datetime.fromisoformat(s.replace('Z', '+00:00'))
    except ValueError:
        dt = parsedate_to_datetime(s)
    if dt.tzinfo is None:
        raise ValueError('Unknown timezone')
    return dt.astimezone(UTC)

def record(ticker, kind, date, url, title, **extra):
    key = hashlib.sha256((ticker+' '+url).encode()).hexdigest()[:24]
    return dict(id=key, ticker=ticker, kind=kind, at=date.isoformat(), url=url, title=title, **extra)

TRACK_FROM = '2025-01-01'
BASE_FORMS = {'8-K', '10-K', '10-Q', '8-A12B', '8-A12G', 'S-1', 'S-3', 'S-4',
              'S-8', 'S-11', 'F-1', 'F-3', 'F-4', 'S-3ASR', 'F-3ASR'}
TRACK_FORMS = BASE_FORMS | {name+'/A' for name in BASE_FORMS} | {
    'RW', 'AW', 'RW WD', 'AW WD', 'S-8 POS', 'POS AM', 'POSASR'}

def index_record(f, i):
    """Only public accession metadata. Never forward the EDGAR response itself."""
    key = f['accessionNumber'][i]
    doc = f['primaryDocument'][i]
    if not re.fullmatch(r'\d{10}-\d{2}-\d{6}', key):
        raise ValueError('Invalid accession')
    if not isinstance(doc, str) or (doc and not re.fullmatch(
            r'[A-Za-z0-9_][A-Za-z0-9._-]{0,199}\.(?:html?|txt|pdf|xml)', doc, re.I)):
        raise ValueError('Unknown document format')
    if type(f['size'][i]) is not int or f['size'][i] < 0:
        raise ValueError('Invalid byte count')
    return dict(id=key, form=f['form'][i], doc=doc, accepted=stamp(f['acceptanceDateTime'][i]).isoformat(),
                filed=f['filingDate'][i], period=f['reportDate'][i], file=f['fileNumber'][i],
                items=sorted(set(code.strip() for code in f['items'][i].split(',')
                                 if re.fullmatch(r'\d\.\d\d',code.strip()))), size=f['size'][i])

def filing_index(f, now):
    # The oldest day can be truncated when an issuer rolls over to an archive.
    # Never infer absence on a partial boundary day.
    dates = [datetime.strptime(x, '%Y-%m-%d').date() for x in f['filingDate']]
    if not dates or any(len(f[key]) != len(dates) for key in (
            'form','accessionNumber','acceptanceDateTime','primaryDocument',
            'reportDate','fileNumber','items','size')):
        raise ValueError('Incomplete submission index')
    start = max(TRACK_FROM, (min(dates)+timedelta(days=1)).isoformat())
    rows = [index_record(f,i) for i,form in enumerate(f['form'])
            if form in TRACK_FORMS and f['filingDate'][i] >= TRACK_FROM
            and stamp(f['acceptanceDateTime'][i]) <= now]
    if len({x['id'] for x in rows}) != len(rows):
        raise ValueError('Duplicate submission')
    return dict(since=start, records=rows)

def filings(data, ticker, now, source=None):
    obj = json.loads(data)
    cik = CIKS[ticker]
    if int(obj['cik']) != cik or ticker not in obj['tickers']:
        raise ValueError('Issuer mismatch')
    f = obj['filings']['recent']
    rows = []
    if not f['form']:
        raise ValueError('Empty SEC snapshot')
    if source is not None:
        try:
            source['index'] = filing_index(f, now)
        except (ValueError, KeyError, IndexError, TypeError):
            # A malformed history must not erase the last good one or break alerts.
            source['index'] = None
    for i, form in enumerate(f['form']):
        if form.removesuffix('/A') not in {'8-K','10-Q','10-K'}:
            continue
        date = stamp(f['acceptanceDateTime'][i])
        if not now-timedelta(days=45) <= date <= now:
            continue
        number, doc = f['accessionNumber'][i], f['primaryDocument'][i]
        if not re.fullmatch(r'\d{10}-\d{2}-\d{6}',number) or not re.fullmatch(r'[\w.-]+\.html?',doc,re.ASCII):
            raise ValueError('Invalid EDGAR document')
        url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{number.replace('-', '')}/{doc}"
        codes = [s.strip() for s in f['items'][i].split(',') if re.fullmatch(r'\d\.\d\d',s.strip())]
        tags = [ITEMS[c] for c in codes if c in ITEMS]
        title = {'10-K':'Annual report','10-Q':'Quarterly report'}.get(form.split('/')[0], ' · '.join(tags[:3]) or 'Current report')
        rows.append(record(ticker,'sec',date,url,form+' · '+title,items=codes))
    return rows

def news(data, ticker, now):
    xml = data.decode('utf-8-sig')
    if re.search(r'<!DOCTYPE|<!ENTITY|\x00',xml,re.I):
        raise ValueError('Unsafe XML')
    root = ET.fromstring(xml)
    entries = root.findall('.//{*}item') or root.findall('.//{*}entry')
    rows = {}
    for item in entries[:80]:
        try:
            title = clean(item.findtext('{*}title') or '')
            if not 6 <= len(title) <= 240 or '<' in title or '>' in title:
                continue
            link = item.find('{*}link')
            url = urlsplit((link.get('href') or link.text or '').strip())
            if url.scheme!='https' or url.netloc not in FEEDS[ticker][1] or not url.path.startswith('/') or '\\' in url.path:
                continue
            uri = urlunsplit(('https',url.netloc,url.path,'',''))
            if len(uri)>600:
                continue
            date = stamp(item.findtext('{*}published') or item.findtext('{*}pubDate') or item.findtext('{*}updated') or '')
            if date <= now:
                rows[uri] = record(ticker,'news',date,uri,title)
        except (AttributeError, ValueError, TypeError, OverflowError):
            continue
    if not rows:
        raise ValueError('No valid entries')
    return sorted((r for r in rows.values() if stamp(r['at']) >= now-timedelta(days=14)),
                  key=lambda x:x['at'], reverse=True)[:4]

def recalls(data, now, vehicle=None):
    obj = json.loads(data)
    if not isinstance(obj['results'], list) or type(obj['Count']) is not int or obj['Count'] != len(obj['results']):
        raise ValueError('Incomplete recall results')
    rows = []
    for entry in obj['results']:
        if vehicle and (entry['Make'] != 'TESLA' or entry['Model'] != 'MODEL '+vehicle or
                        str(entry['ModelYear']) != str(now.year)):
            raise ValueError('Vehicle mismatch')
        campaign = entry['NHTSACampaignNumber']
        if not entry['Manufacturer'].lower().startswith('tesla') or not re.fullmatch(r'\d{2}V\d{6}',campaign):
            raise ValueError('Invalid campaign')
        date = datetime.strptime(entry['ReportReceivedDate'],'%d/%m/%Y').replace(tzinfo=UTC)
        if now-timedelta(days=45) <= date <= now:
            url = 'https://www.nhtsa.gov/recalls?nhtsaId='+campaign
            rows.append(record('TSLA','recall',date,url,'Recall '+campaign+' · '+clean(entry['Component'])[:100]))
    return rows

# Two EDGAR deliveries of a byte-identical filing can have a different
# local script address immediately before </body>. Match only this specific
# empty, terminal tag. Some observed path segments include hyphens.
# Keep every other byte, including all filing markup.
FOOTER = re.compile(
    rb'<script type="text/javascript"  src="(?=[A-Za-z0-9_/-]{48,100}")'
    rb'(?:/[A-Za-z0-9_-]+){4,12}"></script>'
    rb'(?=</body>\s*</html>\s*(?:</TEXT>\s*</DOCUMENT>\s*)?\Z)', re.I)

def body_hash(data):
    return hashlib.sha256(FOOTER.sub(b'', data, count=1)).hexdigest()

def check_document(sources, now):
    """Rotate one 8-K body check per sweep within the existing worker budget."""
    candidates = sorted((r['id'], s['ticker'], r) for s in sources if s.get('index') and s.get('rows') is not None
                        for r in s['index']['records'] if r['form'] in ('8-K', '8-K/A') and r['size'] > 0
                        and r['doc'].lower().endswith(('.htm','.html')))
    if not candidates:
        return
    key, ticker, row = candidates[int(now.timestamp()//3600) % len(candidates)]
    url = f"https://www.sec.gov/Archives/edgar/data/{CIKS[ticker]}/{key.replace('-', '')}/{row['doc']}"
    try:
        data = fetch(url)
        if len(data) > 1000 and b'8-K' in data and b'<html' in data.lower():
            row['sha256'] = hashlib.sha256(data).hexdigest()
            row['bodySha256'] = body_hash(data)
    except (OSError, IncompleteRead, ValueError):
        pass  # A failed download is not evidence of withdrawal.

def collect(daily_reader=None):
    started = time.monotonic()
    results = []
    # The parent process has a 115-second limit for all 15 feeds. At most
    # two extra fetches per snapshot, never more than one per endpoint.
    retries = 2
    def run(ticker, name, url, parse, vehicle=None):
        nonlocal retries
        src = dict(ticker=ticker,name=name)
        try:
            try:
                data = fetch(url)
            except (OSError, IncompleteRead) as error:
                elapsed = time.monotonic() - started
                if retries <= 0 or not transient(error) or elapsed >= 100:
                    raise
                retries -= 1
                src['retry'] = issue_for(error)
                # The two recall feeds run last. After a timeout, give the
                # upstream a longer pause only if even a second model check
                # and its short retry fit the 115 s worker budget.
                pause = 15 if parse is recalls and src['retry'] == 'timeout' and elapsed <= 70 else 2
                time.sleep(pause)
                data = fetch(url)
            now = datetime.now(UTC)
            if parse is filings:
                src['rows'] = filings(data,ticker,now,src)
            elif vehicle:
                src['rows'] = recalls(data,now,vehicle)
            else:
                src['rows'] = parse(data,now)
        except Exception as error:
            src['issue'] = issue_for(error)
            src['rows'] = None  # Partial outages must not erase previously verified rows.
        results.append(src)
    for ticker, cik in CIKS.items():
        run(ticker,'SEC EDGAR',f'https://data.sec.gov/submissions/CIK{cik:010d}.json',
            filings)
        time.sleep(.35)
    for ticker, (url, _) in FEEDS.items():
        run(ticker,'Company news',url,lambda data, now: news(data,ticker,now))
    for model in ['Y','3']:
        year = datetime.now(UTC).year
        run('TSLA',f'NHTSA · {year} Model {model}',
            f'https://api.nhtsa.gov/recalls/recallsByVehicle?make=TESLA&model=MODEL%20{model}&modelYear={year}',
            recalls,model)
    if time.monotonic() - started < 100:
        check_document(results, datetime.now(UTC))
    # A dated cross-check, never a replacement for current API results.
    # Prioritize all direct checks and use only a spare retry slot.
    blocked = any(s.get('issue') in ('rate_limit','backoff','http') for s in results[-2:])
    if daily_reader and retries > 0 and not blocked and time.monotonic() - started < 75:
        results[-1]['recallFile'] = None
        try:
            results[-1]['recallFile'] = daily_reader(
                build_opener(NoRedirect), USER_AGENT, datetime.now(UTC), started + 96)
        except Exception:
            pass  # Preserve the last valid archive without changing either live status.
    return results

if __name__=='__main__':
    from recall_archive import download
    print(json.dumps(collect(download if '--recall-file' in sys.argv[1:] else None)))
