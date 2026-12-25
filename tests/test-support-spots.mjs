// 线下应援打卡（2026-12-25）：生咖/灯光秀/大屏帖校验、入流、过期灰显。
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const pure=(src,a,b)=>src.split(a)[1].split(b)[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure(rd('assets/fan-spots.js'),'FAN-SPOTS-LOGIC-START','FAN-SPOTS-LOGIC-END')+';return {fanFeedPosts,fanPostParseCloud,fanPostCardHtml};')();
const F=new Function(pure(rd('assets/fanhub-submit.js'),'FAN-SUBMIT-LOGIC-START','FAN-SUBMIT-LOGIC-END')+';return {fanPostValidate,fanPostRow};')();
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const tt=k=>k;
const ok=F.fanPostValidate({reportType:'support',supportKind:'light',artist:'安俞真',city:'廣州',place:'廣州塔',startDate:'2026-09-01',description:'俞真生日燈光秀 19:00-21:00'},[]);
t('应援帖不绑活动也能发、结束默认同日',ok.ok&&ok.value.eventId==='support:安俞真'&&ok.value.endDate==='2026-09-01');
t('缺城市/地点/开始日期分别挡',
  F.fanPostValidate({reportType:'support',place:'x',startDate:'2026-09-01',description:'d'},[]).errors.includes('city')&&
  F.fanPostValidate({reportType:'support',city:'廣州',startDate:'2026-09-01',description:'d'},[]).errors.includes('place')&&
  F.fanPostValidate({reportType:'support',city:'廣州',place:'廣州塔',description:'d'},[]).errors.includes('startDate'));
t('结束早于开始挡',F.fanPostValidate({reportType:'support',city:'廣州',place:'廣州塔',startDate:'2026-09-02',endDate:'2026-09-01',description:'d'},[]).errors.includes('endDate'));
const row=F.fanPostRow(ok.value,'uid-1',null,null);
t('row: star_id=艺人、地点城市拼接、时间日期',row.star_id==='support:安俞真'&&row.meet_where==='廣州 · 廣州塔'&&row.meet_time==='2026-09-01'&&row.status==='published');
const cloud={id:'11111111-1111-4111-8111-111111111111',author_id:'u',star_id:row.star_id,title:row.title,body:row.body,deal_type:'free',meet_where:row.meet_where,meet_time:row.meet_time,status:'published',created_at:'2026-08-30T00:00:00Z'};
const p=L.fanPostParseCloud(cloud);
t('解析回 support 字段',p.reportType==='support'&&p.supportKind==='light'&&p.city==='廣州'&&p.startDate==='2026-09-01');
t('应援帖不依赖未来活动也入流',L.fanFeedPosts([],[cloud],[],new Date(2026,7,31)).length===1);
const card=L.fanPostCardHtml(p,esc,tt,{now:new Date(2026,8,2)});
t('过期应援卡灰显+已結束+类型城市日期',card.includes('fan-post-dim')&&card.includes('已結束')&&card.includes('燈光秀')&&card.includes('廣州')&&card.includes('2026-09-01'));
const card2=L.fanPostCardHtml(p,esc,tt,{now:new Date(2026,7,31)});
t('未过期不灰显',!card2.includes('fan-post-dim')&&!card2.includes('已結束'));
t('非法日期 2026-02-31 挡',F.fanPostValidate({reportType:'support',city:'廣州',place:'廣州塔',startDate:'2026-02-31',description:'d'},[]).errors.includes('startDate'));
console.log(`\n${n-f}/${n}`);process.exit(f?1:0);
