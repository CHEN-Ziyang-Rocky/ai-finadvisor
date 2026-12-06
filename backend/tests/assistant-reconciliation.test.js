const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reconcile}=require('../scripts/reconcile-assistant-usage');
const usage_day_utc='2026-12-06', provider='deepseek',model='deepseek-flash';
const ledger={usage_day_utc,rows:[
    {provider,model,calls:1,measured_calls:1,input_tokens:'100',output_tokens:'10'},
    {provider,model,calls:2,measured_calls:2,input_tokens:'150',output_tokens:'15'}
]};
const totals={usage_day_utc,coverage:'site_only',rows:[{provider,model,input_tokens:250,output_tokens:25}]};
test('reconciliation adds route totals and identifies provider differences',()=>{
    const match=reconcile(ledger,totals).comparisons[0];
    assert.deepEqual(match.provider_minus_ledger,{input:0,output:0});
    assert.equal(match.status,'token_totals_match');
    assert.equal(reconcile(ledger,{...totals,rows:[{...totals.rows[0],input_tokens:300}]}).comparisons[0].status,'token_difference');
});
test('reconciliation preserves uncertainty from missing or shared measurements',()=>{
    assert.equal(reconcile(ledger,{...totals,coverage:'shared'}).comparisons[0].status,'scope_unconfirmed');
    assert.equal(reconcile(ledger,{...totals,rows:[]}).comparisons[0].status,'missing_report_row');
    const extra={provider,model,calls:1,measured_calls:0,input_tokens:null,output_tokens:null};
    assert.equal(reconcile({...ledger,rows:[...ledger.rows,extra]},totals).comparisons[0].status,'unmeasured_calls');
    assert.throws(()=>reconcile(ledger,{...totals,usage_day_utc:'2026-12-07'}));
});
