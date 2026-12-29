// 個人資料全雲端（2026-12-21）：純函數決策＋靜態契約。真路徑由 Mock 冒煙驗；真帳號 NOT RUN。
import {currentCache} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
const rd=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;if(!c){f++;console.log('FAIL',name,x);}};
const js=rd('assets/profile-cloud.js'), idx=rd('index.html'), sw=rd('sw.js'),
  lang=rd('assets/ui-v2-language.js'), cloud=rd('assets/cloud-favorites.js'),
  spots=rd('assets/fan-spots.js'), submit=rd('assets/fanhub-submit.js'), sql=rd('docs/profile-cloud.sql');
const logic=js.split('PROFILE-CLOUD-LOGIC-START')[1].split('\n').slice(1).join('\n').split('// PROFILE-CLOUD-LOGIC-END')[0];
const {pcNicknameDecision,pcAvatarUrl,pcSafeAvatarUrl,pcPrefsDecision,pcPrefsBody,pcFollowsDecision,pcAvatarSyncDecision}
  =new Function(logic+';return {pcNicknameDecision,pcAvatarUrl,pcSafeAvatarUrl,pcPrefsDecision,pcPrefsBody,pcFollowsDecision,pcAvatarSyncDecision};')();
const U='https://arzmicnoslhdjmhpfjqk.supabase.co', UID='11111111-1111-1111-1111-111111111111';
// 暱稱
t('雲端真暱稱贏本機',pcNicknameDecision('雲端真','本機舊').use==='雲端真'&&!pcNicknameDecision('雲端真','本機舊').upload);
t('雲端預設 No.1＋本機有→上傳本機',pcNicknameDecision('No.1','Kamen').use==='Kamen'&&pcNicknameDecision('No.1','Kamen').upload);
t('雲端空＋本機有→上傳',pcNicknameDecision(null,'Kamen').upload===true);
t('都空不動',pcNicknameDecision('No.1','').upload===false);
t('暱稱截 20',pcNicknameDecision('x'.repeat(40),'').use.length===20);
// 頭像路徑/URL
t('avatar_path→公開 URL',pcAvatarUrl(U,'avatars/'+UID+'/avatar-1.jpg')===U+'/storage/v1/object/public/avatars/'+UID+'/avatar-1.jpg');
t('外部/遍歷路徑拒',pcAvatarUrl(U,'https://evil/x.jpg')===''&&pcAvatarUrl(U,'avatars/../../x')===''&&pcAvatarUrl(U,null)==='');
t('只認本站 avatars URL',pcSafeAvatarUrl(U+'/storage/v1/object/public/avatars/a/b.jpg',U)!==''
  &&pcSafeAvatarUrl('https://evil.example/track.gif',U)===''&&pcSafeAvatarUrl('data:image/jpeg;base64,x',U)==='');
// 設定
const local={theme:'dark',language:'ko'};
t('settings.ui 存在→雲端贏',(()=>{const d=pcPrefsDecision({theme_mode:'light',language:'zh-CN',settings:{ui:{theme:'auto',language:'en'}}},local,false);
  return d.source==='cloud'&&d.theme==='auto'&&d.language==='en'&&!d.upload;})());
t('觸發器預設（light/zh-CN/無 ui）不洗本機深色',(()=>{const d=pcPrefsDecision({theme_mode:'light',language:'zh-CN',settings:{}},local,false);
  return d.source==='local'&&d.theme==='dark'&&d.language==='ko'&&d.upload;})());
t('SQL 未貼→pending 降級',pcPrefsDecision({theme_mode:'light',language:'zh-CN'},local,true).source==='pending');
t('雲端壞值回退本機',pcPrefsDecision({settings:{ui:{theme:'neon',language:'xx'}},theme_mode:'bad',language:'bad'},local,false).theme==='dark');
t('貼 SQL 後 body 帶 settings+auto',(()=>{const b=pcPrefsBody(UID,'auto','en',false);
  return b.theme_mode==='auto'&&b.settings.ui.theme==='auto'&&b.language==='en';})());
t('未貼 SQL auto 不硬送（check 會擋）',!('theme_mode' in pcPrefsBody(UID,'auto','en',true))
  &&pcPrefsBody(UID,'dark','en',true).theme_mode==='dark'&&!('settings' in pcPrefsBody(UID,'dark','en',true)));
// 關注
t('登入聯集上傳本機獨有',(()=>{const d=pcFollowsDecision(['ive'],['ive','aespa'],'merge');
  return d.use.length===2&&d.upload.join()==='aespa';})());
