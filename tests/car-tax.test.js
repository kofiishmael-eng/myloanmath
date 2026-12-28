const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
for(const file of ['auto-loan-calculator.html','embed/auto-loan-calculator.html']){
 test(file+' explains zero tax and handles local rates and trade credits',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  const source=html.split('<script>').find(s=>s.includes('window.vehicleQuote = quote')).split('</script>')[0];
  const nodes={};
  function get(id){const match=html.match(new RegExp('<input[^>]*id="'+id+'"[^>]*data-number-kind="([^"]+)"'));return nodes[id]??={dataset:{numberKind:match&&match[1]},value:'0',checked:false,style:{},classList:{add(){},remove(){}},addEventListener(type,fn){this[type]=fn;}};}
  for(const [id,value] of Object.entries({autoPrice:'25,000',autoDownPayment:'5,000',autoRate:'6.5',autoTermMonths:'60'}))get(id).value=value;
  const window={FinanceTools:require('../finance')};
  vm.runInNewContext(source,{window,document:{getElementById:get}});
  assert.match(get('autoTaxDetail').textContent,/No sales tax included/);
  for(const rate of ['13','13%','13 %','13,0']){
   get('autoSalesTax').value=rate;get('autoSalesTax').input();
   const quote=window.vehicleQuote();
   assert.equal(quote.tax,3250);assert.equal(quote.principal,23250);
   assert.equal(quote.loan.monthlyPayment,454.91);
   assert.match(get('autoTaxDetail').textContent,/13% × 25,000.00/);
  }
  get('autoSalesTax').change();assert.equal(get('autoSalesTax').value,'13');
  get('autoTradeIn').value='5000';assert.equal(window.vehicleQuote().tax,2600);
  get('autoFull').checked=true;assert.equal(window.vehicleQuote().tax,3250);
  for(const bad of ['','13%%','105','-5']){
   get('autoSalesTax').value=bad;get('autoSalesTax').input();
   assert.equal(get('autoTaxDetail').textContent,'');assert.match(get('autoOutput').textContent,/sales tax rate/);
  }
 });
}
