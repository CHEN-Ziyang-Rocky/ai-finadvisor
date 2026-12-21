import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Events, { statistics } from './Events';
import snapshot from './events.json';

test('horizons and filters update descriptive returns without silently fixing empty selections', () => {
  render(<Events />);
  expect(screen.getByText('13 / 28')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '20D' }));
  expect(screen.getByText('14 / 28')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Stock'), { target: { value: 'AAPL' } });
  fireEvent.change(screen.getByLabelText('AI tone'), { target: { value: 'negative' } });
  expect(screen.getByText(/No events match both/)).toBeVisible();
  fireEvent.click(screen.getByText(/Inspect the META disagreement/));
  expect(screen.getByText(/META · 2025-04-30/)).toBeVisible();
  expect(screen.getByText(/Disagreement/)).toBeVisible();
  expect(screen.getByText(/SEC earnings release/).href).toMatch(
    /^https:\/\/www.sec.gov\/Archives\/edgar\//
  );
});
test('tone and market outcomes stay separate, even samples use both middle events', () => {
  const rows = snapshot.results.filter((r) => r.tone === 'positive');
  expect(rows).toHaveLength(11);
  expect(statistics(rows, 1).wins).toBe(4);
  expect(statistics(snapshot.results, 1).median).toBeCloseTo(-0.465, 2);
  expect(statistics([], 5)).toBeNull();
});
test('disclosure categories and filing clocks are separate from the fixed earnings benchmark', () => {
  render(<Events />);
  fireEvent.click(screen.getByRole('button', { name: 'Other filings · 44' }));
  expect(screen.getByText(/Before open.*2024-12-31.*2025-01-02/)).toBeVisible();
  expect(screen.queryByLabelText('AI tone')).toBeNull();
  expect(screen.queryByText('One excerpt from the release')).toBeNull();
  fireEvent.change(screen.getByLabelText('Stock'), { target: { value: 'NVDA' } });
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'Legal & policy' } });
  fireEvent.click(screen.getByRole('button', { name: /H20 chip/ }));
  expect(screen.getByText('-4.68 pp excess')).toBeVisible();
  expect(screen.getByText(/SEC Form 8-K/).href).toMatch(/000104581025000082/);
  expect(screen.getByText('27 / 28')).toBeVisible();
  expect(screen.getByText(/41\/42 fields.*42\/42/)).toBeVisible();
  fireEvent.click(screen.getByText(/Inspect the META disagreement/));
  expect(screen.getByText('META · 2025-04-30')).toBeVisible();
  expect(screen.getByLabelText('Stock')).toHaveValue('');
  expect(screen.getByLabelText('AI tone')).toHaveValue('');
});
test('compare all four market-model windows and preserve the statement discrepancy', () => {
  render(<Events />);
  fireEvent.click(screen.getByRole('button', { name: '20D' }));
  fireEvent.click(screen.getByText(/Does adjusting for market/));
  expect(screen.getByText(/For 5 of 28 disclosures/)).toBeVisible();
  fireEvent.click(screen.getByText(/Compare horizons/));
  expect(screen.getAllByRole('row')).toHaveLength(5);
  fireEvent.click(screen.getByText(/Why the \$1 million/));
  expect(screen.getByText(/113,828.*113,829/, { selector: 'p' })).toBeVisible();
  expect(screen.getByText('Q4 release').href).toContain('/000165204426000012/');
  expect(screen.getByText('annual total').href).toContain('/000165204426000018/');
});
test('permalinks select only known filings and valid horizons', () => {
  const { unmount } = render(<Events path="#events/0001045810-25-000082/20" />);
  expect(screen.getByText('NVDA · 2025-04-15')).toBeVisible();
  expect(screen.getByText('+10.56 pp excess')).toBeVisible();
  expect(screen.getByText(/Link to this 20D/)).toHaveAttribute('href', '#events/0001045810-25-000082/20');
  unmount();
  render(<Events path="#events/unknown/200" />);
  expect(screen.getByText('13 / 28')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Try NVIDIA/ }));
  expect(screen.getByText('NVDA · 2025-04-15')).toBeVisible();
  expect(screen.getByText('-4.68 pp excess')).toBeVisible();
});
