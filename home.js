/* Search the existing directory locally; no external requests or tracking. */
(function(root, factory){
  if(typeof module==='object' && module.exports) module.exports=factory();
  else factory().init(root.document,root);
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  function normalise(value){
    return String(value||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
      .replace(/[^a-z0-9]+/g,' ').trim();
  }
  const stop=new Set(['a','an','the','my','for','of','to','and','in','on','how','much','can','i','what','is','with','calculator','calculators','tool','tools']);
  function rank(entry,query){
    const q=normalise(query), title=normalise(entry.title), group=normalise(entry.group);
    const hay=normalise([entry.title,entry.keywords,entry.group].join(' '));
    const terms=q.split(' ').filter(t=>t&&!stop.has(t));
    if(!terms.length) return q && title.includes(q)?100:0;
    const matches=(text,t)=>t.length<=3?text.split(' ').includes(t):text.includes(t)||(t.endsWith('s')&&text.includes(t.slice(0,-1)));
    if(!terms.every(t=>matches(hay,t)))return 0;
    return (title===q?1000:0)+(title.includes(q)?100:0)+terms.reduce((n,t)=>n+(matches(title,t)?15:matches(group,t)?3:1),0);
  }
  function search(entries,query){
    return entries.map((entry,index)=>({entry,index,score:rank(entry,query)}))
      .filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.entry);
  }
  function init(doc,win){
    const el=id=>doc.getElementById(id);
    const input=el('siteSearch'),form=el('homeSearch'),clear=el('clearSearch');
    if(!input||!form||!clear)return;
    const entries=[...doc.querySelectorAll('#toolGrid .idx-list a')].map(a=>({
      title:a.textContent.trim(),href:a.getAttribute('href'),keywords:a.dataset.search||'',
      group:a.closest('.idx-col').querySelector('h3').textContent.trim()
    }));
    const seen=new Set(entries.map(e=>e.href));
    doc.querySelectorAll('.home-goals a[href^="blog-"], .home-guides a[href^="blog-"]').forEach(a=>{
      const href=a.getAttribute('href');
      if(seen.has(href))return;
      const strong=a.querySelector('strong');
      entries.push({href,title:(strong||a).textContent.trim(),keywords:a.textContent.trim(),group:'Financial guides'});
      seen.add(href);
    });
    const results=el('searchResults'),list=el('resultList'),status=el('searchStatus'),browse=el('homeBrowse');
    function render(){
      const query=input.value.trim();
      clear.hidden=!query;results.hidden=!query;browse.hidden=!!query;
      doc.body.classList.toggle('home-searching',!!query);
      list.replaceChildren();
      if(!query){status.textContent='';return;}
      const found=search(entries,query);
      status.textContent=found.length+' result'+(found.length===1?'':'s')+' for “'+query+'”';
      el('noMatches').hidden=found.length!==0;
      found.forEach(entry=>{
        const li=doc.createElement('li'),a=doc.createElement('a'),small=doc.createElement('small');
        a.href=entry.href;a.textContent=entry.title;small.textContent=entry.group;
        a.append(small);li.append(a);list.append(li);
      });
    }
    input.addEventListener('input',render);input.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&input.value){input.value='';render();}
    });
    clear.addEventListener('click',()=>{input.value='';render();input.focus();});
    form.addEventListener('submit',event=>{
      event.preventDefault();render();
      if(input.value.trim())el('resultsHeading').focus();
    });
    const initial=new URLSearchParams(win.location.search).get('q');
    if(initial)input.value=initial;
    render();
    if(win.RecentTools){
      // Only allow actual directory destinations from local storage.
      const allowed=new Map(entries.map(e=>[e.href,e.title]));
      const recent=win.RecentTools.getRecentTools();
      const history=el('continueList');
      recent.forEach(item=>{
        if(!item||typeof item.url!=='string')return;
        const path=item.url.replace(/^\//,'');
        if(!allowed.has(path)||history.querySelectorAll('a').length>=5)return;
        const link=doc.createElement('a');link.href=path;link.textContent=allowed.get(path);
        history.append(link);
      });
      el('continueSection').hidden=!history.childElementCount;
      el('clearRecent').addEventListener('click',function(){
        try{win.localStorage.removeItem('myloanmath_recent_tools');}
        catch(err){this.textContent='Clear site data in browser settings';return;}
        history.replaceChildren();el('continueSection').hidden=true;
      });
    }
  }
  return {normalise,search,init};
});
