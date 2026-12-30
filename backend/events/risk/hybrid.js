// Comparative reading, separate from ranking and arithmetic. This module
// runs identically on the server and in the guest browser. No transport here.
const { plain, subjectCheck } = require('./semantics');
const { readStatement } = require('./statement');

const scopes = ['missing', 'one', 'mixed'];
const states = ['reported', 'negated', 'tentative', 'unclear'];
const actions = [
  'declare',
  'announce',
  'increase',
  'reduce',
  'suspend',
  'cancel',
  'resume',
  'initiate',
  'maintain',
  'pay',
  'mention',
  'multiple',
  'none',
];
const reasons = ['simple', 'pointer', 'subject', 'clauses', 'decision', 'distribution', 'sections'];
const asks = new Set(['subject', 'clauses', 'decision', 'distribution', 'sections']);
const hasDividend = /\bdividends?\b/i;
const sections = /\bitem\s+2\.02\b.+\bitem\s+[78]\.01\b/i;
const policy =
  /\b(?:repurchase (?:authorization|program)|(?:stock|share) (?:buyback|repurchase)|dividends?|(?:special|cash) distribution|stock split|resignation|merger agreement|filed a lawsuit)\b/i;
const earnings = /\b(?:quarter(?:ly)?|financial) (?:results|earnings)|\bresults of operations\b/i;
const subjects = [
  earnings,
  hasDividend,
  /\b(?:repurchases?|buybacks?|stock splits?)\b/i,
  /\b(?:appoint\w*|resign\w*|retirement|depart\w*|stepped down|elect\w+|reinstated)\b/i,
  /\b(?:acqui(?:re\w*|sition)|merger|partner\w*|joint venture)\b/i,
  /\b(?:court|litigation|settlement|judgment)\b/i,
  /\b(?:credit agreement|financing|bond|offering|senior notes)\b/i,
];
const vague =
  /\b(?:furnished|press releases?|exhibits?|investor relations|the attached|news releases?|letter to (?:our|its) shareholders?|shareholder letter|corporate update)\b/i;
const explicit =
  /\b(?:passed away|passed (?:a |the )?resolution|presented|presentation to|trials?|dos(?:e|ing)|response to|filed with|petitioned?|appeal|prospectus|investments?|principal|disputes?|reserve estimates|new (?:product|division|service|location)|temporarily|closed|platform|appointed|appoint\w*|resign\w*|suspend\w*|dismiss\w*|step down|termination|litigation|partnership|reopen\w*|payments?|granted|received|agreed|approved|entered|planned|review of|relating to|regarding|concerning|about|launch\w*|merg\w+|invest\w* in|decid\w*|propos\w*|distribut\w*|operation\w* (?:metrics|results)|announcing|public offering|priced|death|acquir\w*|sale of|update on|agreement|financing|study|research|court|data|results|change\w* (?:in|to)|transaction|designat\w*)\b/i;
const contrast =
  /\b(?:not (?:yet |currently )?(?:to |be )?(?:pay|declare|proceed|plan|intend|launch|approved?|declare[d]?|enter|received?|increase|obtain|suspend|renew|close)|no (?:final |definitive )?(?:decision|assurance|agreement|intention|plans?|longer)|denied|declined|intends?|uncertain|assuming|could|would|may (?!\d)|might|until|subject to (?!section|the requirements)|if (?:the|and|any)|discretion|depends?|potential|expects? to|plans? to|propos\w*|pending|will not|decided|against|without agreement|awarded|considering|conditional)\b/i;
const joined =
  /\b(?:also (?:reported|issued|declared|announced|authorized|approved|named|entered)|in addition|separately|but|however|as well as|while|two releases|and (?:a (?:new|proposed)|named|appointed|approved|initiated|announced|declared|elected|resigned|authorized|filed|disclosed))\b/i;
const bare =
  /\b(?:a |the )?(?:press |news )?release (?:is|was|attached|dated|furnished|on|herewith|as)|\b(?:release|exhibit|statement|letter|attachment) (?:to|that|of|which|attached|and|hereby|has|dated)|\b(?:issued|provided|furnished) (?:the |a |an )?(?:attached )?(?:release|announcement|statement|update|information|press release|news release)\b/i;

// The previous raw reader had no multi-topic output. Hand-curated secondary
// subjects on catalog records are preserved separately by the application.
function previous(text) {
  const t = plain(text);
  return { scope: subjectCheck(t) === 'missing' ? 'missing' : 'one', ...readStatement(t) };
}

function planReading(input) {
  const text = plain(input);
  const earlier = previous(text);
  const kind = subjectCheck(text);
  const dividends = hasDividend.test(text);
  const separate = sections.test(text);
  const mixed = earnings.test(text) && policy.test(text);
  const local = { ...earlier };
  if (mixed) local.scope = 'mixed';
  // A decision to suspend is definite, even when a capital plan explains it.
  if (
    dividends &&
    /\b(?:has |have |had )?decided to (?:suspend|discontinue|cancel|cut|reduce|increase|resume) (?:the |its )?(?:regular |quarterly |cash )*dividends?\b/i.test(
      text
    ) &&
    !/\b(?:not|if|unless|conditional|subject to|pending)\b/i.test(text)
  )
    local.state = 'reported';
  const give = (reason) => ({ earlier, local, reason, request: asks.has(reason) });
  if (
    !text ||
    !/[a-z]{2}/i.test(text) ||
    /^(?:the |a )?(?:filing|announcement|notice|document|exhibit) (?:is |was )?(?:attached|enclosed|provided|available)\.?$/i.test(
      text
    )
  ) {
    local.scope = 'missing';
    local.state = 'unclear';
    return give('pointer');
  }
  if (separate || mixed) return give('sections');
  if (kind === 'missing') {
    if (
      /\b(?:announced|approved|authorized|considered|disclosed) (?:a |an |the |certain )?(?:changes?|developments?|resolutions?|actions?|updates?|matters?)\.?$/i.test(
        text
      )
    )
      return give('pointer');
    if (!explicit.test(text) && (bare.test(text) || vague.test(text) || text.split(' ').length < 7))
      return give('pointer');
    return give('subject');
  }
  if (joined.test(text) || local.action === 'multiple' || subjects.filter((p) => p.test(text)).length > 1)
    return give('clauses');
  if (contrast.test(text) || local.state !== 'reported') return give('decision');
  if (
    dividends &&
    (local.action === 'mention' ||
      local.action === 'pay' ||
      /\b(?:rights?|rates?|reinvestment|policy|waive\w*|preferred|future|previously|determination|payment of)\b/i.test(
        text
      ))
  )
    return give('distribution');
  if (kind === 'unmarked' || (vague.test(text) && text.split(' ').length > 85)) return give('subject');
  return give('simple');
}

