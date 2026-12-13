"""Export only derived postings, topic rankings and official SEC anchors."""
from pathlib import Path
import hashlib,json,sys
import numpy as np
from compare import Index,search,STOP
from encode import Model,chunks,cache

TOPICS={
    'Risk factors':'Which risk factors could materially affect operations and financial results?',
    'Financial statements':'Where are the consolidated financial statements and accompanying notes?',
    'Management discussion':'Where does management explain the results of operations and capital resources?',
    'Market risk':'Where are quantitative and qualitative disclosures about market risk?',
    'Controls':'Where is the evaluation of disclosure controls and procedures?'
}

def publish(folder):
    target=Path('frontend/public/sec')
    target.mkdir(exist_ok=True)
    dense,ranker=Model(folder),Model(folder,rank=True)
    catalog=[]
    for doc in json.loads((folder/'parsed.json').read_text()):
        records=chunks(doc)
        full=Index(records)
        matrix=np.load(cache(folder,doc))
        topics={label:search(q,records,full,matrix,dense,ranker)['rerank'] for label,q in TOPICS.items()}
        data=dict(items=[key for key,_ in records],length=full.length,post=full.post,stop=sorted(STOP))
        blob=json.dumps(data,separators=(',',':'),sort_keys=True).encode()
        filename=doc['id']+'-'+hashlib.sha256(blob).hexdigest()[:12]+'.json'
        (target/filename).write_bytes(blob)
        sections=[{'item':s['item'],'title':s['title'],'anchor':s['anchor']} for s in doc.pop('sections')[1:]]
        catalog.append(dict(**doc,sections=sections,topics=topics,index=filename,chunks=len(records)))
    Path('frontend/src/pages/filings/catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n')
    print('Reports, items, tables, rows, indexed chunks:',len(catalog),sum(len(d['sections']) for d in catalog),
          *[sum(d[k] for d in catalog) for k in ('tables','rows','chunks')])

if __name__=='__main__':
    publish(Path(sys.argv[1]))
