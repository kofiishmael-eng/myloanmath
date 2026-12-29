const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path'),F=require('../finance');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('percentages never interpret comma decimals as thousands',()=>{
 for(const raw of ['6.5','6,5','6.5%','6,5%','6,5 %']) assert.equal(F.parseInput(raw,'percent'),6.5,raw);
 assert.equal(F.parseInput('6,500','percent'),6.5);
 assert.equal(F.parseInput('0,125','percent'),.125);
 assert.equal(F.parseInput('-2,25','percent'),-2.25);
 for(const bad of ['','6,5,0','6.5.0','6,500.12','1e2','13%%','$6.5','Infinity','NaN']) assert.ok(Number.isNaN(F.parseInput(bad,'percent')),bad);
});
test('amounts distinguish standard thousands grouping and decimal comma',()=>{
 for(const raw of ['25,000.50','$25,000.50','25000,50','25 000,50','25\u00a0000,50','25\u202f000,50','25000.50']) assert.equal(F.parseInput(raw,'amount'),25000.5,raw);
 assert.equal(F.parseInput('25,000','amount'),25000);
 assert.equal(F.parseInput('-$1,000.50','amount'),-1000.5);
 for(const bad of ['','25,00,0','25 00.50','1,2,3','1.000,00','100%','1e3','$$100']) assert.ok(Number.isNaN(F.parseInput(bad,'amount')),bad);
});
const files=fs.readdirSync(root).filter(f=>f.endsWith('-calculator.html')&&read(f).includes('numberFormatHint'));
for(const file of files){
 test(file+' and embed have typed numeric fields and shared parser',()=>{
  for(const name of [file,'embed/'+file]){
   const html=read(name);
   assert.match(html,/id="numberFormatHint"/);
   for(const [tag] of html.matchAll(/<input\b[^>]*data-number-kind="[^"]+"[^>]*>/g)){
    assert.match(tag,/aria-describedby="[^"]*numberFormatHint/);
   }
   assert.doesNotMatch(html,/function (?:n|num|parseNum)\([^\n]+replace\(/);
   assert.match(html,/mod.readInput/);
   for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(script,{filename:name});
  }
 });
}
function loadMortgage(file){
 const html=read(file),nodes={},buttons=[];
 function get(id){
  if(nodes[id])return nodes[id];
  const tag=html.match(new RegExp('<input[^>]*id="'+id+'"[^>]*>'))?.[0]||'';
  const attr=name=>tag.match(new RegExp('\\b'+name+'="([^"]*)"'))?.[1];
  const node={id,value:attr('value')||'0',dataset:{numberKind:attr('data-number-kind')},style:{},
   getAttribute:name=>attr(name),tagName:tag?'INPUT':'SELECT',classList:{add(){},remove(){}},
   addEventListener(name,fn){this[name]=fn;},dispatchEvent(e){this[e.type]?.();},appendChild(){}};
  if(id==='startMonth')node.value='1';
  return nodes[id]=node;
 }
 for(const field of ['downPayment','propertyTax'])for(const unit of ['pct','amt']){
  const b={field,unit,getAttribute:k=>k==='data-unit-for'?field:unit,addEventListener(type,fn){this[type]=fn;},setAttribute(){}};
  buttons.push(b);
 }
 let csv;
 const document={getElementById:get,createElement:()=>({}),querySelectorAll:()=>buttons};
 const window={FinanceTools:F,CsvExport:{attach(id,name,fn){csv=fn;}},location:{origin:'https://myloanmath.com',pathname:'/'+file,hash:'',search:''},history:{replaceState(){}},Event:class{constructor(type){this.type=type;}}};
 const scripts=html.split('<script>').map(x=>x.split('</script>')[0]);
 vm.runInNewContext(read('shareState.js'),{window,document});
 let share;
 const init=window.ShareState.init;
 window.ShareState.init=config=>{share=init(config);return share;};
 for(const script of scripts.filter(x=>x.includes('window.mortgageScheduleResult')||x.includes('window.mortgageScenarioValue')))vm.runInNewContext(script,{window,document,ShareState:window.ShareState});
 return {get,buttons,window,csv:()=>csv(),share:()=>share.shareUrl()};
}
for(const file of ['mortgage-calculator.html','embed/mortgage-calculator.html']){
 test(file+' mortgage rate, dollar mode, CSV and share agree',()=>{
  const {get,buttons,window,csv,share}=loadMortgage(file);
  const set=(id,value)=>{get(id).value=value;get(id).input();};
  set('homePrice','400 000,00');set('mortgageRate','6,5%');set('downPayment','20');
  const result=window.mortgageScheduleResult();
  assert.equal(result.loanPrincipal,320000);
  buttons.find(b=>b.field==='downPayment'&&b.unit==='amt').click();
  buttons.find(b=>b.field==='propertyTax'&&b.unit==='amt').click();
  assert.equal(get('downPayment').value,'80000');
  set('downPayment','$80,000');set('propertyTax','4 400,00');
  assert.equal(window.mortgageScheduleResult().totalMonthly,result.totalMonthly);
  assert.equal(csv().rows[1][2],result.rows[0].interest);
  assert.ok(csv().meta.includes('Loan amount: 320000'));
  assert.match(share(),/down=20&rate=6%2C5%25&term=30&proptax=1.1/);
  set('mortgageRate','6,5,0');assert.equal(window.mortgageScheduleResult(),null);
  assert.equal(get('csvBtn').disabled,true);assert.throws(csv);
  assert.equal(get('mortgageScheduleTable').innerHTML,'');
 });
}
test('scenario URLs preserve localized inputs when read back',()=>{
 const nodes={rate:{id:'rate',tagName:'INPUT',dataset:{numberKind:'percent'},value:'6,5%',getAttribute:()=> 'text',dispatchEvent(){}},
  amount:{id:'amount',tagName:'INPUT',dataset:{numberKind:'amount'},value:'25 000,50',getAttribute:()=> 'text',dispatchEvent(){}}};
 const document={getElementById:id=>nodes[id]};
 const location={origin:'https://myloanmath.com',pathname:'/test.html',hash:'',search:''};
 const window={FinanceTools:F,location,history:{replaceState(){}},Event:class{}};
 vm.runInNewContext(read('shareState.js'),{window,document});
 const fields={rate:'rate',amount:'amount'};
 const url=new URL(window.ShareState.init({fields}).shareUrl());
 assert.equal(url.search,'?shared=1');
 location.hash=url.hash;location.search=url.search;
 nodes.rate.value='';nodes.amount.value='';
 assert.equal(window.ShareState.init({fields}).applied,2);
 assert.equal(F.readInput(nodes.rate),6.5);assert.equal(F.readInput(nodes.amount),25000.5);
});
test('savings calculator displays its default result immediately and accepts localized rates',()=>{
 const html=read('savings-goal-calculator.html'),nodes={};
 function get(id){
  if(!nodes[id]){
   const tag=html.match(new RegExp('<input[^>]*id="'+id+'"[^>]*>'))?.[0]||'';
   const attr=name=>tag.match(new RegExp('\\b'+name+'="([^"]*)"'))?.[1];
   nodes[id]={value:attr('value')||'',dataset:{numberKind:attr('data-number-kind')},classList:{add(){},remove(){}},addEventListener(name,fn){this[name]=fn;}};
  }
  return nodes[id];
 }
 const source=html.split('<script>').map(x=>x.split('</script>')[0]).find(x=>x.includes('var lastResult')&&x.includes('goalOutput'));
 vm.runInNewContext(source,{window:{FinanceTools:F},document:{getElementById:get}});
 const initial=get('goalOutput').textContent;
 assert.match(initial,/260\.58 \/ month/);
 get('goalRate').value='4,5%';get('goalRate').input();
 get('goalTarget').value='20 000,00';get('goalTarget').input();
 assert.equal(get('goalOutput').textContent,initial);
});
