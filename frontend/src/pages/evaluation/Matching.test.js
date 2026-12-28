import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Matching from './Matching';
test('shows full and shortlisted denominators, then allows inspection of reference and model mistakes', () => {
  render(<Matching />);
  fireEvent.click(screen.getByRole('button', { name: 'Original benchmark' }));
  expect(screen.getByText('81 of 84 pairs correct')).toBeVisible();
  expect(screen.getByText('77 of 84 decisions')).toBeVisible();
  expect(screen.getByText(/26 of the 28 reference matches/)).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('3 of 84 pairs');
  const evidence = within(screen.getByRole('region', { name: 'Comparison evidence' }));
  fireEvent.change(screen.getByLabelText('Test company'), { target: { value: 'GOOGL' } });
  expect(screen.getByRole('status')).toHaveTextContent('1 of 84 pairs');
  fireEvent.click(evidence.getByText('False match'));
  expect(evidence.getByText('Different scope')).toBeVisible();
  const sources = evidence.getAllByRole('link', { name: /8-K · Item/ });
  expect(sources).toHaveLength(2);
  expect(sources[0].href).not.toBe(sources[1].href);
  for (const link of sources)
    expect(link.href).toMatch(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/1652044\//);
  fireEvent.change(screen.getByLabelText('Test company'), { target: { value: 'AAPL' } });
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  const filter = screen.getByLabelText('Decision filter');
  for (const [value, count] of [
    ['all', 84],
    ['strict', 7],
    ['picked', 39],
    ['missed', 2],
  ]) {
    fireEvent.change(filter, { target: { value } });
    expect(screen.getByRole('status')).toHaveTextContent(count + ' of 84 pairs');
  }
});
test('external ranks count no-history queries separately and show the stricter miss', () => {
  render(<Matching />);
  fireEvent.click(screen.getByRole('button', { name: 'Find past events' }));
  const panel = within(screen.getByRole('region', { name: 'Retrieval results' }));
  expect(panel.getByText('20 → 36')).toBeVisible();
  expect(panel.getByText('30 → 36')).toBeVisible();
  expect(panel.getByText('13 / 49')).toBeVisible();
  fireEvent.change(panel.getByLabelText('What counts as a match?'), { target: { value: 'rates' } });
  expect(panel.getByText('24 → 32')).toBeVisible();
  const details = within(screen.getByRole('region', { name: 'Rank comparison' }));
  expect(details.getByText(/A relevant filing is missing/)).toBeVisible();
  expect(details.getByRole('link', { name: /Check the earlier issue/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/77476/000110465922080534/')
  );
  fireEvent.change(panel.getByLabelText('Candidate history'), { target: { value: 'bounded' } });
  expect(panel.getByText('17 → 19')).toBeVisible();
  expect(screen.queryByText(/A relevant filing is missing/)).toBeNull();
  expect(screen.getByRole('link', { name: /Replay AMZN/ })).toHaveAttribute(
    'href',
    '/tools/assistant?event=0001104659-26-082293&sessions=5'
  );
  expect(screen.getByRole('link', { name: /Replay GOOGL/ })).toHaveAttribute(
    'href',
    '/tools/assistant?event=0001193125-26-449835&sessions=5'
  );
});
test('external reviewer separates missing bodies, shortened views, mixed cases and losses', () => {
  render(<Matching />);
  fireEvent.click(screen.getByRole('button', { name: 'AI review' }));
  expect(screen.getByText('70 → 70')).toBeVisible();
  expect(screen.getByText('13 → 21')).toBeVisible();
  const p = within(screen.getByRole('region', { name: 'External decisions' }));
  const select = p.getByLabelText('External decision filter');
  for (const [key, n] of [
    ['changed', 16],
    ['gained', 8],
    ['lost', 8],
    ['mixed', 23],
    ['all', 84],
    ['unclear', 22],
    ['natural', 8],
    ['shortened', 14],
  ]) {
    fireEvent.change(select, { target: { value: key } });
    expect(p.getByText('1 of ' + n)).toBeVisible();
    expect(p.getAllByRole('link', { name: /SEC 8-K/ })).toHaveLength(2);
    fireEvent.click(p.getByRole('button', { name: 'Next' }));
    expect(p.getByText('2 of ' + n)).toBeVisible();
  }
  expect(p.getByText(/Controlled test/)).toBeVisible();
  expect(p.getByText(/Longer summary hidden/)).toBeVisible();
});
test('issuer breakdowns change with the eligibility rules and distinguish the single exhibit-only issuer', () => {
  render(<Matching />);
  fireEvent.click(screen.getByRole('button', { name: 'Find past events' }));
  fireEvent.click(screen.getByText('Top-three matches by issuer'));
  expect(screen.getByText(/Of 11 issuers, 5 improved/)).toHaveTextContent(
    'smallest net change in top-three hits is 4.'
  );
  fireEvent.change(screen.getByLabelText('What counts as a match?'), { target: { value: 'rates' } });
  expect(screen.getByText(/Of 11 issuers, 6 improved/)).toHaveTextContent(
    'smallest net change in top-three hits is 6.'
  );
  fireEvent.change(screen.getByLabelText('Candidate history'), { target: { value: 'bounded' } });
  expect(screen.getByText(/Of 9 issuers, 2 improved/)).toHaveTextContent(
    'smallest net change in top-three hits is 1.'
  );
  fireEvent.change(screen.getByLabelText('What counts as a match?'), { target: { value: 'currency' } });
  expect(screen.getByText(/Of 9 issuers, 1 improved/)).toHaveTextContent(
    'smallest net change in top-three hits is 0.'
  );
  fireEvent.click(screen.getByRole('button', { name: 'AI review' }));
  expect(screen.getByText(/All eight exhibit-only pairs came from Verizon/)).toBeVisible();
  fireEvent.click(screen.getByText('AI decisions by issuer'));
  expect(screen.getByText(/Of 9 issuers, 1 improved/)).toHaveTextContent(
    '64/72 correct and the candidate got 60/72'
  );
  const table = within(screen.getByRole('table', { name: 'Correct labels by company' }));
  expect(table.getByRole('row', { name: 'VZ 6/12 10/12' })).toBeVisible();
  const evidence = within(screen.getByRole('region', { name: 'External decisions' }));
  const issuer = evidence.getByLabelText('Review company');
  fireEvent.change(evidence.getByLabelText('External decision filter'), { target: { value: 'natural' } });
  fireEvent.click(evidence.getByRole('button', { name: 'Next' }));
  fireEvent.change(issuer, { target: { value: 'VZ' } });
  expect(evidence.getByText('1 of 8')).toBeVisible();
  fireEvent.change(issuer, { target: { value: 'PG' } });
  expect(evidence.queryAllByRole('link')).toHaveLength(0);
  fireEvent.click(evidence.getByRole('button', { name: 'See all pairs for PG' }));
  expect(evidence.getByText('1 of 9')).toBeVisible();
  expect(evidence.getAllByText(/· PG ·/)).toHaveLength(2);
  expect(screen.getByText('70 → 70')).toBeVisible();
});
