import axios from 'axios';
import {getValidClaims} from './auth';

export const signedIn=()=>!demoToken()&&Boolean(getValidClaims(localStorage.getItem('token')));
export const demoToken=()=>sessionStorage.getItem('portfolio_demo_token');
export const randomKey=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,'0')).join('');
export async function demoRequest(path,body={}) { return axios.post('/api/demo'+path,body,{headers:{Authorization:'Bearer '+demoToken()},timeout:15000}); }
let pending;
let generation=0;
export function clearGuest(){
 generation++;
 pending=null;
 sessionStorage.removeItem('portfolio_demo_token');
 sessionStorage.removeItem('portfolio_demo_key');
}
export function ensureWorkspace(){
 if(demoToken()||signedIn())return Promise.resolve();
 if(pending)return pending;
 const current=generation;
 const key=sessionStorage.getItem('portfolio_demo_key')||randomKey();
 sessionStorage.setItem('portfolio_demo_key',key);
 pending=axios.post('/api/demo/session',{}, {headers:{'Idempotency-Key':key},timeout:15000})
   .then(({data})=>{
     if(current!==generation||signedIn())return;
     if(!data?.token)throw Error('Guest session unavailable');
     sessionStorage.setItem('portfolio_demo_token',data.token);
   }).finally(()=>{if(current===generation)pending=null;});
 return pending;
}
export async function exitDemo(){await demoRequest('/exit');clearGuest();window.location.assign('/');}
