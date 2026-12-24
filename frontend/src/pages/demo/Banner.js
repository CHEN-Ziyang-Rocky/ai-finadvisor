import React,{useState} from 'react';
import {Alert,Box,Button,Stack,Typography} from '@mui/material';
import {demoToken,demoRequest,exitDemo} from '../../utils/demo';
export const DEMO_DESCRIPTION = 'Guest saves expire after 60 minutes idle, 24 hours total or a service restart. Sign in for persistent saves. The sample portfolio is precomputed. Allocation and simulation data run through 2026-09-30. Event studies show their own dates. Research only, not investment advice. Omit identifying details. Guest limits: 500 paths, 20 years, two portfolios.';
export default function DemoBanner(){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[confirmReset,setConfirmReset]=useState(false);
 if(!demoToken())return null;
 async function action(reset){setBusy(true);try{if(reset){await demoRequest('/reset');window.location.reload();}else await exitDemo();}catch{setError('Action failed. Please retry.');setBusy(false);}}
 return <><Box role="region" aria-label="Demo controls" sx={{px:{xs:1.5,md:3},py:0.75,bgcolor:'#eaf5fb',borderBottom:'1px solid #dce8ee'}}>
  <Stack direction="row" flexWrap="wrap" alignItems="center" justifyContent="space-between" gap={1}>
   <Box><Typography sx={{fontSize:12,fontWeight:600}}>Guest · Sep 2026 allocation data</Typography><Typography sx={{fontSize:11,color:'#526f7c'}}>Temporary session · No account writes</Typography></Box>
   <Stack direction="row" sx={{'& .MuiButton-root':{minWidth:0,minHeight:44,px:1,fontSize:11}}}><Button href="/">Home</Button><Button href="/login">Sign in</Button><Button disabled={busy} onClick={()=>setConfirmReset(true)}>Reset guest</Button><Button disabled={busy} onClick={()=>action(false)}>End session</Button></Stack>
  </Stack>
  {confirmReset&&<Box sx={{py:1}}><Typography variant="body2">Restore the initial fictional profile and precomputed results?</Typography><Button disabled={busy} onClick={()=>action(true)}>Confirm reset</Button><Button onClick={()=>setConfirmReset(false)}>Cancel</Button></Box>}
 </Box>{error&&<Alert severity="error">{error}</Alert>}</>;
}
