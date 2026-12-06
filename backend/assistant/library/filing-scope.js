// Annual consolidated figures are selected by the requested company, measure and reporting period.
const issuers = {
  aapl:/\b(?:apple|aapl)\b|苹果|蘋果/iu,
  msft:/\b(?:microsoft|msft)\b|微软|微軟/iu,
  cost:/\bCostco\b|好市多|开市客|開市客/iu
};
const revenue = /\b(?:revenues?|sales|top[- ]line)\b|营业收入|營業收入|销售收入|銷售收入|营收|營收/u;
const operating = /\boperating (?:income|profit|earnings)\b|营业利润|營業利潤|经营利润|經營利潤/u;
const unsupported = /\b(?:q[1-4]|quarter\w*|monthly|calendar year|comparable sales|same-store sales|segment|margin|growth|forecast|estimate|adjusted|eps|share|yoy|azure|iphone|cloud|services|europe|china|canada|us segment|net income|net profit|tax|cash flow)\b|季度|季报|季報|日历年|曆年|增长|增長|利润率|利潤率|每股|净利润|淨利潤|预测|預測|大中华|加拿大|业务|業務|部门|部門|环比|同比|毛利|调整后|調整後|%/iu;
const unsupportedUnits = /\b(?:billions?|thousands?) (?:of |in )?(?:u\.?s\.? dollars?|dollars?|usd)\b|\bin (?:usd )?(?:billions?|thousands?)\b|(?:单位|單位)[为為是]?\s*(?:十亿|十億|亿|億|千)美元/iu;
const otherCurrency = /\b(?:HKD|CNY|RMB|CNH|EUR|GBP|JPY|CAD|AUD|CHF|INR|euros?|pounds? sterling|yens?)\b|港[幣币元]|人民[幣币]|歐元|欧元|英鎊|英镑|日[圓圆元]|加[幣币元]|澳[幣币元]|[€£¥￥]/iu;

function fiscalYears(question) {
  const digits='〇一二三四五六七八九';
  const normalized=question.normalize('NFKC').replace(/[〇一二三四五六七八九]{4}/gu, s=>[...s].map(c=>digits.indexOf(c)).join(''))
    .replace(/\bfy\s*['’]?(\d{2})(?!\d)/giu,'20$1');
  return [...new Set((normalized.match(/(?:19|20)\d{2}/g)||[]).map(Number))];
}

function requestedMeasures(question, issuer) {
  const explicit=new Set();
  let rest=question.toLowerCase()
    .replace(/\b(?:membership fees?(?: revenue)?|membership revenue)\b|會員費(?:收入)?|会员费(?:收入)?/gu,()=>{
      explicit.add('membership');
      return ' ';
    })
    .replace(/\bnet sales\b|净销售额|淨銷售額/gu,()=>{
      explicit.add(issuer==='aapl'?'revenue':'net-sales');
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
    if(unsupported.test(normalized) || otherCurrency.test(normalized) || unsupportedUnits.test(normalized)) return [];
    const selected=[];
    for(const issuer of companies) {
      const measures=requestedMeasures(normalized,issuer);
      if(!measures.size) return [];
      for(const metric of measures) {
        const group=passages.filter(p=>p.issuer===issuer&&p.metric===metric);
        const periods=years.length?years:[...new Set(group.map(p=>p.year))];
        if(!periods.length) return [];
        for(const year of periods) {
          const matches=group.filter(p=>p.year===year);
          if(matches.length!==1) return [];
          selected.push(matches[0]);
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
module.exports={eligiblePassages,fiscalYears};
