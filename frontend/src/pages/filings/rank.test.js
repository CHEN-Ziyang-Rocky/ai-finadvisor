import {readFileSync} from 'fs';
import {resolve} from 'path';
import {createHash} from 'crypto';
import catalog from './catalog.json';
import {rank} from './rank';

const indices=new Map();
for(const doc of catalog){
  const raw=readFileSync(resolve(__dirname,'../../../public/sec',doc.index));
  indices.set(doc.id,JSON.parse(raw));
  test(doc.id+' has a complete directory, index and SEC links',()=>{
    expect(new URL(doc.url).origin).toBe('https://www.sec.gov');
    expect(doc.index).toContain(createHash('sha256').update(raw).digest('hex').slice(0,12));
    const index=indices.get(doc.id);
    const ids=new Set(doc.sections.map(s=>s.item));
    expect(ids.size).toBe(doc.form==='10-Q'?11:23);
    expect(doc.sections.every(s=>s.anchor&&s.title)).toBe(true);
    expect(new Set(index.items)).toEqual(ids);
    expect(index.length).toHaveLength(doc.chunks);
    expect(index.items).toHaveLength(doc.chunks);
    expect(Object.values(doc.topics).every(items=>items.length && items.every(id=>ids.has(id)))).toBe(true);
  });
}
test('browser BM25 matches all published offline rankings',()=>{
  const report=JSON.parse(readFileSync(resolve(__dirname,'../../../../docs/evals/sec-search.json')));
  const cases=[...report.development.results,...report.holdout.results];
  expect(cases).toHaveLength(40);
  for(const row of cases)expect(rank(indices.get(row.document),row.query)).toEqual(row.bm25);
});
test('known Chinese aliases, no match and prototype names',()=>{
  const index=indices.get(catalog[0].id);
  expect(rank(index,'网络安全')).toEqual(rank(index,'cybersecurity'));
  expect(rank(index,'阿布拉卡达布拉')).toEqual([]);
  expect(rank(index,'__proto__')).toEqual([]);
});
