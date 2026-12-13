// Evidence is the draft. No generated number or private report enters this graph.
const {createHash}=require('node:crypto');
const {hasIssuer}=require('./filing-scope');

const quarter=/(?:第?[一二三四1-4]\s*(?:财季|財季|季度?)|\bq\s*[1-4]\b)/iu;
const cumulative=/累计|累計|年初至今|迄今|\bytd\b|(?:截至|截止|前)\s*第?[一二三四1-4]\s*(?:财季|財季|季度?)/iu;
const unsupported=/市值|股价|股價|资产|資產|負債|负债|股息|分红|分紅|成本|净额|淨額|市盈率|净赚|淨賺|分部|非营业|非營業|分项|分項|产品|產品|手机|手機|服务|服務|利息|海外|国内|國內|中国|中國|地区|地區|零售|电商|電商|硬件|軟件|软件|訂閱|订阅|渠道|不含|不计|不計|剔除|(?:亿|億|千|万|萬)美元|现金流|現金流|净利|淨利|毛利|利潤率|利润率|每股|税前|稅前|同比|环比|環比|预估|預估|展望|历年|曆年|自然年|公历|公曆|上一年|今年|上个|上個|明年|上半年|下半年|最近|最新|上季|上一季|上一财季|上一財季|上年同期|不要|排除|不需要/u;

function planFor(question) {
  const q=question.normalize('NFKC');
  if (!/\p{Script=Han}/u.test(q) || !hasIssuer(q)) return null;
  // Retain qualifiers. In particular, never drop an unsupported segment or currency
  // to make a company-wide revenue row fit a narrower request.
  if (unsupported.test(q.replace(/百[万萬]美元/gu,'')) ||
      /利润|利潤|盈利|赚|賺/u.test(q.replace(/(?:营业|營業|经营|經營)(?:利润|利潤)/gu,''))) return {blocked:true};
  let query=q.replace(/(FY\s*['’]?\d{2,4})\s*(Q[1-4])/giu,'$1 $2').replace(/前([一二三四1-4])[个個]季度/gu,'前$1季度')
    .replace(/(?:年初至今|迄今)/gu,'累计').replace(/截止/gu,'截至');
  const ytd=cumulative.test(query);
  const hasQuarter=quarter.test(query);
  // "Through Q3" alone means cumulative. A separate quarter plus a cumulative
  // clause, or an explicit single-period marker, asks for both.
  const separate=query.replace(/(?:截至|前)\s*第?[一二三四1-4]\s*(?:财季|財季|季度?)/gu,'');
  const both=ytd && (/[单單](?:个|個)?(?:财季|財季|季度?)|当季|當季/u.test(query) ||
    (quarter.test(separate) && /(?:与|與|和|及|对比|對比|、|,|vs\.?|跟|还有|還有|以及)\s*(?:(?:本|当|當)?[财財]年)?(?:截至|前|累计|累計|ytd)|(?:累计|累計|ytd).{0,12}(?:和|与|與|及|、|对比|對比|vs\.?)\s*(?:第?[一二三四1-4]季|q[1-4])/iu.test(query)));
  // Preserve membership fees and existing labels. Bare 收入 is only consolidated
  // revenue in an explicit company/period context, never an arbitrary suffix.
  const remaining=query.replace(/(?:会员费|會員費|营业|營業|销售|銷售)收入/gu,'');
  if (/收入/u.test(remaining)) {
    if (/(?:其他|其它|非营业|非營業|递延|遞延|投资|投資|净|淨|主营|主營|iPhone|Mac|iPad|iCloud|Azure|AWS|AI)\s*的?\s*收入/iu.test(remaining)) return {blocked:true};
    query=query.replace(/(?:会员费|會員費|营业|營業|销售|銷售)收入|(?:总|總)?收入/gu,
      (word,index,str)=>{
        if(!['收入','总收入','總收入'].includes(word)) return word;
        const prefix=str.slice(0,index).trimEnd();
        return !prefix || /(?:年|季度?|财季|財季|[单單]季|累计|累計|的|[、,]|和|及|与|與|\d|\bytd)$/iu.test(prefix) ? '营收' : word;
      });
    if(/收入/u.test(query.replace(/(?:会员费|會員費|营业|營業|销售|銷售)收入/gu,''))) return {blocked:true};
  }
  // Reuse the existing paired-period grammar. Never invent a missing quarter,
  // fiscal year, or a duration (a Costco quarter can differ from an Apple quarter).
  if (both) query+=' quarter vs. YTD';
  return {query,both,ytd,hasQuarter,relabelled:remaining.includes('收入')};
}

function validRow(row) {
  return row.issuer && row.locator && /^https:\/\/www\.sec\.gov\/Archives\//u.test(row.url) &&
    createHash('sha256').update(row.text).digest('hex')===row.excerpt_sha256;
}

function sameFiling(a,b) {
  return ['issuer','metric','year','quarter','fiscal_period_end','filing_date'].every(k=>a[k] && a[k]===b[k])
    && a.url.split('#')[0]===b.url.split('#')[0] && a.source_sha256===b.source_sha256;
}

function grade({plan,rows,retried,question}) {
  if (!plan) return 'finish';
  if (plan.blocked) return 'abstain';
  if (rows.some(row=>!validRow(row))) return 'abstain';
  const complete=plan.both ? rows.length===2 && ['quarter','ytd'].every(kind=>rows.some(p=>p.period_kind===kind))
    && sameFiling(rows[0],rows[1])
    : rows.length>0 && rows.every(row=>plan.ytd ? row.period_kind==='ytd'
      : !plan.hasQuarter || row.period_kind==='quarter');
  if (!retried && plan.query!==question && (!complete || plan.relabelled)) return 'rewrite';
  return complete?'finish':'abstain';
}

function buildReviewer({StateGraph,Annotation,START,END},retrieve) {
  const state=Annotation.Root(Object.fromEntries(
    ['question','query','rows','plan','decision','retried','initialCount'].map(k=>[k,Annotation()])));
  const graph=new StateGraph(state)
    .addNode('retrieve',s=>{
      const rows=retrieve(s.query);
      return s.retried?{rows}:{rows,initialCount:rows.length};
    })
    .addNode('reflect',s=>({decision:grade(s)}))
    .addNode('rewrite',s=>({query:s.plan.query,retried:true}))
    .addEdge(START,'retrieve').addEdge('retrieve','reflect')
    .addConditionalEdges('reflect',s=>s.decision,{rewrite:'rewrite',finish:END,abstain:END})
    .addEdge('rewrite','retrieve').compile();
  return async question=>{
    const plan=planFor(question);
    if(!plan) return {candidates:retrieve(question)};
    const s=await graph.invoke({question,query:question,plan,retried:false},{recursionLimit:7});
    const candidates=s.decision==='finish'?s.rows:[];
    return {candidates,review:{attempts:s.retried?2:1,rewritten:s.retried,initial_count:s.initialCount,
      requested:plan.blocked?'unsupported':plan.both?'quarter_and_ytd':plan.ytd?'ytd':'filing',
      outcome:candidates.length?'matched':'insufficient'}};
  };
}
module.exports={buildReviewer};
