'use strict';
(() => {
 const media=window.matchMedia('(prefers-reduced-motion: reduce)'),api='/api/gtavipc';
 const menu=document.querySelector('.menu'), mobile=document.getElementById('mobile-nav');
 function toggle(open){menu.setAttribute('aria-expanded',String(open));mobile.hidden=!open;}
 menu.addEventListener('click',()=>toggle(mobile.hidden));
 mobile.addEventListener('click',()=>toggle(false));
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!mobile.hidden){toggle(false);menu.focus();}});
 if('IntersectionObserver'in window){const observer=new IntersectionObserver(entries=>{for(const e of entries){if(!e.isIntersecting)continue;if(!media.matches)e.target.animate([{opacity:.7,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:370,easing:'ease-out'});observer.unobserve(e.target);}});document.querySelectorAll('.file,.thanks-panel,.studio-panel').forEach(el=>observer.observe(el));}
 const note=document.querySelector('#stats-note'), nf=new Intl.NumberFormat('ar', {useGrouping:false});
 const elements=[...document.querySelectorAll('[data-count]')];let serial=0,visitPromise;
 async function call(body){
   const res=await fetch(api,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',signal:AbortSignal.timeout(12000)});
   if(!res.ok)throw Error(String(res.status));return res.json();
 }
 function display(stats,order){
   if(order!==serial)return;
   for(const el of elements){
     const to=el.dataset.count.split('.').reduce((v,k)=>v?.[k],stats);
     if(!Number.isSafeInteger(to)||to<0)continue;
     const prior=el.dataset.value===undefined?null:Number(el.dataset.value);el.dataset.value=String(to);
     if(prior===null||prior===to||media.matches){el.textContent=nf.format(to);continue;}
     const start=performance.now();
     function tick(t){if(el.dataset.value!==String(to))return;const f=Math.min(1,(t-start)/400);el.textContent=nf.format(Math.round(prior+(to-prior)*(1-(1-f)**3)));if(f<1)requestAnimationFrame(tick);}
     requestAnimationFrame(tick);
   }
   note.textContent='تتحدّث الإحصائيات تلقائيًا.';
 }
 async function refresh(){const order=++serial;try{display(await call(),order);}catch{if(order===serial)note.textContent='تعذّر تحديث الإحصائيات حاليًا.';}}
 function visit(){
   if(!visitPromise){const order=++serial;visitPromise=call({action:'visit'}).then(s=>{display(s,order);return true;}).catch(()=>{visitPromise=null;return false;});}
   return visitPromise;
 }
 refresh();
 function visible(){if(!document.hidden){visit();}}
 setTimeout(visible,1400);document.addEventListener('visibilitychange',visible);
 setInterval(()=>{if(!document.hidden){if(!visitPromise)visit();else refresh();}},30000);
 // Drive opens through a regular link, including with JavaScript or statistics unavailable.
 async function recordDriveOpen(event) {
   if (event.type==='auxclick' && event.button!==1) return;
   const file=event.currentTarget.dataset.file;
   try {
     if (!await visit()) return;
     const result=await call({action:'download',file});
     display(result.stats,++serial);
   } catch { /* The public link works independently of analytics. */ }
 }
 for(const link of document.querySelectorAll('a.download[data-file]')) {
   link.addEventListener('click',recordDriveOpen);
   link.addEventListener('auxclick',recordDriveOpen);
 }
 for(const button of document.querySelectorAll('button.download:not(:disabled)'))button.addEventListener('click',async()=>{
   const output=button.parentElement.querySelector('.feedback');button.disabled=true;output.textContent='جارٍ تجهيز رابط التحميل…';
   try{if(!await visit())throw Error();const data=await call({action:'download',file:button.dataset.file});
     const url=new URL(data.url);if(url.protocol!=='https:'||!url.host.endsWith('.r2.cloudflarestorage.com'))throw Error();
     display(data.stats,++serial);output.textContent='بدأ طلب التحميل.';location.assign(url.href);
   }catch{output.textContent='تعذّر بدء التحميل. حاول مرة أخرى.';}finally{button.disabled=false;}
 });
})();
