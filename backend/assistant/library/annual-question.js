const {compare}=require('./annual');
const aliases={apple:'AAPL',苹果:'AAPL',蘋果:'AAPL',microsoft:'MSFT',微软:'MSFT',微軟:'MSFT',
  amazon:'AMZN',亚马逊:'AMZN',nvidia:'NVDA',英伟达:'NVDA',英偉達:'NVDA',tesla:'TSLA',特斯拉:'TSLA',
  alphabet:'GOOGL',google:'GOOGL',goog:'GOOGL',谷歌:'GOOGL',costco:'COST',好市多:'COST',开市客:'COST'};

// A narrow, explicit two-issuer/two-year grammar. Do not turn unsupported
// qualifiers (e.g. cloud revenue, excluding fees, EUR) into consolidated facts.
function annualQuestion(question) {
  const ids=[], years=[], metrics=[];
  // Keep the uppercase ticker COST distinct from a request about cost.
  const normalized=question.normalize('NFKC').replace(/\bCOST\b/g,'Costco').toLowerCase();
  let rest=normalized
    .replace(/\b(?:apple|aapl|msft|microsoft|amazon|amzn|alphabet|google|googl?|meta|nvda|nvidia|tesla|tsla|costco)\b|苹果|蘋果|微软|微軟|亚马逊|英伟达|英偉達|特斯拉|谷歌|好市多|开市客/gu,
      name=>{ids.push(aliases[name]||name.toUpperCase());return ' @ ';})
    .replace(/(?:fy\s*)?((?:19|20)\d{2})(?!\d)/gu,(_,year)=>{years.push(Number(year));return ' # ';});
  if(years.length<2 || !ids.length)return undefined;
  // Interleaved issuer/date pairs could mean two isolated figures.
  if(ids.length>1 && !['@@##','##@@'].includes(rest.replace(/[^@#]/g,'')))return null;
  rest=rest.replace(/[@#]/g,' ');
  if(ids.length===1)rest=rest.replace(/\b(?:net|sales|membership|fees?|list|each|dollar|figures?|quarter|third|q3|ytd)\b|['’]s|净销售额|会员费|第三季度|单季|累计/gu,' ');
  rest=rest.replace(/\b(?:operating (?:income|profit)|revenues?)\b|营业利润|營業利潤|经营利润|营业收入|營業收入|营收|營收|总收入|收入/gu,
    metric=>{metrics.push(/operating|利润|利潤/u.test(metric)?'operating':'revenue');return ' ';})
    .replace(/\b(?:compare|comparison|versus|vs|and|for|in|from|to|between|the|show|what|were|was|is|are|did|how|much|report|reported|of|total|consolidated|annual|fiscal|years?|usd|millions?|growth|change|rate|please)\b/gu,' ')
    .replace(/对照|列出|金额|比较一下|比较|对比|請|请|分别|和|与|及|的|至|到|财年|年|是多少|多少|增长率|增长|同比|变化|百万美元/gu,' ')
    .replace(/[\s,.?、。&–—-]/gu,'');
  if(ids.length===1){
    // Preserve single-company lookups, but never drop an unknown second issuer.
    return rest ? null : undefined;
  }
  if(rest || metrics.length!==1 || ids.length!==2 || years.length!==2 || years[1]!==years[0]+1)return null;
  return compare(ids[0],ids[1],metrics[0],years[0]);
}
module.exports={annualQuestion};
