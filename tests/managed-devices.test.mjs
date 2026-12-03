import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync} from 'node:crypto';
import {routeAPI} from '../application/vercel/lib/api-router.mjs';

const origin='https://www.abbeedo.com';
const user='managed-fixture-user',password='managed-fixture-secret';
const adminPassword='fixture-admin-secret',adminEmail='owner@example.test',salt='1a2b3c4d';
const admin='/api/admin/managed-devices',session='/api/managed/session';
const media='/api/managed/media/live/7/m3u8';
const subscription={name:'عميل تجريبي',server:'',username:user,password,minutes:20};

function fixture(){
 const rows=new Map();
 let next=0;
 const env={
  CLIENT_SECRET:'a'.repeat(64),RELAY_KEY:'b'.repeat(64),ADMIN_LOGIN_EMAIL:adminEmail,ADMIN_PASSWORD_SALT:salt,
  ADMIN_PASSWORD_HASH:pbkdf2Sync(adminPassword,Buffer.from(salt,'hex'),100000,32,'sha256').toString('hex'),
  BUCKET:{
   async get(key){const entry=rows.get(key);return entry?{etag:entry.etag,json:()=>JSON.parse(entry.body)}:null;},
   async put(key,body,{onlyIf}={}){
    const previous=rows.get(key);
    if((onlyIf?.etagMatches&&onlyIf.etagMatches!==previous?.etag)||(onlyIf?.etagDoesNotMatch==='*'&&previous))return null;
    const entry={body,etag:String(++next)};
    rows.set(key,entry);return entry;
   },
   async delete(key){rows.delete(key);},
   async list({prefix}){return {objects:[...rows.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key})),truncated:false};},
  },
  async CLIENT_FETCH(address){
   const url=new URL(address);
   assert.equal(url.searchParams.get('username'),user);
   assert.equal(url.searchParams.get('password'),password);
   if(url.searchParams.get('action')==='get_live_categories')return Response.json([{category_id:1,category_name:'Test'}]);
   return Response.json([{stream_id:7,category_id:1,name:'Test channel '+user,stream_icon:'http://fixture.invalid/'+password}]);
  },
  async WATCH_FETCH(address){
   const url=new URL(address);
   assert.ok(url.pathname.includes(user+'/'));
   if(url.pathname.endsWith('.m3u8'))return new Response('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:1,'+password+'\nsegment0.ts\n',
      {headers:{'Content-Type':'application/vnd.apple.mpegurl'}});
   return new Response('media',{headers:{'Content-Type':'video/mp2t'}});
  },
 };
 const request=(path,{method='GET',body,cookie,source=origin,extraHeaders={}}={})=>routeAPI(new Request(origin+path,{
  method,headers:{Origin:source,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{}),...extraHeaders},
  ...(body?{body:JSON.stringify(body)}:{}),
 }),env);
 const cookie=response=>response.headers.get('set-cookie').split(';')[0];
 const activate=async()=>{
  const response=await request(session,{method:'POST'});
  const data=await response.json();
  assert.equal(data.status,'pending');
  return {code:data.code,device:cookie(response)};
 };
 const login=async()=>{
  const response=await request('/api/admin/login',{method:'POST',body:{email:adminEmail,password:adminPassword}});
  assert.equal(response.status,200);
  return cookie(response);
 };
 return {rows,request,activate,login};
}
test('a managed subscription is encrypted at rest and only the assigned browser can play or load it',async()=>{
 const {rows,request,activate,login}=fixture();
 const {code,device}=await activate();
 const {device:other}=await activate(),owner=await login();
 assert.equal(code,createHash('sha256').update(device.split('=')[1]).digest('hex').slice(0,16).toUpperCase());
 const entry=admin+'/'+code;
 assert.equal((await request(entry,{method:'PUT',cookie:device,body:subscription})).status,401);
 assert.equal((await request(entry,{method:'PUT',cookie:owner,source:'https://external.test',body:subscription})).status,403);
 assert.equal((await request(entry,{method:'PUT',cookie:owner,body:subscription})).status,200);
 assert.equal((await request(media,{cookie:device})).status,410);
 const started=await request(session,{method:'POST',cookie:device}).then(r=>r.json());
 assert.equal(started.status,'active');
 assert.ok(started.endsAt>=Date.now()+1199900);
 assert.equal((await request(media,{cookie:other})).status,410);
 const list=await request(admin,{cookie:owner}).then(r=>r.text());
 const catalog=await request('/api/managed/catalog?kind=live',{cookie:device}).then(r=>r.text());
 assert.match(catalog,/"id":"7"/);
 for(const body of [list,catalog,rows.get('managed-devices/'+code+'.json').body]){
  assert.ok(!body.includes(user));
  assert.ok(!body.includes(password));
 }
 const manifest=await request(media,{cookie:device});
 assert.equal(manifest.status,200);
 const hls=await manifest.text();
 assert.ok(!hls.includes(user)&&!hls.includes(password));
 const segment=hls.trim().split('\n').at(-1);
 assert.match(segment,/^\/api\/managed\/media\/live\/7\/m3u8\?t=[A-Za-z0-9_-]+$/);
 assert.equal(await request(segment,{cookie:device}).then(r=>r.text()),'media');
 assert.equal((await request(segment,{cookie:other})).status,410);
 assert.equal((await request(entry,{method:'DELETE',cookie:owner})).status,200);
 assert.equal((await request(segment,{cookie:device})).status,410);
 assert.equal((await request(session,{method:'POST',cookie:device}).then(r=>r.json())).status,'revoked');
 assert.equal(JSON.parse(rows.get('managed-devices/'+code+'.json').body).secret,undefined);
});
test('an expired assignment stays closed and signed segments remain invalid after reassignment',async t=>{
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const {request,activate,login}=fixture();
 const {code,device}=await activate(),owner=await login(),entry=admin+'/'+code;
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 const first=await request(session,{method:'POST',cookie:device}).then(r=>r.json());
 const segment=(await request(media,{cookie:device}).then(r=>r.text())).trim().split('\n').at(-1);
 now+=1200000;
 const ended=await request(session,{method:'POST',cookie:device}).then(r=>r.json());
 assert.equal(ended.status,'expired');
 assert.equal(ended.endsAt,first.endsAt);
 assert.equal((await request(segment,{cookie:device})).status,410);
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 await request(session,{method:'POST',cookie:device});
 assert.equal((await request(segment,{cookie:device})).status,403);
});

