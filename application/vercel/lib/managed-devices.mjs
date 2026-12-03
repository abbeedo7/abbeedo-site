import {adminSession} from '../../worker/admin-auth.mjs';
import {managedWatchMedia,watchAllowedUrl} from '../../worker/watch-party.mjs';
import {handleOwnedClient,ownedWatchTransport} from './owned-client-relay.mjs';

const api='/api/managed';
const prefix='managed-devices/';
const cookie='__Host-abbeedo_managed';
const provider='http://maglobalxx.xyz:2052';
const httpOrigin='http://iphone.abbeedo.com';
const httpApi=api+'/http';
const previewDuration=10*60*1000;
// Bound an HTTP viewing grant even for an assignment with no expiry.
const clientGrantDuration=4*60*60*1000;
const previewContext=new TextEncoder().encode('abbeedo managed http preview v1');
const claimContext=new TextEncoder().encode('abbeedo iphone device claim v1');
const previewCors={
  'Access-Control-Allow-Origin':httpOrigin,'Access-Control-Expose-Headers':'Accept-Ranges, Content-Range',
  'Vary':'Origin',
};
const headers={'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const utf8=new TextEncoder(), decoder=new TextDecoder();
const codePattern=/^[A-F0-9]{16}$/;
const extensions=new Set(['ts','m3u8','mp4','m4v','mov','mkv','webm','flv','avi','mpeg']);
const sections=new Set(['live','movie','series']);
const playbackKinds=new Set(['live','movie','episode']);
const validId=value=>typeof value==='string'&&/^\d{1,15}$/.test(value);
const randomSecret=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const keyFor=code=>prefix+code+'.json';
const hex=bytes=>Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const fail=(status,code)=>{throw {status,code};};
const publicRecord=row=>({code:row.code,name:row.name,assignedAt:row.assignedAt,minutes:row.minutes,endsAt:row.endsAt,status:recordStatus(row)});

function recordStatus(row){
  if(!row||!row.secret)return row?'revoked':'pending';
  return row.endsAt!==null&&row.endsAt<=Date.now()?'expired':'active';
}
async function readRecord(env,code){
  const object=await env.BUCKET.get(keyFor(code));
  return object?{row:await object.json(),etag:object.etag}:null;
}
async function writeRecord(env,row,previous){
  return env.BUCKET.put(keyFor(row.code),JSON.stringify(row),{
    httpMetadata:{contentType:'application/json'},
    onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'},
  });
}
function cookieValue(request){
  return /(?:^|;\s*)__Host-abbeedo_managed=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get('cookie')||'')?.[1];
}
async function deviceCode(secret){
  return hex(await crypto.subtle.digest('SHA-256',utf8.encode(secret))).slice(0,16).toUpperCase();
}
async function encryptionKey(env){
  const secret=env.CLIENT_SECRET||env.RELAY_KEY;
  if(!/^[a-f0-9]{64}$/i.test(secret||''))fail(503,'CONFIG');
  return crypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),byte=>parseInt(byte,16)),'AES-GCM',false,['encrypt','decrypt']);
}
const context=row=>utf8.encode('abbeedo managed account v1\0'+row.code+'\0'+row.revision);
function pack(value){return Buffer.from(value).toString('base64url');}
function unpack(value){return Buffer.from(value,'base64url');}
async function seal(account,row,env){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(row)},await encryptionKey(env),utf8.encode(JSON.stringify(account)));
  return {iv:pack(iv),body:pack(encrypted)};
}
async function open(row,env){
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:unpack(row.secret.iv),additionalData:context(row)},await encryptionKey(env),unpack(row.secret.body));
  return JSON.parse(decoder.decode(data));
}
async function encodeTicket(data,env,purpose){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:purpose},await encryptionKey(env),utf8.encode(JSON.stringify(data)));
  return pack(iv)+'.'+pack(body);
}
async function decodeTicket(value,env,purpose){
  if(!/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{40,512}$/.test(value||''))fail(403,'PREVIEW');
  const [iv,body]=value.split('.');
  try{
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unpack(iv),additionalData:purpose},await encryptionKey(env),unpack(body));
    return JSON.parse(decoder.decode(bytes));
  }catch(error){if(error?.status===503)throw error;fail(403,'PREVIEW');}
}
async function playbackTicket(device,env,duration){
  const expiresAt=Math.min(device.endsAt??Infinity,Date.now()+duration);
  return encodeTicket({code:device.code,revision:device.revision,expiresAt},env,previewContext);
}
async function previewLink(device,env,duration=previewDuration){
  return httpOrigin+'/managed/#access='+await playbackTicket(device,env,duration);
}
async function previewAccess(value,env){
  const ticket=await decodeTicket(value,env,previewContext);
  if(!ticket||!codePattern.test(ticket.code)||!Number.isSafeInteger(ticket.expiresAt)||ticket.expiresAt<=Date.now())fail(410,'PREVIEW');
  // A device without an active assignment can only read its activation status.
  if(ticket.revision===null)return {code:ticket.code,expiresAt:ticket.expiresAt};
  const row=await liveRecord(env,ticket.code);
  if(row.revision!==ticket.revision)fail(410,'INACTIVE');
  return {row,expiresAt:ticket.expiresAt};
}
async function readInput(request,keys){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415,'INPUT');
  const reader=request.body?.getReader();
  if(!reader)fail(400,'INPUT');
  const parts=[];let size=0;
  try{
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      size+=part.value.length;
      if(size>4096)fail(413,'INPUT');
      parts.push(part.value);
    }
  }finally{void reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let at=0;
  for(const part of parts){bytes.set(part,at);at+=part.length;}
  let input;
  try{input=JSON.parse(decoder.decode(bytes));}catch{fail(400,'INPUT');}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!keys.includes(key)))fail(400,'INPUT');
  return input;
}
function field(input,max){
  if(typeof input!=='string'||!input.trim()||input.length>max||/[\u0000-\u001f\u007f]/.test(input))fail(400,'INPUT');
  return input.trim();
}
function accountFrom(input,env,origin){
  const server=field(input.server||provider,500),url=watchAllowedUrl(server,env,origin);
  if(url.origin===origin||url.search||url.hash)fail(400,'SOURCE_URL');
  return {mode:url.origin===provider&&url.pathname==='/'?'provider':'xtream',
    server:url.href,username:field(input.username,512),password:field(input.password,512)};
}
async function adminRoute(request,env,url){
  if(!await adminSession(request,env))fail(401,'ADMIN');
  const match=/^\/api\/admin\/managed-devices(?:\/([A-F0-9]{16}))?$/.exec(url.pathname);
  if(!match)fail(404,'NOT_FOUND');
  const code=match[1];
  if(!code&&request.method==='GET'){
    const cursors=url.searchParams.getAll('cursor');
    if(url.searchParams.size>1||cursors.length>1||[...url.searchParams.keys()].some(key=>key!=='cursor'))fail(400,'INPUT');
    const page=await env.BUCKET.list({prefix,limit:50,...(cursors.length?{cursor:cursors[0]}:{})});
    const rows=await Promise.all(page.objects.map(async item=>{
      const code=item.key.slice(prefix.length,-5);
      const record=codePattern.test(code)?await readRecord(env,code):null;
      return record?publicRecord(record.row):null;
    }));
    return json({devices:rows.filter(Boolean).sort((a,b)=>b.assignedAt-a.assignedAt),cursor:page.truncated?page.cursor:null});
  }
  if(!code||url.search)fail(400,'INPUT');
  const previous=await readRecord(env,code);
  if(request.method==='DELETE'){
    if(!previous||!previous.row.secret)return json({ok:true});
    const {name,assignedAt,minutes,endsAt,iphoneInstall}=previous.row;
    // Conditional replacement removes the ciphertext and invalidates all assets
    // for this assignment without overwriting a concurrent reassignment.
    if(!await writeRecord(env,{code,name,assignedAt,minutes,endsAt,iphoneInstall,revision:crypto.randomUUID()},previous))fail(409,'CONFLICT');
    return json({ok:true});
  }
  if(request.method!=='PUT')fail(405,'METHOD');
  const input=await readInput(request,['name','server','username','password','minutes']);
  if(![0,20,60].includes(input.minutes))fail(400,'INPUT');
  const row={code,name:field(input.name,100),assignedAt:Date.now(),minutes:input.minutes,endsAt:null,revision:crypto.randomUUID()};
  if(previous?.row.iphoneInstall)row.iphoneInstall=previous.row.iphoneInstall;
  row.secret=await seal(accountFrom(input,env,url.origin),row,env);
  if(!await writeRecord(env,row,previous))fail(409,'CONFLICT');
  return json(publicRecord(row));
}
async function liveRecord(env,code){
  const result=await readRecord(env,code);
  if(recordStatus(result?.row)!=='active'||result.row.minutes&&result.row.endsAt===null)fail(410,'INACTIVE');
  return result.row;
}
async function deviceState(code,env){
  let result=await readRecord(env,code);
  if(result?.row.secret&&result.row.minutes&&result.row.endsAt===null){
    const next={...result.row,endsAt:Date.now()+result.row.minutes*60000};
    if(await writeRecord(env,next,result))result={row:next};
    else result=await readRecord(env,code);
  }
  const row=result?.row;
  return {code,status:recordStatus(row),endsAt:row?.endsAt??null,revision:row?.revision??null,serverNow:Date.now()};
}
async function deviceSession(request,env,openClient=false){
  const current=cookieValue(request),secret=current||randomSecret(),code=await deviceCode(secret);
  const state=await deviceState(code,env);
  const grant=state.status==='active'?state:{code,revision:null};
  const body=openClient?{url:await previewLink(grant,env,clientGrantDuration)}:state;
  if(openClient&&new URL(request.url).search==='?client=2'){
    if(state.status==='active'){
      // Hand off only a short-lived, revision-bound claim to the existing assignment.
      const claim=await encodeTicket({code,revision:state.revision,expiresAt:Date.now()+90000},env,claimContext);
      body.url+='&claim='+claim;
    }else body.url=httpOrigin+'/managed/';
  }
  return json(body,200,current?{}:{'Set-Cookie':cookie+'='+secret+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000'});
}
function textFor(value,account){
  let text=typeof value==='string'?value.slice(0,500):'';
  for(const secret of [account.username,account.password]){
    text=text.replaceAll(secret,'•••').replaceAll(encodeURIComponent(secret),'•••');
  }
  return text.replace(/https?:\/\/\S+/gi,'').trim();
}
function safeItem(item,kind,account){
  const id=String(item?.providerId??'');
  if(!validId(id))return null;
  let extension=String(item.extension||'').toLowerCase();
  if(kind==='episode')extension=/\.([a-z0-9]{1,8})$/i.exec(item.url||'')?.[1]?.toLowerCase()||'mp4';
  return {id,kind,name:textFor(item.name,account)||'بدون عنوان',group:textFor(item.group,account),
    extension:extensions.has(extension)?extension:kind==='live'?'ts':'mp4'};
}
function cleanCatalog(response,kind,account){
  let buffer='';
  const map=(line,controller)=>{
    if(!line.trim())return;
    const row=JSON.parse(line);
    const data=row.items?{items:row.items.map(item=>safeItem(item,kind,account)).filter(Boolean)}
      :{done:true,...(row.error?{error:'تعذّر إكمال قائمة القنوات من المزود.'}:{})};
    controller.enqueue(utf8.encode(JSON.stringify(data)+'\n'));
  };
  const body=response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
    transform(chunk,controller){
      const lines=(buffer+chunk).split('\n');buffer=lines.pop();
      for(const line of lines)map(line,controller);
    },
    flush(controller){map(buffer,controller);},
  }));
  return new Response(body,{headers:{...headers,'Content-Type':'application/x-ndjson; charset=utf-8'}});
}
async function catalogRoute(request,env,url,row){
  const kind=url.searchParams.get('kind'),series=url.searchParams.get('series');
  if(!sections.has(kind)||url.searchParams.size!==(series?2:1)||series&&(!validId(series)||kind!=='series'))fail(400,'INPUT');
  const account=await open(row,env);
  const response=await handleOwnedClient(new Request(url.origin+'/api/client',{
    method:'POST',headers:{'Content-Type':'application/json'},signal:request.signal,
    body:JSON.stringify({op:series?'details':'catalog',kind,...(series?{id:series}:{}),account}),
  }),env);
  if(!response.ok){
    let status;
    try{status=(await response.json()).httpStatus;}catch{}
    return json({error:'تعذّر تحميل قائمة المحتوى من المزود.',...(Number.isInteger(status)?{upstreamStatus:status}:{})},502);
  }
  if(series){
    const {episodes}=await response.json();
    return json({items:(episodes||[]).map(item=>safeItem(item,'episode',account)).filter(Boolean)});
  }
  if(!response.headers.get('content-type')?.startsWith('application/x-ndjson'))fail(502,'CATALOG');
  return cleanCatalog(response,kind,account);
}
async function mediaRoute(request,env,url,row,preview){
  const match=/^\/api\/managed(?:\/http)?\/media\/(live|movie|episode)\/(\d{1,15})\/([a-z0-9]{2,8})$/.exec(url.pathname);
  if(!match||!playbackKinds.has(match[1])||!extensions.has(match[3])||url.searchParams.size!==(url.searchParams.has('t')?1:0)+(preview?1:0)||
    url.searchParams.getAll('t').length>1)fail(400,'INPUT');
  const [,kind,id,extension]=match;
  if(kind==='live'&&!['ts','m3u8'].includes(extension))fail(400,'INPUT');
  let source;
  if(!url.searchParams.has('t')){
    const account=await open(row,env),address=new URL(account.server);
    const base=address.pathname.replace(/\/(?:player_api\.php|get\.php)$/,'').replace(/\/+$/,'');
    address.pathname=base+'/'+[kind==='episode'?'series':kind,account.username,account.password,id+'.'+extension].map(encodeURIComponent).join('/');
    source=address.href;
  }
  return managedWatchMedia(request,{...env,WATCH_FALLBACK:ownedWatchTransport(env)},{
    id:row.revision+':'+kind+':'+id+':'+extension,kind,source,
    endsAt:preview?.expiresAt??row.endsAt??Number.MAX_SAFE_INTEGER,
    assetPath:url.pathname+(preview?'?access='+encodeURIComponent(preview.value):''),
    async check(){if((await liveRecord(env,row.code)).revision!==row.revision)fail(410,'INACTIVE');},
  });
}

