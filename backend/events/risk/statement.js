// Second reader. Read the status of the relevant
// statement separately from the dividend action. Do not infer execution,
// entitlement or a new dividend rate from a headline, a date or a price.
const { firstCue, plain, readAction, subjectCheck } = require('./semantics');

const dividend = /\bdividends?\b/i;
const denied =
  /\b(?:not (?:yet )?(?:to |currently |intend to |expect to |plan to )?(?:approve|authorize|declare|make|pay|receive|proceed|enter|resume|reinstate|suspend|cancel|increase|raise|adopt|renew|complete|execute|sign|consummate|initiate|reduce|terminate|pursue|issue|plan|intend|expect)\w*|never|no (?:current |present |immediate )?(?:intention|intent|plans?|agreements?|dividends?)|neither|denies|denied|reject(?:s|ed)?|decision against|will not|cannot|won't|hasn't|haven't|didn't|doesn't|declin(?:es|ed) to|decided against|forego|forgo|skipp?ed)\b/i;
const pending =
  /\b(?:no (?:final |definitive )?(?:decision|determination|assurance|guarantee)|not (?:yet )?(?:made (?:a |any )?(?:final )?(?:decision|determination)|decided|determined|assured|guaranteed|certain)|uncertain|undecided|cannot (?:confirm|assure|guarantee|determine|predict)|subject to (?:\S+ ){0,6}(?:approval|discretion|conditions)|conditioned (?:on|upon)|conditional(?:ly)?|contingent|depends? (?:upon|on)|under consideration|pending approval|still considering|remains? to be (?:seen|determined)|no certainty|whether to|if (?:an? |the |any |so )?(?:board|approved|declared|paid|authorized)|likely to|planned to|expecting to|planning to|plans? to|intends? to|aims? to|expects? to|anticipates? (?:that|paying|declaring)|expected to|proposed dividends?|considering (?:an? |the )?|explor(?:es|ing) (?:an? |the )?|propos(?:e|es) to)\b/i;
const routine =
  /\b(?:not only|without limitation|non[- ]cumulative|no (?:later|earlier|less|more) than|not (?:less|more) than|not to exceed|no (?:change|par value)|no action is required|not (?:be )?deemed (?:to be )?(?:filed|incorporated)|no longer (?:be )?subject to)\b/gi;
const policy =
  /\b(?:retains? (?:the )?(?:right|power|authority|discretion)|reserves? the right|at (?:any time|its sole discretion)|as (?:it |they )?(?:may|shall) deem|if any,? (?:that|as)|right to receive|entitled to (?:receive|any)|subject to the (?:limitations|terms)|shall not|in the event (?:of|that)|as and when|if (?:and when|any) (?:declared|paid)|may (?:from time to time|at any time)|unless (?:and until|otherwise)|(?:payment|declaration) of (?:any )?future dividends|future dividends (?:are|will|may|if)|may or may not)\b/i;
const firstPayment =
  /\b(?:initiat(?:e[sd]?|ing|ion)|commencement|inaugural|first(?:[- ]ever)?(?! (?:quarter |time |since |increase|half |fiscal )))(?: [a-z-]+){0,5} dividends?\b/i;
const declaration = /\bdeclar(?:e[ds]?|ing|ations?)(?: [\w$.%-]+){0,10} dividends?\b/i;

const changes = ['increase', 'reduce', 'cancel', 'resume', 'suspend', 'initiate', 'maintain'];
function focus(text) {
  // Clear printed mastheads and bound the scope at a sentence or adversative.
  // Never count a boilerplate denial of filing status as a denial of the event.
  const fragments = text
    .replace(routine, ' ')
    .replace(/\b(?:Inc|Ltd|Corp|Co|Dec|Nov|Oct|Sep|Aug|Jul|Jun|Apr|Mar|Feb|Jan)\./gi, (s) => s.slice(0, -1))
    .split(
      /(?:\.(?=\s+[A-Z])|;|\b(?:but|however|whereas|although)\s+|\band\s+(?=(?:the (?:board|company) |it |we )?(?:has |will |did |plans |expects |intends |anticipates |proposes |declared |to suspend |increased |reduced )))/i
    )
    .map((s) => s.trim())
    .filter(Boolean);
  const portions = fragments.filter((s) => dividend.test(s));
  if (!portions.length) return text.replace(routine, ' ');
  if (portions.length > 1) {
    const actions = portions.map(readAction);
    const distinct = new Set(actions.filter((r) => changes.includes(r.action)).map((r) => r.action));
    if (distinct.size > 1) return null;
    for (const action of new Set(actions.map((r) => r.action))) {
      const statuses = new Set(actions.filter((r) => r.action === action).map((r) => r.state));
      if (statuses.has('negated') && statuses.has('reported')) return null;
    }
  }
  let best = portions[0];
  for (const p of portions) {
    const newer = readAction(p);
    if (changes.includes(newer.action)) {
      best = p;
      if (newer.state === 'reported') break;
    } else if (declaration.test(p) || /\b(?:will|intends? to|expects? to|not to|plans? to) pay\b/i.test(p))
      best = p;
  }
  return best;
}

function readStatement(input) {
  const text = plain(input);
  const unknown = (action = 'none') => ({ state: 'unclear', action });
  if (!text || !/[a-z]{2}/i.test(text)) return unknown();
  const hasDividend = dividend.test(text);
  let scope = focus(text);
  if (!scope) return unknown('multiple');
  if (
    hasDividend &&
    /\b(?:suspended|halted) (?:\S+ ){0,5}dividends?,? (?:in the event|if|should)\b/i.test(scope)
  )
    scope = scope.split(/\b(?:in the event|if|should)\b/i)[0];
  const parsed = readAction(scope);
  let action = parsed.action;
  if (hasDividend) {
    if (
      /\bdividend (?:reinvestment|re-investment|equivalent|yield|income|rights?)\b/i.test(scope) &&
      !declaration.test(scope)
    )
      action = 'mention';
    if (
      /\b(?:held|hold|owned|own|fewer|less) (?:\S+ ){0,7}(?:shares|stock)\b/i.test(scope) &&
      /\b(?:lower|higher|smaller|larger) (?:quarterly |cash )?dividend\b/i.test(scope) &&
      !/\bper (?:common )?share\b/i.test(scope)
    )
      action = 'mention';
    if (/\b(?:suspend|suspended|suspension)\b.{0,40}\bor (?:cancel|reduce|eliminate)\b/i.test(scope))
      return unknown('multiple');
    if (
      /\b(?:increased|reduced|suspended|cancelled|raised|resumed) (?:and|or) (?:increased|reduced|suspended|cancelled|raised|resumed)\b/i.test(
        scope
      ) ||
      /\b(?:but|however) (?:it )?(?:increased|raised|cut|reduced|suspended|resumed|cancelled) (?:it|them)\b/i.test(
        text
      )
    )
      return unknown('multiple');
    if (/\bdividend increase since\b/i.test(scope)) action = 'increase';
    else if (
      /\b(?:not changed|left unchanged|unchanged from|kept (?:the |its )?dividend|remains? (?:the )?same)\b/i.test(
        scope
      )
    )
      action = 'maintain';
    else if (
      firstPayment.test(scope) &&
      !['suspend', 'reduce', 'increase', 'cancel', 'resume'].includes(action)
    )
      action = 'initiate';
    else if (declaration.test(scope) && ['announce', 'multiple', 'mention', 'pay', 'none'].includes(action))
      action = 'declare';
    if (action === 'multiple') return unknown(action);
    // Denial of a separate deal or a share repurchase is not a denial of
    // the dividend. Keep a decision covering two verbs together.
    const pivot = scope.search(
      /\b(?:intends?|expects?|plans?|proposes?) to (?:pay|declare|resume|suspend|raise|reduce|increase|reinstate)\b/i
    );
    if (pivot > 0 && /\band\s*$/i.test(scope.slice(0, pivot))) scope = scope.slice(pivot);
  }
  const simple = firstCue(scope);
  if (/\?\s*$/.test(text) || policy.test(scope)) return unknown(action);
  if (
    /\b(?:not (?:yet )?ruled out|cannot rule out|cannot exclude|not precluded|does not exclude|no longer certain|not guaranteed|may not|might not)\b/i.test(
      scope
    )
  )
    return { state: 'tentative', action };
  if (action === 'maintain' && /\bnot changed\b/i.test(scope) && !pending.test(scope))
    return { state: 'reported', action };
  if (
    /\b(?:not|no) (?:yet )?(?:made (?:a |any )?(?:final )?(?:decision|determination)|decided|determined|decision|assurance|guarantee)|\bcannot (?:confirm|guarantee|assure|determine|predict)\b/i.test(
      scope
    )
  )
    return { state: 'tentative', action };
  if (
    /\b(?:may|could|would) (?:not |be )?(?:terminate[ds]?|pay|declare|suspend|resume|reduce|increase|reinstate)\b/i.test(
      scope
    )
  )
    return { state: 'tentative', action };
  if (denied.test(scope)) return { state: 'negated', action };
  if (pending.test(scope)) return { state: 'tentative', action };
  if (
    hasDividend &&
    /\b(?:dividends? (?:were|was|is|are|has been|have been|will be) not|(?:did |will |has |have |was |were )?not (?:be )?(?:declared|paid|approved|increased|suspended|reduced|announced|cancelled|canceled)|no (?:quarterly |cash |regular )*dividends? (?:will|were|have|are|was|has|is))\b/i.test(
      scope
    )
  )
    return { state: 'negated', action };
  if (
    /\b(?:sought rescission|has (?:reversed|rescinded)|was (?:reversed|rescinded)|had rescinded|reduced (?:the |its )?(?:quarterly )?distribution|announced (?:the |its )?(?:cancellation|suspension))\b/i.test(
      scope
    )
  )
    return { state: 'reported', action };
  if (!hasDividend && subjectCheck(text) === 'missing') return unknown();
  if (
    hasDividend &&
    action === 'mention' &&
    !/\b(?:announced|notified|notifying|mailed|resulted|resulting|was|reported)\b/i.test(scope)
  )
    return unknown(action);
  if (simple.state === 'negated' && !/\b(?:notwithstanding|with no planned|denial order)\b/i.test(scope))
    return { state: 'negated', action };
  if (
    simple.state === 'tentative' &&
    !/\b(?:shareholder proposal|pending litigation|court (?:ruling|order)|(?:was|were) proposed)\b/i.test(
      scope
    )
  )
    return { state: 'tentative', action };
  if (
    !hasDividend &&
    parsed.state === 'unclear' &&
    !/\b(?:reduced|awarded|sued|filed|rescinded|revoked|received|approved|waived|disclosed|requested|published|signed|entered|announced|executed|completed|cancelled|canceled)\b/i.test(
      scope
    )
  )
    return unknown();
  return { state: 'reported', action };
}

module.exports = { readStatement };
