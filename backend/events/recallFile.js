// Dated public records are never added to the live event or AI queues.
const HOUR = 3600_000;
const DAY = 24 * HOUR;

function validated(file, now) {
  if (
    !file ||
    !Number.isSafeInteger(file.asOf) ||
    file.asOf > now ||
    now - file.asOf >= 2 * DAY ||
    file.year !== new Date(now).getUTCFullYear()
  )
    return null;
  const byModel = {};
  for (const model of ['Y', '3']) {
    const rows = Object.entries(file.byModel?.[model] || {});
    if (!rows.length || rows.length > 100) return null;
    for (const [id, day] of rows) {
      if (!/^\d{2}V\d{6}$/.test(id) || typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return null;
      const t = Date.parse(day);
      if (!Number.isFinite(t) || t > file.asOf || new Date(t).toISOString().slice(0, 10) !== day) return null;
    }
    byModel[model] = Object.fromEntries(rows);
  }
  return { year: file.year, asOf: file.asOf, byModel };
}

function due(cache, now) {
  if (cache?.attempt <= now && now - cache.attempt < 6 * HOUR) return false;
  const file = validated(cache?.file, now);
  // Allow for variation in the agency's daily publication time.
  return !file || now - file.asOf >= 25 * HOUR;
}

function update(cache, results, now) {
  const current = validated(cache?.file, now);
  const delivery = results.find(
    (s) =>
      s.ticker === 'TSLA' &&
      s.name === 'NHTSA · ' + new Date(now).getUTCFullYear() + ' Model 3' &&
      Object.hasOwn(s, 'recallFile')
  );
  if (!delivery) return { attempt: cache?.attempt || null, file: current };
  const next = validated(delivery.recallFile, now);
  return { attempt: now, file: next && (!current || next.asOf >= current.asOf) ? next : current };
}

function summary(cache, ticker, name, now) {
  if (ticker !== 'TSLA') return null;
  const file = validated(cache?.file, now);
  if (!file) return null;
  const model = ['Y', '3'].find((m) => name === 'NHTSA · ' + file.year + ' Model ' + m);
  if (!model) return null;
  const rows = Object.entries(file.byModel[model])
    .map(([id, day]) => ({ id, day }))
    .sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id));
  const recent = rows.filter((r) => file.asOf - Date.parse(r.day) <= 45 * DAY);
  return { asOf: file.asOf, count: recent.length, entries: recent.length ? recent : rows.slice(0, 1) };
}

module.exports = { due, update, summary };
