from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'backend/events'))
from articles import article, candidates, allowed_path

class PublicArticleTests(unittest.TestCase):
    def test_extract_visible_paragraphs_and_check_publication_day(self):
        text = 'The supplier and the manufacturer announced an agreement to expand deliveries starting early next year subject to regulatory approval. '
        page = ('<script>{"datePublished":"2026-12-18"}</script><nav><p>'+text+'</p></nav>'
                '<main><p>'+text+'</p><script>not evidence</script><p>Another detail. '+text+'</p></main>')
        parse = lambda s: article(s,'Zipline','https://www.zipline.com/newsroom/example','2026-12-18')
        obj = parse(page)
        self.assertEqual(obj['paragraphs'],[text.strip(),'Another detail. '+text.strip()])
        for bad in [page.replace('12-18','10-18'),page.replace('main','aside'),'<meta name="robots" content="noarchive">'+page]:
            with self.assertRaises(ValueError):
                parse(bad)

    def test_fixed_directory_and_domain(self):
        paths = '<a href="/newsroom/zipline-amazon-drone-delivery"></a><a href="https://example.org/newsroom/zipline-amazon-drone"></a>'
        self.assertEqual(candidates(paths,'Zipline','Amazon','Amazon and Zipline drone deal'),
                         ['https://www.zipline.com/newsroom/zipline-amazon-drone-delivery'])
        for url in ['https://www.zipline.com.evil.org/newsroom/test','https://www.zipline.com/../file',
                    'https://www.zipline.com/a%2fb','http://www.zipline.com/newsroom/index']:
            self.assertFalse(allowed_path(url,['www.zipline.com']))
