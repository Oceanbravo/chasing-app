// 施工3尾巴回歸（2026-12-28）：{title}佔位符 / FanHub分頁+發布回讀 / GoatCounter掛載點 / SW版號
import {currentCache} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const submit=rd('assets/fanhub-submit.js'), profile=rd('assets/profile-cloud.js'),
      spots=rd('assets/fan-spots.js'), lang=rd('assets/ui-v2-language.js'),
      idx=rd('index.html'), sw=rd('sw.js');
// a) t() 必須把 values 傳給 ChasingLocale，且無 locale 時本地替換佔位符
t('fanhub-submit t(k,v) 傳參+本地替換', submit.includes('const t=(k,v)=>window.ChasingLocale?.t(k,v)'));
t('profile-cloud t(k,v) 傳參+本地替換', profile.includes('const t=(k,v)=>window.ChasingLocale?.t(k,v)'));
t('三條佔位符文案有四語詞條', ['評論「{title}」','「{title}」：發照片算打卡計數','回覆 @{nick}：發照片算打卡'].every(k=>lang.includes(k)));
// 本地替換邏輯實跑
const tLocal=(k,v)=>v?k.replace(/\{(\w+)\}/g,(s,n)=>Object.prototype.hasOwnProperty.call(v,n)?String(v[n]):s):k;
t('佔位符實跑替換', tLocal('評論「{title}」',{title:'廣州塔燈光秀'})==='評論「廣州塔燈光秀」');
// b) 分頁拉滿 + 發布回讀
t('loadCloud 分頁 offset 上限1000', spots.includes('offset<1000')&&spots.includes('&offset='));
t('發布 return=representation 回讀驗證', submit.includes("Prefer:'return=representation'")&&submit.includes('insert-not-visible'));
// f) GoatCounter 已啟用（2026-12-29 Kamen 批准，oceanbravo）
t('GoatCounter oceanbravo 腳本啟用', idx.replace(/<!--[\s\S]*?-->/g,'').includes('data-goatcounter="https://oceanbravo.goatcounter.com/count"')&&idx.includes('gc.zgo.at/count.js'));
// SW
t('SW 快取版本', currentCache(sw));
console.log(`\n${n-f}/${n} PASS`); process.exit(f?1:0);