test('the iPhone HTTP preview uses a short-lived read-only capability for the existing device',async t=>{
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const {request,activate,login}=fixture();
 const {code,device}=await activate(),owner=await login();
 const entry=admin+'/'+code,httpSite='http://iphone.abbeedo.com';
 const httpSession='/api/managed/http/session';
 const issue='/api/managed/http-link';
 assert.equal((await request(issue,{method:'POST'})).status,403);
 assert.equal((await request(entry,{method:'PUT',cookie:owner,body:subscription})).status,200);
 await request(session,{method:'POST',cookie:device});
 const issued=await request(issue,{method:'POST',cookie:device});
 assert.equal(issued.status,200);
 const {url}=await issued.json(),destination=new URL(url);
 assert.equal(destination.origin+destination.pathname,httpSite+'/managed/');
 assert.ok(!url.includes(user)&&!url.includes(password));
 const ticket=new URLSearchParams(destination.hash.slice(1)).get('access');
 const auth={Authorization:'Bearer '+ticket};
 const preview={source:httpSite,extraHeaders:auth};
 assert.equal((await request(httpSession,{...preview,source:'http://outside.test'})).status,403);
 assert.equal((await request(issue,{...preview,method:'POST',cookie:device})).status,403);
 assert.equal((await request('/api/managed/catalog?kind=live',{extraHeaders:auth})).status,403);
 const snapshot=await request(httpSession,preview).then(r=>r.json());
 assert.equal(snapshot.code,code);
 assert.equal(snapshot.endsAt,now+600000);
 const catalog=await request('/api/managed/http/catalog?kind=live',preview);
 assert.equal(catalog.status,200);
 assert.equal(catalog.headers.get('access-control-allow-origin'),httpSite);
 assert.ok(!(await catalog.text()).includes(user));
 const path=media.replace('/managed/','/managed/http/')+'?access='+ticket;
 const preflight=await request(path,{method:'OPTIONS',source:httpSite,extraHeaders:{'Access-Control-Request-Method':'GET'}});
 assert.equal(preflight.status,204);
 const response=await request(path,{source:httpSite});
 assert.equal(response.status,200);
 const manifest=await response.text();
 const segment=manifest.trim().split('\n').at(-1);
 assert.match(segment,/^\/api\/managed\/http\/media\//);
 assert.ok(!manifest.includes(password));
 assert.equal((await request(segment,{source:httpSite})).status,200);
 now+=600000;
 assert.equal((await request(httpSession,preview)).status,410);
 assert.equal((await request(segment,{source:httpSite})).status,410);
 const next=await request(issue,{method:'POST',cookie:device}).then(r=>r.json());
 const nextTicket=new URLSearchParams(new URL(next.url).hash.slice(1)).get('access');
 await request(entry,{method:'DELETE',cookie:owner});
 assert.equal((await request(httpSession,{source:httpSite,extraHeaders:{Authorization:'Bearer '+nextTicket}})).status,410);
});

test('the iPhone customer entry preserves the device through activation, playback and revocation',async()=>{
 const {request,login}=fixture(),source='http://iphone.abbeedo.com';
 const bootstrap='/api/managed/entry',client='/api/managed/http';
 const getGrant=async cookie=>{
  const response=await request(bootstrap,{method:'POST',cookie});
  assert.equal(response.status,200);
  const {url}=await response.json(),link=new URL(url);
  assert.equal(link.origin+link.pathname,source+'/managed/');
  const ticket=new URLSearchParams(link.hash.slice(1)).get('access');
  assert.ok(ticket);
  return {ticket,cookie:response.headers.get('set-cookie')?.split(';')[0]||cookie,
   auth:{source,extraHeaders:{Authorization:'Bearer '+ticket}}};
 };
 const status=grant=>request(client+'/session?client=1',grant.auth).then(r=>r.json());
 assert.equal((await request(bootstrap,{method:'POST',source})).status,403);
 const waiting=await getGrant(),other=await getGrant();
 const first=await status(waiting);
 assert.equal(first.status,'pending');
 assert.notEqual((await status(other)).code,first.code);
 const existing=await request(session,{method:'POST',cookie:waiting.cookie}).then(r=>r.json());
 assert.equal(existing.code,first.code);
 assert.equal((await request(client+'/catalog?kind=live',waiting.auth)).status,403);
 const owner=await login(),assignment=admin+'/'+first.code;
 await request(assignment,{method:'PUT',cookie:owner,body:subscription});
 assert.equal((await status(waiting)).renew,true);
 assert.equal((await request(client+'/session',waiting.auth)).status,410);
 const stream=grant=>client+'/media/live/7/m3u8?access='+grant.ticket;
 assert.equal((await request(stream(waiting),{source})).status,403);
 const active=await getGrant(waiting.cookie),current=await status(active);
 assert.equal(current.code,first.code);
 assert.equal(current.status,'active');
 assert.ok(current.endsAt-current.serverNow>19*60*1000);
 for(const path of ['/live/7/m3u8','/movie/7/mp4','/episode/7/mp4']){
  const media=await request(client+'/media'+path+'?access='+active.ticket,{source});
  assert.equal(media.status,200);
  assert.ok(!(await media.text()).includes(password));
 }
 assert.equal((await request(assignment,{method:'DELETE',cookie:owner})).status,200);
 assert.equal((await request(stream(active),{source})).status,410);
 assert.equal((await status(await getGrant(waiting.cookie))).status,'revoked');
 assert.equal((await status(other)).status,'pending');
});

test('an iPhone installation can register, activate, play and lose access entirely on its own page',async t=>{
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const {request,login}=fixture(),source='http://iphone.abbeedo.com',base='/api/managed/http';
 const options={source,method:'POST',extraHeaders:{Authorization:'Device '+'a'.repeat(64)}};
 const device=()=>request(base+'/device',options).then(r=>r.json());
 const preflight=await request(base+'/device',{method:'OPTIONS',source,extraHeaders:{'Access-Control-Request-Method':'POST'}});
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-origin'),source);
 assert.equal((await request(base+'/device',{...options,source:origin})).status,403);
 assert.equal((await request(base+'/device',{...options,extraHeaders:{Authorization:'Device DEADBEEFDEADBEEF'}})).status,403);
 const pending=await device(),entry=admin+'/'+pending.code,owner=await login();
 assert.equal(pending.status,'pending');
 assert.ok(!pending.access);
 assert.equal((await device()).code,pending.code);
 const other=await request(base+'/device',{...options,extraHeaders:{Authorization:'Device '+'b'.repeat(64)}}).then(r=>r.json());
 assert.notEqual(other.code,pending.code);
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 const active=await device(),path=base+'/media/movie/7/mp4?access='+active.access;
 assert.equal(active.code,pending.code);
 assert.equal(active.endsAt,now+1200000);
 assert.equal((await request(path,{source})).status,200);
 assert.equal((await request(base+'/catalog?kind=live',{source,extraHeaders:{Authorization:'Bearer '+active.access}})).status,200);
 assert.equal((await request(base+'/catalog?kind=live',options)).status,405);
 now+=1200001;
 assert.equal((await device()).status,'expired');
 assert.equal((await request(path,{source})).status,410);
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 assert.equal((await device()).status,'active');
 assert.equal((await request(path,{source})).status,410);
 await request(entry,{method:'DELETE',cookie:owner});
 assert.equal((await device()).status,'revoked');
});

test('an existing active device can link one iPhone installation without upgrading an ordinary viewing ticket',async t=>{
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const {request,activate,login}=fixture(),source='http://iphone.abbeedo.com';
 const {code,device:cookie}=await activate(),owner=await login(),entry=admin+'/'+code;
 const issue=()=>request('/api/managed/entry?client=2',{method:'POST',cookie}).then(r=>r.json());
 assert.equal((await issue()).url,source+'/managed/');
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 const url=new URL((await issue()).url),params=new URLSearchParams(url.hash.slice(1));
 const token=params.get('claim'),ordinary=params.get('access');
 const session=(key,headers)=>request('/api/managed/http/device',{method:'POST',source,extraHeaders:{Authorization:'Device '+key.repeat(64),...headers}});
 assert.equal((await session('c',{'X-Device-Claim':ordinary})).status,403);
 assert.equal((await session('c',{'X-Device-Code':code})).status,403);
 const migrated=await session('c',{'X-Device-Claim':token}).then(r=>r.json());
 assert.equal(migrated.code,code);
 assert.equal(migrated.status,'active');
 assert.equal((await session('d',{'X-Device-Claim':token})).status,403);
 now+=91000;
 assert.equal((await session('c',{'X-Device-Claim':token})).status,403);
 const linked={'X-Device-Code':code};
 assert.equal((await session('c',linked).then(r=>r.json())).code,code);
 await request(entry,{method:'DELETE',cookie:owner});
 assert.equal((await session('c',linked).then(r=>r.json())).status,'revoked');
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 assert.equal((await session('c',linked).then(r=>r.json())).status,'active');
 assert.equal((await session('d',linked)).status,403);
});
