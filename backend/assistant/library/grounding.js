const {createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {compare}=require('./annual');
const {hasIssuer}=require('./filing-scope');
// Pinned separately from the runtime JSON. Verify the reviewed corpus before
// model selection as well as checking the returned excerpts after selection.
const reviewed=require('./reviewed.json');
const sources={passages:require('./passages.json'),filings:require('./filings.json'),annual:require('./annual.json')};
function trustedLibrary(){
  return Object.entries(sources).every(([name,rows])=>
    createHash('sha256').update(JSON.stringify(rows)).digest('hex')===reviewed[name]);
}
const corpus=[...require('./passages.json'),...require('./filings.json')];
const reference=new Map(corpus.map(row=>[row.id,structuredClone(row)]));

// Unknown qualifiers can change an otherwise valid figure (e.g. regional
// revenue). Fail closed on English issuer lookups, not on methodology queries.
const vocabulary=new Set((
  'apple aapl amazon amzn alphabet googl goog meta tesla tsla microsoft msft nvidia nvda costco cost '+
  'a an the for and of is in on it are where do does why what how to i can me from as or at has was be explain which when by with this about many did much its how '+
  'alone annual big combined compare comparison consolidated date dollar dollars during each earnings ended fee fees figure figures first fiscal full fy give '+
  'income line list membership million millions month months net nine operating period please profit q quarter quarterly quarters record report reported reports revenue revenues s sales separately '+
  'show take third three through to top total us usd week weeks were year years ytd vs versus between both find tell state amount amounts according sec k form filing filings company companies '+
  'book booked recognize recognized post posted could would you kindly pull look up check fetch quote extract locate want need like see know tell us also their company reported filing item statement values value actual recorded earned disclose disclosed list give find based '+
  'financial statements statement provide each separately per respectively numbers number get made make generate generated bring earn earned only standalone separately source cite cited sources include give specify ending'
).split(' '));
function unsupportedScope(question){
  const normalized=question.normalize('NFKC');
  if(!hasIssuer(normalized)||/\p{Script=Han}/u.test(normalized))return false;
  if(/\bu\.?s\.?\b(?!\.?\s+dollars?\b)/iu.test(normalized))return true;
  return (normalized.toLowerCase().match(/\p{L}+/gu)||[]).some(word=>!vocabulary.has(word));
}

// The assistant returns structured citations, not arbitrary generated prose.
// Check identities, fingerprints and complete derived comparisons before release.
function checkEvidence(result){
  const rows=result.evidence;
  if(!Array.isArray(rows))return 'missing_evidence';
  if(!rows.length)return result.status==='insufficient'&&!result.comparison?'abstained':'missing_evidence';
  if(result.comparison){
    const {rows:pair,metric,start}=result.comparison;
    const expected=compare(pair?.[0]?.ticker,pair?.[1]?.ticker,metric,start);
    if(!expected || !isDeepStrictEqual(expected.evidence,rows) ||
       !isDeepStrictEqual(expected.comparison,result.comparison))return 'comparison_mismatch';
  }else{
    if(new Set(rows.map(r=>r?.id)).size!==rows.length)return 'duplicate_source';
    for(const row of rows){
      const source=reference.get(row?.id);
      if(!source || row.url!==source.url || row.locator!==source.locator)return 'citation_mismatch';
      if(!isDeepStrictEqual(row,source))return 'claim_mismatch';
      if(row.issuer && createHash('sha256').update(row.text).digest('hex')!==row.excerpt_sha256)return 'excerpt_mismatch';
    }
  }
  return 'verified';
}
function verifiedResult(result){
  const check=checkEvidence(result);
  if(['verified','abstained'].includes(check))return {...result,grounding:check};
  const {comparison,review,...rest}=result;
  return {...rest,status:'insufficient',evidence:[],reason:'evidence_mismatch',grounding:'blocked',
    ...(review?{review:{...review,outcome:'insufficient'}}:{})};
}
module.exports={trustedLibrary,unsupportedScope,checkEvidence,verifiedResult};
