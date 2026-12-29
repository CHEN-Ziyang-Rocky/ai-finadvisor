import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Matching from './Matching';

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const select = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
test('separate a local pause from the answer after restoring an attachment', () => {
  render(<Matching />);
  click('Exhibit checks');
  const summary = within(screen.getByRole('region', { name: 'Exhibit evidence study' }));
  for (const stat of ['34 → 52', '3 → 0', '18 → 12']) expect(summary.getByText(stat)).toBeVisible();
  expect(summary.getByText(/Attachment-based AI review stays off/)).toBeVisible();
  fireEvent.click(summary.getByText(/Compare errors on the same/));
  expect(summary.getByText(/at least 14 more correct decisions/)).toBeVisible();
  fireEvent.click(summary.getByText(/Sample, model cost and limitations/));
  expect(summary.getByText(/5 of 14 deliberately shortened/)).toBeVisible();
  expect(summary.getByRole('link', { name: /compare Tesla deliveries/ })).toHaveAttribute(
    'href',
    '/tools/assistant?event=0001628280-26-064366&sessions=5'
  );
  const r = within(screen.getByRole('region', { name: 'Exhibit comparison' }));
  expect(r.getByRole('status')).toHaveTextContent('1 of 3');
  expect(r.getByRole('heading', { name: 'Reference · FCAP' })).toBeVisible();
  click('Next');
  expect(r.getByText(/Our study groups a declaration/)).toBeVisible();
  expect(r.getByText(/Local check · AI skipped/)).toBeVisible();
  expect(r.getByText(/Differs from project label · Comparable/)).toBeVisible();
  expect(r.getAllByRole('link', { name: /SEC Exhibit/ })).toHaveLength(2);
  click('Next');
  expect(r.getByText(/One release names an executive/)).toBeVisible();
  expect(r.getByRole('button', { name: 'Next' })).toBeDisabled();
  for (const [key, count] of [
    ['recovered', 27],
    ['complete', 27],
    ['misses', 3],
    ['all', 54],
    ['losses', 1],
  ]) {
    select('Cases to review', key);
    expect(r.getByRole('status')).toHaveTextContent('1 of ' + count);
    expect(r.getByRole('button', { name: 'Previous' })).toBeDisabled();
  }
  expect(r.getByText(/A regression on a clear pair/)).toBeVisible();
  expect(r.queryAllByRole('link', { name: /SEC Exhibit/ })).toHaveLength(0);
  select('Cases to review', 'all');
  select('Filing pair', '53');
  expect(r.getByRole('status')).toHaveTextContent('54 of 54');
});
test('new attachments are optional and cannot rewrite the earlier primary-only experiment', () => {
  render(<Matching />);
  click('Missing evidence');
  const r = within(screen.getByRole('region', { name: 'Evidence review' }));
  expect(r.queryByRole('link', { name: /SEC Exhibit/ })).toBeNull();
  fireEvent.click(r.getAllByRole('button', { name: 'What was in the attachment?' })[0]);
  expect(r.getByRole('link', { name: /SEC Exhibit/ }).href).toMatch(
    /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//
  );
  expect(r.getByText(/Neither prompt received/)).toBeVisible();
  click('Next');
  expect(r.queryByRole('link', { name: /SEC Exhibit/ })).toBeNull();
  expect(screen.getByText('39 → 43')).toBeVisible();
});
