// Decide whether a reviewed English notice names a subject. This does not
// confirm the action, classify the pair or change the historical ranking.
const notice =
  /\b(?:releases?|exhibits?\s*99(?:\.\d+)?|regulation fd|other events|see (?:the )?attachments?)\b/i;
const vagueEndings = [
  /\b(?:approved|authorized|adopted|announced|reported|considered|disclosed) (?:an? |the |certain )?(?:changes?|resolutions?|actions?|developments?|updates?)$/i,
  /\b(?:business|corporate|management|personnel|director|officer|board|governance) (?:matter|update)s?$/i,
  /\b(?:board|meeting) materials?$/i,
  /\b(?:notice|information|update) (?:on|concerning|about|regarding) (?:the )?(?:directors?|officers?|executives?|board)$/i,
  /\b(?:informed|notified) (?:the )?(?:issuer|registrant|company|board)$/i,
];
const topics = [
  // Results, operations and product updates.
  /\b(?:results of operations|(?:financial|operating|quarterly|annual|year[- ]end) results|earnings|deliveries)\b/i,
  /\b(?:sales (?:figures|update)|revenue growth|guidance|production (?:results|figures|volumes?)|supply chain)\b/i,
  /\b(?:product (?:line|launch|recall)|project (?:construction|update|completion)|expansion|strategic alternatives)\b/i,
  /\b(?:(?:FDA|regulatory) (?:action|approval|clearance|submission|meeting)|patent (?:grant|award))\b/i,
  /\b(?:clinical|pivotal|preclinical) (?:trials?|studies|study|data|results)\b/i,
  /\b(?:results|data) (?:of|from) (?:an? |the )?(?:independent |phase [\div]+ )?(?:study|trial)\b/i,
  // Capital, financing and listings.
  /\b(?:dividends?|repurchases?|buybacks?|stock split|share consolidation|splits? of (?:its |the )?(?:stock|shares))\b/i,
  /\b(?:(?:public|private|registered|direct|equity|stock|notes?|rights|debt|securities) offering|offering of)\b/i,
  /\b(?:tender offer|exchange offer|private placement|redemption of|redeem (?:all|its|the))\b/i,
  /\b(?:credit (?:agreement|facility)|financing (?:arrangement|agreement|transaction)|refinancing|debt restructuring|bankruptcy|chapter 11)\b/i,
  /\b(?:(?:name|ticker|symbol) change|changes? to (?:\S+ ){0,3}(?:name|ticker)|(?:new|changed|under the) (?:ticker|trading) symbol)\b/i,
  /\b(?:(?:begin|cease|commenc\w*) trading|delisting|listing (?:transfer|approval|requirements?|deficiency))\b/i,
  // Investor communication and governance.
  /\b(?:corporate|conference|poster|investor(?: relations)?|analyst|scientific) presentations?\b/i,
  /\bpresent(?:ed|ing|ation)? (?:materials? )?(?:at|to|for) (?:upcoming |its |the |an? )?(?:investors?|conferences?|meetings?)\b/i,
  /\b(?:investor (?:day|meetings?|conference)|shareholder (?:vote|meeting)|voting|appointment|appointed|resignation|resigned|succession|departure of|retirement of|hiring of|elected)\b/i,
  /\b(?:named|hired) (?:\S+ ){0,6}(?:president|chief|officer|director|ceo|cfo)\b/i,
  // Exclude the word acquisition in common issuer names.
  /\b(?:acquisition(?! (?:corporation|corp|co|inc)\b)|acquire|acquired|merger|business combination|new subsidiary)\b/i,
  /\b(?:(?:sale|purchase|disposition) of (?:its |the |substantially )?(?:business|assets|shares)|agreement to (?:purchase|sell|license|supply))\b/i,
  /\b(?:(?:strategic|commercial|license|licensing|collaboration|partnership|distribution|supply|settlement) agreement|joint venture|lawsuit|court (?:ruling|order|judgment))\b/i,
];
function needsSubject(row) {
  const text = typeof row?.title === 'string' ? row.title.replace(/\s+/g, ' ').trim() : '';
  if (!text) return true;
  const ending = text.replace(/[\s.,;:]+$/, '');
  const vague = text.split(' ').length <= 12 && vagueEndings.some((re) => re.test(ending));
  return (notice.test(text) || vague) && !topics.some((re) => re.test(text));
}
module.exports = { needsSubject };
