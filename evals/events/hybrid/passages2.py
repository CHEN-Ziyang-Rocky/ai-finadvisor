"""Rebuild the second study. Never count in-text item citations as new headings."""
import argparse
import json
import re
from pathlib import Path
from replicate import filing_index, links, prior, reserved
from passages import source, normalized, fingerprint

CAPTIONS = {
    '1.01': r'entry (?:in\s*to|in) (?:an? )?material (?:definitive )?agreement',
    '2.02': r'results? of operations?|financial results?',
    '5.02': r'departure|resignation|election|appointment|compensatory|changes? (?:in|to)',
    '7.01': r'regulation (?:of )?f\.?\s*d|reg(?:ulation)?\.? fd|regulation fair disclosure',
    '8.01': r'other (?:events?|items?|information)',
    '9.01': r'financial statements?|exhibits?',
}
HEADING = re.compile(
    r"(?i)(?<![\w.])(?:(?:i\s*t\s*e\s*m\s*)?([125789]\s*\.\s*0\s*[12])"
    r"(?!\d)[.:\s–—\-]*|\bsignatures?\b)"
)


def pair(raw, item_list):
    wanted = sorted(set(item_list.split(',')) - {'9.01'})
    if len(wanted) != 2 or not set(wanted) <= set(CAPTIONS):
        raise ValueError('Unexpected section request')
    text = normalized(raw)
    marks = []
    for m in HEADING.finditer(text):
        tag = re.sub(r'\s', '', m[1] or '')
        prefix = text[max(0, m.start()-32):m.start()].rstrip(' “"\'')
        if tag and re.search(r'\b(?:see|in|under|of|to|from|this|above in|described in)$', prefix, re.I):
            continue
        if tag and (tag not in CAPTIONS or not re.match(CAPTIONS[tag], text[m.end():m.end()+70], re.I)):
            continue
        marks.append((tag, m.start(), m.end()))
    blocks = {}
    for i, (tag, start, end) in enumerate(marks):
        if tag not in wanted:
            continue
        rest = text[end:marks[i+1][1] if i+1 < len(marks) else len(text)]
        if len(rest.split()) >= 6 and len(rest) > len(blocks.get(tag, '')):
            blocks[tag] = rest
    if set(blocks) != set(wanted):
        return ''
    return ' '.join(' '.join(('Item '+t+' '+blocks[t]).split()[:84]) for t in wanted)


def collect(cache, online=False):
    for r, q, panel in reserved():
        if panel != 'scope':
            out = source(cache, r, q, panel, online)
        else:
            key = r['id']
            url, idx = ['https://www.sec.gov'+u for u in links(r)]
            company = filing_index(r, prior.cached(cache/(key+'.index.html'), idx, online))
            raw = prior.cached(cache/(key+'.html'), url, online)
            if not 500 <= len(raw) <= 8_000_000 or b'<html' not in raw[:3000].lower():
                raise ValueError('Invalid filing body')
            meta = dict(id=key, company=company, panel=panel, filed=r['filed'], kind=r['kind'],
                        url=url, index=idx, bodySha256=prior.body_hash(raw))
            text = pair(raw, r['items'])
            if text and len(text) <= 5000:
                meta.update(words=len(text.split()), excerptSha256=fingerprint(text), fallback=False)
            else:
                text = ''
                meta.update(unavailable='Unavailable section')
            out = {'source': meta, 'text': text}
        out['source']['code'] = fingerprint('focused-reading-v2|'+r['id'])[:12]
        yield out


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('cache', type=Path)
    p.add_argument('--online', action='store_true')
    opts = p.parse_args()
    print(json.dumps(sorted(collect(opts.cache, opts.online), key=lambda r: r['source']['code'])))
