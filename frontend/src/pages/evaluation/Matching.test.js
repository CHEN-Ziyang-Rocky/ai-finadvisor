import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Matching from './Matching';
test('shows full and shortlisted denominators, then allows inspection of reference and model mistakes', () => {
  render(<Matching />);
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
