const test=require('node:test'),assert=require('node:assert/strict');
const {model,wages,payment}=require('../guide-models');
const fs=require('node:fs'),path=require('node:path'),dir=path.join(__dirname,'..');
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.005,actual+' vs '+expected);
test('all interactive guides and both tools have local controls and a downloadable result',()=>{
  let count=0;
  for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.html'))){
    const html=fs.readFileSync(path.join(dir,f),'utf8');
    if(!html.includes('data-guide="'))continue;
    count++;
    for(const s of ['guide-models.js','guide-ui.js','finance.js','guide.css','Download comparison','<output'])assert.ok(html.includes(s),f+' lacks '+s);
    assert.equal((html.match(/id="try-it"/g)||[]).length,1);
  }
  assert.equal(count,16);
});
test('2026 state comparisons reproduce published annual net pay, including state payroll costs',()=>{
  for(const [code,net] of Object.entries({WA:77792.84,CA:72969.14,IL:74374.79,TN:79180,MA:74040,NH:79180,NY:73877.14,FL:79180,OR:71328.37}))
    near(wages(100000,'single',code).net,net);
});
test('state budgets account for salary, both housing costs and travel costs',()=>{
  for(const states of ['CA-WA','IL-TN','MA-NH','NY-FL','OR-WA']){
    for(const status of ['single','marriedJointly','headOfHousehold','marriedSeparately']){
      const r=model('move',{amount:100000,offer:100000,status,states,home1:1000,home2:1250,travel1:50,travel2:100});
      near(r.rows.at(-1)[3],r.rows[5][3]/12-300);
    }
  }
});
test('zero-interest amortization and early repayment',()=>{
  near(payment(1200,0,12),100);
  const r=model('schedule',{amount:1200,rate:0,months:12,more:100});
  assert.equal(r.rows.length,6);near(r.rows.at(-1)[4],0);
  assert.throws(()=>model('card',{amount:12000,rate:12,due:100,more:20,months:12}));
});
test('card example pays balance exactly and reaches goal earlier',()=>{
 const r=model('card',{amount:15000,rate:22.99,due:300,more:100,months:36});
 near(r.rows.reduce((a,row)=>a+row[3],0),15000);
 near(r.rows[0][2],287.375);assert.ok(r.rows.at(-1)[1]<=400);
});
test('APR uses proceeds and consolidation includes upfront cost',()=>{
 const x={amount:20000,months:60,rate:6,fee:500};
 assert.match(model('apr',x).summary,/7.06%/);
 assert.throws(()=>model('apr',{...x,fee:20000}));
 assert.match(model('combine',{...x,newRate:6,term:60}).summary,/Extra cost .500/);
});
test('annual growth and renewal accept zero rates',()=>{
 near(model('grow',{amount:100,deposit:10,years:2,rate:0}).rows.at(-1)[3],340);
 near(model('rates',{amount:120000,years:10,rate:0,next:4}).rows[0][1],1000);
});
test('federal tax options replace deductions and preserve bracket boundaries',()=>{
 const x={amount:100000,status:'single'};
 const a=model('itemize',{...x,item:18000});
 near(a.rows[0][2]-a.rows[1][2],418);
 near(model('brackets',x).rows.reduce((n,r)=>n+r[2],0),13170);
 near(model('raise',{...x,raise:0,checks:26}).rows[3][1],79180);
});
test('savings plan accommodates a delayed start, reserves and annual step-ups',()=>{
 const x={amount:1200,current:0,rate:0,years:2,skip:2,cost:100,reserve:3,extra:500,inflation:2,step:10};
 const r=model('save',x);near(r.rows[1][1],0);near(r.rows[2][1],89.69);near(r.rows[12][1],98.66);
 near(r.rows.at(-1)[2],2080.82);assert.throws(()=>model('save',{...x,skip:24}));
});
test('odd BOGO basket includes free item in per-unit cost and pre-tax cashback',()=>{
 const r=model('discount',{amount:100,units:3,count:3,other:150,first:20,second:10,region:'13',bogo:1,coupon:4,rebate:10});
 near(r.rows[0][1],158.2);near(r.rows[0][2],144.2);near(r.rows[0][3],144.2/3);
});
test('six published studies and CSVs stay synchronized',()=>{
 require('node:child_process').execFileSync(process.execPath,['build-examples.js','--check'],{cwd:dir});
});

