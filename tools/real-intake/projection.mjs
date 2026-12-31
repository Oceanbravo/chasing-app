// Private review projection only. This module never opens a public writer.
// The independent operator pin authenticates exact bytes, not legal rights.
import { open, realpath, constants } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';

const h = value => createHash('sha256').update(value).digest('hex');
const hex = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const requireValid = ok => { if (!ok) throw Error('PROJECTION_BLOCKED'); };
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x)
  && Object.getPrototypeOf(x) === Object.prototype;
const keys = (x, list) => plain(x) && same(Object.keys(x).sort(), [...list].sort());
const fieldSet = Object.freeze(['id','artist','date','title','city','venue','sourceUrl']);
const providerNames = Object.freeze(['fetchIveJapan','fetchAespaJapan','fetchTwiceNotice']);
// Only IVE's pinned detail parser returns actual implementation dates.
// The aespa and TWICE list parsers deliberately use announcement-date placeholders.
const projectableProvider = 'fetchIveJapan';
const identifier = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(s);
const text = (s, max=220) => typeof s === 'string' && s.trim() === s && s.length > 0 &&
  s.length <= max && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s);
const known = s => text(s) && !/^(?:待确认|待確認|未公布|未公佈|不明|unknown|tbd|tba|日本|한국)$/i.test(s);
const date = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s+'T00:00:00Z')) && new Date(s+'T00:00:00Z').toISOString().slice(0,10) === s;
const utc = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const canonical = x => Array.isArray(x) ? '['+x.map(canonical).join(',')+']' :
  plain(x) ? '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}' :
  JSON.stringify(x);
export const observationHash = row => h(canonical(row));

// Exact source URL recognition. An official notice is not a ticketing URL.
const permittedUrl = (source, url) => typeof url === 'string' && url.length <= 500 && (
  source === 'fetchIveJapan' ? /^https:\/\/ive-official\.jp\/mob\/news\/newsShw\.php\?site=DIVE&cd=OF\d+$/.test(url)
  : source === 'fetchAespaJapan' ? /^https:\/\/aespa-official\.jp\/news\/[a-z0-9_-]+\/$/i.test(url)
  : source === 'fetchTwiceNotice' && /^https:\/\/twice\.jype\.com\/notice\/[A-Za-z0-9_-]+\?NoticeNumber=\d+$/.test(url)
);