t('恢復雲端為準（取消不復活）',pcFollowsDecision(['ive'],['ive','aespa'],'cloud').use.join()==='ive');
t('未知藝人 id 丟棄',pcFollowsDecision(['ive','hacked'],['x'],'merge').use.join()==='ive');
t('雲端有頭像→雲端贏',(()=>{const d=pcAvatarSyncDecision('https://cloud/a.jpg','data:image/jpeg;base64,xx','data:image/jpeg;base64,yy');
  return d.source==='cloud'&&d.use==='https://cloud/a.jpg'&&!d.upload;})());
t('雲端空＋本機有→保留本機並補傳',(()=>{const d=pcAvatarSyncDecision('','data:image/jpeg;base64,xx','');
  return d.source==='local'&&d.use==='data:image/jpeg;base64,xx'&&d.upload;})());
t('雲端空＋待補傳→不洗本機',(()=>{const d=pcAvatarSyncDecision('', '', 'data:image/jpeg;base64,zz');
  return d.source==='local'&&d.use==='data:image/jpeg;base64,zz'&&d.upload;})());
t('雲端空＋本機空→不動',(()=>{const d=pcAvatarSyncDecision('','','');
  return d.source==='empty'&&d.use===''&&!d.upload;})());
// 契約
t('現有三表＋avatars，不新建表',js.includes('/rest/v1/profiles')&&js.includes('/rest/v1/user_preferences')
  &&js.includes('/rest/v1/user_follows')&&cloud.includes("/storage/v1/object/avatars/")&&!sql.includes('create table'));
t('頭像時間戳檔名+512KB 壓縮+自己資料夾',cloud.includes("'/avatar-'+Date.now()+'.jpg'")&&js.includes('512*1024'));
t('PATCH 無列才 INSERT（舊帳號）',js.includes('patchOrInsert')&&sql.includes('profiles own insert'));
t('首次拉雲端前不推（ready 守衛）',js.includes('if(!ready||syncing)return'));
t('失敗如實不假成功（暱稱/頭像/關注回滾）',js.includes('頭像未能上傳雲端')&&js.includes('關注未能寫入雲端，已還原')
  &&js.includes('confirmAvatarOnCloud')&&js.includes('avatar_path 未寫入雲端'));
t('登出清本機暱稱頭像、未登入不畫身份',js.includes('clearIdentityCache')&&js.includes("del('chasing-avatar')")
  &&js.includes("if(!session())return '';")&&cloud.includes("session?nicknameNow():''"));
t('保存頭像須雲端確認才報成功',cloud.includes("result?.cloud")&&cloud.includes("頭像已同步到雲端。")
  &&!cloud.includes("layerNotice(t('已儲存'),'ok')"));
t('SQL 冪等五缺口',sql.includes('add column if not exists settings')&&sql.includes("'light','dark','auto'")
  &&sql.includes('drop policy if exists')&&sql.includes('on conflict (id) do update')&&!/sb_publishable_|sb_secret_/.test(sql));
t('SQL RLS 自己讀寫+profiles 公開讀',sql.includes('auth.uid() = user_id')&&sql.includes('profiles public read'));
t('登入/恢復/登出事件接線',cloud.includes("emitAuth('merge')")&&cloud.includes("emitAuth('cloud')")
  &&cloud.includes("emitAuth('out')")&&js.includes('chasing-auth-change'));
t('FanHub 發帖帶雲端暱稱+頭像 URL',submit.includes('ChasingProfileCloud?.nickname')&&submit.includes('avatarUrl:avatarUrl||null'));
t('目錄行不渲染帖卡頭像，頭像解析仍只認本站',!spots.includes('fan-post-avatar')&&spots.includes('fanPostAvatarOrNull')&&spots.includes('public\\/avatars\\/'));
t('舊文案清掉',!idx.includes('暱稱與頭像只存在這台裝置')&&!cloud.includes('仍只在此裝置')&&!idx.includes('本機個人資料'));
t('設定頁關注開關+同步說明',idx.includes('id="profileFollows"')&&idx.includes('id="profileCloudNote"'));
t('SW 快取版本+CORE',currentCache(sw)&&sw.includes('./assets/profile-cloud.js'));
t('語言可程式切換',lang.includes('setLanguage'));
const keys=[...js.matchAll(/\bt\('([^']*[\u3400-\u9fff][^']*)'\)/g)].map(m=>m[1]);
const missing=[...new Set(keys)].filter(k=>!lang.includes(JSON.stringify(k)+':['));
t('四語鍵全齊',missing.length===0,missing.join(' | '));
t('不同步 session/快取',!/chasing-cloud-session|chasing-approved-catalog|chasing-db'/.test(js.replace(/\/\*[\s\S]*?\*\//g,'')));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
