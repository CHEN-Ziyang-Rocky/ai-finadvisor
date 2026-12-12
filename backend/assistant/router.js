const express=require('express');
const {validateDocument, answerDocuments}=require('./library/search');
const axios=require('axios');
const {runAgent,validateAgent}=require('./agent');
const {runAssistant,validate,skills,fail}=require('./service');
const {createProvider,status}=require('./provider');
// Burst and concurrency limits remain local. Daily model calls are reserved in MySQL.
const buckets=new Map();let active=0;
function cleanTransport(body){
 const copy={...body};for(const key of ['encryptedMessage','iv','authTag','SessionKeyId','clientPublicKey','_security','user_id'])delete copy[key];return copy;
}
function createAssistantRouter({getContext,upstream=axios,isDemo=false,providerFactory=createProvider,usageLedger}={}){
 const router=express.Router();
 router.get('/capabilities',(req,res)=>{res.set('Cache-Control','no-store');res.json({skills,workflow_available:true,...(isDemo?{live_enabled:false,provider:null,model:null}:status()),note:'Workflow uses local tools. Live model mode requires operator configuration and per-request consent. This endpoint exposes no credentials.'});});
 router.post(['/run','/documents','/agent'],async(req,res)=>{
  let occupied=false;
  try{
   const documents=req.path==='/documents';
   const agent=req.path==='/agent';
   const body=(agent?validateAgent:documents?validateDocument:validate)(isDemo?req.body:cleanTransport(req.body));
   if(isDemo&&body.mode==='llm')throw fail('Live model calls are disabled for anonymous demo sessions.',403);
   const context=await getContext(req,documents,body.saved_receipt),now=Date.now(),key=(isDemo?'demo:':'user:')+context.owner;
   if(!agent && body.saved_receipt && context.report?.calculation?.calculation_id!==body.saved_receipt)throw fail('This calculation is unavailable in this workspace. Select a saved report.',404);
   for(const [k,v] of buckets)if(now-v[v.length-1]>=60000)buckets.delete(k);
   const hits=(buckets.get(key)||[]).filter(t=>now-t<60000);
   if(hits.length>=4||active>=2||buckets.size>=2000)throw fail('Research assistant is busy or the request limit was reached. Retry in a minute.',429);
   hits.push(now);buckets.set(key,hits);
   let provider=null;
   if(body.mode==='llm'){
    if(!usageLedger)throw fail('Model usage recording is unavailable. Use local workflow.',503);
    provider=providerFactory({recordCall:(metadata,send)=>usageLedger.recordCall(
      {...metadata,account:context.owner,route:req.path.slice(1)},send
    )});
    if(!provider)throw fail('Live model is not configured. Use workflow mode.',503);
   }
   active++;occupied=true;
   const calculate=async(name,payload)=>{
    const routes=isDemo?{allocate:'/demo/allocate',simulator:'/demo/simulator'}:{allocate:'/allocate',simulator:'/api/simulator'};
    if(!routes[name])throw fail('Unknown numerical tool.');
    const reply=await upstream.post(`${process.env.PYTHON_SERVICE_URL||'http://127.0.0.1:5002'}${routes[name]}`,payload,{timeout:45000,maxContentLength:4*1024*1024});return reply.data;
   };
   const options={body,provider,calculate,readReport:()=>context.report,assertActive:context.assertActive};
   const result=documents ? await answerDocuments(body,provider) : agent ? await runAgent(options) : await runAssistant(options);
   if(context.assertActive)context.assertActive();
   res.set('Cache-Control','no-store');res.json(result);
  }catch(error){res.status(error.status||503).json({error:error.status?error.message:'Calculation service unavailable. No verified answer was published.'});}
  finally{if(occupied)active--;}
 });
 return router;
}
module.exports={createAssistantRouter,cleanTransport};
