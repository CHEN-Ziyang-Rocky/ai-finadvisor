import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import EventResearch from './EventResearch';
import ResearchAgent from './ResearchAgent';
import { eventQuestion, searchEvents, availableSources } from './eventSearch';
import { eventRecord, replay, scenario, snapshotFor } from './eventPortfolio';
import { anchorFor, planFor, symbols, version, otherSymbols } from './generated/match';
import panel from './panels/returns1.json';
import api from '../../api';
import { readExposure } from '../../utils/draft';

jest.mock('../../api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../../utils/draft', () => ({ readExposure: jest.fn() }));
const original = global.fetch;
const publicData = { sources: [], events: [], status: 'ready' };
const caps = { live_enabled: true, provider: 'deepseek' };
const snapshot = { tickers: ['NVDA', 'MSFT', 'UNKNOWN'], weights: [0.2, 0.4, 0.4] };
const h20 = anchorFor('0001045810-25-000082');
const nvidia = 'nvda-export';
const choose = (name) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => publicData });
  api.get.mockResolvedValue({ data: { portfolio: snapshot } });
});
afterEach(() => {
  global.fetch = original;
});

test('Chinese and English intents use the right evidence, handle a specific date and reject guesses', () => {
  const tests = [
    ['如果英伟达再次受到出口限制，组合会受什么影响？', nvidia],
    ['NVIDIA H20 export limits', h20.id],
    [h20.id, h20.id],
    ['Tesla deliveries on 2026-10-02', '0001628280-26-064366'],
    ['英伟达黄仁勋复职公告', '0001045810-26-000090'],
    ['2026-11-12 NVIDIA CEO resignation', '0001045810-26-000082'],
    ['2026年11月12日英伟达黄仁勋辞职公告', '0001045810-26-000082'],
    ['Apple earnings', '0000320193-26-000024'],
    ['苹果财报', '0000320193-26-000024'],
    ['Google antitrust ruling', '0001652044-25-000074'],
  ];
  for (const [q, id] of tests) {
    expect(eventQuestion(q)).toBe(true);
    expect(searchEvents(q, []).matches?.[0].id).toBe(id);
  }
  for (const q of [
    'NVIDIA and Apple announcements',
    'Intel earnings',
    '中国银行新闻',
    'NVIDIA export ban 2019',
    'Apple bankruptcy filing',
    '苹果裁员公告',
    '不要查苹果公告',
    '买入英伟达财报',
    'Predict NVIDIA earnings',
    'Apple earnings and CEO change',
    'NVIDIA exports today',
    'NVDA 2026-12-02 earnings',
    'Apple earnings 2026-01-1',
    '腾讯公告',
    '苹果被法院判决破产公告',
    '苹果与招商银行合作公告',
    '微软宣布裁员公告',
    '英伟达2026年11月11日黄仁勋辞职公告',
    'NVIDIA earnings 2025 and 2026',
    'NVIDIA earnings 0001045810-25-000082',
    'NVDA 2026-04-15 0001045810-25-000082',
    '0001045810-25-000082 or 0001045810-26-000082',
  ]) {
    expect(searchEvents(q, []).error).toBeTruthy();
  }
  expect(eventQuestion('Explain the turnover in my current allocation')).toBe(false);
});
test('a live article cannot supply unrelated evidence for an unknown subject', () => {
  const items = [{ id: '1', ticker: 'AAPL', title: 'Apple sports streaming announcement' }];
  for (const q of ['腾讯公告', '苹果被法院判决破产公告', '苹果与招商银行合作公告', '苹果辞退高管新闻']) {
    const answer = searchEvents(q, items);
    expect(answer.matches).toBeUndefined();
    expect(answer.error).toBeTruthy();
  }
  expect(searchEvents('苹果新闻', items).matches).toEqual(items);
});
test('an unsupported window requires a choice and retains the requested shock', async () => {
  render(<EventResearch question="如果英伟达再次受到出口限制，下跌10%，10个交易日会怎样？" />);
  expect(await screen.findByText(/Choose one supported window/)).toBeVisible();
  expect(screen.queryByText(/Direct portfolio change/)).toBeNull();
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  choose('5D');
  expect(screen.getByText(/20.00% held × -10% = -2.00 pp/)).toBeVisible();
  expect(screen.getByRole('button', { name: '5D' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(3);
  const input = screen.getByLabelText('Search event evidence');
  for (const q of [
    'NVIDIA export restrictions after 5 days or 20 days',
    'NVIDIA export limits 10D',
    'NVIDIA export limits 5-20 days',
    'Apple earnings 2 weeks',
    '英伟达出口限制，十个交易日',
  ]) {
    fireEvent.change(input, { target: { value: q } });
    choose('Find evidence');
    expect(screen.getByText(/Choose one supported window/)).toBeVisible();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  }
  expect(api.post).not.toHaveBeenCalled();
});
test('rejects contrary signs, multiple amounts and malformed percentages before showing a replay', async () => {
  render(<EventResearch eventId={nvidia} requestedHorizon="10" />);
  await screen.findByText(/Choose one supported window/);
  const input = screen.getByLabelText('Search event evidence');
  for (const q of [
    '如果英伟达出口限制，下跌+5%',
    'NVIDIA export limits, rise by -10%',
    '如果英伟达出口限制，下跌10',
    'NVIDIA exports 1,001%',
    'NVDA export +5% or -5%',
    'NVDA export 10%',
  ]) {
    fireEvent.change(input, { target: { value: q } });
    choose('Find evidence');
    expect(screen.getByText(/Choose a single hypothetical move/)).toBeVisible();
    expect(screen.queryByText(/Direct portfolio change/)).toBeNull();
  }
  fireEvent.change(input, {
    target: { value: '如果英伟达再次受到出口限制，上涨０．５％，三个交易日会怎样？' },
  });
  choose('Find evidence');
  expect(screen.getByText(/20.00% held × 0.5% = 0.10 pp/)).toBeVisible();
  expect(screen.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
  expect(api.post).not.toHaveBeenCalled();
});
test('a delayed feed is identified while the archive remains usable', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      ...publicData,
      status: 'partial',
      sources: [
        { ticker: 'NVDA', name: 'SEC EDGAR', ok: true },
        { ticker: 'TSLA', name: 'NHTSA · 2026 Model 3', ok: false },
      ],
    }),
  });
  render(<EventResearch eventId={nvidia} />);
  expect(await screen.findByText(/TSLA · NHTSA · 2026 Model 3/)).toBeVisible();
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(3);
});
test('only exact live SEC document joins, with outages and stale feeds withheld', () => {
  const row = {
    id: 'current',
    kind: 'sec',
    title: '8-K',
    ticker: 'NVDA',
    at: '2025-04-15T21:22:59Z',
    current: true,
    url: h20.url,
  };
  const data = { ...publicData, events: [row, { ...row, current: false }] };
  expect(availableSources(data, false)).toEqual([h20]);
  expect(availableSources(data, true)).toEqual([]);
  expect(availableSources({ ...data, status: 'warming' }, false)).toEqual([]);
  expect(availableSources({ ...data, events: [{ ...row, ticker: 'AAPL' }] }, false)[0].topic).toBeUndefined();
});
test('single-issuer shock uses signed percentage points and optional USD without filling invalid values', () => {
  expect(scenario(0.2, '-7.5', '10000')).toMatchObject({ impact: -1.5, amount: -150 });
  expect(scenario(0.1, '+10', '10000')).toMatchObject({ impact: 1, amount: 100 });
  expect(scenario(1, -100, '')).toMatchObject({ impact: -100, amount: null });
  expect(scenario(0.2, 0, 0)).toMatchObject({ impact: 0, amount: null });
  for (const x of ['', 100.1, -101, 'Infinity', '0e1', 'abc'])
    expect(scenario(0.5, x, 2000).impact).toBeNull();
});
test('replay preserves both share classes and keeps extra positions and unavailable prices separate', () => {
  const state = snapshotFor({
    tickers: ['GOOG', 'GOOGL', 'JPM', 'UNKNOWN'],
    weights: [0.15, 0.2, 0.3, 0.35],
  });
  expect(state.issuers.get('GOOGL').weight).toBeCloseTo(0.35);
  const issuer = anchorFor('0001652044-25-000074');
  const result = replay(state, issuer, 1, panel);
  const moves = issuer.windows[1].moves;
  const direct = 0.15 * moves[symbols.indexOf('GOOG')] + 0.2 * moves[symbols.indexOf('GOOGL')];
  expect(result.issuer).toBeCloseTo(direct, 9);
  expect(result.coverage).toBeCloseTo(0.65);
  expect(result.outside).toEqual(['UNKNOWN']);
  expect(result.total).toBeCloseTo(
    direct + (0.3 * panel.moves[issuer.base][otherSymbols.indexOf('JPM')]) / 1e6,
    8
  );
  for (const invalid of [null, { ...panel, horizon: 5 }, { ...panel, vintage: version - 1 }]) {
    expect(replay(state, issuer, 1, invalid).total).toBeCloseTo(direct, 9);
  }
  expect(replay(snapshotFor({ tickers: ['UNKNOWN'], weights: [1] }), issuer, 1).total).toBeNull();
  expect(replay(state, anchorFor('0001045810-26-000090'), 20, panel)).toBeNull();
  for (const tickers of [
    ['AAPL', 'AAPL'],
    ['BK', 'BNY'],
    ['', 'AAPL'],
    ['wrong', 'NVDA'],
  ])
    expect(snapshotFor({ tickers, weights: [0.3, 0.7] })).toBeNull();
  expect(snapshotFor({ tickers: ['AAPL', 'MSFT'], weights: [0.9, 0.9] })).toBeNull();
});
test('free text question routes locally, carrying a requested horizon and shock but never auto-invoking a model', async () => {
  render(<ResearchAgent capabilities={caps} />);
  const question = screen.getByLabelText('Research question');
  fireEvent.change(question, { target: { value: '如果英伟达再次受到出口限制，下跌10%，5个交易日会怎样？' } });
  fireEvent.submit(question.closest('form'));
  expect(await screen.findByText(/20.00% held × -10% = -2.00 pp/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '5D' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(3);
  fireEvent.change(screen.getByLabelText('Portfolio value (USD)'), { target: { value: '5000' } });
  expect(screen.getByText('-$100.00 on $5,000.00')).toBeVisible();
  expect(screen.getAllByText(/60.00% covered/)).toHaveLength(3);
  expect(api.post).not.toHaveBeenCalled();
});
test('a pending or mismatched model response cannot relabel another horizon', async () => {
  let done;
  api.post.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve;
      })
  );
  render(<EventResearch eventId={nvidia} capabilities={caps} />);
  const name = 'Review comparisons with deepseek';
  await screen.findByRole('button', { name });
  choose(name);
  expect(api.post).toHaveBeenCalledWith(
    '/assistant/agent',
    { kind: 'event_risk', event_id: nvidia, horizon: 1, mode: 'llm', consent: true },
    expect.any(Object)
  );
  choose('5D');
  done({
    data: {
      kind: 'event_risk',
      event_id: nvidia,
      horizon: 1,
      reviews: planFor(nvidia, 1).history.map((r) => ({ id: r.id, assessment: 'similar' })),
    },
  });
  api.post.mockResolvedValueOnce({
    data: {
      kind: 'event_risk',
      event_id: nvidia,
      horizon: 5,
      reviews: [{ id: 'unrelated', assessment: 'similar' }],
    },
  });
  choose(name);
  expect(await screen.findByRole('alert')).toHaveTextContent('AI review unavailable');
  expect(screen.queryByText(/AI review ·/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(3);
});
test('a temporary portfolio can replay additional stocks without renormalization or a portfolio read', async () => {
  readExposure.mockReturnValue({
    label: 'Custom non-sample weights',
    portfolio: { tickers: ['JPM', 'NVDA'], weights: [0.8, 0.2] },
  });
  render(<EventResearch eventId={h20.id} exposure="temporary" />);
  const card = await screen.findByRole('article', { name: 'Selected event 2025-04-15' });
  const replayData = replay(snapshotFor(readExposure.mock.results[0].value.portfolio), h20, 1, panel);
  expect(within(card).getByText(replayData.total.toFixed(2) + '%')).toBeVisible();
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(2);
  expect(screen.getByText('Custom non-sample weights')).toBeVisible();
  expect(api.get).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});
test('leadership episode shows the later announcement without using it as a precedent', async () => {
  render(<EventResearch eventId="0001045810-26-000082" capabilities={caps} />);
  const notice = await screen.findByText(/Later update/);
  expect(notice.parentElement).toHaveTextContent('reinstated');
  expect(screen.getByText(/No comparable earlier/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Review comparisons/ })).not.toBeInTheDocument();
  choose('Tesla deliveries');
  expect(screen.getByText(/No direct position in TSLA/)).toBeInTheDocument();
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(3);
});
test('selecting an indexed filing works while fresh feeds are unavailable', async () => {
  global.fetch.mockRejectedValueOnce(Error('offline'));
  render(<EventResearch />);
  await screen.findByRole('alert');
  choose('Apple earnings');
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(3);
  fireEvent.change(screen.getByLabelText('Filter announcements by company'), { target: { value: 'GOOGL' } });
  const picker = screen.getByLabelText('Choose announcement');
  expect([...picker.options].filter((x) => x.value).every((x) => x.text.startsWith('GOOGL'))).toBe(true);
  expect(api.post).not.toHaveBeenCalled();
});
test('an observed move can be reused on one issuer without carrying over the other price changes', async () => {
  render(<EventResearch eventId={nvidia} />);
  const action = await screen.findByRole('button', { name: 'Test -6.87% on NVDA alone' });
  fireEvent.change(screen.getByLabelText('Portfolio value (USD)'), { target: { value: '10000' } });
  fireEvent.click(action);
  expect(screen.getByText('20.00% held × -6.87% = -1.37 pp')).toBeVisible();
  expect(screen.getByText('-$137.40 on $10,000.00')).toBeVisible();
  expect(screen.getByLabelText('Direct stock scenario')).toHaveFocus();
  expect(screen.getByText(/Reusing the rounded/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Change (%)'), { target: { value: '5' } });
  expect(screen.queryByText(/Reusing the rounded/)).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});
test('tiny optimizer residuals do not create fictional holdings', () => {
  expect(snapshotFor({ tickers: ['AAPL', 'TSLA'], weights: [1, 1e-17] }).issuers.has('TSLA')).toBe(false);
});
test('receipt can reconstruct the replay and omits unneeded private inputs', () => {
  const { eventRecord } = require('./eventPortfolio');
  const plan = planFor(nvidia, 1);
  const record = eventRecord(
    plan,
    snapshotFor(snapshot),
    null,
    { move: '-3', capital: '884422', question: 'private prompt' },
    []
  );
  expect(record.market_data.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(record.comparisons[0].source.id).toBe(h20.id);
  expect(record.selected_outcome).toBeNull();
  expect(record.shock.impact_pp).toBeCloseTo(-0.6);
  const { total, parts } = record.comparisons[0].outcome;
  expect(parts.reduce((n, p) => n + p.weight * (p.change ?? 0), 0)).toBeCloseTo(total, 10);
  expect(JSON.stringify(record)).not.toMatch(/884422|private prompt|authToken/);
});
test('only an explicit public review adds labels to the exact citations, keeping all replay values intact', async () => {
  const plan = planFor(nvidia, 1);
  api.post.mockResolvedValueOnce({
    data: {
      kind: 'event_risk',
      event_id: nvidia,
      horizon: 1,
      model: 'deepseek-flash',
      reviews: plan.history.map((x) => ({ id: x.id, assessment: 'similar', basis: 'model' })),
    },
  });
  render(<EventResearch eventId={nvidia} capabilities={caps} />);
  const button = await screen.findByRole('button', { name: 'Review comparisons with deepseek' });
  const before = screen.getAllByText('Portfolio replay').map((x) => x.textContent);
  fireEvent.click(button);
  expect(await screen.findAllByText('AI review · Similar disclosure')).toHaveLength(3);
  expect(screen.getAllByText('Portfolio replay').map((x) => x.textContent)).toEqual(before);
  expect(api.post).toHaveBeenCalledTimes(1);
});

test('filing status blocks a flagged reference before portfolio or model review, and filters an earlier comparison', async () => {
  const filingGuard = { held: [h20.id], related: {} };
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ ...publicData, filingGuard }) });
  const view = render(<EventResearch eventId={h20.id} capabilities={caps} />);
  expect(await screen.findByText(/Comparisons are paused/)).toBeVisible();
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  view.unmount();
  render(<EventResearch eventId={nvidia} capabilities={caps} requestedHorizon="5" />);
  await screen.findByText(
    /held for verification|pending verification|exclud.*verification|awaiting verification|under review/i
  );
  expect(screen.getAllByRole('article', { name: /Prior event/ })).toHaveLength(2);
  expect(api.post).not.toHaveBeenCalled();
});
test('quarterly deliveries cite the denominator and export the same numbers without calling a model', async () => {
  const id = '0001628280-26-064366';
  render(<EventResearch eventId={id} capabilities={caps} requestedHorizon="5" />);
  const figures = within(await screen.findByRole('region', { name: 'Quarterly delivery figures' }));
  for (const value of ['486,532', '464,391', '13.7 GWh', '+1.33%', '-2.13%'])
    expect(figures.getByText(value)).toBeVisible();
  fireEvent.click(figures.getByText('How we compare quarters'));
  expect(figures.getByText(/486,532 − 480,126/)).toBeVisible();
  expect(figures.getByText(/486,532 − 497,099/)).toBeVisible();
  const data = eventRecord(planFor(id, 5), null, null, { move: '-5' }, []).delivery_comparison;
  expect(data.current.delivered).toBe(486532);
  expect(data.previousYear.fraction).toBe(-10567 / 497099);
  expect(figures.getByRole('link', { name: /Q3 2025/ })).toHaveAttribute(
    'href',
    data.previousYear.previous.url
  );
  expect(api.post).not.toHaveBeenCalled();
});

