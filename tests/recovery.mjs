// Run only in an exported check tree. All Git objects below are temporary fixtures.
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {publish}=await import(pathToFileURL(resolve('scripts/publish-events.mjs')));
const file=fileURLToPath(import.meta.url);
const encode=v=>JSON.stringify(v,null,2)+'\n';
const doc=n=>({events:[{id:'synthetic-'+n}],updatedAt:new Date(1900000000000+n*1e3).toISOString()});
const a=encode(doc(1)),b=encode(doc(2)),z=encode(doc(9));
const hash=d=>createHash('sha256').update(d).digest('hex');
const old=encode({updatedAt:doc(1).updatedAt,eventsSHA256:hash(a),xSinceId:'100'});
const read=p=>fs.readFile(p,'utf8'),write=(p,data)=>fs.writeFile(p,data,{flush:true});
const real={rename:fs.rename,link:fs.link};
function hooks(overrides){Object.assign(fs,real,overrides);syncBuiltinESMExports()}
if(process.argv[2]==='kill'){
  const dir=process.argv[3],where=process.argv[4];
  hooks({rename:async(src,dest)=>{
    await real.rename(src,dest);
    if(dest.endsWith('/'+where))process.kill(process.pid,'SIGKILL');
  }});
  await publish(dir+'/events.json',dir+'/state.json',async()=>doc(2));
  process.exit(97);
}
const run=async(label,test)=>{
  const root=await fs.mkdtemp(join(tmpdir(),'crash-')),dir=root+'/data';
  try{
    await fs.mkdir(dir);
    const e=dir+'/events.json',s=dir+'/state.json',lock=dir+'/.publish-lock';
    await write(e,a);await write(s,old);
    const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',...args],{cwd:root,encoding:'utf8'}).trim();
    git('init','-q');git('add','--','data');
    const head=git('commit-tree',git('write-tree'),'-m','synthetic');
    git('update-ref','HEAD',head);
    const recover=()=>spawnSync(process.execPath,[resolve('scripts/recover-events.mjs'),head],{cwd:root,encoding:'utf8'});
    const kill=where=>{
      const child=spawnSync(process.execPath,[file,'kill',dir,where],{encoding:'utf8',timeout:8000});
      assert.equal(child.signal,'SIGKILL');
    };
    const go=(builder=async()=>doc(2))=>publish(e,s,builder);
    await test({dir,e,s,lock,go,kill,recover});
    console.log('PASS',label);
  }finally{hooks({});await fs.rm(root,{recursive:true,force:true})}
};
for (const where of ['taken0','taken1','installed0','installed1']) {
  await run('process death at '+where,async({e,s,go,kill,recover})=>{
    kill(where);
    await assert.rejects(go(),{code:'EEXIST'});
    const result=recover();
    assert.equal(result.status,0,result.stderr);
    assert.equal(await read(e),a);assert.equal(await read(s),old);
    assert.equal(await go(),true);
    assert.equal(await read(e),b);
  });
}
await run('external orphan bytes halt manual recovery',async({e,s,kill,recover,lock})=>{
  kill('installed0');await write(e,z);
  const r=recover();assert.equal(r.status,1);assert.match(r.stderr,/EXTERNAL_CHANGE/);
  assert.equal(await read(e),z);assert.equal(await read(s),old);assert.equal(await read(lock+'/old0'),a);
});
for(const fault of ['capture','install','rollback','after-exchange']) {
 await run('outsider at '+fault,async({e,s,lock,go})=>{
   let touched=false;
   const outside=()=>{touched=true;execFileSync(process.execPath,['-e',"require('node:fs').writeFileSync(process.argv[1],process.argv[2])",e,z])};
   hooks({
     rename:async(src,dst)=>{
       if(fault==='capture' && dst.endsWith('/taken0'))outside();
       if(fault==='rollback' && dst.endsWith('/taken1'))throw Error('forced rollback');
       await real.rename(src,dst);
       if(fault==='after-exchange'&&dst.endsWith('/installed1'))outside();
     },
     link:async(src,dst)=>{
       if(fault==='install'&&dst===e&&src.endsWith('/new0'))outside();
       if(fault==='rollback'&&dst===e&&src.endsWith('/rollback0'))outside();
       return real.link(src,dst);
     }
   });
   await assert.rejects(go(),/STALE_INPUT|RECOVERY_REQUIRED/);
   assert.ok(touched);assert.equal(await read(e),z);assert.equal(await read(s),old);
   assert.equal(await read(lock+'/old0'),a);
   await assert.rejects(go(),{code:'EEXIST'});
 });
}
await run('manual recovery cannot interrupt a live publisher',async({go,recover})=>{
  const changed=await go(async row=>{
    const r=recover();assert.equal(r.status,1);assert.match(r.stderr,/ACTIVE_WRITER/);
    return row;
  });
  assert.equal(changed,false);
});
await run('no-op callback loses stale race',async({e,go})=>{
  await assert.rejects(go(async row=>{await write(e,z);return row}),/STALE_INPUT/);
  assert.equal(await read(e),z);
});
await run('case collision and backdating refused',async({go,e,s})=>{
  await assert.rejects(go(async()=>({...doc(2),events:[{id:'X'},{id:'x'}]})),/INVALID_EVENT_IDS/);
  await assert.rejects(go(async()=>doc(0)),/STALE_PAIR/);
  assert.equal(await read(e),a);assert.equal(await read(s),old);
});
await run('symlink refused',async({e,go})=>{
  await fs.rename(e,e+'.real');await fs.symlink(e+'.real',e);
  await assert.rejects(go(),/INVALID_PAIR_PATH/);assert.equal(await read(e+'.real'),a);
});
