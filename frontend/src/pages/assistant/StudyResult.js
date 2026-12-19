import React from 'react';
import {Alert, Button} from '@mui/material';
import {downloadCalculation} from '../../components/research/CalculationRecord';

const headlineMetrics = {
  allocation_review:['largest_holding','effective_holdings','optimized_max_drawdown'],
  cap_comparison:['baseline_volatility','trial_volatility','trial_effective'],
  goal_check:['probability_goal_met_real','median_real_final','avg_investment_max_drawdown']
};
const labels = {
  largest_holding:'Largest holding',
  effective_holdings:'Effective number of holdings',
  optimized_max_drawdown:'Historical maximum drawdown',
  baseline_volatility:'Current estimated volatility',
  trial_volatility:'Trial estimated volatility',
  trial_effective:'Trial effective holdings',
  probability_goal_met_real:'Simulated paths reaching the goal',
  median_real_final:'Median ending wealth in today’s dollars',
  avg_investment_max_drawdown:'Average maximum drawdown'
};
const money = value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value);
function displayValue(fact) {
  if (fact.id==='median_real_final') return money(fact.value);
  if (['effective_holdings','trial_effective'].includes(fact.id)) return fact.value.toFixed(1);
  return (fact.value*100).toFixed(1)+'%';
}

export default function StudyResult({data,title,onAdjust}) {
  const type=data.skill.id;
  const metrics=(headlineMetrics[type]||[]).map(id=>data.answer.find(f=>f.id===id)).filter(f=>Number.isFinite(f?.value));
  const context=data.evidence?.context;
  const inputs=data.evidence?.inputs;
  const insufficient=data.status==='insufficient_evidence';
  const canAdjust=type==='cap_comparison'||type==='goal_check';
  return <div className="assistant-answer">
    <div className="assistant-answer-heading">
      <h2>{title}</h2>
      <span>{data.mode==='llm' ? `Evidence selected with ${data.model||data.provider}` : insufficient?'Scope check · no model called':'Local calculation · no model called'}</span>
    </div>
    {insufficient ? <Alert severity="info"><strong>Insufficient evidence</strong><br/>{data.notice}</Alert> : <>
      {type==='cap_comparison' && Number.isFinite(inputs?.max_weight) &&
        <p>Trial holding cap {(inputs.max_weight*100).toLocaleString()}%. Your saved allocation is the comparison baseline.</p>}
      {type==='goal_check' && Number.isFinite(inputs?.goal_amount) &&
        <p>{money(inputs.initial_amount)} start · {money(inputs.goal_amount)} goal in today’s dollars · {inputs.investment_years} years · {inputs.num_simulations} paths</p>}
      {metrics.length>0 && <dl className="assistant-metrics">{metrics.map(f=><div key={f.id}>
        <dt>{labels[f.id]}</dt><dd>{displayValue(f)}</dd>
      </div>)}</dl>}
      {context && <p className="assistant-context">Estimation window {context.start} – {context.end} · {context.observations} monthly returns</p>}
      <ul className="assistant-limitations">{data.limitations.map(item=><li key={item.id}>{item.text}</li>)}</ul>
    </>}
    <div className="assistant-actions">
      {canAdjust && <Button variant="outlined" onClick={onAdjust}>{type==='goal_check'?'Change the goal or horizon':'Change the trial cap'}</Button>}
      <Button onClick={()=>downloadCalculation({...data,calculation:{kind:'assistant',calculation_id:data.run_id}})}>Download assistant evidence</Button>
    </div>
    <details className="method-details">
      <summary>Figures, sources and calculation details</summary>
      {data.answer.length>0 && <ul className="assistant-facts">{data.answer.map(f=><li key={f.id}>
        <strong>{f.text}</strong><br/><small>Evidence: {f.source.path} · calculation {f.source.calculation_id.slice(0,12)}</small>
      </li>)}</ul>}
      {data.trace?.length>0 && <ol className="assistant-facts">{data.trace.map((t,i)=><li key={i}>{t.detail}</li>)}</ol>}
      {data.usage && <p>{data.usage.requests} model requests · {data.usage.input_tokens} input tokens · {data.usage.output_tokens} output tokens</p>}
      <details className="method-details"><summary>Full calculation record</summary><pre>{JSON.stringify(data.evidence,null,2)}</pre></details>
    </details>
  </div>;
}
