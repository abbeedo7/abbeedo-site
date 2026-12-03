import test from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync} from 'node:crypto';
import {routeAPI} from '../application/vercel/lib/api-router.mjs';

const origin='https://www.abbeedo.com';
const user='managed-fixture-user',password='managed-fixture-secret';
const adminPassword='fixture-admin-secret',adminEmail='owner@example.test',salt='1a2b3c4d';
const admin='/api/admin/managed-devices';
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
 const login=async()=>{
  const response=await request('/api/admin/login',{method:'POST',body:{email:adminEmail,password:adminPassword}});
  assert.equal(response.status,200);
  return cookie(response);
 };
 return {rows,request,login};
}
test('the old website cannot create customer sessions, issue trial links, or play content',async()=>{
 const {request,login}=fixture();
 const cookie=await login();
 for(const path of ['/entry','/entry?client=2','/session','/http-link','/catalog?kind=live','/media/live/7/m3u8']){
  for(const method of ['GET','POST']){
   const response=await request('/api/managed'+path,{method,cookie});
   assert.equal(response.status,410,path);
   assert.ok(!response.headers.has('set-cookie'));
  }
 }
});

test('iPhone media, signed segments and catalog entries hide the provider account and follow the assignment',async t=>{
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const {rows,request,login}=fixture(),source='http://iphone.abbeedo.com',base='/api/managed/http';
 const device=()=>request(base+'/device',{method:'POST',source,extraHeaders:{Authorization:'Device '+'a'.repeat(64)}}).then(r=>r.json());
 const pending=await device(),entry=admin+'/'+pending.code,owner=await login();
 assert.equal((await request(entry,{method:'PUT',source:origin,body:subscription})).status,401);
 assert.equal((await request(entry,{method:'PUT',source,cookie:owner,body:subscription})).status,403);
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 const active=await device(),auth={source,extraHeaders:{Authorization:'Bearer '+active.access}};
 const catalog=await request(base+'/catalog?kind=live',auth).then(r=>r.text());
 assert.match(catalog,/"id":"7"/);
 assert.equal((await request(base+'/catalog?kind=live',{...auth,source:origin})).status,403);
 const manifest=await request(base+'/media/live/7/m3u8?access='+active.access,{source});
 assert.equal(manifest.status,200);
 assert.equal(manifest.headers.get('access-control-allow-origin'),source);
 const playlist=await manifest.text(),segment=playlist.trim().split('\n').at(-1);
 for(const data of [catalog,playlist,await request(admin,{cookie:owner}).then(r=>r.text()),rows.get('managed-devices/'+pending.code+'.json').body]){
  assert.ok(!data.includes(user)&&!data.includes(password));
 }
 assert.equal(new URL(segment,origin).pathname,base+'/media/live/7/m3u8');
 assert.equal(await request(segment,{source}).then(r=>r.text()),'media');
 assert.equal((await request(segment,{source:origin})).status,403);
 for(const path of ['/movie/7/mp4','/episode/7/mp4']){
  assert.equal((await request(base+'/media'+path+'?access='+active.access,{source})).status,200);
 }
 now+=1200000;
 assert.equal((await request(segment,{source})).status,410);
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 await device();
 assert.equal((await request(segment,{source})).status,410);
 await request(entry,{method:'DELETE',cookie:owner});
 assert.equal(JSON.parse(rows.get('managed-devices/'+pending.code+'.json').body).secret,undefined);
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
 const {request,rows,login}=fixture(),source='http://iphone.abbeedo.com';
 const code='0123456789ABCDEF',owner=await login(),entry=admin+'/'+code;
 await request(entry,{method:'PUT',cookie:owner,body:subscription});
 // Previously issued claims can still be redeemed on the phone until they expire.
 const {revision}=JSON.parse(rows.get('managed-devices/'+code+'.json').body);
 const key=await crypto.subtle.importKey('raw',Buffer.from('a'.repeat(64),'hex'),'AES-GCM',false,['encrypt']);
 const issue=async purpose=>{
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(purpose)},key,Buffer.from(JSON.stringify({code,revision,expiresAt:now+90000})));
  return Buffer.from(iv).toString('base64url')+'.'+Buffer.from(bytes).toString('base64url');
 };
 const token=await issue('abbeedo iphone device claim v1'),ordinary=await issue('abbeedo managed http preview v1');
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
