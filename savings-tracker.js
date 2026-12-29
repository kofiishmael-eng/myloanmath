// A saved plan is a snapshot. Editing the calculator never revises past deposits.
(function(){
'use strict';
const key='myloanmath_savings_goal';
const finite=n=>Number.isFinite(n)&&n>=0;
function snapshot(model,inputs,start=new Date()){
  if(!finite(inputs.current)||!(inputs.years>0&&inputs.years<=60))throw Error('Check the term and starting amount.');
  const {rows}=model('save',inputs);
  const balances=[inputs.current,...rows.map(row=>row[2])];
  if(!rows.length||!balances.every(finite))throw Error('Check the deposit amounts.');
  return {version:2,startDate:start.toISOString(),balances};
}
function snapshotFlat(F,inputs,start=new Date()){
  const plan=F.requiredMonthlyContribution({targetAmount:inputs.amount,currentSavings:inputs.current,
    annualRatePercent:inputs.rate,years:inputs.years});
  return {version:2,startDate:start.toISOString(),balances:[inputs.current,...plan.rows.map(row=>row[2])]};
}
function progress(plan,now=new Date()){
  const start=new Date(plan.startDate);
  if(!Number.isFinite(start.getTime()))throw Error('Invalid start date.');
  const lastDay=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
  let months=(now.getFullYear()-start.getFullYear())*12+now.getMonth()-start.getMonth();
  if(now.getDate()<Math.min(start.getDate(),lastDay))months--;
  months=Math.max(0,months);
  if(plan.version===2){
    if(!Array.isArray(plan.balances)||plan.balances.length<2||plan.balances.length>721||!plan.balances.every(finite))throw Error('Invalid schedule.');
    const term=plan.balances.length-1;
    months=Math.min(months,term);
    return {months,term,expected:plan.balances[months],end:plan.balances[term]};
  }
  // Legacy records have only the original flat deposit and no end date.
  if(plan.version!=null||![plan.currentSavings,plan.rate,plan.monthlyContribution].every(finite))throw Error('Invalid previous plan.');
  let expected=plan.currentSavings;
  for(let i=0;i<months;i++)expected=expected*(1+plan.rate/1200)+plan.monthlyContribution;
  if(!finite(expected))throw Error('Invalid previous balance.');
  return {months,expected};
}
if(typeof module!=='undefined'&&module.exports){module.exports={snapshot,snapshotFlat,progress};return;}
const el=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const actual=el('actualSaved'),message=el('trackingMessage'),result=el('trackingResult');
const save=el('savePlanBtn'),clear=el('clearPlanBtn'),stats=el('trackingStats');
let view;
function compare(){
  result.textContent='';
  if(!view||!actual.value.trim())return;
  const balance=window.FinanceTools.readInput(actual);
  if(!finite(balance)){result.textContent='Enter a nonnegative balance.';return;}
  const cents=Math.round(balance*100)-Math.round(view.expected*100);
  result.textContent=cents===0?'Your balance matches the saved plan.':
    fmt(Math.abs(cents)/100)+(cents>0?' above':' below')+' the saved projection.';
}
function render(){
  view=null;
  stats.replaceChildren();
  message.textContent=result.textContent='';
  let raw;
  try{raw=localStorage.getItem(key);}
  catch{message.textContent='Browser storage is unavailable. Download the CSV to keep your plan.';save.disabled=true;return;}
  el('trackingSetup').hidden=raw!==null;
  el('trackingActive').hidden=raw===null;
  if(raw===null)return;
  try{
    const plan=JSON.parse(raw);
    view=progress(plan);
    const details=[['Plan started',new Date(plan.startDate).toLocaleDateString()],
      ['Months completed',view.term?view.months+' / '+view.term:view.months],
      ['Expected balance',fmt(view.expected)]];
    if(view.term)details.push(['Projected final balance',fmt(view.end)]);
    for(const [name,value] of details){
      const box=document.createElement('div');box.className='stat';
      for(const [type,text] of [['label',name],['value',value]]){
        const line=document.createElement('div');line.className='stat-'+type;line.textContent=text;box.append(line);
      }
      stats.append(box);
    }
    message.textContent=!view.term?'Earlier saved plan. It uses a fixed deposit and has no stored deadline.':
      view.months===view.term?'The saved term has ended. Comparing with the final projection.':'Comparing with the saved schedule. Editing fields above does not change it.';
    actual.disabled=false;compare();
  }catch{actual.disabled=true;message.textContent='Could not read the saved plan. It has been kept on this device.';}
}
save.addEventListener('click',()=>{
  const guide=document.querySelector('[data-guide="save"]');
  if((guide&&guide.querySelector('button').disabled)||el('goalOutput').classList.contains('error')){
    message.textContent='Correct the calculator and payday planner inputs before saving.';return;
  }
  const x={};
  for(const [name,id] of Object.entries({amount:'goalTarget',current:'goalCurrent',rate:'goalRate',years:'goalYears'}))
    x[name]=window.FinanceTools.readInput(el(id));
  for(const f of document.querySelectorAll('[data-guide="save"] [data-key]'))x[f.dataset.key]=f.valueAsNumber;
  let plan;
  try{plan=guide?snapshot(window.guideModel,x):snapshotFlat(window.FinanceTools,x);}
  catch{message.textContent='Check the planner inputs before saving.';return;}
  try{
    if(localStorage.getItem(key)!==null){render();return;}
    localStorage.setItem(key,JSON.stringify(plan));
  }catch{message.textContent='Could not save in this browser. Download the CSV instead.';return;}
  render();
});
clear.addEventListener('click',()=>{
  try{localStorage.removeItem(key);}catch{message.textContent='Could not clear the saved plan.';return;}
  actual.value='';render();
});
actual.addEventListener('input',compare);
window.addEventListener('storage',event=>{if(event.key===key||event.key===null)render();});
window.addEventListener('pageshow',render);
render();
})();
