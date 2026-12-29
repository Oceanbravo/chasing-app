import {currentCache} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../assets/layout.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const r04 = readFileSync(new URL('../assets/r04-integration.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS' : 'FAIL') + ' ' + name); };
// 1 色带：近透明+blur20，不再 .78/.82 高不透明
t('dark chrome near-transparent', /\[data-theme="dark"\] \.sidebar,\[data-theme="dark"\] \.topbar,\[data-theme="dark"\] \.tabbar\{[^}]*background:rgba\(20,27,38,\.20\)[^}]*backdrop-filter:blur\(24px\)/.test(css));
t('dark section head transparent no blur', /\[data-theme="dark"\] \.list-section-head[\s\S]*?background:transparent;[\s\S]*?backdrop-filter:none/.test(css));
t('no high-opacity band left', !/rgba\(20,27,38,\.(78|82)\)/.test(css));
// 2 TWICE 撤行：硬编码 stars 只剩 NAYEON，数据 star 映射保留
t('hardcoded stars no TWICE', !html.includes("name:'TWICE'"));
t('hardcoded stars has NAYEON', html.includes("name:'NAYEON'"));
t('eventArtistKey TWICE->NAYEON kept', html.includes("ev.star === 'TWICE' && /NAYEON/i.test(title)"));
// 3 toast：RO loop 过滤+真错误记录；RO 回调 rAF 延后+宽度守卫
t('error handler filters ResizeObserver loop', /ResizeObserver loop/.test(html) && html.includes("console.error('[CHASING] window error:'"));
t('RO callback raf+width guard', r04.includes('strip.clientWidth===lastW') && r04.includes('requestAnimationFrame(()=>{ruler.refresh()'));
t('SW 快取版本', currentCache(sw));
console.log(`${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
