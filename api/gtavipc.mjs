import {createHmac,timingSafeEqual} from 'node:crypto';
import catalog from '../src/gtavipc/catalog.json' with {type:'json'};
import {drivePage} from '../src/gtavipc/drive.mjs';
import {downloadGrant} from './gta-storage.mjs';

const databaseOrigin='https://abbeedo-gtavipc-metrics.glazedbetta16.chatgpt.site';
const allowedOrigins=new Set(['https://www.abbeedo.com','https://abbeedo.com']);
const robot=/bot\b|crawler|spider|headless|preview|prerender|curl\/|wget\/|python-requests/i;
const sign=(secret,s)=>createHmac('sha256',secret).update(s).digest('hex');
function cookieId(req,secret) {
  const value=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-gta-visitor=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/);
  return value && timingSafeEqual(Buffer.from(value[2]),Buffer.from(sign(secret,'cookie:'+value[1]))) ? value[1] : '';
}
async function requestBody(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type']||'')) return null;
  if (req.body!==undefined) {
    const s=typeof req.body==='string'?req.body:JSON.stringify(req.body);
    return s.length<=300?JSON.parse(s):null;
  }
  const chunks=[];let length=0;
  for await (const chunk of req) {length+=Buffer.byteLength(chunk);if(length>300)return null;chunks.push(Buffer.from(chunk));}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function database(path,body,env) {
  if (!env.GTAVIPC_METRICS_TOKEN) throw new Error('Database not configured');
  const result=await fetch(databaseOrigin+'/'+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(5500),headers:{'OAI-Sites-Authorization':'Bearer '+env.GTAVIPC_METRICS_TOKEN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  if (!result.ok) throw Object.assign(new Error('Statistics unavailable'),{status:[409,429].includes(result.status)?result.status:503});
  const data=await result.json();
  if (![data.visits,data.visitors,data.downloaders,data.downloads,...catalog.map(f=>data.files?.[f.id])].every(n=>Number.isSafeInteger(n)&&n>=0)) throw new Error('Invalid counters');
  return data;
}
export function handler({records=catalog,store=database,grant=downloadGrant,env=process.env}={}) {
  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
    const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
    try {
      if (req.method==='GET') {
        const stats=await store('stats',null,env);
        res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=10');
        return send(200,stats);
      }
      if (req.method!=='POST') {res.setHeader('Allow','GET, POST');return send(405,{error:'method'});}
      if (!allowedOrigins.has(req.headers.origin) || req.headers['sec-fetch-site']==='cross-site') return send(403,{error:'origin'});
      const body=await requestBody(req).catch(()=>null);
      if (!body || !['visit','download'].includes(body.action)) return send(400,{error:'request'});
      const ua=(req.headers['user-agent']||'').slice(0,512);
      if (!ua || robot.test(ua) || /prefetch|prerender/i.test([req.headers.purpose,req.headers['sec-purpose']].join(' '))) return send(403,{error:'automated'});
      const secret=env.GTAVIPC_VISITOR_SECRET;
      if (!secret) return send(503,{error:'unavailable'});
      const ip=String(req.headers['x-vercel-forwarded-for']||req.headers['x-real-ip']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();
      const day=Math.floor(Date.now()/86400000);
      const network=sign(secret,'network:'+day+':'+ip);
      const known=cookieId(req,secret);
      if (body.action==='visit') {
        const visitor=known || sign(secret,'enrol:'+network+':'+ua);
        const stats=await store('visit',{visitor,network},env);
        if (!known) res.setHeader('Set-Cookie','__Host-gta-visitor='+visitor+'.'+sign(secret,'cookie:'+visitor)+'; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax');
        return send(200,stats);
      }
      const file=records.find(item=>item.id===body.file);
      if (!file) return send(404,{error:'file'});
      const source=drivePage(file);
      if (!source && !file.delivery) return send(409,{error:'not_available'});
      if (!known) return send(409,{error:'visit_required'});
      const url=source ?? await grant(file,env);
      const stats=await store('download',{visitor:known,network,file:file.id},env);
      return send(200,{url,stats,sha256:file.delivery?.sha256});
    } catch (e) {
      if (e.status===429) res.setHeader('Retry-After','60');
      return send(e.status===429?429:e.status===409?409:503,{error:e.status===429?'rate_limited':e.status===409?'visit_required':'unavailable'});
    }
  };
}
export default handler();
