"""Section retrieval within a selected SEC primary document. Never scores financial answers."""
import json, math, re, sys, hashlib
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np
from encode import Model, cache, chunks

HERE=Path(__file__).resolve().parent
METHODS=['title','bm25','e5','hybrid','rerank']
STOP=set('the a an and in what are for is where of that can i to do at its this with which it how does on about from has by'.split())
def terms(text):
    return [w for w in re.findall('[a-z]{2,}',text.lower()) if w not in STOP]

class Index:
    def __init__(self,records):
        self.records=records
        self.post=defaultdict(list)
        self.length=[]
        for i,(_,text) in enumerate(records):
            words=terms(text)
            self.length.append(len(words))
            for w,count in Counter(words).items():
                self.post[w].append([i,count])
        self.avg=sum(self.length)/len(self.length)

    def rank(self,q):
        scores=defaultdict(float)
        for w in dict.fromkeys(terms(q)):
            matches=self.post.get(w,[])
            idf=math.log((len(self.length)+1)/(len(matches)+.5))
            for i,tf in matches:
                scores[i]+=idf*tf*2.2/(tf+1.2*(.25+.75*self.length[i]/self.avg))
        return sorted(scores,key=lambda i:(-scores[i],i))

def unique(keys):
    return list(dict.fromkeys(keys))[:3]

def metrics(rows):
    out={}
    for method in METHODS:
        ranks=[r[method].index(r['target'])+1 if r['target'] in r[method] else 0 for r in rows]
        out[method]=dict(hit1=ranks.count(1),hit3=sum(bool(v) for v in ranks),
                         mrr3=round(sum(1/v for v in ranks if v)/len(rows),4))
    return out

def search(q,records,full,matrix,dense,ranker):
    bm=full.rank(q)
    vector=dense.encode(['query: '+q])[0]
    semantic=np.argsort(-(matrix@vector),kind='stable').tolist()
    rrf=Counter()
    for order in [bm,semantic]:
        for j,i in enumerate(order[:50],1):
            rrf[i]+=1/(60+j)
    hybrid=sorted(rrf,key=lambda i:(-rrf[i],i))
    top=hybrid[:12]
    scores=ranker.encode([(q,records[i][1]) for i in top])
    ranked=[top[i] for i in np.argsort(-scores)]
    row={}
    for name,indices in zip(METHODS[1:],[bm,semantic,hybrid,ranked]):
        row[name]=unique(records[i][0] for i in indices)
    return row

def evaluate(folder):
    questions=json.loads((HERE/'questions.json').read_text())
    docs={d['id']:d for d in json.loads((folder/'parsed.json').read_text())}
    dense=Model(folder)
    ranker=Model(folder,rank=True)
    report={'questions_sha256':hashlib.sha256((HERE/'questions.json').read_bytes()).hexdigest(),
            'models':{f'{k}/{f}':hashlib.sha256((folder/k/f).read_bytes()).hexdigest()
                      for k in ('e5','rank') for f in ('model_quantized.onnx','tokenizer.json')}}
    for split,groups in questions.items():
        results=[]
        for key,qs in groups.items():
            doc=docs[key]
            records=chunks(doc)
            matrix=np.load(cache(folder,doc))
            titles=Index([(s['item'],s['title']) for s in doc['sections'][1:]])
            full=Index(records)
            for target,q in qs:
                assert target in {s['item'] for s in doc['sections'][1:]}
                heading=[titles.records[i][0] for i in titles.rank(q)]
                row={'document':key,'target':target,'query':q,'title':unique(heading)}
                row.update(search(q,records,full,matrix,dense,ranker))
                results.append(row)
        report[split]={'size':len(results),'scores':metrics(results),'results':results}
        print(split,report[split]['scores'],flush=True)
    (folder/'benchmark.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')

if __name__=='__main__':
    evaluate(Path(sys.argv[1]))
