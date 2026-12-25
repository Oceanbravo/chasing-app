// 线下应援打卡（2026-12-25）：生咖/灯光秀/大屏帖校验、入流、过期灰显。
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const pure=(src,a,b)=>src.split(a)[1].split(b)[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure(rd('assets/fan-spots.js'),'FAN-SPOTS-LOGIC-START','FAN-SPOTS-LOGIC-END')+';return {fanFeedPosts,fanPostParseCloud,fanPostCardHtml};')();
const F=new Function(pure(rd('assets/fanhub-submit.js'),'FAN-SUBMIT-LOGIC-START','FAN-SUBMIT-LOGIC-END')+';return {fanPostValidate,fanPostRow};')();
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const tt=k=>k;
const ok=F.fanPostValidate({reportType:'support',supportKind:'light',group:'IVE',member:'安俞真',city:'廣州',place:'廣州塔',startDate:'2026-09-01',description:'俞真生日燈光秀 19:00-21:00'},[]);
t('应援帖不绑活动也能发、结束默认同日',ok.ok&&ok.value.eventId==='support:IVE · 安俞真'&&ok.value.artist==='IVE · 安俞真'&&ok.value.endDate==='2026-09-01');
t('缺城市/地点/开始日期分别挡',
  F.fanPostValidate({reportType:'support',group:'IVE',place:'x',startDate:'2026-09-01',description:'d'},[]).errors.includes('city')&&
  F.fanPostValidate({reportType:'support',group:'IVE',city:'廣州',startDate:'2026-09-01',description:'d'},[]).errors.includes('place')&&
  F.fanPostValidate({reportType:'support',group:'IVE',city:'廣州',place:'廣州塔',description:'d'},[]).errors.includes('startDate'));
t('结束早于开始挡',F.fanPostValidate({reportType:'support',group:'IVE',city:'廣州',place:'廣州塔',startDate:'2026-09-02',endDate:'2026-09-01',description:'d'},[]).errors.includes('endDate'));
const row=F.fanPostRow(ok.value,'uid-1',null,null);
t('row: star_id=艺人、地点城市拼接、时间日期',row.star_id==='support:IVE · 安俞真'&&row.meet_where==='廣州 · 廣州塔'&&row.meet_time==='2026-09-01'&&row.status==='published');
const cloud={id:'11111111-1111-4111-8111-111111111111',author_id:'u',star_id:row.star_id,title:row.title,body:row.body,deal_type:'free',meet_where:row.meet_where,meet_time:row.meet_time,status:'published',created_at:'2026-08-30T00:00:00Z'};
const p=L.fanPostParseCloud(cloud);
t('解析回 support 字段',p.reportType==='support'&&p.supportKind==='light'&&p.city==='廣州'&&p.startDate==='2026-09-01');
t('应援帖不依赖未来活动也入流',L.fanFeedPosts([],[cloud],[],new Date(2026,7,31)).length===1);
const card=L.fanPostCardHtml(p,esc,tt,{now:new Date(2026,8,2)});
t('过期应援卡灰显+已結束+类型城市日期',card.includes('fan-post-dim')&&card.includes('已結束')&&card.includes('燈光秀')&&card.includes('廣州')&&card.includes('2026-09-01'));
const card2=L.fanPostCardHtml(p,esc,tt,{now:new Date(2026,7,31)});
t('未过期不灰显',!card2.includes('fan-post-dim')&&!card2.includes('已結束'));
t('非法日期 2026-02-31 挡',F.fanPostValidate({reportType:'support',group:'IVE',city:'廣州',place:'廣州塔',startDate:'2026-02-31',description:'d'},[]).errors.includes('startDate'));
const groupOnly=F.fanPostValidate({reportType:'support',supportKind:'cafe',group:'IVE',member:'',city:'首爾',place:'弘大生咖',startDate:'2026-09-01',description:'IVE 生咖'},[]);
t('团应援不选成员可发',groupOnly.ok&&groupOnly.value.artist==='IVE'&&groupOnly.value.eventId==='support:IVE');
t('成员不属于该团挡',F.fanPostValidate({reportType:'support',group:'aespa',member:'安俞真',city:'首爾',place:'x',startDate:'2026-09-01',description:'d'},[]).errors.includes('member'));
t('团不在名单挡',F.fanPostValidate({reportType:'support',group:'BLACKPINK',city:'首爾',place:'x',startDate:'2026-09-01',description:'d'},[]).errors.includes('group'));
const ck=F.fanPostValidate({reportType:'checkin',parentId:cloud.id,parentStar:cloud.star_id,description:'打卡成功'},[]);
t('打卡校验通过、绑父帖',ck.ok&&ck.value.eventId===cloud.star_id);
t('打卡父帖 id 非法挡',F.fanPostValidate({reportType:'checkin',parentId:'x',description:'d'},[]).errors.includes('parentId'));
const ckRow=F.fanPostRow(ck.value,'uid-2','https://x.supabase.co/storage/v1/object/public/fan-spots/uid-2/a.jpg',null);
const ckCloud={id:'22222222-2222-4222-8222-222222222222',author_id:'uid-2',star_id:ckRow.star_id,title:ckRow.title,body:ckRow.body,deal_type:'free',meet_where:null,meet_time:null,status:'published',created_at:'2026-09-01T12:00:00Z'};
const feed=L.fanFeedPosts([],[cloud,ckCloud],[],new Date(2026,7,31));
t('打卡不进主帖流、挂到应援帖下计数',feed.length===1&&feed[0].checkins.length===1&&feed[0].checkins[0].nickname==='粉絲');
const card3=L.fanPostCardHtml(feed[0],esc,(k,v)=>v?k.replace('{count}',v.count):k,{now:new Date(2026,7,31),uid:'uid-2'});
t('卡片显示打卡数+打卡按钮+自己的可删',card3.includes('打卡 1')&&card3.includes('我打卡了')&&card3.includes('刪除我的打卡'));
const emptyCk={...ckCloud,id:'33333333-3333-4333-8333-333333333333',body:JSON.stringify({v:1,reportType:'checkin',parentId:cloud.id,description:'',nickname:'灌水'})};
t('无图无字打卡解析层丢弃、不计数',L.fanFeedPosts([],[cloud,emptyCk],[],new Date(2026,7,31))[0].checkins.length===0);
console.log(`\n${n-f}/${n}`);process.exit(f?1:0);
