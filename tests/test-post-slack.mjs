import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
const post = await import('data:text/javascript,' + encodeURIComponent(readFileSync('supabase/functions/post-to-slack/index.ts','utf8')));
const review = await import('data:text/javascript,' + encodeURIComponent(readFileSync('supabase/functions/tip-review/index.ts','utf8')));
let pass=0,fail=0; const ok=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
const env=m=>n=>m[n]??'';
const postId='94471913-0000-4000-8000-000000000000';
const mkPost=(status='published',secret='s3cret')=>new Request('https://x/',{method:'POST',headers:{'x-tip-secret':secret,'content-type':'application/json'},body:JSON.stringify({type:'INSERT',record:{id:postId,status,title:'物料派發',star_id:'ive-1',meet_where:'場館外',created_at:'2026-12-25T13:00:00Z',body:JSON.stringify({nickname:'粉絲A',description:'派發小卡',sourceUrl:'https://example.com',imageUrl:'https://img.example/x.jpg'})}})});
let calls=[];
let res=await post.handlePostToSlack(mkPost(),{envGet:env({TIP_WEBHOOK_SECRET:'s3cret',SLACK_BOT_TOKEN:'xoxb-t',SLACK_CHANNEL_ID:'C1'}),log:()=>{},fetchImpl:async(u,o)=>{calls.push([u,o]);return new Response(JSON.stringify({ok:true}),{status:200})}});
const sent=JSON.parse(calls[0][1].body);
ok('published post button message',res.status===200&&sent.blocks[1].elements[0].action_id==='post_keep'&&sent.blocks[1].elements[1].action_id==='post_takedown'&&sent.blocks[1].elements[1].value===postId&&/粉絲A/.test(sent.text)&&/派發小卡/.test(sent.text));
res=await post.handlePostToSlack(mkPost('pending'),{envGet:env({TIP_WEBHOOK_SECRET:'s3cret'}),log:()=>{},fetchImpl:async()=>{throw new Error('no')}});
ok('pending ignored',res.status===200&&(await res.json()).ignored===true);
res=await post.handlePostToSlack(mkPost('published','wrong'),{envGet:env({TIP_WEBHOOK_SECRET:'s3cret'}),log:()=>{},fetchImpl:async()=>{throw new Error('no')}});
ok('wrong secret 401',res.status===401);
// takedown via tip-review
const SECRET='sign-secret', now=1798200000;
function slackReq(actionId){const payload={actions:[{action_id:actionId,value:postId}],user:{username:'kamen',id:'U_ADMIN'},response_url:'https://hooks.slack.com/actions/test'};const body=new URLSearchParams({payload:JSON.stringify(payload)}).toString();const sig='v0='+createHmac('sha256',SECRET).update(`v0:${now}:${body}`).digest('hex');return new Request('https://x/',{method:'POST',headers:{'x-slack-request-timestamp':String(now),'x-slack-signature':sig,'content-type':'application/x-www-form-urlencoded'},body});}
const rEnv={SLACK_SIGNING_SECRET:SECRET,SUPABASE_URL:'https://proj.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'svc'};
calls=[];
res=await review.handleTipReview(slackReq('post_takedown'),{envGet:env(rEnv),nowSec:now,log:()=>{},fetchImpl:async(u,o)=>{calls.push([u,o]);return u.includes('rest/v1')?new Response(JSON.stringify([{id:postId}]),{status:200}):new Response('ok',{status:200})}});
ok('takedown patches posts published->rejected only',res.status===200&&calls[0][0].includes('/rest/v1/posts?id=eq.')&&calls[0][0].includes('status=eq.published')&&JSON.parse(calls[0][1].body).status==='rejected'&&!('reviewed_at' in JSON.parse(calls[0][1].body)));
calls=[];
res=await review.handleTipReview(slackReq('post_keep'),{envGet:env(rEnv),nowSec:now,log:()=>{},fetchImpl:async(u,o)=>{calls.push([u,o]);return new Response('ok',{status:200})}});
ok('keep touches no DB, rewrites message',res.status===200&&calls.length===1&&calls[0][0].includes('hooks.slack.com')&&/已保留/.test(JSON.parse(calls[0][1].body).text));

res=await review.handleTipReview(slackReq('post_takedown'),{envGet:env({...rEnv,SLACK_ADMIN_USER_IDS:'U_OTHER'}),nowSec:now,log:()=>{},fetchImpl:async()=>{throw new Error('no db')}});
ok('non-admin slack user blocked when allowlist set',res.status===200&&(await res.clone().json()).error==='not_admin');
res=await post.handlePostToSlack(new Request('https://x/',{method:'POST',headers:{'x-tip-secret':'s3cret','content-type':'application/json'},body:JSON.stringify({type:'INSERT',record:{id:postId,status:'published',title:'打卡',body:JSON.stringify({reportType:'checkin',description:'打卡成功'})}})}),{envGet:env({TIP_WEBHOOK_SECRET:'s3cret',SLACK_BOT_TOKEN:'xoxb-t',SLACK_CHANNEL_ID:'C1'}),log:()=>{},fetchImpl:async()=>{throw new Error('no slack')}});
ok('checkin does not notify Slack',res.status===200&&(await res.json()).ignored===true);
res=await post.handlePostToSlack(new Request('https://x/',{method:'POST',headers:{'x-tip-secret':'s3cret','content-type':'application/json'},body:JSON.stringify({type:'INSERT',record:{id:postId,status:'published',title:'评论',body:JSON.stringify({reportType:'comment',description:'几点亮灯'})}})}),{envGet:env({TIP_WEBHOOK_SECRET:'s3cret'}),log:()=>{},fetchImpl:async()=>{throw new Error('no slack')}});
ok('comment does not notify Slack',res.status===200&&(await res.json()).ignored===true);
calls=[];
res=await review.handleTipReview(slackReq('post_takedown'),{envGet:env(rEnv),nowSec:now,log:()=>{},fetchImpl:async(u2,o)=>{calls.push([u2,o]);return u2.includes('rest/v1')?new Response('err',{status:403}):new Response('ok',{status:200})}});
ok('db failure replies ephemeral reason, ack 200',res.status===200&&(await res.clone().json()).error==='db_failed'&&calls.some(c=>c[0].includes('hooks.slack.com')&&JSON.parse(c[1].body).response_type==='ephemeral'));
console.log(`OK ${pass}/${pass+fail}`);process.exit(fail?1:0);
