import { AwsClient } from 'aws4fetch';

export function r2Client(env) {
  if (!/^[a-f0-9]{32}$/.test(env.GTAVIPC_R2_ACCOUNT || '') ||
      !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(env.GTAVIPC_R2_BUCKET || '') ||
      !env.GTAVIPC_R2_ACCESS_KEY || !env.GTAVIPC_R2_SECRET_KEY) throw new Error('Storage not configured');
  return new AwsClient({accessKeyId:env.GTAVIPC_R2_ACCESS_KEY,secretAccessKey:env.GTAVIPC_R2_SECRET_KEY,service:'s3',region:'auto',retries:0});
}

export function objectURL(env,key) {
  return new URL('https://'+env.GTAVIPC_R2_ACCOUNT+'.r2.cloudflarestorage.com/'+env.GTAVIPC_R2_BUCKET+'/'+key.split('/').map(encodeURIComponent).join('/'));
}

export async function downloadGrant(file,env) {
  const item=file.delivery;
  if (!item || !Number.isSafeInteger(item.bytes) || item.bytes<=0 || !/^[a-f0-9]{64}$/.test(item.sha256) ||
      !/^[a-zA-Z0-9._-]{1,128}$/.test(item.filename) || item.key!=='verified/'+item.sha256+'/'+item.filename || !item.etag ||
      !item.permissionSource) throw new Error('Unverified object');
  const client=r2Client(env),url=objectURL(env,item.key);
  const head=await client.fetch(url,{method:'HEAD',signal:AbortSignal.timeout(6000)});
  if (!head.ok || head.headers.get('etag')!==item.etag || Number(head.headers.get('content-length'))!==item.bytes) throw new Error('Object changed');
  url.searchParams.set('X-Amz-Expires','300');
  url.searchParams.set('response-content-disposition','attachment; filename="'+item.filename+'"');
  return (await client.sign(url,{method:'GET',aws:{signQuery:true}})).url;
}
