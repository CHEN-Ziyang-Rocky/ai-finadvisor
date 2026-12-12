import json
import unittest

from export_watch import CAPTURE, OUTPUT, export


class WatchTests(unittest.TestCase):
    def test_checked_snapshot_is_reproducible(self):
        self.assertEqual(export(json.loads(CAPTURE.read_text())), json.loads(OUTPUT.read_text()))

    def test_invalid_or_incomplete_capture_cannot_be_published(self):
        for field, value in [('source','https://example.org'), ('accepted_utc','1990-01-01T00:00:00Z'),
                             ('first_seen_utc','1990-01-01T00:00:00Z')]:
            source = json.loads(CAPTURE.read_text())
            source['filings'][0][field] = value
            with self.assertRaises(ValueError):
                export(source)
        source = json.loads(CAPTURE.read_text())
        source['filings'].append(source['filings'][0])
        with self.assertRaises(ValueError):
            export(source)
        source = json.loads(CAPTURE.read_text())
        source['complete'] = False
        with self.assertRaises(ValueError):
            export(source)
