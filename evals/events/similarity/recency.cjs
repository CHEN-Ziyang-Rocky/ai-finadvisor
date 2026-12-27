// Reproduce the pre-change recency-only selector from ac3a468 on a newest-first
// array. Offline only. Do not route the archived benchmark through the live ranker.
function priorHistory(anchor, horizon, rows) {
  let boundary = anchor.at.slice(0, 10);
  const episodes = new Set(anchor.episode ? [anchor.episode] : []);
  const history = [];
  for (const r of rows) {
    if (
      r.ticker !== anchor.ticker ||
      r.topic !== anchor.topic ||
      r.id === anchor.id ||
      r.at.slice(0, 10) >= anchor.at.slice(0, 10)
    )
      continue;
    const end = r.windows[horizon]?.end;
    if (!end || end >= anchor.at.slice(0, 10) || episodes.has(r.episode) || end > boundary) continue;
    history.push(r);
    if (r.episode) episodes.add(r.episode);
    boundary = r.base;
    if (history.length === 3) break;
  }
  return history;
}

function priorLabel(anchor, row, assessment) {
  if (anchor.additional || row.additional) return { id: row.id, assessment: 'mixed', basis: 'filing' };
  return { id: row.id, assessment, basis: 'model' };
}
module.exports = { priorHistory, priorLabel };
