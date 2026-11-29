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

test('a direct handoff shares only playback metadata with the branded guest player',async()=>{
 const {guest}=fixture({WATCH_FETCH:async()=>assert.fail('handoff must not fetch media')});
 const session=await guest(),directSite='http://iphone.abbeedo.com';
 const path=session.room+'/direct';
 const post=(headers={})=>session.guestMedia(path,{Origin:origin,...headers},{method:'POST',data:{}});
 assert.equal((await session.request(path,{method:'POST',data:{},headers:{Origin:origin}})).status,403);
 const reply=await post();
 assert.equal(reply.status,200);
 const {url}=await reply.json(),handoff=new URL(url);
 assert.equal(handoff.origin,directSite);
 assert.equal(handoff.pathname,'/w/');
 assert.equal(handoff.search,'');
 const token=new URLSearchParams(handoff.hash.slice(1)).get('token');
 const headers={Origin:directSite,Authorization:'Bearer '+token,'Sec-Fetch-Site':'cross-site'};
 const denied=await session.request(path,{headers:{...headers,Origin:'https://external.example'}});
 assert.equal(denied.status,403);
 assert.equal(denied.headers.has('access-control-allow-origin'),false);
 const preflight=await session.request(path,{method:'OPTIONS',headers:{Origin:directSite,'Access-Control-Request-Method':'GET'}});
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-origin'),directSite);
 assert.equal(preflight.headers.get('access-control-allow-headers'),'Authorization, Content-Type');
 const first=await session.request(path,{headers});
 assert.equal(first.status,200);
 assert.equal(first.headers.get('access-control-allow-origin'),directSite);
 const state=await first.json();
 assert.deepEqual(state.item,{kind:'live',id:'7',extension:'ts'});
 for(const word of ['fixture-user','fixture-pass','maglobalxx','mediaUrl','hostToken','inviteToken'])assert.ok(!JSON.stringify(state).includes(word));
 assert.equal((await session.request(session.state.mediaUrl.replace('?r=1','?r=1&e='+token))).status,403);
 for(const [kind,route,id] of [['movie','movie','17'],['episode','series','19']]){
  const update=await session.request(session.room+'/state',{method:'PUT',headers:{Authorization:'Bearer '+session.hostToken},
   data:{positionMs:2200,durationMs:10000,playing:false,speed:1,liveOffsetMs:-1,
    media:{kind,title:'Fixture title',url:'http://maglobalxx.xyz:2052/'+route+'/fixture-user/fixture-pass/'+id+'.mp4'}}});
  assert.equal(update.status,200);
  const snapshot=await session.request(path,{headers}).then(r=>r.json());
  assert.deepEqual(snapshot.item,{kind,id,extension:'mp4'});
  assert.equal(snapshot.state.positionMs,2200);
  assert.equal(snapshot.state.playing,false);
 }
 await session.request(session.room,{method:'DELETE',headers:{Authorization:'Bearer '+session.hostToken}});
 const closed=await session.request(path,{headers});
 assert.equal(closed.status,410);
 assert.equal(closed.headers.get('access-control-allow-origin'),directSite);
});

test('a demo or different provider does not create a direct handoff',async()=>{
 const {guest}=fixture({WATCH_ALLOWED_HOSTS:'another.example'});
 for(const url of [origin+'/watch-demo.ts','https://another.example/live/u/p/7.ts']){
  const session=await guest(url);
  assert.equal(session.state.directAvailable,false);
  const reply=await session.guestMedia(session.room+'/direct',{Origin:origin},{method:'POST',data:{}});
  assert.equal(reply.status,400);
  assert.equal((await reply.json()).code,'DIRECT_SOURCE');
 }
});

