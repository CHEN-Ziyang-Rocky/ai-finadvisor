// Pure calculation shared by the public browser, document workflow and MCP.
const reports = require('./annual.json');
const companies = {AAPL:'Apple', MSFT:'Microsoft', AMZN:'Amazon', GOOGL:'Alphabet',
  META:'Meta', NVDA:'NVIDIA', TSLA:'Tesla', COST:'Costco'};
const measures = {revenue:'Revenue', operating:'Operating income'};

function commonYears(a,b) {
  if(a===b || !Object.hasOwn(companies,a) || !Object.hasOwn(companies,b))return [];
  return Object.keys(reports[a].years).map(Number).filter(year=>
    [a,b].every(id=>reports[id].years[year] && reports[id].years[year+1]));
}

function compare(a,b,metric,start) {
  if(!Object.hasOwn(measures,metric) || !commonYears(a,b).includes(start))return null;
  const evidence=[], rows=[];
  for(const id of [a,b]){
    const filing=reports[id];
    const values=[];
    for(const year of [start,start+1]){
      const period=filing.years[year];
      const fact=period[metric];
      if(!fact?.anchor || !Number.isSafeInteger(fact.amount) || !period.start || !period.end)return null;
      const value=fact.amount;
      const key=id.toLowerCase()+'-'+metric+'-'+year;
      values.push(value);
      evidence.push({id:key,issuer:id.toLowerCase(),metric,year,amount:value,unit:'USD millions',
        period_kind:'annual',fiscal_period_start:period.start,fiscal_period_end:period.end,
        title:companies[id]+' Form 10-K',version:filing.version,url:filing.url+'#'+fact.anchor,
        locator:'Consolidated income statement · '+measures[metric]+' · FY'+year+' · '+fact.anchor,
        concept:fact.concept,source_sha256:filing.sha256,
        text:companies[id]+' · '+measures[metric]+' · FY'+year+' ('+period.start+' to '+period.end+') · USD '+value.toLocaleString('en-US')+' million.'});
    }
    const [before,after]=values;
    const delta=after-before;
    rows.push({ticker:id,company:companies[id],delta,growth:before>0?delta/before:null,
      riskUrl:filing.url+'#'+filing.risk,version:filing.version});
  }
  return {comparison:{metric,start,end:start+1,rows,unit:'USD millions',
    formula:'Growth = (ending amount − starting amount) / starting amount. Fiscal dates may differ.'},evidence};
}
module.exports={companies,measures,commonYears,compare};
