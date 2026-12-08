const {test}=require('node:test');
const assert=require('node:assert/strict');
const {retrieve,answerDocuments,validateDocument}=require('../assistant/library/search');
const question='How is real wealth calculated from nominal wealth?';
const live={mode:'llm',consent:true,question};
test('document inputs require consent and exclude client-supplied evidence and identity',()=>{
  for(const change of [{consent:false},{question:' '},{evidence:[]},{userId:12}]) {
    assert.throws(()=>validateDocument({...live,...change}));
  }
});
test('retrieval returns locatable, versioned evidence and labelled local matches',async()=>{
  const r=await answerDocuments({...live,mode:'workflow'},null);
  assert.equal(r.status,'matches');
  assert.ok(r.evidence.some(p=>p.id==='m27' && p.url.endsWith('#L27') && p.sha256.length===64));
});
test('unanswerable requests skip inference; model may abstain even with candidate passages',async()=>{
  assert.equal((await answerDocuments({...live,question:'企鹅栖息地'},{})).status,'insufficient');
  assert.equal((await answerDocuments(live,{documentEvidence:async()=>[]})).status,'insufficient');
});
test('model may only select citations actually retrieved for this question',async()=>{
  for(const ids of [['made-up'],['m27','m27'],{}]) {
    await assert.rejects(answerDocuments(live,{documentEvidence:async()=>ids}),{status:502});
  }
  assert.deepEqual((await answerDocuments(live,{documentEvidence:async()=>['m27']})).evidence,[retrieve(question).find(p=>p.id==='m27')]);
});
test('annual filing queries bind the issuer, fiscal year, metric and USD unit',()=>{
  const [row,...others]=retrieve('苹果 2025 财年的营收是多少？');
  assert.equal(others.length,0);
  assert.equal(row.id,'aapl-revenue-2025');
  assert.match(row.text,/USD 416,161 million/);
  assert.match(row.locator,/FY2025/);
  assert.equal(row.version,'FY2026');
});
test('out-of-scope fiscal periods and financial measures abstain before paid inference',async()=>{
  for (const question of ['Microsoft Q2 sales in 2026','Apple operating profit for 2015','微软2025年的利润率','Alphabet revenue in 2026']) {
    const result=await answerDocuments({...live,question},{documentEvidence:()=>assert.fail('Model call on empty evidence')});
    assert.equal(result.status,'insufficient');
  }
});

test('the filing library requires every requested row for a dated comparison',async()=>{
  const body={...live,question:'Compare Apple and Microsoft FY2026 consolidated revenue.'};
  const ids=['aapl-revenue-2026','msft-revenue-2026'];
  const partial=await answerDocuments(body,{documentEvidence:async()=>ids.slice(0,1)});
  assert.equal(partial.status,'insufficient');
  assert.deepEqual(partial.evidence,[]);
  const complete=await answerDocuments(body,{documentEvidence:async()=>ids});
  assert.equal(complete.status,'supported');
  assert.deepEqual(complete.evidence.map(row=>row.id),ids);
});

test('fixed filing evaluation covers currency mismatches, comparisons and fiscal periods',()=>{
  const cases=require('../../evals/retrieval/citation-cases.json');
  for (const {id,question,required} of cases) {
    const rows=retrieve(question);
    assert.deepEqual(rows.map(r=>r.id).sort(),[...required].sort(),id);
    assert.ok(rows.every(r=>r.url.startsWith('https://www.sec.gov/') && r.locator && r.excerpt_sha256.length===64),id);
  }
});

test('Costco annual evidence preserves measure, form and fiscal year',()=>{
  const cases=require('../../evals/retrieval/costco-cases.json');
  for(const item of cases){
    const rows=retrieve(item.question);
    assert.deepEqual(rows.map(row=>row.id).sort(),[...item.required].sort(),item.id);
    for(const row of rows.filter(row=>row.issuer==='cost')){
      assert.match(row.locator,/p\. 37/);
      assert.equal(row.filing_date,'2026-10-07');
      assert.equal(require('node:crypto').createHash('sha256').update(row.text).digest('hex'),row.excerpt_sha256);
      assert.match(row.fiscal_period_end,new RegExp('^'+row.year+'-'));
    }
  }
  const netSales=retrieve('Costco FY2026 sales in USD millions');
  assert.equal(netSales[0].id,'cost-net-sales-2026');
  assert.equal(retrieve('Costco FY2026 revenue in billions of dollars').length,0);
});

test('missing or duplicate filing dimensions cannot masquerade as a complete comparison',()=>{
  const rows=require('../assistant/library/filings.json');
  const {eligiblePassages}=require('../assistant/library/filing-scope');
  const query='Compare Apple and Costco FY2026 consolidated revenue.';
  const incomplete=rows.filter(row=>row.id!=='cost-revenue-2026');
  assert.deepEqual(eligiblePassages(query,incomplete),[]);
  const duplicate=rows.find(row=>row.id==='cost-revenue-2026');
  assert.deepEqual(eligiblePassages(query,[...rows,{...duplicate,id:'duplicate'}]),[]);
});

test('Costco quarterly matches preserve the duration and citation for both reporting periods',()=>{
  const cases=require('../../evals/retrieval/quarterly-cases.json');
  const {createHash}=require('node:crypto');
  for(const {id,question,required} of cases){
    const rows=retrieve(question);
    assert.deepEqual(rows.map(row=>row.id).sort(),[...required].sort(),id);
    for(const row of rows.filter(row=>row.quarter)){
      assert.equal(row.quarter,3);
      assert.equal(row.weeks,row.period_kind==='ytd'?36:12);
      assert.equal(row.filing_date,'2026-06-03');
      assert.match(row.locator,/p\. 3/);
      assert.match(row.url,/^https:\/\/www\.sec\.gov\/.*cost-20260510\.htm#:~:text=/);
      assert.equal(createHash('sha256').update(row.text).digest('hex'),row.excerpt_sha256);
    }
  }
  for(const question of ['Costco FY2026 revenue through the third quarter','好市多 2026 财年截至第三季度的营收']){
    assert.deepEqual(retrieve(question).map(row=>row.id),['cost-revenue-2026-q3-ytd']);
  }
});

test('a partial citation cannot answer a quarter versus year-to-date comparison',async()=>{
  const body={...live,question:'Costco FY2026 total revenue, Q3 vs. YTD'};
  const candidates=retrieve(body.question);
  assert.deepEqual(candidates.map(row=>row.id).sort(),['cost-revenue-2026-q3','cost-revenue-2026-q3-ytd']);
  const result=await answerDocuments(body,{documentEvidence:async()=>['cost-revenue-2026-q3']});
  assert.equal(result.status,'insufficient');
  assert.deepEqual(result.evidence,[]);
});

test('Apple quarterly retrieval uses the requested interval and leaves mismatched comparisons empty',()=>{
  const cases=require('../../evals/retrieval/apple-quarterly-cases.json');
  for(const {id,question,required} of cases) {
    assert.deepEqual(retrieve(question).map(row=>row.id).sort(),[...required].sort(),id);
  }
  const apple=retrieve('Apple FY2026 Q3 net sales, Q3 vs. YTD');
  assert.deepEqual(apple.map(row=>row.weeks).sort((a,b)=>a-b),[13,39]);
  assert.ok(apple.every(row=>row.fiscal_period_end==='2026-06-27'));
  assert.deepEqual(retrieve('Compare Apple and Costco FY2026 Q3 total revenue.'),[]);
});
