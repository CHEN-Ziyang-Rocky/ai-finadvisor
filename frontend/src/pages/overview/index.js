import React,{useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {Alert,Button,LinearProgress,Paper} from '@mui/material';
import api,{fetchAvailableAssets} from '../../api';
import RiskCheck from '../../components/research/RiskCheck';

export default function Overview(){
    const navigate=useNavigate();
    const [summary,setSummary]=useState(null),[market,setMarket]=useState(null),[error,setError]=useState('');
    useEffect(()=>{
        let active=true;
        Promise.all([api.get('/overview'),fetchAvailableAssets()]).then(([r,m])=>{
            if(active){setSummary(r.data);setMarket(m);}
        }).catch(()=>{if(active)setError('Overview could not be loaded. Please refresh or sign in again.');});
        return ()=>{active=false;};
    },[]);
    const [show,setShow]=useState(false);
    const amount=x=>x==null?'Not recorded':show?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(x):'••••••';
    const portfolio=summary?.portfolio,report=summary?.latest_run?.report;
    const stale=portfolio?.as_of&&market?.as_of&&(portfolio.as_of!==market.as_of||
        (portfolio.dataset_id&&portfolio.dataset_id!==market.dataset?.dataset_id));
    return <div className="research-page">
        <div className="research-hero"><div><div className="eyebrow">RESEARCH HOME</div>
            <h1>Understand your portfolio risk.</h1>
            <p>Review your exposure, compare alternatives and follow the calculations behind each result.</p></div>
            <Button variant="outlined" onClick={()=>navigate('/tools/simulator?import=1')}>Import holdings</Button>
        </div>
        {error&&<Alert severity="error">{error}</Alert>}{!summary&&!error&&<LinearProgress/>}
        {market?.freshness?.stale&&<Alert severity="warning" sx={{mb:2}}>History through {market.as_of}. The latest complete month ({market.freshness.expected_through}) is unavailable. {market.freshness.update_status==='pending_source'&&'An ongoing data source is not configured yet.'}</Alert>}
        {stale&&<Alert severity="warning">Your saved research uses a different market snapshot. Review the weights again to use current data.</Alert>}
        {portfolio&&<RiskCheck portfolio={portfolio} report={report} heading={summary.example?.precomputed?'Sample portfolio':'Saved portfolio'}
            onSimulate={!stale?()=>navigate('/tools/simulator',{state:{portfolio,researchReport:report}}):null}
            explain={report?.calculation&&<Button onClick={()=>navigate('/tools/assistant?receipt='+report.calculation.calculation_id+'&metric=holdings#saved-report')}>Open this report in the assistant</Button>}>
            <Button variant="contained" onClick={()=>navigate('/user')}>Review & compare</Button>
        </RiskCheck>}
        <div className="overview-grid">
            <Paper className="research-card"><div className="eyebrow">PORTFOLIO ANALYSIS</div>
                <h2>{portfolio?'Compare a different approach':'Start with a portfolio'}</h2>
                <p>Choose stocks, set your own weights or try a holding limit. A household profile is optional.</p>
                <div className="risk-actions"><Button variant="contained" onClick={()=>navigate('/user')}>Choose stocks</Button>
                {!portfolio&&<Button onClick={()=>navigate('/user',{state:{example:true}})}>Explore Magnificent Seven</Button>}</div>
            </Paper>
            <Paper className="research-card"><div className="eyebrow">RESEARCH ASSISTANT</div>
                <h2>Check the evidence</h2><p>Inspect a calculation, compare saved reports or find a company’s revenue in its SEC filing.</p>
                <div className="risk-actions"><Button variant="outlined" onClick={()=>navigate('/tools/assistant')}>Open assistant</Button>
                <Button href="/methodology.html">Methods & data</Button></div>
            </Paper>
        </div>
        <details className="method-details"><summary>Household investment profile · optional</summary>
            <p>{summary?.profile?'A profile is saved. You can review or edit the inputs.':'Explore the survey-based model with fictional household inputs.'}</p>
             {summary?.profile&&<><div className="portrait-list">
                <div><span>Annual income</span><strong>{amount(summary.profile.income)}</strong></div>
                <div><span>Assets</span><strong>{amount(summary.profile.asset)}</strong></div>
                <div><span>Risk willingness</span><strong>{summary.profile.risk==null?'Not recorded':summary.profile.risk?'Yes':'No'}</strong></div>
            </div><Button onClick={()=>setShow(!show)}>{show?'Hide':'Show'} amounts</Button></>}
            <Button onClick={()=>navigate('/profile')}>My profile</Button>
        </details>
    </div>;
}
