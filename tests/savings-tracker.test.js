const {test}=require('node:test');
const assert=require('node:assert/strict');
const {snapshot,progress}=require('../savings-tracker');
const {model}=require('../guide-models');
const start=new Date(2026,0,31,12);
const inputs={amount:1200,current:0,years:1,rate:0,extra:0,cost:0,reserve:0,skip:2,step:0,inflation:0};
test('two delayed deposits match the planner instead of the base monthly result',()=>{
 const saved=JSON.parse(JSON.stringify(snapshot(model,inputs,start)));
 assert.deepEqual(saved.balances.slice(0,4),[0,0,0,120]);
 assert.equal(progress(saved,new Date(2026,3,30)).expected,120);
 assert.deepEqual(progress(saved,new Date(2028,0,1)),{months:12,term:12,expected:1200,end:1200});
});
test('saved projection follows the displayed schedule through step-ups and inflation',()=>{
 const x={...inputs,current:50,extra:400,cost:200,reserve:3,step:8,inflation:3,years:2,rate:5};
 const saved=snapshot(model,x,start);
 assert.equal(saved.balances[0],50);
 assert.deepEqual(saved.balances.slice(1),model('save',x).rows.map(row=>row[2]));
 assert.ok(saved.balances[24]>=Math.round(2200*1.03**2*100)/100);
 assert.ok(saved.balances[24]-2200*1.03**2<.30);
});
test('full calendar months work across short months and leap years',()=>{
 const p=snapshot(model,inputs,start);
 for(const [m,d,n] of [[1,1,0],[1,27,0],[1,28,1],[2,30,1],[2,31,2]])
   assert.equal(progress(p,new Date(2026,m,d)).months,n);
 const leap=snapshot(model,inputs,new Date(2028,0,31));
 assert.equal(progress(leap,new Date(2028,1,28)).months,0);
 assert.equal(progress(leap,new Date(2028,1,29)).months,1);
});
test('previous fixed plans remain readable without assuming a deadline',()=>{
 const p={startDate:start.toISOString(),monthlyContribution:50,currentSavings:100,rate:12};
 assert.equal(progress(p,new Date(2026,1,28)).expected,151);
 assert.equal(progress(p,new Date(2026,2,31)).expected,202.51);
 assert.throws(()=>progress({...p,version:2,balances:[0,'bad']}));
 assert.throws(()=>snapshot(model,{...inputs,skip:12}));
});
