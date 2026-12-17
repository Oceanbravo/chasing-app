// 僅供確認採集已停止後手動執行；舊資料須逐位元組吻合指定的 Git HEAD。
import {createHash} from "node:crypto";
import {lstat,readFile,writeFile,rename,mkdtemp} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const git=(...args)=>execFileSync('git',args,{maxBuffer:64*1024*1024});
const head=git('rev-parse','HEAD').toString().trim();
if(process.argv[2]!==head) throw Error('請輸入已核准的復原提交');
const lock='data/.publish-lock', paths=['data/events.json','data/state.json'];
if(!(await lstat(lock)).isDirectory()) throw Error('復原鎖不是目錄');
const old=await Promise.all(paths.map(async(p,i)=>{
  const bytes=git('cat-file','blob',head+':'+p);
  const backup=await readFile(lock+'/old'+i).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(backup&&!backup.equals(bytes))throw Error('備份與 HEAD 不一致，保持鎖定');
  return bytes;
}));
// 舊版 ZIP 原始資料沒有配對欄，僅允許已固定的原始 bytes。
const hash=b=>createHash('sha256').update(b).digest('hex');
const state=JSON.parse(old[1]), events=JSON.parse(old[0]);
const legacy=hash(old[0])==='3b250afe49f7d44e6349668b98644ced30b6180d742368c861966b2c4d709a2c' &&
  hash(old[1])==='57a69b94d210cca95c7b5d5f0fef0923faaa1f865405298b527ef49206103b6b';
// 155 筆正式舊版尚無配對摘要，只承認這組固定原件。
const live=hash(old[0])==='c466b92eb5977c5421dea3c35c41b33dc47fa6b11506f6559a92d8544e72e07d' && hash(old[1])==='fb676036c137b98558f66df7d393a29048a72d3c7f107dc3dda58d571b0e5b70';
if(!legacy && !live && (!Array.isArray(events.events) || !Number.isFinite(Date.parse(events.updatedAt)) ||
   state.eventsSHA256!==hash(old[0]) || state.updatedAt!==events.updatedAt)) throw Error('HEAD 配對無效');
// 復原過程再次中斷時保留全部中間證據，絕不解除錯配鎖。
const attempt=await mkdtemp(lock+'/attempt-');
for(const [i,p] of paths.entries()){
  await writeFile(attempt+'/seen'+i,await readFile(p),{flush:true});
  await writeFile(attempt+'/next'+i,old[i],{flush:true});
}
for(const [i,p] of paths.entries()) await rename(attempt+'/next'+i,p);
for(const [i,p] of paths.entries()) if(!(await readFile(p)).equals(old[i]))throw Error('復原核對失敗');
const archive=git('rev-parse','--git-path','recovery-'+attempt.split('/').pop()).toString().trim();
await rename(lock,archive);
console.log('已復原並保留證據',archive);
