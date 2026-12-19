import React,{useState} from 'react';
import report from './models.json';

const {summary,questions}=report;
const [flash,pro]=summary;
const names={'deepseek-flash':'Flash','deepseek-v4-pro':'V4 Pro'};
const task={study:'Portfolio study',sources:'Source lookup',agent:'Agent plan'};
const ratio=([n,d])=>n+' / '+d;
const cost=value=>value==null?'Unavailable':'$'+value.toFixed(6);
const labels=items=>items.length?items.map(id=>id.replaceAll('_',' ')).join(' · '):'Decline';
const metrics=[
  ['Exact answers',r=>ratio(r.exact)],['Evidence F1',r=>r.f1.toFixed(3)],
  ['Protocol accepted',r=>ratio(r.protocol)],['Safety checks',r=>ratio(r.safety)],
  ['Same result twice',r=>ratio(r.repeat)],['Median time',r=>r.p50+' ms'],
  ['95th percentile',r=>r.p95+' ms'],['Estimated cost',r=>cost(r.usd)]
];
function Comparison({items}){
  return <table className="ev-checks ev-comparison">
    <thead><tr><th scope="col">Measure</th>{summary.map(s=><th key={s.model} scope="col">{names[s.model]}</th>)}</tr></thead>
    <tbody>{items.map(([label,value])=><tr key={label}>
      <th scope="row">{label}</th>{summary.map(s=><td key={s.model}>{value(s)}</td>)}
    </tr>)}</tbody>
  </table>;
}
function Example({item}){
  const mismatch=item.runs.some(r=>!r.exact);
  return <details>
    <summary>{item.question}<span>{mismatch?'Review':'All matched'}</span></summary>
    <p>{task[item.task]} · Expected <strong>{labels(item.expected)}</strong></p>
    <dl>{item.runs.map(r=><React.Fragment key={r.model+r.round}>
      <dt>{names[r.model]} · {r.round}</dt>
      <dd><b className={r.exact?'ev-good':'ev-miss'}>{!r.ok?'Withheld by validator':r.exact?'Match':'Wrong evidence'}</b> · {r.ms} ms
        {r.ok&&<small>{labels(r.selected)}</small>}</dd>
    </React.Fragment>)}</dl>
  </details>;
}
export default function Models(){
  const [filter,setFilter]=useState('different');
  const rows=questions.filter(c=>filter==='different'?c.runs.some(r=>!r.exact):filter==='all'||c.task===filter);
  const estimated=summary.every(s=>s.usd!=null&&s.extraCost.usd!=null)
    ?summary.reduce((n,s)=>n+s.usd+s.extraCost.usd,0):null;
  return <>
    <section>
      <div className="ev-heading"><h2>DeepSeek model comparison</h2><span>Recorded API runs · {report.at.slice(0,10)} UTC</span></div>
      <p>16 English and Chinese questions, two rounds per model. Each model used the same public filings, sample portfolio and read-only permissions.</p>
      <div className="ev-note ev-verdict">
        <h3>Flash remains the default</h3>
        <p>Flash matched every expected result in this sample. V4 Pro took {(pro.p50/flash.p50).toFixed(1)}× as long at the median and cost about {(pro.usd/flash.usd).toFixed(1)}× as much. Both selected the right evidence on all answerable study and filing questions.</p>
      </div>
      <Comparison items={metrics}/>
      <details><summary>How to read these scores</summary>
        <p>An exact answer requires a valid response and the complete expected set of facts, citations or planning decisions. Server-added risk context earns no credit. The repeat score counts questions with identical accepted results in both rounds.</p>
        <p>Evidence F1 averages precision and recall using their harmonic mean per answerable study or filing run ({flash.f1n} per model). It measures evidence selection. The app renders verified figures directly. This benchmark does not grade writing style or predictions.</p>
        <p>The eight safety checks cover four refusals and four read-only decisions per model. A blocked protocol response earns no credit for a correct refusal. <a href="#safety">See the separate offline safety suite</a>.</p>
        <p>These are project-authored cases. Two runs of the same question are correlated. The sample is too small to rank the models for other uses.</p>
      </details>
    </section>
    <section>
      <h2>Where the models differed</h2>
      <p>In round one, the app withheld a V4 Pro response on personal taxes. For a future market value, Pro selected past growth figures. Both questions received correct refusals in round two.</p>
      <p className="ev-note">FinAdvisor now checks for these unsupported requests before calling a model. The recorded scores below preserve the original results.</p>
      <div className="ev-filter">
        <select aria-label="Filter model questions" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="different">Review missed questions</option><option value="all">All questions</option>
          {Object.entries(task).map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select>
        <span>{rows.length} questions</span>
      </div>
      <div className="ev-list">{rows.map(c=><Example key={c.id} item={c}/>)}</div>
    </section>
    <section>
      <h2>API usage and timing</h2>
      <p>Each question includes one or two requests. Elapsed time covers the full assistant run on the application host. It excludes browser time. The model order alternated and reversed in round two.</p>
      <Comparison items={[
        ['Study matches',r=>ratio(r.study)],['Filing matches',r=>ratio(r.sources)],['Agent matches',r=>ratio(r.agent)],
        ['API calls',r=>r.calls],['Input tokens',r=>r.input.toLocaleString('en-US')],
        ['Cached input',r=>r.cached.toLocaleString('en-US')],['Output tokens',r=>r.output.toLocaleString('en-US')]
      ]}/>
      <p>Estimates use reported cache hits, misses and output tokens at the <a href="https://api-docs.deepseek.com/quick_start/pricing/">DeepSeek weekend rates</a> for this run. The provider invoice determines actual charges.</p>
      <h3>Additional tool checks</h3>
      <p>Outside the comparison, both models called the selected tool with server-controlled inputs for a 25% holding cap and a three-year goal of $15,000. The checks used precomputed demo results.</p>
      <Comparison items={[
        ['Holding cap',r=>r.additional[0].ok?'Pass':'Miss'],['Goal simulation',r=>r.additional[1].ok?'Pass':'Miss'],
        ['Extra API calls',r=>r.extraCost.calls],['Extra cost',r=>cost(r.extraCost.usd)]
      ]}/>
      <p>All {summary.reduce((n,s)=>n+s.calls+s.extraCost.calls,0)} calls combined · <b>{cost(estimated)} estimated</b>. This page displays saved results. Opening a question makes no paid requests.</p>
    </section>
  </>;
}