function validLabels(item) {
  return (
    !!item && scopes.includes(item.scope) && states.includes(item.state) && actions.includes(item.action)
  );
}

// Split only at whitespace. Keep punctuation, order and offsets. The model
// references a supplied segment by letter, never by generating quoted text.
function segments(text) {
  const words = [...text.matchAll(/\S+/g)];
  const parts = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const last = words[i][0];
    const next = words[i + 1]?.[0] || '';
    const n = i - start + 1;
    const boundary =
      n >= 4 &&
      ((/[.!?;]$/.test(last) && !/^(?:Inc|Mr|Ms|Co|Ltd|Corp|Dr)\.$/i.test(last)) ||
        /^(?:and|but|while|separately|additionally|however|also|though|whereas)[,:]?$/i.test(next));
    if (!next || /^item$/i.test(next) || n >= 20 || (boundary && words.length - i > 3)) {
      parts.push([words[start].index, words[i].index + last.length]);
      start = i + 1;
    }
  }
  return parts;
}

// Evidence offsets are checked twice. Model strings are never rendered or
// recorded. Only non-overlapping substrings from the public input qualify.
function validEvidence(text, item) {
  if (!validLabels(item) || !Array.isArray(item.spans)) return false;
  if (item.spans.length !== scopes.indexOf(item.scope)) return false;
  if (item.scope === 'missing' && item.state !== 'unclear') return false;
  if (hasDividend.test(text) === (item.action === 'none')) return false;
  const allowed = segments(text);
  let end = 0;
  for (const span of item.spans) {
    if (!Array.isArray(span) || span.length !== 2 || !span.every(Number.isSafeInteger)) return false;
    const [a, b] = span;
    if (a < end || b <= a || b > text.length || !allowed.some(([x, y]) => a === x && b === y)) return false;
    const phrase = text.slice(a, b);
    if (phrase.trim() !== phrase || !/[A-Za-z]{3}/.test(phrase)) return false;
    end = b;
  }
  return true;
}

function concrete(evidence) {
  // An issuer name, filing date, URL or publication boilerplate alone cannot
  // rescue a previously missing subject.
  const noise =
    /\b(?:regulation fd|other events|financial statements and exhibits|current report|forward[- ]looking statements|business update|recent developments|press release|news release|corporate update|shareholder letter|letter to (?:its |our )?(?:share|stock)holders?|update (?:to|for) (?:share|stock)holders?|investor relations|form 8-k)\b/gi;
  const words =
    evidence
      .toLowerCase()
      .replace(noise, ' ')
      .match(/[a-z]{3,}/g) || [];
  const weak =
    /^(?:the|and|our|issued?|issuance|released?|announced?|announcements?|provided?|furnished?|published?|attached|copy|filed?|filing|document|exhibit|hereto|hereby|herein|incorporated|reference|dated|update[sd]?|progress|business|corporate|general|issuer|announcing|mailed|gave|published|disseminated|covering|company|shareholders?|stockholders?|investors?|relations|website|operating|operations?|other|events?|notice|material|information|details?|developments?|report|letter|statement|group|inc|corp|ltd|for|with|from|that|its|will|this|has|was|are|not|certain|concerning|recent|regarding|milestones|plans?|current|results?|quarter|today|january|february|march|april|may|june|july|august|september|october|november|december)$/;
  return words.some((w) => !weak.test(w)) && !/https?:|www\./i.test(evidence);
}

function combine(input, candidate) {
  const text = plain(input);
  const plan = planReading(text);
  const local = (reason) => ({ ...plan.local, basis: 'rules', reason, spans: [] });
  if (!plan.request) return local(plan.reason);
  if (!validEvidence(text, candidate)) return local('unavailable');
  const { scope, state, action, spans } = candidate;
  if (
    plan.local.scope === 'missing' &&
    scope !== 'missing' &&
    (!explicit.test(text) || !spans.some(([a, b]) => concrete(text.slice(a, b))))
  )
    return local('thin');
  // A single generic notice is not evidence of a second action. Preserve
  // explicit denials and conditions unless the local reader already resolved
  // an unrelated modifier. This is intentionally conservative.
  if (state === 'reported' && ['negated', 'tentative'].includes(plan.local.state))
    return local('condition');
  if (
    action !== 'none' &&
    scope !== 'missing' &&
    !spans.some(([a, b]) =>
      /dividend|distribut|suspend|declar|pay|rescind|reinstat/i.test(text.slice(a, b))
    )
  )
    return local('thin');
  return { scope, state, action, spans, reason: plan.reason, basis: 'deepseek' };
}
module.exports = {
  segments,
  scopes,
  states,
  actions,
  reasons,
  previous,
  planReading,
  validLabels,
  validEvidence,
  combine,
};
