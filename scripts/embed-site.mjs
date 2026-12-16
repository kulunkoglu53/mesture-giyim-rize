import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname), publicRoot=resolve(root,'public');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.txt':'text/plain; charset=utf-8','.xml':'application/xml; charset=utf-8','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
async function walk(dir){let out=[];for(const item of await readdir(dir,{withFileTypes:true})){const p=resolve(dir,item.name);if(item.isDirectory())out.push(...await walk(p));else out.push(p)}return out}
const files={};
for(const path of await walk(publicRoot)){const key='/'+relative(publicRoot,path).split(sep).join('/');files[key]={type:mime[extname(path).toLowerCase()]||'application/octet-stream',data:(await readFile(path)).toString('base64')}}
const defaults=JSON.parse(await readFile(resolve(root,'content/default.json'),'utf8'));
await writeFile(resolve(root,'worker/generated-data.js'),`const embeddedFiles=${JSON.stringify(files)};\nconst DEFAULT_CONTENT=${JSON.stringify(defaults)};\n`);