test('the short HTTP invitation binds one guest without granting media relay access',async()=>{
 const {request}=fixture({WATCH_FETCH:async()=>assert.fail('direct invitations must not fetch media')});
 const directSite='http://iphone.abbeedo.com';
 const created=await request(root,{method:'POST',data:{url:provider+'.ts',title:'Fixture video',kind:'live',positionMs:0,durationMs:0,playing:true,speed:1,liveOffsetMs:-1}});
 assert.equal(created.status,201);
 const {id,inviteToken,hostToken,directInviteUrl}=await created.json();
 const link=new URL(directInviteUrl),parameters=new URLSearchParams(link.hash.slice(1)),invite=parameters.get('invite');
 const room=root+'/'+id,path=room+'/direct';
 assert.equal(link.origin+link.pathname,directSite+'/w/');
 assert.equal(link.search,'');
 assert.equal(parameters.get('id'),id);
 for(const word of ['fixture-user','fixture-pass',hostToken,inviteToken])assert.ok(!directInviteUrl.includes(word));
 const claim=(nonce,headers={Origin:directSite})=>request(path,{method:'POST',headers,data:{invite,nonce}});
 const preflight=await request(path,{method:'OPTIONS',headers:{Origin:directSite,'Access-Control-Request-Method':'POST'}});
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-methods'),'GET, POST');
 assert.equal((await claim('c'.repeat(64),{Origin:'http://other.example'})).status,403);
 assert.equal((await claim('invalid')).status,400);
 const nonces=['c'.repeat(64),'d'.repeat(64)];
 const results=await Promise.all(nonces.map(nonce=>claim(nonce)));
 assert.deepEqual(results.map(reply=>reply.status).sort(),[200,409]);
 assert.ok(results.every(reply=>reply.headers.get('access-control-allow-origin')===directSite));
 const winner=results.findIndex(reply=>reply.status===200);
 assert.equal(results[winner].headers.has('set-cookie'),false);
 assert.equal((await claim(nonces[winner])).status,200);
 const {token}=await results[winner].json();
 const auth={Origin:directSite,Authorization:'Bearer '+token};
 const denied=await request(room+'/claim',{method:'POST',headers:{Origin:origin},data:{token:inviteToken,nonce:'a'.repeat(64)}});
 assert.equal(denied.status,409);
 assert.equal((await request(path,{headers:{...auth,Authorization:'Bearer '+invite}})).status,403);
 assert.equal((await request(room+'/media?r=1&e='+token)).status,403);
 const reply=await request(path,{headers:auth});
 assert.equal(reply.status,200);
 assert.deepEqual((await reply.json()).item,{kind:'live',id:'7',extension:'ts'});
 assert.equal((await request(room,{method:'DELETE',headers:{Authorization:'Bearer '+hostToken}})).status,200);
 assert.equal((await claim(nonces[winner])).status,410);
});

test('a short-link guest plays an allowed source without an account and loses access when the source or room ends',async()=>{
 const demo=origin+'/watch-demo.ts',directSite='http://iphone.abbeedo.com';
 let attempts=0;
 const {request}=fixture({WATCH_FETCH:async(url)=>{
  attempts++;
  return url===demo ? new Response(media,{headers:{'content-type':'video/mp2t'}}) : new Response('Provider denied',{status:459});
 }});
 const state={positionMs:0,durationMs:0,playing:true,speed:1,liveOffsetMs:-1};
 const {id,hostToken,directInviteUrl}=await request(root,{method:'POST',data:{...state,url:demo,title:'Owned live stream',kind:'live'}}).then(reply=>reply.json());
 const room=root+'/'+id,direct=room+'/direct';
 const invite=new URLSearchParams(new URL(directInviteUrl).hash.slice(1)).get('invite');
 const claim=await request(direct,{method:'POST',headers:{Origin:directSite},data:{invite,nonce:'e'.repeat(64)}});
 assert.equal(claim.status,200);
 const {token}=await claim.json(),headers={Origin:directSite,'Sec-Fetch-Site':'cross-site'};
 const poll=r=>request(direct+'?r='+r,{headers:{...headers,Authorization:'Bearer '+token}}).then(reply=>reply.json());
 const view=await poll(0),link=new URL(view.mediaUrl);
 assert.equal(view.id,id);
 assert.equal(link.origin,origin);
 assert.equal(attempts,0);
 const path=link.pathname+link.search;
 assert.equal((await request(path,{headers:{...headers,Origin:'http://other.example'}})).status,403);
 assert.equal((await request(view.mediaUrl.split('&')[0].slice(origin.length),{headers})).status,403);
 const response=await request(path,{headers});
 assert.equal(response.status,200);
 assert.equal(response.headers.get('access-control-allow-origin'),directSite);
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),media);
 assert.equal((await poll(view.mediaRevision)).mediaUrl,null);
 assert.equal((await request(path,{headers})).status,200);
 const owner={Authorization:'Bearer '+hostToken};
 await request(room+'/state',{method:'PUT',headers:owner,data:{...state,media:{url:provider+'.ts',kind:'live',title:'Restricted source'}}});
 assert.equal((await request(path,{headers})).status,403);
 const changed=await poll(view.mediaRevision),newLink=new URL(changed.mediaUrl);
 const refused=await request(newLink.pathname+newLink.search,{headers});
 assert.equal(refused.status,502);
 assert.equal(refused.headers.get('access-control-allow-origin'),directSite);
 assert.equal((await refused.json()).upstreamStatus,459);
 assert.equal(attempts,3);
 await request(room,{method:'DELETE',headers:owner});
 assert.equal((await request(newLink.pathname+newLink.search,{headers})).status,410);
});

