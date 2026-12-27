import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import FilingHistory from './FilingHistory';
const oldFetch = global.fetch;
const record = {
  id: '0000001000-26-000001',
  ticker: 'AAPL',
  form: '8-K',
  items: ['5.02'],
  filed: '2026-01-01',
  state: 'pending',
  file: '001-35',
  checks: [],
  url: 'https://www.sec.gov/Archives/edgar/data/320193/000000100026000001/sample.htm',
};
const revision = {
  ...record,
  id: '0000001000-26-000002',
  filed: '2026-01-02',
  form: '8-K/A',
  state: 'amendment',
  change: 'amendment',
};
const view = {
  version: 1,
  status: 'partial',
  sources: [{ ticker: 'AAPL', ok: false }],
  records: [revision, record],
  links: [{ id: revision.id, kind: 'amendment', targets: [record.id], verified: false }],
};
const response = (data) => ({ ok: true, json: async () => data });
beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue(response(view));
});
afterEach(() => {
  global.fetch = oldFetch;
});

test('anonymous queue supports exact accession lookup across sections, reports source outages and never launches a replay for a pending filing', async () => {
  render(<FilingHistory path="#history" />);
  const card = within(await screen.findByRole('article'));
  expect(screen.getByText(/Retained history for AAPL/)).toBeVisible();
  expect(card.getByText('Pending review')).toBeVisible();
  expect(card.getByText(/Queued for subject/)).toBeVisible();
  expect(card.queryByText(/Replay with my portfolio/)).toBeNull();
  expect(card.getByRole('link', { name: /Proposed link/ })).toHaveAttribute(
    'href',
    '#history/' + revision.id
  );
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: revision.id.replaceAll('-', '') } });
  expect(screen.getByText(/Exact accession/)).toBeVisible();
  expect(screen.getByText(/Possible original/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(screen.getByText('Pending review')).toBeVisible();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/events/history',
    expect.objectContaining({ credentials: 'omit' })
  );
});
test('an absent source keeps its change history and cannot become a confirmed withdrawal or a replay link', async () => {
  global.fetch.mockResolvedValue(
    response({
      ...view,
      records: [
        {
          ...record,
          state: 'check',
          liveId: 'live',
          missing: { since: 10 },
          checks: [
            { at: 100, kind: 'changed', changes: { doc: ['old.htm', 'new.htm'] } },
            { at: 110, kind: 'absent' },
          ],
        },
      ],
      links: [],
    })
  );
  render(<FilingHistory path="#history/check" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('does not establish withdrawal');
  expect(screen.getByText(/Index or document changed/)).toBeVisible();
  expect(screen.getByText(/old.htm.*new.htm/)).toBeVisible();
  expect(screen.queryByText(/Open SEC|Check direct exposure|Replay with my portfolio/)).toBeNull();
});
test('a verified page footer explains the earlier flag without erasing it', async () => {
  global.fetch.mockResolvedValue(
    response({
      ...view,
      links: [],
      records: [
        {
          ...record,
          state: 'studied',
          checks: [
            { at: 100, kind: 'changed', changes: { bodySha256: ['previous', 'observed'] } },
            { at: 110, kind: 'footerVerified' },
          ],
        },
      ],
    })
  );
  render(<FilingHistory path={'#history/' + record.id} />);
  expect(await screen.findByText('Filing content verified')).toBeVisible();
  expect(screen.getByText(/previous.*observed/)).toBeVisible();
  expect(screen.getByText(/second download matched/)).toBeVisible();
});
test('a bad path displays no substitute filing and a malformed response can be retried', async () => {
  global.fetch.mockResolvedValueOnce(response({ version: 3 }));
  render(<FilingHistory path="#history/0000001000-26-999999" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/not in this edition/)).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Current report/ }));
  expect(screen.getByText('Pending review')).toBeVisible();
});
test('a published proposal links both versions and never treats a registration request as a final decision', async () => {
  const req = {
    ...revision,
    form: 'RW',
    state: 'withdrawal',
    change: 'withdrawal',
    url: 'https://invalid.example/test.htm',
  };
  global.fetch.mockResolvedValueOnce(
    response({
      ...view,
      records: [req, { ...record, form: 'S-3', state: 'reference' }],
      links: [
        { id: req.id, kind: 'withdrawal', verified: true, targets: [record.id], note: 'Sample request' },
      ],
    })
  );
  render(<FilingHistory path="#history/withdrawal" />);
  expect(await screen.findByText('Sample request')).toBeVisible();
  expect(screen.getByText(/final disposition is unconfirmed/)).toBeVisible();
  expect(screen.getByRole('link', { name: /2026-01-01/ })).toHaveAttribute('href', '#history/' + record.id);
  expect(screen.queryByRole('link', { name: /Open SEC RW/ })).toBeNull();
});
