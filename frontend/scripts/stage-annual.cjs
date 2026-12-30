// CRA restricts imports to src. Copy only the public comparison and its audited data.
const fs=require('node:fs');
const path=require('node:path');
const dest=path.resolve(__dirname,'../src/pages/filings/generated');
fs.mkdirSync(dest,{recursive:true});
for(const file of ['annual.js','annual.json']){
  fs.copyFileSync(path.resolve(__dirname,'../../backend/assistant/library',file),path.join(dest,file));
}
// Use exactly the reviewed SEC catalog and matcher also used by the API.
const risk = path.resolve(__dirname, '../src/pages/assistant/generated');
fs.mkdirSync(risk, {recursive:true});
for (const file of ['catalog.json','denominations.json','terms.json','match.js','deliveries.json','evidence.js','subject.js','semantics.js','payouts.json','statement.js','reading.js']) {
  fs.copyFileSync(path.resolve(__dirname,'../../backend/events/risk',file),path.join(risk,file));
}
