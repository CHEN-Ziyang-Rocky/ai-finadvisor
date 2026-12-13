"""Validate source, model, full-text and ranking artifacts from the repository root."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

from compare import Index, METHODS, metrics, cache, chunks

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def read(path):
    return json.loads(path.read_text())

def verify(folder):
    reference=read(Path('docs/evals/sec-search.json'))
    questions=Path(__file__).with_name('questions.json')
    assert digest(questions)==reference['questions_sha256']
    for path,sha in reference['models'].items():
        assert digest(folder/path)==sha, path
    docs=read(folder/'parsed.json')
    catalog=read(Path('frontend/src/pages/filings/catalog.json'))
    assert len(docs)==len(catalog)==10
    items={}
    for doc,public in zip(docs,catalog,strict=True):
        assert doc['sha256']==public['sha256']==digest(folder/'raw'/doc['url'].split('/')[-1])
        assert doc['url']==public['url'] and doc['id']==public['id']
        assert doc['sections'][0]['item']=='cover'
        assert all(s['chunks'] and all(0<len(c.split())<=110 for c in s['chunks']) for s in doc['sections'][1:])
        assert [{k:s[k] for k in ('item','title','anchor')} for s in doc['sections'][1:]]==public['sections']
        items[doc['id']]={s['item'] for s in public['sections']}
        records=chunks(doc)
        vectors=np.load(cache(folder,doc))
        assert vectors.shape==(len(records),384) and np.allclose(np.linalg.norm(vectors,axis=1),1)
        browser=read(Path('frontend/public/sec')/public['index'])
        indexed=Index(records)
        assert indexed.length==browser['length'] and indexed.post==browser['post']
        assert browser['items']==[key for key,_ in records]
    seen=set()
    for name,groups in read(questions).items():
        assert seen.isdisjoint(groups)
        seen.update(groups)
        result=reference[name]
        rows=result['results']
        assert [(r['document'],r['target'],r['query']) for r in rows]==[
            (doc,key,q) for doc,qs in groups.items() for key,q in qs]
        assert len(rows)==result['size'] and metrics(rows)==result['scores']
        for row in rows:
            allowed=items[row['document']]
            assert row['target'] in allowed
            for method in METHODS:
                assert len(set(row[method]))==len(row[method])<=3 and set(row[method])<=allowed
    assert seen==set(items)
    assert read(folder/'benchmark.json')==reference
    print('Verified inputs, normalized vectors, index parity and 40 graded queries.')

if __name__=='__main__':
    verify(Path(sys.argv[1]))
