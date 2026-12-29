const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../finance');
const {model}=require('../guide-models');
const {snapshotFlat,progress}=require('../savings-tracker');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const defaults={targetAmount:1000,currentSavings:0,annualRatePercent:0,years:1};
test('quoted cent-rounded deposit reaches goal with consistent actual totals',()=>{
 const p=F.requiredMonthlyContribution(defaults);
 assert.equal(p.monthlyContribution,83.34);
 assert.equal(p.projectedBalance,1000.08);
 assert.equal(p.totalNewDeposits,1000.08);
 assert.equal(p.totalInterestEarned,0);
 assert.equal(p.rows.length,12);
 assert.equal(p.rows.at(-1)[2],p.projectedBalance);
 assert.equal(p.yearRows.at(-1).balance,p.projectedBalance);
 assert.equal(F.requiredMonthlyContribution({...defaults,targetAmount:1200}).monthlyContribution,100);
});
test('existing savings beyond target still earn projected interest',()=>{
 const p=F.requiredMonthlyContribution({...defaults,targetAmount:10000,currentSavings:20000,annualRatePercent:5});
 assert.equal(p.monthlyContribution,0);
 assert.equal(p.totalNewDeposits,0);
 assert.equal(p.totalInterestEarned,1023.24);
 assert.equal(p.projectedBalance,21023.24);
 assert.equal(p.goalAlreadyMetByGrowth,true);
});
test('whole-month horizon, tiny target and near-zero rate',()=>{
 assert.throws(()=>F.requiredMonthlyContribution({...defaults,years:.1}),/whole months/);
 for(const x of [{years:0},{years:61},{currentSavings:Infinity},{annualRatePercent:NaN},{annualRatePercent:51}])
   assert.throws(()=>F.requiredMonthlyContribution({...defaults,...x}));
 const p=F.requiredMonthlyContribution({...defaults,targetAmount:1,years:60});
 assert.equal(p.monthlyContribution,.01);assert.equal(p.projectedBalance,7.2);
 const q=F.requiredMonthlyContribution({...defaults,years:1.5,annualRatePercent:1e-12});
 assert.equal(q.months,18);assert.equal(q.yearRows.at(-1).month,18);
 assert.ok(q.projectedBalance>=1000);
});
test('forward calculation independently checks interest, deposits and minimum cent quote',()=>{
 for(const x of [
  {...defaults,targetAmount:20000,currentSavings:2000,annualRatePercent:4.5,years:5},
  {...defaults,targetAmount:50000,currentSavings:5000,annualRatePercent:4,years:5},
  {...defaults,targetAmount:12000,currentSavings:1000,annualRatePercent:.01,years:1.5},
  {...defaults,targetAmount:500000,currentSavings:0,annualRatePercent:10,years:30}
 ]){
  const result=F.requiredMonthlyContribution(x),n=Math.round(x.years*12),r=x.annualRatePercent/1200;
  const forward=payment=>{let balance=x.currentSavings;for(let i=0;i<n;i++)balance=balance*(1+r)+payment;return Math.round(balance*100)/100;};
  assert.equal(result.projectedBalance,forward(result.monthlyContribution));
  assert.ok(result.projectedBalance>=x.targetAmount);
  assert.ok(forward(result.monthlyContribution-.01)<x.targetAmount);
  assert.equal(result.projectedBalance,Math.round((result.totalContributed+result.totalInterestEarned)*100)/100);
 }
});
test('payday planner without extras uses identical base result, including every deposit',()=>{
 const p=F.requiredMonthlyContribution(defaults);
 const g=model('save',{amount:1000,current:0,years:1,rate:0,extra:0,cost:0,reserve:0,inflation:0,skip:0,step:0});
 assert.deepEqual(g.rows.map(r=>r.slice(0,3)),p.rows);
 assert.match(g.summary,/83\.34/);
 assert.match(g.summary,/1,000\.08/);
 const funded=model('save',{amount:10000,current:20000,years:1,rate:5,extra:0,cost:0,reserve:0,inflation:0,skip:0,step:0});
 assert.match(funded.summary,/Set aside \$0\.00 every two weeks or \$0\.00 weekly/);
 assert.doesNotMatch(funded.summary,/-\$0\.00/);
});
test('embedded snapshot preserves exact forward schedule and can be read by root tracker',()=>{
 const start=new Date(2026,11,29,12);
 const plan=snapshotFlat(F,{amount:1000,current:0,rate:0,years:1},start);
 assert.equal(plan.version,2);
 assert.deepEqual(progress(plan,new Date(2027,11,29,12)),{months:12,term:12,expected:1000.08,end:1000.08});
 for(const f of ['savings-goal-calculator.html','embed/savings-goal-calculator.html']){
  const h=read(f);
  assert.match(h,/savings-tracker\.js\?v=/);
  assert.match(h,/r\.totalNewDeposits/);
  assert.match(h,/r\.projectedBalance/);
  assert.match(h,/need\.yearRows/);
  assert.doesNotMatch(h,/localStorage\.setItem/);
 }
});
