import test from 'node:test';
import assert from 'node:assert/strict';
import {handleClient,handleClientMedia} from '../application/worker/client-api.mjs';

const origin='https://www.abbeedo.com';
const account={mode:'xtream',server:'https://provider.example',username:'fixture-user',password:'fixture-secret'};
const message='حماية مصدر الاشتراك منعت الاتصال قبل إتمام تسجيل الدخول (HTTP 403). تواصل مع مزود الاشتراك للسماح بالاتصال أو توفير رابط HTTPS متوافق.';
const privateBody='https://provider.example/?username=fixture-user&password=fixture-secret upstream detail';
const clientRequest=input=>new Request(origin+'/api/client',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
function fixture(status,headers){return {CLIENT_ALLOWED_HOSTS:'provider.example',CLIENT_SECRET:'c'.repeat(64),CLIENT_FETCH:async()=>new Response(privateBody,{status,headers})};}
async function assertSafe(response,{status=502,code='UPSTREAM_BLOCKED',httpStatus=403}={}){
 assert.equal(response.status,status);const body=await response.text(),data=JSON.parse(body);
 assert.equal(data.code,code);assert.equal(data.httpStatus,httpStatus);
 if(code==='UPSTREAM_BLOCKED')assert.equal(data.error,message);
 for(const secret of ['provider.example','fixture-user','fixture-secret','upstream detail'])assert.equal(body.includes(secret),false,secret);
 assert.match(response.headers.get('cache-control'),/no-store/);
}

test('source policy rejection requires Cloudflare HTTP403 plus HTML or an explicit mitigation header',async()=>{
 for(const headers of [
  {server:'cloudflare','content-type':'text/html; charset=UTF-8'},
  {server:'CloudFlare','content-type':'application/xhtml+xml'},
  {server:'cloudflare','content-type':'text/plain','cf-mitigated':'challenge'},
 ])await assertSafe(await handleClient(clientRequest({op:'auth',account}),fixture(403,headers)));
});

test('ordinary unauthorized and JSON forbidden responses retain the generic upstream error',async()=>{
 for(const [status,headers] of [
  [401,{server:'cloudflare','content-type':'text/html'}],
  [403,{server:'cloudflare','content-type':'application/json'}],
  [403,{server:'nginx','content-type':'text/html'}],
  [403,{'content-type':'text/html'}],
  [403,{server:'cloudflare','content-type':'text/plain','cf-mitigated':''}],
 ])await assertSafe(await handleClient(clientRequest({op:'auth',account}),fixture(status,headers)),{code:'UPSTREAM_HTTP',httpStatus:status});
});

test('streaming provider catalogues report a blocked source before opening NDJSON',async()=>{
 const env=fixture(403,{server:'cloudflare','content-type':'text/html'});
 const response=await handleClient(clientRequest({op:'catalog',kind:'live',account}),env);
 assert.match(response.headers.get('content-type'),/application\/json/);
 await assertSafe(response);
});

test('media uses the same source policy classification and preserves ordinary HTTP errors',async()=>{
 for(const [upstreamStatus,headers,status,code] of [
  [403,{server:'cloudflare','content-type':'text/html'},502,'UPSTREAM_BLOCKED'],
  [403,{server:'cloudflare','content-type':'application/json'},403,'MEDIA_HTTP'],
  [401,{server:'cloudflare','content-type':'text/html'},401,'MEDIA_HTTP'],
  [459,{'content-type':'text/plain'},459,'MEDIA_HTTP'],
 ]){
  const env=fixture(upstreamStatus,headers);
  const resolution=await handleClient(clientRequest({op:'resolve',account,kind:'movie',id:'7'}),env);
  assert.equal(resolution.status,200);const data=await resolution.json();
  await assertSafe(await handleClientMedia(new Request(data.url),env),{status,code,httpStatus:upstreamStatus});
 }
});

test('provider account rejection remains an authentication error',async()=>{
 const env={CLIENT_ALLOWED_HOSTS:'provider.example',CLIENT_FETCH:async()=>Response.json({user_info:{auth:0,status:'Disabled'}})};
 const response=await handleClient(clientRequest({op:'auth',account}),env);
 assert.equal(response.status,401);assert.equal((await response.json()).code,'AUTH');
});

test('HLS byte probes return a full playlist while segment ranges are forwarded',async()=>{
 const ranges=[];
 const env={CLIENT_SECRET:'c'.repeat(64),CLIENT_FETCH:async(url,{headers})=>{
  const incoming=new Headers(headers).get('range');
  ranges.push(incoming);
  if(url.endsWith('watch-demo.m3u8')){
   if(incoming)return new Response('#E',{status:206,headers:{'Content-Type':'application/vnd.apple.mpegurl'}});
   return new Response('#EXTM3U\n#EXTINF:2,\nwatch-demo0.ts\n#EXT-X-ENDLIST\n',{headers:{'Content-Type':'application/vnd.apple.mpegurl'}});
  }
  return new Response(new Uint8Array([71,2]),{status:206,headers:{'Content-Type':'video/mp2t','Content-Range':'bytes 0-1/500'}});
 }};
 const data=await (await handleClient(clientRequest({op:'resolve',kind:'live',account:{mode:'direct',url:origin+'/watch-demo.m3u8'}}),env)).json();
 const playlist=await handleClientMedia(new Request(data.url,{headers:{Range:'bytes=0-1'}}),env);
 assert.equal(playlist.status,200);
 const segment=(await playlist.text()).split('\n').find(line=>line.startsWith(origin+'/api/media?'));
 assert.ok(segment);
 const response=await handleClientMedia(new Request(segment,{headers:{Range:'bytes=0-1'}}),env);
 assert.equal(response.status,206);
 assert.equal(response.headers.get('content-range'),'bytes 0-1/500');
 assert.deepEqual(ranges,[null,'bytes=0-1']);
});
