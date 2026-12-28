// 雲端登入＋收藏同步靜態契約（2026-12-21）。真請求形狀/UI 路徑由 Mock 攔截冒煙驗；
// 真帳號端到端 NOT RUN（需創始人確認信）。後端真測：user_favorites 4 欄、RLS 本人、autoconfirm=false。
import {readFileSync} from 'node:fs';
const rd=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;if(!c){f++;console.log('FAIL',name,x);}};
const js=rd('assets/cloud-favorites.js'), idx=rd('index.html'), sw=rd('sw.js'), lang=rd('assets/ui-v2-language.js');
t('只用 publishable key，無 secret/service_role/JWT',js.includes('sb_publishable_')&&
  !/sb_secret_|service_role|eyJ[A-Za-z0-9_-]{20,}/.test(js));
t('publishable 只放 apikey，不當 Bearer',js.includes('apikey:PUBLISHABLE_KEY')&&!js.includes("'Bearer '+PUBLISHABLE_KEY"));
t('零 CDN/第三方 SDK',!/unpkg|cdn\.|supabase-js|import\(|from 'http/.test(js.replace(/\/\*[\s\S]*?\*\//,'')));
t('Auth REST 驗證碼端點+refresh+user',['/auth/v1/otp','/auth/v1/verify','/auth/v1/token?grant_type=password',
  '/auth/v1/token?grant_type=refresh_token','/auth/v1/recover','/auth/v1/logout','/auth/v1/user'].every(x=>js.includes(x)));
t('redirect_to 回本站（非寫死 localhost）',js.includes('redirect_to=')&&js.includes('location.origin+location.pathname')&&!js.includes('localhost'));
t('收藏只送 user_id/event_id（4 欄表）',js.includes('({user_id:uid,event_id})')&&
  !/created_at:|updated_at:|snapshot:|title:/.test(js));
t('upsert 防重 PK',js.includes('on_conflict=user_id,event_id')&&js.includes('resolution=merge-duplicates'));
t('GET/DELETE 都帶 user_id 過濾',js.includes("?select=event_id&user_id=eq.")&&js.includes("?user_id=eq.'+encodeURIComponent(uid)+\n      '&event_id=eq."));
t('密碼不儲存（storage 只寫 session/收藏）',!/(localStorage|sessionStorage)\.setItem\([^)]*password/i.test(js)&&
  !js.includes('console.'));
t('D01 登入只上傳同意匯入、恢復雲端為準',js.includes("mode==='merge'")&&js.includes("syncFavorites('cloud')")&&js.includes('importIds')&&js.includes('window.confirm')&&js.includes("bucketKey")&&js.includes("switchOwner('guest')"));
t('雲端失敗回滾+明示',js.includes('收藏未能寫入雲端，已還原')&&js.includes('before===null'));
t('確認信/重設 hash 消費且 token 移出網址',js.includes("type')==='recovery'")&&js.includes('history.replaceState'));
t('錯誤如實映射（密碼錯/未確認/429/網路）',['invalid_credentials','email_not_confirmed','429','network'].every(x=>js.includes(x)));
t('世代守衛擋登出後舊結果',js.includes('gen!==generation'));
t('入口：側邊欄+我的頭像層，設定頁無帳號表單',idx.includes('data-cloud-entry')&&idx.includes('cloudProfileEntry')&&!idx.includes('id="uiV2Account"')
  &&idx.includes('data-me-open')&&js.includes('openAccountLayer')&&js.includes('使用密碼登入')&&!js.includes('cloud-login-big')&&!js.includes('id="cloudAuthForm"'));
t('coordination 讓位真雲端',rd('assets/ui-v2-coordination.js').includes('window.ChasingCloud'));
t('SW v55+CORE+私人排除',sw.includes("'chasing-v76'")&&sw.includes('./assets/cloud-favorites.js')&&sw.includes("req.headers.has('Authorization')"));
t('登出刊頭不帶暱稱、保存頭像要雲端確認',js.includes("session?nicknameNow():''")&&js.includes('result?.cloud')
  &&!js.includes("layerNotice(t('已儲存'),'ok')"));
t('詳情/設定文案跟上真功能',idx.includes('登入後同步雲端')&&!idx.includes('帳號與雲端同步不可用'));
const keys=[...js.matchAll(/\bt\('([^']*[\u3400-\u9fff][^']*)'\)/g)].map(m=>m[1]);
const missing=[...new Set(keys)].filter(k=>!lang.includes(JSON.stringify(k)+':['));
t('雲端四語鍵全齊（繁鍵+簡英韓）',missing.length===0,missing.join(' | '));
t('表單密碼欄 type=password+autocomplete',js.includes('type="password" autocomplete="current-password"')&&js.includes('autocomplete="new-password"'));
t('OTP 自動註冊與 email 驗碼',js.includes('create_user:true')&&js.includes("token,type:'email'")&&!js.includes('/auth/v1/signup'));
t('六位碼與重寄冷卻',js.includes('autocomplete="one-time-code"')&&js.includes('Date.now()+60000')&&js.includes('button.disabled=seconds>0'));
t('設定及重設共用二次確認',idx.includes('id="settingsPassword"')&&js.includes("newPassword!==document.getElementById('cloudConfirm').value")&&js.includes("p.get('type')==='recovery'"));
t('驗證碼樣式離線可用',sw.includes('./assets/code-entry.css')&&idx.includes('assets/code-entry.css'));
t('Google OAuth 按鈕與授權端點',js.includes('id="cloudGoogleBtn"')&&js.includes('/auth/v1/authorize?provider=google&redirect_to=')&&js.includes('signInWithGoogle')&&rd('assets/code-entry.css').includes('.cloud-google-btn')&&rd('assets/code-entry.css').includes('border-radius:0'));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
