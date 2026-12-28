const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'financial-calendar.html'), 'utf8');
const dates = [...html.matchAll(/<article class="cal-item" data-region="(us|ca)">\s*<time class="cal-date" datetime="(\d{4}-\d{2}-\d{2})">[\s\S]*?<h3 class="cal-title">([^<]+)<\/h3>[\s\S]*?<\/article>/g)];
const script = html.match(/<script>\s*\(function\(\)\{\s*\/\/ Static HTML[\s\S]*?<\/script>/)[0].replace(/^<script>|<\/script>$/g,'');
test('calendar dates and sources exist in initial HTML, with no JavaScript needed', () => {
  assert.equal(dates.length, 33);
  const iso=dates.map(d=>d[2]);
  assert.deepEqual(iso,[...iso].sort());
  assert.ok(dates.some(d=>d[2]==='2027-03-01'&&d[3].includes('RRSP')));
  assert.ok(dates.some(d=>d[2]==='2026-12-31'&&d[3].includes('FHSA')));
  for (const match of dates) {
    assert.match(match[0],/href="#source-/);
    for(const [,id] of match[0].matchAll(/href="#(source-[^"]+)"/g)) {
      assert.match(html,new RegExp('id="'+id+'"><a href="https://'));
    }
  }
  assert.doesNotMatch(html,/var EVENTS\s*=/);
});
function run(today) {
  const nodes = Object.fromEntries(['nextUpDays','nextUpWhat','nextUpWhen','calendarControls','nextUp','showPast'].map(id=>[id,{hidden:true,textContent:'',checked:false,addEventListener(n,fn){this[n]=fn;}}]));
  const items=dates.map(d=>{
    const classes=new Set();
    const count={textContent:''};
    return {hidden:false,iso:d[2],region:d[1],classes,count,
      getAttribute:()=>d[1],
      classList:{toggle:(c,b)=>b?classes.add(c):classes.delete(c),remove:c=>classes.delete(c),add:c=>classes.add(c)},
      querySelector:s=>s==='time'?{getAttribute:()=>d[2]}:s==='.cal-count'?count:{textContent:d[3]}};
  });
  const monthKeys=[...new Set(items.map(i=>i.iso.slice(0,7)))];
  const groups=monthKeys.map(m=>({hidden:false,querySelectorAll:()=>items.filter(i=>i.iso.startsWith(m))}));
  const buttons=['all','us','ca'].map(r=>({getAttribute:()=>r,setAttribute(k,v){this[k]=v;},addEventListener(n,fn){this[n]=fn;}}));
  class LocalDate extends Date{constructor(...args){super(...(args.length?args:[...today,12]));}}
  const document={getElementById:id=>nodes[id],querySelectorAll:s=>s==='.cal-month-group'?groups:s.includes('button')?buttons:items};
  vm.runInNewContext(script,{document,Date:LocalDate});
  return {nodes,items,buttons,groups};
}
test('December year-end shows all same-day deadlines and country filters',()=>{
  const {nodes,items,buttons}=run([2026,11,28]);
  assert.equal(nodes.nextUpDays.textContent,'3 days');
  assert.equal(nodes.nextUpWhat.textContent,'6 deadlines and planning dates on this day');
  assert.equal(items.filter(i=>i.classes.has('is-next')).length,6);
  assert.ok(items.filter(i=>i.iso<'2026-12-28').every(i=>i.hidden));
  buttons[2].click();
  assert.ok(items.filter(i=>i.region==='us').every(i=>i.hidden));
  assert.equal(items.filter(i=>i.classes.has('is-next')).length,3);
  assert.equal(buttons[2]['aria-pressed'],'true');
  nodes.showPast.checked=true;nodes.showPast.change();
  assert.ok(items.filter(i=>i.region==='ca').every(i=>!i.hidden));
});
test('same day and expired range are not misleading',()=>{
  const {nodes,items}=run([2027,2,1]);
  assert.equal(nodes.nextUpDays.textContent,'Today');
  assert.equal(items.filter(i=>i.classes.has('is-next')).length,2);
  const expired=run([2028,0,1]);
  assert.equal(expired.nodes.nextUpDays.textContent,'No upcoming dates listed');
  assert.ok(expired.items.every(i=>i.hidden));
  expired.nodes.showPast.checked=true;expired.nodes.showPast.change();
  assert.ok(expired.items.every(i=>!i.hidden));
});
test('calendar countdown uses calendar days across spring daylight-saving change',()=>{
  const {nodes}=run([2027,2,13]);
  assert.equal(nodes.nextUpDays.textContent,'2 days');
});
