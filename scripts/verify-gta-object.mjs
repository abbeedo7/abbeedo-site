// Run after uploading an authorized file to the private R2 bucket.
import {createHash} from 'node:crypto';
import {r2Client,objectURL} from '../api/gta-storage.mjs';
const [filename,expected,permissionSource]=process.argv.slice(2);
if (!/^[a-zA-Z0-9._-]{1,128}$/.test(filename||'') || !/^[a-f0-9]{64}$/.test(expected||'') || !permissionSource) throw Error('Supply filename, trusted SHA-256 and redistribution permission reference');
const key='verified/'+expected+'/'+filename;
const client=r2Client(process.env);
const response=await client.fetch(objectURL(process.env,key));
if (!response.ok || !response.body) throw Error('Could not read the storage object');
const hash=createHash('sha256'); let bytes=0;
for await (const chunk of response.body) {hash.update(chunk);bytes+=chunk.length;}
const sha256=hash.digest('hex'),etag=response.headers.get('etag');
if (sha256!==expected || !etag || !bytes || bytes!==Number(response.headers.get('content-length'))) throw Error('Stored bytes failed integrity verification');
console.log(JSON.stringify({filename,key,bytes,sha256,etag,permissionSource},null,2));
