// Consolidated filing figures are selected by the requested company, measure and reporting period.
const issuers = {
  aapl:/\b(?:apple|aapl)\b|苹果|蘋果/iu,
  amzn:/\b(?:amazon|amzn)\b|亚马逊|亞馬遜/iu,
  googl:/\b(?:alphabet|googl?)\b|谷歌/iu,
  meta:/\bmeta\b/iu,
  nvda:/\b(?:nvidia|nvda)\b|英伟达|英偉達|輝達/iu,
  tsla:/\b(?:tesla|tsla)\b|特斯拉/iu,
  msft:/\b(?:microsoft|msft)\b|微软|微軟/iu,
  cost:/\bCostco\b|好市多|开市客|開市客/iu
};
const revenue = /\b(?:revenues?|sales|top[- ]line)\b|营业收入|營業收入|销售收入|銷售收入|营收|營收/u;
const operating = /\boperating (?:income|profit|earnings)\b|营业利润|營業利潤|经营利润|經營利潤/u;
const unsupported = /\b(?:monthly|calendar(?: year| quarter| q[1-4])|trailing|rolling|comparable sales|same-store sales|segment|margin|growth|forecast|estimate|adjusted|eps|share|yoy|azure|iphone|cloud|services|aws|international|automotive|energy|advertising|youtube|search|gaming|data cent(?:er|re)|reality labs|family of apps|europe|china|canada|us segment|net income|net profit|tax|cash flow)\b|自然季度|过去\s*\d+\s*周|日历年|曆年|增长|增長|利润率|利潤率|每股|净利润|淨利潤|预测|預測|大中华|加拿大|汽车|汽車|广告|廣告|数据中心|資料中心|业务|業務|部门|部門|环比|同比|毛利|调整后|調整後|%/iu;
const unsupportedUnits = /\b(?:billions?|thousands?) (?:of |in )?(?:u\.?s\.? dollars?|dollars?|usd)\b|\bin (?:usd )?(?:billions?|thousands?)\b|(?:单位|單位)[为為是]?\s*(?:十亿|十億|亿|億|千)美元/iu;
const otherCurrency = /\b(?:HKD|CNY|RMB|CNH|EUR|GBP|JPY|CAD|AUD|CHF|INR|euros?|pounds? sterling|yens?)\b|港[幣币元]|人民[幣币]|歐元|欧元|英鎊|英镑|日[圓圆元]|加[幣币元]|澳[幣币元]|[€£¥￥]/iu;

