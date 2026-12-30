// No publishing script. Only disposable Git trees, synthetic records, no hooks or remote.
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const load=n=>import(pathToFileURL(resolve('scripts/'+n+'.mjs')));
const {allSubscriptions,calendarBytes}=await load('generate-calendar-ics');
const {trustedRows}=await load('fetch-events');
const stage=resolve('scripts/stage-events.mjs');
const json=value=>JSON.stringify(value,null,2)+'\n';
const row=id=>({id,star:'IVE',title:'SYNTHETIC',date:'2099-03-10',time:'20:00 KST',location:'Synthetic Hall'});
let fails=0;
const ids=['synthetic-ok','ive-sg-1223','ive-minive-hk-1204','auto-berriz-cal-6b07a23690ffb213e402bf5d','auto-berriz-cal-6b18bbf102675887c25a518c'];
for(const [index,id] of ids.entries()){
  const cwd=fs.mkdtempSync(join(tmpdir(),'stage-'));
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
  const write=(n,data)=>fs.writeFileSync(join(cwd,n),data);
  const test=(k,result,more)=>{console.log(result?'PASS':'FAIL',k,JSON.stringify(more));if(!result)fails++};
  try {
    git('init','-q');fs.mkdirSync(join(cwd,'calendar'));fs.mkdirSync(join(cwd,'data'));
    const original=[row('synthetic-base')],curated=[...original,row(id)];
    const pair=(events,day)=>{
      const updatedAt='2026-12-'+day+'T00:00:00.000Z';
      const doc={events,updatedAt};
      write('data/events.json',json(doc));
      write('data/state.json',json({updatedAt,eventsSHA256:createHash('sha256').update(json(doc)).digest('hex')}));
      return doc;
    };
    const doc=pair(original,28);
    write('data/curated-events.json',json({events:curated}));
    const subs=allSubscriptions();
    for(const s of subs)write('calendar/'+s.slug+'.ics',calendarBytes(doc,s,'2026-12-28'));
    git('add','--','data','calendar');
    const tree=git('write-tree');
    const run=()=>spawnSync(process.execPath,[stage,tree],{env:{...process.env,GIT_INDEX_FILE:join(cwd,'index.tmp')},cwd,encoding:'utf8'});
    let next,guard;
    try{next=trustedRows(original,curated);guard='ACCEPT'}catch(e){guard=e.message;next=curated}
    pair(next,29);
    const reply=run(),candidate=reply.stdout.trim();
    let included=false,hits=0,total=0;
    if(reply.status===0){
      const events=JSON.parse(git('show',candidate+':data/events.json')).events;
      included=events.some(r=>r.id===id);
      const calendars=git('ls-tree','-r','--name-only',candidate,'calendar').split('\n');
      total=calendars.length;
      hits=calendars.filter(file=>git('show',candidate+':'+file).includes('UID:'+id+'@chasing')).length;
    }
    const ok=index===0?reply.status===0&&included&&hits===32&&total===63:
      reply.status===1&&reply.stderr.includes('HISTORICAL_HOLD')&&!included&&!hits;
    test('stage-'+index,ok,{guard,exit:reply.status,stderr:reply.stderr.trim(),included,calendars:total,hits,originalIndexUnchanged:git('write-tree')===tree});
    if(index===0){
      fs.appendFileSync(join(cwd,'data/events.json'),' ');
      const stale=run();
      test('drift-after-build',stale.status===1&&stale.stderr.includes('STATE_MISMATCH'),{exit:stale.status,stderr:stale.stderr.trim()});
      pair([...next,row('untrusted')],29);
      const wrong=run();
      test('untrusted-recomputed-pair',wrong.status===1&&wrong.stderr.includes('UNTRUSTED_ROWS'),{exit:wrong.status,stderr:wrong.stderr.trim()});
      pair(original,28);fs.appendFileSync(join(cwd,'data/state.json'),' ');
      const half=run();
      test('single-file',half.status===1&&half.stderr.includes('PARTIAL_PAIR'),{exit:half.status,stderr:half.stderr.trim()});
    }
  }finally{fs.rmSync(cwd,{force:true,recursive:true})}
}
process.exitCode=fails?1:0;
