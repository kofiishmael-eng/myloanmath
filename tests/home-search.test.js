const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {normalise,search}=require('../home');
const root=path.join(__dirname,'..');
const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
const html=home.match(/<div id="toolGrid"[\s\S]*?<\/section>/)[0];
const entries=[...html.matchAll(/<a href="([^"]+)"(?: data-search="([^"]+)")?>([^<]+)<\/a><\/li>/g)].map(m=>({href:m[1],keywords:m[2]||'',title:m[3]}));
const find=q=>search(entries,q).map(e=>e.href);
test('home directory retains all 50 calculator and converter links, without duplicates',()=>{
  const names=entries.filter(e=>/calculator\.html$|converter\.html$|(?:numbers-to-words|words-to-numbers|currency-to-words)\.html$/.test(e.href)&&!e.href.startsWith('which-'));
  assert.equal(names.length,50);
  assert.equal(new Set(names.map(e=>e.href)).size,50);
  for(const e of entries)assert.ok(fs.existsSync(path.join(root,e.href)),e.href);
});
test('multiword search ranks natural queries and Canadian/US aliases',()=>{
  for(const [query,expected] of [
    ['car payments','auto-loan-calculator.html'],['Canadian tax','canada-tax-calculator.html'],
    ['US income tax','tax-calculator.html'],['TFSA RRSP','tfsa-vs-rrsp-calculator.html'],
    ['401k','401k-calculator.html'],['credit card debt','debt-payoff-calculator.html'],
    ['mortgage affordability','canada-mortgage-affordability-calculator.html'],
    ['savings goal','savings-goal-calculator.html'],['percentage','percentage-calculator.html'],
  ])assert.equal(find(query)[0],expected,query);
  assert.deepEqual(find('car payments'),['auto-loan-calculator.html']);
  assert.deepEqual(find('xyzabc nonsense'),[]);
  assert.deepEqual(find(''),[]);
  assert.equal(normalise(' Québec  '),'quebec');
});
test('menu remains native and keyboard-operable, including desktop',()=>{
  const css=fs.readFileSync(path.join(root,'style.css'),'utf8');
  assert.doesNotMatch(css,/\.nav-disclosure\s*>\s*summary\s*\{\s*display\s*:\s*none/);
  assert.match(css,/\.nav-disclosure\[open\]\s*>\s*\.links/);
  assert.match(home,/<details class="nav-disclosure">\s*<summary/);
});
