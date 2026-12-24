// Serve the bundled anonymous research workspace. No production configuration or database.
const path=require('node:path');
const {createRequire}=require('node:module');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const express=createRequire(path.join(root,'backend/package.json'))('express');
const web=path.join(root,'frontend/build');
const python=process.argv[2] || 'python3';
const origin='http://127.0.0.1:5179';
process.env.FRONTEND_ORIGIN=origin;
process.env.PYTHON_SERVICE_URL='http://127.0.0.1:5180';
const app=express();
app.use(express.json({limit:'64kb'}));
app.use('/api/demo',require('../backend/demo/router').createDemoRouter());
// Static archive for the offline browser smoke test. Never starts the public worker.
app.get('/api/events/history',require('../backend/events').serveHistory);
app.get('/api/events',(_req,res)=>res.json({status:'unavailable',checked:null,sources:[],
  filingGuard:require('../backend/events/tracking').receipt(null,Date.now()).guard,
  events:[{id:'offline',ticker:'AAPL',kind:'sec',title:'Offline example · SEC filing archive',
    at:'2026-11-09T21:30:40Z',url:'https://www.sec.gov/edgar/browse/?CIK=320193',current:false,alert:false}]}));
app.get('/api/assets',(_req,res)=>res.json({weekly:null}));
app.use('/api',(_req,res)=>res.status(404).json({error:'Open the guest workspace. This offline server has no login or account API.'}));
app.get('/server_PK/publicKey.pem',(_req,res)=>res.status(204).end());
app.use(express.static(web));
app.get('*',(_req,res)=>res.sendFile(path.join(web,'index.html')));
const service=spawn(python,['backend/python-service/demo_research.py'],{cwd:root,
  env:{PATH:process.env.PATH,DEMO_PYTHON_PORT:'5180',PYTHONDONTWRITEBYTECODE:'1'},stdio:'inherit'});
const server=app.listen(5179,'127.0.0.1',()=>console.log('Demo only · '+origin+'/demo'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{service.kill();server.close();});
service.on('exit',code=>{server.close();if(code) process.exitCode=code;});
process.on('exit',()=>service.kill());
