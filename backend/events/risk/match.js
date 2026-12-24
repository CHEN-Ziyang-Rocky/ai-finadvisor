// Shared by the browser and the optional server-side evidence reviewer.
// Keep the candidate order independent of prices, holdings and model output.
const catalog = require('./catalog.json');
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
function planFor(id, horizon, guard) {
  const anchor = anchorFor(id);
  const held = new Set(guard?.held || []);
  if (!anchor || !horizons.includes(horizon) || held.has(id)) return null;
  const date = anchor.at?.slice(0, 10) || filingCutoff;
  const related = anchor.episode
    ? events.filter((x) => x.id !== anchor.id && x.episode === anchor.episode && !held.has(x.id))
    : [];
  const candidates = events.filter(
    (x) =>
      x.ticker === anchor.ticker && x.topic === anchor.topic && x.at.slice(0, 10) < date && x.id !== anchor.id
  );
  const history = [];
  const episodes = new Set(anchor.episode ? [anchor.episode] : []);
  let boundary = date;
  const skipped = { incomplete: 0, episode: 0, overlap: 0, older: 0, held: 0 };
  for (const row of candidates) {
    if (held.has(row.id)) {
      skipped.held++;
      continue;
    }
    // Do not admit a return that was still unknowable on the announcement date.
    const end = row.windows[horizon]?.end;
    if (!end || end >= date) {
      skipped.incomplete++;
      continue;
    }
    if (episodes.has(row.episode)) {
      skipped.episode++;
      continue;
    }
    if (end > boundary) {
      skipped.overlap++;
      continue;
    }
    if (history.length === 3) {
      skipped.older++;
      continue;
    }
    history.push(row);
    if (row.episode) episodes.add(row.episode);
    boundary = row.base;
  }
  return { anchor, date, related, history, skipped, horizon };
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
  return { id: row.id, assessment, basis: 'model' };
}
module.exports = {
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
