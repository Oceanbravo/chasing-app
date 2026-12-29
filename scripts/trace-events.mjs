// Local, read-only reconstruction. Never upload this output to the public tree.
// node scripts/trace-events.mjs <full commit> <exact event ID | --all>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readBlobs } from './git-blobs.mjs';

const files = new Map([
  ['data/state.json','pendingReview'],
  ['data/curated-events.json','curated'],
  ['data/events.json','legacySnapshot'],
  ['data/founder-approved.json','founderFile'],
]);
const git = (...args) => execFileSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024}).trim();
const hash = row => createHash('sha256').update(JSON.stringify(row)).digest('hex');
const keys = [
  [/^auto-berriz-cal-([\w-]+)$/,'berriz-calendar'],
  [/^auto-berriz-(\d+)$/,'berriz-notice'],
  [/^auto-ivejp-(OF\d+)-\d{4}-\d{2}-\d{2}(?:-slot-[a-f0-9]{24})?$/,'ive-japan'],
  [/^auto-kopis-([\w-]+)$/,'kopis'],
  [/^auto-starship-([\w-]+)$/,'starship'],
  [/^auto-aespa-jp-([\w-]+)$/,'aespa-japan'],
  [/^auto-twice-notice-(\d+)$/,'twice-notice'],
  [/^auto-x-(\d+)$/,'x'],
  [/^auto-yt-([\w-]+)$/,'youtube'],
];

// Retain exact Git locators, never copy contact fields, raw content or URL queries.
function linkedId(url) {
  const host = url.hostname.replace(/^www\./, '');
  // A listing, video or notice can describe several shows. Its native ID
  // identifies the evidence only, never a unique show or a merge authority.
  if (host === 'instagram.com') return url.pathname.match(/^\/(?:p|reel)\/([\w-]+)\/?$/)?.[1];
  if (host === 'berriz.in') return url.pathname.match(/^\/[^/]+\/[^/]+\/notice\/(\d+)\/?$/)?.[1];
  if (host === 'ive-official.jp' && url.pathname.endsWith('/newsShw.php'))
    return url.searchParams.get('cd')?.match(/^OF\d+$/)?.[0];
  if (host === 'youtube.com' && url.pathname === '/watch')
    return url.searchParams.get('v')?.match(/^[\w-]{11}$/)?.[0];
  if (host === 'ticket.melon.com' && url.pathname === '/performance/index.htm')
    return url.searchParams.get('prodId')?.match(/^\d+$/)?.[0];
}

function sourceRefs(id,row) {
  const refs = [];
  for (const [pattern,sourceId] of keys) {
    const match = id.match(pattern);
    if (match) refs.push({sourceId,nativeId:match[1],basis:'adapterId'});
  }
  if (row.kopis?.mt20id) refs.push({sourceId:'kopis',nativeId:row.kopis.mt20id,basis:'kopis.mt20id'});
  for (const [index,source] of (row.sources ?? []).entries())
    refs.push({sourceId:source.sourceId ?? null,nativeId:source.nativeId ?? null,basis:'sources['+index+']'});
  for (const field of ['official_url','sourceUrl','ticket_url']) {
    if (!row[field]) continue;
    try {
      const url = new URL(row[field]);
      if (url.protocol === 'https:' || url.protocol === 'http:')
        refs.push({sourceId:url.hostname,nativeId:linkedId(url) ?? null,basis:field});
    } catch { /* historical strings remain in the referenced blob */ }
  }
  return refs;
}

export function trace(commit, selected) {
  if (!/^[0-9a-f]{40}$/.test(commit) || !selected) throw Error('EXPECTED_FULL_SHA_AND_ID_OR_ALL');
  if (git('rev-parse','--is-shallow-repository') !== 'false') throw Error('SHALLOW_HISTORY');
  if (git('rev-parse','--verify',commit+'^{commit}') !== commit) throw Error('INVALID_COMMIT');
  const log = git('log','--reverse','--first-parent','--diff-merges=first-parent','--no-renames',
    '--no-abbrev','--format=@%H %cI','--raw',commit,'--',...files.keys());
  const revisions=[];
  let batch,at;
  for (const line of log.split('\n')) {
    if (!line) continue;
    if (line.startsWith('@')) { [batch,at]=line.slice(1).split(' '); continue; }
    const [info,path]=line.split('\t'), blob=info.split(' ')[3];
    if (!files.has(path) || !blob) throw Error('HISTORY_PARSE_ERROR');
    revisions.push({batch,at,path,blob:/^0+$/.test(blob)?null:blob});
  }
  const blobs=readBlobs(revisions.filter(r=>r.blob).map(r=>r.blob));
  const traces=new Map(), last=new Map();
  for (const revision of revisions) {
    const {batch,at,path,blob}=revision;
    const doc=blob ? JSON.parse(blobs.next().value.toString('utf8')) : {};
    const rows=files.get(path)==='pendingReview' ? (doc.pendingReview ?? []) : (doc.events ?? []);
    if (!Array.isArray(rows)) throw Error('INVALID_HISTORY '+batch);
    const current=new Map(),prior=last.get(path) ?? new Map();
    for (const row of rows) {
      const id=row.eventId ?? row.id;
      if (selected!=='--all' && id!==selected) continue;
      if (!id || current.has(id)) throw Error('AMBIGUOUS_HISTORY '+batch+' '+path);
      current.set(id,row);
    }
    for (const id of new Set([...current.keys(),...prior.keys()])) {
      const after=current.get(id), before=prior.get(id);
      if (isDeepStrictEqual(after,before)) continue;
      if (!traces.has(id)) traces.set(id,{id,reviewKey:createHash('sha256').update(id.normalize('NFKC')).digest('hex').slice(0,24),
        firstSeenInGit:at,firstCommit:batch,active:{},changes:[]});
      const record=traces.get(id);
      const change={...revision,action:!before?'added':!after?'removed':'changed',
        version:after ? hash(after) : null,
        fields:[...new Set([...Object.keys(before||{}),...Object.keys(after||{})])]
          .filter(k=>!isDeepStrictEqual(before?.[k],after?.[k])).sort(),
        sources:after ? sourceRefs(id,after) : []};
      record.changes.push(change);
      record.lastChangedInGit=at;
      record.lastCommit=batch;
      if (after) record.active[files.get(path)]=record.changes.length-1;
      else delete record.active[files.get(path)];
    }
    last.set(path,current);
  }
  if (selected!=='--all' && !traces.has(selected)) throw Error('UNKNOWN_EVENT_ID');
  return {commit,firstParent:true,records:[...traces.values()]};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(trace(process.argv[2],process.argv[3]))); }
  catch (e) { console.error('TRACE_STOP',e instanceof SyntaxError ? 'INVALID_HISTORY_JSON' : e.message);process.exitCode=1; }
}
