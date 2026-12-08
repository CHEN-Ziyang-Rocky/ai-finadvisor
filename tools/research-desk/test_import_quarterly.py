import json
from pathlib import Path
import unittest

from import_quarterly import extract


HERE = Path(__file__).parent
PROFILE = json.loads((HERE / 'sources/apple-fy2026-q3.json').read_text())
DATES = 'June 27,<br>2026|June 28,<br>2025|June 27,<br>2026|June 28,<br>2025'
# Numeric cells and reporting labels from page 1, with the original layout reduced to a table.
ROWS = [
    'Three Months Ended|Nine Months Ended',
    DATES,
    'Total net sales|109,417|94,036|364,357|313,695',
    'Total cost of sales|54,647|50,318|185,575|166,835',
    'Gross margin|54,770|43,718|178,782|146,860',
    'Total operating expenses|19,075|15,516|56,350|46,237',
    'Operating income|35,695|28,202|122,432|100,623',
]


def document(rows):
    table = ''.join('<tr>' + ''.join(f'<td>{cell}</td>' for cell in row.split('|')) + '</tr>' for row in rows)
    return ('<h1>Condensed Consolidated Statements of Operations (Unaudited)</h1>'
            '<p>In millions, except number of shares</p><table>' + table + '</table>').encode()


class ImportTest(unittest.TestCase):
    def test_reproduces_catalog_from_reviewed_table(self):
        catalog = json.loads((HERE / '../../backend/assistant/library/filings.json').read_text())
        expected = [row for row in catalog if row['issuer'] == 'aapl' and row.get('quarter') == 3]
        actual = extract(document(ROWS), PROFILE)
        self.assertEqual(len(actual), 8)
        for rows in (actual, expected):
            for row in rows:
                self.assertRegex(row.pop('source_sha256'), r'^[0-9a-f]{64}$')
        self.assertEqual(actual, expected)

    def test_rejects_missing_duplicate_or_reordered_columns(self):
        for dates in (DATES.split('|', 1)[1], DATES.replace('June 28', 'June 27'),
                      '|'.join([DATES.split('|')[1], DATES.split('|')[0], *DATES.split('|')[2:]])):
            with self.subTest(dates=dates), self.assertRaisesRegex(ValueError, 'reviewed column'):
                extract(document([ROWS[0], dates, *ROWS[2:]]), PROFILE)
        with self.assertRaisesRegex(ValueError, 'unique statement'):
            extract(document(ROWS) * 2, PROFILE)

    def test_rejects_non_reconciling_income_statement(self):
        wrong_amount = ROWS[-1].replace('35,695', '35,696')
        with self.assertRaisesRegex(ValueError, 'totals did not reconcile'):
            extract(document([*ROWS[:-1], wrong_amount]), PROFILE)


if __name__ == '__main__':
    unittest.main()
