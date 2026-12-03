import {createPlayer} from '/app/player.js';

const $=id=>document.getElementById(id);
const labels={live:'البث المباشر',movie:'الأفلام',series:'المسلسلات'};
const activation=$('activation'),library=$('library'),video=$('video');
const preview=document.documentElement.dataset.managedPreview==='http';
const activationURL='https://www.abbeedo.com/managed/?start=iphone';
const ticketPattern=/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{40,512}$/;
const service=preview?'https://www.abbeedo.com/api/managed/http':'/api/managed';
const previewStorage='abbeedo-managed-http-preview';
let access;
if(preview){
  const candidate=new URLSearchParams(location.hash.slice(1)).get('access');
  if(location.hash)history.replaceState(null,'',location.pathname);
  try{
    access=candidate||sessionStorage.getItem(previewStorage);
    if(candidate)sessionStorage.setItem(previewStorage,candidate);
  }catch{access=candidate;}
  if(!ticketPattern.test(access||''))access=undefined;
  video.crossOrigin='anonymous';

}
let session, poll, lease, controller, kind='live', series=null, items=[], visible=60, installPrompt;
let catalogLoaded=false;
let returningToActivation=false;
const say=(id,text)=>{$(id).textContent=text;};
function api(path,options={}){
  return fetch(service+path,preview
    ?{...options,credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+access}}
    :options);
}
function renewAccess(){
  if(returningToActivation)return;
  clearTimeout(poll);
  access=undefined;
  locked('جارٍ التحقق من تفعيل جهازك…');
  $('preview-entry').hidden=false;
  try{
    sessionStorage.removeItem(previewStorage);
    // Stop a navigation loop if the browser cannot retain a valid grant.
    const last=Number(sessionStorage.getItem(previewStorage+'-renewed'));
    if(Date.now()-last<15000)return;
    sessionStorage.setItem(previewStorage+'-renewed',String(Date.now()));
  }catch{}
  returningToActivation=true;
  location.replace(activationURL);
}
const player=createPlayer({video,onStatus:message=>say('playback-status',message),onError:error=>say('playback-status',error.message)});
player.configure({nativeFallback:false,buffer:'stable',language:'ar'});

