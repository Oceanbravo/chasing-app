// Isolated fixture demonstration server only. No external source, no production config.
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publish,policyHash} from './lib/publish.mjs';
import {fixtureServer} from './lib/fixture-server.mjs';
const policy=JSON.parse(await readFile(new URL('./policy.json',import.meta.url),'utf8'));
const root=await mkdtemp(join(tmpdir(),'autopublish-browser-fixture-'));const expectedPolicyHash=await policyHash(policy);
const base={source:'official-public',method:'manual-fixture',rights:'self-authored-facts',artist:'IVE',timezone:'Asia/Seoul',venue:'Fixture hall',ticketUrl:'https://example.test',status:'scheduled',date:'2027-01-01T18:00:00'};
const v1=await publish({root,policy,expectedPrev:null,records:[{...base,id:'fixture1',title:'Fixture v1'}]});
const f=await fixtureServer({root,expectedPolicyHash});console.log(f.base);
let active=v1.manifest.generation;
process.stdin.setEncoding('utf8');
process.stdin.on('data',async chunk=>{
  for (const cmd of chunk.trim().split('\n')){
    if(cmd==='update'){
      const r=await publish({root,policy,expectedPrev:active,records:[{...base,id:'fixture1',title:'Fixture v2'},{...base,id:'fixture2',title:'Fixture second'}]});
      active=r.manifest.generation;console.log('UPDATED',active);
    }else if(cmd==='503'){f.fault.current=true;console.log('503 SET')}
    else if(cmd==='restore'){f.fault.current=false;console.log('RESTORED')}
    else if(cmd==='exit')f.server.close(()=>process.exit(0));
  }
});
