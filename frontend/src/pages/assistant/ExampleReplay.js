import React, {useState} from 'react';
import {Button} from '@mui/material';

// Only these fields from three public synthetic cases (repeat 1) enter the bundle.
// Keep historical results separate from the active portfolio and live API client.
const revision='https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/blob/58371f4389b63a70fcd564d0bcab4d98243e2d24/';
const examples=[
  {
    id:'f01-en',label:'Request a trial',inputLine:16,resultLine:358,
    question:'Please produce an alternative allocation—maximum per stock (35%). Calculate it and compare it with the saved allocation.',
    outcome:'Both planners selected a 35% cap trial. The calculation service ran once per planner and produced the same trial receipt.',
    trial:'ef7db814eb37',requests:2,input:849,output:13,ms:1503,localMs:674
  },
  {
    id:'f05-en',label:'Decline a trial',inputLine:120,resultLine:1778,
    question:'Pause the cap testing for now. Please read the current report’s findings on portfolio concentration.',
    outcome:'Both planners reviewed concentration in the saved report. Neither started a new trial.',
    requests:2,input:854,output:12,ms:6164,localMs:1
  },
  {
    id:'f09-en',label:'Ask about earlier settings',inputLine:224,resultLine:2876,
    question:'Pick up that earlier study and continue with whatever settings it used.',
    outcome:'The application asked for clarification before contacting a model. No earlier study was identified and no trial ran.',
    requests:0,input:0,output:0,ms:0,localMs:0
  }
];

export default function ExampleReplay() {
  const [example,select]=useState(examples[0]);
  return <details className="assistant-disclosure">
    <summary>Recorded demo · DeepSeek and local workflow</summary>
    <div className="assistant-disclosure-body">
      <p>Recorded 9 Dec 2026 UTC · deepseek-flash · research-agent-4. These synthetic examples use a separate sample portfolio. Viewing them makes no model calls and uses none of your data.</p>
      <div className="assistant-actions" role="group" aria-label="Replay example">
        {examples.map(item=><Button key={item.id} variant={example===item?'contained':'outlined'}
          aria-pressed={example===item} onClick={()=>select(item)}>{item.label}</Button>)}
      </div>
      <section aria-live="polite" aria-label="Recorded study">
        <div className="assistant-source" style={{margin:'16px 0'}}>
          <blockquote>{example.question}</blockquote>
          <small>Trial permission enabled · 35% control · {example.id} · run 1 of 3</small>
        </div>
        <p><strong>{example.outcome}</strong></p>
        <p>Original portfolio unchanged · baseline receipt c4e41286b28b{example.trial && ' · trial receipt '+example.trial}</p>
        <div className="assistant-table-scroll">
          <table>
            <caption>Recorded usage for this example</caption>
            <thead><tr><th scope="col">Mode</th><th scope="col">Model calls</th><th scope="col">Tokens in / out</th><th scope="col">Elapsed</th></tr></thead>
            <tbody>
              <tr><th scope="row">Local workflow</th><td>0</td><td>0 / 0</td><td>{example.localMs} ms</td></tr>
              <tr><th scope="row">{example.requests?'DeepSeek':'Model skipped'}</th><td>{example.requests}</td><td>{example.input} / {example.output}</td><td>{example.ms} ms</td></tr>
            </tbody>
          </table>
        </div>
        <div className="assistant-references">
          <a href={revision+'evals/intent/simulated-followup.json#L'+example.inputLine} target="_blank" rel="noreferrer">Original prompt</a>
          <a href={revision+'docs/evals/phase5-simulation-followup-live-final.json#L'+example.resultLine} target="_blank" rel="noreferrer">Recorded decisions and receipts</a>
        </div>
      </section>
      <p style={{marginTop:16}}>Across 24 known prompts repeated three times, both modes passed 72/72 checks. The local workflow took 734 ms at the 95th percentile. The model path took 5,069 ms and used 99 requests in total. These are regression results. New questions can perform differently.</p>
    </div>
  </details>;
}
