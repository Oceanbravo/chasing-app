// Test process only. Never delegate to a network transport.
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const {mkdtemp} = fs;
let stage;
fs.mkdtemp = async prefix => stage = await mkdtemp(prefix);
syncBuiltinESMExports();
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [Date.now()])); }
  static now() { return RealDate.parse('2027-01-01T00:00:00Z'); }
};
const mode = process.env.SCENARIO;
const day = new Date().toISOString().slice(0,10);
const jp = day.replaceAll('-', '.');
const marker = 'PRIVATE_SENTINEL';
globalThis.fetch = async (url, init) => {
  if (init.method !== 'GET' || init.credentials !== 'omit' || init.redirect !== 'error' ||
      Object.keys(init.headers).join() !== 'User-Agent') throw Error(marker);
  if (mode === 'failed') throw Error(marker);
  if (url.includes('newsLis.php')) {
    if (mode === 'stale') Date.now = () => Date.parse(day + 'T00:00Z') + 172800000;
    return new Response('IVE JAPAN OFFICIAL SITE entry_list' +
      (['empty','excluded'].includes(mode) ? '<a href="newsShw.php?cd=OF1">OTHER</a>' :
        '<a href="newsShw.php?cd=' + (mode === 'known' ? 'OF10449' : 'OF999999') + '">INFO ' + jp + ' 公演 ' + marker + '</a>'));
  }
  if (url.includes('newsShw.php')) return new Response('<div>●2027年7月3日</div>',
    {status:mode === 'detail' ? 503 : 200});
  if (url.includes('aespa-official')) return new Response('newslist<span class="postdate">' + jp +
    '</span><a href="https://aespa-official.jp/news/happyholiday2026/">' +
    (mode === 'excluded' ? '公演' : 'other') + '</a>');
  if (mode === 'tamper') await fs.writeFile(stage + '/data/state.json','{}');
  if (mode === 'policy') await fs.writeFile(stage + '/assets/founder-approved.mjs','');
  if (mode === 'missing') await fs.unlink(stage + '/data/events.json');
  return new Response(mode === 'bad' ? marker :
    '<a href="/notice/abc?NoticeNumber=123">other ' + day + '</a>');
};
