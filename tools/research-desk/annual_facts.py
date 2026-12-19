"""Extract consolidated USD-million facts from the pinned 10-K income statements."""
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import re
import sys

from lxml import html

ROOT = Path(__file__).resolve().parents[2]
LIB = ROOT/'backend/assistant/library'
CATALOG = ROOT/'frontend/src/pages/filings/catalog.json'
TAGS = {'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax': 'revenue',
        'us-gaap:Revenues': 'revenue', 'us-gaap:OperatingIncomeLoss': 'operating'}


def require(ok, label):
    if not ok:
        raise ValueError(label)


def extract(doc, raw):
    require(sha256(raw).hexdigest() == doc['sha256'], 'Unexpected filing revision')
    tree = html.fromstring(raw, parser=html.HTMLParser(encoding='utf-8', no_network=True))
    fy, = tree.xpath('//*[@name="dei:DocumentFiscalYearFocus"]//text()')
    require('FY'+fy == doc['version'], 'Fiscal year mismatch')
    # A simple USD measure, never USD per share or a dimensioned subsegment.
    usd = set(tree.xpath('//*[name()="xbrli:unit" and count(*)=1 and '
                         '*[name()="xbrli:measure" and text()="iso4217:USD"]]/@id'))
    periods = {}
    for c in tree.xpath('//*[name()="xbrli:context"]'):
        if c.xpath('.//*[name()="xbrli:segment" or name()="xbrli:scenario"]'):
            continue
        dates = c.xpath('.//*[name()="xbrli:startdate" or name()="xbrli:enddate"]/text()')
        if len(dates) == 2:
            start, end = map(date.fromisoformat, dates)
            if 360 <= (end-start).days+1 <= 371:
                periods[c.get('id')] = (start, end)
    # Require net income on the same table and three yearly consolidated pairs.
    tables = []
    for table in tree.xpath('//table[.//*[@name="us-gaap:NetIncomeLoss" or @name="us-gaap:ProfitLoss"]]'):
        cells = [f for f in table.xpath('.//*[name()="ix:nonfraction"]')
                 if f.get('name') in TAGS and f.get('contextref') in periods]
        if len(cells) == 6 and table.xpath('.//*[@name="us-gaap:EarningsPerShareBasic" or @name="us-gaap:EarningsPerShareDiluted"]'):
            tables.append(cells)
    cells, = tables
    rows = {}
    for f in cells:
        metric = TAGS[f.get('name')]
        start, end = periods[f.get('contextref')]
        require(f.get('unitref') in usd and f.get('scale') == '6' and f.get('decimals') == '-6',
                'Unexpected monetary unit')
        raw_number = f.text_content().strip()
        require(re.fullmatch(r'\d{1,3}(,\d{3})*', raw_number) and f.get('sign') is None,
                'Unexpected sign or format')
        anchor = f.get('id')
        require(anchor and len(tree.xpath('//*[@id=$a]', a=anchor)) == 1, 'Missing or ambiguous fact ID')
        row = rows.setdefault(end.year, dict(start=start.isoformat(), end=end.isoformat()))
        require(row['start'] == start.isoformat() and row['end'] == end.isoformat()
                and metric not in row, 'Conflicting fiscal period or duplicate')
        row[metric] = dict(amount=int(raw_number.replace(',', '')), anchor=anchor, concept=f.get('name'))
    require(sorted(rows) == list(range(int(fy)-2, int(fy)+1)), 'Incomplete years')
    for year, row in rows.items():
        require('revenue' in row and 'operating' in row, 'Incomplete statement')
        if year-1 in rows:
            require(date.fromisoformat(rows[year-1]['end']) + timedelta(days=1) ==
                    date.fromisoformat(row['start']), 'Noncontiguous years')
    require(doc['id'].endswith(rows[int(fy)]['end'].replace('-', '')), 'Unexpected period end')
    risk, = [s['anchor'] for s in doc['sections'] if s['item'] == '1A']
    return dict(url=doc['url'], version=doc['version'], risk=risk, sha256=doc['sha256'], years=rows)


def main(folder):
    # Re-downloaded EDGAR HTML may include changing script tags. A fresh audit
    # can compare every extracted value and locator but must never publish.
    audit = '--audit' in sys.argv
    changed = []
    facts = {}
    for doc in json.loads(CATALOG.read_text()):
        if doc['form'] == '10-K':
            raw = (folder/'raw'/(doc['id']+'.htm')).read_bytes()
            fingerprint = sha256(raw).hexdigest()
            if audit and fingerprint != doc['sha256']:
                changed.append(doc['issuer'])
                doc = dict(doc, sha256=fingerprint)
            facts[doc['issuer']] = extract(doc, raw)
    require(len(facts) == 8, 'Unexpected universe')
    checked = 0
    for entry in json.loads((LIB/'filings.json').read_text()):
        if entry.get('quarter') or entry['metric'] not in TAGS.values():
            continue
        record = facts[entry['issuer'].upper()]
        value = record['years'][entry['year']][entry['metric']]['amount']
        require(record['url'] == entry['url'].split('#')[0] and
                f'USD {value:,} million' in entry['text'], entry['id'])
        checked += 1
    require(checked == 28, 'Unexpected reference coverage')
    artifact = json.dumps(facts, indent=2, sort_keys=True)+'\n'
    path = LIB/'annual.json'
    if audit:
        def content(rows):
            return {k: {a: b for a, b in v.items() if a != 'sha256'} for k, v in rows.items()}
        require(content(json.loads(path.read_text())) == content(json.loads(artifact)),
                'A monetary value, fiscal period, source or locator differs')
        print('Read-only audit. Different raw hashes:', changed)
    elif '--check' in sys.argv:
        require(path.read_text() == artifact, 'Snapshot differs')
    else:
        path.write_text(artifact)
    print('8 reports, 48 monetary cells, 28 matching existing citations')


if __name__ == '__main__':
    require(sys.argv[2:] in ([], ['--audit'], ['--check']), 'Choose --audit or --check')
    main(Path(sys.argv[1]))
