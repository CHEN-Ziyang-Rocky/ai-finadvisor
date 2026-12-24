const {isPublicError}=require('./safety');
const {createHistory,startRun}=require('./observability');
const express=require('express');
const {validateDocument, answerDocuments}=require('./library/search');
const axios=require('axios');
const {reviewEvents,validateEventRisk}=require('./eventRisk');
const {runAgent,validateAgent}=require('./agent');
const {runAssistant,validate,skills,fail}=require('./service');
const {createProvider,status}=require('./provider');
// Burst and concurrency limits remain local. Daily model calls are reserved in MySQL.
const buckets=new Map();let active=0;
function cleanTransport(body){
 const copy={...body};for(const key of ['encryptedMessage','iv','authTag','SessionKeyId','clientPublicKey','_security','user_id'])delete copy[key];return copy;
}
function createAssistantRouter({getContext,upstream=axios,isDemo=false,providerFactory=createProvider,usageLedger}={}){
 const router=express.Router(),history=createHistory();
 router.get('/observability',async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const {owner,assertActive}=await getContext(req,true);
   if(owner==null)throw fail('Workspace unavailable.',401);
   const today=!isDemo&&usageLedger?.today ? await usageLedger.today(owner).catch(()=>null) : null;
   assertActive?.();
   res.json({runs:history.list(owner),today,guest:isDemo});
  }catch(error){res.status(error.status||503).json({error:'Run history is unavailable.'});}
 });
 router.get('/capabilities',(req,res)=>{res.set('Cache-Control','no-store');res.json({skills,workflow_available:true,...(isDemo?{live_enabled:false,provider:null,model:null}:status()),note:'Workflow uses local tools. Live model mode requires operator configuration and per-request consent. This endpoint exposes no credentials.'});});
 router.post(['/run','/documents','/agent'],async(req,res)=>{
  let occupied=false,owner;
  const monitor=startRun(req.path.split('/')[1].toLowerCase()),{mark}=monitor;
  res.set('Cache-Control','private, no-store');
  function publish(result,code){
   const telemetry=monitor.finish(result,code);
   if(owner!=null)history.add(owner,telemetry);
   res.status(code).json({...result,telemetry});
  }
  try{
   const documents=req.path==='/documents';
   const agent=req.path==='/agent';
   const events=agent&&req.body?.kind==='event_risk';
   const body=(events?validateEventRisk:agent?validateAgent:documents?validateDocument:validate)(isDemo?req.body:cleanTransport(req.body));
   if(isDemo&&body.mode==='llm')throw fail('Live model calls are disabled for anonymous demo sessions.',403);
   const context=await getContext(req,documents||events,body.saved_receipt),now=Date.now(),key=(isDemo?'demo:':'user:')+context.owner;
   owner=context.owner;
   mark('workspace');
   if(!agent && body.saved_receipt && context.report?.calculation?.calculation_id!==body.saved_receipt)throw fail('This calculation is unavailable in this workspace. Select a saved report.',404);
   for(const [k,v] of buckets)if(now-v[v.length-1]>=60000)buckets.delete(k);
   const hits=(buckets.get(key)||[]).filter(t=>now-t<60000);
   if(hits.length>=4||active>=2||buckets.size>=2000)throw fail('Research assistant is busy or the request limit was reached. Retry in a minute.',429);
   hits.push(now);buckets.set(key,hits);
   let provider=null;
   if(body.mode==='llm'){
    if(!usageLedger)throw fail('Model usage recording is unavailable. Use local workflow.',503);
    provider=providerFactory({recordCall:(metadata,send)=>usageLedger.recordCall(
      {...metadata,account:context.owner,route:req.path.slice(1)},()=>monitor.capture(metadata,send)
    )});
    if(!provider)throw fail('Live model is not configured. Use workflow mode.',503);
   }
   active++;occupied=true;
   const calculate=async(name,payload)=>{
    const routes=isDemo?{allocate:'/demo/allocate',simulator:'/demo/simulator'}:{allocate:'/allocate',simulator:'/api/simulator'};
    if(!routes[name])throw fail('Unknown numerical tool.');
    mark('calculate_start');
    const reply=await upstream.post(`${process.env.PYTHON_SERVICE_URL||'http://127.0.0.1:5002'}${routes[name]}`,payload,{timeout:45000,maxContentLength:4*1024*1024});mark('calculate_end');return reply.data;
   };
   const options={mark,body,provider,calculate,readReport:()=>context.report,assertActive:context.assertActive};
   const result=events ? await reviewEvents(options) : documents ? await answerDocuments(body,provider,mark) : agent ? await runAgent(options) : await runAssistant(options);
   if(context.assertActive)context.assertActive();
   publish(result,200);
  }catch(error){
   if(isPublicError(error))publish({error:error.message},error.status);
   else publish({error:'Calculation service unavailable. No verified answer was published.'},503);
  }
  finally{if(occupied)active--;}
 });
 return router;
}
module.exports={createAssistantRouter,cleanTransport};
