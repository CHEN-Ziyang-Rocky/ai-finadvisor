import React,{useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {ensureWorkspace,signedIn,demoToken} from '../../utils/demo';
import {storeDraft} from '../../utils/draft';
import WeeklyMarket from './WeeklyMarket';
import './landing.css';

const stocks=[
  ['AAPL','Apple','#087f80'],['MSFT','Microsoft','#3b6da3'],['NVDA','NVIDIA','#cf8e36'],
  ['GOOGL','Alphabet','#8b78b3'],['AMZN','Amazon','#638c74'],['META','Meta','#b65f54'],['TSLA','Tesla','#507783']
];
const initial=['40','30','20','10','','',''];
const paths=[
  ['/profile','Investor profile','Explore a household estimate using your own inputs.'],
  ['/events','Event watch','Follow the Magnificent Seven and check exposure to company news.'],
  ['/filings','SEC filings','Compare companies or search annual and quarterly reports.'],
  ['/tools/assistant','Research assistant','Check your saved allocation and compare holding limits.'],
  ['/tools/simulator','Scenario simulator','Try different savings plans and see the range of outcomes.']
];
export default function Home(){
 const navigate=useNavigate();
 const account=signedIn();
 const [weights,setWeights]=useState(initial);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const total=weights.reduce((sum,w)=>sum+Number(w),0);
 const valid=weights.every(w=>Number(w)>=0&&Number(w)<=100)&&Math.abs(total-100)<1e-6;
 const used=stocks.filter((_,i)=>Number(weights[i])>0).length;
 function change(i,value){
   setError('');
   setWeights(weights.map((v,k)=>i===k?value:v));
 }
 async function check(e){
   e.preventDefault();
   if(!valid||busy)return;
   setBusy(true);setError('');
   try{
     await ensureWorkspace();
     const {default:api}=await import('../../api');
     const reference_weights=Object.fromEntries(stocks.map(([t],i)=>[t,Number(weights[i])/100]).filter(([,v])=>v>0));
     const {data}=await api.post('/portfolio/review',{stock_tickers:Object.keys(reference_weights),reference_weights,lookback_months:60,cost_bps:10});
     navigate('/user',{state:{draftId:storeDraft(data)}});
   }catch(e){
      setError(e.response?.data?.error||'Could not check these holdings. Your inputs are still here. Please retry.');
   }finally{setBusy(false);}
 }
 return <main className="demo-home">
  <section className="home-intro">
    <div className="demo-tag">PORTFOLIO RESEARCH</div>
    <h1>Where is your risk <em>coming from?</em></h1>
    <p>Enter your stock weights to see concentration, historical drawdowns and how a drop in one stock could affect the whole portfolio.</p>
    <div className="home-actions">
      <a className="home-link" href="/user">{account?'Open portfolio':demoToken()?'Resume guest workspace':'View sample report'} →</a>
      <a href="/tools/simulator?import=1">Import holdings</a>
    </div>
    <small>{account?'Account workspace · For other stocks, open your portfolio. A check leaves your saved version unchanged.':
      <>No sign-in required. Guest checks use seven stocks and historical data through Sep 2026. <a href="/signup">Create an account</a> for a wider stock list, updated history and permanent saves.</>}</small>
    {window.location.search.includes('expired=1')&&<p role="status">Your guest session expired. Start another check below.</p>}
  </section>
  <form className="home-weights" onSubmit={check}>
    <div className="weights-heading"><h2>Your holdings</h2><button type="button" disabled={busy} onClick={()=>{setWeights(Array(7).fill(''));setError('');}}>Clear</button></div>
    <p>Edit the example weights to total 100%. Leave unused stocks blank.</p>
    <div className="mix" aria-hidden="true">{stocks.map(([ticker,,color],i)=><span key={ticker} style={{background:color,width:Math.max(0,Number(weights[i]))+'%'}}/>)}</div>
    {stocks.map(([ticker,name,color],i)=><label key={ticker} className="home-stock">
      <i style={{background:color}}/><b>{ticker}</b><span>{name}</span>
      <input type="number" min="0" max="100" step="any" inputMode="decimal" placeholder="0" aria-label={ticker+' weight'} value={weights[i]}
        onChange={e=>change(i,e.target.value)} disabled={busy}/><span>%</span>
    </label>)}
    <div className="home-totals"><button type="button" disabled={busy} onClick={()=>{setWeights(stocks.map((_,i)=>i<4?'14.29':'14.28'));setError('');}}>Equal weights</button>
     <strong role="status" className={valid?'':'unbalanced'}>{used} {used===1?'stock':'stocks'} · {Number(total.toFixed(4))}% of 100%</strong></div>
    <button className="check-button" type="submit" disabled={!valid||busy}>{busy?'Checking holdings…':'Check portfolio risk →'}</button>
    {error&&<p role="alert">{error}</p>}
    <small>Only tickers and weights are needed. Refreshing clears this check.</small>
  </form>
  <section className="home-tools" aria-label="Explore research tools">
    {paths.map(([url,label,text])=><a href={url} key={url}><strong>{label}<span aria-hidden="true">↗</span></strong>{text}</a>)}
  </section>
  <WeeklyMarket/>
  <footer>Research only. Historical results and simulations are not investment advice. Guest data is temporary and stays separate from your account. <a href="/methodology.html">Methodology</a> · <a href="/evaluation">Evaluation dashboard</a> · <a href="https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor">GitHub</a> · <a href="https://imrocky.com/">Portfolio</a></footer>
 </main>;
}