function fiscalYears(question) {
  const digits='〇一二三四五六七八九';
  const normalized=question.normalize('NFKC').replace(/[〇一二三四五六七八九]{4}/gu, s=>[...s].map(c=>digits.indexOf(c)).join(''))
    .replace(/\bfy\s*['’]?(\d{2})(?!\d)/giu,'20$1');
  return [...new Set((normalized.match(/(?:19|20)\d{2}/g)||[]).map(Number))];
}

function reportingPeriod(question, years) {
  const englishOrdinals=['first','second','third','fourth'];
  const quarterNumbers=[
    ...Array.from(question.matchAll(/\bq\s*([1-4])\b/giu),m=>Number(m[1])),
    ...Array.from(question.matchAll(/\b(first|second|third|fourth)\s+(?:fiscal\s+)?quarter\b/giu),
      m=>englishOrdinals.indexOf(m[1].toLowerCase())+1),
    ...Array.from(question.matchAll(/(?:第|前)?([一二三四1-4])\s*(?:财季|財季|季(?:度)?)/gu),
      m=>/[1-4]/u.test(m[1])?Number(m[1]):'一二三四'.indexOf(m[1])+1)
  ];
  const weekCounts=Array.from(question.matchAll(/\b(\d+)\s*[- ]?weeks?\b|(\d+)\s*周/giu),m=>Number(m[1]||m[2]));
  const monthNames={three:3,six:6,nine:9,twelve:12,'三':3,'六':6,'九':9,'十二':12};
  const monthCounts=Array.from(question.matchAll(/\b(\d+|three|six|nine|twelve)\s*[- ]?months?\b|(\d+|三|六|九|十二)\s*[个個]?月(?!\s*\d{1,2}日)/giu),
    m=>monthNames[(m[1]||m[2]).toLowerCase()]??Number(m[1]||m[2]));
  const ytdLength=weekCounts.some(n=>n>14) || monthCounts.some(n=>n>3);
  const quarterLength=weekCounts.some(n=>n<=14) || monthCounts.some(n=>n<=3);
  const ytd=/\b(?:ytd|year[- ]to[- ]date|through\s+(?:q\s*[1-4]|(?:the\s+)?(?:first|second|third|fourth)\s+(?:fiscal\s+)?quarter))\b|截至第?[一二三四1-4]\s*(?:财季|財季|季(?:度)?)|(?:财年|財年)?累计|累計|前[一二三四1-4]\s*(?:财季|財季|季度)/iu.test(question)||ytdLength;
  if(!quarterNumbers.length && !ytd && !quarterLength &&
    !/\b(?:quarters?|quarterly|10-q)\b|季度|季报|季報/iu.test(question)) return {quarter:null,kinds:['annual']};

  const quarters=[...new Set(quarterNumbers)];
  // Annual and interim figures, multiple quarter numbers and relative dates need separate requests.
  const conflicting=/\b(?:full[- ](?:fiscal )?year|annual|10-k|last|latest|previous)\b|全年|上季|最新季度|\b(?:19|20)\d{2}-\d{2}-\d{2}\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b|\d{1,2}月\d{1,2}日/iu;
  if(quarters.length!==1 || !years.length || conflicting.test(question)) return null;
  const comparesPeriods=/\b(?:q\s*[1-4]|quarter)\s+(?:vs\.?|versus|and)\s+(?:ytd|year[- ]to[- ]date)\b/iu.test(question);
  if(ytd && quarterLength && !ytdLength && !comparesPeriods) return null;
  const kinds=ytd ? (quarterLength||comparesPeriods ? ['quarter','ytd'] : ['ytd']) : ['quarter'];
  return {quarter:quarters[0],kinds,weekCounts,monthCounts};
}

function requestedMeasures(question, issuer) {
  const explicit=new Set();
  let rest=question.toLowerCase()
    .replace(/\b(?:membership fees?(?: revenue)?|membership revenue)\b|會員費(?:收入)?|会员费(?:收入)?/gu,()=>{
      explicit.add('membership');
      return ' ';
    })
    .replace(/\bnet sales\b|净销售额|淨銷售額/gu,()=>{
      explicit.add(['aapl','amzn'].includes(issuer)?'revenue':'net-sales');
      return ' ';
    });
  if(issuer==='cost') {
    rest=rest.replace(/\bsales\b|销售额|銷售額/gu,()=>{
      explicit.add('net-sales');
      return ' ';
    });
  }
  if(revenue.test(rest)) explicit.add('revenue');
  if(operating.test(rest)) explicit.add('operating');
  return explicit;
}

function eligiblePassages(question, passages) {
  const normalized=question.normalize('NFKC');
  const companies=Object.keys(issuers).filter(id=>issuers[id].test(normalized) || (id==='cost' && /\bCOST\b/u.test(normalized)));
  const years=fiscalYears(normalized);
  if(companies.length) {
    // A yearly snapshot cannot establish the latest filing or a calendar-year result.
    if(/\b(?:latest|newest|most recent|current|last year)\b|最新|最近|去年/iu.test(normalized)) return [];
    if(unsupported.test(normalized) || otherCurrency.test(normalized) || unsupportedUnits.test(normalized)) return [];
    const requestedPeriod=reportingPeriod(normalized,years);
    if(!requestedPeriod) return [];
    const selected=[];
    for(const issuer of companies) {
      const measures=requestedMeasures(normalized,issuer);
      if(!measures.size) return [];
      for(const metric of measures) {
        for(const kind of requestedPeriod.kinds) {
          const group=passages.filter(p=>p.issuer===issuer && p.metric===metric &&
            (p.period_kind??'annual')===kind && (p.quarter??null)===requestedPeriod.quarter);
          const periods=years.length?years:[...new Set(group.map(p=>p.year))];
          if(!periods.length) return [];
          for(const year of periods) {
            const matches=group.filter(p=>p.year===year);
            if(matches.length!==1) return [];
            selected.push(matches[0]);
          }
        }
      }
    }
    if(requestedPeriod.quarter!==null) {
      for(const year of years) {
        for(const company of companies) {
          const rows=selected.filter(p=>p.year===year && p.issuer===company);
          if(!requestedPeriod.weekCounts.every(weeks=>rows.some(p=>p.weeks===weeks)) ||
            !requestedPeriod.monthCounts.every(months=>rows.some(p=>p.months===months))) return [];
        }
        for(const kind of requestedPeriod.kinds) {
          const periods=selected.filter(p=>p.year===year && p.period_kind===kind);
          if(new Set(periods.map(p=>p.fiscal_period_end+':'+p.weeks)).size!==1) return [];
        }
      }
    }
    // An explicit "vs" with just one company and one available figure is likely missing its comparator.
    if(companies.length===1 && selected.length===1 && /\b(?:vs\.?|versus)\b/iu.test(normalized)) return [];
    return selected.length<=3?selected:[];
  }
  if(requestedMeasures(normalized).size && years.length) return [];
  return passages.filter(p=>!p.issuer && years.every(year=>p.text.includes(String(year))));
}
function hasIssuer(q) {
  return Object.values(issuers).some(pattern=>pattern.test(q)) || /\bCOST\b/u.test(q);
}
module.exports={eligiblePassages,fiscalYears,hasIssuer};
