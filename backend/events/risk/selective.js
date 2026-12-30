// Keep "is a topic identifiable?" independent of "did it happen?".
// The reader accepts only text. Neither study membership nor returns are inputs.
const { plain, subjectCheck } = require('./semantics');
const { previous, planReading: firstPlan, validEvidence } = require('./hybrid');

const dividend = /\bdividends?\b/i;
const openDecision =
  /\b(?:no (?:final |definitive )?(?:decision|determination) (?:has|was|is|had)|not (?:yet )?(?:decided|determined|made (?:a |any )?(?:final |definitive )?(?:decision|determination))|yet to (?:decide|determine)|remains? (?:open|undecided)|no assurance|cannot (?:assure|guarantee|confirm)|not guaranteed)\b/i;
const refusal =
  /\b(?:decided (?:against|not to)|(?:has |have |had )?no (?:current |present |immediate )?(?:intentions?|plans?)|(?:do|does|did|will|would|has|have|had|is|are) not (?:currently )?(?:intend|plan|expect|pursue|participate|consent|agree|authoriz\w*|approve\w*|enter\w*|sign\w*|proceed|adopt\w*|accept\w*|consummate|receive\w*|declar\w*|pay|make|complete\w*)|reject(?:ed|s)|denie[ds]|declined to|failed to (?:obtain|receive)|voted (?:down|against))\b/i;
const proposal =
  /\b(?:intends? to|expects? to|proposed|plans? to|subject to (?:the |final )?(?:board |shareholder |regulatory )?approval|pending approval|propos\w* to|contingent (?:on|upon)|conditioned (?:on|upon)|under consideration|considering (?:a|an|the|whether)|may (?:not |be )?(?:declare|pay|decide|close)|could|might|whether to|seeks? to)\b/i;
const eventNoun =
  /\b(?:unusual trading|index (?:membership|inclusion)|inclusion (?:in|into)|litigation|lawsuit|court|prosecut\w+|meetings? of (?:its |the )?(?:stockholders|shareholders|holders)|(?:annual|special|adjourned|rescheduled) meetings?|participat\w* in .{0,85}(?:summit|symposium|conference|forum)|reorgani[zs]ation|operating metrics|distribution[s]? (?:of|per)|declared (?:a |the )?distributions?|tax (?:information|forms?)|signed an? agreement|(?:operational|production) (?:pause|shutdown)|(?:acquisition|sale|disposition) of|(?:change|extension) (?:of|to|in) (?:its |the )?(?:maturity|record|closing|expiration|payment) date)\b/i;
const marker =
  /\b(?:announce[ds]? (?:that|its|the|a)|announcing|regarding|concerning|in response to|with respect to|about|disclos(?:e[ds]|ing)|in connection with|relating to|update on|received|opening|filed (?:a|an|suit)|new (?:service|division|product)|covered|concluded|held|terminat\w*|reached|achiev\w*|proceedings?|completion|partners?|approved|decided|intention|change (?:in|to)|plans? to|court|offering|pricing|closed|settle\w*|trial|result[s]?|appeal|investments?|appointed|retir\w*|step\w* down|facility|ceased|contracts?|licens\w+|entered|payment|presented|agreement|launch\w*|pending|separation|closing|study|recommendations?|dosed|developed|order|granted|resign\w*|publication of|submitted|additional (?:financing|funding)|issued (?:new |additional )?(?:shares|notes))\b/i;
const boilerplate =
  /\b(?:corporate update|business developments?|shareholder letter|letter to (?:its |our )?(?:shareholders|stockholders)|update (?:on|to) (?:our |the |its )?(?:company|shareholders|stockholders)|recent developments?|unspecified|general business update|attached statement)\b/i;
const joined =
  /\b(?:separately|(?:and|also) (?:a proposed|proposed|declared|approved|issued|appointed|named|announced|filed|resigned|authorized|executed|reported|elected|entered)|multiple releases|in addition|alongside|together with|as well as)\b/i;
const headings = /\bitem\s+(?:1\.01|2\.02|5\.02|7\.01|8\.01)\b/gi;
const mixed =
  /\b(?:results of operations|financial results|quarterly (?:results|earnings)|reported .{0,32}results)\b/i;
const distinct =
  /\b(?:dividends?|repurchase (?:authorization|program)|(?:share|stock) (?:repurchase|buyback|split)|leadership transition|merger agreement|resignation|announced (?:the |an? )?appointment)\b/i;
const changes = new Set(['maintain', 'suspend', 'reduce', 'increase', 'cancel', 'initiate', 'resume']);
// Require a specific object. A generic letter, conference link, date or
// file reference cannot independently clear a paused notice.
const topicPhrase =
  /\b(?:inclusion of .{1,100} (?:index|indices)|(?:passed away|death of)|(?:consolidation|merger) (?:of|with)|(?:going[- ]private|takeover|buyout) (?:proposal|offer)|presented .{0,55}to (?:investors|analysts|shareholders)|(?:up|de)list(?:ed|ing)|status of (?:the |a )?(?:transaction|merger|acquisition)|(?:declar\w*|pay|suspend\w*) (?:\S+ ){0,5}distributions?|closure of|(?:pandemic|virus|coronavirus|disaster) response|response to (?:the )?(?:coronavirus|pandemic|covid-19))\b/i;

