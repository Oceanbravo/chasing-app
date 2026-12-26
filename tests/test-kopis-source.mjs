// KOPIS 来源映射离线测试：IVE 白名单、官方 ID 去重键、期间不展开、待核标签。
import { kopisToEvents, partitionAuto } from '../scripts/fetch-events.mjs';
let pass = 0, fail = 0;
const t = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); ok ? pass++ : fail++; };
const rec = (o) => ({ mt20id: 'PF12345', prfnm: 'IVE CONCERT', prfpdfrom: '2027.01.29', prfpdto: '2027.01.31',
  fcltynm: 'KSPO DOME', dtguidance: '금요일 19:00', pcseguidance: '전석 154,000원', prfstate: '공연예정', artists: ['IVE'], ...o });
const evs = kopisToEvents([rec(), rec({ mt20id: 'PF999', artists: ['aespa'] }), rec({ mt20id: 'bad id!' }), rec({ prfpdfrom: 'x' }), null]);
t('只留 IVE 且 id/日期合法', evs.length === 1);
t('id 用官方 mt20id', evs[0].id === 'auto-kopis-PF12345');
t('期间保留 endDate 不展开', evs[0].date === '2027-01-29' && evs[0].endDate === '2027-01-31');
t('待核标签齐', evs[0].tags.includes('待核实') && evs[0].tags.includes('KOPIS'));
t('desc 明示不自动上站+出处', evs[0].desc.includes('绝不自动上站') && evs[0].desc.includes('kopis.or.kr'));
const { publish, pending } = partitionAuto(evs, new Set());
t('新 id 进待核不发布', publish.length === 0 && pending.length === 1);
console.log(`\n${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
