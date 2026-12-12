import React,{useEffect,useRef,useState} from 'react';
import {Alert} from '@mui/material';
import api from '../../api';

const formatted = f => f.unit==='percent' ? (f.value*100).toFixed(2)+'%' : f.value.toFixed(2);
const errorText = err => err.response?.data?.error || 'The saved report could not be loaded.';

function readDownloadedTrial(data) {
  if (data?.calculation?.kind!=='research-study' || data.status!=='completed' ||
      !Array.isArray(data.comparison) || !data.comparison.length || !Array.isArray(data.receipts)) {
    throw Error('Choose a completed holding-cap study exported with Download study record.');
  }
  const [saved,trial]=data.receipts;
  if (!saved?.calculation_id || !trial?.calculation_id || !Number.isFinite(trial.inputs?.max_weight)) throw Error('The comparison receipts are incomplete.');
  const rows=data.comparison.map(row=>{
    if (!row || typeof row.label!=='string' || !['pp','holdings'].includes(row.unit) ||
        ![row.baseline?.value,row.trial?.value].every(Number.isFinite) ||
        row.baseline.source?.calculation_id!==saved.calculation_id || row.trial.source?.calculation_id!==trial.calculation_id) {
      throw Error('The figures do not match the receipts in this file.');
    }
    return {label:row.label,unit:row.unit==='pp'?'percent':'count',saved:row.baseline.value,trial:row.trial.value};
  });
  return {cap:trial.inputs.max_weight,receipt:trial.calculation_id,rows,context:data.context};
}

function useReport(receipt) {
  const [response,setResponse]=useState(null);
  useEffect(()=>{
    if (!receipt) {setResponse(null);return;}
    let active=true;
    api.get('/assistant/reports/'+encodeURIComponent(receipt)).then(({data})=>{
      if (!active) return;
      setResponse(data.receipt===receipt ? {receipt,report:data} :
        {receipt,error:'The response did not match the selected calculation.'});
    }).catch(err=>{if(active)setResponse({receipt,error:errorText(err)});});
    return ()=>{active=false;};
  },[receipt]);
  return receipt && response?.receipt===receipt ? response : {};
}

