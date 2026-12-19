"""Retrieve selected public articles. Only parsed paragraphs leave this subprocess."""
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

from collect import FEEDS, clean, fetch

UA = 'Rocky Finance research (https://finance.imrocky.com)'
ISSUERS = {'AAPL':'Apple','MSFT':'Microsoft','META':'Meta','NVDA':'NVIDIA',
           'GOOGL':'Google','AMZN':'Amazon'}
# Fixed public partner directories, discovered links must mention the issuer.
DIRECTORIES = {
    'Micron': ('investors.micron.com', '/Sitemap.ashx', r'/news/press-release/\d{4}/[\w-]+/default\.aspx'),
    'Zipline': ('www.zipline.com', '/newsroom', r'/newsroom/[\w-]+'),
}
VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
SKIP = set('script style nav footer aside form noscript svg template button iframe'.split())


class Body(HTMLParser):
    """Use article blocks instead of grabbing navigation, metadata and embedded scripts."""
    def __init__(self, publisher):
        super().__init__()
        self.publisher = publisher
        self.stack = []
        self.parts = []
        self.rows = []

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            return
        props = dict(attrs)
        classes = (props.get('class') or '').split()
        parent, skip, block = self.stack[-1][1:] if self.stack else (False,False,False)
        skip = skip or (tag in SKIP and not (tag=='form' and self.publisher=='Micron')) or 'hidden' in props or props.get('aria-hidden')=='true'
        if self.publisher == 'Amazon':
            scope = 'ArticlePage-articleBody' in classes
            start = 'contentItem-role-text' in classes or tag in ('p','li')
        elif self.publisher == 'Apple':
            scope = tag=='article'
            start = 'pagebody-copy' in classes or tag=='p'
        elif self.publisher == 'Micron':
            scope = 'evergreen-news-body' in classes
            start = tag=='p'
        else:
            scope = tag=='main'
            start = tag=='p'
        active = scope or parent
        if active and start and not skip:
            self.flush()
            block = True
        self.stack.append((tag,active,skip,block))

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1,-1,-1):
            if self.stack[i][0] == tag:
                if self.stack[-1][3] and (i==0 or not self.stack[i-1][3]):
                    self.flush()
                del self.stack[i:]
                return

    def handle_data(self, data):
        if self.stack and self.stack[-1][1:]==(True,False,True):
            self.parts.append(data)

    def flush(self):
        s = clean(''.join(self.parts))
        self.parts.clear()
        if len(s)>=35 and s not in self.rows:
            self.rows.append(s)


def allowed_path(url, hosts):
    p = urlsplit(url)
    return (p.scheme=='https' and p.netloc in hosts and not p.query and not p.fragment
            and not re.search(r'\\|\.\.|%2f|%5c|%2e',p.path,re.I)
            and bool(re.fullmatch(r'/[a-zA-Z0-9/_%.~+-]{2,560}',p.path)))


def read_page(url, hosts):
    if not allowed_path(url, hosts):
        raise ValueError('Unapproved article URL')
    try:
        robot = RobotFileParser()
        robot.parse(fetch('https://'+urlsplit(url).netloc+'/robots.txt').decode('utf8').splitlines())
        if not robot.can_fetch(UA,url):
            raise ValueError('Robots exclusion')
    except HTTPError as err:
        if err.code!=404:
            raise
    time.sleep(.4)
    return fetch(url).decode('utf8')


def article(html, publisher, url, expected):
    if re.search(r'<meta[^>]+(?:noai|nosnippet|noarchive)',html,re.I):
        raise ValueError('Restricted document')
    published = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})',html)
    if not published or abs((date.fromisoformat(published[1])-date.fromisoformat(expected)).days)>3:
        raise ValueError('Date mismatch')
    parser = Body(publisher)
    parser.feed(html)
    parser.close()
    parser.flush()
    if len(parser.rows)<2 or not 240<=sum(map(len,parser.rows))<=90000:
        raise ValueError('Missing or oversized article')
    return dict(publisher=publisher,url=url,date=published[1],paragraphs=parser.rows)


def candidates(directory, name, issuer, title):
    host, _, path = DIRECTORIES[name]
    links = re.findall(r'(?:<loc>|href=")(?:https?://'+re.escape(host)+r')?('+path+r')(?:"|</loc>)',
                       directory,re.I|re.ASCII)
    keys = set(re.findall('[a-z]{4,}',title.lower()))-{issuer.lower(),name.lower(),'with','from','will','that','this','their'}
    ranked = []
    for link in set(links):
        words = set(re.findall('[a-z]+',link.lower()))
        overlap = len(keys & words)
        if issuer.lower() in words and name.lower() in words and overlap>=1:
            ranked.append((overlap,link))
    return ['https://'+host+link for _,link in sorted(ranked,reverse=True)[:1]]


def retrieve(row):
    issuer = ISSUERS[row['ticker']]
    day = row['at'][:10]
    try:
        main = article(read_page(row['url'],FEEDS[row['ticker']][1]),issuer,row['url'],day)
    except Exception:
        return None
    extra = []
    for name,(host,index,_) in DIRECTORIES.items():
        if not re.search(r'\b'+name+r'\b',row['title'],re.I):
            continue
        try:
            directory = read_page('https://'+host+index,[host])
            for url in candidates(directory,name,issuer,row['title']):
                doc = article(read_page(url,[host]),name,url,main['date'])
                if all(re.search(r'\b'+s+r'\b',' '.join(doc['paragraphs']),re.I) for s in [name,issuer]):
                    extra.append(doc)
        except Exception:
            continue
    return dict(id=row['id'],main=main,extra=extra)


if __name__=='__main__':
    jobs = json.load(sys.stdin)
    with ThreadPoolExecutor(max_workers=2) as pool:
        print(json.dumps([item for item in pool.map(retrieve,jobs[:4]) if item],ensure_ascii=False))
