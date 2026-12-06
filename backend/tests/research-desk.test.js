const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reviewQuestions}=require('../../tools/research-desk/review.cjs');

const known='Apple FY2026 revenue in USD millions';
const unknown='Tesla FY2030 revenue';

test('research desk runs local lookup without a model and returns locatable evidence',async()=>{
    const result=await reviewQuestions([known,unknown],{getProvider:()=>assert.fail('Local workflow called model')});
    assert.deepEqual(result.rows.map(row=>row.status),['matches','insufficient']);
    assert.equal(result.rows[0].evidence[0].id,'aapl-revenue-2026');
    assert.equal(result.totals.requests,0);
});

test('research desk records costs and labels fallback, preserving insufficient evidence',async()=>{
    let calls=0;
    const result=await reviewQuestions([known,unknown],{
        live:true,getProvider:()=>{
            const usage={requests:0,input_tokens:0,output_tokens:0};
            const documentEvidence=async()=>{
                calls++;
                usage.requests++;
                usage.input_tokens=17;
                throw Object.assign(Error('simulated provider error'),{status:502});
            };
            return {model:'fixture',usage,documentEvidence};
        }
    });
    assert.deepEqual(result.rows.map(row=>[row.status,row.fallback]),[['matches','model_failed'],['insufficient',undefined]]);
    assert.equal(result.totals.requests,1);
    assert.equal(result.totals.input_tokens,17);
    assert.equal(calls,1);
    await assert.rejects(reviewQuestions([known,''],{live:true,getProvider:()=>assert.fail('Used invalid input')}));
});

test('research desk labels model-confirmed selection and accounts for tokens',async()=>{
    const result=await reviewQuestions([known],{
        live:true,getProvider:()=>({
            model:'fixture',usage:{requests:1,input_tokens:19,output_tokens:8},
            documentEvidence:async()=>['aapl-revenue-2026']
        })
    });
    assert.equal(result.rows[0].status,'supported');
    assert.deepEqual(result.totals,{requests:1,input_tokens:19,output_tokens:8});
});
