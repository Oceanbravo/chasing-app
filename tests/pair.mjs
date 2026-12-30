// Run from an exported fixed source tree. Only the synthetic temp pair is writable.
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import path from 'node:path';
const {publish}=await import(pathToFileURL(path.resolve('scripts/publish-events.mjs')));
const recovery=path.resolve('scripts/recover-events.mjs');
const enc=x=>JSON.stringify(x,null,2)+'\n', hash=x=>createHash('sha256').update(x).digest('hex');
const when=i=>new Date(Date.UTC(2027,1,i)).toISOString();
const fixture=i=>({updatedAt:when(i),events:[{id:'fixture',star:'IVE',title:'TEST '+i,date:'2027-05-12'}]});
const old=enc(fixture(1)),cursor={updatedAt:when(1),eventsSHA256:hash(old),xSinceId:'100'};
const update=i=>async(doc,meta)=>{meta.xSinceId=String(i*100);return fixture(i)};
const intercept=fn=>{fs.rename=fn;syncBuiltinESMExports()};
const rename=fs.rename;
const spawn=(file,args,cwd)=>spawnSync(process.execPath,[file,...args],{cwd,encoding:'utf8',timeout:15000});
if(process.argv[2]==='kill'){
  intercept(async(a,b)=>{await rename(a,b);if(a.endsWith('/new0'))process.kill(process.pid,'SIGKILL')});
  await publish(path.join(process.argv[3],'events.json'),path.join(process.argv[3],'state.json'),update(2));
  process.exit(88);
}
let fails=0;
const read=p=>fs.readFile(p,'utf8');
const exists=p=>fs.access(p).then(()=>true,()=>false);
async function attempt(fn){try{await fn();return 'OK'}catch(e){return e.code||e.message}}
async function scenario(name,fn){
  const tmp=await fs.mkdtemp(path.join(tmpdir(),'pair-'));
  const dir=path.join(tmp,'data'),e=path.join(dir,'events.json'),s=path.join(dir,'state.json'),lock=path.join(dir,'.publish-lock');
  await fs.mkdir(dir);await fs.writeFile(e,old);await fs.writeFile(s,enc(cursor));
  const run=builder=>publish(e,s,builder),pair=async()=>[await read(e),await read(s)];
  const exact=async(a,b)=>await read(e)===a && await read(s)===b;
  const valid=async i=>{
    const [raw,state]=await pair(),meta=JSON.parse(state);
    return raw===enc(fixture(i)) && meta.eventsSHA256===hash(raw) && meta.updatedAt===when(i) && meta.xSinceId===String(100*i);
  };
  const kept=async()=>await exists(lock+'/old0') && await read(lock+'/old0')===old && await read(lock+'/old1')===enc(cursor);
  try{
    const [pass,obs]=await fn({tmp,dir,e,s,lock,run,pair,exact,valid,kept});
    console.log(pass?'PASS':'FAIL',name,JSON.stringify(obs));if(!pass)fails++;
  }catch(err){console.log('ERROR',name,err.stack);fails++}
  finally{intercept(rename);await fs.rm(tmp,{force:true,recursive:true})}
}
for(const which of ['byte-drift','missing-digest','clock-mismatch','missing-events','missing-state','empty-input']){
  await scenario(which,async({run,e,s,lock})=>{
    if(which==='byte-drift')await fs.appendFile(e,' ');
    if(which==='missing-digest')await fs.writeFile(s,enc({...cursor,eventsSHA256:undefined}));
    if(which==='clock-mismatch')await fs.writeFile(s,enc({...cursor,updatedAt:when(2)}));
    if(which==='missing-events')await fs.unlink(e);
    if(which==='missing-state')await fs.unlink(s);
    if(which==='empty-input'){
      const empty=enc({...fixture(1),events:[]});
      await fs.writeFile(e,empty);await fs.writeFile(s,enc({...cursor,eventsSHA256:hash(empty)}));
    }
    const bytes=async()=>JSON.stringify(await Promise.all([e,s].map(p=>read(p).catch(()=>null))));
    const before=await bytes();let entered=false;
    const rc=await attempt(()=>run(async(...args)=>{entered=true;return update(2)(...args)}));
    const unchanged=before===await bytes();
    return [rc===(['missing-events','missing-state'].includes(which)?'ENOENT':'STATE_MISMATCH')&&!entered&&unchanged&&!await exists(lock),{rc,entered,unchanged}];
  });
}
await scenario('empty-output',async({run,valid})=>{
  const rc=await attempt(()=>run(async()=>({...fixture(2),events:[]})));
  return [rc==='STATE_MISMATCH'&&await valid(1),{rc,original:await valid(1)}];
});
await scenario('A-B-drift-refuse-repair-C-repeat',async({run,valid,e,s,pair,exact})=>{
  await run(update(2));const b=await valid(2), saved=await pair();
  await fs.appendFile(e,'\n');
  const code=await attempt(()=>run(update(3)));
  const driftHeld=await exact(saved[0]+'\n',saved[1]);
  await fs.writeFile(e,saved[0]);
  let sawB;
  await run(async(x,c)=>{sawB=x.events[0].title==='TEST 2'&&c.xSinceId==='200';return update(3)(x,c)});
  const c=await valid(3), last=await pair();
  await run(async v=>v);
  const repeat=await exact(...last);
  return [b&&code==='STATE_MISMATCH'&&driftHeld&&sawB&&c&&repeat,{b,code,driftHeld,sawB,c,repeat}];
});
await scenario('cooperative-lock-retry',async({run,valid})=>{
  function deferred(){
    let resolve, reject;
    const promise = new Promise((yes,no)=>{ resolve=yes; reject=no; });
    return {promise, resolve, reject};
  }
  const inBuild=deferred(),release=deferred();
  const first=run(async(...args)=>{inBuild.resolve();await release.promise;return update(2)(...args)});
  await inBuild.promise;
  let entered=false;
  const code=await attempt(()=>run(async()=>{entered=true;return fixture(3)}));
  release.resolve();await first;
  const b=await valid(2);await run(update(3));
  return [code==='EEXIST'&&!entered&&b&&await valid(3),{code,entered,b,retry:await valid(3)}];
});
await scenario('external-before-commit',async({run,s,exact})=>{
  const third=enc({...cursor,xSinceId:'external'});
  const code=await attempt(()=>run(async(...args)=>{await fs.writeFile(s,third);return update(2)(...args)}));
  return [code==='STALE_INPUT'&&await exact(old,third),{code,thirdKept:await exact(old,third)}];
});
for(const fault of ['second-rename-EIO','rollback-EIO','third-writer-events','third-writer-state','third-writer-before-restore']){
  await scenario(fault,async({e,s,run,lock,kept,valid})=>{
    const third=fault==='third-writer-state'?enc({...cursor,xSinceId:'999'}):enc(fixture(9));
    const external=file=>execFileSync(process.execPath,['-e',
      "require('node:fs').writeFileSync(process.argv[1],process.argv[2],{flush:true})",file,third]);
    intercept(async(a,b)=>{
      if(a.endsWith('/new1')&&fault!=='third-writer-state'){
        if(fault==='third-writer-events')external(e);
        throw Object.assign(Error('synthetic IO'),{code:'EIO'});
      }
      if(a.endsWith('/restore')){
        if(fault==='rollback-EIO')throw Object.assign(Error('synthetic restore IO'),{code:'EIO'});
        if(fault==='third-writer-before-restore')external(e);
      }
      await rename(a,b);
      if(a.endsWith('/new0')&&fault==='third-writer-state')external(s);
    });
    const code=await attempt(()=>run(update(2)));
    intercept(rename);
    const original=await valid(1),backup=await kept(),locked=await exists(lock);
    const thirdKept=await read(fault==='third-writer-state'?s:e)===third;
    const obs={code,original,backup,locked,thirdKept};
    if(fault==='second-rename-EIO'){
      await run(update(2));obs.retry=await valid(2);
      return [code==='EIO'&&original&&!locked&&obs.retry,obs];
    }
    if(fault==='rollback-EIO')return [code==='EIO'&&locked&&backup&&await attempt(()=>run(update(3)))==='EEXIST',obs];
    return [code!=='OK'&&thirdKept&&backup&&locked,obs];
  });
}
await scenario('SIGKILL-recover',async({tmp,dir,e,s,run,lock,valid,kept})=>{
  // A disposable synthetic Git object store, no remotes or user configuration.
  const git=(...args)=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{cwd:tmp,encoding:'utf8'}).trim();
  git('init','-q');git('add','data');
  const head=git('commit-tree',git('write-tree'),'-m','synthetic fixture');
  git('update-ref','HEAD',head);
  const kid=spawn(fileURLToPath(import.meta.url),['kill',dir],process.cwd());
  const torn=await read(e)===enc(fixture(2))&&await read(s)===enc(cursor)&&await kept();
  const refused=await attempt(()=>run(update(3)));
  const wrong=spawn(recovery,['0'.repeat(40)],tmp);
  const held=await kept();
  const right=spawn(recovery,[head],tmp);
  const restored=await valid(1)&&!await exists(lock);
  const archive=(await fs.readdir(path.join(tmp,'.git'))).find(n=>n.startsWith('recovery-'));
  const saved=archive&&path.join(tmp,'.git',archive);
  const shot=saved&&(await fs.readdir(saved)).find(n=>n.startsWith('attempt-'));
  const evidence=!!shot&&await read(saved+'/'+shot+'/seen0')===enc(fixture(2))&&await read(saved+'/'+shot+'/seen1')===enc(cursor);
  await run(update(2));const retry=await valid(2);
  return [kid.signal==='SIGKILL'&&torn&&refused==='EEXIST'&&wrong.status===1&&held&&right.status===0&&restored&&evidence&&retry,
    {signal:kid.signal,torn,refused,wrong:wrong.status,held,right:right.status,restored,evidence,retry}];
});
process.exitCode=fails?1:0;
