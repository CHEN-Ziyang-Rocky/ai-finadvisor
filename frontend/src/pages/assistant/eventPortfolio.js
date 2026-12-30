import { holdingsSummary } from '../../components/research/RiskCheck';
import { deliveryComparison, dividendNotice } from './generated/evidence';
import { wordingNote } from './generated/reading';
import {
  events,
  symbols,
  aliases,
  otherSymbols,
  version,
  priceSha256,
  lastClose,
  filingCutoff,
  currenciesFor,
  currencyRelation,
  termsFor,
  termRelation,
} from './generated/match';

export const priceSource =
  'https://www.kaggle.com/datasets/yash16jr/s-and-p500-daily-update-dataset/versions/' + version;
const issuerFor = (t) => (t === 'GOOG' ? 'GOOGL' : t);

export function snapshotFor(portfolio) {
  if (
    !Array.isArray(portfolio?.tickers) ||
    portfolio.tickers.some((t) => typeof t !== 'string' || !/^[A-Z][A-Z0-9.-]{0,19}$/.test(t))
  )
    return null;
  const summary = holdingsSummary(portfolio.tickers, portfolio.weights);
  if (!summary) return null;
  const names = portfolio.tickers.map((t) => aliases[t] || t);
  if (new Set(names).size !== names.length) return null;
  const positions = summary.held.map(({ ticker, w }) => ({
    ticker,
    weight: w,
    issuer: issuerFor(ticker),
    index: symbols.indexOf(ticker),
    extra: otherSymbols.indexOf(aliases[ticker] || ticker),
  }));
  const issuers = new Map();

  for (const p of positions) {
    if (p.index === -1) continue;
    const exposure = issuers.get(p.issuer) || { weight: 0, tickers: [] };
    exposure.weight += p.weight;
    exposure.tickers.push(p.ticker);
    issuers.set(p.issuer, exposure);
  }
  return { positions, issuers, extended: positions.some((p) => p.extra !== -1) };
}

// Weights are proportions. Moves are percentages. Contributions are percentage points.
export function replay(snapshot, row, horizon, panel) {
  const window = row.windows?.[horizon];
  if (
    !window ||
    !Array.isArray(window.moves) ||
    window.moves.length !== symbols.length ||
    window.moves.some((x) => !Number.isFinite(x) || x < -100)
  )
    return null;
  const move = window.moves[symbols.indexOf(row.ticker)];
  if (!Number.isFinite(move)) return null;
  const base = { move, end: window.end, issuer: null, total: null, parts: [] };
  if (!snapshot) return base;
  const extraMoves =
    panel?.vintage === version && panel?.horizon === horizon ? panel?.moves?.[row.base] : null;
  const outside = [];
  let coverage = 0;
  const parts = snapshot.positions.map(({ ticker, issuer, index, weight, extra }) => {
    const value = extraMoves?.length === otherSymbols.length ? extraMoves[extra] : null;
    const change =
      index >= 0 ? window.moves[index] : Number.isSafeInteger(value) && value >= -1e8 ? value / 1e6 : null;
    if (change == null) outside.push(ticker);
    else coverage += weight;
    return { ticker, issuer, weight, change, pp: weight * (change ?? 0) };
  });
  if (!coverage) return { ...base, coverage, outside };
  return {
    ...base,
    coverage,
    outside,
    parts,
    total: parts.reduce((n, x) => n + x.pp, 0),
    issuer: parts.reduce((n, x) => (x.issuer === row.ticker ? n + x.pp : n), 0),
  };
}

export function scenario(weight, delta, capital) {
  const parse = (s, min, max) => {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(String(s).trim())) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  const move = parse(delta, -100, 100);
  const usd = parse(capital, 0.01, 1e12);
  const impact =
    Number.isFinite(weight) && weight >= 0 && weight <= 1.000001 && move != null ? weight * move : null;
  return { move, usd, impact, amount: impact == null || usd == null ? null : (impact * usd) / 100 };
}

