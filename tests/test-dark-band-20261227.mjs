import {currentCache} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../assets/layout.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS' : 'FAIL') + ' ' + name); };
// 深色吸顶/固定条不得再用实色 --paper 压渐变
t('dark chrome translucent+blur', /\[data-theme="dark"\] \.sidebar,\[data-theme="dark"\] \.topbar,\[data-theme="dark"\] \.tabbar\{[^}]*background:rgba\(20,27,38,\.20\)[^}]*backdrop-filter:blur/.test(css));
t('dark section head transparent no blur', /\[data-theme="dark"\] \.list-section-head[\s\S]*?background:transparent;border-bottom-color:transparent;box-shadow:none;[\s\S]*?backdrop-filter:none/.test(css) && !/rgba\(20,27,38,\.(05|13)\)/.test(css));
t('no dark solid paper chrome', !/\[data-theme="dark"\] \.sidebar[^{]*\{background:var\(--paper\)/.test(css));
t('dark timeline track transparent', /\[data-theme="dark"\] \.ui-v2-tracks \.r04-track\{\s*background:transparent/.test(css));
t('webkit backdrop prefix for iOS chrome', (css.match(/-webkit-backdrop-filter:blur/g) || []).length >= 1);
t('SW 快取版本', currentCache(sw));
console.log(`${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
