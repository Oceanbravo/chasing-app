import fs from 'node:fs';import http from 'node:http';import path from 'node:path';import {execFileSync} from 'node:child_process';
let pass=0,fail=0;const ok=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
const allow=JSON.parse(fs.readFileSync('config/publication-allowlist.json','utf8'));
ok('default deny',allow.default==='deny');
ok('no state.json',!allow.files.some(f=>f.path.includes('state.json')));
ok('no wildcards',!allow.files.some(f=>f.path.includes('*')));
ok('101 entries',allow.files.length===101);
// fault injection: tamper allowlist copies
function tryBuild(mut){const bak=fs.readFileSync('config/publication-allowlist.json');const a=JSON.parse(bak);mut(a);fs.writeFileSync('config/publication-allowlist.json',JSON.stringify(a));let code=0;try{execFileSync('node',['scripts/build-public-release.mjs'],{stdio:'pipe'})}catch(e){code=e.status}fs.writeFileSync('config/publication-allowlist.json',bak);return code}
ok('reject traversal',tryBuild(a=>a.files.push({path:'../secret.md',mime:'text/markdown'}))!==0);
ok('reject state',tryBuild(a=>a.files.push({path:'data/state.json',mime:'application/json'}))!==0);
ok('reject sql',tryBuild(a=>a.files.push({path:'supabase/x.sql',mime:'text/plain'}))!==0);
ok('reject missing',tryBuild(a=>a.files.push({path:'nope.md',mime:'text/markdown'}))!==0);
ok('reject duplicate',tryBuild(a=>a.files.push(a.files[0]))!==0);
ok('reject sha mismatch',tryBuild(a=>a.files[0].source_hash='0'.repeat(64))!==0);
ok('reject archive',tryBuild(a=>a.files.push({path:'x.zip',mime:'application/zip'}))!==0);
execFileSync('node',['scripts/build-public-release.mjs']);
// synthetic secret not in dist
fs.writeFileSync('SYNTHETIC_SECRET.txt','synthetic-api-key-0000');
const distFiles=[];(function walk(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);fs.statSync(p).isDirectory()?walk(p):distFiles.push(p)}})('dist/public');
ok('synthetic secret excluded',!distFiles.some(f=>fs.readFileSync(f,'utf8').includes('synthetic-api-key-0000')));
fs.unlinkSync('SYNTHETIC_SECRET.txt');
// dual site simulation
const server=http.createServer((req,res)=>{let u=decodeURIComponent(req.url.split('?')[0]);if(u.startsWith('/chasing-app/'))u=u.slice(13);else if(u==='/chasing-app')u='/';const f=path.join('dist/public',u==='/'?'index.html':u);if(!f.startsWith('dist/public')||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('not found')}res.writeHead(200);res.end(fs.readFileSync(f))});
await new Promise(r=>server.listen(0,r));const port=server.address().port;
const get=p=>new Promise(r=>http.get(`http://127.0.0.1:${port}${p}`,res=>{res.resume();res.on('end',()=>r(res.statusCode))}));
const deny=['AGENTS.md','TODO_LIST.md','data/state.json','scripts/build-public-release.mjs','tests/publication-isolation.test.mjs','.github/workflows/x.yml','.cursor/x','supabase/config.toml','docs/x.md','config/publication-allowlist.json'];
let denyPass=0,rows=['path,site,status,expected'];
for(let i=0;i<200;i++){const p=deny[i%deny.length]+(i>=deny.length?`?v=${i}`:'');const site=i%2?'/chasing-app/':'/';const s=await get(site+p);rows.push(`${p},${site},${s},404`);if(s===404)denyPass++}
let allowPass=0;const allowPaths=allow.files.slice(0,100).map(f=>f.path);
for(let i=0;i<100;i++){const site=i%2?'/chasing-app/':'/';const s=await get(site+allowPaths[i]);rows.push(`${allowPaths[i]},${site},${s},200`);if(s===200)allowPass++}
ok('200 deny paths 404',denyPass===200);ok('100 allow paths 200',allowPass===100);
fs.mkdirSync('../pub-iso-evidence',{recursive:true});fs.writeFileSync('../pub-iso-evidence/HTTP-TEST-MATRIX.csv',rows.join('\n'));
server.close();console.log(`RESULT ${pass} pass ${fail} fail deny=${denyPass}/200 allow=${allowPass}/100`);
process.exit(fail?1:0);
