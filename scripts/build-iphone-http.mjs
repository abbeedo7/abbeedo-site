import fs from 'node:fs/promises';
import path from 'node:path';
import {buildApplication} from './build-application.mjs';

const projectRoot = path.resolve(import.meta.dirname, '..');
const outputRoot = path.join(projectRoot, '.vercel', 'iphone-http');
await fs.rm(outputRoot, {recursive: true, force: true});
const {staticDir, revision} = await buildApplication({projectRoot, outputRoot, directHTTP: true});
console.log(JSON.stringify({staticDir: path.relative(projectRoot, staticDir), revision}));
