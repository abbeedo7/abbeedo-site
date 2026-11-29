import test from 'node:test';
import assert from 'node:assert/strict';
import {routeAPI} from '../application/vercel/lib/api-router.mjs';

const origin='https://www.abbeedo.com';
const root='/api/watch/rooms';
const provider='http://maglobalxx.xyz:2052/live/fixture-user/fixture-pass/7';
const owned='https://abunasser-apple-web.m05871268.chatgpt.site';
const mediaToken=letter=>owned+'/api/media?t='+letter.repeat(48);
const edgeBlock=()=>new Response('Source edge response',{status:403,headers:{server:'cloudflare','content-type':'text/html'}});
const media=Uint8Array.from({length:512},(_,index)=>index%188===0?0x47:0);

function bucket(){
 const rows=new Map();
 return {
  async get(key){return rows.has(key)?{json:()=>JSON.parse(rows.get(key))}:null;},
  async put(key,body,options){if(options?.onlyIf&&rows.has(key))return null;rows.set(key,body);return {key};},
  async list({prefix}){return {objects:[...rows.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key})),truncated:false};},
  async delete(key){rows.delete(key);},
 };
}

function fixture(settings={}){
 const env={BUCKET:bucket(),RELAY_KEY:'b'.repeat(64),CLIENT_FALLBACK_ORIGIN:owned,...settings};
 const request=(path,{method='GET',data,headers={},signal}={})=>routeAPI(new Request(origin+path,{method,
  headers:{...(data?{'Content-Type':'application/json'}:{}),...headers},body:data?JSON.stringify(data):undefined,signal}),env);
 async function guest(source=provider+'.ts'){
  const created=await request(root,{method:'POST',data:{url:source,title:'Fixture video',kind:'live',positionMs:0,durationMs:0,playing:true,speed:1,liveOffsetMs:-1}});
  assert.equal(created.status,201);
  const {id,inviteToken,hostToken,watchUrl}=await created.json();
  assert.ok(watchUrl.startsWith(origin+'/watch.html#'));
  for(const word of ['fixture-user','fixture-pass',owned,hostToken])assert.ok(!watchUrl.includes(word));
  const room=root+'/'+id;
  const claimed=await request(room+'/claim',{method:'POST',headers:{Origin:origin},data:{token:inviteToken,nonce:'c'.repeat(64)}});
  assert.equal(claimed.status,200);
  const state=await claimed.json(),cookie=claimed.headers.get('set-cookie').split(';')[0];
  const guestMedia=(path=state.mediaUrl,headers={},options={})=>request(path,{...options,headers:{Cookie:cookie,...headers}});
  return {request,guestMedia,state,room,hostToken};
 }
 return {request,guest};
}

test('a live TS room advertises its container and streams without a provider Range',async()=>{
 let calls=0;
 const {guest}=fixture({WATCH_FETCH:async(url,opts)=>{
  calls++;
  assert.equal(url,provider+'.ts');
  assert.equal(new Headers(opts.headers).has('range'),false);
  return new Response(media,{headers:{'content-type':'application/octet-stream'}});
 }});
 const session=await guest();
 assert.equal(session.state.mediaType,'video/mp2t');
 assert.equal((await session.request(session.state.mediaUrl)).status,403);
 assert.equal(calls,0);
 const response=await session.guestMedia(undefined,{Range:'bytes=0-4095'});
 assert.equal(response.status,200);
 assert.equal(response.headers.get('content-type'),'video/mp2t');
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),media);
 assert.equal(calls,1);
});

test('a classified edge rejection for the pinned provider can use the owned transport',async()=>{
 const calls=[];
 const {guest}=fixture({
  WATCH_FETCH:async()=>edgeBlock(),
  CLIENT_FALLBACK_FETCH:async(url,options)=>{
   calls.push(url);
   assert.equal(new URL(url).origin,owned);
   const headers=new Headers(options.headers);
   assert.equal(headers.has('cookie'),false);
   assert.equal(headers.has('authorization'),false);
   assert.equal(headers.has('range'),false);
   if(url===owned+'/api/client'){
    const input=JSON.parse(options.body);
    assert.equal(input.account.url,provider+'.ts');
    return Response.json({url:mediaToken('T')});
   }
   return new Response(media,{headers:{'content-type':'video/mp2t','set-cookie':'upstream=private'}});
  },
 });
 const session=await guest(),response=await session.guestMedia();
 assert.equal(response.status,200);
 assert.equal(response.headers.has('set-cookie'),false);
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),media);
 assert.deepEqual(calls,[owned+'/api/client',mediaToken('T')]);
});

test('provider authentication and connection refusals are not retried and return only a status',async()=>{
 for(const status of [401,403,429,459]){
  const {guest}=fixture({
   WATCH_FETCH:async()=>Response.json({private:'must-not-leak'},{status,headers:{server:'cloudflare'}}),
   CLIENT_FALLBACK_FETCH:async()=>assert.fail('provider refusal must not be retried'),
  });
  const session=await guest(),result=await session.guestMedia();
  assert.equal(result.status,502);
  const data=await result.json();
  assert.equal(data.code,'MEDIA');
  assert.equal(data.upstreamStatus,status);
  assert.equal(JSON.stringify(data).includes('must-not-leak'),false);
 }
});

test('a relayed HLS playlist keeps segments inside signed room assets',async()=>{
 const {guest}=fixture({
  WATCH_FETCH:async()=>edgeBlock(),
  CLIENT_FALLBACK_FETCH:async(url,options)=>{
   if(url===owned+'/api/client')return Response.json({url:mediaToken('M')});
   if(url===mediaToken('M'))return new Response('#EXTM3U\n#EXTINF:2,\n'+mediaToken('S')+'\n#EXT-X-ENDLIST\n',
    {headers:{'content-type':'application/vnd.apple.mpegurl'}});
   assert.equal(url,mediaToken('S'));
   assert.equal(new Headers(options.headers).get('range'),'bytes=0-511');
   return new Response(media,{status:206,headers:{'content-type':'video/mp2t','content-range':'bytes 0-511/512'}});
  },
 });
 const session=await guest(provider+'.m3u8'),manifest=await session.guestMedia().then(r=>r.text());
 assert.ok(!manifest.includes(owned));
 const asset=manifest.split('\n').find(line=>line.startsWith(session.room+'/asset?t='));
 assert.ok(asset);
 assert.equal((await session.request(asset)).status,403);
 const result=await session.guestMedia(asset,{Range:'bytes=0-511'});
 assert.equal(result.status,206);
 assert.deepEqual(new Uint8Array(await result.arrayBuffer()),media);
 await session.request(session.room,{method:'DELETE',headers:{Authorization:'Bearer '+session.hostToken}});
 assert.equal((await session.guestMedia(asset)).status,410);
});