async function iphoneDeviceSession(request,env){
  const match=/^Device ([0-9a-f]{64})$/.exec(request.headers.get('authorization')||'');
  if(!match)fail(403,'DEVICE');
  // Never accept a public activation code, an old cookie or a playback ticket as an installation identity.
  const code=await deviceCode('iphone installation v1\0'+match[1]);
  const claim=request.headers.get('x-device-claim'),linked=request.headers.get('x-device-code');
  let assigned=code;
  if(claim){
    const ticket=await decodeTicket(claim,env,claimContext);
    if(!codePattern.test(ticket.code)||!Number.isSafeInteger(ticket.expiresAt)||ticket.expiresAt<=Date.now())fail(403,'DEVICE');
    const record=await readRecord(env,ticket.code);
    if(recordStatus(record?.row)!=='active'||record.row.revision!==ticket.revision)fail(403,'DEVICE');
    if(record.row.iphoneInstall&&record.row.iphoneInstall!==code)fail(403,'DEVICE');
    if(!record.row.iphoneInstall&&!await writeRecord(env,{...record.row,iphoneInstall:code},record))fail(409,'CONFLICT');
    assigned=ticket.code;
  }else if(linked){
    if(!codePattern.test(linked)||(await readRecord(env,linked))?.row.iphoneInstall!==code)fail(403,'DEVICE');
    assigned=linked;
  }
  const state=await deviceState(assigned,env);
  if(state.status==='active')state.access=await playbackTicket(state,env,clientGrantDuration);
  return json(state);
}