test('2026 eligible cash gifts can flip the modeled deduction choice',()=>{
 const x={amount:100000,status:'single',item:16500};
 const old=model('itemize',x);
 assert.equal(old.rows[0][2]-old.rows[1][2],88);
 assert.match(old.summary,/Itemizing costs less/);
 const next=model('itemize',{...x,cashGift:1000});
 assert.deepEqual(next.rows,[['Standard + eligible cash gifts',17100,12950],['Itemized',16500,13082]]);
 assert.match(next.summary,/\$132\.00/);
 assert.match(next.summary,/standard deduction option costs less/);
 assert.deepEqual(model('itemize',{...x,cashGift:1500}).rows,next.rows);
 assert.equal(model('itemize',{...x,status:'marriedJointly',cashGift:5000}).rows[0][1],34200);
 assert.equal(model('itemize',{...x,status:'headOfHousehold',cashGift:5000}).rows[0][1],25150);
 assert.equal(model('itemize',{...x,status:'marriedSeparately',cashGift:5000}).rows[0][1],17100);
 assert.match(model('itemize',{...x,status:'marriedSeparately'}).summary,/Both spouses must use the same deduction method/);
});
test('separate filer whose spouse itemizes gets no unavailable deduction option',()=>{
 const x={amount:100000,status:'marriedSeparatelySpouseItemizes',item:16500,cashGift:1000};
 const r=model('itemize',x);
 assert.deepEqual(r.rows,[['Itemized only',16500,13082]]);
 assert.match(r.summary,/Standard deduction unavailable/);
 assert.match(r.summary,/non-itemizer gift deduction does not apply/);
 assert.equal(model('itemize',{...x,item:0}).rows[0][2],16712);
 assert.equal(model('itemize',{...x,amount:1000,item:1600}).rows[0][2],0);
 for(const bad of [{cashGift:-1},{item:NaN},{amount:Infinity},{status:'unknown'}])assert.throws(()=>model('itemize',{...x,...bad}));
});
test('itemizing article exposes eligibility, gift input, source and limitations',()=>{
 const html=fs.readFileSync(path.join(dir,'blog-standard-deduction-vs-itemizing.html'),'utf8');
 assert.match(html,/data-key="cashGift"/);
 assert.match(html,/value="marriedSeparatelySpouseItemizes"/);
 assert.match(html,/https:\/\/www\.irs\.gov\/taxtopics\/tc501/);
 assert.match(html,/https:\/\/www\.irs\.gov\/taxtopics\/tc506/);
 assert.match(html,/Excludes state taxes, payroll taxes, AMT/);
});

test('mortgage stress test distinguishes a re-amortized payment from fixed-payment interest allocation',()=>{
  const x={amount:300000,years:20,rate:4,next:6};
  const r=model('rates',x);
  assert.deepEqual(r.rows,[['4.00%',1812.74,0,991.77,820.97],['6.00%',2136.57,323.83,1481.59,331.15],['7.00%',2307.93,495.19,1725.01,87.73],['8.00%',2485.07,672.33,1967.46,-154.72]]);
  assert.match(r.summary,/\$331\.15 reduces principal/);
  assert.match(model('rates',{...x,next:8}).summary,/Interest shortfall \$154\.72/);
  for(const row of r.rows)near(row[3]+row[4],1812.74);
  const zero=model('rates',{amount:120000,years:10,rate:0,next:0});
  assert.deepEqual(zero.rows[0],['0.00%',1000,0,0,1000]);
  assert.ok(model('rates',{...x,next:2}).rows[1][4]>r.rows[0][4]);
  const threshold=200*(Math.pow(1+1812.74/300000,6)-1);
  assert.match(model('rates',{...x,next:threshold}).summary,/covers interest only/);
});
