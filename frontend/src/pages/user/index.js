import React, {useEffect, useRef, useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {Alert, Autocomplete, Box, Button, Chip, LinearProgress, MenuItem, Paper, Slider, TextField, Typography} from '@mui/material';
import api, {fetchRiskTolerance, fetchAvailableAssets} from '../../api';
import {readDraft,storeExposure} from '../../utils/draft';
import {demoToken} from '../../utils/demo';
import RiskCheck,{asPortfolio,holdingsSummary} from '../../components/research/RiskCheck';
import ModelGuide from '../../components/research/ModelGuide';
import InvestorForm,{validProfile} from './InvestorForm';
import {EventWatch} from '../../components/research/EventWatch';
import FilingsWatch from '../../components/research/FilingsWatch';
import PortfolioReport from './PortfolioReport';
import TrialSummary from './TrialSummary';

export const MAGNIFICENT_SEVEN = ['AAPL','MSFT','AMZN','GOOGL','META','NVDA','TSLA'];
const defaultPolicy={max_weight:.5,lookback_months:60,cost_bps:10,method:'target_return'};
const stockOptions=(tickers,catalog)=>tickers.map(t=>catalog.find(s=>s.ticker===t)||{ticker:t,eligible:false,industry:'Unknown'});
const mapWeights=p=>Object.fromEntries(p.tickers.map((t,i)=>[t,p.weights[i]]));
const receipt=r=>r?.calculation?.calculation_id??null;
const describeError=e=>e.response?.data?.details||e.response?.data?.error||'Calculation unavailable. Please retry.';
const moveTo=ref=>requestAnimationFrame(()=>ref.current?.scrollIntoView?.({block:'start'}));

export default function User() {
    const navigate=useNavigate();
    const {state}=useLocation();
    const limit=demoToken()?7:10;
    const [features,setFeatures]=useState({age:30,income:100000,asset:200000,education_level:4,married:false,kids:0,occupation:1,risk:1});
    const [risk,setRisk]=useState(null),[modelInfo,setModelInfo]=useState(null);
    const [policy,setPolicy]=useState(defaultPolicy),[preference,setPreference]=useState(.35);
    const [market,setMarket]=useState({}),[selected,setSelected]=useState([]);
    const [saved,setSaved]=useState(null),[base,setBase]=useState(null),[review,setReview]=useState(null);
    const [trial,setTrial]=useState(null),[manual,setManual]=useState(false),[values,setValues]=useState({});
    const [busy,setBusy]=useState('load'),[error,setError]=useState(''),[notice,setNotice]=useState('');
    const [example,setExample]=useState(false),[edited,setEdited]=useState(false);
    const start=useRef(null),editor=useRef(null);
    useEffect(()=>{
        let active=true;
        Promise.all([api.get('/overview'),fetchAvailableAssets()]).then(([{data},assets])=>{
            if(!active)return;
            setMarket(assets);
            const r=data.latest_run?.report;
            setSaved(r);setExample(Boolean(data.example?.precomputed));
            if(data.profile){
                setFeatures({...data.profile,risk:data.profile.risk??''});
                setRisk(data.profile.risk_tolerance??null);
                setEdited(Boolean(data.profile.updated_at&&data.latest_run?.created_at&&new Date(data.profile.updated_at)>new Date(data.latest_run.created_at)));
            }
            if(r){
                const {max_weight,lookback_months,cost_bps,method,risk_score}=r.policy;
                setPolicy({max_weight,lookback_months,cost_bps,method});
                if(Number.isFinite(risk_score))setPreference(risk_score);
            }
            const draft=readDraft(state?.draftId);
            if(draft){
                const positions=asPortfolio(draft,'manual');
                setSelected(stockOptions(positions.tickers,assets.catalog||[]));
                setReview(draft);setBase(positions);
                setPolicy({...defaultPolicy,lookback_months:draft.policy.lookback_months,cost_bps:draft.policy.cost_bps});
                setNotice('Your weight check is temporary. It has not changed the saved allocation.');
                return;
            }
            if(state?.draftId)setNotice('The temporary check expired. Showing the workspace portfolio.');
            const imported=state?.reviewedPortfolio;
            if(imported&&(!holdingsSummary(imported.tickers,imported.weights)||imported.tickers.length>limit)){
                setError('The imported group cannot be reviewed in this workspace. Check its size and weights.');return;
            }
            const p=imported || (r?asPortfolio(r,'saved'):data.portfolio);
            if(p){
                setBase(imported?{...p,statement_date:p.as_of}:p);
                setSelected(stockOptions(p.tickers,assets.catalog||[]));
                if(imported){
                    setPolicy({...defaultPolicy,lookback_months:p.lookback_months||60});
                    setPreference(.35);
                    setNotice('Holding weights came from the reviewed USD longs. Run a risk check to use market history. The original file stays in your browser.');
                }
            }else if(state?.example) {
                const opts=stockOptions(MAGNIFICENT_SEVEN,assets.catalog||[]);
                if(opts.every(o=>o.eligible))setSelected(opts);
            }
        }).catch(()=>{if(active)setError('Portfolio or market history could not be loaded. Refresh before calculating.');})
          .finally(()=>{if(active)setBusy('');});
        return ()=>{active=false;};
    },[state,limit]);

    const {catalog=[],as_of:asOf,dataset,freshness}=market;
    const tickers=selected.map(o=>o.ticker);
    const options=stockOptions(MAGNIFICENT_SEVEN,catalog);
    const unavailable=selected.filter(o=>!o.eligible);
    const missing=options.filter(o=>!o.eligible);
    const sameSet=base&&tickers.length===base.tickers.length&&tickers.every(t=>base.tickers.includes(t));
    const percentages=tickers.map(t=>values[t]);
    const total=percentages.reduce((n,v)=>n+Number(v||0),0);
    const validWeights=percentages.every(v=>v!==''&&Number.isFinite(Number(v))&&v>=0&&v<=100)&&Math.abs(total-100)<1e-6;
    const ref=manual?(validWeights?Object.fromEntries(tickers.map((t,i)=>[t,Number(percentages[i])/100])):null):
        sameSet?mapWeights(base):null;
    const feasible=policy.max_weight*selected.length>=1-1e-10;
    const validWindow=Number.isInteger(policy.lookback_months)&&policy.lookback_months>=36&&policy.lookback_months<=120&&
        Number.isFinite(policy.cost_bps)&&policy.cost_bps>=0&&policy.cost_bps<=100;
    const ready=!busy&&selected.length>0&&selected.length<=limit&&!unavailable.length&&validWindow&&(!manual||validWeights);
    const canPreview=ready&&feasible&&policy.max_weight>=.1&&policy.max_weight<=1;
    const current=review || (base?.source==='saved'?saved:null);
    const report=trial?.report||current;
    const portfolio=trial?asPortfolio(report,'trial'):base;
    const stale=report&&asOf&&(report.data_context.end!==asOf||(dataset?.dataset_id&&report.data_context.dataset_id!==dataset.dataset_id));
    const isSaved=Boolean(report&&report===saved);
    const source=trial?'Preview · unsaved':isSaved?(example?'Magnificent Seven · sample':'Saved allocation'):
        base?.source==='reviewed_import'?'Reviewed USD longs · unsaved':review?'Fixed weights · unsaved':'Current holdings';

    function invalidate() {setTrial(null);setNotice('');setError('');}
    function discardPreview(){
        if(trial?.previousCap!=null)setPolicy(p=>({...p,max_weight:trial.previousCap}));
        invalidate();
    }
    function changePolicy(key,value){invalidate();setPolicy(p=>({...p,[key]:value}));}
    function choose(opts) {invalidate();setSelected(opts);setManual(false);setValues({});}
    function openWeights(equal=false) {
        invalidate();
        setManual(true);
        const unit=Math.floor(10000/tickers.length);
        setValues(Object.fromEntries(tickers.map((t,i)=>[t,!equal&&sameSet?String(mapWeights(base)[t]*100):
            String((unit+(i<10000%tickers.length?1:0))/100)])));
    }
    const common=()=>({stock_tickers:tickers,lookback_months:policy.lookback_months,cost_bps:policy.cost_bps,...(ref?{reference_weights:ref}:{})});
    async function calculate(kind,cap) {
        if(busy)return;
        setBusy(kind);setError('');setNotice('');
        try{
            if(kind==='review'){
                const inputs=common();
                const {data}=await api.post('/portfolio/review',inputs);
                setReview(data);setTrial(null);setManual(false);
                const preserve=!manual&&base?.source==='reviewed_import';
                setBase({...asPortfolio(data,preserve?'reviewed_import':'manual'),...(preserve?{total:base.total,statement_date:base.statement_date}:{})});
            }else if(kind==='preview'){
                const payload={...common(),...policy,max_weight:cap??policy.max_weight,
                    ...(policy.method==='target_return'?{risk_tolerance:preference}:{})};
                const {data}=await api.post('/allocate/preview',payload);
                if(cap!=null)setPolicy({...policy,max_weight:cap});
                const compare=ref?{tickers,weights:tickers.map(t=>ref[t]),source:'reference',as_of:data.data_context.end,
                    ...(!manual&&base?.source==='reviewed_import'?{source:'reviewed_import',total:base.total,statement_date:base.statement_date}:{}),
                    lookback_months:policy.lookback_months,dataset_id:data.data_context.dataset_id}:null;
                setTrial({report:data,payload,compare,baseId:receipt(saved),previousCap:cap!=null?policy.max_weight:null});
            }else if(kind==='save'){
                const {data}=await api.post('/allocate',{...trial.payload,expected_calculation_id:receipt(trial.report),expected_base_id:trial.baseId});
                if(receipt(data)!==receipt(trial.report))throw Error('Mismatched receipt');
                setSaved(data);setBase(asPortfolio(data,'saved'));setExample(false);setEdited(false);setReview(null);
                setTrial(null);setManual(false);setNotice(demoToken()?'Saved for this guest session only. Sign in to save future reports to an account.':'Saved this allocation. Its calculation is available in report history.');
                if(state?.reviewedPortfolio||state?.draftId)navigate('/user',{replace:true,state:null});
            }
        }catch(e){
            setError(describeError(e));
            if(kind==='save'&&e.response?.status===409)setTrial(null);
        }finally{setBusy('');moveTo(start);}
    }
    async function predict(){
        setBusy('profile');setError('');
        try{const {data}=await fetchRiskTolerance(features);setRisk(data.risk_tolerance);setModelInfo(data.model_info);}
        catch(e){setError(describeError(e));moveTo(start);}
        finally{setBusy('');}
    }
    const simulate=both=>navigate('/tools/simulator',{state:{portfolio:both?trial.compare:portfolio,
        ...(both?{comparePortfolio:portfolio}:{}),researchReport:report}});
    const explain=isSaved&&receipt(report)?(metric,label)=><Button size="small" aria-label={'Explain '+label+' from this report'}
        onClick={()=>navigate('/tools/assistant?receipt='+receipt(report)+'&metric='+metric+'#saved-report')}>Explain</Button>:null;
    const reviewInputs=review&&{stock_tickers:review.stock_tickers,reference_weights:mapWeights(asPortfolio(review,'manual')),
        lookback_months:review.policy.lookback_months,cost_bps:review.policy.cost_bps};
    return <div className="research-page" style={{scrollMarginTop:180}} ref={start}>
        <div className="research-hero"><div><div className="eyebrow">PORTFOLIO ANALYSIS</div>
            <h1>Portfolio health check</h1>
            <p>Find out what drives your risk. Compare changes before saving them.</p></div>
            <div className="risk-actions no-print"><Button variant="outlined" disabled={!!busy} onClick={()=>moveTo(editor)}>Edit holdings</Button>
                <Button variant="outlined" onClick={()=>navigate('/tools/simulator?import=1')}>Import holdings</Button></div>
        </div>
        {market.weekly&&<p>Latest weekly close · {market.weekly.through} · Monthly calculations through {asOf}.
            {' '}<a href="/#weekly">View weekly changes</a>. Split and dividend adjustments are unconfirmed.</p>}
        {market.weekly&&(market.weekly.through<freshness?.expected_week||freshness?.update_status==='failed')&&<Alert severity="warning">Weekly refresh delayed. The last verified release remains in use.</Alert>}
        {freshness?.stale&&<Alert severity="warning" sx={{mb:2}}>The last complete month is {freshness.expected_through}. The latest refresh is unavailable. Research uses history through {asOf}.</Alert>}
        {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
        {notice&&<Alert severity="info" sx={{mb:2}}>{notice}</Alert>}
        {busy&&<LinearProgress aria-label="Calculating research results" sx={{mb:2}}/>}
        {stale&&<Alert severity="warning" sx={{mb:2}}>Saved calculation uses a different data version. Review these weights with the current data before simulating.</Alert>}
        {isSaved&&edited&&<Alert severity="info" sx={{mb:2}}>Your profile was edited after this saved calculation. The chosen weights and preference remain unchanged.</Alert>}
        {trial&&<TrialSummary report={report} original={isSaved||(!manual&&base?.source==='saved'&&!review)?saved:null} save={()=>calculate('save')} busy={!!busy||!receipt(report)}
            cancel={discardPreview} compare={trial.compare?()=>simulate(true):null}/>}
        {portfolio?.statement_date&&<p>Reviewed statement · {portfolio.statement_date} · USD longs only. Market history has a separate cutoff.</p>}
        {portfolio&&<RiskCheck key={receipt(report)||source} portfolio={portfolio} report={report} heading={source}
            initialPanel={state?.panel} onSimulate={!stale?()=>simulate(false):null}
            explain={explain?<Button variant="outlined" onClick={()=>navigate('/tools/assistant?receipt='+receipt(report)+'&metric=holdings#saved-report')}>Ask about this report</Button>:
            !trial&&reviewInputs&&<Button onClick={()=>navigate('/tools/assistant',{state:{reviewInputs}})}>Ask about these weights</Button>}>
            {!trial&&sameSet&&!manual&&ready&&selected.length>=3&&policy.max_weight!==.35&&
                <Button variant="contained" onClick={()=>calculate('preview',.35)}>Compare a 35% cap</Button>}
            {!trial&&sameSet&&!manual&&ready&&(!report||stale)&&<Button variant="contained" onClick={()=>calculate('review')}>Review these weights</Button>}
        </RiskCheck>}
        {portfolio&&<EventWatch key={'events-'+portfolio.tickers.join(',')} portfolio={portfolio}
          onResearch={id=>navigate('/tools/assistant?event='+encodeURIComponent(id),
            {state:{exposure:storeExposure(portfolio,source)}})}/>}
        <Paper ref={editor} className="research-card no-print" sx={{mb:3,scrollMarginTop:180}}>
            <div className="review-row"><Typography variant="h5">Choose your stocks</Typography><Chip label={asOf?'Market history · '+asOf:'Loading history'} size="small"/></div>
            <Box className="risk-actions" sx={{my:2}}><Button variant="outlined" onClick={()=>choose(options)} disabled={!!busy||!!missing.length}>Load Magnificent Seven</Button>
                <Typography variant="body2">{selected.length} / {limit} selected · at least 36 common months required</Typography></Box>
            {catalog.length>0&&missing.length>0&&<Alert severity="info">The full seven-stock example is unavailable for {missing.map(o=>o.ticker).join(', ')}.</Alert>}
            {!!unavailable.length&&<Alert severity="warning">Remove stocks without current research history before calculating: {unavailable.map(o=>o.ticker).join(', ')}.</Alert>}
            <Autocomplete multiple options={catalog} value={selected} disabled={!!busy} getOptionLabel={o=>o.ticker}
                filterOptions={(opts,{inputValue})=>opts.filter(o=>(o.ticker+' '+o.industry).toLowerCase().includes(inputValue.toLowerCase()))}
                isOptionEqualToValue={(a,b)=>a.ticker===b.ticker}
                getOptionDisabled={o=>!o.eligible||(selected.length>=limit&&!selected.some(s=>s.ticker===o.ticker))}
                onChange={(_,opts)=>choose(opts)} renderOption={({key,...props},o)=><li {...props} key={o.ticker}>{o.ticker} · {o.industry} · {o.months} months {o.reason}</li>}
                renderInput={params=><TextField {...params} label="Search by ticker or industry" InputLabelProps={{...params.InputLabelProps,shrink:true}}/>}/>
            {selected.length>0&&<Box className="risk-actions" sx={{mt:2}}>
                <Button disabled={!!busy} onClick={()=>manual?(invalidate(),setManual(false)):openWeights()}>{manual?'Cancel weight edits':'Enter weights'}</Button>
                <Button disabled={!!busy} onClick={()=>openWeights(true)}>Use equal weights</Button>
                {!manual&&sameSet&&<Button disabled={!ready} onClick={()=>calculate('review')}>Review fixed weights</Button>}
            </Box>}
            {manual&&<>
                <div className="input-weights">{tickers.map(t=><TextField type="number" label={t+' (%)'} key={t} value={values[t]??''} disabled={!!busy}
                    inputProps={{min:0,max:100,step:'any'}} onChange={e=>{invalidate();setValues({...values,[t]:e.target.value});}}/>)}</div>
                <div className="review-row"><span>Total {total.toFixed(4)}% · Enter 0–100% for each stock, adding up to 100%.</span>
                    <Button variant="contained" disabled={!ready} onClick={()=>calculate('review')}>Check my portfolio</Button></div>
            </>}
            <details className="method-details" open={!portfolio||undefined}>
                <summary>Allocation settings · {Math.round(policy.max_weight*100)}% cap · {policy.lookback_months} months</summary>
                <div className="policy-fields">
                    <TextField select label="Allocation method" value={policy.method} disabled={!!busy} onChange={e=>changePolicy('method',e.target.value)}>
                        <MenuItem value="target_return">Target return + minimum variance</MenuItem><MenuItem value="minimum_variance">Minimum variance only</MenuItem>
                    </TextField>
                    <TextField label="Holding cap (%)" type="number" value={policy.max_weight===0?'':Number((policy.max_weight*100).toFixed(6))} inputProps={{min:10,max:100,step:1}} onChange={e=>changePolicy('max_weight',Number(e.target.value)/100)} disabled={!!busy}/>
                    <TextField label="History window (months)" type="number" value={policy.lookback_months} inputProps={{min:36,max:120,step:1}} onChange={e=>changePolicy('lookback_months',Number(e.target.value))} disabled={!!busy}/>
                    <TextField label="Trading cost (bps)" type="number" value={policy.cost_bps} inputProps={{min:0,max:100,step:1}} onChange={e=>changePolicy('cost_bps',Number(e.target.value))} disabled={!!busy} helperText="10 bps = 0.1% of buys + sells"/>
                </div>
                {policy.method==='target_return'&&<>
                    <Typography>Return preference · {Math.round(preference*100)} / 100</Typography>
                    <Slider aria-label="Research return preference" value={Math.round(preference*100)} min={0} max={100} disabled={!!busy} onChange={(_,v)=>{invalidate();setPreference(v/100);}}/>
                    <div className="scale-labels"><span>Minimum variance</span><span>Higher estimated return</span></div>
                    <p>The slider sets a target between the lowest-variance portfolio’s mean and the highest feasible mean. It is independent of your household profile.</p>
                </>}
            </details>
            {!feasible&&selected.length>0&&<Alert severity="warning">Increase the cap or add stocks to allocate 100%. You can still review your own weights.</Alert>}
            {!validWindow&&<Alert severity="warning">Choose 36–120 months and a trading cost of 0–100 bps.</Alert>}
            <div className="section-action" style={{marginTop:18}}>
                <Typography variant="body2">A preview leaves your saved allocation unchanged.</Typography>
                <Button variant="contained" disabled={!canPreview} onClick={()=>calculate('preview')}>{busy==='preview'?'Calculating…':'Preview allocation'}</Button>
            </div>
        </Paper>
        {portfolio&&<div className="no-print"><FilingsWatch key={portfolio.tickers.join(',')} portfolio={portfolio}/></div>}
        {report&&<PortfolioReport report={report} explain={explain}/>}
        <details className="method-details no-print">
            <summary>Optional household investment profile · US survey model</summary>
            <Paper className="research-card" sx={{mt:2}}>
                <Typography sx={{mb:2}}>Use fictional household inputs to explore the 2022 US Survey of Consumer Finances. Saving an estimate updates your profile only.</Typography>
                <InvestorForm disabled={!!busy} features={features} setFeatures={v=>{setFeatures(v);setRisk(null);setModelInfo(null);}}/>
                <Button variant="outlined" onClick={predict} disabled={!!busy||!validProfile(features)}>Save & estimate profile</Button>
                {risk!==null&&<p>Estimated share of the selected financial assets in stocks, bonds and non-money-market funds for similar households · <strong>{(risk*100).toFixed(1)}%</strong>. This proxy does not establish suitability or set your return preference.</p>}
                {modelInfo?.holdout_mae!=null&&<p>Mean absolute error across the household holdout · {(modelInfo.holdout_mae*100).toFixed(1)} percentage points.</p>}
                {modelInfo?.warnings?.map(w=><Alert key={w} severity="warning">{w}</Alert>)}
            </Paper>
        </details>
        <details className="method-details"><summary>Data source and freshness</summary><p>Completed monthly returns through {asOf}. Provider · {dataset?.provider||'Bundled sample'} · {dataset?.price_adjustment||'Unverified close'}. Raw or split-adjusted closes exclude reinvested dividends. Demo prices are frozen.</p>
            <p style={{overflowWrap:'anywhere'}}>Data version · {dataset?.dataset_id||'Legacy'}</p></details>
        <div className="no-print"><ModelGuide/></div>
    </div>;
}
