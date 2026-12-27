// Public EDGAR metadata only. No account context, price paths or model calls.
const seed = require('./seed.json');
const editions = require('./editions.json');
const rechecks = require('./footer-rechecks.json');
const recheckedAt = Date.parse(rechecks.verifiedAt);
const { anchorFor } = require('../risk/match');
const archive = new Map(seed.records.map((r) => [r.id, r]));
const decisions = new Map(seed.links.map((r) => [r.id, r]));
const forms =
  /^(?:(?:8-K|10-[QK]|8-A12[BG]|S-(?:1|3|4|8|11)|F-[134]|[SF]-3ASR)(?:\/A)?|(?:RW|AW)(?: WD)?|S-8 POS|POS AM|POSASR)$/;
const idPattern = /^\d{10}-\d{2}-\d{6}$/;
const datePattern = /^\d{4}-\d\d-\d\d$/;
const editable = ['form', 'file', 'period', 'filed', 'accepted', 'items', 'doc', 'size'];
const correct = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hour = 3600_000;
const isDate = (s) =>
  typeof s === 'string' &&
  datePattern.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
const isRegistration = (form) => /^(?:S-|F-|8-A|POS)/.test(form);
const isAmendment = (form) => form.endsWith('/A') || ['S-8 POS', 'POSASR', 'POS AM'].includes(form);
const noticeType = (form) =>
  form.endsWith(' WD')
    ? 'rescind'
    : /^(RW|AW)$/.test(form)
      ? 'withdrawal'
      : isAmendment(form)
        ? 'amendment'
        : null;