// Export only the public evidence and the user's current weights. No account,
// typed question, dollar balance or session handle belongs in the file.
export function eventRecord(plan, snapshot, panel, trial, reviews, guard) {
  const { anchor, history, related, skipped, horizon, date } = plan;
  const describe = (row) => {
    const payout = dividendNotice(row, guard);
    const {
      id,
      ticker,
      topic,
      at,
      title,
      items,
      url,
      sha256,
      supplement,
      supplementSha256,
      additional,
      hypothetical,
    } = row;
    return {
      id,
      ticker,
      topic,
      at,
      title,
      items,
      url,
      sha256,
      supplement,
      supplementSha256,
      additional,
      hypothetical,
      ...(payout
        ? {
            dividend_notice: {
              ...payout,
              meaning:
                'Amount in US cents per share. The payable date is scheduled. Payment has not been verified.',
            },
          }
        : {}),
      ...(topic === 'notes'
        ? {
            note_currencies: currenciesFor({ id, topic }),
            note_terms: termsFor({ id, topic, at }),
          }
        : {}),
    };
  };
  const record = (row) => ({
    source: describe(row),
    starting_close: row.base,
    outcome: replay(snapshot, row, horizon, panel),
  });
  const weight = snapshot?.issuers.get(anchor.ticker)?.weight;
  const shock = scenario(weight, trial.move, null);
  const facts = deliveryComparison(anchor, events, guard);
  return {
    calculation: { kind: 'event-risk', schema_version: 1 },
    anchor: describe(anchor),
    ...(facts
      ? {
          delivery_comparison: {
            ...facts,
            method:
              'Quarterly vehicle deliveries from SEC Exhibit 99.1. Delta = current minus previous vehicles. Fraction = delta / previous deliveries. Storage deployment is in GWh. A missing comparison has no verified release for that period. Independent of stock returns.',
          },
        }
      : {}),
    unit_guide:
      'Weights and coverage are fractions. Moves, changes and replay totals are percentages. Issuer contribution and pp are percentage points.',
    method:
      'Sum of starting weights times close-to-close percentage moves. Unpriced positions stay flat. No reweighting, fees or tax. A replay does not establish cause or predict prices.',
    market_data: {
      version,
      through: lastClose,
      sha256: priceSha256,
      url: priceSource,
      adjustments: 'unverified',
      extended_load_failed: panel === false,
    },
    sessions: horizon,
    matching: {
      rule: 'Same issuer and reviewed topic. Up to three completed episodes with non-overlapping windows. No outcome ranking.',
      order:
        anchor.topic === 'notes'
          ? 'Full note currency set, partial overlap, then other or unverified. For a full match only, avoid known priority conflicts, prefer matching rate structure, then confirmed equal priority, then closer longest original term. Newest breaks ties. Rank before collapsing episodes.'
          : 'Most recent first.',
      ...(anchor.topic === 'notes'
        ? {
            note_basis:
              'Reviewed SEC filings. Years = latest due year minus issue year. Distance = absolute difference in years. Calendar estimates only. Unknown priority does not establish equal rank. Floating includes any floating tranche.',
          }
        : {}),
      ending_before: date,
      skipped,
      filing_cutoff: filingCutoff,
    },
    holdings: snapshot?.positions.map(({ ticker, weight }) => ({
      ticker,
      weight,
      price_symbol: aliases[ticker] || ticker,
    })),
    shock:
      weight != null && shock.move != null
        ? {
            issuer: anchor.ticker,
            weight,
            assumed_move_pct: shock.move,
            impact_pp: shock.impact,
            other_stocks: 'flat',
            copied_from: trial.origin && { id: trial.origin.row.id, sessions: trial.origin.n, rounded: true },
          }
        : null,
    comparisons: history.map((r, i) => ({
      ...record(r),
      rank: i + 1,
      wording_caution: wordingNote(anchor, r) || undefined,
      ...(anchor.topic === 'notes'
        ? { currency_relation: currencyRelation(anchor, r), term_relation: termRelation(anchor, r) }
        : {}),
    })),
    later_or_related: related.map(describe),
    used_outcome_for_matching: false,
    selected_outcome: anchor.hypothetical ? null : record(anchor),
    comparison_review: reviews.length ? reviews : null,
  };
}
