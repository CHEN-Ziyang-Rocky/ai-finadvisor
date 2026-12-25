// Public history only. Run with --live to read the deployed edition.
// No sign-in, private browser context, external documents or model requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { receipt } = require('../../backend/events/tracking');
const live = process.argv[2] === '--live';
const origin = live ? 'https://finance.imrocky.com' : 'http://127.0.0.1:5179';
const widths = [320, 390, 768, 1024, 1440];
async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const errors = [],
      posts = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.method() === 'POST') posts.push(new URL(r.url()).pathname);
    });
    page.setDefaultTimeout(10000);
    const response = await page.request.get(origin + '/api/events/history');
    assert.equal(response.status(), 200);
    const actual = await response.json();
    const expected = receipt(null, Date.now());
    const rows = new Map(expected.records.map((r) => [r.id, r]));
    if (live) assert.equal(actual.status, 'ready', 'Check SEC coverage before reviewing later versions');
    const card = page.getByRole('article', { name: 'Filing details' });
    const seen = new Set();
    async function verifyLinks(row, notice, parent) {
      await card.getByText(row.id, { exact: true }).waitFor();
      await card.getByText(row.file, { exact: true }).waitFor();
      const urls = await card.locator('a').evaluateAll((anchors) => anchors.map((a) => a.href));
      for (const href of [notice.url, parent.url]) {
        assert(urls.includes(href), row.id + ' missing source ' + href);
        seen.add(href);
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), row.id);
    }
    for (const [i, reviewed] of expected.links.entries()) {
      const entry = actual.links.find((x) => x.id === reviewed.id);
      // Fail for a new hold. An operator checks the changed source before
      // updating this frozen reference, never by an automatic approval.
      assert(entry?.verified, reviewed.id + ' now requires investigation');
      assert.deepEqual(entry.targets, [...reviewed.targets]);
      const notice = rows.get(reviewed.id),
        parent = rows.get(reviewed.targets[0]);
      assert(notice.file && notice.file === parent.file && notice.ticker === parent.ticker);
      assert(Date.parse(parent.accepted) < Date.parse(notice.accepted));
      await page.setViewportSize({ width: widths[i % widths.length], height: 1000 });
      await page.goto(origin + '/events#history/' + notice.id);
      await verifyLinks(notice, notice, parent);
      await card.getByText(reviewed.note, { exact: true }).waitFor();
      if (reviewed.kind === 'withdrawal') await card.getByText(/final disposition is unconfirmed/).waitFor();
      await card.locator('a[href="#history/' + parent.id + '"]').click();
      await verifyLinks(parent, notice, parent);
      await card.locator('a[href="#history/' + notice.id + '"]').click();
      await card.getByText(notice.id, { exact: true }).waitFor();
    }
    assert.equal(expected.links.length, 20);
    assert.equal(seen.size, 40);
    assert.deepEqual(posts, []);
    assert.deepEqual(errors, []);
    console.log(
      'Verified ' +
        expected.links.length +
        ' round trips and ' +
        seen.size +
        ' SEC links on ' +
        origin +
        ' across ' +
        widths.length +
        ' viewport widths.'
    );
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
