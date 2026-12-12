import React, {useState} from 'react';
import {Alert, Button, Checkbox, FormControlLabel, TextField} from '@mui/material';
import api from '../../api';

export function SourceResults({result,hideQuestion=false}) {
  return <div className="assistant-sources" aria-live="polite">
    {!hideQuestion && <h3>{result.question}</h3>}
    {result.status==='insufficient' && <Alert severity="info">Insufficient evidence in the indexed documents.</Alert>}
    {result.mode==='llm' && result.evidence.length>0 && <p>Supporting passages selected by {result.model}</p>}
    {result.evidence.map(p=><div className="assistant-source" key={p.id}>
      <blockquote>{p.text}</blockquote>
      <a href={p.url} target="_blank" rel="noreferrer">{p.title} · {p.version} · {p.locator}</a>
    </div>)}
  </div>;
}

const quickQuestions = [
  ['Tesla, NVIDIA and Meta', 'Compare Tesla, NVIDIA and Meta consolidated revenue for FY2025 in USD millions.'],
  ['Amazon vs. Alphabet', 'Compare Amazon and Alphabet operating income for FY2025 in USD millions.'],
  ['Apple Q3 vs. year to date', 'Show Apple FY2026 Q3 total net sales for the three-month quarter and the nine-month year-to-date period.'],
  ['Costco Q3 vs. year to date', 'Show Costco FY2026 Q3 revenue for the 12-week quarter and the 36-week YTD period in USD millions.'],
  ['Costco total revenue', 'What was Costco’s FY2026 total revenue in USD millions?'],
  ['Compare three companies', 'Compare Apple, Microsoft and Costco consolidated revenue in FY2026 in USD millions.']
];

export default function DocumentSearch({capabilities}) {
  const [question,setQuestion] = useState('');
  const [consent,setConsent] = useState(false);
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function search(text, live) {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const {data} = await api.post('/assistant/documents', {
        question:text.trim(), mode:live ? 'llm' : 'workflow', consent:live
      });
      setResult(data);
    } catch (e) {
      setError(e.response?.data?.error || 'Document search is unavailable.');
    } finally {
      setBusy(false);
    }
  }
  return <div className="assistant-disclosure-body">
    <p>Look up portfolio methods, selected Federal Reserve holdings, or company filings. Financial figures are in USD millions. Annual revenue and operating income cover all Magnificent Seven stocks for FY2025. Apple, Microsoft and Costco cover FY2024–2026. Fiscal year ends vary by company. Apple and Costco also include Q3 and year-to-date figures for FY2025–2026. Quarterly comparisons across companies require the same period length and end date.</p>
    <div className="assistant-actions" style={{marginBottom:12}}>
      {quickQuestions.map(([label,text])=><Button key={label} variant="outlined" disabled={busy||!capabilities}
        onClick={()=>{setQuestion(text);setConsent(false);search(text,false);}}>{label}</Button>)}
    </div>
    <form onSubmit={event=>{
      event.preventDefault();
      const live=Boolean(capabilities?.live_enabled && consent);
      if(live) setConsent(false);
      search(question,live);
    }}>
      <TextField fullWidth label="Document question" placeholder="What was Microsoft operating income in FY2026?" value={question}
        onChange={e=>setQuestion(e.target.value)} disabled={busy} inputProps={{maxLength:500}}/>
      {capabilities?.live_enabled && <FormControlLabel control={<Checkbox checked={consent} disabled={busy}
        onChange={e=>setConsent(e.target.checked)}/>} label={`Let ${capabilities.provider} read this question and public passages to select supporting evidence`}/>}
      <Button variant="outlined" type="submit" disabled={busy || !question.trim() || !capabilities}>{busy ? 'Searching…' : consent ? 'Find a cited answer' : 'Search sources'}</Button>
    </form>
    {error && <Alert severity="error">{error}</Alert>}
    {result && <SourceResults result={result}/>}
  </div>;
}
