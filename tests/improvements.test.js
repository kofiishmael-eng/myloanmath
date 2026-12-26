const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('../finance');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file),'utf8');
const example = {price:30000,trade:5000,down:3000,taxRate:10,fees:0,payoff:0,months:50,rate:0};

test('tax is unaffected by cash down and honors the selected trade-in basis', () => {
  const first = F.vehicleLoan(example);
  assert.equal(first.tax,2500);
  assert.equal(first.principal,24500);
  assert.equal(first.loan.monthlyPayment,490);
  assert.equal(F.vehicleLoan({...example,down:0}).tax,2500);
  assert.equal(F.vehicleLoan({...example,fullPrice:true}).loan.monthlyPayment,500);
});
test('negative equity and financed fees carry into principal', () => {
  assert.equal(F.vehicleLoan({...example,payoff:9000,fees:500}).principal,34000);
  for(const bad of [{down:-1},{rate:NaN},{months:0.2},{fees:-1},{price:Infinity},{down:40000}])
    assert.throws(()=>F.vehicleLoan({...example,...bad}));
});
test('both vehicle tools reuse the quote for screen and export',()=>{
  for(const file of ['auto-loan-calculator.html','embed/auto-loan-calculator.html']){
    const html=read(file);
    assert.match(html,/window.vehicleQuote\(\).principal/);
    assert.match(html,/mod.vehicleLoan/);
  }
});
test('renewal uses remaining years and the selected compounding method',()=>{
  assert.equal(F.renewalPayment(192000,0,20,'semiAnnual'),800);
  const rate = Math.pow(1.025,1/6)-1;
  const payment = 192000*rate/(1-Math.pow(1+rate,-240));
  assert.equal(F.renewalPayment(192000,5,20,'semiAnnual'),Number(payment.toFixed(2)));
  assert.ok(F.renewalPayment(192000,5,20,'monthly')>payment);
  assert.throws(()=>F.renewalPayment(0,4,0,'monthly'));
});
test('no third-party tags on incoming scenario or legacy links',()=>{
  for (const [hash,search,expected] of [['#scenario=income=50000','',0],['','?income=50000',0],['','?utm_source=test',2],['','',2]]) {
    const loaded=[];
    const win={location:{hash,search,origin:'https://myloanmath.com',pathname:'/test.html'},
      URLSearchParams,document:{referrer:'https://example.org/?income=50000',createElement:()=>({}),head:{appendChild:s=>loaded.push(s.src)}}};
    win.window=win;
    vm.runInNewContext(read('scenario-tags.js'),win);
    assert.equal(loaded.length,expected);
    assert.doesNotMatch(JSON.stringify(win.dataLayer||[]),/50000/);
  }
});
test('scenario pages keep Google tags behind the gate and inline scripts parse',()=>{
  for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.html'))){
    const s=read(file);
    if(s.includes('shareState.js')){
      assert.match(s,/src="scenario-tags.js\?v=/,file);
      assert.doesNotMatch(s,/<script[^>]+src="https:\/\/(www.googletagmanager|pagead2)/,file);
    }
    for(const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
      if(m[1].includes('application/ld+json'))JSON.parse(m[2]);
      else if(!m[1].includes('src='))new vm.Script(m[2],{filename:file});
    }
  }
});
test('no broken page links on sitemap pages and no duplicate ids',()=>{
  for(const [,p] of read('sitemap.xml').matchAll(/<loc>https:\/\/myloanmath.com\/([^<]*)<\/loc>/g)){
    const html=read(p||'index.html');
    const ids=[...html.matchAll(/\sid="([\w-]+)"/g)].map(x=>x[1]);
    assert.equal(ids.length,new Set(ids).size,p);
    for(const [,href] of html.matchAll(/<a\b[^>]*href="\/?([\w-]+\.html)[?#"]/gi))
      assert.ok(fs.existsSync(path.join(root,href)),p+' links to '+href);
  }
});
test('editing values leaves the URL alone and sharing needs confirmation',()=>{
  let click, confirmed=false, copied='';
  const input={tagName:'INPUT',value:'52000',getAttribute:()=> 'text'};
  const button={textContent:'Share',addEventListener:(name,fn)=>{click=fn;}};
  const document={getElementById:id=>id==='btn'?button:input};
  const location={origin:'https://myloanmath.com',pathname:'/demo.html',search:'',hash:''};
  const window={location,history:{replaceState:()=>assert.fail('unrequested change')},
    confirm:()=>confirmed,setTimeout:()=>{},navigator:{clipboard:{writeText:s=>{copied=s;return Promise.resolve();}}}};
  vm.runInNewContext(read('shareState.js'),{window,document});
  window.ShareState.init({fields:{income:'income'},buttonId:'btn'});
  input.value='75000';
  click();
  assert.equal(copied,'');
  confirmed=true;
  click();
  assert.equal(copied,'https://myloanmath.com/demo.html?shared=1#scenario=income=75000');
});
test('renewal guide and downloadable examples agree with the payment engine',()=>{
  const guide=read('blog-fixed-vs-floating-interest-rates.html');
  const rows=read('renewal-comparison.csv').trim().split(/\r?\n/).slice(1);
  assert.equal(rows.length,6);
  for(const row of rows){
    const [balance,...values]=row.split(',').map(Number);
    for(const rate of [3,4,5,6]){
      const payment=F.renewalPayment(balance,rate,20,'semiAnnual');
      assert.equal(values[rate-3],payment);
      assert.ok(guide.includes('$'+payment.toLocaleString('en-CA',{minimumFractionDigits:2})));
    }
    assert.equal(values[4],Number((values[3]-values[1]).toFixed(2)));
  }
});
test('Canadian tax charts reuse the displayed calculation',()=>{
  for(const name of ['canada-tax-calculator.html','embed/canada-tax-calculator.html']){
    const s=read(name);
    assert.equal(s.match(/\.calculateFederalIncomeTaxCRA\(/g).length,1);
    assert.equal(s.match(/\.calculateCPPEI\(/g).length,1);
    assert.ok(s.includes("value:cppEiAmount"));
    assert.ok(s.includes("value:r.netTax"));
  }
});
test('each illustrated guide renders the same chart identified in its article metadata',()=>{
  const guides=fs.readdirSync(root).filter(f=>/^blog-.*\.html$/.test(f));
  assert.ok(guides.length>=18);
  for(const f of guides){
    const s=read(f);
    const chart=s.match(/<img[^>]+src="(assets\/guides\/[^"]+.svg)" alt="([^"]+)"/);
    if(!chart) continue;
    const schema=[...s.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m=>JSON.parse(m[1])).find(o=>o['@type']==='Article');
    assert.equal(schema.image,'https://myloanmath.com/'+chart[1]);
    assert.ok(read(chart[1]).includes('<title>'+chart[2]+'</title>'),f);
  }
});