async function httpPreviewRoute(request,env,url){
  const method=request.method,media=url.pathname.startsWith(httpApi+'/media/');
  const registration=url.pathname===httpApi+'/device'&&!url.search;
  const allowed=registration?['POST']:media?['GET','HEAD']:['GET'];
  if(method==='OPTIONS'&&allowed.includes(request.headers.get('access-control-request-method'))){
    return new Response(null,{status:204,headers:{...headers,...previewCors,'Access-Control-Allow-Methods':allowed.join(', '),'Access-Control-Allow-Headers':registration?'Authorization, X-Device-Code, X-Device-Claim':'Authorization, Range'}});
  }
  if(!allowed.includes(method))fail(405,'METHOD');
  if(registration)return iphoneDeviceSession(request,env);
  const value=media?url.searchParams.get('access'):(request.headers.get('authorization')||'').replace(/^Bearer /,'');
  const sessionRoute=url.pathname===httpApi+'/session'&&(!url.search||url.search==='?client=1');
  const {row,expiresAt,code}=await previewAccess(value,env);
  if(!row){
    if(!sessionRoute)fail(403,'DEVICE');
    const record=(await readRecord(env,code))?.row;
    const status=recordStatus(record);
    if(status==='active'&&!url.search)fail(410,'PREVIEW');
    return json({code,status,renew:status==='active',endsAt:null,revision:null,serverNow:Date.now()});
  }
  if(media)return mediaRoute(request,env,url,row,{value,expiresAt});
  if(sessionRoute)
    return json({code:row.code,status:'active',endsAt:expiresAt,revision:row.revision,serverNow:Date.now()});
  if(url.pathname===httpApi+'/catalog')return catalogRoute(request,env,url,row);
  fail(404,'NOT_FOUND');
}
function withPreviewCors(response){
  const output=new Headers(response.headers);
  for(const [key,value] of Object.entries(previewCors))output.set(key,value);
  return new Response(response.body,{status:response.status,headers:output});
}

