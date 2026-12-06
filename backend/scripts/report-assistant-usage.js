const path=require('node:path');
const day=process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ||
    !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day) {
    console.error('Provide a valid UTC date as YYYY-MM-DD.');
    process.exitCode=1;
} else {
    require('dotenv').config({path:path.join(__dirname,'../.env')});
    const pool=require('../config/db');
    pool.execute(
        `SELECT provider,model,route,outcome,COUNT(*) AS calls,
         COUNT(CASE WHEN prompt_tokens IS NOT NULL AND completion_tokens IS NOT NULL THEN 1 END) AS measured_calls,
         SUM(prompt_tokens) AS input_tokens,
         SUM(completion_tokens) AS output_tokens, SUM(cached_prompt_tokens) AS cached_input_tokens
         FROM assistant_model_calls WHERE usage_day=?
         GROUP BY provider,model,route,outcome ORDER BY provider,model,route,outcome`,[day]
    ).then(([rows])=>console.log(JSON.stringify({usage_day_utc:day,rows},null,2)))
        .catch(()=>{console.error('Could not read assistant usage totals.');process.exitCode=1;})
        .finally(()=>pool.end());
}
