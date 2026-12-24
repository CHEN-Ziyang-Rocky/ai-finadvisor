import {TraceLink} from '../evaluation/Trace';
import React, {useEffect, useRef, useState} from 'react';
import {Alert, Box, Button, Checkbox, FormControlLabel, LinearProgress, MenuItem, TextField} from '@mui/material';
import DonutLargeIcon from '@mui/icons-material/DonutLarge';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import EastIcon from '@mui/icons-material/East';
import api from '../../api';
import {demoToken} from '../../utils/demo';
import ExampleReplay from './ExampleReplay';
import EventResearch from './EventResearch';
import ResearchAgent from './ResearchAgent';
import SavedReportReader from './SavedReportReader';
import DocumentSearch, {SourceResults} from './DocumentSearch';
import StudyResult from './StudyResult';
import './assistant.css';

const annualReport = 'What was Apple’s consolidated revenue in FY2026 in USD millions?';
const quickActions = [
  {id:'allocation_review', title:'How concentrated is my portfolio?', detail:'See the biggest holding, diversification and past drawdown.', Icon:DonutLargeIcon},
  {id:'cap_comparison', title:'What if I cap each stock at 35%?', detail:'Compare a trial with your saved allocation.', Icon:CompareArrowsIcon},
  {id:'goal_check', title:'Can $10,000 reach $100,000 in 10 years?', detail:'Explore simulated outcomes in today’s dollars.', Icon:FlagOutlinedIcon},
  {id:'annual-report', title:'What was Apple’s FY2026 revenue?', detail:'Find the figure and open the original annual report.', Icon:ArticleOutlinedIcon}
];
const defaultInputs = {cap_pct:35, goal_amount:100000, years:10};
const skillNames = {allocation_review:'Review portfolio risk',cap_comparison:'Compare a holding limit',goal_check:'Check a wealth goal'};

