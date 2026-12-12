import React from 'react';
import {Button, Paper} from '@mui/material';
import {percent} from '../../components/research/CalculationRecord';

export function alignedRuns(a,b) {
    return Boolean(a?.validation?.available && b?.validation?.available &&
        a.data_context.dataset_id && a.data_context.dataset_id===b.data_context.dataset_id &&
        a.calculation?.engine_version && a.calculation.engine_version===b.calculation?.engine_version &&
        a.calculation?.selected_returns_sha256 && a.calculation.selected_returns_sha256===b.calculation?.selected_returns_sha256 &&
        a.policy.cost_bps===b.policy.cost_bps && a.policy.lookback_months===b.policy.lookback_months &&
        a.validation.periods?.length && a.validation.periods.length===b.validation.periods?.length &&
        a.validation.periods.every((p,i)=>p.test_month===b.validation.periods[i].test_month));
}

const metrics=[['cagr','Annual growth'],['annual_volatility','Volatility'],['max_drawdown','Max drawdown'],['average_monthly_turnover','Monthly turnover']];
export default function TrialSummary({report,original,save,cancel,compare,busy}) {
    const same=alignedRuns(original,report);
    const m=report.validation.metrics;
    const base=same?original.validation.metrics.optimized:m?.reference||m?.equal_weight;
    const label=same?'Saved strategy':m?.reference?'Fixed weights':'Equal weights';
    const trial=m?.optimized;
    return <Paper className="research-card trial-metrics">
        <div className="eyebrow">UNSAVED PREVIEW · {percent(report.policy.max_weight)} CAP</div>
        <h2>What changes with this strategy?</h2>
        {base && trial ? <>
            <p>Same {report.validation.test_months} historical months, {report.policy.cost_bps} bps per dollar traded. {same?'Both strategies were refit monthly.':m?.reference?'The reference restores the chosen weights each month. It is a hypothetical comparison.':'The benchmark gives each stock the same weight.'}</p>
            <table><thead><tr><th>Measure</th><th>{label}</th><th>Trial</th><th>Change</th></tr></thead>
            <tbody>{metrics.map(([key,name])=>{
                const diff=(trial[key]-base[key])*100;
                return <tr key={key}><td>{name}</td><td>{percent(base[key])}</td><td>{percent(trial[key])}</td><td>{diff>0?'+':''}{diff.toFixed(2)} pp</td></tr>;
            })}</tbody></table>
            <p>Changes are in percentage points. A less negative drawdown means a smaller fall. These results depend on the stocks and dates chosen.</p>
        </>:<p>{report.validation.reason || 'Insufficient history for a rolling comparison.'}</p>}
        <p>Saving replaces your current research allocation and keeps a report in history. No trades are placed.</p>
        <div className="risk-actions no-print">
            <Button variant="contained" onClick={save} disabled={busy}>Save as new version</Button>
            {compare&&<Button variant="outlined" disabled={busy} onClick={compare}>Simulate both</Button>}
            <Button disabled={busy} onClick={cancel}>Discard preview</Button>
        </div>
    </Paper>;
}
