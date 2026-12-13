// Same BM25 settings and tie-break as evals/retrieval/sec/compare.py.
const zh={'网络安全':'cybersecurity','網絡安全':'cybersecurity','风险因素':'risk factors','風險因素':'risk factors',
 '现金流':'cash flows','現金流':'cash flows','营业利润':'operating income','营收':'revenue','资产负债表':'balance sheets',
 '供应链':'supply chain','市場風險':'market risk','市场风险':'market risk','诉讼':'legal proceedings','研发':'research development',
 '财务报表':'financial statements','流动性':'liquidity','会员费':'membership fees','库存':'inventories','回购':'repurchases'};
export function rank(index,question){
 let q=question.toLowerCase();
 for(const [key,value] of Object.entries(zh))q=q.replaceAll(key,' '+value+' ');
 const terms=new Set((q.match(/[a-z]{2,}/g)||[]).filter(t=>!index.stop.includes(t)));
 const avg=index.length.reduce((a,b)=>a+b,0)/index.length.length;
 const scores=new Map();
 for(const term of terms){
   if(!Object.hasOwn(index.post,term))continue;
   const hits=index.post[term],idf=Math.log((index.length.length+1)/(hits.length+.5));
   for(const [i,count] of hits){
     scores.set(i,(scores.get(i)||0)+idf*count*2.2/(count+1.2*(.25+.75*index.length[i]/avg)));
   }
 }
 const order=[...scores.keys()].sort((a,b)=>scores.get(b)-scores.get(a)||a-b);
 return [...new Set(order.map(i=>index.items[i]))].slice(0,3);
}
