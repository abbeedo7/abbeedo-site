const files = new Set(['game','launcher','runner']);
function json(value,status=200) {return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});}
async function summary(db) {
  const row = await db.prepare('SELECT visits, visitors, downloaders, game, launcher, runner FROM metrics WHERE singleton=1').first();
  const {visits,visitors,downloaders,game,launcher,runner} = row ?? {visits:0,visitors:0,downloaders:0,game:0,launcher:0,runner:0};
  return {visits,visitors,downloaders,downloads:game+launcher+runner,files:{game,launcher,runner}};
}
export default {
  async fetch(request,env) {
    const path = new URL(request.url).pathname;
    const db = env.DB;
    if (path==='/stats' && request.method==='GET') return json(await summary(db));
    if (request.method!=='POST' || !['/visit','/download'].includes(path)) return json({error:'unknown_route'},404);
    const body = await request.json().catch(()=>null);
    if (!body || !/^[0-9a-f]{64}$/.test(body.visitor) || !/^[0-9a-f]{64}$/.test(body.network) || (path==='/download' && !files.has(body.file))) return json({error:'invalid'},400);
    const now = Math.floor(Date.now()/1000), window = Math.floor(now/60);
    const limit = path==='/visit' ? 90 : 30;
    const counter = await db.prepare('INSERT INTO quota(key,window,hits) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET window=excluded.window,hits=CASE WHEN quota.window=excluded.window THEN hits+1 ELSE 1 END WHERE quota.window<>excluded.window OR hits<? RETURNING hits').bind(body.network+path,window,limit).first();
    if (!counter) return json({error:'rate_limited'},429);
    const writes=[db.prepare('DELETE FROM quota WHERE key IN (SELECT key FROM quota WHERE window<? LIMIT 32)').bind(window-2)];
    if (path==='/visit') {
      writes.push(db.prepare('INSERT INTO visitors(id,last_visit) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET last_visit=excluded.last_visit WHERE visitors.last_visit<=excluded.last_visit-1800').bind(body.visitor,now));
    } else {
      writes.push(db.prepare('INSERT INTO deliveries(visitor,file,last_request) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM visitors WHERE id=?) ON CONFLICT(visitor,file) DO UPDATE SET last_request=excluded.last_request WHERE deliveries.last_request<=excluded.last_request-120').bind(body.visitor,body.file,now,body.visitor));
    }
    await db.batch(writes);
    if (path==='/download' && !await db.prepare('SELECT 1 AS present FROM visitors WHERE id=?').bind(body.visitor).first()) return json({error:'visit_required'},409);
    return json(await summary(db));
  }
};