export default function ResearchAssistant({exposure}) {
  const [attachment,setAttachment] = useState(()=>{
    const params=new URLSearchParams(window.location.search);
    const receipt=params.get('receipt');
    return receipt ? {receipt,metric:params.get('metric')||'mean'} : null;
  });
  const eventId=new URLSearchParams(window.location.search).get('event')||'';
  const [eventsOpen,setEventsOpen]=useState(Boolean(eventId));
  const [caps,setCaps] = useState(null);
  const [loadError,setLoadError] = useState('');
  const [loadAttempt,setLoadAttempt] = useState(0);
  const [skill,setSkill] = useState('allocation_review');
  const [mode,setMode] = useState('workflow');
  const [question,setQuestion] = useState('');
  const [cap,setCap] = useState(String(defaultInputs.cap_pct));
  const [goal,setGoal] = useState(String(defaultInputs.goal_amount));
  const [years,setYears] = useState(String(defaultInputs.years));
  const [consent,setConsent] = useState(false);
  const [run,setRun] = useState(null);
  const pending = useRef(null);
  function chooseReport(next) {
    // A revision owns both its consent and any pending response.
    pending.current=null;
    setRun(null);
    setAttachment(next);
    setSkill('allocation_review');
    setMode('workflow');
    setConsent(false);
    setQuestion('');
    const url=new URL(window.location.href);
    for (const param of ['receipt','metric']) {
      if (next) url.searchParams.set(param,next[param]);
      else url.searchParams.delete(param);
    }
    if (!next && url.hash==='#saved-report') url.hash='';
    window.history.replaceState(window.history.state,'',url);
  }
  const resultEnd = useRef(null);
  const advanced = useRef(null);
  const saved = useRef(null);
  const busy = run?.status==='pending';

  useEffect(() => {
    let active = true;
    api.get('/assistant/capabilities').then(({data}) => {if(active)setCaps(data);})
      .catch(() => {if(active)setLoadError('The research assistant is temporarily unavailable.');});
    return () => {active=false;};
  }, [loadAttempt]);

  useEffect(() => {
    if (window.location.hash==='#financial-sources') {
      const panel=document.getElementById('financial-sources');
      if(panel){panel.open=true;panel.scrollIntoView?.({block:'start'});}
    }
    if (new URLSearchParams(window.location.search).has('receipt') || window.location.hash==='#saved-report') {
      if(!saved.current)return;
      saved.current.open = true;
      saved.current.scrollIntoView?.({block:'start'});
    }
  }, []);

  useEffect(() => {
    if (!run || run.status==='pending') return;
    const target = resultEnd.current;
    target?.focus({preventScroll:true});
    const top=target?.getBoundingClientRect().top;
    if(top!=null && (top<0 || top>window.innerHeight-110)) target.scrollIntoView?.({block:'start'});
  }, [run]);

  async function request(action, inputs, useModel=false) {
    if (pending.current) return;
    const documents = action.id==='annual-report';
    if (attachment && !documents && action.id!=='allocation_review') return;
    const token = {};
    pending.current=token;
    setConsent(false);
    setRun({status:'pending',action});
    try {
      const {data}=await api.post(documents ? '/assistant/documents' : '/assistant/run', documents
        ? {question:annualReport,mode:'workflow',consent:false}
        : {skill:action.id,...inputs,...(attachment?{saved_receipt:attachment.receipt}:{}),mode:useModel?'llm':'workflow',question:useModel?question:'',consent:useModel},
        {timeout:120000}
      );
      if (pending.current!==token) return;
      if (attachment && !documents && data.evidence?.baseline_calculation?.calculation_id!==attachment.receipt) {
        setRun({status:'error',action,error:'The result did not match the selected report. Please choose the report again.'});
        return;
      }
      setRun({status:'complete',action,data,documents});
    } catch(error) {
      if (pending.current!==token) return;
      setRun({status:'error',action,error:error.response?.data?.error||'The answer could not be loaded. Try again.',
        canOpenPortfolio:!documents && [409,422].includes(error.response?.status)});
    } finally {
      if (pending.current===token) pending.current=null;
    }
  }

  function customStudy(event) {
    event.preventDefault();
    const useModel = caps?.live_enabled && mode==='llm' && consent;
    if (!caps || (mode==='llm' && !useModel)) return;
    request({id:skill,title:skillNames[skill]},
      {cap_pct:skill==='cap_comparison'?Number(cap):defaultInputs.cap_pct,
       goal_amount:skill==='goal_check'?Number(goal):defaultInputs.goal_amount,
       years:skill==='goal_check'?Number(years):defaultInputs.years},useModel);
  }

  function adjustInputs(action) {
    const inputs=run?.data?.evidence?.inputs;
    setSkill(action.id);
    if(action.id==='cap_comparison') setCap(String(inputs?.max_weight!=null?inputs.max_weight*100:defaultInputs.cap_pct));
    if(action.id==='goal_check') {
      setGoal(String(inputs?.goal_amount??defaultInputs.goal_amount));
      setYears(String(inputs?.investment_years??defaultInputs.years));
    }
    setMode('workflow');
    setConsent(false);
    advanced.current.open=true;
    advanced.current.querySelector('summary').focus();
    advanced.current.scrollIntoView?.({block:'start'});
  }

  function openSavedReports() {
    saved.current.open=true;
    saved.current.querySelector('summary').focus();
  }

  if(eventId&&!attachment)return <div className="research-page assistant-page">
    <header className="assistant-intro"><div className="eyebrow">RESEARCH ASSISTANT · EVENT REVIEW</div>
      <h1>How could this affect my portfolio?</h1>
      <a href="/tools/assistant">Other research tools · latest saved weights</a></header>
    <EventResearch eventId={eventId} exposure={exposure} capabilities={caps} requestedHorizon={Number(new URLSearchParams(window.location.search).get('sessions'))}/>
  </div>;
  return <div className="research-page assistant-page">
    <header className="assistant-intro">
      <h1>Research Assistant</h1>
      <p>Check your portfolio, test an assumption, or look up a source. <a href="/evaluation">Evaluation dashboard</a> · <a href="/evaluation#safety">AI safety</a></p>
    </header>

    <div className="assistant-report-bar">
      <div>
        <strong>{attachment?'Saved report · '+attachment.receipt.slice(0,12):'Latest saved allocation'}</strong>
        <p>{attachment?'Read-only. Return to your latest allocation to run a new trial or goal check.':'These shortcuts use local calculations and public sources. Your saved weights stay unchanged.'}</p>
      </div>
      <div className="assistant-report-actions">
        <Button onClick={openSavedReports}>{attachment?'Compare reports':'Choose report'}</Button>
        {attachment && <Button variant="outlined" onClick={()=>chooseReport(null)}>Use latest allocation</Button>}
      </div>
    </div>

    <div id="assistant-questions" className="assistant-quick-grid" aria-label="Common research questions">
      {quickActions.filter(action=>!attachment || ['allocation_review','annual-report'].includes(action.id)).map(({Icon,...action})=><button type="button" className="assistant-quick"
        key={action.id} disabled={busy||!caps} onClick={()=>request(action,defaultInputs)} aria-controls="quick-result">
        <span className="assistant-quick-icon"><Icon aria-hidden="true" fontSize="small"/></span>
        <span className="assistant-quick-copy"><strong>{action.title}</strong><span>{action.detail}</span></span>
        <EastIcon className="assistant-quick-arrow" aria-hidden="true" fontSize="small"/>
      </button>)}
    </div>
    {!attachment&&<details className="assistant-disclosure" id="event-research" open={eventsOpen}
      onToggle={e=>setEventsOpen(e.currentTarget.open)}>
      <summary>Which company news affects my holdings? <span className="er-summary">Compare SEC filings and replay a portfolio shock</span></summary>
      {eventsOpen&&<EventResearch eventId={eventId} capabilities={caps}/>}
    </details>}
    {loadError && <Alert severity="error" sx={{mt:2}} action={<Button color="inherit" onClick={()=>{
      setLoadError('');
      setLoadAttempt(n=>n+1);
    }}>Retry</Button>}>{loadError}</Alert>}

    <section id="quick-result" className="assistant-result-anchor" tabIndex={-1} ref={resultEnd} aria-label="Research result">
      {busy && <div className="assistant-progress" role="status">
        <p>{run.action.id==='annual-report'?'Checking the source…':'Preparing your results…'}</p>
        <LinearProgress aria-label="Research in progress"/>
      </div>}
      {run?.status==='error' && <Alert severity="error">
        {run.error} {run.canOpenPortfolio && <a href="/user">Open Portfolio Research</a>}
        {run.action.id==='cap_comparison' && <div><Button onClick={()=>adjustInputs(run.action)}>Change the trial cap</Button></div>}
      </Alert>}
      {run?.status==='complete' && (run.documents
        ? <div className="assistant-answer"><h2>{run.action.title}</h2><SourceResults result={run.data} hideQuestion/></div>
        : <StudyResult data={run.data} title={run.action.title} onAdjust={()=>adjustInputs(run.action)}/>)}
      {run?.status==='complete' && <TraceLink data={run.data}/>}
      {run && !busy && <a className="assistant-return" href="#assistant-questions">Back to questions</a>}
    </section>

    <div className="assistant-followups">
      <details ref={saved} id="saved-report" className="assistant-disclosure">
        <summary>Open a saved report</summary>
        <SavedReportReader attachment={attachment} onContext={chooseReport}/>
      </details>
      <details className="assistant-disclosure" id="portfolio-study">
        <summary>Ask about my portfolio</summary>
        <ResearchAgent key={attachment?`${attachment.receipt}-${attachment.metric}`:'current'} capabilities={caps}
          attachment={attachment} onOpenSavedReports={openSavedReports}/>
      </details>
      <details id="financial-sources" className="assistant-disclosure">
        <summary>Search financial sources</summary>
        <DocumentSearch capabilities={caps}/>
      </details>
      {demoToken() && <ExampleReplay/>}
      <details ref={advanced} className="assistant-disclosure">
        <summary>{attachment?'Review this saved report':'Choose a task and change its settings'}</summary>
        <Box component="form" className="assistant-disclosure-body" onSubmit={customStudy}>
          <div className="assistant-settings">
            <TextField select label="Research task" value={caps?skill:''} disabled={busy||!caps||Boolean(attachment)} onChange={e=>setSkill(e.target.value)}>
              {(caps?.skills||[]).map(s=><MenuItem key={s.id} value={s.id}>{s.title}</MenuItem>)}
            </TextField>
            {caps?.live_enabled && <TextField select label="Execution mode" value={mode} disabled={busy}
              onChange={e=>{setMode(e.target.value);setConsent(false);}}>
              <MenuItem value="workflow">Local calculation</MenuItem>
              <MenuItem value="llm">Ask {caps.provider} to select evidence</MenuItem>
            </TextField>}
            {skill==='cap_comparison' && <TextField label="Trial holding cap (%)" type="number" required value={cap} disabled={busy}
              inputProps={{min:10,max:100,step:'any'}} onChange={e=>setCap(e.target.value)}/>}
            {skill==='goal_check' && <>
              <TextField label="Target wealth (today's USD)" type="number" required value={goal}
                onChange={e=>setGoal(e.target.value)} disabled={busy} inputProps={{min:0,max:1e9,step:1}}/>
              <TextField label="Horizon (years)" type="number" required value={years}
                onChange={e=>setYears(e.target.value)} disabled={busy} inputProps={{min:1,max:20,step:1}}/>
            </>}
          </div>
          {skill==='cap_comparison' && <p>The trial compares a new cap with your saved allocation.</p>}
          {skill==='goal_check' && <p>Starts at $10,000. No deposits or withdrawals. Annual rebalancing, 2.5% inflation and 500 historical paths. Fees and taxes are excluded.</p>}
          {mode==='llm' && <>
            <TextField fullWidth multiline minRows={2} label="Question about the selected task" value={question} disabled={busy}
              onChange={e=>setQuestion(e.target.value)} inputProps={{maxLength:1000}}
              helperText="Leave out names, account numbers and other personal information."/>
            <FormControlLabel control={<Checkbox checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/>}
              label={`Send this question, settings and computed figures to ${caps?.provider} for this run`}/>
          </>}
          <div className="assistant-actions">
            <Button type="submit" variant="contained" disabled={busy||!caps||(mode==='llm'&&!consent)}>Run custom study</Button>
            {run?.status==='complete' && !run.documents && <Button href="#quick-result">View latest result</Button>}
          </div>
        </Box>
      </details>
    </div>
    <footer className="assistant-references">
      <a href="/methodology.html">Calculation methods</a>
      <a href="https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/blob/main/docs/AI-UPGRADE-ROADMAP.zh-CN.md" target="_blank" rel="noreferrer">Project and evaluations</a>
    </footer>
  </div>;
}