function payout(text, base) {
  const declaration = /\bdeclar(?:e[ds]?|ing|ations?)\b/i.test(text);
  const payment = /\b(?:pay(?:ment[s]?|ing|able|s)?|paid)\b/i.test(text);
  const act = declaration ? 'declare' : payment ? 'pay' : base.action;
  const generic =
    /\b(?:sole discretion|at (?:its|the) discretion|discretion of|shall (?:not |only )?|in the event (?:that|of)|event of default|unless (?:and until |all |full )|entitled to|future (?:cash )?dividends|without (?:the |prior )?approval|restricted from|may (?:from time to time|at any time)|right to receive|subject to (?:the )?(?:terms|restrictions|limitations)|if (?:our|the) board (?:declares|elects)|from time to time|will depend (?:on|upon))\b/i.test(
      text
    );
  const alternatives =
    /\b(?:reduce[ds]?|suspend(?:ed)?|cancel(?:led)?|cut|rescind(?:ed)?|resume[d]?|increase[d]?)\b.{0,52}?\b(?:or|and|as well as) (?:to |be )?(?:reduc\w*|suspend\w*|eliminat\w*|discontinu\w*|cancel\w*|increas\w*|resum\w*)\b/i;
  if (alternatives.test(text)) return { state: 'unclear', action: 'multiple' };
  if (
    base.action === 'multiple' &&
    base.state === 'unclear' &&
    /\b(?:suspension|reduction|resumption|cancellation) of\b/i.test(text)
  )
    return { state: 'unclear', action: 'multiple' };
  if (
    /\b(?:in the event|event of default|subject to restrictions)\b/i.test(text) &&
    /\b(?:shall|would|unless|preferred stock)\b/i.test(text)
  )
    return { state: 'unclear', action: base.action };
  if (
    /\bdividend reinvestment plan\b/i.test(text) &&
    /\b(?:approved|adopted|amended|implemented|amends|established)\b/i.test(text) &&
    !declaration &&
    !refusal.test(text) &&
    !proposal.test(text) &&
    !openDecision.test(text)
  )
    return { state: 'reported', action: 'mention' };
  if (
    /\b(?:stock splits?|reverse split)\b/i.test(text) &&
    /\b(?:or|and|any) stock dividend\b/i.test(text) &&
    !declaration
  )
    return { state: 'unclear', action: 'mention' };
  if (
    generic &&
    !/\b(?:declared|paid (?:an? |the )?(?:cash |quarterly )?dividend|voted to|announced (?:an? |the )?(?:increase|decrease))\b/i.test(
      text
    ) &&
    !refusal.test(text.replace(/\bwill not (?:declare|pay)\b/gi, ' '))
  )
    return { state: 'unclear', action: changes.has(base.action) ? base.action : act };
  if (openDecision.test(text))
    return { state: 'tentative', action: changes.has(base.action) ? base.action : act };
  if (refusal.test(text) && !/\b(?:not only|in addition|separately|however|but|except)\b/i.test(text)) {
    if (/\bnot (?:to )?declar\w*|no .{0,40}plans? to declar\w*/i.test(text))
      return { state: 'negated', action: 'declare' };
    if (/\bnot (?:to )?pay\b/i.test(text)) return { state: 'negated', action: 'pay' };
  }
  if (
    /\b(?:same dividend (?:amount|rate)|unchanged (?:from|at)|dividend (?:remains|is) unchanged)\b/i.test(
      text
    ) &&
    !proposal.test(text) &&
    !refusal.test(text) &&
    !/\bnot\b/i.test(text)
  )
    return { state: 'reported', action: 'maintain' };
  if (
    !changes.has(base.action) &&
    /\b(?:will|plans? to|intends? to|expects? to|continue to|continue) pay(?:ing)? (?:an? |the |its )?(?:regular |quarterly |cash |special )*dividends?\b/i.test(
      text
    ) &&
    !declaration &&
    !refusal.test(text)
  )
    return { state: proposal.test(text) ? 'tentative' : base.state, action: 'pay' };
  return null;
}
function statement(text, base) {
  if (dividend.test(text)) return payout(text, base);
  if (
    /\b(?:at any time|reserves? (?:the )?right|in its (?:sole )?discretion)\b/i.test(text) &&
    /\b(?:may|can|shall)\b/i.test(text)
  )
    return { state: 'unclear', action: 'none' };
  if (openDecision.test(text)) return { state: 'tentative', action: 'none' };
  if (
    refusal.test(text) &&
    !/\b(?:unless|if |provided that|in the event|without limitation|may (?:not |also )?|shall|would|could)\b/i.test(
      text
    )
  )
    return { state: 'negated', action: 'none' };
  if (
    /\b(?:subject to approval|contingent upon)\b/i.test(text) &&
    /\b(?:each|all|any) (?:such |annual )?(?:grant|awards?|issuances?|payments?)\b/i.test(text)
  )
    return { state: 'unclear', action: 'none' };
  if (
    proposal.test(text) &&
    !/\b(?:approved|executed|signed|was nominated|was proposed|filed|reported|are pleased|has (?:completed|cancelled|canceled|adopted)|active|considering a (?:broad|wide) (?:range|variety))\b/i.test(
      text
    ) &&
    !refusal.test(text)
  )
    return { state: 'tentative', action: 'none' };
  return null;
}

