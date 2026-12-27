const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
for(const file of ['loan-calculator.html','embed/loan-calculator.html']){
 test(file+' interprets comma rates identically for screen and export',()=>{
  const scripts=require('node:fs').readFileSync(require('node:path').join(__dirname,'..',file),'utf8').split('<script>').map(x=>x.split('</script>')[0]);
  const nodes={};
  function get(id){return nodes[id]??={value:'',style:{},classList:{add(){},remove(){}},addEventListener(name,fn){this[name]=fn;}};}
  let csv;
  const window={FinanceTools:require('../finance'),CsvExport:{attach(id,name,fn){csv=fn;}}};
  for(const s of scripts.filter(x=>x.includes('window.readLoanInputs')))vm.runInNewContext(s,{window,document:{getElementById:get}});
  get('loanPrincipal').value='25,000';get('loanTermValue').value='5';get('loanTermUnit').value='years';
  for(const v of ['6,5','6.5','6,5%','6.5%']){
    get('loanRate').value=v;get('loanRate').input();
    assert.equal(get('loanOutput').textContent,'489.15 / month');
    assert.equal(csv().rows[1][1],489.15);
    get('loanShareBtn').click();assert.equal(get('loanRate').value,'6.5');
  }
  get('loanTermValue').value='1,5';assert.equal(csv().rows.length,19);
  get('loanTermUnit').value='months';assert.throws(csv);
  get('loanTermValue').value='60';get('loanRate').value='6,5,0';get('loanRate').input();
  assert.equal(get('csvBtn').disabled,true);assert.throws(csv);
  get('loanRate').value='0';get('loanRate').input();assert.equal(get('csvBtn').disabled,false);
  assert.equal(get('loanOutput').textContent,'416.67 / month');
 });
}