test('a held source is omitted even if it is outside the three historical return windows', async () => {
  const id = '0001628280-26-064366';
  const plan = planFor(id, 1);
  const guard = { held: ['0001628280-25-043530'], related: {} };
  expect(plan.history.map((r) => r.id)).not.toContain(guard.held[0]);
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ ...publicData, filingGuard: guard }) });
  render(<EventResearch eventId={id} />);
  const facts = within(await screen.findByRole('region', { name: 'Quarterly delivery figures' }));
  expect(facts.getByText('No verified comparison')).toBeVisible();
  expect(facts.queryByText('-2.13%')).toBeNull();
  expect(facts.getByText('+1.33%')).toBeVisible();
  const data = eventRecord(plan, null, null, { move: '-5' }, [], guard);
  expect(data.delivery_comparison.previousYear).toBeNull();
  expect(JSON.stringify(data)).not.toContain(guard.held[0]);
});

test('a reviewed supplement stays reachable from the original announcement', async () => {
  const id = '0001140361-26-015711',
    notice = '0001140361-26-035325';
  global.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ ...publicData, filingGuard: { held: [], related: { [id]: [notice] } } }),
  });
  render(<EventResearch eventId={id} />);
  expect(await screen.findByRole('link', { name: /Review the original and update/ })).toHaveAttribute(
    'href',
    '/events#history/' + notice
  );
  expect(api.post).not.toHaveBeenCalled();
});
test('currency filters bind typed searches to the whole verified issue and preserve the accession', () => {
  for (const [q, id] of [
    ['Amazon USD bonds', '0001104659-26-082293'],
    ['Amazon US$ bonds', '0001104659-26-082293'],
    ['亚马逊2026年7月美元计价票据', '0001104659-26-082293'],
    ['All Alphabet euro-denominated notes', '0001193125-26-449835'],
    ['亚马逊美元债券', '0001104659-26-082293'],
    ['谷歌欧元发债', '0001193125-26-449835'],
    ['Alphabet EUR bonds', '0001193125-26-449835'],
    ['Alphabet EUR and CAD bonds', '0001193125-26-216986'],
    ['Google JPY notes', '0001193125-26-234488'],
    ['Amazon C$ bonds', '0001104659-26-073562'],
  ]) {
    expect(eventQuestion(q)).toBe(true);
    expect(searchEvents(q, []).matches?.[0].id).toEqual(id);
  }
  for (const q of [
    'Amazon CHF bonds',
    'Apple KRW bonds',
    'Amazon USD and SEK bonds',
    '谷歌美元或欧元债券',
    'Amazon dollar bonds',
    'Amazon EUR bonds 0001104659-26-082293',
    'Amazon EUR or USD bonds',
    'Alphabet JPY bonds 2025',
    'Apple EUR bonds',
    '不要查谷歌欧元债券',
  ]) {
    expect(searchEvents(q, []).error).toBeTruthy();
  }
});
test('one-click examples show the real SEC basis, partial overlap and an auditable export without a POST', async () => {
  render(<EventResearch eventId={nvidia} />);
  await screen.findByRole('button', { name: 'Amazon USD bonds' });
  choose('Amazon USD bonds');
  choose('5D');
  expect(screen.getAllByRole('article', { name: /Prior event/ })[0]).toHaveAccessibleName(
    'Prior event 2026-03-13'
  );
  expect(screen.getByText(/Different currencies · context only/)).toBeVisible();
  choose('Alphabet EUR bonds');
  const best = screen.getAllByRole('article', { name: /Prior event/ })[0];
  expect(best).toHaveAccessibleName('Prior event 2025-05-06');
  expect(within(best).getByText('EUR · Same currencies')).toBeVisible();
  expect(within(best).getByText(/Fixed rate · Priority unconfirmed/)).toBeVisible();
  expect(within(best).getByText(/Different rate type/)).toHaveTextContent('Priority comparison unavailable');
  expect(screen.getAllByText(/Some currencies in common/)).toHaveLength(2);
  const output = eventRecord(planFor('0001193125-26-449835', 5), null, null, { move: '-5' }, []);
  expect(output.anchor.note_currencies).toEqual(['EUR']);
  expect(output.anchor.note_terms).toEqual({
    structure: 'floating',
    lastDue: 2045,
    priority: 'senior',
    years: 19,
  });
  expect(output.comparisons[0].term_relation).toEqual({ tier: 'unknown', sameRate: false, distance: 10 });
  expect(output.matching.note_basis).toMatch(/Calendar estimates/);
  expect(output.comparisons.map((r) => [r.rank, r.currency_relation])).toEqual([
    [1, 'exact'],
    [2, 'partial'],
    [3, 'partial'],
  ]);
  expect(output.used_outcome_for_matching).toBe(false);
  expect(output.matching.order).toMatch(/Full note currency set/);
  expect(api.post).not.toHaveBeenCalled();
});

