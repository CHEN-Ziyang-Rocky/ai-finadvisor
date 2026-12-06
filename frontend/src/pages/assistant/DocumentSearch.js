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

export default function DocumentSearch({capabilities}) {
  const [question,setQuestion] = useState('');
  const [consent,setConsent] = useState(false);
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const live = Boolean(capabilities?.live_enabled && consent);
      const {data} = await api.post('/assistant/documents', {
        question:question.trim(), mode:live ? 'llm' : 'workflow', consent:live
      });
      setResult(data);
    } catch (e) {
      setError(e.response?.data?.error || 'Document search is unavailable.');
    } finally {
      setBusy(false);
    }
  }
  return <div className="assistant-disclosure-body">
    <p>Search the portfolio methods, selected Federal Reserve holdings, or Apple and Microsoft annual figures for FY2024–2026 in USD millions.</p>
    <form onSubmit={submit}>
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
