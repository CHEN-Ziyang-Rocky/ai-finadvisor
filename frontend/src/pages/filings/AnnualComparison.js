import React,{useState} from 'react';
import {companies,measures,commonYears,compare} from './generated/annual';
import './annual.css';

const number=n=>n.toLocaleString('en-US');
const signed=n=>(n>0?'+':'')+number(n);
const percent=n=>n===null?'N/A':(n>0?'+':'')+(100*n).toFixed(2)+'%';

export function AnnualResult({result}){
  const {comparison:{rows,metric,start,end},evidence}=result;
  const max=Math.max(...evidence.map(e=>e.amount));
  const difference=rows.every(r=>r.growth!==null)?(rows[0].growth-rows[1].growth)*100:null;
  const differentDates=evidence[0].fiscal_period_end!==evidence[2].fiscal_period_end ||
    evidence[1].fiscal_period_end!==evidence[3].fiscal_period_end;
  return <section className="annual-result" aria-label="Annual comparison" aria-live="polite">
    <h2>{measures[metric]} · FY{start} to FY{end}</h2>
    <p>USD millions · Open any amount to inspect the original 10-K figure.</p>
    {differentDates&&<p className="annual-warning">These fiscal years end on different dates. Compare each company’s change over its own reporting periods.</p>}
    <div className="annual-results">{rows.map(row=>
      <article key={row.ticker}>
        <header><h3>{row.company}</h3><span>{row.ticker}</span></header>
        <div className="annual-change">
          <strong>{percent(row.growth)}</strong>
          <span>{signed(row.delta)} million USD</span>
        </div>
        {evidence.filter(e=>e.issuer===row.ticker.toLowerCase()).map(cell=>
          <div className="annual-figure" key={cell.id}>
            <div><b>FY{cell.year}</b>
              <a href={cell.url} target="_blank" rel="noreferrer"
                aria-label={row.company+' FY'+cell.year+' '+measures[metric]+' '+number(cell.amount)+' million USD, SEC filing'}>
                {number(cell.amount)} ↗</a>
            </div>
            <div aria-hidden="true" className="annual-bar"><i style={{width:100*cell.amount/max+'%'}}/></div>
            <small>{cell.fiscal_period_start} – {cell.fiscal_period_end}</small>
          </div>)}
        <a className="annual-risk" href={row.riskUrl} target="_blank" rel="noreferrer">{row.version} 10-K · Risk factors ↗</a>
      </article>)}</div>
    {difference!==null && <p className="annual-gap">{Math.abs(difference)<0.005?'Growth rates are equal to two decimal places.':
      <>{rows[difference>0?0:1].company}’s growth rate was <b>{Math.abs(difference).toFixed(2)} percentage points higher</b> over these fiscal years.</>}</p>}
    <details>
      <summary>Check the calculation and sources</summary>
      <p>Change = ending amount − starting amount. Growth = change ÷ starting amount. Growth is unavailable for a zero or negative base. Differences use unrounded rates. No model generated these amounts.</p>
      {rows.map((row,i)=><p key={row.ticker}>{row.company} · ({number(evidence[i*2+1].amount)} − {number(evidence[i*2].amount)}) ÷ {number(evidence[i*2].amount)} = {percent(row.growth)}</p>)}
      <p>Each pair comes from one consolidated income statement. Its filing year may be later than the comparison years. Risk links open Item 1A of that filing.</p>
      {evidence.map(e=><a key={e.id} className="annual-source" href={e.url} target="_blank" rel="noreferrer">
        {e.title} · {e.version} · {e.locator} · {e.concept} ↗</a>)}
    </details>
  </section>;
}

function Company({label,value,other,set}){
  return <label>{label}
    <select value={value} onChange={e=>set(e.target.value)}>
      {Object.entries(companies).map(([id,name])=><option key={id} value={id} disabled={other===id}>{name}</option>)}
    </select>
  </label>;
}
export default function AnnualComparison(){
  const [left,setLeft]=useState('AAPL'),[right,setRight]=useState('MSFT');
  const [metric,setMetric]=useState('revenue'),[start,setStart]=useState(2024);
  const years=commonYears(left,right);
  const result=compare(left,right,metric,start);
  return <section className="sec-panel annual-panel">
    <div className="annual-pick">
      <Company label="First company" value={left} other={right} set={setLeft}/>
      <Company label="Second company" value={right} other={left} set={setRight}/>
      <label>Measure<select value={metric} onChange={e=>setMetric(e.target.value)}>
        {Object.entries(measures).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Fiscal years<select value={start} onChange={e=>setStart(Number(e.target.value))}>
        {[2023,2024,2025].map(year=><option key={year} value={year} disabled={!years.includes(year)}>FY{year} → FY{year+1}</option>)}
      </select></label>
    </div>
    {result?<AnnualResult result={result}/>:<div role="status" className="annual-warning">
      Both reports must cover both years. Choose an available pair.
      {years.map(y=><button type="button" key={y} onClick={()=>setStart(y)}>Use FY{y} → FY{y+1}</button>)}
    </div>}
  </section>;
}
