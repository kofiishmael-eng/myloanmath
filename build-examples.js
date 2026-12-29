// Run node build-examples.js to regenerate the tables and downloadable data.
const fs=require('node:fs'),F=require('./finance'),G=require('./guide-models');
const studies=[
['canada-tax','What remains from $100,000 after income tax?','2026 Canadian wage income, no extra deductions. The model includes basic personal amounts. Excludes payroll contributions in every jurisdiction so Quebec is comparable. This is not take-home pay.',['Region','Federal','Provincial or territorial','After income tax'],Object.keys(F.PROVINCE_TAX_2026).map(code=>{
 const t=F.canadaTotalIncomeTax(100000,0,code,2026);return [code,t.federal,t.provincial,100000-t.total];
})],
['canada-mortgage','What does a rate change cost on a $500,000 home?','CAD $100,000 down, $400,000 financed over 25 years. Monthly principal and interest only, with semiannual compounding. The rate stays constant for this comparison.',['Rate','Monthly','First 12 payments'],[3,4,5,6].map(r=>{
 const m=F.renewalPayment(400000,r,25,'semiAnnual');return [r+'%',m,m*12];
})],
['auto-loan','What does a longer car loan cost?','Same $30,000 financed at 6% with no fees. Compare total interest before choosing the smallest monthly payment. Totals use unrounded monthly payments.',['Months','Monthly','Total interest'],[48,60,72,84].map(n=>{
 const m=G.payment(30000,6,n);return [n,m,n*m-30000];
})],
['retirement','What would it take to save $1 million by age 50?','Start from zero. Monthly deposits round up to cents and earn a hypothetical 4% nominal annual return compounded monthly. The target is a balance, not a test of retirement readiness. No fees, taxes or inflation.',['Start age','Monthly','Interest earned'],[20,25,30,35,40,45].map(age=>{
 const r=F.requiredMonthlyContribution({targetAmount:1000000,annualRatePercent:4,years:50-age});return [age,r.monthlyContribution,r.totalInterestEarned];
})],
['extra-payment','What happens with an extra $100 each month?','Fixed $250,000 loan over 25 years. Monthly interest equals the annual rate divided by 12. Extra payments start immediately, with no penalty. Use the Canadian mortgage tool for semiannual compounding.',['Rate','Regular payment','Interest saved','Months saved'],[3,4,5,6,7].map(rate=>{
 const m=G.payment(250000,rate,300),plan=G.model('schedule',{amount:250000,rate,months:300,more:100});
 return [rate+'%',m,m*300-250000-plan.rows.reduce((t,row)=>t+row[2],0),300-plan.rows.length];
})],
['tfsa-vs-rrsp','One savings decision across 20 incomes','Ontario, 2026 tax rules held constant. Compare a $5,000 RRSP deposit with a TFSA deposit equal to its cost after the tax reduction. Both grow at 3% real for 20 years. Split RRSP withdrawals over 10 years on top of $35,000 other annual income. Assumes sufficient contribution room and no benefit clawbacks.',['Income ($)','TFSA deposit','TFSA final','RRSP after tax'],Array.from({length:20},(_,i)=>{
 const income=30000+10000*i,r=F.calculateTfsaVsRrsp({income,amount:5000,province:'ON',years:20,realReturnPercent:3,retirementIncome:35000,withdrawalYears:10,taxYear:2026});return [income,r.tfsaContribution,r.tfsaValue,r.rrspAfterTax];
})]
];
for(const [id,title,note,cols,rows] of studies){
 const file=id+'-calculator.html',csv='assets/'+id+'-examples.csv';
 const page=fs.readFileSync(file,'utf8'),format=v=>v.toLocaleString('en-US',{style:'currency',currency:'USD'});
 const html='<section class="compare-box" id="examples"><h2>'+title+'</h2><p>'+note+'</p><table><thead><tr>'+cols.map(c=>'<th scope="col">'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(([key,...rest])=>'<tr><th scope="row">'+key+'</th>'+rest.map(v=>'<td>'+format(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table><p><a href="'+csv+'" download>Download all '+rows.length+' examples (CSV)</a> · <a href="methodology.html#scenarios">Calculation notes</a></p></section>';
 const start='<section class="content">',existing=/<section class="compare-box" id="examples">[\s\S]*?<\/section>/;
 if(!page.includes(start))throw Error(file);
 const result=existing.test(page)?page.replace(existing,()=>html):page.replace(start,()=>html+(page.includes('\r\n')?'\r\n':'\n')+start);
 const data=[cols,...rows.map(([k,...values])=>[k,...values.map(v=>v.toFixed(2))])].map(row=>row.join(',')).join('\n')+'\n';
 for(const [path,content] of [[csv,data],[file,result]]){
  if(process.argv.includes('--check')){if(fs.readFileSync(path,'utf8')!==content)throw Error('Stale examples in '+path);}
  else fs.writeFileSync(path,content);
 }
}
