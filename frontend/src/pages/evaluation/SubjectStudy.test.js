import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Matching from './Matching';

const choose = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const visit = (name) => {
  window.history.replaceState(null, '', '#matching/' + name);
  fireEvent(window, new Event('hashchange'));
};
afterEach(() => window.history.replaceState(null, '', '/'));

test('the subject study opens with mistakes, uses the historical name and keeps the original link', () => {
  visit('subjects');
  render(<Matching />);
  const summary = within(screen.getByRole('region', { name: 'Filing subject check' }));
  const examples = within(screen.getByRole('region', { name: 'Subject decisions' }));
  for (const value of ['20 → 9', '4 / 4', '15 → 26']) expect(summary.getByText(value)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Exhibit checks' })).toHaveAttribute('aria-pressed', 'true');
  expect(summary.getByRole('link', { name: /Back to the 54/ })).toHaveAttribute('href', '#matching/exhibits');
  expect(examples.getByRole('status')).toHaveTextContent('1 of 9');
  expect(examples.getAllByText('Unnecessary pause', { exact: true })).toHaveLength(2);
  click('Next');
  expect(examples.getByRole('heading', { name: 'Broadcom Inc.' })).toBeVisible();
  click('Previous');
  for (const [key, n] of [
    ['multi', 12],
    ['gaps', 4],
    ['recovered', 11],
    ['all', 35],
  ]) {
    choose('Show filings', key);
    expect(examples.getByRole('status')).toHaveTextContent('1 of ' + n);
    expect(examples.getByRole('button', { name: 'Previous' })).toBeDisabled();
    if (key === 'gaps') expect(examples.getAllByText('Paused')).toHaveLength(2);
    if (key === 'recovered') expect(examples.getByText('Eligible for review')).toBeVisible();
    choose('Company at filing', String(n - 1));
    expect(examples.getByRole('button', { name: 'Next' })).toBeDisabled();
  }
  expect(examples.getByRole('heading', { name: 'INDIVIOR PLC' })).toBeVisible();
  expect(examples.getByRole('link', { name: /SEC 8-K/ })).toHaveAttribute(
    'href',
    'https://www.sec.gov/Archives/edgar/data/1625297/000162529725000035/a8-k05302025.htm'
  );
  expect(screen.queryByText(/SUPN/)).toBeNull();
});

test('the follow-up stays separate from the 54-pair AI results and works with history navigation', () => {
  visit('exhibits');
  render(<Matching />);
  expect(screen.getByRole('link', { name: /follow-up on 35/ })).toHaveAttribute('href', '#matching/subjects');
  visit('subjects');
  expect(screen.getByText('15 → 26')).toBeVisible();
  expect(screen.queryByText('34 → 52')).toBeNull();
  visit('exhibits');
  expect(screen.getByText('34 → 52')).toBeVisible();
});
