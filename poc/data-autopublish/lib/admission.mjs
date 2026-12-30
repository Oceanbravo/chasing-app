export function classify(rec,policy,existing=new Map()){
  if(!rec||!rec.id) return {decision:'DENY',reason:'missing-id'};
  if(policy.holdIds.includes(String(rec.id).toLowerCase())) return {decision:'DENY',reason:'hold'};
  if(rec.withdrawn||rec.status==='withdrawn') return {decision:'DENY',reason:'withdrawn'};
  if(rec.private||rec.memberOnly||rec.rawText) return {decision:'DENY',reason:'restricted-content'};
  const src=policy.approvedSources[rec.source];
  if(!src) return {decision:'REVIEW',reason:'unknown-source'};
  if(!src.methods.includes(rec.method)) return {decision:'REVIEW',reason:'unapproved-method'};
  if(rec.rights!==src.rights) return {decision:'REVIEW',reason:'rights-unclear'};
  if(!rec.date||!rec.timezone) return {decision:'REVIEW',reason:'time-unclear'};
  const extra=Object.keys(rec).filter(k=>!src.fields.includes(k)&&!['source','method','rights'].includes(k));
  if(extra.length) return {decision:'REVIEW',reason:'unapproved-fields:'+extra.join(',')};
  if(isNaN(Date.parse(rec.date))) return {decision:'REVIEW',reason:'bad-date'};
  try{Intl.DateTimeFormat('en',{timeZone:rec.timezone});}catch{return {decision:'REVIEW',reason:'bad-timezone'};}
  if(rec.ticketUrl&&!/^https:\/\//.test(rec.ticketUrl)) return {decision:'REVIEW',reason:'bad-url'};
  if(rec.status&&!['scheduled','cancelled'].includes(rec.status)) return {decision:'REVIEW',reason:'bad-status'};
  const prev=existing.get(rec.id);
  if(prev&&prev.date!==rec.date) return {decision:'REVIEW',reason:'conflict'};
  return {decision:'AUTO',reason:'approved'};
}
export function project(rec,policy){
  const f=policy.approvedSources[rec.source].fields; const o={};
  for(const k of f) if(rec[k]!==undefined)o[k]=rec[k];
  return o;
}
