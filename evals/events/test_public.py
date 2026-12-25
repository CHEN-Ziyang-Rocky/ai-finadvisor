from datetime import datetime, timezone
from http.client import HTTPResponse, IncompleteRead
from io import BytesIO
import json
import socket
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError
from pathlib import Path
import importlib.util

spec = importlib.util.spec_from_file_location('public_events', Path(__file__).resolve().parents[2]/'backend/events/collect.py')
events = importlib.util.module_from_spec(spec)
spec.loader.exec_module(events)
NOW = datetime(2026, 12, 19, tzinfo=timezone.utc)

class EventTests(unittest.TestCase):
    def test_bounded_http_read_detects_truncation_even_if_json_is_parseable(self):
        def read(headers, payload, limit=30):
            sock = Mock()
            sock.makefile.return_value = BytesIO(b'HTTP/1.1 200 OK\r\n'+headers+b'\r\n\r\n'+payload)
            response = HTTPResponse(sock)
            response.begin()
            with patch.object(events, 'build_opener') as opener:
                opener.return_value.open.return_value = response
                return events.fetch('https://example.org', limit=limit)
        with self.assertRaises(IncompleteRead):
            read(b'Content-Length: 8', b'{}')
        with self.assertRaises(ValueError):
            read(b'Content-Length: 32', b'{}')
        with self.assertRaises(ValueError):
            read(b'Connection: close', b'')
        self.assertEqual(read(b'Content-Length: 2', b'{}'), b'{}')
        self.assertEqual(read(b'Transfer-Encoding: chunked', b'2\r\n{}\r\n0\r\n\r\n'), b'{}')

    def test_retry_labels_and_backoff_do_not_disclose_exception_text(self):
        def http(code, headers=None):
            return HTTPError('https://example.org',code,'private text',headers or {},None)
        for error, code, retry in [
            (http(500), 'temporary', True), (http(403), 'http', False),
            (http(503, {'retry-after':'0'}), 'backoff', False),
            (http(429, {'Retry-After':'60'}), 'rate_limit', False),
            (URLError(socket.gaierror(socket.EAI_AGAIN, 'busy')), 'temporary', True),
            (URLError(socket.gaierror(socket.EAI_NONAME, 'missing')), 'network', False),
            (URLError(ConnectionAbortedError()), 'interrupted', True),
            (IncompleteRead(b'private text'), 'interrupted', True),
            (TimeoutError(), 'timeout', True), (ValueError('private text'), 'invalid', False),
        ]:
            with self.subTest(issue=code):
                self.assertEqual(events.issue_for(error), code)
                self.assertEqual(events.transient(error), retry)

    def test_retry_failure_keeps_last_reason_and_respects_worker_deadline(self):
        failures = [ConnectionResetError(), HTTPError('https://example.org',429,'private text',{},None)]
        def read(url):
            if failures:
                raise failures.pop(0)
            raise TimeoutError('private text')
        with patch.object(events, 'fetch', side_effect=read) as fetch, patch.object(events.time, 'sleep'), \
                patch.object(events.time, 'monotonic', side_effect=[0, 1]+[101]*20):
            sources = events.collect()
        self.assertEqual(fetch.call_count, len(sources)+1)
        self.assertEqual(sources[0]['retry'], 'interrupted')
        self.assertEqual(sources[0]['issue'], 'rate_limit')
        self.assertTrue(all(s['issue']=='timeout' and 'retry' not in s for s in sources[1:]))
        self.assertNotIn('private text', json.dumps(sources))

    def test_transient_failure_retries_once_without_repeating_the_snapshot(self):
        failed = []
        def read(url):
            if 'nhtsa.gov' in url:
                failed.append(url)
                if len(failed) == 1:
                    raise URLError(TimeoutError())
                return b'{"Count":0,"results":[]}'
            raise ValueError('Invalid format')
        with patch.object(events,'fetch',side_effect=read) as fetch, patch.object(events.time,'sleep') as pause:
            result = events.collect()
        self.assertEqual([c.args[0] for c in pause.call_args_list if c.args[0] >= 1], [15])
        self.assertEqual(fetch.call_count, len(result) + 1)
        self.assertEqual(failed[0], failed[1])
        self.assertEqual([s['rows'] for s in result[-2:]], [[], []])
        self.assertEqual(result[-2]['retry'], 'timeout')
        self.assertNotIn('issue', result[-2])
        self.assertNotIn('retry', result[-1])
        self.assertTrue(all(s['rows'] is None for s in result[:-2]))

    def test_only_early_recall_timeouts_get_longer_backoff_within_the_same_attempt_budget(self):
        for first, second, error, expected in [
            (12, 39, TimeoutError(), [15, 15]), (70, 97, TimeoutError(), [15, 2]),
            (71, 85, TimeoutError(), [2, 2]), (10, 14, ConnectionResetError(), [2, 2]),
            (100, 106, TimeoutError(), []),
        ]:
            def read(url):
                if 'nhtsa.gov' in url:
                    raise error
                raise ValueError('No fixture')
            with self.subTest(first=first, second=second, error=type(error)), \
                    patch.object(events, 'fetch', side_effect=read) as fetch, \
                    patch.object(events.time, 'monotonic', side_effect=[0, first, second, 108]), \
                    patch.object(events.time, 'sleep') as pause:
                result = events.collect()
            self.assertEqual(fetch.call_count, len(result)+len(expected))
            self.assertEqual([c.args[0] for c in pause.call_args_list if c.args[0] >= 1], expected)
            self.assertEqual([s['issue'] for s in result[-2:]], [events.issue_for(error)]*2)

    def test_only_two_transient_retries_and_no_retry_on_rate_limits_or_bad_data(self):
        def count(error):
            with patch.object(events,'fetch',side_effect=error) as fetch, patch.object(events.time,'sleep'):
                result = events.collect()
            self.assertTrue(all(s['rows'] is None for s in result))
            return fetch.call_count - len(result)
        self.assertEqual(count(TimeoutError()), 2)
        self.assertEqual(count(HTTPError('https://example.org',503,'busy',{},None)), 2)
        self.assertEqual(count(HTTPError('https://example.org',503,'busy',{'Retry-After':'60'},None)), 0)
        self.assertEqual(count(HTTPError('https://example.org',429,'rate limit',{},None)), 0)
        self.assertEqual(count(ValueError('Invalid response')), 0)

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
