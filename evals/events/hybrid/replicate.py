"""Second, disjoint sample. Metadata only, no filing text or labels."""
import argparse
import re
from pathlib import Path
from urllib.parse import urlencode
import reserve
from reserve import HERE, read, candidate, links, filing_index, prior

PAIRS = {
    'earnings': {'2.02,8.01'},
    'slides': {'2.02,7.01'},
    'people': {'5.02,7.01', '5.02,8.01'},
    'contract': {'1.01,7.01', '1.01,8.01'},
    'other_items': {'7.01,8.01'},
}
QUOTAS = {k: v for k, v in reserve.QUOTAS.items() if reserve.PANEL[k] != 'scope'}
QUOTAS.update({k: 16 for k in PAIRS})


def references():
    data = read(HERE / 'manifest.json')
    return data['queries'] + read(HERE / 'replication.json')['additional']


def excluded():
    previous = reserve.excluded() | {r['cik'] for r, _, _ in reserve.reserved()}
    if len(previous) != 768:
        raise ValueError('Prior panels changed')
    return previous


def eligible(row, q, group):
    if group not in PAIRS:
        return q['group'] == group and reserve.eligible(row, group)
    items = ','.join(sorted(set(row['items'].split(',')) - {'9.01'}))
    return row['form'] == row['kind'] == '8-K' and items in PAIRS[group]


def select(cache, queries, online=False):
    pages = []
    if len({q['key'] for q in queries}) != len(queries):
        raise ValueError('Duplicate query ID')
    for q in queries:
        if q['status'] != 200:
            continue
        if not re.fullmatch(r'h[a-z0-9]+', q['key']):
            raise ValueError('Invalid query')
        file = cache / ('q'+q['key']+'.json')
        if online:
            params = {'q': '"' + q['phrase'] + '"', 'forms': '8-K', 'dateRange': 'custom',
                      'startdt': q['start'], 'enddt': q['end'], 'from': 0}
            prior.cached(file, 'https://efts.sec.gov/LATEST/search-index?' + urlencode(params), True)
        hits = read(file)['hits']['hits']
        if len(hits) != q['hits']:
            raise ValueError('Search page changed')
        rows = filter(None, (candidate(h, q) for h in hits))
        pages.append((q, sorted(rows, key=lambda v: (v['filed'], v['id'], v['cik'], v['kind'] != 'EX-99.1'),
                                reverse=True)))
    used = excluded()
    groups = {}
    for group, n in QUOTAS.items():
        queues = [[r for r in rows if eligible(r, q, group)] for q, rows in pages]
        group_rows = []
        while len(group_rows) < n:
            size = len(group_rows)
            for rows in queues:
                row = next((v for v in rows if v['cik'] not in used), None)
                if row:
                    used.add(row['cik'])
                    group_rows.append(row)
                if len(group_rows) == n:
                    break
            if size == len(group_rows):
                raise ValueError('Insufficient filings for '+group)
        groups[group] = group_rows
    return groups


def reserved():
    groups = read(HERE / 'replication.json')['groups']
    lookup = {q['key']: q for q in references()}
    used = excluded()
    ids = {r['id'] for r, _, _ in reserve.reserved()}
    if list(groups) != list(QUOTAS):
        raise ValueError('Wrong selection')
    for group, rows in groups.items():
        if len(rows) != QUOTAS[group]:
            raise ValueError('Wrong group size')
        for r in rows:
            q = lookup[r['query']]
            if (q['status'] != 200 or not eligible(r, q, group) or r['cik'] in used or
                    r['id'] in ids or not q['start'] <= r['filed'] <= q['end']):
                raise ValueError('Ineligible disclosure')
            links(r)
            used.add(r['cik'])
            ids.add(r['id'])
            yield r, q, reserve.PANEL.get(group, 'scope')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('cache', type=Path)
    p.add_argument('--online', action='store_true')
    args = p.parse_args()
    if select(args.cache, references(), args.online) != read(HERE / 'replication.json')['groups']:
        raise ValueError('EDGAR screen changed')
    print('Verified', len(list(reserved())), 'disjoint filings.')