function documentUrl(row) {
  const prefix = 'https://www.sec.gov/Archives/edgar/data/' + seed.issuers[row.ticker] + '/';
  // Older ASCII submissions use the complete file, even if a numbered exhibit is listed.
  return row.doc && row.filed >= '2001'
    ? prefix + row.id.replaceAll('-', '') + '/' + row.doc
    : prefix + row.id + '.txt';
}
function normalize(r, ticker, t) {
  if (
    !r ||
    !Object.hasOwn(seed.issuers, ticker) ||
    !idPattern.test(r.id) ||
    typeof r.id !== 'string' ||
    typeof r.form !== 'string' ||
    !forms.test(r.form) ||
    !isDate(r.filed) ||
    r.filed < '2025-01-01' ||
    (r.period !== '' && !isDate(r.period)) ||
    typeof r.accepted !== 'string' ||
    !Number.isFinite(Date.parse(r.accepted)) ||
    !/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|\+00:00)$/.test(r.accepted) ||
    Date.parse(r.accepted) > t ||
    typeof r.doc !== 'string' ||
    (r.doc && !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,199}\.(?:html?|txt|pdf|xml)$/i.test(r.doc)) ||
    typeof r.file !== 'string' ||
    !/^[\w., -]{0,80}$/.test(r.file) ||
    !Number.isSafeInteger(r.size) ||
    r.size < 0 ||
    !Array.isArray(r.items) ||
    r.items.length > 50 ||
    !r.items.every((x) => typeof x === 'string' && /^\d\.\d\d$/.test(x)) ||
    (r.sha256 !== undefined && (typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256))) ||
    (r.bodySha256 !== undefined &&
      (!r.sha256 || typeof r.bodySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.bodySha256)))
  )
    throw Error('Invalid index row');
  return { id: r.id, ticker, ...Object.fromEntries(editable.map((k) => [k, r[k]])) };
}
const rawHash = (id) => anchorFor(id)?.sha256 || decisions.get(id)?.sha256 || null;
const bodyHash = (id) => editions[id + '.html'] || decisions.get(id)?.bodySha256 || rawHash(id);
function freshRecord(row, first) {
  return {
    ...row,
    first,
    last: null,
    checks: [],
    digest: rawHash(row.id),
    bodyDigest: bodyHash(row.id),
  };
}
function initial() {
  return {
    version: 1,
    byId: Object.fromEntries(seed.records.map((row) => [row.id, freshRecord(row, null)])),
    issuers: {},
  };
}
// Earlier collectors counted a hyphenated SEC footer as part of the filing.
// Reconcile only the exact downloads re-fetched and compared with the
// previously reviewed content. A different download must pass its own check.
function verifiedHistory(history, t) {
  if (!history || !Number.isFinite(recheckedAt) || t < recheckedAt) return history;
  let updated;
  for (const [id, proof] of Object.entries(rechecks.files)) {
    const row = history.byId[id];
    if (
      !row ||
      !Number.isFinite(row.bodyChecked) ||
      row.bodyChecked > recheckedAt ||
      row.digest !== proof.sha256 ||
      row.bodyDigest !== proof.sha256 ||
      proof.bodySha256 !== bodyHash(id) ||
      proof.sha256 === proof.bodySha256 ||
      !row.checks.some((c) => c.kind === 'changed' && c.changes?.bodySha256?.[1] === proof.sha256)
    )
      continue;
    const corrected = { ...row, bodyDigest: proof.bodySha256 };
    if (!consistent(corrected)) continue;
    updated ||= { ...history.byId };
    updated[id] = {
      ...corrected,
      bodyChecked: recheckedAt,
      checks: [...row.checks, { at: recheckedAt, kind: 'footerVerified' }],
    };
  }
  return updated ? { ...history, byId: updated } : history;
}
function advance(previous, results, t) {
  const next = previous ? structuredClone(verifiedHistory(previous, t)) : initial();
  if (next.version !== 1 || !next.byId) throw Error('Unsupported filing history');
  // An operator may publish more reviewed history after this worker first ran.
  // Preserve locally observed changes and all discovery times across releases.
  for (const row of seed.records) {
    const entry = (next.byId[row.id] ||= freshRecord(row, null));
    entry.digest ??= rawHash(row.id);
    entry.bodyDigest ??= entry.digest === rawHash(row.id) ? bodyHash(row.id) : entry.digest;
  }
  // A source returning no data, malformed results or a partial boundary cannot prove a deletion.
  for (const ticker of Object.keys(seed.issuers)) {
    const source = results.find((s) => s.name === 'SEC EDGAR' && s.ticker === ticker);
    const last = next.issuers[ticker] || {};
    if (last.at >= t) continue;
    next.issuers[ticker] = { ...last, ok: false };
    if (!Array.isArray(source?.rows) || !Array.isArray(source.index?.records) || !isDate(source.index.since))
      continue;
    const { since, records } = source.index;
    let incoming;
    try {
      incoming = records.map((r) => normalize(r, ticker, t));
      if (
        new Set(incoming.map((r) => r.id)).size !== incoming.length ||
        incoming.some((r) => next.byId[r.id] && next.byId[r.id].ticker !== ticker)
      )
        continue;
    } catch {
      continue;
    }
    const seen = new Set();
    incoming.forEach((r, i) => {
      seen.add(r.id);
      const existing = next.byId[r.id];
      const entry = existing || freshRecord(r, t);
      if (entry.missing) {
        entry.checks.push({ at: t, kind: 'restored' });
        delete entry.missing;
      }
      const changes = {};
      for (const k of editable) {
        if (!correct(entry[k], r[k])) {
          changes[k] = [entry[k], r[k]];
          entry[k] = r[k];
        }
      }
      const hash = records[i].sha256;
      if (hash) {
        const body = records[i].bodySha256 || (hash === rawHash(r.id) ? bodyHash(r.id) : hash);
        if (entry.bodyDigest && entry.bodyDigest !== body) changes.bodySha256 = [entry.bodyDigest, body];
        entry.digest = hash;
        entry.bodyDigest = body;
        entry.bodyChecked = t;
      }
      if (Object.keys(changes).length) entry.checks.push({ at: t, kind: 'changed', changes });
      entry.last = t;
      next.byId[r.id] = entry;
    });
    if (incoming.length) {
      for (const entry of Object.values(next.byId)) {
        if (
          entry.ticker !== ticker ||
          seen.has(entry.id) ||
          entry.filed < since ||
          entry.filed < '2025-01-01' ||
          Date.parse(entry.accepted) > t
        )
          continue;
        if (!entry.missing) {
          entry.missing = { since: t, repeated: false };
          entry.checks.push({ at: t, kind: 'absent' });
        } else if (!entry.missing.repeated && t - entry.missing.since >= hour / 2) {
          entry.missing.repeated = true;
          entry.checks.push({ at: t, kind: 'recheck' });
        }
      }
    }
    // An empty history for a tracked issuer is inconclusive. Retain the last success.
    if (incoming.length) next.issuers[ticker] = { ok: true, at: t, since };
  }
  // A subsequent correction to the period or file number must not silently
  // release an original that was already flagged by an unresolved amendment.
  const rows = Object.values(next.byId);
  for (const row of rows) {
    if (!isAmendment(row.form) || decisions.has(row.id)) continue;
    const proposed = candidates(row, rows).map((p) => p.id);
    if (proposed.length) row.pendingOriginals = [...new Set([...(row.pendingOriginals || []), ...proposed])];
  }
  return next;
}

