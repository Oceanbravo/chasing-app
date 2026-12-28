// D05-A 本機私人文字到訪：owner 分桶/計數/撤銷/時區/空狀態正負回歸。
// storage 為真 JSON 讀寫（Map 後端模擬 localStorage 介面）；真帳號/真機 NOT RUN。
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const js=rd('assets/local-checkin.js');
const pure=js.split('LOCAL-CHECKIN-LOGIC-START')[1].split('LOCAL-CHECKIN-LOGIC-END')[0]
  .split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure+`;return {lcBucketKey,lcOwnerOf,lcZoneOf,lcValidDate,
  lcTodayInZone,lcReadBucket,lcCreate,lcUpdate,lcRevoke,lcRestore,lcSort,lcSummary};`)();
const venues=JSON.parse(rd('data/venues.json')).venues;
const kr=venues.find(v=>v.country==='KR'), jp=venues.find(v=>v.country==='JP'),
      vn=venues.find(v=>v.country==='VN');
function makeStorage(preset={}){
  const store=new Map(Object.entries(preset));
  return {store,getItem:k=>store.has(k)?store.get(k):null,
    setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
}
const NOW=new Date('2026-12-28T16:30:00Z'); // 首爾/東京 12-29 01:30，河內 12-28 23:30
const base={venue_id:kr.id,date:'2026-12-29',time:'',note:'',attested:true};

// 場館與時區
t('venues 16 館全 verified/permanent 且都有時區對應',
  venues.length===16&&venues.every(v=>v.status==='verified'&&v.type==='permanent'&&L.lcZoneOf(v)));
t('場館當地今天：首爾已跨日 12-29',L.lcTodayInZone('Asia/Seoul',NOW)==='2026-12-29');
t('場館當地今天：河內仍 12-28',L.lcTodayInZone('Asia/Ho_Chi_Minh',NOW)==='2026-12-28');
t('未知國家不猜時區',L.lcZoneOf({country:'XX'})===null);
t('非法日期拒（2026-02-30）',!L.lcValidDate('2026-02-30')&&L.lcValidDate('2024-02-29'));

// owner 判定
t('無 session＝guest',L.lcOwnerOf(null)==='guest');
t('有 uid＝該 uid',L.lcOwnerOf({user:{id:'A'}})==='A');
t('有 session 無 uid＝鎖定(null)，不降級訪客',L.lcOwnerOf({user:{}})===null);
t('桶鍵 guest/user 分離',L.lcBucketKey('guest')!==L.lcBucketKey('A')&&
  L.lcBucketKey('A').includes('user:A'));

// 空狀態與建立/計數
{
  const s=makeStorage();
  t('真空集合 count=0',L.lcSummary(s,'A').count===0);
  const r=L.lcCreate(s,'A',base,venues,{now:NOW,id:'v1'});
  t('首爾當地今天可記（UTC 仍 12-28）',!!r.record&&r.record.iana_zone==='Asia/Seoul'&&
    r.record.time_precision==='date'&&r.record.draft===false,JSON.stringify(r));
  t('計數 1 次 1 館',L.lcSummary(s,'A').count===1&&L.lcSummary(s,'A').venues===1);
  const dup=L.lcCreate(s,'A',base,venues,{now:NOW,id:'v2'});
  t('同館同日預設擋下提示重複',dup.error==='duplicate'&&L.lcSummary(s,'A').count===1);
  const second=L.lcCreate(s,'A',base,venues,{now:NOW,id:'v2',allowDuplicate:true});
  t('明確確認另一次才 +1',!!second.record&&L.lcSummary(s,'A').count===2&&
    L.lcSummary(s,'A').venues===1);
  // 撤銷與復原
  const rev=L.lcRevoke(s,'A','v2');
  t('撤銷後計數 -1',!rev.error&&L.lcSummary(s,'A').count===1);
  const back=L.lcRestore(s,'A',rev.removed);
  t('復原同 visit_id 計數回 2',!back.error&&L.lcSummary(s,'A').count===2);
  t('重複復原不重複計數',L.lcRestore(s,'A',rev.removed).error==='exists'&&
    L.lcSummary(s,'A').count===2);
  // 編輯
  const ed=L.lcUpdate(s,'A','v1',{...base,venue_id:jp.id,date:'2026-12-20',time:'19:30',note:'x'},
    venues,{now:NOW});
  t('編輯同 ID、revision+1、時區重算',!!ed.record&&ed.record.visit_id==='v1'&&
    ed.record.revision===2&&ed.record.iana_zone==='Asia/Tokyo'&&
    ed.record.time_precision==='minute'&&L.lcSummary(s,'A').count===2);
  t('排序日期倒序',L.lcSort(L.lcReadBucket(s,'A'))[0].visit_id==='v2');
}

// 跨帳號隔離反例：A 建 → 登出(guest) 看不到 → B 看不到/不繼承 → A 回來還在
{
  const s=makeStorage();
  L.lcCreate(s,'A',{...base,note:'A-private'},venues,{now:NOW,id:'a1'});
  t('登出後訪客桶空、不顯示 A',L.lcReadBucket(s,'guest').length===0&&
    L.lcSummary(s,'guest').count===null);
  t('B 桶空、計數 0、不繼承 A',L.lcSummary(s,'B').count===0&&
    !JSON.stringify([...s.store.values()]).includes('"B"'));
  L.lcCreate(s,'B',{...base,date:'2026-12-01'},venues,{now:NOW,id:'b1'});
  t('B 寫入不動 A 桶',L.lcSummary(s,'A').count===1&&
    L.lcReadBucket(s,'A')[0].note==='A-private'&&L.lcSummary(s,'B').count===1);
  t('A 桶原文不含 B 紀錄',!s.store.get(L.lcBucketKey('A')).includes('b1'));
}

// 訪客草稿不計數、不自動並入
{
  const s=makeStorage();
  const r=L.lcCreate(s,'guest',base,venues,{now:NOW,id:'g1'});
  t('訪客草稿可存且標 draft',!!r.record&&r.record.draft===true);
  t('訪客不計數（count=null，drafts=1）',L.lcSummary(s,'guest').count===null&&
    L.lcSummary(s,'guest').drafts===1);
  t('登入 A 後草稿不自動並入',L.lcSummary(s,'A').count===0&&
    L.lcSummary(s,'guest').drafts===1);
}

// 負例：未來/未核實/未確認/壞時間
{
  const s=makeStorage();
  t('首爾未來日拒',L.lcCreate(s,'A',{...base,date:'2026-12-30'},venues,{now:NOW}).error==='future');
  t('河內當地仍 12-28，12-29 為未來拒',
    L.lcCreate(s,'A',{...base,venue_id:vn.id,date:'2026-12-29'},venues,{now:NOW}).error==='future');
  t('今天稍後時間拒',L.lcCreate(s,'A',{...base,time:'02:00'},venues,{now:NOW}).error==='future');
  t('未核實館拒',L.lcCreate(s,'A',{...base,venue_id:'nope'},venues,{now:NOW}).error==='venue');
  t('待確認狀態館拒',L.lcCreate(s,'A',base,
    venues.map(v=>v.id===kr.id?{...v,status:'pending'}:v),{now:NOW}).error==='venue');
  t('未勾確認拒',L.lcCreate(s,'A',{...base,attested:false},venues,{now:NOW}).error==='attest');
  t('壞時間拒',L.lcCreate(s,'A',{...base,time:'25:00'},venues,{now:NOW}).error==='time_invalid');
  t('全部拒絕後仍真空 0',L.lcSummary(s,'A').count===0);
}

// 損壞桶與儲存失敗：不覆寫、不假成功
{
  const s=makeStorage({[L.lcBucketKey('A')]:'{broken'});
  let threw=false; try{L.lcSummary(s,'A');}catch(_){threw=true;}
  t('損壞桶讀取 throw（UI 顯示錯誤、不假 0）',threw);
  threw=false; try{L.lcCreate(s,'A',base,venues,{now:NOW});}catch(_){threw=true;}
  t('損壞桶寫入 throw 且原件保留',threw&&s.store.get(L.lcBucketKey('A'))==='{broken');
  const full={getItem:()=>null,setItem:()=>{throw new Error('quota');},removeItem(){}};
  threw=false; try{L.lcCreate(full,'A',base,venues,{now:NOW});}catch(_){threw=true;}
  t('配額失敗 throw（不假成功）',threw);
}

// 接線與範圍守衛
{
  const idx=rd('index.html'),sw=rd('sw.js'),lang=rd('assets/ui-v2-language.js'),
        me=rd('assets/me-settings.js');
  t('index 載入 local-checkin js/css',idx.includes('assets/local-checkin.js')&&
    idx.includes('assets/local-checkin.css'));
  t('舊未開通占位已移除',!idx.includes('本站尚未開通現場打卡'));
  t('SW v76 且含 local-checkin',sw.includes("'chasing-v76'")&&
    sw.includes('local-checkin.js')&&sw.includes('local-checkin.css'));
  t('me-settings 計數委托分桶模組',me.includes('ChasingLocalCheckin?.syncCount'));
  t('模組不碰雲端收藏/FanHub/GPS/照片',
    !/user_favorites|fan-spots|geolocation|getUserMedia|uploadFanImage/.test(js));
  t('模組只 fetch venues.json',[...js.matchAll(/fetch\('([^']+)'/g)]
    .every(m=>m[1]==='data/venues.json'));
  const keys=['＋ 記錄到訪','本機已保存 {count} 次 · {venues} 個場館',
    '訪客草稿 {count} 筆（不計入打卡次數）','還沒有到訪紀錄','撤銷到訪',
    '同館同日已有一筆紀錄。','不能記錄未來的到訪。','正在取得已核實場館…'];
  t('四語新字串齊（繁鍵+簡/英/韓）',keys.every(k=>{
    const line=lang.split('\n').find(x=>x.includes('"'+k+'":'));
    return line&&(line.match(/"/g)||[]).length>=8;}),
    keys.filter(k=>!lang.includes('"'+k+'":')).join(','));
}
console.log(`\n${n-f}/${n} passed`);
process.exit(f?1:0);
