import {demoToken,randomKey} from './demo';
import {getValidClaims} from './auth';
let draft;
const owner=()=>demoToken()||getValidClaims(localStorage.getItem('token'))?.id;
export function storeDraft(report){
 draft={owner:owner(),id:randomKey(),report};
 return draft.id;
}
export function readDraft(id){
 if(id && draft?.id===id && draft.owner && draft.owner===owner())return draft.report;
 return null;
}

// Keep a single, separate in-memory snapshot. Only an opaque handle enters browser history.
let exposure;
export function storeExposure({tickers,weights},label){
 exposure={id:randomKey(),owner:owner(),portfolio:{tickers:[...tickers],weights:[...weights]},label};
 return exposure.id;
}
export function readExposure(id){
 return id&&exposure?.id===id&&exposure.owner&&exposure.owner===owner()?exposure:null;
}
