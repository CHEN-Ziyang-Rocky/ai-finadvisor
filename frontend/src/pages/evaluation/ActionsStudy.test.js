import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Matching from './Matching';
import ActionsStudy from './ActionsStudy';

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (name, value) => fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
afterEach(() => window.history.replaceState(null, '', '/'));

test('the checker switches between denial, plans, an affirmative suspension and missing evidence', () => {
  window.history.replaceState(null, '', '#matching/actions');
  render(<Matching />);
  const demo = within(screen.getByRole('region', { name: 'Wording checker' }));
  expect(screen.getByRole('button', { name: 'Event wording' })).toHaveAttribute('aria-pressed', 'true');
  expect(demo.getByText('Explicitly denied or ruled out')).toBeVisible();
  expect(demo.getByText(/does not cancel a dividend/)).toBeVisible();
  for (const [name, label] of [
    ['Awaiting approval', 'Planned or conditional'],
    ['Suspended', 'Dividend topic · Suspension'],
    ['Cancelled', 'Dividend topic · Cancellation'],
    ['Tender offers', 'Subject identified'],
    ['Exhibit only', 'Subject missing'],
  ]) {
    click(name);
    expect(demo.getByText(label)).toBeVisible();
  }
  const field = demo.getByRole('textbox', { name: 'Announcement wording' });
  fireEvent.change(field, { target: { value: 'The board did not increase the dividend.' } });
  expect(demo.getByText('Explicitly denied or ruled out')).toBeVisible();
  expect(demo.getByText('Dividend topic · Increase')).toBeVisible();
  fireEvent.change(field, { target: { value: '' } });
  expect(demo.getByText(/Choose an example/)).toBeVisible();
  click('Exhibit checks');
  click('Event wording');
  expect(demo.queryByText('Dividend topic · Increase')).toBeNull();
  expect(screen.getByRole('textbox').value).toBe('The board did not declare a dividend.');
});

test('the revised score separates its earlier failure, the 35 known cases and both new subject panels', () => {
  render(<ActionsStudy />);
  const detail = () => within(screen.getByRole('region', { name: 'Check a decision' }));
  const results = within(screen.getByRole('region', { name: 'SEC wording results' }));
  const page = (n) => expect(detail().getByRole('status')).toHaveTextContent('1 of ' + n);
  expect(results.getByText('88 → 97')).toBeVisible();
  expect(results.getByText(/fixed 15 cases and introduced 6 new errors/)).toBeVisible();
  page(31);
  for (const [value, n] of [
    ['fixed', 15],
    ['losses', 6],
    ['negated', 19],
    ['tentative', 22],
    ['unclear', 20],
    ['declare', 19],
    ['cancel', 3],
    ['all', 128],
  ]) {
    pick('Show cases', value);
    page(n);
  }
  const first = detail().getByRole('link', { name: /Filing index/ }).href;
  click('Next');
  expect(detail().getByRole('link', { name: /Filing index/ }).href).not.toBe(first);
  click('Previous');
  expect(detail().getByRole('link', { name: /Filing index/ }).href).toBe(first);
  click(/Earlier wording test/);
  expect(results.getByText('45 → 55')).toBeVisible();
  expect(results.getByText(/failed the 75%/)).toBeVisible();
  page(24);
  click(/Extra subject test/);
  page(22);
  expect(results.getByText('31 → 20')).toBeVisible();
  pick('Show cases', 'unread');
  page(2);
  expect(detail().getAllByText('Counted as an error')).toHaveLength(2);
  pick('Show cases', 'missing');
  page(23);
  click(/First subject test/);
  page(17);
  expect(results.getByText(/only three missing subjects/)).toBeVisible();
  click(/Earlier filings/);
  page(9);
  expect(results.getByText('9 → 0')).toBeVisible();
  click('Next');
  expect(detail().getByRole('heading', { name: 'Broadcom Inc.' })).toBeVisible();
  expect(detail().getByRole('link', { name: /SEC 8-K/ }).href).toMatch(
    /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//
  );
});
