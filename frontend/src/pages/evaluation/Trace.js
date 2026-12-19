import React from 'react';

export function money(usage){
  if(!usage.calls)return '$0';
  if(!usage.usd)return 'Unknown';
  return usage.usd.map(n=>n===0?'$0':n<0.0000005?'<$0.000001':'$'+n.toFixed(6)).join(' – ')+(usage.priced<usage.calls?' (partial)':'');
}
export function TraceLink({data}){
  const run=data?.telemetry;
  if(!run)return null;
  return <p className="run-link">
    {run.grounding==='verified'?'Source check passed · ':run.grounding==='blocked'?'Evidence blocked · ':''}
    {run.elapsed_ms} ms · {run.usage.calls?run.usage.calls+' model call(s) · '+money(run.usage)+' est.':'No model call'} · <a href={'/evaluation#runs/'+run.id}>View trace</a>
  </p>;
}