export async function loadPolicy({path, pin, expectedHead, expectedBase, fixture, instant}) {
  requireValid(hex(pin) && hex(expectedHead) && typeof path==='string' &&
    path === resolve(path) && await realpath(dirname(path)) === dirname(path));
  const checkout = await realpath(process.cwd());
  requireValid(!path.startsWith(checkout+'/') && path !== checkout);
  const f = await open(path, constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let bytes;
  try {
    const s = await f.stat();
    requireValid(s.isFile() && s.nlink===1 && s.uid===process.getuid() && !(s.mode&0o077) && s.size>0 && s.size<=262144);
    bytes=await f.readFile();
    requireValid(bytes.length===s.size && h(bytes)===pin);
  } finally { await f.close(); }
  const p = JSON.parse(bytes);
  requireValid(bytes.equals(Buffer.from(JSON.stringify(p,null,2)+'\n')));
  requireValid(keys(p,['schema','purpose','expectedPrivateHead','collectorBase','validFrom','validUntil','sources','grants'])
    && p.schema==='private-projection-1' && p.purpose===(fixture?'FIXTURE_REVIEW_ONLY':'OPERATOR_APPROVED_REVIEW_ONLY')
    && p.expectedPrivateHead===expectedHead && p.collectorBase===expectedBase
    && utc(p.validFrom) && utc(p.validUntil) && utc(instant)
    && Date.parse(p.validFrom)<=Date.parse(instant) && Date.parse(instant)<Date.parse(p.validUntil)
    && Date.parse(p.validUntil)-Date.parse(p.validFrom)<=86400000
    && Array.isArray(p.sources) && p.sources.length>0 && p.sources.length<=providerNames.length
    && Array.isArray(p.grants) && p.grants.length<=100);
  const sources = new Set();
  for (const item of p.sources) {
    requireValid(keys(item,['provider','method','rightsRef']) && providerNames.includes(item.provider)
      && !sources.has(item.provider) && item.method==='PUBLIC_NOTICE_GET' && text(item.rightsRef));
    sources.add(item.provider);
  }
  const ids=new Set();
  for(const g of p.grants){
    requireValid(keys(g,['provider','observationSha256','decisionRef','rightsRef','authoredTitle','facts'])
      && sources.has(g.provider) && g.provider===projectableProvider && hex(g.observationSha256) && text(g.decisionRef) && text(g.rightsRef)
      && g.authoredTitle===true && plain(g.facts) && Object.keys(g.facts).every(k=>fieldSet.includes(k))
      && identifier(g.facts.id) && !ids.has(g.facts.id.toLowerCase()) && date(g.facts.date)
      && g.facts.artist==='IVE' && text(g.facts.title));
    ids.add(g.facts.id.toLowerCase());
    for(const k of ['city','venue']) if(Object.hasOwn(g.facts,k))requireValid(known(g.facts[k]));
    if(Object.hasOwn(g.facts,'sourceUrl')) requireValid(permittedUrl(g.provider,g.facts.sourceUrl));
    requireValid(!('venue' in g.facts) || 'city' in g.facts);
  }
  return {policy:p,sources,pin};
}

// Inputs are only held in memory by the actual pinned intake execution.
// Not a receipt parser or a public admission envelope.
export function prepareReview({policy,observed,pending,publicRows,quarantined,checkedAt,fixture}) {
  requireValid(utc(checkedAt) && Date.parse(checkedAt)<Date.parse(policy.validUntil));
  const current = new Map();
  for(const [provider, rows] of observed) for(const row of rows){
    const id=String(row.id).toLowerCase(); const list=current.get(id)??[];
    list.push({provider,row});current.set(id,list);
  }
  const queued=new Map(pending.map(x=>[String(x.id).toLowerCase(),x]));
  const published=new Set(publicRows.map(x=>String(x.id).toLowerCase()));
  const result=[];
  const counts={eligible:0,unmatched:0,blocked:0};
  for(const g of policy.grants){
    const id=g.facts.id.toLowerCase(), matches=current.get(id)??[], q=queued.get(id);
    if(!matches.length){counts.unmatched++;continue;}
    const row=matches[0].row;
    if(g.provider!==projectableProvider || matches.length!==1 || matches[0].provider!==g.provider || !q || published.has(id)
      || row.id!==g.facts.id || row.star!==g.facts.artist || row.date!==g.facts.date || row.date<checkedAt.slice(0,10)
      || !same(row,q) || observationHash(row)!==g.observationSha256
      || quarantined(row) || quarantined({...row,title:g.facts.title})
      || /^(?:withdrawn|cancelled|canceled|撤回|取消|已取消)$/i.test(String(row.status??''))
      || ('city' in g.facts && g.facts.city!==row.city)
      || ('venue' in g.facts && g.facts.venue!==row.location)
      || ('sourceUrl' in g.facts && g.facts.sourceUrl!==row.ticket_url)){
      counts.blocked++;continue;
    }
    // Exactly the approved projection schema. No metadata, raw source,
    // provenance receipt, ticket URL, status inference, or unapproved time.
    const clean={id:g.facts.id,artist:g.facts.artist,date:g.facts.date,title:g.facts.title};
    for(const k of ['city','venue','sourceUrl']) if(Object.hasOwn(g.facts,k)) clean[k]=g.facts[k];
    result.push(clean);counts.eligible++;
  }
  result.sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const projection=result.length?{schema:'private-review-1',purpose:fixture?'FIXTURE_NOT_PUBLIC':'REVIEW_ONLY_NOT_PUBLIC',events:result}:null;
  return {projection,counts};
}

// For manual field review, pin the exact current observations in the private
// stage; never serialize the original row into a public-facing artifact.
export function approvalRequests(observed,pending,quarantined){
  const out=[];
  const q=new Map(pending.map(row=>[row.id,row]));
  for(const [provider,rows] of observed) for(const row of rows){
    if(q.has(row.id) && same(q.get(row.id),row) && !quarantined(row))
      out.push({provider,id:row.id,observationSha256:observationHash(row),artist:row.star,
        ...(provider===projectableProvider?{date:row.date,
          ...(known(row.city)?{city:row.city}:{}),...(known(row.location)?{venue:row.location}:{})}
          :{discoveryOnly:true,noticeDate:row.date}),
        ...(permittedUrl(provider,row.ticket_url)?{sourceUrl:row.ticket_url}:{})});
  }
  return out;
}
