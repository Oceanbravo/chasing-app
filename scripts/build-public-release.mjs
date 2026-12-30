#!/usr/bin/env node
// Default-deny publication builder: only allowlisted files enter dist/public.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const root=process.cwd();
const allow=JSON.parse(fs.readFileSync(path.join(root,'config/publication-allowlist.json'),'utf8'));
const out=path.join(root,'dist/public');
const fail=m=>{console.error('BUILD FAIL:',m);process.exit(1)};
if(allow.default!=='deny')fail('default must be deny');
const seen=new Set(), lower=new Set();
for(const e of allow.files){
  const p=e.path;
  if(p.includes('..')||path.isAbsolute(p)||p.includes('\\')||decodeURIComponent(p)!==p)fail('unsafe path '+p);
  if(seen.has(p))fail('duplicate '+p); seen.add(p);
  if(lower.has(p.toLowerCase()))fail('case conflict '+p); lower.add(p.toLowerCase());
  if(/\.(zip|tar|gz|7z|rar)$/i.test(p))fail('archive not allowed '+p);
  if(/(^|\/)(\.|state\.json$)/.test(p))fail('hidden/state not allowed '+p);
  const src=path.join(root,p);
  const st=fs.lstatSync(src,{throwIfNoEntry:false});
  if(!st||!st.isFile())fail('missing '+p);
  if(st.isSymbolicLink())fail('symlink '+p);
  const data=fs.readFileSync(src);
  const h=crypto.createHash('sha256').update(data).digest('hex');
  if(e.source_hash&&h!==e.source_hash)fail('sha mismatch '+p);
}
fs.rmSync(out,{recursive:true,force:true}); fs.mkdirSync(out,{recursive:true});
const manifest=[];
for(const e of allow.files){
  const dest=path.join(out,e.path);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join(root,e.path),dest);
  const data=fs.readFileSync(dest);
  manifest.push({path:e.path,mime:e.mime,size:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')});
}
fs.writeFileSync(path.join(out,'publication-manifest.json'),JSON.stringify({generated:new Date().toISOString(),files:manifest},null,2));
fs.writeFileSync(path.join(out,'SHA256SUMS'),manifest.map(m=>`${m.sha256}  ${m.path}`).join('\n')+'\n');
console.log(`OK built ${manifest.length} files to dist/public`);
