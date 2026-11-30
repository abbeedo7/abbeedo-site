import {watchSniffMediaType} from './media-sniff.mjs';

// One invited browser, with provider URLs encrypted at rest and behind guest authentication.
const WATCH_TTL = 4 * 60 * 60 * 1000;
const WATCH_HEARTBEAT = 120000;
const WATCH_TRIAL_DURATION = 3 * 60 * 1000;
const WATCH_TRIAL_JOIN_WINDOW = 15 * 60 * 1000;
const WATCH_COOKIE = '__Host-abunasser_watch';
const watchHeaders = {'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const watchEncoder = new TextEncoder(), watchDecoder = new TextDecoder('utf-8', {fatal:true});
// The legacy relay uses the same owner secret. Bind this protocol explicitly
// so an opaque watch asset cannot be replayed as a public legacy relay token.
const watchPurpose = watchEncoder.encode('abunasser-watch:v1');
// Native players cannot read the browser's HttpOnly cookie. Their private,
// media-only capability belongs to a separate cryptographic protocol.
const watchExternalPurpose = watchEncoder.encode('abunasser-watch:external:v1');
const watchDirectPurpose = watchEncoder.encode('abunasser-watch:direct:v1');
const watchDirectInvitePurpose = watchEncoder.encode('abunasser-watch:direct-invite:v1');
const watchDirectSite = 'http://iphone.abbeedo.com';
const watchDirectPage = watchDirectSite + '/w/';
const watchDirectProvider = 'http://maglobalxx.xyz:2052';
const watchDirectCors = {'Access-Control-Allow-Origin':watchDirectSite,'Vary':'Origin'};
const watchMediaCors = {...watchDirectCors,'Access-Control-Expose-Headers':'Accept-Ranges, Content-Range'};
const watchDirectKinds = {live:'live',movie:'movie',episode:'series'};

const watchVideoCodecs = new Set(['video/avc','video/hevc','video/av01','video/x-vnd.on2.vp9','video/x-vnd.on2.vp8','video/mp4v-es','video/mpeg2']);
const watchAudioCodecs = new Set(['audio/mp4a-latm','audio/ac3','audio/eac3','audio/eac3-joc','audio/opus','audio/vorbis','audio/flac','audio/mpeg','audio/raw']);
const watchPlaybackTags = new Set([
  '#EXTM3U','#EXT-X-VERSION','#EXT-X-STREAM-INF','#EXT-X-I-FRAME-STREAM-INF','#EXT-X-MEDIA',
  '#EXTINF','#EXT-X-TARGETDURATION','#EXT-X-MEDIA-SEQUENCE','#EXT-X-DISCONTINUITY-SEQUENCE',
  '#EXT-X-ENDLIST','#EXT-X-PLAYLIST-TYPE','#EXT-X-I-FRAMES-ONLY','#EXT-X-DISCONTINUITY',
  '#EXT-X-KEY','#EXT-X-SESSION-KEY','#EXT-X-MAP','#EXT-X-BYTERANGE','#EXT-X-PROGRAM-DATE-TIME',
  '#EXT-X-INDEPENDENT-SEGMENTS','#EXT-X-START','#EXT-X-SERVER-CONTROL','#EXT-X-PART-INF',
  '#EXT-X-PART','#EXT-X-PRELOAD-HINT','#EXT-X-RENDITION-REPORT','#EXT-X-SKIP','#EXT-X-GAP',
  '#EXT-X-BITRATE','#EXT-X-ALLOW-CACHE',
]);
const watchRoomKey = id => 'watch-rooms/' + id + '.json';
const watchStateKey = id => 'watch-states/' + id + '.json';
const watchGuestKey = id => 'watch-guests/' + id + '.json';
const watchClosedKey = id => 'watch-closed/' + id + '.json';
const watchExternalKey = id => 'watch-external/' + id + '.json';
const watchId = value => /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value || '');
const watchToken = value => /^[a-f0-9]{64}$/.test(value || '');
function watchJson(value,status=200,extra={}) { return Response.json(value,{status,headers:{...watchHeaders,...extra}}); }
function watchFail(status,code) { throw {status,code}; }
function watchHex(bytes) { return [...bytes].map(value=>value.toString(16).padStart(2,'0')).join(''); }
function watchRandom() { return watchHex(crypto.getRandomValues(new Uint8Array(32))); }
async function watchHash(value) { return watchHex(new Uint8Array(await crypto.subtle.digest('SHA-256',watchEncoder.encode(value)))); }
function watchEqual(a,b) { if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let value=0;for(let i=0;i<a.length;i++)value|=a.charCodeAt(i)^b.charCodeAt(i);return value===0; }
function watchBase64(bytes) { let text='';for(const value of bytes)text+=String.fromCharCode(value);return btoa(text).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''); }
function watchUnbase64(value) { if(typeof value!=='string'||value.length>24000||!/^[A-Za-z0-9_-]+$/.test(value))watchFail(403,'TOKEN');return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)); }
async function watchCryptoKey(env) {
  if(typeof env.RELAY_KEY!=='string'||!/^[a-f0-9]{64}$/i.test(env.RELAY_KEY))watchFail(503,'CONFIG');
  return crypto.subtle.importKey('raw',Uint8Array.from(env.RELAY_KEY.match(/../g),value=>parseInt(value,16)),{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function watchClaimCookie(env,id,nonce) {
  if(typeof env.RELAY_KEY!=='string'||!/^[a-f0-9]{64}$/i.test(env.RELAY_KEY))watchFail(503,'CONFIG');
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(env.RELAY_KEY.match(/../g),value=>parseInt(value,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return watchHex(new Uint8Array(await crypto.subtle.sign('HMAC',key,watchEncoder.encode('abunasser-watch:claim-cookie:v1\0'+id+'\0'+nonce))));
}
async function watchSeal(value,env,purpose=watchPurpose) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const body=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:purpose},await watchCryptoKey(env),watchEncoder.encode(JSON.stringify(value))));
  const bytes=new Uint8Array(iv.length+body.length);bytes.set(iv);bytes.set(body,iv.length);return watchBase64(bytes);
}
async function watchUnseal(value,env,purpose=watchPurpose) {
  try {const bytes=watchUnbase64(value);if(bytes.length<29)watchFail(403,'TOKEN');const body=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:purpose},await watchCryptoKey(env),bytes.slice(12));return JSON.parse(watchDecoder.decode(body));}
  catch(error){if(error?.status===503)throw error;watchFail(403,'TOKEN');}
}
export function watchAllowedUrl(value,env,origin) {
  let url;try {url=new URL(value);}catch {watchFail(400,'SOURCE_URL');}
  if(typeof value!=='string'||value.length>8192||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.hash||!['','80','443','2052','8080','8443','25461'].includes(url.port))watchFail(400,'SOURCE_URL');
  if(url.origin===origin) {
    if(!/^\/watch-demo(?:\d+)?\.(?:m3u8|ts|mp4|m4s)$/.test(url.pathname)||url.search)watchFail(400,'SOURCE_URL');
    return url;
  }
  const configured=typeof env.WATCH_ALLOWED_HOSTS==='string'?env.WATCH_ALLOWED_HOSTS.split(',').map(host=>host.trim().toLowerCase()).filter(Boolean):[];
  const allowed=new Set(['maglobalxx.xyz',...configured]);
  // Configuration is an exact public DNS hostname list, never wildcards or IP literals.
  if(!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname)||/\.(?:localhost|local|internal|test|invalid)$/.test(url.hostname))watchFail(400,'SOURCE_URL');
  if(!allowed.has(url.hostname.toLowerCase()))throw {status:400,code:'SOURCE_HOST',blockedHost:url.hostname.toLowerCase()};
  return url;
}
// Redirect-only CDN grants never expand the creation allowlist. Literal public
// addresses avoid the DNS-rebinding gap of resolving a hostname before fetch.
export function watchPublicIp(host) {
  if(typeof host!=='string')return false;
  if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const parts=host.split('.'),octets=parts.map(Number);if(octets.some((n,i)=>n>255||String(n)!==parts[i]))return false;
    const [a,b,c]=octets;
    if(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31)return false;
    if(a===192&&(b===0&&[0,2].includes(c)||b===88&&c===99||b===168||b===31&&c===196||b===52&&c===193||b===175&&c===48))return false;
    if(a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113)return false;
    return true;
  }
  if(!/^\[[0-9a-f:]+\]$/i.test(host))return false;
  const halves=host.slice(1,-1).toLowerCase().split('::');if(halves.length>2)return false;
  const left=halves[0]?halves[0].split(':'):[],right=halves[1]?halves[1].split(':'):[];
  if([...left,...right].some(word=>!/^[0-9a-f]{1,4}$/.test(word)))return false;
  const missing=8-left.length-right.length;if(halves.length===1?missing!==0:missing<1)return false;
  const words=[...left,...Array(missing).fill('0'),...right].map(word=>parseInt(word,16));
  if((words[0]&0xe000)!==0x2000)return false;
  // Exclude transition tunnels, documentation and IANA protocol assignments.
  if(words[0]===0x2001&&(words[1]<=0x01ff||words[1]===0x0db8)||words[0]===0x2002||words[0]>=0x3ffe)return false;
  return true;
}
function watchCdnAddress(value) {
  // Check the original authority before URL canonicalization: WHATWG URLs
  // silently turn integer, hex and octal IPv4 spellings into dotted addresses.
  if(typeof value!=='string'||value.length>8192||/[\\\x00-\x20\x7f]/.test(value))watchFail(400,'SOURCE_URL');
  const literal=/^https?:\/\/(\[[0-9a-f:]+\]|[0-9]+(?:\.[0-9]+){3})(?::([0-9]+))?(?:[/?#]|$)/i.exec(value);
  if(!literal||!watchPublicIp(literal[1])||literal[2]&&!['80','443','2052','8080','8443','25461'].includes(literal[2]))watchFail(400,'SOURCE_URL');
  let url;try{url=new URL(value);}catch{watchFail(400,'SOURCE_URL');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash||!watchPublicIp(url.hostname))watchFail(400,'SOURCE_URL');
  return url;
}
function watchCdnOrigins(value) {
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>5)watchFail(403,'TOKEN');
  try{return value.map(entry=>{const url=watchCdnAddress(entry);if(url.origin!==entry||value.indexOf(entry)!==value.lastIndexOf(entry))watchFail(403,'TOKEN');return entry;});}
  catch{watchFail(403,'TOKEN');}
}
function watchBlockedHost(error,value) {
  if(error?.code!=='SOURCE_HOST')throw error;
  let host;try{host=new URL(value).hostname;}catch{throw error;}
  if(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host))error.blockedHost=host;
  throw error;
}
function watchScopedUrl(value,env,origin,cdnOrigins=[]) {
  try{return watchAllowedUrl(value,env,origin);}catch(error){
    try{const url=watchCdnAddress(value);if(cdnOrigins.includes(url.origin))return url;}catch{}
    watchBlockedHost(error,value);
  }
}
function watchResolveUrl(value,base) {
  let url;try{url=new URL(value,base);}catch{watchFail(400,'SOURCE_URL');}
  if(/^\[|^\d+(?:\.\d+){3}$/.test(url.hostname)) {
    const raw=/^[a-z][a-z0-9+.-]*:/i.test(value)?value:value.startsWith('//')?new URL(base).protocol+value:/[\\\x00-\x20\x7f]/.test(value)?value:url.href;
    watchCdnAddress(raw);
  }
  return url;
}
function watchTrustedStream(value,env,origin) {
  let url;try{url=watchAllowedUrl(value,env,origin);}catch{return false;}
  if(url.origin===origin||url.search)return false;
  const match=/^\/(?:live|movie|series)\/([^/]{1,512})\/([^/]{1,512})\/[0-9]{1,15}\.(?:m3u8|m3u|ts|mp4|mkv|webm|m4v|mov|avi|flv|mpg|mpeg)$/i.exec(url.pathname);
  if(!match)return false;
  try{return match.slice(1).every(part=>!/[/\\\x00-\x1f\x7f]/.test(decodeURIComponent(part)));}catch{return false;}
}
async function watchBody(request,limit=14000) {
  if(!(request.headers.get('content-type')||'').toLowerCase().startsWith('application/json'))watchFail(415,'JSON');
  if(Number(request.headers.get('content-length')||0)>limit)watchFail(413,'SIZE');
  const reader=request.body?.getReader();if(!reader)watchFail(400,'INPUT');let size=0;const chunks=[];
  const deadline=Date.now()+10000;
  try {for(;;){const next=await watchReadChunk(reader,Math.max(1,deadline-Date.now()));if(next.done)break;size+=next.value.length;if(size>limit)watchFail(413,'SIZE');chunks.push(next.value);}}
  finally {await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  try {const value=JSON.parse(watchDecoder.decode(bytes));if(!value||typeof value!=='object'||Array.isArray(value))throw 0;return value;}catch{watchFail(400,'INPUT');}
}
function watchFields(value,fields) { if(Object.keys(value).some(key=>!fields.includes(key)))watchFail(400,'INPUT'); }
function watchCodec(value,allowed) {if(value===undefined||value===null)return null;if(typeof value!=='string'||!allowed.has(value))watchFail(400,'INPUT');return value;}
function watchMedia(input,env,origin) {
  watchFields(input,['url','title','kind','videoCodec','audioCodec']);
  if(typeof input.title!=='string'||!input.title.trim()||input.title.length>180||/[\u0000-\u001f\u007f]/.test(input.title)||!['live','movie','episode'].includes(input.kind))watchFail(400,'INPUT');
  const url=watchAllowedUrl(input.url,env,origin);
  const mediaType=/\.(?:ts|m2ts)$/i.test(url.pathname)?'video/mp2t':/\.m3u8$/i.test(url.pathname)?'application/vnd.apple.mpegurl':/\.mp4$/i.test(url.pathname)?'video/mp4':/\.webm$/i.test(url.pathname)?'video/webm':null;
  return {url:url.href,title:input.title.trim(),kind:input.kind,mediaType,videoCodec:watchCodec(input.videoCodec,watchVideoCodecs),audioCodec:watchCodec(input.audioCodec,watchAudioCodecs)};
}
function watchPlayback(input) {
  if(!Number.isSafeInteger(input.positionMs)||input.positionMs<0||input.positionMs>604800000||!Number.isSafeInteger(input.durationMs)||input.durationMs<0||input.durationMs>604800000||typeof input.playing!=='boolean'||typeof input.speed!=='number'||!Number.isFinite(input.speed)||input.speed<.25||input.speed>6||!Number.isSafeInteger(input.liveOffsetMs)||input.liveOffsetMs< -1||input.liveOffsetMs>86400000)watchFail(400,'INPUT');
  return {positionMs:input.positionMs,durationMs:input.durationMs,playing:input.playing,speed:input.speed,liveOffsetMs:input.liveOffsetMs,updatedAt:Date.now()};
}
async function watchRead(env,key) { const object=await env.BUCKET.get(key);if(!object)return null;try{return await object.json();}catch{watchFail(503,'STORAGE');} }
async function watchPut(env,key,value,extra={}) { return env.BUCKET.put(key,JSON.stringify(value),{httpMetadata:{contentType:'application/json'},...extra}); }
async function watchRemove(env,id) { await env.BUCKET.delete(watchRoomKey(id));await Promise.all([env.BUCKET.delete(watchStateKey(id)),env.BUCKET.delete(watchGuestKey(id)),env.BUCKET.delete(watchExternalKey(id))]); }
async function watchEnd(env,room) {
  await watchPut(env,watchClosedKey(room.id),{expiresAt:room.expiresAt+WATCH_HEARTBEAT});
  await watchRemove(env,room.id);
}
async function watchLoad(env,id) {
  // Deleting a session must remain final even if an in-flight state update
  // completes after the delete. This tombstone outlives that room's expiry.
  if(await watchRead(env,watchClosedKey(id)))watchFail(410,'ENDED');
  const room=await watchRead(env,watchRoomKey(id));if(!room)watchFail(410,'ENDED');
  const state=await watchRead(env,watchStateKey(id));
  if(room.expiresAt<=Date.now()||!state||state.updatedAt+WATCH_HEARTBEAT<=Date.now()){
    if(room.trial===true)await watchEnd(env,room);
    else await watchRemove(env,id);
    watchFail(410,'ENDED');
  }
  if(room.trial===true) {
    const guest=await watchRead(env,watchGuestKey(id));
    const deadline=guest?.trialEndsAt??room.createdAt+WATCH_TRIAL_JOIN_WINDOW;
    if(deadline<=Date.now()){await watchEnd(env,room);watchFail(410,'ENDED');}
  }
  return {room,state};
}
function watchPublic(room,state) { return {id:room.id,title:room.title,kind:room.kind,mediaType:room.mediaType||null,videoCodec:room.videoCodec||null,audioCodec:room.audioCodec||null,mediaRevision:room.mediaRevision,expiresAt:room.expiresAt,directAvailable:room.directAvailable===true,mediaUrl:'/api/watch/rooms/'+room.id+'/media?r='+room.mediaRevision,state,serverNow:Date.now()}; }
async function watchHost(request,room) { const token=(request.headers.get('authorization')||'').replace(/^Bearer /,'');if(!watchToken(token)||!watchEqual(await watchHash(token),room.hostHash))watchFail(403,'HOST'); }
function watchCookie(request) { const value=(request.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-abunasser_watch=([a-f0-9]{64})(?:;|$)/);return value?.[1]; }
async function watchGuest(request,env,id) {const cookie=watchCookie(request),guest=await watchRead(env,watchGuestKey(id));if(!cookie||!guest||!watchEqual(await watchHash(cookie),guest.hash))watchFail(403,'GUEST');return guest;}
async function watchExternalGuest(token,env,room) {
  if(typeof token!=='string'||token.length>2048)watchFail(403,'TOKEN');
  const value=await watchUnseal(token,env,watchExternalPurpose),now=Date.now();
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['id','guestHash','revision','issuedAt','expiresAt'].includes(key))||value.id!==room.id||!watchToken(value.guestHash)||!Number.isSafeInteger(value.revision)||value.revision!==room.mediaRevision||!Number.isSafeInteger(value.issuedAt)||value.issuedAt<0||value.issuedAt>now||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<=now||value.expiresAt>room.expiresAt||value.expiresAt<=value.issuedAt||value.expiresAt-value.issuedAt>WATCH_TTL)watchFail(403,'TOKEN');
  const [guest,current]=await Promise.all([watchRead(env,watchGuestKey(room.id)),watchRead(env,watchExternalKey(room.id))]);
  const tokenHash=await watchHash(token);
  if(!guest||!watchEqual(guest.hash,value.guestHash)||!current||!watchEqual(current.hash,tokenHash)||current.revision!==value.revision||current.expiresAt!==value.expiresAt||!watchEqual(current.guestHash,guest.hash))watchFail(403,'TOKEN');
  return {...guest,externalHash:tokenHash,externalExpiresAt:value.expiresAt};
}
async function watchCreationLimit(request,env) {
  const now=Date.now(),window=Math.floor(now/900000),rateKey='watch-rate/'+await watchHash((request.headers.get('cf-connecting-ip')||'unknown')+':'+window);
  const rate=await watchRead(env,rateKey);if(rate?.count>=12)watchFail(429,'RATE');
  await watchPut(env,rateKey,{count:(rate?.count||0)+1,expiresAt:(window+2)*900000});
  const list=await env.BUCKET.list({prefix:'watch-rooms/',limit:129});let active=0;
  for(let offset=0;offset<list.objects.length;offset+=16) {
    const states=await Promise.all(list.objects.slice(offset,offset+16).map(async object=>{
      const id=object.key.slice('watch-rooms/'.length,-5);
      try{await watchLoad(env,id);return true;}catch(error){if(error?.status!==410)throw error;return false;}
    }));active+=states.filter(Boolean).length;
  }
  if(active>=128||list.truncated)watchFail(503,'BUSY');
  const oldRates=await env.BUCKET.list({prefix:'watch-rate/',limit:100});
  // Cleanup must not add hundreds of serial R2 round-trips to the Android
  // create request. Keep concurrency bounded below the worker subrequest cap.
  for(let offset=0;offset<oldRates.objects.length;offset+=16)await Promise.all(oldRates.objects.slice(offset,offset+16).map(async object=>{
    const value=await watchRead(env,object.key);if(value?.expiresAt<=now)await env.BUCKET.delete(object.key);
  }));
  const closed=await env.BUCKET.list({prefix:'watch-closed/',limit:256});
  for(let offset=0;offset<closed.objects.length;offset+=16)await Promise.all(closed.objects.slice(offset,offset+16).map(async object=>{
    const value=await watchRead(env,object.key);if(value?.expiresAt<=now)await env.BUCKET.delete(object.key);
  }));
}
function watchEmbeddedAsset(url,env,headers,method) {
  const asset=env.WATCH_DEMO_ASSETS[url.pathname];
  if(!asset)watchFail(502,'MEDIA');
  const bytes=Uint8Array.from(atob(asset.data),value=>value.charCodeAt(0));
  const output=new Headers({'Content-Type':asset.type,'Accept-Ranges':'bytes','Content-Length':String(bytes.length)});
  const range=headers.Range;
  if(range) {
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);if(!match||!bytes.length)watchFail(416,'RANGE');
    let start=match[1]?Number(match[1]):Math.max(0,bytes.length-Number(match[2]));
    let end=match[1]?(match[2]?Number(match[2]):bytes.length-1):bytes.length-1;
    if(start>=bytes.length||end<start)watchFail(416,'RANGE');end=Math.min(end,bytes.length-1);
    output.set('Content-Range','bytes '+start+'-'+end+'/'+bytes.length);output.set('Content-Length',String(end-start+1));
    return new Response(method==='HEAD'?null:bytes.slice(start,end+1),{status:206,headers:output});
  }
  return new Response(method==='HEAD'?null:bytes,{headers:output});
}
async function watchFetch(url,env,origin,headers,method='GET',cdnOrigins=[],{probe,signal,owned=false}={}) {
  const fallback=env.WATCH_FALLBACK;
  const throughOwned=async (target,asset)=>{
    const result=await fallback.fetch(target,{method,headers,signal,asset}).catch(()=>watchFail(502,'MEDIA'));
    if(!result.response.ok&&result.response.status!==416)throw watchUpstreamError(result.response,'owned');
    return {...result,cdnOrigins:[],owned:true};
  };
  if(owned){
    if(!fallback)watchFail(403,'TOKEN');
    return throughOwned(url,true);
  }
  let current=watchScopedUrl(url,env,origin,cdnOrigins),approved=[...cdnOrigins];
  const trusted=approved.length>0||watchTrustedStream(url,env,origin);
  const deadline=Date.now()+(probe?4500:75000);
  for(let count=0;count<5;count++) {
    // Only the known public test clip can use embedded data; all real sources
    // still pass the exact provider allowlist and normal HTTP validation.
    if(current.origin===origin&&env.WATCH_DEMO_ASSETS)return {response:watchEmbeddedAsset(current,env,headers,method),url:current.href,cdnOrigins:approved};
    if(Date.now()>=deadline)watchFail(502,'MEDIA');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(15000,Math.max(1,deadline-Date.now())));let response;
    try {
      response=await (env.WATCH_FETCH||globalThis.fetch)(current.href,{method,headers,redirect:'manual',
        signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal});
    } catch {
      if(!signal?.aborted&&!probe)console.warn('watch media transport failed');
      watchFail(502,'MEDIA');
    } finally{clearTimeout(timer);}
    if([301,302,303,307,308].includes(response.status)) {
      const location=response.headers.get('location'),cancelled=response.body?.cancel();if(probe)cancelled?.catch(()=>{});else await cancelled;if(!location)watchFail(502,'MEDIA');
      let target;try{target=new URL(location,current);}catch{watchFail(400,'SOURCE_URL');}
      if(probe){probe.redirectHost=target.hostname;probe.port=Number(target.port||(target.protocol==='http:'?80:443));}
      const next=watchResolveUrl(location,current).href;
      try{current=watchScopedUrl(next,env,origin,approved);}catch(error){
        if(!trusted)throw error;
        // Preserve the raw Location authority for the canonical-IP guard.
        let cdn;try{cdn=watchCdnAddress(/^[a-z][a-z0-9+.-]*:/i.test(location)?location:location.startsWith('//')?current.protocol+location:next);}catch{watchBlockedHost(error,next);}
        if(!approved.includes(cdn.origin)){if(approved.length>=5)watchFail(502,'MEDIA');approved.push(cdn.origin);}
        current=cdn;
      }
      continue;
    }
    if(response.status===416&&headers.Range)return {response,url:current.href,cdnOrigins:approved};
    if(!response.ok){
      if(probe)return {response,url:current.href,cdnOrigins:approved};
      if(fallback&&trusted&&current.href===url&&fallback.canRetry(current,response)){
        void response.body?.cancel().catch(()=>{});
        return throughOwned(current.href,false);
      }
      throw watchUpstreamError(response,'direct');
    }
    return {response,url:current.href,cdnOrigins:approved};
  }
  watchFail(502,'MEDIA');
}
function watchUpstreamError(response,transport){
  const upstreamStatus=response.status;
  void response.body?.cancel().catch(()=>{});
  console.warn('watch media upstream status='+upstreamStatus+' transport='+transport);
  return {status:502,code:'MEDIA',upstreamStatus};
}
async function watchManifest(response,limit=1024*1024) {
  if(Number(response.headers.get('content-length')||0)>limit){await response.body?.cancel();watchFail(502,'MANIFEST');}
  const reader=response.body?.getReader();if(!reader)watchFail(502,'MANIFEST');const chunks=[];let size=0;
  const deadline=Date.now()+15000;
  try {for(;;){const next=await watchReadChunk(reader,Math.max(1,deadline-Date.now()));if(next.done)break;size+=next.value.length;if(size>limit)watchFail(502,'MANIFEST');chunks.push(next.value);}}
  finally {await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let at=0;for(const part of chunks){bytes.set(part,at);at+=part.length;}
  try {return watchDecoder.decode(bytes);}catch{watchFail(502,'MANIFEST');}
}
async function watchAssetUrl(value,base,room,env,origin,externalToken,cdnOrigins,owned,assetPath) {
  let url;
  if(owned){
    try{url=env.WATCH_FALLBACK.assetURL(value,base);}catch{watchFail(502,'MANIFEST');}
  }else url=watchScopedUrl(watchResolveUrl(value,base).href,env,origin,cdnOrigins).href;
  const token=await watchSeal({url,id:room.id,revision:room.mediaRevision,expiresAt:room.expiresAt,...(cdnOrigins.length?{cdnOrigins}:{}),...(owned?{owned:true}:{})},env);
  const path=assetPath||'/api/watch/rooms/'+room.id+'/asset';
  return path+(path.includes('?')?'&':'?')+'t='+token+(externalToken?'&e='+externalToken:'');
}
async function watchRewrite(text,base,room,env,origin,externalToken,cdnOrigins=[],owned=false,assetPath) {
  if(!text.trimStart().startsWith('#EXTM3U'))watchFail(502,'MANIFEST');
  if(/\{\$/.test(text))watchFail(502,'MANIFEST');
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);if(lines.length>10000)watchFail(502,'MANIFEST');
  const result=[];let outputSize=0,assets=0;
  const add=line=>{outputSize+=line.length;if(outputSize>4*1024*1024)watchFail(502,'MANIFEST');result.push(line);};
  for(const rawLine of lines) {
    const line=rawLine.trim();
    if(line&&!line.startsWith('#')){if(++assets>4096)watchFail(502,'MANIFEST');add(await watchAssetUrl(line,base,room,env,origin,externalToken,cdnOrigins,owned,assetPath));}
    else {
      // Session data, comments, ad metadata and unknown extensions are not
      // required to decode the video and may echo provider account details.
      if(line.startsWith('#')&&!watchPlaybackTags.has(line.split(':',1)[0]))continue;
      let rewritten=line;
      for(const match of line.matchAll(/URI="([^"]+)"/g)){if(++assets>4096)watchFail(502,'MANIFEST');rewritten=rewritten.replace(match[0],'URI="'+await watchAssetUrl(match[1],base,room,env,origin,externalToken,cdnOrigins,owned,assetPath)+'"');}
      // Optional titles/comments are not needed for playback and may echo a
      // provider URL. Other URL-valued attributes are scoped as opaque assets.
      if(rewritten.startsWith('#EXTINF:'))rewritten=rewritten.split(',')[0]+',';
      for(const match of rewritten.matchAll(/([A-Z0-9-]+)="(https?:\/\/[^\"]+)"/g)){if(++assets>4096)watchFail(502,'MANIFEST');rewritten=rewritten.replace(match[0],match[1]+'="'+await watchAssetUrl(match[2],base,room,env,origin,externalToken,cdnOrigins,owned,assetPath)+'"');}
      if(/https?:\/\//i.test(rewritten))watchFail(502,'MANIFEST');
      add(rewritten);
    }
  }
  return result.join('\n');
}
async function watchReadChunk(reader,timeout=20000) {
  let timer;
  try {return await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject({status:502,code:'MEDIA'}),timeout);})]);}
  finally {clearTimeout(timer);}
}
async function watchPeek(response) {
  const reader=response.body?.getReader();if(!reader)watchFail(502,'MEDIA');
  const chunks=[];let length=0,ended=false;
  try {
    while(length<512&&!ended) {
      const next=await watchReadChunk(reader);ended=next.done;
      if(!ended){chunks.push(next.value);length+=next.value.length;}
    }
  } catch(error){await reader.cancel().catch(()=>{});throw error;}
  const prefix=new Uint8Array(Math.min(length,512));let at=0;
  for(const chunk of chunks){const take=Math.min(chunk.length,prefix.length-at);prefix.set(chunk.subarray(0,take),at);at+=take;if(at===prefix.length)break;}
  let index=0;
  const body=new ReadableStream({
    async pull(controller) {
      if(index<chunks.length){controller.enqueue(chunks[index++]);return;}
      if(ended){controller.close();return;}
      try{const next=await reader.read();if(next.done)controller.close();else controller.enqueue(next.value);}
      catch{await reader.cancel().catch(()=>{});controller.error(new Error('Media stream unavailable'));}
    },
    cancel(reason){return reader.cancel(reason);},
  });
  return {response:new Response(body,{status:response.status,headers:response.headers}),prefix};
}
function watchGuardedBody(response,check,endsAt) {
  const reader=response.body?.getReader();if(!reader)return null;let checked=Date.now();
  return new ReadableStream({
    async pull(controller) {
      try {
        if(endsAt&&Date.now()>=endsAt)watchFail(410,'ENDED');
        if(Date.now()-checked>=5000) {
          await check();
          checked=Date.now();
        }
        const next=await watchReadChunk(reader);
        if(next.done)controller.close();else controller.enqueue(next.value);
      } catch {await reader.cancel().catch(()=>{});controller.error(new Error('Media access ended'));}
    },
    cancel(reason) {return reader.cancel(reason);},
  });
}
function watchRevocableBody(response,env,id,cookieHash,revision,externalHash,externalExpiresAt) {
  return watchGuardedBody(response,async()=>{
    const [{room},guest,current]=await Promise.all([watchLoad(env,id),watchRead(env,watchGuestKey(id)),externalHash?watchRead(env,watchExternalKey(id)):null]);
    if(room.mediaRevision!==revision||!guest||!watchEqual(guest.hash,cookieHash))watchFail(410,'ENDED');
    if(externalHash&&(!current||!watchEqual(current.hash,externalHash)))watchFail(403,'TOKEN');
  },externalHash?externalExpiresAt:undefined);
}
function watchStoredSource(value,room) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['url','id','revision'].includes(key))||value.id!==room.id||!Number.isSafeInteger(value.revision)||value.revision!==room.mediaRevision)watchFail(403,'TOKEN');
  return value.url;
}
function watchDirectSource(value,kind) {
  const source=new URL(value);
  const match=/^\/(live|movie|series)\/[^/]{1,512}\/[^/]{1,512}\/([0-9]{1,15})\.(m3u8|ts|mp4|m4v|mov|mkv|webm|avi|flv|mpg|mpeg)$/i.exec(source.pathname);
  if(source.origin!==watchDirectProvider||source.username||source.password||source.search||source.hash||
     !match||match[1]!==watchDirectKinds[kind]||kind==='live'&&!/^(ts|m3u8)$/i.test(match[3]))return null;
  return {kind,id:match[2],extension:match[3].toLowerCase()};
}
async function watchDirectItem(room,env) {
  return watchDirectSource(watchStoredSource(await watchUnseal(room.source,env),room),room.kind);
}
async function watchBindGuest(env,room,hash,nonceHash,hasCookie) {
  const key=watchGuestKey(room.id);
  const matches=guest=>guest&&watchEqual(guest.hash,hash)&&(hasCookie||!nonceHash||watchEqual(guest.nonceHash,nonceHash));
  const existing=await watchRead(env,key);
  if(existing){if(!matches(existing))watchFail(409,'CLAIMED');return existing;}
  const guest={hash,...(!hasCookie&&nonceHash?{nonceHash}:{}),expiresAt:room.expiresAt};
  if(room.trial===true)guest.trialEndsAt=Math.min(room.expiresAt,Date.now()+WATCH_TRIAL_DURATION);
  // The conditional write keeps one guest across both invitation paths.
  const created=await watchPut(env,key,guest,{onlyIf:{etagDoesNotMatch:'*'}});
  if(created)return guest;
  const winner=await watchRead(env,key);
  if(!matches(winner))watchFail(409,'CLAIMED');
  return winner;
}
async function watchDirectTicket(env,room,hash) {
  return watchSeal({id:room.id,guestHash:hash,expiresAt:room.expiresAt},env,watchDirectPurpose);
}
async function watchDirectHandoff(env,room,guestHash) {
  return watchDirectPage+'#id='+room.id+'&token='+await watchDirectTicket(env,room,guestHash);
}
async function watchGuestSnapshot(env,room,state,guest) {
  const snapshot=watchPublic(room,state);
  if(guest.trialEndsAt)snapshot.trialEndsAt=guest.trialEndsAt;
  if(room.directAvailable===true)snapshot.directPageUrl=await watchDirectHandoff(env,room,guest.hash);
  return snapshot;
}
async function watchIssueMediaLink(env,origin,room,guest) {
  const {id,expiresAt}=room,issuedAt=Date.now(),revision=room.mediaRevision;
  const token=await watchSeal({id,guestHash:guest.hash,revision,issuedAt,expiresAt},env,watchExternalPurpose);
  // A media link stays bound to the current guest and source revision.
  await watchPut(env,watchExternalKey(id),{hash:await watchHash(token),guestHash:guest.hash,revision,expiresAt});
  return {mediaUrl:origin+'/api/watch/rooms/'+id+'/media?r='+revision+'&e='+token,expiresAt};
}
async function watchDirect(request,env,url,room,state) {
  const origin=request.headers.get('origin');
  if(request.method==='POST'&&origin===watchDirectSite) {
    const input=await watchBody(request,768);watchFields(input,['invite','nonce']);
    if(typeof input.invite!=='string'||!/^[A-Za-z0-9_-]{40,512}$/.test(input.invite)||!watchToken(input.nonce))watchFail(400,'INPUT');
    const invitation=await watchUnseal(input.invite,env,watchDirectInvitePurpose);
    if(invitation?.id!==room.id||invitation.expiresAt!==room.expiresAt)watchFail(403,'GUEST');
    const hash=await watchHash(await watchClaimCookie(env,room.id,input.nonce));
    await watchBindGuest(env,room,hash,await watchHash(input.nonce),false);
    return watchJson({token:await watchDirectTicket(env,room,hash)},200,watchDirectCors);
  }
  if(request.method==='POST') {
    if(origin!==url.origin)watchFail(403,'GUEST');
    const guest=await watchGuest(request,env,room.id);
    const input=await watchBody(request,128);watchFields(input,[]);
    if(!await watchDirectItem(room,env))watchFail(400,'DIRECT_SOURCE');
    return watchJson({url:await watchDirectHandoff(env,room,guest.hash)});
  }
  if(request.method!=='GET')watchFail(405,'METHOD');
  if(origin!==watchDirectSite)watchFail(403,'GUEST');
  const bearer=/^Bearer ([A-Za-z0-9_-]{40,1024})$/.exec(request.headers.get('authorization')||'');
  if(!bearer)watchFail(403,'GUEST');
  const ticket=await watchUnseal(bearer[1],env,watchDirectPurpose);
  const guest=await watchRead(env,watchGuestKey(room.id));
  if(!ticket||ticket.id!==room.id||ticket.expiresAt!==room.expiresAt||!guest||
     !watchEqual(ticket.guestHash,guest.hash))watchFail(403,'GUEST');
  if(url.search) {
    const snapshot=watchPublic(room,state);
    const mediaUrl=Number(url.searchParams.get('r'))===room.mediaRevision
      ? null : (await watchIssueMediaLink(env,url.origin,room,guest)).mediaUrl;
    return watchJson({...snapshot,mediaUrl,...(guest.trialEndsAt?{trialEndsAt:guest.trialEndsAt}:{})},200,watchDirectCors);
  }
  const item=await watchDirectItem(room,env);
  return watchJson({title:room.title,item,state,mediaRevision:room.mediaRevision,serverNow:Date.now()},200,watchDirectCors);
}

