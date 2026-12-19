const {readFile}=require('node:fs/promises');
const {answerDocuments,validateDocument}=require('../../backend/assistant/library/search');
const {createProvider}=require('../../backend/assistant/provider');

async function reviewQuestions(questions,{live=false,getProvider=createProvider}={}) {
    if(!Array.isArray(questions) || questions.length<1 || questions.length>25) {
        throw Error('Provide a JSON array of 1–25 public-evidence questions.');
    }
    const bodies=questions.map(question=>validateDocument({
        question,mode:live?'llm':'workflow',consent:live
    }));
    const rows=[];
    const totals={requests:0,input_tokens:0,output_tokens:0};
    for(const [index,body] of bodies.entries()) {
        const started=performance.now();
        const provider=live?getProvider():null;
        const row={row:index+1};
        let result;
        if(!live || !provider) {
            if(live) row.fallback='model_unavailable';
            result=await answerDocuments({...body,mode:'workflow'},null);
        } else {
            try {
                result=await answerDocuments(body,provider);
            } catch(error) {
                if(![429,502,503].includes(error.status)) throw error;
                row.fallback='model_failed';
                result=await answerDocuments({...body,mode:'workflow'},null);
            }
        }
        // Local result on fallback is a list of matches. The model did not validate it.
        const usage=Object.fromEntries(Object.keys(totals).map(key=>[key,provider?.usage?.[key]??0]));
        for(const key of Object.keys(totals)) totals[key]+=usage[key];
        rows.push({...row,status:result.status,evidence:result.evidence,model:result.model??null,
            ...(result.comparison?{comparison:result.comparison}:{}),
            usage,elapsed_ms:Math.round(performance.now()-started)});
    }
    return {mode:live?'llm':'workflow',totals,rows};
}

async function main(args) {
    const [file,...options]=args;
    if(!file || options.length>1 || options.some(arg=>arg!=='--live')) {
        throw Error('Usage: node tools/research-desk/review.cjs questions.json [--live]');
    }
    const input=JSON.parse(await readFile(file,'utf8'));
    const report=await reviewQuestions(input,{live:options.includes('--live')});
    console.log(JSON.stringify(report,null,2));
}
if(require.main===module) main(process.argv.slice(2)).catch(error=>{
    if(error.code) console.error('Could not open the input file.');
    else console.error('Review failed. Check the question list or the program usage.');
    process.exitCode=1;
});
module.exports={reviewQuestions};
