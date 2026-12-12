"""Validate and bundle a dated, complete EDGAR capture for the public read-only UI."""
import argparse
from collections import Counter
from datetime import date
import json
from pathlib import Path
import re

from capture import FORMS, ISSUERS, ITEMS, utc

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = ROOT / 'docs/evals/phase5-seven-issuer-filings.json'
OUTPUT = ROOT / 'frontend/src/components/research/FilingsWatchSnapshot.json'


def export(data):
    start, end = data['from_utc'], data['through_utc']
    issuers = data['issuers']
    if (date.fromisoformat(start) > date.fromisoformat(end) or data['complete'] is not True
            or set(issuers) != set(ISSUERS)):
        raise ValueError('Incomplete period or issuer coverage')
    checked = {}
    for symbol, info in issuers.items():
        checked[symbol] = utc(info['checked_utc'])
        if (info['status'] != 'ok' or checked[symbol][:10] <= end
                or info['source'] != f'https://data.sec.gov/submissions/CIK{ISSUERS[symbol]:010d}.json'):
            raise ValueError(f'Unverified coverage for {symbol}')
    seen = set()
    filings = []
    for record in data['filings']:
        ticker, accession = record['ticker'], record['accession']
        if accession in seen or not re.fullmatch(r'[0-9]{10}-[0-9]{2}-[0-9]{6}', accession):
            raise ValueError('Duplicate or invalid filing identifier')
        seen.add(accession)
        accepted, first = utc(record['accepted_utc']), utc(record['first_seen_utc'])
        if (not start <= accepted[:10] <= end or not accepted <= first <= checked[ticker]
                or record['form'].removesuffix('/A') not in FORMS):
            raise ValueError('Invalid filing time or form')
        prefix = f"https://www.sec.gov/Archives/edgar/data/{ISSUERS[ticker]}/{accession.replace('-', '')}/"
        if not re.fullmatch(re.escape(prefix) + r'[a-zA-Z0-9_.-]+\.html?', record['source']):
            raise ValueError('SEC source and filing identifier disagree')
        codes = record['item_codes'].split(',')
        categories = [ITEMS[code.strip()] for code in codes if code.strip() in ITEMS]
        filings.append({'ticker': ticker, 'form': record['form'], 'accession': accession,
                        'accepted': accepted, 'firstSeen': first, 'url': record['source'],
                        'items': record['item_codes'], 'categories': categories})
    counts = Counter(row['ticker'] for row in filings)
    if any(counts[ticker] != info['count'] for ticker, info in issuers.items()):
        raise ValueError('Unexpected issuer count')
    filings.sort(key=lambda row: (row['accepted'], row['accession']), reverse=True)
    return {'from': start, 'through': end, 'checked': checked, 'filings': filings}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    snapshot = export(json.loads(CAPTURE.read_text()))
    if args.check:
        if json.loads(OUTPUT.read_text()) != snapshot:
            parser.error('The published snapshot differs from the capture')
    else:
        OUTPUT.write_text(json.dumps(snapshot, indent=2) + '\n')
    print(f"Verified {len(snapshot['filings'])} filings across {len(snapshot['checked'])} issuers.")
