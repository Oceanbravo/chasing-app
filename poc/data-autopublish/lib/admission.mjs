import {ID,ARTISTS,canonId,isHeld,validPublic,publicKeys} from './common.mjs';
const envelope=['source','method','rights'];
export function project(rec,policy){
  const result={}; const src=policy.approvedSources[rec.source];
  for(const k of publicKeys)if(src.fields.includes(k)&&rec[k]!==undefined)result[k]=rec[k];
  return result;
}
// Fixture-only trusted acquisition envelope. Production source adapters and rights policy are not enabled by this PoC.
export function classify(rec,policy,existing=new Map(),tombstones=new Set()){
  const review=reason=>({decision:'REVIEW',reason}), deny=reason=>({decision:'DENY',reason});
  if(!rec||typeof rec.id!=='string'||!ID.test(rec.id))return review('invalid-id');
  if(isHeld(rec))return deny('hold');
  if(rec.private||rec.memberOnly||rec.rawText)return deny('restricted-content');
  if(policy.environment!=='fixture-only')return deny('production-not-authorized');
  const src=Object.hasOwn(policy.approvedSources,rec.source)?policy.approvedSources[rec.source]:null;
  if(!src||!src.methods.includes(rec.method)||rec.rights!==src.rights)return review('source-or-rights-unapproved');
  if(Object.keys(rec).some(k=>!src.fields.includes(k)&&!envelope.includes(k)))return review('unapproved-field');
  const prior=existing.get(canonId(rec.id));
  if(rec.status==='withdrawn'){
    if(!prior||rec.id!==prior.id||rec.artist!==prior.artist)return review('withdrawal-identity-unclear');
    return {decision:'AUTO',reason:'approved-withdrawal',action:'withdraw'};
  }
  if(tombstones.has(canonId(rec.id))&&!(prior?.status==='cancelled'&&rec.status==='cancelled'))return deny('withdrawn-or-cancelled');
  if(!validPublic(project(rec,policy),src.allowedHosts))return review('invalid-value');
  if(prior&&(prior.id!==rec.id||prior.artist!==rec.artist||prior.date.slice(0,10)!==rec.date.slice(0,10)))return review('identity-or-day-conflict');
  return {decision:'AUTO',reason:'approved-fixture',action:rec.status==='cancelled'?'cancel':'upsert'};
}