export async function managedDevices(request,env){
  const url=new URL(request.url),origin=request.headers.get('origin');
  const mutation=!['GET','HEAD'].includes(request.method);
  const preview=url.pathname.startsWith(httpApi+'/');
  if(preview?origin!==httpOrigin:((mutation||origin)&&origin!==url.origin||request.headers.get('sec-fetch-site')==='cross-site'))
    return json({error:'الطلب غير مسموح.'},403);
  if(!env.BUCKET)return json({error:'خدمة الأجهزة غير متاحة الآن.'},503,preview?previewCors:{});
  try{
    if(preview)return withPreviewCors(await httpPreviewRoute(request,env,url));
    if(url.pathname.startsWith('/api/admin/managed-devices'))return await adminRoute(request,env,url);
    if(url.pathname===api+'/session'&&request.method==='POST'&&!url.search)return await deviceSession(request,env);
    if(url.pathname===api+'/entry'&&request.method==='POST'&&(!url.search||url.search==='?client=2'))return await deviceSession(request,env,true);
    const secret=cookieValue(request);
    if(!secret)fail(403,'DEVICE');
    const row=await liveRecord(env,await deviceCode(secret));
    if(url.pathname===api+'/http-link'&&request.method==='POST'&&!url.search)return json({url:await previewLink(row,env)});
    if(url.pathname===api+'/catalog'&&request.method==='GET')return await catalogRoute(request,env,url,row);
    if(url.pathname.startsWith(api+'/media/')&&['GET','HEAD'].includes(request.method))return await mediaRoute(request,env,url,row);
    fail(404,'NOT_FOUND');
  }catch(error){
    const status=Number.isInteger(error?.status)?error.status:503;
    const messages={ADMIN:'سجّل دخول الإدارة أولًا.',DEVICE:'افتح شاشة تفعيل الجهاز أولًا.',INACTIVE:'تم إيقاف اشتراك هذا الجهاز.',
      PREVIEW:'انتهت تجربة HTTP. افتح رابط تجربة جديد من صفحة العملاء.',CONFLICT:'تغيّر الاشتراك أثناء العملية. حدّث البيانات وحاول مرة أخرى.',INPUT:'تحقق من الحقول المطلوبة.',SOURCE_HOST:'هذا السيرفر غير مفعّل في أبوناصر TV.',
      SOURCE_URL:'عنوان خادم الاشتراك غير صالح.',CATALOG:'تعذّر تحميل قائمة المحتوى من المزود.',MEDIA:'تعذّر تشغيل الفيديو من المصدر.'};
    const upstreamStatus=Number.isInteger(error?.upstreamStatus)?error.upstreamStatus:undefined;
    return json({error:messages[error?.code]||'تعذّر إكمال الطلب.',code:error?.code||'UNAVAILABLE',...(upstreamStatus?{upstreamStatus}:{})},upstreamStatus===459?459:status,preview?previewCors:{});
  }
}
