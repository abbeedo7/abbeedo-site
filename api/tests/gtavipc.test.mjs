import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import service from '../../src/gtavipc/database/worker.mjs';
import {handler} from '../gtavipc.mjs';
import {downloadGrant} from '../gta-storage.mjs';
const schema=readFileSync(new URL('../../src/gtavipc/database/schema.sql',import.meta.url),'utf8');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 const db={prepare(query){let values=[];const stmt=sql.prepare(query);return {bind(...args){values=args;return this;},first(){return stmt.get(...values);},run(){return stmt.run(...values);}};},batch(statements){sql.exec('BEGIN');try{statements.forEach(s=>s.run());sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}};
 return {sql,store:async(path,body)=>{const r=await service.fetch(new Request('https://example.invalid/'+path,{method:body?'POST':'GET',body:body?JSON.stringify(body):null}),{DB:db});if(!r.ok)throw Object.assign(Error(),{status:r.status});return r.json();}};
}
function call(fn,body,cookie,overrides={}){
 const req={method:body?'POST':'GET',body,headers:{origin:'https://www.abbeedo.com','content-type':'application/json','user-agent':'Mozilla/5.0',cookie,...overrides},socket:{remoteAddress:'198.51.100.5'}};
 const r={headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.body=JSON.parse(v);}};
 return fn(req,r).then(()=>r);
}
test('SQLite and the site API deduplicate visits and deliveries across clients and refuse unpublished or invalid downloads',async()=>{
 const {sql,store}=fixture();const env={GTAVIPC_VISITOR_SECRET:'fixture-key'};
 const sha=createHash('sha256').update('fixture').digest('hex');
 const files=[{id:'game',delivery:null},{id:'runner',delivery:{sha256:sha}},{id:'launcher',delivery:{sha256:sha}}];
 const gateway=handler({store,env,records:files,grant:async f=>{if(f.id==='launcher')throw Error('object changed');return 'https://example.invalid/runner';}});
 const a=await call(gateway,{action:'visit'});const cookie=a.headers['Set-Cookie'].split(';')[0];
 assert.equal(a.body.visits,1);
 await Promise.all([call(gateway,{action:'visit'},cookie),call(gateway,{action:'visit'})]);
 assert.equal((await call(gateway)).body.visitors,1);
 assert.equal((await call(gateway,{action:'download',file:'game'},cookie)).statusCode,409);
 assert.equal((await call(gateway,{action:'download',file:'launcher'},cookie)).statusCode,503);
 assert.equal((await call(gateway,{action:'download',file:'runner'},cookie+'bad')).statusCode,409);
 assert.equal((await call(gateway,{action:'download',file:'runner'},cookie,{'origin':'https://example.invalid'})).statusCode,403);
 assert.equal((await call(gateway,{action:'visit'},cookie,{'user-agent':'crawlerbot'})).statusCode,403);
 assert.equal((await call(gateway)).body.downloads,0);
 await Promise.all([call(gateway,{action:'download',file:'runner'},cookie),call(gateway,{action:'download',file:'runner'},cookie)]);
 assert.deepEqual((await call(gateway)).body,{visits:1,visitors:1,downloaders:1,downloads:1,files:{game:0,launcher:0,runner:1}});
 sql.exec('UPDATE deliveries SET last_request=0'); // age the fixture clock
 const baseline=(await call(gateway)).body.downloads;
 assert.equal((await call(gateway,{action:'download',file:'runner'},cookie)).body.stats.downloads,baseline+1);
 assert.equal((await call(gateway,{action:'visit'},null,{'user-agent':'Mozilla/5.0 independent client'})).body.visitors,2);
 for(let i=0;i<90;i++)await call(gateway,{action:'visit'},cookie);
 assert.equal((await call(gateway,{action:'visit'},cookie)).statusCode,429);
 sql.close();
});
test('storage only signs an object with pinned metadata and verifies its size and ETag',async()=>{
 const old=globalThis.fetch,env={GTAVIPC_R2_ACCOUNT:'a'.repeat(32),GTAVIPC_R2_BUCKET:'downloads',GTAVIPC_R2_ACCESS_KEY:'fixture-id',GTAVIPC_R2_SECRET_KEY:'fixture-secret'};
 const sha='b'.repeat(64),item={id:'runner',delivery:{filename:'runner.zip',bytes:18,sha256:sha,key:'verified/'+sha+'/runner.zip',etag:'"fixture-etag"',permissionSource:'test fixture'}};
 try{
  globalThis.fetch=async input=>{assert.equal(input.method,'HEAD');return new Response(null,{headers:{'content-length':'18',etag:'"fixture-etag"'}});};
  const url=new URL(await downloadGrant(item,env));assert.equal(url.searchParams.get('X-Amz-Expires'),'300');assert.ok(url.searchParams.get('X-Amz-Signature'));
  await assert.rejects(downloadGrant({...item,delivery:{...item.delivery,bytes:19}},env),/changed/);
  await assert.rejects(downloadGrant({...item,delivery:{...item.delivery,key:'different'}},env),/Unverified/);
 } finally{globalThis.fetch=old;}
});

test('each public card opens its own Drive source and accounts for that file without an R2 grant', async () => {
 const {sql, store} = fixture();
 const files = JSON.parse(readFileSync(new URL('../../src/gtavipc/catalog.json',import.meta.url),'utf8'));
 const {page} = await import('../../src/gtavipc/page.mjs');
 const html = page(files);
 const gateway = handler({records:files, store, env:{GTAVIPC_VISITOR_SECRET:'fixture-key'},
   grant:async () => { throw Error('unexpected R2 request'); }});
 const first = await call(gateway,{action:'visit'});
 const cookie = first.headers['Set-Cookie'].split(';')[0];
 for (const file of files) {
   const expected = 'https://drive.google.com/file/d/'+file.driveId+'/view?usp=drivesdk';
   assert.ok(html.includes('data-file="'+file.id+'" href="'+expected+'"'));
   const result = await call(gateway,{action:'download',file:file.id},cookie);
   assert.equal(result.statusCode,200);
   assert.equal(result.body.url,expected);
   assert.equal(result.body.stats.files[file.id],1);
 }
 assert.equal((await call(gateway)).body.downloads,3);
 sql.close();
});
