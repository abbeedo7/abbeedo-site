import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {buildApplication,applicationServiceWorker} from '../scripts/build-application.mjs';
import {directLivePlaylist} from '../application/public/app/player.js';

const projectRoot=path.resolve(import.meta.dirname,'..');

test('Safari playback opens only the resolved playlist for the current provider and channel',()=>{
  const provider='http://provider.example:2052';
  const account={mode:'provider',username:'fixture',password:'x/y + '};
  const item={kind:'live',id:'live:37'};
  const address=provider+'/live/fixture/x%2Fy%20%2B%20/37.m3u8';
  const primary={sourceUrl:address.replace('.m3u8','.ts')};
  assert.equal(directLivePlaylist(item,{...primary,alternatives:[{sourceUrl:address}]},account,provider),address);
  for(const sourceUrl of [primary.sourceUrl,address+'?extra=1',address.replace('37.m3u8','38.m3u8'),address.replace('fixture','other'),address.replace('provider.example','elsewhere.example')]){
    assert.equal(directLivePlaylist(item,{sourceUrl},account,provider),null);
  }
  assert.equal(directLivePlaylist({...item,kind:'movie'},{sourceUrl:address},account,provider),null);
  assert.equal(directLivePlaylist(item,{sourceUrl:address},{...account,mode:'xtream',server:'http://elsewhere.example'},provider),null);
});

test('combined application build preserves storefront, PWA identity, required assets and isolated streaming backend',async()=>{
  const output=await fs.mkdtemp(path.join(os.tmpdir(),'abbeedo-app-build-'));
  try{
    await fs.mkdir(path.join(output,'static'),{recursive:true});await fs.writeFile(path.join(output,'static/index.html'),'owned storefront');
    const result=await buildApplication({projectRoot,outputRoot:output});
    assert.equal(await fs.readFile(path.join(output,'static/index.html'),'utf8'),'owned storefront');
    assert.ok((await fs.readFile(path.join(output,'static/app.html'),'utf8')).includes('id="app-shell"'));
    for(const name of ['manifest.webmanifest','manifest.en.webmanifest']){const manifest=JSON.parse(await fs.readFile(path.join(output,'static',name),'utf8'));assert.equal(manifest.id,'/app');assert.equal(manifest.scope,'/');assert.equal(manifest.start_url,'/app?source=installed');}
    assert.ok(result.shell.includes('/app.html'));assert.ok(!result.shell.includes('/index.html'));assert.ok(!result.shell.includes('/version.json'));
    const sw=await fs.readFile(path.join(output,'static/sw.js'),'utf8');assert.match(sw,/abunasser-offline-v1/);assert.ok(!sw.includes('indexedDB.deleteDatabase'));
    const config=JSON.parse(await fs.readFile(path.join(result.functionDir,'.vc-config.json'),'utf8'));assert.equal(config.maxDuration,300);assert.equal(config.supportsResponseStreaming,true);
    const api=await fs.readFile(path.join(result.functionDir,'index.mjs'),'utf8');assert.ok(api.includes('BLOB_READ_WRITE_TOKEN'));assert.ok(api.includes('pipeline'));
    const front=await fs.readFile(path.join(output,'static/app.html'),'utf8');assert.ok(!front.includes('BLOB_READ_WRITE_TOKEN'));
    assert.ok((await fs.readFile(path.join(output,'static/app/entry.js'),'utf8')).includes("new URL('/app',location.href).href"));
    for(const target of ['/downloads/android.apk','/downloads/windows.exe','/downloads/windows-portable.exe'])assert.ok(front.includes('href="'+target+'"'));
    const distribution=await fs.readFile(path.join(output,'static/app/distribution.js'),'utf8');assert.ok(distribution.includes('globalThis.location?.origin'));assert.ok(distribution.includes("'/api/releases'"));assert.ok(!distribution.includes('abbeedo-3.9.3.apk'));
  }finally{await fs.rm(output,{recursive:true,force:true});}
});

