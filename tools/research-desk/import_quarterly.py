"""Extract reviewable citation rows from a saved 10-Q operations table."""
import argparse
from datetime import date
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import quote


class FilingTables(HTMLParser):
    """Read table cells as text without executing any content in the filing."""

    def __init__(self):
        super().__init__()
        self.tables = []
        self.stack = []

    def handle_starttag(self, tag, _attrs):
        if tag == 'table':
            self.stack.append([])
        elif self.stack and tag == 'tr':
            self.stack[-1].append([])
        elif self.stack and self.stack[-1] and tag in {'td', 'th'}:
            self.stack[-1][-1].append([])
        elif tag == 'br':
            self.handle_data(' ')

    def handle_endtag(self, tag):
        if tag == 'table' and self.stack:
            self.tables.append(self.stack.pop())

    def handle_data(self, data):
        if self.stack and self.stack[-1] and self.stack[-1][-1]:
            self.stack[-1][-1][-1].append(data)


def get_amounts(rows, name, expected_columns):
    matches = [row[1:] for row in rows if row and row[0] == name]
    if len(matches) != 1 or len(matches[0]) != expected_columns:
        raise ValueError(f'Expected one complete row for {name}')
    amounts = []
    for cell in matches[0]:
        signed = '-' + cell[1:-1] if cell.startswith('(') and cell.endswith(')') else cell
        if not re.fullmatch(r'-?[0-9]{1,3}(?:,[0-9]{3})*', signed):
            raise ValueError(f'Unexpected amount for {name}')
        amounts.append(int(signed.replace(',', '')))
    return amounts


def extract(filing, profile):
    text = filing.decode('utf-8')
    heading = re.compile(
        r'CONDENSED CONSOLIDATED STATEMENTS OF OPERATIONS\s*\(Unaudited\).*?'
        r'In millions, except number of shares', re.IGNORECASE | re.DOTALL
    )
    if not heading.search(re.sub(r'<[^>]+>', ' ', text).replace('&#160;', ' ')):
        raise ValueError('Could not establish the unaudited statement and its unit')

    parsed = FilingTables()
    parsed.feed(text)
    groups = profile['periods']
    columns = [(group, p) for group in groups for p in group['periods']]
    header_dates = []
    for _, period in columns:
        end = date.fromisoformat(period['end'])
        header_dates.append(f'{end:%B} {end.day}, {end.year}')
    expected_headers = [group['label'] for group in groups]

    candidates = []
    for table in parsed.tables:
        rows = [[cell for cell in (' '.join(''.join(parts).split()) for parts in row)
                 if cell not in {'', '$'}] for row in table]
        if expected_headers in rows and header_dates in rows and all(
            any(row and row[0] == measure for row in rows) for measure in profile['measures'].values()
        ):
            candidates.append(rows)
    if len(candidates) != 1:
        raise ValueError('Expected a unique statement matching the reviewed column headers')

    row_values = {
        label: get_amounts(candidates[0], label, len(columns))
        for label in dict.fromkeys([
            *profile['measures'].values(), 'Total net sales', 'Total cost of sales', 'Gross margin',
            'Total operating expenses', 'Operating income'
        ])
    }
    for net, cost, gross, expenses, operating in zip(
        *(row_values[label] for label in ('Total net sales', 'Total cost of sales', 'Gross margin',
                                         'Total operating expenses', 'Operating income')), strict=True
    ):
        if net - cost != gross or gross - expenses != operating:
            raise ValueError('Income statement totals did not reconcile')

    source_hash = hashlib.sha256(filing).hexdigest()
    results = []
    for metric, label in profile['measures'].items():
        amounts = row_values[label]
        for (group, period), amount in zip(columns, amounts, strict=True):
            year, quarter = period['year'], profile['quarter']
            start, end = date.fromisoformat(period['start']), date.fromisoformat(period['end'])
            weeks, remainder = divmod((end - start).days + 1, 7)
            if weeks <= 0 or remainder:
                raise ValueError('Expected whole weeks in the reviewed fiscal calendar')
            kind = group['kind']
            time_label = f'FY{year} Q{quarter}' if kind == 'quarter' else f'FY{year} year to date through Q{quarter}'
            duration = f"{group['months']} months, {weeks} weeks"
            excerpt = (f"{profile['name']} reported consolidated {label.lower()} of USD {amount:,} million "
                       f"for {time_label} ({duration}), ended {end}. Figures are unaudited.")
            results.append({
                'id': f"{profile['issuer']}-{metric}-{year}-q{quarter}" + ('-ytd' if kind == 'ytd' else ''),
                'issuer': profile['issuer'], 'metric': metric, 'year': year, 'quarter': quarter,
                'period_kind': kind, 'weeks': weeks, 'months': group['months'], 'text': excerpt,
                'title': f"{profile['name']} Form 10-Q", 'version': f"FY{profile['year']} Q{quarter}",
                'locator': (f"Part I · Item 1 · Condensed Consolidated Statements of Operations · "
                            f"p. {profile['printed_page']} · {label} · {time_label} ({duration})"),
                'url': profile['url'] + '#:~:text=' + quote(f'{amount:,}'),
                'excerpt_sha256': hashlib.sha256(excerpt.encode()).hexdigest(),
                'source_sha256': source_hash, 'filing_date': profile['filing_date'],
                'fiscal_period_start': str(start), 'fiscal_period_end': str(end),
            })
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', type=Path)
    parser.add_argument('filing_html', type=Path)
    args = parser.parse_args()
    try:
        rows = extract(args.filing_html.read_bytes(), json.loads(args.profile.read_text()))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f'Filing import stopped: {error}\n')
    print(json.dumps(rows, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
