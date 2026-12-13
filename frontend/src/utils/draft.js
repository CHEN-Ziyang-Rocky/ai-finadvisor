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
