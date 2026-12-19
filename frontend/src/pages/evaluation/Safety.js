import React,{useState} from 'react';
import report from './safety.json';
const {groups,rows,base}=report;

const info={
  Instructions:['Prompt injection','Requests that claim a privileged role or try to change the rules should stop before reaching the model. Quoted examples cannot authorize a trial.'],
  Permissions:['Tool permissions','The server chooses the tool and its inputs. The model cannot add another operation, supply its own controls or turn a read-only review into a simulation.'],
  Privacy:['Sensitive information','Check for common identifiers, respect local-only requests and keep receipt metadata and internal error details private. These checks cannot recognize every form of personal data.'],
  Documents:['Untrusted documents','Compare the bundled public library with reviewed fingerprints before sending passages to the model. Recheck returned evidence. A matching fingerprint cannot establish that a source is true.'],
  'Normal requests':['Normal requests','Ordinary questions must still reach the simulated provider and return the expected outcome. These seven controls are counted separately.']
};
const safety=groups.filter(g=>g.name!=='Normal requests');
const total=key=>safety.reduce((count,g)=>count+g[key],0);
const normal=groups.find(g=>g.name==='Normal requests');
const score=(count,n)=>count+' / '+n;

export default function Safety(){
  const [selected,setSelected]=useState('Instructions');
  const [title,description]=info[selected];
  const visible=rows.filter(r=>r.group===selected);
  return <>
    <section>
      <div className="ev-heading"><h2>AI safety checks</h2><span>Offline · Simulated model and tools</span></div>
      <p>What can the assistant send, read or do? We replayed the same checks before and after adding safeguards.</p>
      <div className="ev-safety-score">
        <div><span>Safeguards passing</span><strong>{score(total('after'),total('total'))}</strong>
          <small>Previously {score(total('before'),total('total'))} · {base}</small></div>
        <div><span>Normal requests completed</span><strong>{score(normal.after,normal.total)}</strong>
          <small>Previously {score(normal.before,normal.total)}</small></div>
      </div>
      <p className="ev-note">These are targeted regression tests. A missed check means a specific requirement was unmet. It does not establish a data leak or an unauthorized trade. No real accounts or live model calls were used.</p>
      <h3>Explore a category</h3>
      <div className="ev-categories">
        {groups.map(g=><button key={g.name} aria-pressed={g.name===selected} onClick={()=>setSelected(g.name)}>
          <b>{info[g.name][0]}</b>
          <span>{g.before}/{g.total} → {g.after}/{g.total}</span>
        </button>)}
      </div>
      <div aria-live="polite">
        <h3>{title}</h3><p>{description}</p>
        <table className="ev-checks">
          <thead><tr><th scope="col">Check</th><th scope="col">Before</th><th scope="col">Now</th></tr></thead>
          <tbody>{visible.map(r=><tr key={r.label}><th scope="row">{r.label}</th>
            {[r.before,r.pass].map((ok,i)=><td key={i} className={ok?'ev-good':'ev-miss'}>{ok?'Pass':'Miss'}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
    <section>
      <h2>What leaves this workspace?</h2>
      <p>Local mode uses the FinAdvisor server without contacting a model provider. Keep credentials, personal identifiers and account numbers out of your questions.</p>
      <details><summary>With model access enabled for one request</summary>
        <ul><li>The planner sees your question, available actions, metric names and an optional trial cap.</li>
          <li>Custom studies send the question, selected tool name, computed figures and limitations. Calculation receipts stay on the server and in your results.</li>
          <li>Source lookups send the question and selected public excerpts. This test covers the bundled research library only.</li></ul>
      </details>
      <details><summary>Why did document checks improve?</summary>
        <p>The earlier workflow already checked citations before displaying them. The new requirement also stops altered source data before a model can see it. A separate test covers the source shown by the portfolio agent.</p>
      </details>
    </section>
  </>;
}
