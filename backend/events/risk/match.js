// Shared by the browser and the optional server-side evidence reviewer.
// Keep the candidate order independent of prices, holdings and model output.
const catalog = require('./catalog.json');
const denominations = require('./denominations.json');
const terms = require('./terms.json');
const activeOrder = 'term';
const horizons = [1, 3, 5, 20];
const { events, symbols, filingCutoff, lastClose, priceSha256, otherSymbols, aliases, version } = catalog;
const topics = {
  earnings: 'Quarterly earnings',
  deliveries: 'Vehicle deliveries',
  export: 'Chip export limits',
  'export-update': 'License update',
  'export-framework': 'Export policy framework',
  ceo: 'CEO transition',
  'ceo-return': 'CEO reinstatement',
  pay: 'Executive pay',
  'director-in': 'Director appointment',
  'director-out': 'Director departure',
  'executive-in': 'Executive appointment',
  'executive-out': 'Executive departure',
  designation: 'Officer designation',
  vote: 'Shareholder vote',
  acquisition: 'Acquisition agreement',
  'talks-end': 'Talks ended',
  investment: 'Investment commitment',
  partnership: 'Partnership',
  competition: 'Competition ruling',
  litigation: 'Shareholder litigation',
  notes: 'Note offering',
  convertible: 'Convertible debt',
  credit: 'Credit agreement',
  equity: 'Equity distribution',
  preferred: 'Preferred shares',
  plan: 'Equity plan',
  segments: 'Segment reporting',
  letter: 'Shareholder letter',
  bylaws: 'Bylaws',
  meeting: 'Meeting notice',
  indemnity: 'Indemnification',
};
const byId = new Map(events.map((row) => [row.id, row]));
const example = {
  id: 'nvda-export',
  ticker: 'NVDA',
  topic: 'export',
  hypothetical: true,
  title: 'What if new export limits affected NVIDIA chips?',
};
function anchorFor(id) {
  return id === example.id ? example : byId.get(id);
}
// The checked-in currency sets are sorted and unique. Never infer a currency
// from the issuer, company location, stock exchange, or a provider response.
function currenciesFor(row, facts = denominations) {
  return row?.topic === 'notes' && Object.hasOwn(facts, row.id) ? facts[row.id] : [];
}
function currencyRelation(anchor, row, facts = denominations) {
  if (anchor.topic !== 'notes' || row.topic !== 'notes') return null;
  const a = currenciesFor(anchor, facts);
  const b = currenciesFor(row, facts);
  if (!a.length || !b.length) return 'unknown';
  if (a.length === b.length && a.every((x) => b.includes(x))) return 'exact';
  return a.some((x) => b.includes(x)) ? 'partial' : 'different';
}
const priority = { exact: 2, partial: 1, different: 0, unknown: 0 };
// Each fact describes a single primary document, never an expected match.
// This is the original longest calendar term, not duration or remaining life.
function termsFor(row, map = terms) {
  if (row?.topic !== 'notes' || !Object.hasOwn(map, row.id)) return null;
  const { lastDue, priority, structure } = map[row.id];
  const years = lastDue - Number(row.at?.slice(0, 4));
  if (!Number.isInteger(years) || years <= 0 || !priority || !structure) return null;
  return { lastDue, years, priority, structure };
}
function termRelation(anchor, row, map = terms) {
  const a = termsFor(anchor, map);
  const b = termsFor(row, map);
  if (!a || !b) return null;
  const known = a.priority !== 'unknown' && b.priority !== 'unknown';
  return {
    tier: known ? (a.priority === b.priority ? 'same' : 'different') : 'unknown',
    sameRate: a.structure === b.structure,
    distance: Math.abs(a.years - b.years),
  };
}
function noteRank(anchor, row, facts, map, order) {
  const basket = currencyRelation(anchor, row, facts);
  const score = priority[basket];
  const detail = basket === 'exact' && order !== 'currency' && termRelation(anchor, row, map);
  if (!detail) return [score, 0, 0, 0, 0];
  return [
    score,
    detail.tier === 'different' ? -1 : 0,
    Number(detail.sameRate),
    Number(detail.tier === 'same'),
    order === 'term' ? 1 / (1 + detail.distance) : 0,
  ];
}
// Only trusted in-process callers can supply a corpus. The external panels
// exercise this same function with no reference labels or price observations.
function selectHistory(anchor, horizon, rows, guard, facts = denominations, map = terms, order = activeOrder) {
  const held = new Set(guard?.held || []);
  if (!anchor || !horizons.includes(horizon) || held.has(anchor.id)) return null;
  const date = anchor.at?.slice(0, 10) || filingCutoff;
  const related = anchor.episode
    ? rows.filter((x) => x.id !== anchor.id && x.episode === anchor.episode && !held.has(x.id))
    : [];
  const candidates = rows.filter(
    (x) =>
      x.ticker === anchor.ticker && x.topic === anchor.topic && x.at.slice(0, 10) < date && x.id !== anchor.id
  );
  // Sort BEFORE collapsing tranches of a single episode and limiting to three.
  // Non-note topics keep the catalog's descending acceptance order.
  if (anchor.topic === 'notes') {
    const ranks = new Map(candidates.map((row) => [row, noteRank(anchor, row, facts, map, order)]));
    candidates.sort((a, b) => {
      const x = ranks.get(a);
      const y = ranks.get(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return b.at.localeCompare(a.at);
    });
  }
  const history = [];
  const episodes = new Set(anchor.episode ? [anchor.episode] : []);
  const skipped = { incomplete: 0, episode: 0, overlap: 0, older: 0, held: 0 };
  for (const row of candidates) {
    if (held.has(row.id)) {
      skipped.held++;
      continue;
    }
    // Do not admit a return that was still unknowable on the announcement date.
    const end = row.windows[horizon]?.end;
    if (!row.base || !end || end <= row.base || end >= date) {
      skipped.incomplete++;
      continue;
    }
    if (episodes.has(row.episode)) {
      skipped.episode++;
      continue;
    }
    // A higher-ranked example may be older. Test both directions. Sharing
    // a single endpoint is allowed because the daily returns are disjoint.
    if (history.some((other) => end > other.base && other.windows[horizon].end > row.base)) {
      skipped.overlap++;
      continue;
    }
    if (history.length === 3) {
      skipped.older++;
      continue;
    }
    history.push(row);
    if (row.episode) episodes.add(row.episode);
  }
  return { anchor, date, related, history, skipped, horizon };
}
function planFor(id, horizon, guard) {
  return selectHistory(anchorFor(id), horizon, events, guard);
}
// A reviewed SEC row is identified by the exact issuer and EDGAR document.
// Never upgrade a headline, filing item or similar-looking URL to a verified filing.
function verifiedFiling(row) {
  if (row?.kind !== 'sec') return undefined;
  return events.find((x) => x.ticker === row.ticker && x.url === row.url);
}
// A model cannot clear an independently checked combination of SEC subjects.
function reviewedLabel(anchor, row, assessment) {
  if (anchor.additional || row.additional) return { id: row.id, assessment: 'mixed', basis: 'filing' };
  const relation = currencyRelation(anchor, row);
  if (assessment === 'similar' && relation && relation !== 'exact') {
    return {
      id: row.id,
      assessment: relation === 'unknown' ? 'unclear' : 'different_scope',
      basis: 'filing',
    };
  }
  return { id: row.id, assessment, basis: 'model' };
}
module.exports = {
  activeOrder,
  termsFor,
  termRelation,
  currenciesFor,
  currencyRelation,
  selectHistory,
  reviewedLabel,
  events,
  topics,
  symbols,
  otherSymbols,
  aliases,
  version,
  horizons,
  filingCutoff,
  lastClose,
  priceSha256,
  planFor,
  anchorFor,
  verifiedFiling,
};