test('a customer trial verifies its source and expires three minutes after the first guest joins',async t=>{
 let now=Date.now(),attempts=0;
 t.mock.method(Date,'now',()=>now);
 const directSite='http://iphone.abbeedo.com',demo=origin+'/watch-demo.ts';
 const {request}=fixture({WATCH_FETCH:async(url)=>{
  attempts++;
  return url===demo ? new Response(media,{headers:{'content-type':'video/mp2t'}}) : new Response('Denied',{status:459});
 }});
 const hostOrigin={Origin:directSite,'Sec-Fetch-Site':'cross-site'};
 const state={positionMs:0,durationMs:0,playing:true,speed:1,liveOffsetMs:-1};
 const create=url=>request(root,{method:'POST',headers:hostOrigin,data:{...state,url,title:'Trial clip',kind:'live',trial:true}});
 const denied=await create(provider+'.ts');
 assert.equal(denied.status,502);
 assert.equal((await denied.json()).upstreamStatus,459);
 assert.equal(attempts,1);
 const created=await create(demo);
 assert.equal(created.status,201);
 assert.equal(created.headers.get('access-control-allow-origin'),directSite);
 assert.equal(attempts,2);
 const {id,hostToken,directInviteUrl}=await created.json(),path=root+'/'+id;
 const host={...hostOrigin,Authorization:'Bearer '+hostToken};
 const heartbeat=()=>request(path+'/state',{method:'PUT',headers:host,data:state});
 const invite=new URLSearchParams(new URL(directInviteUrl).hash.slice(1)).get('invite');
 const previous=now;
 now+=90000;
 assert.equal((await heartbeat()).status,200);
 const claim=nonce=>request(path+'/direct',{method:'POST',headers:hostOrigin,data:{invite,nonce}});
 const nonce='f'.repeat(64);
 const admitted=await claim(nonce);
 assert.equal(admitted.status,200);
 const {token}=await admitted.json(),auth={...hostOrigin,Authorization:'Bearer '+token};
 const snapshot=()=>request(path+'/direct?r=0',{headers:auth});
 const first=await snapshot().then(reply=>reply.json());
 assert.equal(first.trialEndsAt,previous+90000+180000);
 const mediaPath=new URL(first.mediaUrl);
 assert.equal((await request(mediaPath.pathname+mediaPath.search,{headers:hostOrigin})).status,200);
 now+=90000;
 assert.equal((await heartbeat()).status,200);
 assert.equal((await claim(nonce)).status,200);
 assert.equal((await snapshot().then(reply=>reply.json())).trialEndsAt,first.trialEndsAt);
 now+=90000;
 assert.equal((await heartbeat()).status,410);
 assert.equal((await snapshot()).status,410);
 assert.equal((await request(mediaPath.pathname+mediaPath.search,{headers:hostOrigin})).status,410);
 assert.equal((await claim('a'.repeat(64))).status,410);
});

test('a trial host can end playback early and a second device cannot use the invitation',async()=>{
 const directSite='http://iphone.abbeedo.com',headers={Origin:directSite},demo=origin+'/watch-demo.ts';
 const {request}=fixture({WATCH_FETCH:async()=>new Response(media,{headers:{'content-type':'video/mp2t'}})});
 const input={url:demo,title:'Trial clip',kind:'live',positionMs:0,durationMs:0,playing:true,speed:1,liveOffsetMs:-1};
 assert.equal((await request(root,{method:'POST',headers,data:input})).status,403);
 const normal=await request(root,{method:'POST',data:input}).then(r=>r.json());
 assert.equal((await request(root+'/'+normal.id,{method:'DELETE',headers:{...headers,Authorization:'Bearer '+normal.hostToken}})).status,403);
 const trial=await request(root,{method:'POST',data:{...input,trial:true},headers}).then(r=>r.json());
 const path=root+'/'+trial.id,invite=new URLSearchParams(new URL(trial.directInviteUrl).hash.slice(1)).get('invite');
 const claim=nonce=>request(path+'/direct',{method:'POST',headers,data:{invite,nonce}});
 assert.equal((await claim('a'.repeat(64))).status,200);
 assert.equal((await claim('b'.repeat(64))).status,409);
 assert.equal((await request(path,{method:'DELETE',headers})).status,403);
 assert.equal((await request(path,{method:'DELETE',headers:{...headers,Authorization:'Bearer '+trial.hostToken}})).status,200);
 assert.equal((await claim('a'.repeat(64))).status,410);
});
