from datetime import datetime, timezone
import json
import unittest
from pathlib import Path
import importlib.util

spec = importlib.util.spec_from_file_location('public_events', Path(__file__).resolve().parents[2]/'backend/events/collect.py')
events = importlib.util.module_from_spec(spec)
spec.loader.exec_module(events)
NOW = datetime(2026, 12, 19, tzinfo=timezone.utc)

class EventTests(unittest.TestCase):
    def test_sec_amendment_and_identity(self):
        f = dict(form=['8-K/A'], primaryDocument=['test.htm'], accessionNumber=['0000320193-26-000099'],
                 acceptanceDateTime=['2026-12-18T10:12:00Z'], items=['5.02,9.01'])
        data = dict(cik=320193,tickers=['AAPL'],filings=dict(recent=f))
        get = lambda: events.filings(json.dumps(data),'AAPL',NOW)
        self.assertEqual(get()[0]['title'],'8-K/A · Leadership or compensation')
        f['acceptanceDateTime']=['2026-12-20T00:00:00Z']
        self.assertFalse(get())
        data['cik']=1
        with self.assertRaises(ValueError):
            get()

    def test_atom_sanitization_duplicate_and_bad_links(self):
        xml = b'<entry><title>Example update</title><updated>2026-12-16T12:00:00Z</updated><link href="https://www.apple.com/news/one?tracking=abc"/></entry>'
        parse = lambda x: events.news(b'<feed>'+x+b'</feed>','AAPL',NOW)
        self.assertEqual([r['url'] for r in parse(xml+xml)],['https://www.apple.com/news/one'])
        for bad in [xml.replace(b'www.apple.com',b'www.apple.com@evil.invalid'), b'<!ENTITY secret "x">', b'']:
            with self.assertRaises(ValueError):
                parse(bad)

    def test_old_rss_expires(self):
        xml = b'<rss><item><title>Example update</title><pubDate>Wed, 11 Nov 2026 13:00:00 GMT</pubDate><link>https://blog.google/old</link></item></rss>'
        self.assertEqual(events.news(xml,'GOOGL',NOW),[])

    def test_tesla_campaign(self):
        raw = dict(Manufacturer='Tesla, Inc.',NHTSACampaignNumber='26V123000',
                   ReportReceivedDate='18/12/2026',Component='Visibility')
        parse = lambda: events.recalls(json.dumps(dict(Count=1,results=[raw])),NOW)
        self.assertIn('26V123000',parse()[0]['url'])
        raw['Manufacturer']='Other'
        with self.assertRaises(ValueError):
            parse()
