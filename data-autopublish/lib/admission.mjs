export function classify(rec,policy,existing=new Map()){
  if(!rec||!rec.id) return {decision:'DENY',reason:'missing-id'};
  const blob=JSON.stringify(rec).toLowerCase(); if(policy.holdIds.some(h=>blob.includes(h))) return {decision:'DENY',reason:'hold'};
  if(rec.withdrawn||rec.status==='withdrawn') return {decision:'DENY',reason:'withdrawn'};
  if(rec.private||rec.memberOnly||rec.rawText) return {decision:'DENY',reason:'restricted-content'};
  const src=Object.hasOwn(policy.approvedSources,rec.source)?policy.approvedSources[rec.source]:undefined;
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
  if(!/^[a-z0-9][a-z0-9-]{0,127}$/.test(rec.id)) return {decision:'REVIEW',reason:'bad-id'};
  for(const k of ['title','artist','venue']){const v=rec[k]; if(v!==undefined&&(typeof v!=='string'||!v.trim()||v.length>300||/[\u0000-\u001f\u007f]/.test(v))) return {decision:'REVIEW',reason:'bad-field:'+k};}
  const yr=+String(rec.date).slice(0,4); if(!(yr>=2020&&yr<=2100)) return {decision:'REVIEW',reason:'date-out-of-range'};
  if(rec.ticketUrl){try{const u=new URL(rec.ticketUrl); if(u.protocol!=='https:'||u.username||u.password) return {decision:'REVIEW',reason:'bad-url'};}catch{return {decision:'REVIEW',reason:'bad-url'};}}
  if(typeof rec.id!=='string') return {decision:'REVIEW',reason:'bad-id-type'};
  if(!rec.title) return {decision:'REVIEW',reason:'missing-title'};
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(rec.date)||isNaN(Date.parse(rec.date))||new Date(rec.date).toISOString().slice(0,10)!==rec.date.slice(0,10)) return {decision:'REVIEW',reason:'bad-datetime'};
  if(!/^[A-Za-z_]+\/[A-Za-z_+-]+$/.test(rec.timezone)&&rec.timezone!=='UTC') return {decision:'REVIEW',reason:'bad-timezone-format'};
  if(rec.ticketUrl&&rec.ticketUrl.length>2048) return {decision:'REVIEW',reason:'url-too-long'};
  const prev=existing.get(rec.id);
  if(prev&&prev.date!==rec.date) return {decision:'REVIEW',reason:'conflict'};
  return {decision:'AUTO',reason:'approved'};
}
export function project(rec,policy){
  const f=policy.approvedSources[rec.source].fields; const o={};
  for(const k of f) if(rec[k]!==undefined)o[k]=rec[k];
  return o;
}