function candidates(row, rows) {
  const kind = noticeType(row.form);
  if (!kind) return [];
  return rows.filter((p) => {
    if (row.ticker !== p.ticker || Date.parse(p.accepted) >= Date.parse(row.accepted)) return false;
    if (kind === 'amendment' && isRegistration(row.form)) {
      if (!row.file || row.file !== p.file || !isRegistration(p.form) || isAmendment(p.form)) return false;
      if (row.form === 'S-8 POS') return p.form === 'S-8';
      if (row.form === 'POS AM' || row.form === 'POSASR') return true;
      return row.form === p.form + '/A';
    }
    if (kind === 'amendment')
      return (
        row.period &&
        row.period === p.period &&
        row.form === p.form + '/A' &&
        (!row.file || !p.file || row.file === p.file)
      );
    if (!row.file || p.file !== row.file) return false;
    if (kind === 'rescind') return row.form === p.form + ' WD';
    // A registration withdrawal is never a withdrawal of an 8-K, 10-Q or 10-K.
    return isRegistration(p.form) && (row.form === 'AW') === isAmendment(p.form);
  });
}
function consistent(row) {
  const base = archive.get(row.id);
  if (!base) return true;
  const hash = bodyHash(row.id);
  return (
    base.ticker === row.ticker &&
    editable.every((k) => correct(base[k], row[k])) &&
    (!hash || row.bodyDigest === hash)
  );
}
function receipt(history, t) {
  const state = verifiedHistory(history, t) || initial(),
    rows = Object.values(state.byId);
  const held = new Set(),
    links = [],
    related = {},
    descriptions = new Map();
  for (const row of rows) {
    const change = noticeType(row.form),
      original = anchorFor(row.id);
    const decision = decisions.get(row.id);
    const isOld = row.filed < '2025-01-01';
    const drift = !consistent(row) || (!archive.has(row.id) && row.checks.some((c) => c.kind === 'changed'));
    const indexed =
      original &&
      original.ticker === row.ticker &&
      original.url === documentUrl(row) &&
      Date.parse(original.at) === Date.parse(row.accepted) &&
      original.filed === row.filed &&
      row.items.join(',') === original.items &&
      row.form === '8-K';
    if (row.missing || drift || row.items.includes('4.02') || (original && !indexed)) held.add(row.id);
    descriptions.set(row.id, {
      ...row,
      url: documentUrl(row),
      ...(rawHash(row.id) && row.digest !== rawHash(row.id) ? { reviewedDigest: rawHash(row.id) } : {}),
      drift,
      change,
      archival: isOld,
      title: indexed && consistent(row) ? original.title : null,
      state: indexed ? 'studied' : change || (isOld || isRegistration(row.form) ? 'reference' : 'pending'),
    });
    if (!change && !decision && !row.pendingOriginals) continue;
    const parent = decision && state.byId[decision.target];
    const reviewed = parent && consistent(parent) && !parent.missing && consistent(row) && !row.missing;
    const targets = reviewed ? [decision.target] : candidates(row, rows).map((r) => r.id);
    if (!reviewed) {
      held.add(row.id);
      for (const id of row.pendingOriginals || []) {
        if (!targets.includes(id)) targets.push(id);
        held.add(id);
      }
    }
    if (parent && !targets.includes(parent.id)) targets.push(parent.id);
    const link = {
      id: row.id,
      kind: change || (decision ? noticeType(archive.get(row.id).form) : 'amendment'),
      targets,
      verified: Boolean(reviewed),
      ...(reviewed && decision.group ? { group: decision.group } : {}),
      ...(reviewed ? { note: decision.note, locator: decision.locator, sha256: decision.sha256 } : {}),
    };
    links.push(link);
    for (const id of targets) {
      (related[id] ||= []).push(row.id);
      if (!reviewed && change === 'amendment') held.add(id);
    }
    // A dated relationship stays visible for investigation if either version subsequently drifts.
    if (decision && !reviewed) {
      held.add(decision.target);
      held.add(row.id);
    }
  }
  const records = [...descriptions.values()]
    .map((row) => ({
      ...row,
      state: held.has(row.id) ? 'check' : row.state,
    }))
    .sort((a, b) => b.accepted.localeCompare(a.accepted) || a.id.localeCompare(b.id));
  const sources = Object.keys(seed.issuers).map((ticker) => {
    const s = state.issuers[ticker];
    return {
      ticker,
      ok: Boolean(s?.ok && t >= s.at && t - s.at < 3 * hour),
      at: s?.at ?? null,
      since: s?.since ?? null,
    };
  });
  const status = !history
    ? 'snapshot'
    : sources.every((x) => x.ok)
      ? 'ready'
      : sources.some((x) => x.ok)
        ? 'partial'
        : 'unavailable';
  return {
    version: 1,
    status,
    snapshotAt: seed.asOf,
    sources,
    records,
    links,
    guard: {
      held: [...held].filter((id) => anchorFor(id)),
      related: Object.fromEntries(Object.entries(related).filter(([k]) => anchorFor(k))),
    },
  };
}
module.exports = { advance, receipt, initial, documentUrl, noticeType, candidates };