function planReading(input) {
  const text = plain(input);
  const first = firstPlan(text);
  const local = { ...first.local };
  const give = (reason, request = false) => ({ earlier: first.earlier, local, reason, request });
  if (!text || !/[a-z]{2}/i.test(text)) return give('pointer');
  const named = subjectCheck(text);
  const confident = statement(text, local);
  if (confident) Object.assign(local, confident);
  const topic = eventNoun.test(text) || topicPhrase.test(text);
  if (local.scope === 'missing' && topic) local.scope = 'one';
  const itemCount = new Set((text.match(headings) || []).map((h) => h.toLowerCase())).size;
  const capital =
    (mixed.test(text) || /\b(?:posted|issued|reported|announced) (?:\S+ ){0,3}earnings\b/i.test(text)) &&
    distinct.test(text);
  if (capital) local.scope = 'mixed';
  if (itemCount > 1 || capital || first.reason === 'sections') return give('sections', true);
  if (local.scope === 'missing') {
    // Do not pay for empty pointers or let references to an attachment
    // supply an event. A detailed release can still warrant a second read.
    if (local.state === 'reported') local.state = 'unclear';
    if (
      /\b(?:approved|reported|disclosed|authorized|announced|considered) (?:the |an? |certain )?(?:changes?|developments?|updates?|actions?|matters?|resolutions?)[.! ]*$/i.test(
        text
      ) ||
      !marker.test(text) ||
      (boilerplate.test(text) &&
        !/\b(?:entered|new product|trial|sale of|received|approved|transaction|completed|study|launched|estimated)\b/i.test(
          text
        ))
    )
      return give('pointer');
    return give('subject', true);
  }
  if (joined.test(text)) return give('clauses', true);
  if (confident) return give('decision');
  if (first.reason === 'clauses' || local.action === 'multiple') return give('clauses', true);
  if (dividend.test(text) && first.request) return give('distribution', true);
  if (named === 'named' && !proposal.test(text) && !refusal.test(text) && !dividend.test(text))
    return give('simple');
  if (topic && itemCount === 1) return give('simple');
  if (named === 'unmarked' && local.state === 'reported' && !first.request) return give('simple');
  if (local.state !== 'reported' || proposal.test(text) || refusal.test(text))
    return give('decision', true);
  return give('simple');
}

// Resolve dimensions separately. An unproven claim stays uncertain even if
// the second topic is obvious. Never infer an actual payment or a match.
function combine(input, candidate) {
  const text = plain(input);
  const plan = planReading(text);
  const rules = (reason) => ({ ...plan.local, basis: 'rules', reason, spans: [] });
  if (!plan.request) return rules(plan.reason);
  if (!validEvidence(text, candidate)) return rules('unavailable');
  const { spans, scope } = candidate;
  const base = plan.local;
  if (scope === 'missing') return rules('thin');
  const evidence = spans.map(([a, b]) => text.slice(a, b)).join(' ');
  if (
    base.scope === 'missing' &&
    (!marker.test(text) || boilerplate.test(evidence) || !/[A-Za-z]{4}/.test(evidence))
  )
    return rules('thin');
  if (
    dividend.test(text) &&
    !/\b(?:dividend\w*|pay\w*|declar\w*|suspend\w*|resum\w*|distribut\w*|increas\w*|reduc\w*)\b/i.test(
      evidence
    )
  )
    return rules('thin');
  let { state, action } = candidate;
  const firm = statement(text, base);
  if (firm) ({ state, action } = firm);
  if (['negated', 'tentative'].includes(base.state) && state === 'reported') state = base.state;
  if (base.action === 'multiple' && action === 'mention') action = base.action;
  if (changes.has(base.action) && ['mention', 'pay', 'declare', 'announce'].includes(action))
    action = base.action;
  if (base.action === 'declare' && ['pay', 'mention', 'announce'].includes(action)) action = base.action;
  if (base.action === 'pay' && action === 'mention') action = base.action;
  if (
    base.state === 'unclear' &&
    state === 'reported' &&
    (refusal.test(text) || proposal.test(text) || openDecision.test(text))
  )
    state = 'unclear';
  if (base.state === 'negated' && state === 'tentative' && refusal.test(text) && !openDecision.test(text))
    state = 'negated';
  const held = state !== candidate.state || action !== candidate.action;
  if (held && base.scope === scope && state === base.state && action === base.action)
    return rules('condition');
  return { scope, state, action, basis: 'deepseek', reason: held ? 'condition' : plan.reason, spans };
}
module.exports = { previous, planReading, combine, validEvidence };
