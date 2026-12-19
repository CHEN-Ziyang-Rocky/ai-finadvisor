import {TraceLink} from '../evaluation/Trace';
import React, {useState} from 'react';
import {Alert, Button, Checkbox, FormControlLabel, TextField} from '@mui/material';
import {AnnualResult} from '../filings/AnnualComparison';
import api from '../../api';

function FilingLabel({row}) {
  const metric={'net-sales':'净销售额',membership:'会员费收入',operating:'营业利润',revenue:'营收'}[row.metric];
  const period=row.quarter ? '第'+row.quarter+'季度'+(row.period_kind==='ytd'?'累计':'单季')+'（'+row.weeks+' 周）' : '全年';
  // Copy only an unambiguous literal amount from the verified excerpt. No FX or scaling.
  const amounts=[...row.text.matchAll(/\bUSD ([\d,]+(?:\.\d+)?) million\b/g)];
  return <strong lang="zh-CN">{row.issuer.toUpperCase()} · {row.year} 财年 · {metric} · {period}
    {amounts.length===1 && <span className="filing-amount">{amounts[0][1]} 百万美元</span>}
  </strong>;
}

export function SourceResults({result,hideQuestion=false}) {
  if(result.comparison)return <div>{!hideQuestion&&<h3>{result.question}</h3>}<AnnualResult result={result}/></div>;
  if(result.reason==='annual_pair_scope')return <Alert severity="info">No complete annual comparison. Choose two companies, two consecutive fiscal years and one measure in USD millions. <a href="/filings?compare">Check available years</a></Alert>;
  return <div className="assistant-sources" aria-live="polite">
    {!hideQuestion && <h3>{result.question}</h3>}
    {result.review && <div lang="zh-CN" className="filing-review">
      {result.status==='insufficient' ?
        <Alert severity="info">未找到足以完整回答的证据。请核对公司、财年和指标，或分开提问。季报目前仅收录苹果和好市多 2025、2026 财年的第三季度及同期累计数据。</Alert>
        : <strong>{result.review.requested==='quarter_and_ytd'
          ? '已核对同一份财报中的单季和累计数据。累计金额已包含本季度，请勿相加。'
          : '已找到对应财报记录。金额单位为百万美元。'}</strong>}
      <details>
        <summary>查看检索过程 · {result.review.attempts} 次检索</summary>
        <p>初次找到 {result.review.initial_count} 条候选记录。
          {result.review.rewritten && '系统按原问题统一了财务用语或期间表达，再次检索。'}
          {result.evidence.length ? '下方保留原始英文摘录与 SEC 出处。' : '本次未提供不完整的结果。'}</p>
      </details>
    </div>}
    {!result.review && result.status==='insufficient' && <Alert severity="info">{result.reason==='unsupported_scope'?'The wording may ask for a figure outside this collection. Try one company, fiscal year and consolidated measure, for example “Apple FY2025 revenue”.':result.reason==='evidence_mismatch'?'A source check failed. The answer was withheld.':'Insufficient evidence in the indexed documents.'}</Alert>}
    {result.mode==='llm' && result.evidence.length>0 && <p>Supporting passages selected by {result.model}</p>}
    {result.evidence.map(p=><div className="assistant-source" key={p.id}>
      {result.review && <FilingLabel row={p}/>}
      <blockquote>{p.text}</blockquote>
      <a href={p.url} target="_blank" rel="noreferrer">{p.title} · {p.version} · {p.locator}</a>
    </div>)}
  </div>;
}

const quickQuestions = [
  ['Apple vs. Microsoft · two years','Compare Apple and Microsoft FY2024 and FY2025 revenue in USD millions.'],
  ['苹果 · 单季与累计营收', '苹果2026财年第三季度的收入和前三季度累计收入各是多少？'],
  ['好市多 · 单季与累计会员费', '好市多2026财年第三季度单季与累计会员费收入分别是多少？'],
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
    <p><a href="/filings">Explore full SEC filings →</a> or <a href="/filings?compare">compare two companies</a> across consecutive fiscal years. Two-year comparisons use a local calculation without a model call.</p>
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
      <TextField fullWidth label="Document question" helperText="Use public information only. Leave out account and contact details." placeholder="What was Microsoft operating income in FY2026?" value={question}
        onChange={e=>setQuestion(e.target.value)} disabled={busy} inputProps={{maxLength:500}}/>
      {capabilities?.live_enabled && <FormControlLabel control={<Checkbox checked={consent} disabled={busy}
        onChange={e=>setConsent(e.target.checked)}/>} label={`Let ${capabilities.provider} read this question and public passages to select supporting evidence`}/>}
      <Button variant="outlined" type="submit" disabled={busy || !question.trim() || !capabilities}>{busy ? 'Searching…' : consent ? 'Find a cited answer' : 'Search sources'}</Button>
    </form>
    {error && <Alert severity="error">{error}</Alert>}
    {result && <><SourceResults result={result}/><TraceLink data={result}/></>}
  </div>;
}
