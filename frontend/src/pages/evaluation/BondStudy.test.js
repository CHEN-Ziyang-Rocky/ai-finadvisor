import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Matching from './Matching';

const select = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
test('compare frozen subsets without counting unmatched queries and distinguish screen repair from ranking', () => {
  render(<Matching />);
  const panel = within(screen.getByRole('region', { name: 'Bond ranking study' }));
  expect(panel.getByText('22 → 32')).toBeVisible();
  expect(panel.getByText('31 → 32')).toBeVisible();
  expect(panel.getByText('8 / 40')).toBeVisible();
  fireEvent.click(panel.getByText(/What if we require confirmed repayment priority/));
  expect(panel.getByText(/27 queries still have a qualifying result/)).toBeVisible();
  expect(panel.getByText(/minimum net gain of 6/)).toBeVisible();
  const ref = screen.getByLabelText('Reference filing');
  const first = ref.value;
  click('Next improvement');
  expect(ref.value).not.toEqual(first);
  select('Study sample', 'recent');
  expect(panel.getByText('10 → 15')).toBeVisible();
  expect(panel.getByText('2 / 17')).toBeVisible();
  select('Study sample', 'financial');
  expect(panel.getByText('15 → 23')).toBeVisible();
  select('Study sample', 'other');
  expect(panel.getByText('7 → 9')).toBeVisible();
  select('Study sample', 'corrected');
  select('Match definition', 'rate');
  expect(panel.getByText('29 → 33')).toBeVisible();
  expect(panel.getByText('33 → 33')).toBeVisible();
  select('Reference filing', '0001104659-24-080566');
  const comparison = within(screen.getByRole('region', { name: 'Bond comparison' }));
  expect(comparison.getByText('First match at rank 3')).toBeVisible();
  expect(comparison.getAllByRole('link', { name: /PEP · 2022-07-18/ })).toHaveLength(3);
  fireEvent.click(screen.getByText(/PepsiCo · Why/));
  expect(panel.getByRole('link', { name: /Singapore subsidiary issue/ })).toHaveAttribute(
    'href',
    'https://www.sec.gov/Archives/edgar/data/77476/000110465924024927/tm244508d6_8k.htm'
  );
  expect(panel.getByText('30-year match in first')).toBeVisible();
  select('Match definition', 'basket');
  expect(screen.getByRole('button', { name: 'Next improvement' })).toBeDisabled();
  click('Find past events');
  expect(screen.getByText(/original screen included/)).toBeVisible();
});
test('every evidence subgroup and failure remains inspectable and empty filters are safe', () => {
  render(<Matching />);
  click('Missing evidence');
  expect(screen.getByText('7 → 19')).toBeVisible();
  expect(screen.getByText('32 → 24')).toBeVisible();
  expect(screen.getByText('39 → 43')).toBeVisible();
  const evidence = within(screen.getByRole('region', { name: 'Evidence review' }));
  for (const [name, n] of [
    ['all', 60],
    ['gap', 28],
    ['clear', 32],
    ['gains', 12],
    ['losses', 8],
    ['false', 3],
    ['miss', 4],
    ['invalid', 3],
  ]) {
    select('Evidence filter', name);
    expect(evidence.getByRole('status')).toHaveTextContent('1 of ' + n);
    const links = evidence.getAllByRole('link', { name: /SEC 8-K/ });
    expect(links[0].href).not.toEqual(links[1].href);
    expect(links.every((x) => x.href.startsWith('https://www.sec.gov/Archives/edgar/data/'))).toBe(true);
    click('Next');
    expect(evidence.getByRole('status')).toHaveTextContent('2 of ' + n);
  }
  expect(evidence.getByText('Invalid batch')).toBeVisible();
  select('Filing company', 'CNOB');
  expect(evidence.getByRole('status')).toHaveTextContent('No cases');
  expect(evidence.getByRole('button', { name: 'Next' })).toBeDisabled();
  select('Evidence filter', 'all');
  expect(evidence.getByRole('status')).toHaveTextContent('1 of 6');
});