function stop(){
  player.stop();
  $('player').hidden=true;
}
function locked(message){
  clearTimeout(lease);
  controller?.abort();
  controller=null;
  items=[];
  series=null;
  catalogLoaded=false;
  stop();
  $('items').replaceChildren();
  library.hidden=true;
  activation.hidden=false;
  say('activation-message',message);
}
function deviceMessage(state){
  if(state==='revoked')return 'تم سحب الاشتراك من هذا الجهاز. تواصل مع صاحب الاشتراك لإعادة التفعيل.';
  if(state==='expired')return 'انتهت صلاحية المشاهدة على هذا الجهاز.';
  return 'أرسل رمز الجهاز لصاحب الاشتراك عشان يفعّله لك.';
}
async function check(){
  if($('check').disabled)return;
  if(!access){renewAccess();return;}
  clearTimeout(poll);
  $('check').disabled=true;
  try{
    const response=await api('/session?client=1',{method:'GET',cache:'no-store',signal:AbortSignal.timeout(8500)});
    if([403,410].includes(response.status)){renewAccess();return;}
    if(!response.ok)throw Error('session');
    const next=await response.json();
    if(!/^[A-F0-9]{16}$/.test(next.code))throw Error('session');
    $('code').textContent=next.code.match(/.{4}/g).join(' ');
    if(next.renew){
      try{sessionStorage.removeItem(previewStorage+'-renewed');}catch{}
      renewAccess();return;
    }
    try{sessionStorage.removeItem(previewStorage+'-renewed');}catch{}
    $('preview-entry').hidden=true;
    $('copy').hidden=false;
    const changed=next.revision!==session?.revision;
    session=next;
    if(next.status!=='active'){locked(deviceMessage(next.status));return;}
    if(changed){stop();series=null;kind='live';catalogLoaded=false;}
    clearTimeout(lease);
    const remaining=next.endsAt?next.endsAt-next.serverNow:30000;
    if(remaining<=0){locked(deviceMessage('expired'));return;}
    lease=setTimeout(()=>{
      if(next.endsAt&&remaining<=30000)renewAccess();
      else locked('تعذّر التحقق من الاشتراك. أعد الاتصال لتستأنف المشاهدة.');
    },Math.min(remaining,30000));
    activation.hidden=true;
    library.hidden=false;
    if(!catalogLoaded){
      catalogLoaded=true;
      void load();
    }
  }catch{
    if(!session||library.hidden)locked('تعذّر الاتصال بخدمة التفعيل. تحقق من الإنترنت وأعد المحاولة.');
  }finally{
    $('check').disabled=false;
    if(!document.hidden&&access&&!returningToActivation)poll=setTimeout(check,session?.status==='active'?10000:12000);
  }
}
function render(){
  const query=$('search').value.trim().toLowerCase();
  const rows=query?items.filter(item=>(item.name+' '+item.group).toLowerCase().includes(query)):items;
  const fragment=document.createDocumentFragment();
  for(const item of rows.slice(0,visible)){
    const row=document.createElement('li'),button=document.createElement('button');
    button.type='button';
    button.textContent=item.name;
    if(item.group){
      const group=document.createElement('small');
      group.textContent=item.group;
      button.append(group);
    }
    button.onclick=()=>item.kind==='series'?load(item):play(item);
    row.append(button);
    fragment.append(row);
  }
  $('items').replaceChildren(fragment);
  $('more').hidden=rows.length<=visible;
}
async function load(seriesItem=series){
  if(library.hidden)return;
  controller?.abort();
  const request=new AbortController();
  controller=request;
  series=seriesItem;
  for(const tab of document.querySelectorAll('[data-kind]'))tab.setAttribute('aria-pressed',String(tab.dataset.kind===kind));
  items=[];
  visible=60;
  render();
  $('back').hidden=!series;
  $('search').value='';
  say('section-title',series?.name||labels[kind]);
  say('catalog-status','جارٍ تحميل القائمة…');
  try{
    const params=new URLSearchParams({kind,...(series?{series:series.id}:{})});
    const response=await api('/catalog?'+params,{signal:request.signal,cache:'no-store'});
    if(response.status===410||response.status===403){void check();return;}
    if(!response.ok)throw Error('catalog');
    function accept(data){
      if(request.signal.aborted)return;
      if(data.items){
        const first=!items.length;
        items.push(...data.items);
        if(first||items.length<visible)render();
      }
      if(data.error)say('catalog-status',data.error);
    }
    if(response.headers.get('content-type')?.includes('ndjson')){
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest='';
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        const lines=(rest+value).split('\n');
        rest=lines.pop();
        for(const line of lines)if(line.trim())accept(JSON.parse(line));
      }
      if(rest.trim())accept(JSON.parse(rest));
    }else accept(await response.json());
    if(request.signal.aborted)return;
    if(!$('catalog-status').textContent.startsWith('تعذّر'))say('catalog-status',items.length?'':'القائمة فارغة.');
    render();
  }catch{
    if(!request.signal.aborted)say('catalog-status','تعذّر تحميل القائمة. حاول التحديث.');
  }
}
function play(item){
  if(library.hidden||session?.status!=='active')return;
  const root=service+'/media/'+item.kind+'/'+item.id+'/';
  const candidate=extension=>({url:new URL(root+extension+(preview?'?access='+encodeURIComponent(access):''),location.origin).href,mime:extension==='m3u8'?'application/vnd.apple.mpegurl':extension==='ts'?'video/mp2t':extension==='mp4'?'video/mp4':''});
  const live=item.kind==='live';
  const source=live?{...candidate('m3u8'),alternatives:[candidate('ts')]}:candidate(item.extension);
  say('playing',item.name);
  $('player').hidden=false;
  $('player').scrollIntoView({block:'nearest'});
  void player.play(item,source,{});
}
for(const button of document.querySelectorAll('[data-kind]'))button.onclick=()=>{
  kind=button.dataset.kind;
  for(const tab of document.querySelectorAll('[data-kind]'))tab.setAttribute('aria-pressed',String(tab===button));
  void load(null);
};
$('more').onclick=()=>{visible+=60;render();};
$('search').oninput=()=>{visible=60;render();};
$('back').onclick=()=>load(null);
$('refresh').onclick=()=>load();
$('stop').onclick=stop;
$('check').onclick=check;
$('copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText($('code').textContent);
    say('activation-message','تم نسخ رمز الجهاز.');
  }catch{say('activation-message','حدّد الرمز أعلاه وانسخه.');}
};
$('http-preview').onclick=openHttpPreview;
async function openHttpPreview(){
  if(preview||$('http-preview').disabled)return;
  $('http-preview').disabled=true;
  const link=$('http-preview-open');
  link.hidden=true;
  link.removeAttribute('href');
  say('http-preview-status','جارٍ فتح صفحة العميل على نطاق الآيفون…');
  try{
    const response=await api('/entry',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(8500)});
    if(!response.ok)throw Error('preview');
    const {url}=await response.json(),destination=new URL(url);
    const ticket=new URLSearchParams(destination.hash.slice(1)).get('access');
    if(destination.origin!=='http://iphone.abbeedo.com'||destination.pathname!=='/managed/'||
       destination.search||destination.username||destination.password||
       !ticketPattern.test(ticket||''))throw Error('preview');
    if($('handoff').hidden)return;
    link.href=destination.href;
    link.hidden=false;
    say('http-preview-status','جارٍ فتح صفحة الآيفون. إذا بقيت هنا، اضغط «فتح صفحة الآيفون».');
    location.replace(destination.href);
  }catch{say('http-preview-status','تعذّر فتح صفحة العميل. تحقق من الاتصال وأعد المحاولة.');}
  finally{$('http-preview').disabled=false;}
}
const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
const appleMobile=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
$('install-note').hidden=preview||!!installed||!appleMobile;
if(!preview&&'serviceWorker'in navigator)void navigator.serviceWorker.register('/managed/sw.js').catch(()=>{});
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('install').hidden=false;});
$('install').onclick=async()=>{await installPrompt?.prompt();installPrompt=null;$('install').hidden=true;};
document.addEventListener('visibilitychange',()=>{
  clearTimeout(poll);
  if(preview&&!document.hidden&&!$('check').disabled)void check();
});
if(preview)void check();
else{
  activation.hidden=true;
  $('handoff').hidden=false;
  void openHttpPreview();
}
