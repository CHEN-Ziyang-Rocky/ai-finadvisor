const {readFileSync}=require('node:fs');

function count(value) {
    if(typeof value==='string' && /^\d+$/.test(value)) value=Number(value);
    if(!Number.isSafeInteger(value) || value<0) throw Error('Invalid usage count.');
    return value;
}
function isUtcDay(day) {
    return /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && Number.isFinite(Date.parse(day))
        && new Date(day).toISOString().slice(0,10)===day;
}
function key(row) {
    if(!/^[\w.-]{1,100}$/.test(row.provider??'') || !/^[\w.-]{1,100}$/.test(row.model??'')) {
        throw Error('Invalid provider or model.');
    }
    return row.provider+'/'+row.model;
}
function reconcile(local,billing) {
    if(!isUtcDay(local.usage_day_utc) || local.usage_day_utc!==billing.usage_day_utc
        || !Array.isArray(local.rows) || !Array.isArray(billing.rows)) {
        throw Error('Provide reports for the same UTC date.');
    }
    if(!['site_only','shared','unknown'].includes(billing.coverage)) throw Error('Declare the billing report coverage.');
    const totals=new Map();
    for(const row of local.rows) {
        const name=key(row);
        const total=totals.get(name)??{reserved:0,measured:0,input:0,output:0};
        total.reserved+=count(row.calls);
        total.measured+=count(row.measured_calls);
        total.input+=count(row.input_tokens??0);
        total.output+=count(row.output_tokens??0);
        if(total.measured>total.reserved) throw Error('Measured calls exceed reservations.');
        totals.set(name,total);
    }
    const external=new Map();
    for(const row of billing.rows) {
        const name=key(row);
        if(external.has(name)) throw Error('Combine duplicate provider totals first.');
        external.set(name,{input:count(row.input_tokens),output:count(row.output_tokens)});
    }
    const comparisons=[...new Set([...totals.keys(),...external.keys()])].sort().map(model=>{
        const ledger=totals.get(model),provider=external.get(model);
        const diff=ledger&&provider?{input:provider.input-ledger.input,output:provider.output-ledger.output}:null;
        let status='missing_report_row';
        if(diff) {
            if(billing.coverage!=='site_only') status='scope_unconfirmed';
            else if(ledger.measured!==ledger.reserved) status='unmeasured_calls';
            else status=diff.input===0&&diff.output===0?'token_totals_match':'token_difference';
        }
        return {model,ledger:ledger??null,provider:provider??null,provider_minus_ledger:diff,status};
    });
    return {usage_day_utc:local.usage_day_utc,coverage:billing.coverage,comparisons};
}
if(require.main===module) {
    try {
        const files=process.argv.slice(2);
        if(files.length!==2) throw Error('Provide the ledger report and provider total files.');
        const [local,provider]=files.map(file=>JSON.parse(readFileSync(file,'utf8')));
        console.log(JSON.stringify(reconcile(local,provider),null,2));
    } catch(error) {
        console.error(error.code?'Could not read a report file.':error.message);
        process.exitCode=1;
    }
}
module.exports={reconcile};
