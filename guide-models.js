// Educational scenarios. Rates are entered as percentages, amounts in dollars.
(function(F){
'use strict';
const money=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});
const payment=(p,r,n)=>r===0?p/n:p*(r/1200)/-Math.expm1(-n*Math.log1p(r/1200));
function wages(grossIncome,filingStatus,state){
  const fed=F.calculateFederalIncomeTax({grossIncome,filingStatus,taxYear:2026});
  const fica=F.calculateFICA(grossIncome,filingStatus,2026).totalFICA;
  const local=state?F.calculateStateTax(state,fed.taxableIncome,filingStatus,{grossIncome,federalIncomeTax:fed.totalTax,ficaPaid:fica}).stateTax:0;
  // Match the 2026 employee contributions documented in each state guide.
  const capped=Math.min(grossIncome,184500);
  const payroll=F.round2(({CA:grossIncome*.013,WA:grossIncome*.0058+capped*.0113*.7143,
    OR:capped*.006+grossIncome*.001,MA:capped*.0046,
    NY:Math.min(411.91,grossIncome*.00432)+Math.min(31.2,grossIncome*.005)})[state]||0);
  return {net:grossIncome-fed.totalTax-fica-local-payroll,fed,fica,local,payroll};
}
function amortize(p,r,due){
  if(due<=p*r/1200)throw Error('Raise the payment above first-month interest of '+money(p*r/1200)+'.');
  let rows=[],total=0;
  while(p>0.000001 && rows.length<1200){
    const interest=p*r/1200,paid=Math.min(due,p+interest);
    total+=interest;
    p=Math.max(0,p+interest-paid);
    rows.push([rows.length+1,paid,interest,paid-interest,p]);
  }
  if(p>0.000001)throw Error('Choose a payment that clears the balance within 100 years.');
  return {rows,total};
}
function model(kind,x){
  const pack=(summary,columns,rows,bar=1)=>({summary,columns,rows,bar});
  const {amount:p,rate:r,months:n,status:s}=x;
  if(kind==='discount'){
    const rate=x.region==='custom'?x.tax:Number(x.region);
    const units=x.units,paid=x.bogo?Math.ceil(units/2):units;
    const subtotal=Math.max(0,p*paid*(1-x.first/100)*(1-x.second/100)-x.coupon);
    const checkout=subtotal*(1+rate/100),net=checkout-subtotal*x.rebate/100;
    const other=x.other*(1+rate/100),diff=other/x.count-net/units;
    return pack(Math.abs(diff)<0.000001?'Equal cost per item.':(diff>0?'Deal A':'Deal B')+' saves '+money(Math.abs(diff))+' per item after rewards.',
      ['Deal','At checkout','After rewards','Per item'],[['A',checkout,net,net/units],['B',other,other,other/x.count]],3);
  }
  if(kind==='save'){
    if(![p,x.current,r,x.years,x.extra,x.cost,x.reserve,x.inflation,x.step,x.skip].every(Number.isFinite)||p<=0||x.extra<0||x.cost<0||x.reserve<0||x.inflation<0||x.inflation>20)throw Error('Check your goal and planner inputs.');
    const target=F.round2((p+x.extra+x.cost*x.reserve)*Math.pow(1+x.inflation/100,x.years));
    const args={targetAmount:target,currentSavings:x.current,annualRatePercent:r,years:x.years,annualDepositIncreasePercent:x.step};
    const base=F.savingsDepositSchedule(args),plan=F.savingsDepositSchedule({...args,skipMonths:x.skip});
    const due=plan.monthlyContribution;
    const rows=plan.rows.map(row=>[...row,Math.min(100,100*row[2]/target).toFixed(1)+'%']);
    const perPay=periods=>Math.max(0,Math.ceil(due*1200/periods-1e-8))/100;
    return pack('Target '+money(target)+'. Starting monthly budget '+money(due)+' ('+money(base.monthlyContribution)+' without skipped months). Set aside '+money(perPay(26))+' every two weeks or '+money(perPay(52))+' weekly. Projected balance '+money(plan.projectedBalance)+'.',['Month','Deposit','Balance','Progress'],rows,2);
  }
  if(kind==='move'){
    const [a,b]=x.states.split('-'),one=wages(p,s,a),two=wages(x.offer,s,b);
    const cost1=x.home1+x.travel1,cost2=x.home2+x.travel2;
    const left=one.net/12-cost1,right=two.net/12-cost2;
    let lo=0,hi=2000000;
    const budget=salary=>wages(salary,s,b).net/12-cost2;
    const outside=budget(hi)<left;
    for(let i=0;i<40;i++){const mid=(lo+hi)/2;if(budget(mid)<left)lo=mid;else hi=mid;}
    const row=(label,u,v)=>[label,u,v,v-u];
    return pack(b+' leaves '+money(Math.abs(right-left))+(right>=left?' more':' less')+' each month. '+(outside?'Matching salary exceeds the model range.':'Approximate matching salary in '+b+': '+money(Math.ceil(hi<0.001?0:hi))+'.'),
      ['Measure',a,b,'Change'],[row('Gross / year',p,x.offer),row('Federal tax',one.fed.totalTax,two.fed.totalTax),row('State tax',one.local,two.local),row('FICA',one.fica,two.fica),row('State payroll',one.payroll,two.payroll),row('Net / year',one.net,two.net),...[12,26,52].map((d,i)=>row(['Monthly','Biweekly','Weekly'][i],one.net/d,two.net/d)),row('Monthly costs',cost1,cost2),row('Left / month',left,right)],null);
  }
  if(kind==='raise'){
    const a=wages(p,s),b=wages(p+x.raise,s);
    return pack('Extra net pay per check before state deductions: '+money((b.net-a.net)/x.checks),['Annual','Before','After'],[['Gross',p,p+x.raise],['Federal tax',a.fed.totalTax,b.fed.totalTax],['FICA',a.fica,b.fica],['Net',a.net,b.net]],2);
  }
  if(kind==='itemize'){
    // 2026 regular federal income tax on wages: IRS Topics 501/506/551,
    // Pub. 505, and Form 1040-ES. Enter the final allowable Schedule A amount.
    const mustItemize=s==='marriedSeparatelySpouseItemizes';
    const status=mustItemize?'marriedSeparately':s;
    const brackets=F.TAX_BRACKETS_2026[status];
    const cash=x.cashGift??0;
    if(!brackets||![p,x.item,cash].every(v=>Number.isFinite(v)&&v>=0))throw Error('Check wages, filing status and eligible deductions.');
    const calc=deduction=>F.round2(brackets.reduce((a,b,i,all)=>a+Math.max(0,Math.min(p-deduction,b.upTo)-(i?all[i-1].upTo:0))*b.rate,0));
    const itemTax=calc(x.item),columns=['Choice','Total modeled deduction','Estimated federal tax'];
    if(mustItemize)return pack('Standard deduction unavailable when filing separately with an itemizing spouse. Estimated regular federal income tax when itemizing: '+money(itemTax)+'. The non-itemizer gift deduction does not apply.',columns,[['Itemized only',x.item,itemTax]],2);
    const gift=Math.min(cash,status==='marriedJointly'?2000:1000);
    const std=F.STANDARD_DEDUCTION_2026[status];
    const stdTax=calc(std+gift),delta=F.round2(Math.abs(itemTax-stdTax));
    const choice=delta===0?'Both options give the same estimate.':itemTax<stdTax?'Itemizing costs less in this model.':'The standard deduction option costs less in this model.';
    return pack('Estimated federal tax difference: '+money(delta)+'. '+choice+' Standard option includes '+money(gift)+' of eligible cash gifts.'+(status==='marriedSeparately'?' Both spouses must use the same deduction method; compare the combined tax before choosing.':''),columns,[[gift?'Standard + eligible cash gifts':'Standard',std+gift,stdTax],['Itemized',x.item,itemTax]],2);
  }
  if(kind==='brackets'){
    const f=wages(p,s).fed;
    const next=F.calculateFederalIncomeTax({grossIncome:p+1,filingStatus:s,taxYear:2026}).totalTax-f.totalTax;
    return pack('Federal income tax '+money(f.totalTax)+' · effective '+f.effectiveRatePercent+'% · on the next dollar '+money(next),['Band','Taxable slice','Tax'],f.breakdown.length?f.breakdown.map(b=>[b.ratePercent+'%',b.amountTaxed,b.taxOwed]):[['Below threshold',0,0]]);
  }
  if(kind==='grow'){
    let balance=p,rows=[];
    for(let i=1;i<=x.years;i++){
      for(let j=0;j<12;j++)balance=balance*(1+r/1200)+x.deposit;
      const paid=p+i*12*x.deposit;
      rows.push([i,paid,balance-paid,balance]);
    }
    return pack('Projected balance '+money(balance)+' including '+money(balance-p-x.years*12*x.deposit)+' growth.',['Year','Paid in','Growth','Balance'],rows,3);
  }
  if(kind==='rates'){
    const quote=rate=>F.renewalPayment(p,rate,x.years,'semiAnnual');
    const base=quote(r),rows=[r,x.next,x.next+1,x.next+2].map(rate=>{
      const reset=quote(rate);
      const interest=F.round2(p*Math.expm1(Math.log1p(rate/200)/6));
      return [rate.toFixed(2)+'%',reset,F.round2(reset-base),interest,F.round2(base-interest)];
    });
    const principal=rows[1][4];
    const fixedNote=principal<0?'Interest shortfall '+money(-principal)+' if the payment stays fixed.':
      principal===0?'The fixed payment covers interest only.':
        money(principal)+' reduces principal if the payment stays fixed.';
    return pack('Reference payment '+money(base)+'. Reset payment change '+money(rows[1][2])+'. '+fixedNote,
      ['Annual rate','Reset payment','Change at reset','First-month interest','Principal paid if fixed'],rows);
  }
  if(kind==='card'||kind==='schedule'){
    const due=kind==='card'?x.due:payment(p,r,n);
    const plan=amortize(p,r,due+x.more);
    const count=plan.rows.length,date=new Date();
    date.setDate(1);date.setMonth(date.getMonth()+count);
    let note='Paid off in '+count+' months ('+date.toLocaleDateString('en-US',{month:'short',year:'numeric'})+'). Interest '+money(plan.total)+'. ';
    try{
      const base=amortize(p,r,due);
      note+='Save '+money(Math.max(0,base.total-plan.total))+' and '+(base.rows.length-count)+' months. ';
    }catch{note+='The original payment would not clear this balance within 100 years. ';}
    if(kind==='card')note+='For '+n+' months, pay '+money(Math.ceil(payment(p,r,n)*100)/100)+' monthly.';
    return pack(note,['Month','Payment','Interest','Principal','Balance'],plan.rows,4);
  }
  const due=payment(p,r,n);
  if(kind==='apr'){
    if(x.fee>=p)throw Error('Use an upfront fee smaller than the amount borrowed.');
    const apr=F.solveInterestRate({principal:p-x.fee,monthlyPayment:due,termMonths:n}).annualRatePercent;
    return pack('Estimated APR '+apr+'% on proceeds of '+money(p-x.fee)+'.',['Offer','Monthly','Total cost*'],[['No fee',due,due*n-p],['With fee',due,due*n-p+x.fee]],2);
  }
  if(kind==='combine'){
    const other=payment(p,x.newRate,x.term),limit=due*n-other*x.term;
    const net=limit-x.fee;
    return pack((net>=0?'Estimated savings ':'Extra cost ')+money(Math.abs(net))+'. '+(limit>=0?'Break-even upfront fee: '+money(limit)+'.':'Even without a fee the new loan costs more.'),['Loan','Monthly','Interest + fee'],[['Current',due,due*n-p],['New',other,other*x.term-p+x.fee]],2);
  }
  throw Error('Unknown scenario');
}
if(typeof module!=='undefined'&&module.exports)module.exports={model,wages,payment};
else window.guideModel=model;
})(typeof module!=='undefined'&&module.exports?require('./finance'):window.FinanceTools);
