// Site-level indexing checks. These guard decisions that a bulk upload could
// silently undo (as the 18 Aug 2026 upload did, when every calculator at the
// site root was replaced by its noindexed embed version for four months).
// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const robots = html => ((html.match(/<meta\s+name=["']robots["']\s+content=["']([^"']+)/i) || [])[1] || '').toLowerCase();
const rootPages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const sitemapPages = [...read('sitemap.xml').matchAll(/<loc>https:\/\/myloanmath\.com\/([^<]*)<\/loc>/g)].map(m => m[1] || 'index.html');

// Unit converters are kept for visitors but deliberately kept out of Google's
// index (Dec 2026: 0 search clicks in five months; off-topic for a finance site).
const CONVERTERS = rootPages.filter(f => f.endsWith('-converter.html')).concat('unit-converters.html');

test('the 20 unit converters and their hub are noindex, follow', () => {
  assert.equal(CONVERTERS.length, 21);
  for (const f of CONVERTERS) assert.equal(robots(read(f)), 'noindex, follow', f);
});

test('every sitemap URL exists and is indexable', () => {
  assert.ok(sitemapPages.length > 40, 'sitemap looks truncated');
  for (const f of sitemapPages) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is in the sitemap but missing`);
    assert.ok(!robots(read(f)).includes('noindex'), `${f} is in the sitemap but noindex`);
  }
});

test('core calculator pages are indexable full pages, not embed copies', () => {
  const core = ['index.html', ...rootPages.filter(f => f.endsWith('-calculator.html'))];
  for (const f of core) {
    const h = read(f);
    assert.ok(!robots(h).includes('noindex'), `${f} is noindex`);
    assert.ok(/<nav\b/i.test(h), `${f} has no site navigation (looks like an embed copy)`);
    assert.ok(sitemapPages.includes(f), `${f} missing from sitemap`);
  }
});

test('embed copies stay noindex', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'embed')).filter(f => f.endsWith('.html'))) {
    assert.ok(robots(read(path.join('embed', f))).includes('noindex'), `embed/${f}`);
  }
});

test('sitemap URLs are unique and declare the same canonical URL', () => {
  assert.equal(new Set(sitemapPages).size, sitemapPages.length);
  for (const f of sitemapPages) {
    const expected = 'https://myloanmath.com/' + (f === 'index.html' ? '' : f);
    const links = read(f).match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi) || [];
    assert.equal(links.length, 1, f);
    assert.equal(links[0].match(/\bhref=["']([^"']+)/i)?.[1], expected, f);
  }
});
