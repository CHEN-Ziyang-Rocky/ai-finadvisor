import React,{useState} from 'react';
import {Button,Alert} from '@mui/material';
import {Link} from 'react-router-dom';
import {startDemo} from '../../utils/demo';
import WeeklyMarket from './WeeklyMarket';
import './landing.css';

export default function Demo(){
    const [busy,setBusy]=useState(false),[error,setError]=useState('');
    async function enter(){
        setBusy(true);setError('');
        try{await startDemo();}
        catch{setError('Could not start the demo. Please retry.');sessionStorage.removeItem('portfolio_demo_key');setBusy(false);}
    }
    return <main className="demo-home">
        <section><div className="demo-tag">ROCKY FINANCE · PORTFOLIO RESEARCH</div>
            <h1>How much risk is hiding in your portfolio?</h1>
            <p>Start with seven familiar stocks. See what drives the risk, test a holding limit and check the math behind the answer.</p>
            {error&&<Alert severity="error">{error}</Alert>}
            <div><Button variant="contained" disabled={busy} onClick={enter}>{busy?'Preparing demo…':'Try Demo'}</Button>
            <Button component={Link} to="/login">Sign in</Button>
            <Button component={Link} to="/signup">Register</Button></div>
            <small>No registration or paid AI calls. The sample uses frozen prices through September 2026. Research only.</small>
        </section>
        <aside><div className="demo-tag">MAGNIFICENT SEVEN · FROZEN EXAMPLE</div>
            <h2>Seven stocks. Five positions.</h2>
            <p>In this example, two stocks account for more than two thirds of the portfolio.</p>
            {[['AAPL',41.3],['GOOGL',26.5],['NVDA',14.8],['META',13.0],['MSFT',4.4]].map(([t,w])=>
                <div className="demo-bar" key={t}><b>{t}</b><span><i style={{width:w+'%'}}/></span><strong>{w.toFixed(1)}%</strong></div>)}
            <small>AMZN and TSLA have zero weight. Try a 35% cap to see how the mix changes.</small>
        </aside>
        <WeeklyMarket/>
        <footer>Demo sessions expire after 60 minutes idle, 24 hours total or a service restart. Your regular account stays separate. <a href="/methodology.html">Explore the methodology</a></footer>
    </main>;
}