async function watchMediaResponse(request,env,origin,room,guest,assetToken,externalToken,managed) {
  let source,cdnOrigins=[],owned=false;
  if(assetToken!==null) {
    const asset=await watchUnseal(assetToken,env);
    if(!asset||typeof asset!=='object'||Array.isArray(asset)||Object.keys(asset).some(key=>!['url','id','revision','expiresAt','cdnOrigins','owned'].includes(key))||asset.id!==room.id||!Number.isSafeInteger(asset.revision)||asset.revision!==room.mediaRevision||!Number.isSafeInteger(asset.expiresAt)||asset.expiresAt!==room.expiresAt||asset.expiresAt<=Date.now())watchFail(403,'TOKEN');
    cdnOrigins=watchCdnOrigins(asset.cdnOrigins);
    if(asset.owned!==undefined&&(asset.owned!==true||cdnOrigins.length))watchFail(403,'TOKEN');
    owned=asset.owned===true;
    try{source=owned?env.WATCH_FALLBACK.assetURL(asset.url,undefined):watchScopedUrl(asset.url,env,origin,cdnOrigins).href;}catch{watchFail(403,'TOKEN');}
  } else if(managed) source=watchAllowedUrl(managed.source,env,origin).href;
  else {
    const stored=await watchUnseal(room.source,env);
    source=watchAllowedUrl(watchStoredSource(stored,room),env,origin).href;
  }
  const range=request.headers.get('range');if(range&&!/^bytes=(?:[0-9]{1,15}-[0-9]{0,15}|-[0-9]{1,15})$/.test(range))watchFail(416,'RANGE');
  const headers={Accept:'*/*','User-Agent':'Abunasser-TV-Watch/3.8'};
  const liveTransport=assetToken===null&&room.kind==='live'&&/\.(?:ts|m2ts)(?:\?|$)/i.test(source);
  if(range&&!liveTransport&&!/\.m3u8(?:\?|$)/i.test(source))headers.Range=range;
  const fetched=await watchFetch(source,env,origin,headers,request.method,cdnOrigins,{signal:request.signal,owned});let response=fetched.response;
  if(response.status===416) {
    const contentRange=response.headers.get('content-range');await response.body?.cancel();
    return new Response(null,{status:416,headers:{...watchHeaders,...(/^bytes \*\/[0-9]{1,15}$/.test(contentRange||'')?{'Content-Range':contentRange}:{})}});
  }
  let type=(response.headers.get('content-type')||'application/octet-stream').split(';')[0].trim().toLowerCase();
  let hls=/mpegurl/.test(type)||/\.m3u8(?:\?|$)/i.test(fetched.url);
  if(request.method!=='HEAD') {
    // A provider may label a playlist as octet-stream, or return an HTML login
    // error with HTTP200. Inspect a bounded prefix before exposing any bytes.
    const peeked=await watchPeek(response);response=peeked.response;
    const beginning=new TextDecoder().decode(peeked.prefix).replace(/^\uFEFF/,'').trimStart();
    if(beginning.startsWith('#EXTM3U'))hls=true;
    else if(/^(?:<!doctype\s+html|<html\b|<\?xml\b|<MPD\b|\{\s*"|\[\s*\{)/i.test(beginning)) {await response.body.cancel();watchFail(502,'MEDIA');}
    else type=watchSniffMediaType(peeked.prefix,type);
  }
  if(hls) {
    if(request.method==='HEAD'){await response.body?.cancel();return new Response(null,{headers:{...watchHeaders,'Content-Type':'application/vnd.apple.mpegurl'}});}
    const text=await watchManifest(response);
    return new Response(await watchRewrite(text,fetched.url,room,env,origin,externalToken,fetched.cdnOrigins,fetched.owned,managed?.assetPath),{headers:{...watchHeaders,'Content-Type':'application/vnd.apple.mpegurl'}});
  }
  if(!/^(?:video\/|audio\/|application\/(?:octet-stream|mp4|vnd\.apple\.mpegurl))/.test(type)){await response.body?.cancel();watchFail(502,'MEDIA');}
  const output=new Headers({...watchHeaders,'Content-Type':type,'Content-Disposition':'inline'});
  const contentRange=response.headers.get('content-range'),length=response.headers.get('content-length');
  if(/^bytes [0-9]{1,15}-[0-9]{1,15}\/[0-9]{1,15}$/.test(contentRange||''))output.set('Content-Range',contentRange);
  if(response.headers.get('accept-ranges')?.toLowerCase()==='bytes')output.set('Accept-Ranges','bytes');
  if(/^[0-9]{1,15}$/.test(length||''))output.set('Content-Length',length);
  if(request.method==='HEAD'){await response.body?.cancel();return new Response(null,{status:response.status,headers:output});}
  const body=managed
    ? watchGuardedBody(response,managed.check,room.expiresAt)
    : watchRevocableBody(response,env,room.id,guest.hash,room.mediaRevision,guest.externalHash,guest.externalExpiresAt);
  return new Response(body,{status:response.status,headers:output});
}
export function managedWatchMedia(request,env,options) {
  const url=new URL(request.url);
  const room={id:options.id,kind:options.kind,mediaRevision:1,expiresAt:options.endsAt};
  return watchMediaResponse(request,env,url.origin,room,null,url.searchParams.get('t'),null,options);
}
async function watchCheckTrialSource(request,env,origin,room) {
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(6500)]);
  const probe=new Request(request.url,{headers:{Range:'bytes=0-4095'},signal});
  const response=await watchMediaResponse(probe,env,origin,room,{hash:''},null,null);
  await response.body?.cancel();
  if(!response.ok)watchFail(502,'MEDIA');
}
function watchDiagnosticAllowed(request,env,url) {
  const key=env.WATCH_DIAGNOSTIC_KEY,until=env.WATCH_DIAGNOSTIC_UNTIL,now=Date.now();
  if(request.method!=='GET'||url.search||typeof key!=='string'||!/^[a-f0-9]{64}$/i.test(key)||typeof until!=='string'||!/^[0-9]{1,16}$/.test(until))return false;
  const deadline=Number(until);
  if(!Number.isSafeInteger(deadline)||deadline<=now||deadline>now+1800000)return false;
  return watchEqual(request.headers.get('authorization')||'','Bearer '+key);
}
async function watchDiagnostics(env,origin) {
  const list=await env.BUCKET.list({prefix:'watch-rooms/',limit:128}),records=[];
  // R2 lists by key, and room IDs are random. Inspect only one bounded page,
  // then use upload timestamps (or creation times) to choose the newest six.
  for(let offset=0;offset<list.objects.length;offset+=16) {
    const batch=await Promise.all(list.objects.slice(offset,offset+16).map(async object=>{
      if(!/^watch-rooms\/[a-f0-9-]{36}\.json$/.test(object.key))return null;
      try {
        const room=await watchRead(env,object.key);if(!room||!watchId(room.id)||object.key!==watchRoomKey(room.id))return null;
        const uploaded=object.uploaded?new Date(object.uploaded).getTime():NaN;
        return {room,time:Number.isFinite(uploaded)?uploaded:Number.isSafeInteger(room.createdAt)?room.createdAt:0};
      } catch{return null;}
    }));records.push(...batch.filter(Boolean));
  }
  const recent=records.sort((a,b)=>b.time-a.time).slice(0,6),probes=[];
  // Keep provider requests below five seconds each and at most two in flight.
  for(let offset=0;offset<recent.length;offset+=2)probes.push(...await Promise.all(recent.slice(offset,offset+2).map(async({room})=>{
    const probe={sourceHost:null,redirectHost:null,port:null,code:'UNAVAILABLE'};
    try {
      const value=watchStoredSource(await watchUnseal(room.source,env),room);
      const parsed=new URL(value);
      if(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(parsed.hostname))probe.sourceHost=parsed.hostname;
      probe.port=Number(parsed.port||(parsed.protocol==='http:'?80:443));
      const source=watchAllowedUrl(value,env,origin).href;
      const fetched=await watchFetch(source,env,origin,{Accept:'*/*','User-Agent':'Abunasser-TV-Watch/3.8',Range:'bytes=0-0'},'GET',[],{probe});
      fetched.response.body?.cancel().catch(()=>{});probe.code='HTTP_'+fetched.response.status;
    } catch(error){probe.code=['SOURCE_HOST','SOURCE_URL','TOKEN','MEDIA','MANIFEST','CONFIG','STORAGE'].includes(error?.code)?error.code:'UNAVAILABLE';}
    return probe;
  })));
  return watchJson({probes});
}

function watchTrialHostMethod(id,operation,method) {
  if(!id)return method==='POST';
  return watchId(id)&&(operation==='state'&&method==='PUT'||!operation&&method==='DELETE');
}

function watchDirectRevision(url) {
  return url.searchParams.size===1&&/^[0-9]{1,8}$/.test(url.searchParams.get('r')||'');
}

export async function watchParty(request,env) {
  const url=new URL(request.url),diagnostic=url.pathname==='/api/watch/rooms/diagnostics',match=diagnostic?[]:/^\/api\/watch\/rooms(?:\/([a-f0-9-]+)(?:\/(state|claim|sync|media|asset|external|direct))?)?$/.exec(url.pathname);
  if(diagnostic&&!watchDiagnosticAllowed(request,env,url))return watchJson({error:'المسار غير موجود.'},404);
  if(!match)return watchJson({error:'المسار غير موجود.'},404);
  if(!env.BUCKET)return watchJson({error:'خدمة المشاهدة غير متاحة الآن.',code:'CONFIG'},503);
  const origin=request.headers.get('origin'),direct=match?.[2]==='direct';
  const directRequest=direct&&origin===watchDirectSite&&['GET','POST'].includes(request.method);
  const mediaPath=['media','asset'].includes(match?.[2])&&url.searchParams.has('e');
  const shortMedia=mediaPath&&origin===watchDirectSite&&['GET','HEAD'].includes(request.method);
  const shortHost=origin===watchDirectSite&&watchTrialHostMethod(match[1],match[2],request.method);
  const cors=shortMedia?watchMediaCors:directRequest||shortHost?watchDirectCors:{};
  if(origin===watchDirectSite&&request.method==='OPTIONS'&&!url.search&&
     watchTrialHostMethod(match[1],match[2],request.headers.get('access-control-request-method')))
    return new Response(null,{status:204,headers:{...watchHeaders,...watchDirectCors,'Access-Control-Allow-Methods':'POST, PUT, DELETE','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
  if(origin===watchDirectSite&&request.method==='OPTIONS'&&watchId(match[1])) {
    const method=request.headers.get('access-control-request-method');
    if(direct&&((method==='GET'&&(!url.search||watchDirectRevision(url)))||(method==='POST'&&!url.search)))
      return new Response(null,{status:204,headers:{...watchHeaders,...watchDirectCors,'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
    if(mediaPath&&['GET','HEAD'].includes(method))
      return new Response(null,{status:204,headers:{...watchHeaders,...watchMediaCors,'Access-Control-Allow-Methods':'GET, HEAD','Access-Control-Allow-Headers':'Range'}});
  }
  if(!directRequest&&!shortMedia&&!shortHost&&(origin&&origin!==url.origin||request.headers.get('sec-fetch-site')==='cross-site'))
    return watchJson({error:'الطلب غير مسموح.'},403);
  try {
    if(diagnostic)return await watchDiagnostics(env,url.origin);
    const id=match[1],operation=match[2];
    if(!id) {
      if(request.method!=='POST')watchFail(405,'METHOD');if(url.search)watchFail(400,'INPUT');
      const input=await watchBody(request);watchFields(input,['url','title','kind','videoCodec','audioCodec','positionMs','durationMs','playing','speed','liveOffsetMs','trial']);
      if(input.trial!==undefined&&typeof input.trial!=='boolean')watchFail(400,'INPUT');
      if(shortHost&&input.trial!==true)watchFail(403,'HOST');
      const media=watchMedia({url:input.url,title:input.title,kind:input.kind,videoCodec:input.videoCodec,audioCodec:input.audioCodec},env,url.origin),state=watchPlayback(input);
      await watchCryptoKey(env);await watchCreationLimit(request,env);
      const roomId=crypto.randomUUID(),hostToken=watchRandom(),inviteToken=watchRandom(),expiresAt=Date.now()+WATCH_TTL;
      const directAvailable=!!watchDirectSource(media.url,media.kind);
      const room={id:roomId,directAvailable,title:media.title,kind:media.kind,mediaType:media.mediaType,videoCodec:media.videoCodec,audioCodec:media.audioCodec,mediaRevision:1,createdAt:Date.now(),expiresAt,hostHash:await watchHash(hostToken),inviteHash:await watchHash(inviteToken),sourceHash:await watchHash(media.url),source:await watchSeal({url:media.url,id:roomId,revision:1},env)};
      if(input.trial===true){
        await watchCheckTrialSource(request,env,url.origin,room);
        room.trial=true;
        room.createdAt=Date.now();
        state.updatedAt=room.createdAt;
      }
      await watchPut(env,watchStateKey(roomId),state);await watchPut(env,watchRoomKey(roomId),room);
      const result={id:roomId,hostToken,inviteToken,expiresAt,watchUrl:url.origin+'/watch.html#id='+roomId+'&token='+inviteToken};
      const invite=await watchSeal({id:roomId,expiresAt},env,watchDirectInvitePurpose);
      result.directInviteUrl=watchDirectPage+'#id='+roomId+'&invite='+invite;
      return watchJson(result,201,cors);
    }
    if(!watchId(id))watchFail(404,'ENDED');
    if(operation==='asset') {if(!url.searchParams.has('t')||url.searchParams.size!==(url.searchParams.has('e')?2:1)||[...url.searchParams.keys()].some(key=>!['t','e'].includes(key)))watchFail(400,'INPUT');}
    else if(operation==='media') {if(url.searchParams.size>2||[...url.searchParams.keys()].some(key=>!['r','e'].includes(key))||url.searchParams.has('r')&&!/^[0-9]{1,8}$/.test(url.searchParams.get('r')||'')||url.searchParams.getAll('e').length>1||url.searchParams.getAll('r').length>1)watchFail(400,'INPUT');}
    else if(url.search&&!(directRequest&&request.method==='GET'&&watchDirectRevision(url)))watchFail(400,'INPUT');
    const {room,state}=await watchLoad(env,id);
    if(shortHost&&room.trial!==true)watchFail(403,'HOST');
    if(operation==='direct')return await watchDirect(request,env,url,room,state);
    if(operation==='claim') {
      if(request.method!=='POST')watchFail(405,'METHOD');
      // Browser claims require an explicit same-origin Origin header.
      if(origin!==url.origin)watchFail(403,'GUEST');
      const input=await watchBody(request,512);watchFields(input,['token','nonce']);
      if(input.nonce!==undefined&&!watchToken(input.nonce))watchFail(400,'INPUT');
      if(!watchToken(input.token)||!watchEqual(await watchHash(input.token),room.inviteHash))watchFail(403,'GUEST');
      const existingCookie=watchCookie(request),nonceHash=input.nonce?await watchHash(input.nonce):null;
      const cookie=existingCookie||(input.nonce?await watchClaimCookie(env,id,input.nonce):watchRandom()),hash=await watchHash(cookie);
      // Retrying with the same browser nonce recovers a lost Set-Cookie response.
      const guest=await watchBindGuest(env,room,hash,nonceHash,!!existingCookie);
      return watchJson(await watchGuestSnapshot(env,room,state,guest),200,{'Set-Cookie':WATCH_COOKIE+'='+cookie+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+Math.max(1,Math.floor((room.expiresAt-Date.now())/1000))});
    }
    if(operation==='external') {
      if(request.method!=='POST')watchFail(405,'METHOD');
      if(origin!==url.origin)watchFail(403,'GUEST');
      const input=await watchBody(request,128);watchFields(input,[]);
      return watchJson(await watchIssueMediaLink(env,url.origin,room,await watchGuest(request,env,id)));
    }
    if(operation==='sync'||operation==='media'||operation==='asset') {
      if(!['GET','HEAD'].includes(request.method)||operation==='sync'&&request.method!=='GET')watchFail(405,'METHOD');
      const externalToken=operation!=='sync'&&url.searchParams.has('e')?url.searchParams.get('e'):null;
      const guest=externalToken!==null?await watchExternalGuest(externalToken,env,room):await watchGuest(request,env,id);
      if(operation==='sync')return watchJson(await watchGuestSnapshot(env,room,state,guest));
      const response=await watchMediaResponse(request,env,url.origin,room,guest,operation==='asset'?url.searchParams.get('t'):null,externalToken);
      if(!shortMedia)return response;
      const headers=new Headers(response.headers);
      for(const [name,value] of Object.entries(cors))headers.set(name,value);
      return new Response(response.body,{status:response.status,headers});
    }
    await watchHost(request,room);
    if(!operation&&request.method==='GET')return watchJson(watchPublic(room,state));
    if(!operation&&request.method==='DELETE'){await watchEnd(env,room);return watchJson({ok:true},200,cors);}
    if(operation==='state'&&request.method==='PUT') {
      const input=await watchBody(request);watchFields(input,['positionMs','durationMs','playing','speed','liveOffsetMs','media']);const next=watchPlayback(input);
      if(input.media) {
        const media=watchMedia(input.media,env,url.origin),hash=await watchHash(media.url);
        if(hash!==room.sourceHash){
          if(room.trial===true){await watchEnd(env,room);watchFail(410,'ENDED');}
          room.sourceHash=hash;
          room.mediaRevision++;
          room.source=await watchSeal({url:media.url,id,revision:room.mediaRevision},env);
        }
        room.title=media.title;room.kind=media.kind;room.mediaType=media.mediaType;room.videoCodec=media.videoCodec;room.audioCodec=media.audioCodec;room.directAvailable=!!watchDirectSource(media.url,media.kind);await watchPut(env,watchRoomKey(id),room);
      }
      await watchPut(env,watchStateKey(id),next);return watchJson(watchPublic(room,next),200,cors);
    }
    watchFail(405,'METHOD');
  } catch(error) {
    const status=Number.isInteger(error?.status)?error.status:503,code=error?.code||'UNAVAILABLE';
    const messages={DIRECT_SOURCE:'التشغيل باشتراك الضيف متاح لمحتوى اشتراك ابوناصر.',ENDED:'انتهت جلسة المشاهدة أو غادر صاحبها.',CLAIMED:'الرابط مرتبط بمتصفح صديق آخر. اطلب رابطًا جديدًا.',SOURCE:'المصدر غير مهيأ للمشاركة. تواصل مع الدعم.',SOURCE_HOST:'خادم اشتراكك غير مفعّل للمشاهدة المشتركة بعد. أرسل اسم خادم المصدر للدعم لتفعيله.',SOURCE_URL:'عنوان المصدر أو منفذه غير مدعوم للمشاهدة المشتركة.',MEDIA:'تعذّر تشغيل المصدر. قد يقيّد المزود الاتصالات الإضافية أو صيغة الفيديو.',MANIFEST:'صيغة قائمة البث غير مدعومة للمشاركة.',RATE:'طلبات كثيرة. انتظر قليلًا ثم حاول مجددًا.',BUSY:'خدمة المشاهدة مشغولة الآن.',HOST:'جلسة المالك غير صالحة.',GUEST:'رابط المشاهدة غير صالح أو يحتاج فتح الدعوة.',TOKEN:'انتهت صلاحية رابط الفيديو.',RANGE:'نطاق الفيديو غير صالح.',CONFIG:'خدمة المشاهدة غير مهيأة.',SIZE:'الطلب أكبر من الحد المسموح.',INPUT:'بيانات الطلب غير صالحة.',JSON:'يلزم إرسال JSON.',METHOD:'طريقة الطلب غير مدعومة.'};
    const blockedHost=code==='SOURCE_HOST'&&typeof error.blockedHost==='string'&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(error.blockedHost)?error.blockedHost:null;
    return watchJson({error:messages[code]||'تعذّر الاتصال بخدمة المشاهدة. حاول مجددًا.',code,...(blockedHost?{blockedHost}:{}),...(code==='MEDIA'&&Number.isInteger(error?.upstreamStatus)?{upstreamStatus:error.upstreamStatus}:{})},status,cors);
  }
}
