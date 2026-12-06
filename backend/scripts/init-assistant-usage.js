const {readFile}=require('node:fs/promises');
const path=require('node:path');
require('dotenv').config({path:path.join(__dirname,'../.env')});
const pool=require('../config/db');

async function main() {
    const schema=await readFile(path.join(__dirname,'../db/migrations/assistant-usage.sql'),'utf8');
    for(const statement of schema.split(';').map(s=>s.trim()).filter(Boolean)) {
        await pool.query(statement);
    }
    console.log('Assistant usage tables ready.');
}
main().catch(()=>{
    console.error('Assistant usage migration failed. Check the application database and its migration permissions.');
    process.exitCode=1;
}).finally(()=>pool.end());
