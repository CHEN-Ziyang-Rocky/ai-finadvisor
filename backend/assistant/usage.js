const {randomUUID}=require('node:crypto');
const {fail}=require('./service');

const tokens=value=>Number.isSafeInteger(value) && value>=0 && value<=4294967295 ? value : null;

function admissionError(message,status) {
    return Object.assign(fail(message,status),{usageAdmission:true});
}

function createUsageLedger(pool,{siteLimit=40,accountLimit=8}={}) {
    async function reserve({account,route,provider,model}) {
        let connection;
        try {
            connection=await pool.getConnection();
            await connection.beginTransaction();
            const [[{day}]]=await connection.query("SELECT DATE_FORMAT(UTC_DATE(),'%Y-%m-%d') AS day");
            // Serialize admissions for this UTC day across all Express processes.
            await connection.execute('INSERT INTO assistant_usage_days (usage_day) VALUES (?) ON DUPLICATE KEY UPDATE usage_day=usage_day',[day]);
            const [used]=await connection.execute(
                'SELECT account_id FROM assistant_model_calls WHERE usage_day=? FOR UPDATE',[day]
            );
            if(used.filter(row=>row.account_id===account).length>=accountLimit) {
                throw admissionError('Your daily model call allowance has been reached. Use local workflow or retry after 00:00 UTC.',429);
            }
            if(used.length>=siteLimit) {
                throw admissionError('The site daily model call allowance has been reached. Use local workflow or retry after 00:00 UTC.',429);
            }
            const id=randomUUID();
            await connection.execute('INSERT INTO assistant_model_calls (id,usage_day,account_id,route,provider,model) VALUES (?,?,?,?,?,?)',
                [id,day,account,route,provider,model]);
            await connection.commit();
            return id;
        } catch(error) {
            if(connection) await connection.rollback().catch(()=>{});
            if(error.usageAdmission) throw error;
            throw admissionError('Model usage recording is temporarily unavailable. Use local workflow.',503);
        } finally {
            connection?.release();
        }
    }

    async function finish(id,response,error) {
        const data=response?.data;
        const usage=data?.usage;
        const responseId=typeof data?.id==='string' && /^[\w.-]{1,160}$/.test(data.id) ? data.id : null;
        const httpStatus=response?.status ?? error?.response?.status;
        const status=Number.isInteger(httpStatus) && httpStatus>=100 && httpStatus<=599 ? httpStatus : null;
        try {
            await pool.execute(
                'UPDATE assistant_model_calls SET outcome=?, provider_response_id=?, provider_http_status=?, prompt_tokens=?, completion_tokens=?, cached_prompt_tokens=?, finished_at=CURRENT_TIMESTAMP(3) WHERE id=? AND outcome=\'pending\'',
                [response?'received':'unknown',responseId,status,tokens(usage?.prompt_tokens),tokens(usage?.completion_tokens),
                    tokens(usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens),id]
            );
        } catch {
            // Reservation is durable. A write failure leaves the outcome pending for reconciliation.
        }
    }

    return {async today(account){
        const [rows]=await pool.execute(
            'SELECT provider,model,outcome,prompt_tokens,completion_tokens,cached_prompt_tokens FROM assistant_model_calls WHERE usage_day=UTC_DATE() AND account_id=?',[account]);
        return require('./observability').summarize(rows);
    },async recordCall(context,send) {
        const id=await reserve(context);
        let response,error;
        try {
            response=await send();
            return response;
        } catch(failure) {
            error=failure;
            throw failure;
        } finally {
            await finish(id,response,error);
        }
    }};
}
module.exports={createUsageLedger};
