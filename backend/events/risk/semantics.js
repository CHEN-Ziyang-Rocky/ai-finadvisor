// A bounded English reading aid. A named subject is sufficient to REVIEW a
// notice, never proof that an event happened. No IDs, prices, issuer names,
// attachment text or model answers participate in the language check.
const previous = require('./subject');

function plain(value) {
  if (typeof value !== 'string' || value.length > 6000) return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[‐‑–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

// Expand specific noun phrases. "Offer", "study", "update", "agreement"
// and "launch" alone are not evidence. Keep modifiers close to the noun.
const specific = [
  /\b(?:change|replacement|dismissal|appointment|resignation) (?:in|of) (?:\S+ ){0,4}(?:auditors?|accountants?|accounting firms?)\b/i,
  /\b(?:(?:cash |debt |equity )?(?:tender|exchange) offers?|offers? to (?:repurchase|exchange)|private placements?|rights offerings?)\b/i,
  /\b(?:(?:stock|shares?|debt|notes?|registered|public|securities|private|at-the-market|direct|equity) offerings?|issuance of (?:\S+ ){0,6}(?:notes|shares|bonds)|redemptions? of)\b/i,
  /\b(?:options? (?:trading|listing)|corporate rebrand(?:ing)?|change (?:of|in) (?:its |the )?(?:corporate |company )?(?:name|trading symbol)|listing (?:notice|compliance)|reverse stock splits?)\b/i,
  /\b(?:(?:investors?|shareholders?|analysts?|stockholders?) (?:calls?|webcasts?|webinars?|conferences?|briefings?|presentations?|days?)|(?:corporate |company |investor )?(?:overview|investor|corporate|scientific|research) presentations?|earnings (?:calls?|releases?)|presentations? (?:at|to) (?:\S+ ){0,5}(?:investors?|conferences?))\b/i,
  /\b(?:memorand(?:um|a) of understanding|letters? of intent|(?:research|joint development|collaboration|purchase|supply|merger|licensing|acquisition|definitive|commercial|strategic|partnership) agreements?|contract awards?)\b/i,
  /\b(?:signed|entered into|executed) (?:\S+ ){0,4}agreements? (?:with (?:\S+ ){1,8})?to (?:buy|purchase|sell|acquire|develop|supply|distribute|license|install|manufacture)\b/i,
  /\b(?:clinical (?:improvement|outcomes?|progress|benefit|development)|(?:safety|toxicity|toxicology|pre-?clinical|clinical|pharmacology|phase [0-9iv]+[ab]?) (?:trials?|stud(?:y|ies)|testing|data|results?)|(?:first|last) (?:\S+ ){0,2}patients? (?:treated|dosed|enrolled|enrollment|visits?|dosing)|(?:enrollment|dosing|treatment) of (?:the |its )?first patient)\b/i,
  /\b(?:launch(?:es|ed|ing)?|rollout|introduction|unveiled|released) (?:of )?(?:\S+ ){0,9}(?:platforms?|products?|services?|devices?|solutions?|apps?|systems?|websites?|software|programs?|tools?|portals?)\b/i,
  /\b(?:technology integration|integration of (?:\S+ ){0,6}(?:technology|software|platform)|(?:supply|distribution|manufacturing|sales) contracts?|(?:preliminary|quarterly|operating|production) (?:performance|statistics|metrics|figures|data|volumes?)|(?:quarterly|financial|business) guidance)\b/i,
];

const generic =
  /\b(?:(?:business|corporate|company|board|personnel|management|matter|certain|general|recent|material|additional|further|strategic|operational|unspecified|other) (?:updates?|matters?|changes?|developments?|information|news|actions?|announcements?|details?)|(?:issued|provided|announced|released|gave|shared|reported) (?:an? |the )?(?:updates?|statements?|announcements?|changes?|information|news|notice)|update (?:on|regarding) (?:the |its )?(?:company|business|operations)|see (?:the )?(?:attached|enclosed|accompanying)|details (?:to|will) follow|refer to (?:the )?(?:annex|attachment|exhibit))\b/i;
const unspecified =
  /\b(?:(?:no |an? )?(?:significant |important |certain |unspecified |material )?(?:document|news|item|event|development)s? (?:were |are |was |have been |is )?(?:announced|reported|disclosed|furnished|attached|shared|published)|(?:filed|published|provided|released|shared) (?:an? |the )?(?:important |key |material |new )?(?:document|notice|information|statement|news|update)s?|no (?:further )?(?:updates?|details?|information)|(?:no |without )(?:specific |further )?details|(?:announcement|update|notice|material|statement|information|document) (?:is |was |has been )?(?:furnished|attached|enclosed|to follow)|(?:something|an? (?:important|significant|unspecified) (?:matter|event|action|announcement))|cannot confirm (?:the )?(?:rumors?|reports?)|more (?:information|details) (?:will|to)|announced (?:a |the )?(?:news|development|transaction)s?$)\b/i;
const emptyNotice =
  /^(?:(?:the |a |an )?(?:company |board |issuer |registrant )?(?:updates?|notice|statement|news|announcement|more (?:details|information)|unspecified|n\/a|unknown)|(?:item\s*)?[1-9]\.\d\d)[.?! ]*$/i;

function subjectCheck(text) {
  if (!text || emptyNotice.test(text) || !/[a-z]{2}/i.test(text)) return 'missing';
  // Require specific wording even when the vague notice contains no filing
  // heading. Reuse the exact earlier vocabulary for an explicit release.
  if (!previous.needsSubject({ title: 'Release. ' + text })) return 'named';
  if (specific.some((re) => re.test(text))) return 'named';
  if (generic.test(text) || unspecified.test(text) || previous.needsSubject({ title: text }))
    return 'missing';
  // Keep other unmarked research summaries eligible. Do not treat this
  // fallback as a positive identification of an action in free text.
  return 'unmarked';
}
function needsSubject(row) {
  return subjectCheck(plain(row?.title)) === 'missing';
}

const dividend = /\bdividends?\b/i;
// Match the words, not a sentiment. A stated reduction or suspension is
// different from a denial of one. More detailed policy actions outrank
// a routine declaration and a payment date in the same clause.
const vocabulary = {
  cancel:
    /\b(?:cancel(?:s|l?ed|l?ing|l?ations?)?|rescind(?:s|ed|ing)?|rescission|revoke[ds]?|revocation|withdraw(?:s|n|ing|al)?|withdrew|eliminat(?:e[ds]?|ing|ion)|discontinu(?:e[ds]?|ing|ation))\b/gi,
  suspend: /\b(?:suspend(?:s|ed|ing)?|suspensions?|paus(?:e[ds]?|ing)|halt(?:s|ed|ing)?)\b/gi,
  resume:
    /\b(?:resum(?:e[ds]?|ing|ption)|reinstate(?:s|d|ment)?|reinstating|restor(?:e[ds]?|ing|ation)|restart(?:s|ed|ing)?)\b/gi,
  increase:
    /\b(?:increas(?:e[ds]?|ing)|rais(?:e[ds]?|ing)|hik(?:e[ds]?|ing)|boost(?:s|ed|ing)?|higher|doubled|grew|rose|up (?=\d))\b/gi,
  reduce:
    /\b(?:decreas(?:e[ds]?|ing)|reduc(?:e[ds]?|ing|tions?)|cut(?:s|ting)?|lower(?:s|ed|ing)?|down (?=\d))\b/gi,
  initiate: /\b(?:initiat(?:e[ds]?|ing|ion)|inaugural|first[- ]ever|commence(?:ment|d|s)?)\b/gi,
  maintain:
    /\b(?:maintain(?:s|ed|ing)?|unchanged|reaffirm(?:s|ed|ing)?|kept|same (?:rate|level|amount)|no change)\b/gi,
  declare: /\b(?:declar(?:e[ds]?|ing|ations?))\b/gi,
  pay: /\b(?:pay(?:s|ing|ments?|able)?|paid)\b/gi,
  announce: /\b(?:announc(?:e[ds]?|ing|ements?)|approv(?:e[ds]?|ing|al)|authoriz(?:e[ds]?|ing|ation))\b/gi,
};
function actionWords(text) {
  return Object.entries(vocabulary)
    .flatMap(([action, re]) =>
      Array.from(text.matchAll(re), (m) => ({ action, start: m.index, end: m.index + m[0].length }))
    )
    .sort((a, b) => a.start - b.start);
}
const negative =
  /\b(?:not|never|no|without|neither|cannot|den(?:y|ies|ied)|denial|refut(?:e|es|ed)|for(?:e)?go(?:es|ing)?|omitted|skip(?:ped|s|ping)?|declin(?:e|ed|es) to|rejected|decided against|failed to|won't|can't|[a-z]+n't)\b/i;
const tentative =
  /\b(?:would|could|might|may(?!\s+\d)|intends?|intended|intention|expects?|expected|anticipat(?:e|es|ed)|plans? to|planning to|propos(?:e[ds]?|als?)|consider(?:s|ed|ing|ation)?|possible|potential|recommend(?:s|ed|ation)?|contingent|conditional|subject to (?:the )?(?:approval|board|shareholder|financing)|if (?:the |a |it |approved|authorized|declared|paid|any)|seeks? to)\b/i;
const undecided =
  /\b(?:no assurance|no (?:final )?(?:decision|determination)|(?:has|have|had) not (?:yet )?(?:decided|determined|made (?:a|any) decision)|yet to (?:decide|determine)|remains? (?:unknown|uncertain|undecided)|under (?:review|consideration)|no guarantee|not (?:yet )?(?:guaranteed|certain|decided|settled|determined|known)|cannot confirm|unable to (?:confirm|predict|determine)|cannot (?:guarantee|assure|predict)|whether (?:a|the|any|it|to)|uncertain(?:ty)? (?:as to|whether))\b/i;
const unrelated =
  /\b(?:earnings|income|revenues?|sales|profits?|ebitda|expenses?|prices?|interest|compensation|guidance|tax(?:es)?|buybacks?|repurchases?|capital expenditures?|losses?|shares? outstanding|liquidity|production|spending|budget|operations?|borrowings?|lease|debt|salaries|costs?|offering|credit|merger|distributions? of assets|customers?|loans?|facility|rating|award|agreement|project|CEO|contract|fees?)\b/i;
const splitClause = /(?:[;!?]|\.(?=\s+[A-Z])|\b(?:[Ww]hereas|[Bb]ut|[Hh]owever|[Aa]lthough|[Ww]hile)\b)/;
const primary = ['cancel', 'suspend', 'resume', 'increase', 'reduce', 'initiate', 'maintain'];

// The evaluation uses the same vocabulary for a simple first-cue reference.
// It does not add data or provider calls to the app.
function firstCue(value) {
  const text = plain(value);
  const state = negative.test(text) ? 'negated' : tentative.test(text) ? 'tentative' : 'reported';
  const action = dividend.test(text) ? actionWords(text)[0]?.action || 'mention' : 'none';
  return { state, action };
}

function modality(clause) {
  const text = clause
    .replace(
      /\b(?:not only|no change|not less than|no later than|no earlier than|no more than|not to exceed|without limitation|without regard to|not limited to|notwithstanding|with no change|no par value)\b/gi,
      ' '
    )
    .replace(
      /\b(?:may|shall|should|will)\s+not\s+(?:be deemed|constitute|be incorporated|be construed)\b/gi,
      ' '
    )
    .replace(
      /\b(?:not (?:an? )?offer to (?:sell|buy|purchase)|non[- ]?cumulative|no action is required|not to be deemed filed)\b/gi,
      ' '
    );
  if (undecided.test(text)) return 'tentative';
  if (negative.test(text)) return 'negated';
  if (tentative.test(text)) return 'tentative';
  return 'reported';
}

function dividendsIn(clause) {
  const heads = Array.from(clause.matchAll(/\bdividends?\b/gi));
  const verbs = actionWords(clause);
  return heads.map((m) => {
    const near = verbs.filter((v) => {
      const between =
        m.index < v.start ? clause.slice(m.index + m[0].length, v.start) : clause.slice(v.end, m.index);
      if (between.trim().split(/\s+/).length > 11 || unrelated.test(between)) return false;
      if (/\b(?:and|or)\s+(?:(?:also|separately)\s+)?$/i.test(between) && v.start > m.index) return false;
      if (
        v.start > m.index &&
        /^(?:\s*,?\s*(?:and|or|including)\s+)/i.test(between) &&
        !/\bdividends?\b/i.test(between)
      )
        return false;
      // An action aimed at a second noun cannot apply to this one.
      if (heads.length > 1 && dividend.test(between)) return false;
      if (
        v.end <= m.index &&
        /\band\b/i.test(between) &&
        unrelated.test(clause.slice(0, v.start).split(/\s+/).slice(-6).join(' '))
      )
        return false;
      if (
        v.end <= m.index &&
        /\b(?:and|but|or)\b/i.test(between) &&
        verbs.some((x) => x.start > v.end && x.end <= m.index)
      )
        return false;
      const right = clause.slice(v.end);
      if (
        v.start > m.index &&
        /^\s+(?:in |of )?(?:(?:a|the|its|their|quarterly|adjusted|an|certain|our)\s+){0,3}(?:revenue|shares?|stock|earnings|income|sales|repurchase|buyback|cost|interest|fees?|debt|capital|offering|operations|credit|liquidity|expenses?)\b/i.test(
          right
        )
      )
        return false;
      if (
        v.action === 'initiate' &&
        /\b(?:commenc\w*|initiat\w*)\b/i.test(clause.slice(v.start, v.end)) &&
        /\b(?:quarter|months?|years?|date|basis)\b/i.test(between)
      )
        return false;
      return true;
    });
    const changes = [...new Set(near.map((v) => v.action).filter((x) => primary.includes(x)))];
    let action = changes.length > 1 ? 'multiple' : changes[0];
    if (!action)
      action = near.some((v) => v.action === 'declare')
        ? 'declare'
        : near.some((v) => v.action === 'pay' && v.start < m.index)
          ? 'pay'
          : near.some((v) => v.action === 'announce')
            ? 'announce'
            : near.some((v) => v.action === 'pay')
              ? 'pay'
              : 'mention';
    const verb = near.find((v) => v.action === action);
    const from = Math.min(m.index, verb?.start ?? m.index);
    const to = Math.max(m.index + m[0].length, verb?.end ?? m.index);
    const prefix = clause.slice(0, from);
    const left = (unrelated.test(prefix) ? prefix.split(/\band\b/i).pop() : prefix)
      .split(
        /\band\s+(?=(?:also )?(?:declare|suspend|pay|cut|reduce|increase|maintain|announce|resume|cancel))/i
      )
      .pop()
      .split(
        /,\s+(?:and |which |as |after |the |it )|\b(?:and|or)\s+(?=(?:also |separately )?(?:ha[sd]|will|did|has|is|was|the |it |we ))/i
      )
      .pop()
      .split(/\s+/)
      .slice(-14)
      .join(' ');
    const right = clause
      .slice(to)
      .split(/,\s+(?:and|which|as|after|the|it|with|including)\b|\b(?:and|or)\b/i)[0]
      .split(/\s+/)
      .slice(0, 8)
      .join(' ');
    const scope = (left + clause.slice(from, to) + right).trim();
    let state = modality(scope);
    if (action === 'multiple') state = 'unclear';
    if (state === 'reported' && action === 'mention') state = 'unclear';
    return { state, action };
  });
}

function statements(text) {
  // Protect decimal amounts and company abbreviations, then isolate unrelated
  // clauses so that a filing disclaimer cannot negate an actual announcement.
  return text
    .replace(/\b(?:Inc|Ltd|Corp|Co|Mr|Ms|Dr|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\./gi, (s) =>
      s.slice(0, -1)
    )
    .split(splitClause)
    .map((s) => s.trim())
    .filter(Boolean);
}
function readAction(value) {
  const text = plain(value);
  if (!text) return { state: 'unclear', action: 'none' };
  const clauses = statements(text);
  const rows = clauses.filter((s) => dividend.test(s)).flatMap(dividendsIn);
  if (rows.length) {
    const named = rows.filter((r) => r.action !== 'mention');
    const relevant = named.length ? named : rows;
    const specificActions = relevant.filter((r) => primary.includes(r.action) || r.action === 'multiple');
    const policy = specificActions.length ? specificActions : relevant;
    const distinct = new Set(policy.map((r) => r.action));
    if (distinct.size > 1) return { state: 'unclear', action: 'multiple' };
    const action = policy[0].action;
    const states = new Set(policy.map((r) => r.state));
    return { state: states.size === 1 ? policy[0].state : 'unclear', action };
  }
  if (subjectCheck(text) === 'missing') return { state: 'unclear', action: 'none' };
  const material = clauses.filter(
    (c) =>
      !/\b(?:(?:not (?:to )?be deemed|not deemed)|incorporated by reference|safe harbor|not constitute an offer)\b/i.test(
        c
      )
  );
  const states = material.map(modality);
  if (
    !material.length ||
    (subjectCheck(text) === 'unmarked' &&
      !states.some((s) => s !== 'reported') &&
      !/\b(?:approved|accepted|name[ds]?|reinstated|voted|acquired|granted|entered|authorized|completed|resign\w*|sold|terminated|filed|issued|received|signed|established|discontinued|amended|submitted|agreement|proceedings|retired|delivered|adopted|appointed|closed)\b/i.test(
        text
      ))
  )
    return { state: 'unclear', action: 'none' };
  if (states.includes('negated') && states.includes('tentative')) return { state: 'unclear', action: 'none' };
  const state = states.find((s) => s !== 'reported') || 'reported';
  return { state, action: 'none' };
}

module.exports = { plain, subjectCheck, needsSubject, readAction, firstCue };
