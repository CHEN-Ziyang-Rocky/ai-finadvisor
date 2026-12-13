"""Quantized CPU inference. Run after parse_sec.py with the same work directory."""
import hashlib, json, sys, time
from pathlib import Path
import numpy as np
from tokenizers import Tokenizer
import onnxruntime as ort

class Model:
    def __init__(self,folder,rank=False):
        self.rank=rank
        directory=folder/('rank' if rank else 'e5')
        self.tokenizer=Tokenizer.from_file(str(directory/'tokenizer.json'))
        self.tokenizer.enable_padding(pad_id=0 if rank else 1,pad_token='[PAD]' if rank else '<pad>')
        self.tokenizer.enable_truncation(max_length=256)
        options=ort.SessionOptions()
        options.intra_op_num_threads=4
        self.net=ort.InferenceSession(str(directory/'model_quantized.onnx'),options,providers=['CPUExecutionProvider'])

    def encode(self,texts):
        result=[]
        for start in range(0,len(texts),8):
            batch=self.tokenizer.encode_batch(texts[start:start+8])
            mask=np.asarray([x.attention_mask for x in batch],dtype=np.int64)
            hidden=self.net.run(None,{'input_ids':np.asarray([x.ids for x in batch],dtype=np.int64),
                'attention_mask':mask,'token_type_ids':np.asarray([x.type_ids for x in batch],dtype=np.int64)})[0]
            if self.rank:
                result.extend(hidden[:,0])
            else:
                vectors=(hidden*mask[:,:,None]).sum(1)/mask.sum(1)[:,None]
                result.extend(vectors/np.linalg.norm(vectors,axis=1,keepdims=True))
        return np.asarray(result,dtype=np.float32)

def chunks(doc):
    return [(s['item'],s['title']+' — '+c) for s in doc['sections'][1:] for c in s['chunks']]

def cache(folder,doc):
    key=hashlib.sha256(json.dumps(chunks(doc)).encode()).hexdigest()
    return folder/(key+'.npy')

if __name__=='__main__':
    folder=Path(sys.argv[1])
    model=Model(folder)
    for doc in json.loads((folder/'parsed.json').read_text()):
        dest=cache(folder,doc)
        if dest.exists():
            continue
        start=time.monotonic()
        text=['passage: '+c for _,c in chunks(doc)]
        np.save(dest,model.encode(text))
        print(doc['id'],len(text),round(time.monotonic()-start,1),flush=True)
