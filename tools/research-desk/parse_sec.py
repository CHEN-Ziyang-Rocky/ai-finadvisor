"""Extract the ten linked EDGAR primary HTML documents. Raw text stays in a local build directory."""
import hashlib, json, re, sys, time
from pathlib import Path
from urllib.request import Request, urlopen
from lxml import html, etree

ROOT=Path(__file__).resolve().parents[2]
CATALOG=ROOT/'backend/assistant/library/filings.json'
def clean(s):
    return ' '.join(s.replace('\u200b','').split())

def parse(raw, form):
    doc=html.fromstring(raw,parser=html.HTMLParser(encoding='utf-8',no_network=True))
    for node in doc.xpath('//script|//style|//noscript|//*[starts-with(name(),"ix:header") or name()="ix:hidden"]'):
        node.drop_tree()
    for node in doc.xpath('//*[@style]'):
        if re.search(r'display\s*:\s*none|visibility\s*:\s*hidden',node.get('style'),re.I):
            node.drop_tree()
    entries={}
    part='I'
    for tr in doc.xpath('//tr[.//a[starts-with(@href,"#")]]'):
        title=clean(' '.join(tr.itertext()))
        m=re.match(r'Item\s+(\d+[ABC]?)\s*[.:–\-]?\s*(.+)',title,re.I)
        if not m:
            continue
        number,label=m.groups()
        if re.match(r'^[ABC]\. ',label):
            number+=label[0]
            label=label[3:]
        if form=='10-Q' and number=='1' and entries:
            part='II'
        key=(part+'-' if form=='10-Q' else '')+number.upper()
        anchor=tr.xpath('.//a[starts-with(@href,"#")]/@href')[0][1:]
        entries[anchor]={'item':key,'title':re.sub(r'\s+\d+$','',label).strip(),'anchor':anchor,'blocks':[]}
    expected=11 if form=='10-Q' else 23
    if len(entries)!=expected or len({x['item'] for x in entries.values()})!=expected:
        raise ValueError('Unexpected table of contents')
    sections=[dict(item='cover',title='Cover and contents',anchor='',blocks=[])]
    seen=set()
    text=[]
    def flush():
        line=clean(''.join(text))
        if line:
            sections[-1]['blocks'].append(line)
        text.clear()
    # Iterate text and tails once, retaining inline XBRL facts, cell boundaries and source order.
    tables=rows=0
    for event,node in etree.iterwalk(doc.find('body'),events=('start','end')):
        tag=node.tag
        if event=='start':
            anchor=node.get('id') or node.get('name')
            if anchor in entries and anchor not in seen:
                flush()
                seen.add(anchor)
                sections.append(entries[anchor])
            if tag=='table':
                tables+=1
            if tag=='tr':
                rows+=1
                flush()
            if tag in ('p','div','br','li') and not node.xpath('ancestor::td|ancestor::th'):
                flush()
            if node.text:
                text.append(node.text)
        else:
            if tag in ('td','th'):
                text.append(' | ')
            if tag in ('tr','table','h1','h2','h3','li') or (tag in ('div','p') and not node.xpath('ancestor::td|ancestor::th')):
                flush()
            if node.tail:
                text.append(node.tail)
    flush()
    if [x['anchor'] for x in sections[1:]]!=list(entries) or any(not x['blocks'] for x in sections[1:]):
        raise ValueError('Missing, reordered or empty SEC anchor')
    for section in sections:
        chunks=[]
        words=[]
        for block in section.pop('blocks'):
            tokens=block.split()
            if words and len(words)+len(tokens)>110:
                chunks.append(' '.join(words))
                words=[]
            words.extend(tokens)
            while len(words)>=110:
                chunks.append(' '.join(words[:110]))
                words=words[110:]
        if words:
            chunks.append(' '.join(words))
        section['chunks']=chunks
    return sections,tables,rows

def main(folder,fetch):
    raw_dir=folder/'raw'
    raw_dir.mkdir(parents=True,exist_ok=True)
    filings={}
    for row in json.loads(CATALOG.read_text()):
        url=row['url'].split('#')[0]
        if not url.startswith('https://www.sec.gov/Archives/edgar/data/'):
            raise ValueError('Only reviewed SEC URLs')
        filings[url]=row
    output=[]
    for url,row in filings.items():
        path=raw_dir/url.split('/')[-1]
        if not path.exists() and fetch:
            time.sleep(1)
            with urlopen(Request(url,headers={'User-Agent':'Rocky Finance Research https://finance.imrocky.com'}),timeout=60) as r:
                path.write_bytes(r.read())
        raw=path.read_bytes()
        form='10-Q' if row.get('quarter') else '10-K'
        sections,tables,rows=parse(raw,form)
        print(path.stem,form,len(sections)-1,tables,rows,sum(len(x['chunks']) for x in sections))
        output.append(dict(id=path.stem,issuer=row['issuer'].upper(),version=row['version'],form=form,url=url,
                           sha256=hashlib.sha256(raw).hexdigest(),tables=tables,rows=rows,sections=sections))
    (folder/'parsed.json').write_text(json.dumps(output,ensure_ascii=False))

if __name__=='__main__':
    main(Path(sys.argv[1]),'--fetch' in sys.argv)
