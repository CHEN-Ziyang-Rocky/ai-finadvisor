import React,{useState} from 'react';
import {Alert,Button} from '@mui/material';
import {useNavigate} from 'react-router-dom';
import RiskCheck,{asPortfolio} from '../../components/research/RiskCheck';
import api from '../../api';

export default function DraftAssistant({inputs}){
    const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
    const navigate=useNavigate();
    async function review(){
        setBusy(true);setError('');
        try{
            const {data}=await api.post('/portfolio/review',inputs);
            setReport(data);
        }catch(e){setError(e.response?.data?.error||'The temporary portfolio could not be reviewed.');}
        finally{setBusy(false);}
    }
    return <div className="research-page">
        <div className="research-hero"><div><div className="eyebrow">RESEARCH ASSISTANT · TEMPORARY REVIEW</div>
            <h1>What drives the risk in these holdings?</h1>
            <p>{inputs.stock_tickers.join(' · ')}. This check sends the reviewed weights to the calculation service. The original file stays in your browser. No external model or save.</p></div>
        </div>
        {error&&<Alert severity="error">{error}</Alert>}
        {!report&&<Button variant="contained" disabled={busy} onClick={review}>{busy?'Checking…':'Explain these holdings'}</Button>}
        {report&&<RiskCheck heading="Fixed weights · temporary" report={report} portfolio={asPortfolio(report,'manual')} initialPanel="why"/>}
        <div className="risk-actions"><Button onClick={()=>navigate(-1)}>Back to portfolio</Button>
            <Button onClick={()=>navigate('/tools/assistant',{replace:true,state:null})}>Switch to saved portfolio</Button></div>
    </div>;
}
