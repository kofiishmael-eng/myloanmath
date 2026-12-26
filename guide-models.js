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
    const periods=Math.round(x.years*12);
    if(!periods||Math.abs(periods-x.years*12)>0.0001)throw Error('Use a term in whole months, such as 1.5 years.');
    if(x.skip>=periods)throw Error('Leave at least one deposit month.');
    const target=(p+x.extra+x.cost*x.reserve)*Math.pow(1+x.inflation/100,x.years);
    const growth=1+r/1200,step=i=>Math.pow(1+x.step/100,Math.floor((i-1)/12));
    function required(skip){
      let factor=0;
      for(let i=1;i<=periods;i++)factor=factor*growth+(i>skip?step(i):0);
      return Math.max(0,(target-x.current*growth**periods)/factor);
    }
    const base=required(0),due=required(x.skip);
    let balance=x.current,rows=[];
    for(let i=1;i<=periods;i++){
      const contribution=i>x.skip?due*step(i):0;
      balance=balance*growth+contribution;
      rows.push([i,contribution,balance,Math.min(100,100*balance/target).toFixed(1)+'%']);
    }
    return pack('Target '+money(target)+'. Starting monthly budget '+money(due)+' ('+money(base)+' without skipped months). Set aside '+money(due*12/26)+' every two weeks or '+money(due*12/52)+' weekly.',['Month','Deposit','Balance','Progress'],rows,2);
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
  if(kind==='brackets'||kind==='itemize'){
    const f=wages(p,s).fed;
    if(kind==='itemize'){
      const calc=deduction=>F.TAX_BRACKETS_2026[s].reduce((a,b,i,all)=>a+Math.max(0,Math.min(p-deduction,b.upTo)-(i?all[i-1].upTo:0))*b.rate,0);
      const t=calc(x.item);
      return pack('Estimated federal tax difference: '+money(Math.abs(t-f.totalTax))+'. '+(Math.abs(t-f.totalTax)<.005?'Both options give the same estimate.':t<f.totalTax?'Itemizing costs less.':'The standard deduction costs less.'),['Choice','Deduction','Tax'],[['Standard',f.standardDeduction,f.totalTax],['Itemized',x.item,t]],2);
    }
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
    const base=quote(r),rows=[r,x.next,x.next+1,x.next+2].map(rate=>[rate.toFixed(2)+'%',quote(rate),quote(rate)-base]);
    return pack('Monthly change at your proposed rate: '+money(rows[1][2]),['Annual rate','Payment','Change'],rows);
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