test('verified Alphabet dividend examples support date searches and never confirm receipt', async () => {
  const id = '0001652044-25-000040';
  for (const [q, n] of [
    ['Alphabet dividend', 3],
    ['Alphabet declarations of dividends', 2],
    ['谷歌分红', 3],
    ['GOOG dividends 2025-02', 1],
    ['GOOGL dividends', 3],
    ['谷歌2025年4月股息', 1],
  ]) {
    expect(eventQuestion(q)).toBe(true);
    expect(searchEvents(q, []).matches?.length).toBe(n);
  }
  for (const q of [
    'Google dividend cancellation',
    'Google has not declared a dividend',
    '谷歌取消分红',
    'Alphabet declared dividend 2025-02',
    'Apple dividend 2025-04',
    'Alphabet dividend 2026',
    'Alphabet increase in dividends',
    'Alphabet dividends received',
  ]) {
    expect(searchEvents(q, []).matches).toBeUndefined();
  }
  expect(searchEvents('Alphabet dividend 2025-04', [], null, { held: [id] }).matches).toBeUndefined();
  render(<EventResearch eventId={id} capabilities={caps} requestedHorizon="5" />);
  const f = within(await screen.findByRole('region', { name: 'Dividend notice' }));
  for (const value of ['$0.21', '2025-06-09', '2025-06-16']) expect(f.getByText(value)).toBeVisible();
  expect(f.getByText(/does not confirm payment/)).toBeVisible();
  const plan = planFor(id, 5);
  const evidence = eventRecord(plan, null, null, { move: '-5' }, []).anchor.dividend_notice;
  expect(evidence).toMatchObject({
    action: 'declare',
    cents: 21,
    recordDate: '2025-06-09',
    payableDate: '2025-06-16',
    currency: 'USD',
    paymentConfirmed: false,
  });
  expect(f.getByRole('link', { name: /SEC Item/ })).toHaveAttribute('href', evidence.primary);
  expect(f.getByRole('link', { name: /How we check/ })).toHaveAttribute(
    'href',
    '/evaluation#matching/actions'
  );
  expect(
    eventRecord(plan, null, null, { move: '-5' }, [], { held: [id] }).anchor.dividend_notice
  ).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

test('a future intention carries the same caution in local replay and the record', async () => {
  const id = '0001045810-26-000060';
  render(<EventResearch eventId={id} requestedHorizon="5" />);
  const record = eventRecord(planFor(id, 5), null, null, { move: '-5' }, []);
  const caution = record.comparisons[0].wording_caution;
  expect(caution).toMatch(/plan or condition/);
  expect(await screen.findByText(/Verify whether the underlying event/)).toBeVisible();
  expect(api.post).not.toHaveBeenCalled();
});
