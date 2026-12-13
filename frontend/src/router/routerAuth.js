import React,{useEffect,useState} from 'react';
import {demoToken,ensureWorkspace,signedIn} from '../utils/demo';

// Only the existing public research routes use this boundary. Account APIs
// continue to verify credentials and anonymous requests use /api/demo only.
export const RouterAuth=({children})=>{
 const [state,setState]=useState(()=>demoToken()||signedIn()?'ready':'loading');
 useEffect(()=>{
   if(state!=='loading')return;
   let active=true;
   ensureWorkspace().then(()=>{if(active)setState('ready');},()=>{if(active)setState('error');});
   return ()=>{active=false;};
 },[state]);
 if(state==='loading')return <p role="status">Opening your workspace…</p>;
 if(state==='error')return <div role="alert">Could not open a guest workspace. <button onClick={()=>setState('loading')}>Retry</button> · <a href="/">Home</a> · <a href="/login">Sign in</a></div>;
 return children;
};
