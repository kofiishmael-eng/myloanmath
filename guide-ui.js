(function(){
'use strict';
const root=document.querySelector('[data-guide]');
if(!root)return;
const kind=root.dataset.guide,output=root.querySelector('output'),results=root.querySelector('.guide-results'),download=root.querySelector('button');
const fields=Array.from(document.querySelectorAll('[data-key],#discPrice,#discPercent,#discSecondPercent,#goalTarget,#goalCurrent,#goalRate,#goalYears'));
const main={goalTarget:'amount',goalCurrent:'current',goalRate:'rate',goalYears:'years',discPrice:'amount',discPercent:'first',discSecondPercent:'second'};
const fmt=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
let csv='';
function cell(tr,tag,value){
  const td=document.createElement(tag);td.textContent=value;tr.append(td);return td;
}
function update(){
  download.disabled=true;results.replaceChildren();csv='';
  try{
    const x={states:root.dataset.states};
    const region=root.querySelector('[data-key=region]');
    if(region)root.querySelector('[data-key=tax]').disabled=region.value!=='custom';
    for(const f of fields){
      if(f.disabled)continue;
      const key=f.dataset.key||main[f.id];
      if(key==='status'||key==='region'){x[key]=f.value;continue;}
      const raw=f.value.trim().replace(/^\$/,'').replace(/,(?=\d{3}(?:,|\.|$))/g,'')||(key==='second'?'0':'');
      const value=key==='second' && !f.value.trim() ? 0 : f.dataset.numberKind && window.FinanceTools ? window.FinanceTools.readInput(f) : Number(raw),min=Number(f.min||(['amount','years'].includes(key)&&kind==='save'?0.01:0));
      const max=Number(f.max||({first:100,second:100,rate:50,years:60}[key]||100000000));
      if(!raw||!Number.isFinite(value)||!f.validity.valid||value<min||value>max){
        throw Error('Check '+f.labels[0].textContent.trim()+'. Enter a value from '+min+' to '+max+(f.step==='1'?' in whole numbers.':'.'));
      }
      x[key]=value;
    }
    const {summary,columns,rows,bar}=window.guideModel(kind,x);
    if(rows.some(row=>row.some(v=>typeof v==='number'&&!Number.isFinite(v))))throw Error('Please check the amounts.');
    output.textContent=summary;
    const table=document.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody();
    table.setAttribute('aria-label',root.querySelector('h2').textContent);
    columns.forEach(label=>cell(head,'th',label).scope='col');
    const max=bar?Math.max(1,...rows.map(row=>row[bar])):1;
    const interval=rows.length>12?Math.ceil(rows.length/10):1;
    rows.forEach((row,i)=>{
      if(i!==0&&i!==rows.length-1&&(i+1)%interval!==0)return;
      const tr=body.insertRow();
      row.forEach((v,j)=>{
        const td=cell(tr,j?'td':'th',j&&typeof v==='number'?fmt.format(Math.abs(v)<.005?0:v):v);
        if(!j)td.scope='row';
        if(j===bar)td.style.background='linear-gradient(to right,var(--accent-soft) '+(100*v/max)+'%,transparent 0)';
      });
    });
    results.append(table);
    if(interval>1)cell(results,'p','Selected milestones shown. Download all '+rows.length+' rows below.');
    csv=[columns,...rows].map(row=>row.map((v,j)=>typeof v==='number'&&j?v.toFixed(2):v).join(',')).join('\r\n');
    download.disabled=false;
  }catch(e){output.textContent=e.message;}
}
download.addEventListener('click',()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  a.download='myloanmath-'+(root.dataset.states||kind)+'.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
});
fields.forEach(f=>{f.addEventListener('input',update);f.addEventListener('change',update);});
window.addEventListener('pageshow',update);update();
})();