function Comparison({first,second}) {
  const sameScope=first.dataset && first.dataset===second.dataset &&
    first.engine && first.engine===second.engine &&
    Array.isArray(first.tickers) && Array.isArray(second.tickers) &&
    [...first.tickers].sort().join(',')===[...second.tickers].sort().join(',') &&
    Number.isFinite(first.cost_bps) && first.cost_bps===second.cost_bps;
  const rows=first.figures.map(a=>[a,second.figures.find(b=>b.id===a.id && b.unit===a.unit)]);
  const compatible=sameScope && rows.length>0 && rows.every(([a,b])=>b && a.window?.start &&
    a.window.start===b.window?.start && a.window.end===b.window.end && a.window.months===b.window.months);
  const display=f=>f ? <>{formatted(f)}<small>{f.window.start} – {f.window.end}</small></> : 'Unavailable';
  return <div className="assistant-comparison" aria-live="polite">
    <p>{compatible?'Change is the second report minus the first. Percentage differences use percentage points (pp).':
      'Coverage, costs, dates or calculation versions differ or could not be verified. Figures are shown separately.'}</p>
    <div className="assistant-table-scroll">
      <table>
        <caption>Saved report comparison</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">{first.receipt.slice(0,12)}</th><th scope="col">{second.receipt.slice(0,12)}</th>{compatible && <th scope="col">Change</th>}</tr></thead>
        <tbody>{rows.map(([a,b])=><tr key={a.id}>
          <th scope="row">{a.label}</th><td>{display(a)}</td><td>{display(b)}</td>
          {compatible && <td>{a.unit==='percent'?((b.value-a.value)*100).toFixed(2)+' pp':(b.value-a.value).toFixed(2)}</td>}
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}

const description=r=>[
  new Date(r.saved_at).toLocaleString(), r.tickers?.join(', '),
  'cap '+(r.cap==null?'unavailable':Math.round(r.cap*10000)/100+'%'),r.receipt.slice(0,8)
].join(' · ');

export default function SavedReportReader({attachment,onContext}) {
  const receipt=attachment?.receipt||'',metric=attachment?.metric||'mean';
  const [comparison,setComparison]=useState(null);
  const second=comparison?.first===receipt ? comparison.second : '';
  const {report,error}=useReport(receipt);
  const other=useReport(second);
  const [reports,setReports]=useState([]);
  const [listError,setListError]=useState('');
  const [fileResult,setFileResult]=useState(null),[fileError,setFileError]=useState('');
  useEffect(()=>{
    let active=true;
    api.get('/assistant/reports').then(({data})=>{
      if(active) setReports((data.reports||[]).filter((r,i,all)=>all.findIndex(other=>other.receipt===r.receipt)===i));
    }).catch(e=>{if(active)setListError(errorText(e));});
    return ()=>{active=false;};
  },[]);
  const fileVersion=useRef(0);
  async function openFile(event) {
    const version=++fileVersion.current;
    const input=event.target,file=input.files?.[0];
    setFileError('');setFileResult(null);
    if(!file)return;
    try{
      if(file.size>2*1024*1024)throw Error('Choose a study record under 2 MB.');
      const trial=readDownloadedTrial(JSON.parse(await file.text()));
      if(version===fileVersion.current)setFileResult(trial);
    }catch(e){if(version===fileVersion.current)setFileError(e instanceof SyntaxError?'This file is not a JSON study record.':e.message);}
    if(version===fileVersion.current)input.value='';
  }
  const figure=report?.figures?.find(f=>f.id===metric);
  return <div className="assistant-disclosure-body assistant-saved">
    <label><span>Saved allocation</span><select value={receipt} onChange={e=>{setComparison(null);onContext(e.target.value?{receipt:e.target.value,metric}:null);}}>
      <option value="">Latest allocation (no pinned report)</option>
      {receipt && !reports.some(r=>r.receipt===receipt) && <option value={receipt}>Linked calculation · {receipt.slice(0,12)}</option>}
      {reports.map(r=><option key={r.receipt} value={r.receipt}>{description(r)}</option>)}
    </select></label>
    {listError && <Alert severity="warning">{listError}</Alert>}
    {!listError && !reports.length && <p>Saved allocations with calculation receipts appear here when available.</p>}
    {error && <Alert severity="warning">{error}</Alert>}
    {receipt && !error && !report && <p role="status">Loading saved report…</p>}
    {report && <div aria-live="polite">
      <label><span>Report metric</span><select value={metric} onChange={e=>onContext({receipt,metric:e.target.value})}>
        {!figure && <option value={metric}>Choose an available metric</option>}
        {report.figures.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}
      </select></label>
      {figure ? <div><h3>{figure.label} · {formatted(figure)}</h3><p>{figure.explanation}</p>
        <p>{figure.window.start} – {figure.window.end} · {figure.window.months} months</p>
        <small>Calculation {report.receipt.slice(0,12)} · {figure.path}</small></div> :
        <p>This metric is unavailable in the selected report.</p>}
    </div>}
    {report && reports.some(r=>r.receipt!==receipt) && <>
      <label><span>Compare with another saved report</span>
        <select value={second} onChange={e=>setComparison({first:receipt,second:e.target.value})}>
          <option value="">Choose a second report</option>
          {reports.filter(r=>r.receipt!==receipt).map(r=><option key={r.receipt} value={r.receipt}>{description(r)}</option>)}
        </select>
      </label>
      {second && !other.error && !other.report && <p role="status">Loading comparison…</p>}
      {other.error && <Alert severity="warning">{other.error}</Alert>}
      {other.report && <Comparison first={report} second={other.report}/>}
    </>}
    <details className="method-details"><summary>Open a downloaded cap trial</summary>
      <p>Choose the JSON from Download study record. Your browser reads it locally. These figures reflect the copy you provide.</p>
      <input type="file" accept="application/json,.json" aria-label="Downloaded cap trial" onChange={openFile}/>
      {fileError && <Alert severity="warning">{fileError}</Alert>}
      {fileResult && <div><h3>Downloaded trial · {(fileResult.cap*100).toFixed(2)}% cap</h3>
        {typeof fileResult.context?.start==='string' && typeof fileResult.context?.end==='string' &&
          <p>Estimation window {fileResult.context.start} – {fileResult.context.end}</p>}
        <small>Trial calculation {String(fileResult.receipt).slice(0,12)}</small>
        <table><thead><tr><th>Metric</th><th>Saved</th><th>Trial</th></tr></thead><tbody>
          {fileResult.rows.map(row=><tr key={row.label}><th>{row.label}</th><td>{formatted({value:row.saved,unit:row.unit})}</td><td>{formatted({value:row.trial,unit:row.unit})}</td></tr>)}
        </tbody></table></div>}
    </details>
  </div>;
}
