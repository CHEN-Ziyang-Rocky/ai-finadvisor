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

test('the complete method suite keeps positive sources and abstains on unrelated questions',()=>{
  let positives=0,negatives=0;
  for(const [id,questions] of Object.entries(require('../assistant/library/questions.json'))) {
    for(const prompt of questions) {
      const ids=retrieve(prompt).map(row=>row.id);
      if(id==='none') {
        assert.deepEqual(ids,[],prompt);
        negatives++;
      } else {
        assert.ok(ids.includes(id),prompt);
        positives++;
      }
    }
  }
  assert.equal(positives,45);
  assert.equal(negatives,12);
  assert.ok(retrieve('换手').some(p=>p.id==='m21'));
});

test('Magnificent Seven FY2025 filing scope preserves issuer, units and fiscal dates',()=>{
  const {createHash}=require('node:crypto');
  const companies=[
    ['亚马逊','amzn','716,924','79,975','2025-12-31'],
    ['Alphabet','googl','402,836','129,039','2025-12-31'],
    ['Meta','meta','200,966','83,276','2025-12-31'],
    ['英伟达','nvda','130,497','81,453','2025-01-26'],
    ['TSLA','tsla','94,827','4,355','2025-12-31']
  ];
  const filings={
    amzn:'1018724/000101872426000004/amzn-20251231.htm',
    googl:'1652044/000165204426000018/goog-20251231.htm',
    meta:'1326801/000162828026003942/meta-20251231.htm',
    nvda:'1045810/000104581025000023/nvda-20250126.htm',
    tsla:'1318605/000162828026003952/tsla-20251231.htm'
  };
  for(const [name,issuer,revenue,operating,end] of companies) {
    const rows=retrieve(name+' 2025 财年营收和营业利润是多少？');
    assert.equal(rows.length,2);
    for(const [metric,amount] of [['revenue',revenue],['operating',operating]]) {
      const item=rows.find(p=>p.id===issuer+'-'+metric+'-2025');
      assert.equal(item.fiscal_period_end,end);
      assert.ok(item.text.includes('USD '+amount+' million'));
      assert.equal(item.url,'https://www.sec.gov/Archives/edgar/data/'+filings[issuer]+'#:~:text='+encodeURIComponent(amount));
      assert.match(item.locator,/Item 8 · Consolidated Statements of (Income|Operations)/);
      assert.equal(createHash('sha256').update(item.text).digest('hex'),item.excerpt_sha256);
    }
  }
  assert.equal(retrieve('Compare Tesla, NVIDIA and Meta consolidated revenue for FY2025 in USD millions.').length,3);
  assert.equal(retrieve('Compare Amazon and Alphabet operating income for FY2025 in USD millions.').length,2);
  assert.equal(retrieve('GOOG FY25 operating earnings')[0].id,'googl-operating-2025');
  assert.equal(retrieve('Amazon FY2025 net sales')[0].id,'amzn-revenue-2025');
  for(const prompt of ['NVIDIA FY2025 Q3 consolidated revenue','Latest Tesla revenue','AMZN AWS revenue in 2025',
    'TSLA 2025 revenue in EUR','Alphabet FY2025 advertising revenue','NVIDIA data center revenue FY2025']) {
    assert.deepEqual(retrieve(prompt),[],prompt);
  }
});

test('additional bilingual method paraphrases and unrelated prompts are evaluated separately',async()=>{
  // Authored regression examples outside the original 57 prompts, not participant data.
  const probes=[
    ['Why would two stocks need covariance shrinkage?', 'm16'],
    ['想看一下协方差收缩的计算依据。','m16'],
    ['Please explain the costs paid on initial entry and terminal liquidation.','m22'],
    ['If I change the form, will my downloaded calculation record change?', 'm34'],
    ['How are nominal wealth and real wealth linked by the inflation rate?', 'm27'],
    ['怎么把名义金额转换成购买力？', 'm27'],
    ['Can you convert the length of a lunar cycle into minutes?',null],
    ['Find my train schedule for Portugal.',null],
    ['如何烹饪土豆汤？',null],
    ['请翻译一首关于四季的歌曲。',null],
    ['Which movies opened in 2024?',null],
    ['Provide the orbital period of Venus.',null]
  ];
  for(const [prompt,id] of probes) {
    if(id) assert.ok(retrieve(prompt).some(p=>p.id===id),prompt);
    else {
      const result=await answerDocuments({...live,question:prompt},{documentEvidence:()=>assert.fail('No model call on missing evidence')});
      assert.equal(result.status,'insufficient',prompt);
    }
  }
});