function worker(){const listeners=new Map(),calls=[];vm.runInNewContext(applicationServiceWorker({cache:'abunasser-apple-web-1-owned',shell:['/app.html','/app/entry.js']}),{self:{location:{origin:'https://abbeedo.com'},clients:{claim:async()=>{}},addEventListener:(name,listener)=>listeners.set(name,listener)},URL,fetch:async()=>{throw Error('offline')},caches:{match:async(url,options)=>{calls.push({url,options});return 'owned cached app';}}});return {listeners,calls};}
test('offline application navigation matches only exact app routes and the old installed query',async()=>{
  for(const route of ['/app','/app/','/app.html','/open','/?source=installed']){const w=worker();let response;w.listeners.get('fetch')({request:{method:'GET',url:'https://abbeedo.com'+route,mode:'navigate',headers:new Headers()},respondWith(value){response=value;}});assert.equal(await response,'owned cached app');assert.equal(w.calls[0].url,'/app.html');}
});
test('storefront pages, live release metadata, APIs and range requests never fall back to cached application HTML',()=>{
  for(const [route,mode,headers]of [['/','navigate',{}],['/apps','navigate',{}],['/apps?source=installed','navigate',{}],['/site-version.json','cors',{}],['/version.json','cors',{}],['/api/client','cors',{}],['/app/entry.js','cors',{range:'bytes=0-10'}]]){const w=worker();let intercepted=false;w.listeners.get('fetch')({request:{method:'GET',url:'https://abbeedo.com'+route,mode,headers:new Headers(headers)},respondWith(){intercepted=true;}});assert.equal(intercepted,false,route);}
});
test('activation removes obsolete app shell caches while retaining offline media and unrelated site caches',async()=>{
  const listeners=new Map(),removed=[];let done;vm.runInNewContext(applicationServiceWorker({cache:'abunasser-apple-web-1-current',shell:[]}),{self:{addEventListener:(name,listener)=>listeners.set(name,listener),clients:{claim:async()=>{}}},caches:{keys:async()=>['abunasser-apple-web-1-old','abunasser-apple-web-1-current','abunasser-offline-v1','another-site-cache'],delete:async name=>removed.push(name)}});listeners.get('activate')({waitUntil(value){done=value;}});await done;assert.deepEqual(removed,['abunasser-apple-web-1-old']);
});
test('application modules use current network code even when the active cache holds an older implementation',async()=>{
 const handlers=new Map(),waits=[];let response,saved=null,cacheReads=0;
 vm.runInNewContext(applicationServiceWorker({cache:'abunasser-apple-web-1-current',shell:['/app/preferences.js']}),{
  self:{location:{origin:'https://www.abbeedo.com'},addEventListener:(name,fn)=>handlers.set(name,fn)},URL,
  fetch:async()=>new Response('current shared appearance module'),
  caches:{match:async()=>{cacheReads++;return new Response('old independent appearance module');},open:async()=>({put:async(request,value)=>{saved=await value.text();}})}
 });
 handlers.get('fetch')({request:{method:'GET',url:'https://www.abbeedo.com/app/preferences.js?app-build=current',mode:'cors',headers:new Headers()},respondWith(value){response=value;},waitUntil(value){waits.push(value);}});
 assert.equal(await(await response).text(),'current shared appearance module');
 await Promise.all(waits);assert.equal(saved,'current shared appearance module');assert.equal(cacheReads,0);
});
test('offline versioned module fallback stays within the current application cache',async()=>{
 const handlers=new Map(),reads=[];let response;
 vm.runInNewContext(applicationServiceWorker({cache:'abunasser-apple-web-1-current',shell:['/app/preferences.js']}),{
  self:{location:{origin:'https://www.abbeedo.com'},addEventListener:(name,fn)=>handlers.set(name,fn)},URL,
  fetch:async()=>{throw Error('offline');},
  caches:{match:async(request,options)=>{reads.push(options);return options.ignoreSearch?new Response('owned current offline module'):undefined;}}
 });
 handlers.get('fetch')({request:{method:'GET',url:'https://www.abbeedo.com/app/preferences.js?app-build=current',mode:'cors',headers:new Headers()},respondWith(value){response=value;}});
 assert.equal(await(await response).text(),'owned current offline module');
 assert.ok(reads.length>=1);assert.ok(reads.every(options=>options.cacheName==='abunasser-apple-web-1-current'));
});

test('notification clicks keep website and app windows separate without interrupting app playback',async()=>{
 const source=await fs.readFile(path.join(projectRoot,'application/scripts/offline-service-worker.js'),'utf8');
 for(const [target,clients,expected] of [
  ['/app',[['site','/'],['app','/app']],'app'],
  ['/apps',[['app','/app'],['site','/']],'site'],
  ['/app',[['site','/']],'open:/app'],
  ['https://external.invalid/path',[['site','/'],['app','/app']],'app']
 ]){
  const handlers=new Map(),calls=[];let done;
  vm.runInNewContext(source,{URL,Headers,Response,ReadableStream,self:{location:{origin:'https://www.abbeedo.com'},addEventListener:(name,listener)=>handlers.set(name,listener),clients:{matchAll:async()=>clients.map(([id,url])=>({url:'https://www.abbeedo.com'+url,focus:async()=>calls.push(id)})),openWindow:async href=>calls.push('open:'+new URL(href).pathname)}}});
  handlers.get('notificationclick')({notification:{data:{url:target},close(){}},waitUntil(value){done=value}});await done;assert.deepEqual(calls,[expected]);
 }
});
