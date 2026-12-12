import React, { useState, useEffect, useRef } from 'react';
import { useLocation, Link } from 'react-router-dom';
import {
    Typography, Alert, Button, LinearProgress,
    Tabs,
    Tab,
    Box,
    Accordion, AccordionSummary, AccordionDetails,
} from '@mui/material';
import InvestorForm from './InvestorForm';
import SimulationResults from './SimulationResults';
import QuickSimulation from './QuickSimulation';
import api from '../../api';
import HoldingsImport from '../../holdings/HoldingsImport';
import ModelGuide from '../../components/research/ModelGuide';
import { canRestoreSimulation, linkedResearch, reviewedHoldings, simulationLimits } from './simulationContext';

// Simple TabPanel helper
const TabPanel = (props) => {
    const { children, value, index, ...other } = props;
    return (
        <div role="tabpanel" hidden={value !== index} {...other}>
            <Box sx={{ p: { xs: 0, md: 3 } }}>{children}</Box>
        </div>
    );
};

export default function Simulator() {
    const { key, state, search } = useLocation();
    const importing = new URLSearchParams(search).get('import') === '1';
    return <SimulationWorkspace key={key} state={state} importing={importing}/>;
}

function SimulationWorkspace({ state, importing }) {
    const limits = simulationLimits();
    const [portfolio, setPortfolio] = useState(state?.portfolio || null);
    const [loadingPortfolio, setLoadingPortfolio] = useState(!state?.portfolio);
    const [portfolioError, setPortfolioError] = useState('');
    const [predictionData, setPredictionData] = useState(null);
    const [researchReport, setResearchReport] = useState(state?.researchReport || null);
    const [activeTab, setActiveTab] = useState(0);
    const [imported,setImported]=useState(null);
    const selected=imported || portfolio;
    const comparison=imported ? null : state?.comparePortfolio;
    const [restored, setRestored] = useState(false);
    const portfolioRevision = useRef(0);
    const renderingRevision = portfolioRevision.current;
    function changePortfolio(next) {
        portfolioRevision.current += 1;
        setImported(next && reviewedHoldings(next));
        setPredictionData(null);
        setActiveTab(0);
        setRestored(false);
    }
    useEffect(() => {
        // A direct hand-off always starts in Configure, including a new preview of saved weights.
        if (state?.portfolio) return;
        let active = true;
        async function restore() {
            const {data} = await api.get('/saved-portfolio');
            if (!active) return;
            setPortfolio(data.portfolio);
            if (!limits.demo || importing || !data.portfolio) return;
            const saved = await api.get('/simulation');
            if (active) setResearchReport(saved.data.researchReport);
            if (active && canRestoreSimulation(data.portfolio, saved.data.result)) {
                setPredictionData(saved.data.result);
                setActiveTab(1);
                setRestored(true);
            }
        }
        restore().catch(() => {
            if (active) setPortfolioError('Could not restore all saved data. Check the selected weights before running a new simulation.');
        }).finally(() => { if (active) setLoadingPortfolio(false); });
        return () => { active=false; };
    }, [state, importing, limits.demo]);

    const handlePredictionComplete = (data) => {
        if (renderingRevision !== portfolioRevision.current) return;
        setRestored(false);
        setPredictionData(data);
        setActiveTab(1);
    };

    const research = !imported && linkedResearch(researchReport, predictionData, comparison ? 1 : 0);
    return (
        <Box className="simulation-page" sx={{ width: '100%' }}>
            <div className="research-hero"><div><div className="eyebrow">SCENARIO LAB</div><h1>Explore possible futures.</h1><p>Compare portfolio paths, cash flows and purchasing power under explicit assumptions.</p></div></div>
            <ModelGuide />
            {restored && <Alert severity="info">Restored saved demo result. The weights and market snapshot match your saved portfolio. Open Configure to run another simulation.</Alert>}
            <Tabs value={activeTab} onChange={(e, newVal) => setActiveTab(newVal)}>
                <Tab label="Configure" />
                <Tab label="Results" disabled={!predictionData} />
            </Tabs>

            {/* Configuration Form */}
            <TabPanel value={activeTab} index={0}>
                {loadingPortfolio ? <LinearProgress aria-label="Loading saved portfolio"/> : <>
                    {portfolioError && <Alert severity="warning">{portfolioError}</Alert>}
                    {limits.demo && <Typography variant="body2" sx={{mb:2}}>Demo limits · seven example stocks · up to {limits.portfolios} portfolios · 1–{limits.years} years · 10–{limits.paths} paths</Typography>}
                    <Accordion defaultExpanded={importing} TransitionProps={{unmountOnExit:true}}>
                        <AccordionSummary expandIcon={<span>+</span>}>Import holdings from a file</AccordionSummary>
                        <AccordionDetails><HoldingsImport onUse={changePortfolio}/></AccordionDetails>
                    </Accordion>
                    {imported && <Alert severity="info">
                        Using reviewed holdings dated {imported.as_of} for this simulation.
                        <Box sx={{display:'flex',flexWrap:'wrap',gap:1,mt:1}}>
                            <Button variant="contained" component={Link} to="/user" state={{reviewedPortfolio:imported}}>Review portfolio risks</Button>
                            <Button onClick={()=>changePortfolio(null)}>Clear imported holdings</Button>
                        </Box>
                    </Alert>}
                    {selected ? <QuickSimulation key={JSON.stringify(selected)} portfolio={selected} comparePortfolio={comparison} onPredictionComplete={handlePredictionComplete}/> :
                        <Box className="research-card" sx={{my:3}}><Typography variant="h5">Start with a portfolio.</Typography><Typography sx={{my:2}}>Choose assets and build your allocation first. Your saved portfolio will appear here on your next visit.</Typography><Button component={Link} to="/user" variant="contained">Build a portfolio</Button></Box>}
                    <Accordion TransitionProps={{unmountOnExit:true}} sx={{my:2}}>
                        <AccordionSummary expandIcon={<span>+</span>}>Advanced lab — models, withdrawals and up to {limits.portfolios} portfolios</AccordionSummary>
                        <AccordionDetails><InvestorForm key={JSON.stringify(selected)} onPredictionComplete={handlePredictionComplete} initialPortfolio={selected} comparePortfolio={comparison}/></AccordionDetails>
                    </Accordion>
                </>}
            </TabPanel>

            {/* Results Tab */}
            <TabPanel value={activeTab} index={1}>
                {predictionData?.scenarios && <SimulationResults
                    key={predictionData.calculation?.calculation_id || JSON.stringify(predictionData.scenarios)}
                    result={research ? {...predictionData, portfolio_research: research} : predictionData}/>}
            </TabPanel>
        </Box>
    );
}
