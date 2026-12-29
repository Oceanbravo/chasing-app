// 我的 / 設置 / 消息中心 / 邊緣右滑返回 / 註銷帳號 / 全站減線測試（2026-12-26）
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import { readFileSync, existsSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const html = rd('index.html');
const css = rd('assets/layout.css');
const js = rd('assets/me-settings.js');
const cloud = rd('assets/cloud-favorites.js');
const sw = rd('sw.js');
const lang = rd('assets/ui-v2-language.js');

// 我的頁
const me = html.split('id="page-profile"')[1].split('id="page-settings"')[0];
t('我的頁居中頭像＋三格快捷＋紅點徽章',
  me.includes('class="me-hero"') && me.includes('id="meAvatar"')
  && me.includes('data-me-panel="saved"') && me.includes('data-me-panel="posts"')
  && me.includes('data-me-panel="messages"') && me.includes('id="meMsgBadge"'));
t('我的頁行列表無深色開關＋幫助＋設置',
  me.includes('id="meTipsCount"') && me.includes('id="meCheckinsCount"')
  && me.includes('id="meLangLabel"') && !me.includes('深色模式') && me.includes('id="meThemeLabel"')
  && me.includes('data-open-help') && me.includes("switchPage('settings')"));

// 設置頁
const settings = html.split('id="page-settings"')[1].split('<div class="overlay" id="detailModal">')[0];
t('我的頁語言下一行為外觀，兩個入口各一且設定不重複',
  /data-open-lang-picker>[^]*?<\/button>\s*<button[^>]+data-open-theme-picker>/.test(me)
  && ['data-open-lang-picker','data-open-theme-picker'].every(attr =>
    html.split(attr).length === 2 && !settings.includes(attr))
  && js.includes("getElementById('meThemeLabel')") && js.includes("getElementById('meLangLabel')"));
t('我的頁外觀沿用三選彈窗',
  !html.includes('toggleThemeQuick') && !html.includes('meThemeSwitch')
  && me.includes('data-open-theme-picker')
  && ['dark','auto','light'].every(mode => html.includes('data-pick-theme="' + mode + '"')));
t('設置頁左上返回＋居中標題＋行列表',
  settings.includes('id="settingsBackBtn"') && settings.includes('class="subpage-head"')
  && settings.includes('data-ui-text="個人資料"') && settings.includes('id="settingsAccountEmail"')
  && !settings.includes('id="settingsLangValue"') && !settings.includes('id="settingsThemeValue"')
  && settings.includes('data-open-local-data') && settings.includes('data-open-about'));
t('設置頁底部退出登入＋註銷帳號紅字',
  settings.includes('id="settingsLogout"') && settings.includes('id="settingsDeleteAccount"')
  && cloud.includes('settings-logout-btn') && css.includes('#C62828'));

// 子分頁返回手勢
t('子分頁邊緣右滑返回手勢',
  js.includes("addEventListener('touchstart'") && js.includes("addEventListener('touchend'")
  && js.includes('touch.clientX > 28') && js.includes('handleSubpageBack'));

// 消息中心 + SQL
t('消息中心容器與無表降級',
  me.includes('id="mePanelMessages"') && me.includes('id="meMessagesList"')
  && js.includes('/rest/v1/notifications') && js.includes('暫無消息'));
t('notifications SQL 存在且含 RLS',
  existsSync(new URL('supabase/notifications.sql', R))
  && rd('supabase/notifications.sql').includes('enable row level security')
  && rd('supabase/notifications.sql').includes('notifications_select_own'));

// 註銷帳號 + Edge Function
t('註銷帳號二次確認彈窗與前端不帶 service role',
  html.includes('id="deleteAccountModal"') && html.includes('id="deleteAccountStep1"')
  && html.includes('id="deleteAccountStep2"') && html.includes('id="deleteAccountConfirmInput"')
  && js.includes('/functions/v1/delete-account')
  && !js.includes('SERVICE_ROLE') && !html.includes('SERVICE_ROLE') && !cloud.includes('SERVICE_ROLE'));
t('delete-account Edge Function 存在且驗證 JWT',
  existsSync(new URL('supabase/functions/delete-account/index.ts', R))
  && rd('supabase/functions/delete-account/index.ts').includes('/auth/v1/user')
  && rd('supabase/functions/delete-account/index.ts').includes('SUPABASE_SERVICE_ROLE_KEY')
  && rd('supabase/functions/delete-account/index.ts').includes('/auth/v1/admin/users/'));

// SW + 四語 + data 核對現行 ID
t('SW 快取版本 含 me-settings.js',
  currentCache(sw) && sw.includes('./assets/me-settings.js'));
t('新增詞條四語齊全',
  ['編輯資料', '消息中心', '幫助與反饋', '退出登入', '註銷帳號', '暫無消息', '外觀', '跟隨系統']
    .every(k => lang.includes(JSON.stringify(k) + ':[')));
t('核對 data/events.json 現行 ID', matchesRoster(JSON.parse(rd('data/events.json')).events,'legacy'));

console.log(`\n${n - f}/${n}`);
process.exit(f ? 1 : 0);
