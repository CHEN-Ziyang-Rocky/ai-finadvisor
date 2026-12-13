const test=require('node:test');
const assert=require('node:assert/strict');
const runtime=require('@langchain/langgraph');
const {buildReviewer}=require('../assistant/library/reflect');
const {answerDocuments,retrieve}=require('../assistant/library/search');
const question='苹果2026财年第三季度的收入和前三季度累计收入各是多少？';
const body={question,mode:'workflow',consent:false};
const apple=['aapl-revenue-2026-q3','aapl-revenue-2026-q3-ytd'];

test('an incomplete first pass is repaired once and only the original prompt reaches the selector',async()=>{
  const calls=[];
  const run=buildReviewer(runtime,text=>{calls.push(text);return retrieve(text);});
  const result=await run(question);
  assert.equal(calls.length,2);
  assert.equal(calls[0],question);
  assert.match(calls[1],/营收/);
  assert.deepEqual(result.candidates.map(p=>p.id).sort(),apple);
  assert.equal(result.review.initial_count,0);
  let count=0;
  const response=await answerDocuments({...body,mode:'llm',consent:true},{documentEvidence:async(q,rows)=>{
    count++;
    assert.equal(q,question);
    assert.equal(rows.length,2);
    return [apple[1]];
  }});
  assert.equal(count,1);
  assert.equal(response.status,'insufficient');
  assert.equal(response.review.outcome,'insufficient');
  assert.deepEqual(response.evidence,[]);
});

test('a retry cannot supply a different filing, tampered excerpt or partial pair',async()=>{
  const rows=retrieve('Apple FY2026 Q3 revenue, Q3 vs. YTD');
  for(const patch of [{text:'wrong'},{filing_date:'1999-01-01'},{year:2024},{issuer:'cost'},
    {url:'https://www.sec.gov/Archives/other'},{source_sha256:'changed'},null]) {
    let calls=0;
    const review=buildReviewer(runtime,()=>{
      calls++;
      return calls===1||!patch?[rows[0]]:[rows[0],{...rows[1],...patch}];
    });
    assert.deepEqual((await review(question)).candidates,[]);
    assert.equal(calls,2);
  }
});

test('parallel calls isolate retrieval state and preserve quarter, YTD and annual labels',async()=>{
  const cases=[
    ['苹果FY26Q3营收',[apple[0]]],
    ['苹果2026财年第三季度累计营收，单位百万美元',[apple[1]]],
    ['苹果 FY2026 截至第三季度的收入',[apple[1]]],
    ['好市多2026财年第三季度单季与累计会员费收入分别是多少？',
      ['cost-membership-2026-q3','cost-membership-2026-q3-ytd']],
    ['微软 FY25 营收',['msft-revenue-2025']],
    [question,apple]
  ];
  await Promise.all(cases.map(async([q,ids])=>{
    const r=await answerDocuments({...body,question:q});
    assert.deepEqual(r.evidence.map(p=>p.id),ids,q);
    assert.ok([1,2].includes(r.review.attempts));
    assert.equal(r.review.outcome,'matched');
  }));
});

test('unknown measures, currencies and conflicting durations never trigger inference',async()=>{
  for(const q of ['苹果2026财年第三季度营收和利润','苹果2026财年第三季度单季和累计收入，单位为港元',
    '苹果2026财年第三季度收入和市值','苹果2026财年的投资收入','苹果2026财年第三季度单季营收与累计营收，按12周和36周列示',
    '好市多2026财年第三季度及累计收入，同比多少？']) {
    const r=await answerDocuments({...body,question:q,mode:'llm',consent:true},
      {documentEvidence:()=>assert.fail('Unexpected model request')});
    assert.equal(r.status,'insufficient',q);
    assert.equal(r.evidence.length,0);
  }
});
