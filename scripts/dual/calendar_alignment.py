"""Align the three calendar entry points on explicit local wall time and date ranges.
Applies only to disposable #136 overlay (before protocol_cutover), no publishing.
"""
from pathlib import Path
import hashlib,sys,re
p=Path(sys.argv[1]).resolve();assert not (p/'.git').exists()
idx=p/'index.html';sw=p/'sw.js';old=idx.read_bytes();s=old.decode()
def edit(a,b):
 global s
 assert s.count(a)==1,a[:120];s=s.replace(a,b)
a=s.index('function parseEventStart(ev){');b=s.index('function countdownText(ev, now){',a)
s=s[:a]+r"""// One explicit local wall-clock instant only; reject DST gap/fold and invalid zones.
function parseEventStart(ev){
  const d=parseSafeDate(ev&&ev.date);
  if(!d)return null;
  const hm=typeof ev.time==='string'&&ev.time.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  const zone=typeof ev.timezone==='string'&&ev.timezone;
  if(!hm||!zone)return {date:d,ts:null};
  const wall=Date.UTC(d.y,d.m-1,d.d,+hm[1],+hm[2]);
  try{
    const formatter=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    const local=ms=>{const f=Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));return Date.UTC(+f.year,+f.month-1,+f.day,+f.hour,+f.minute);};
    const matches=new Set();
    for(const h of [-36,0,36]){const sample=wall+h*3600000,candidate=wall-(local(sample)-sample);if(local(candidate)===wall)matches.add(candidate);}
    return {date:d,ts:matches.size===1?[...matches][0]:null,tz:zone};
  }catch(_){return {date:d,ts:null};}
}
function projectedExclusiveEnd(ev){
  const start=parseSafeDate(ev.date), end=parseSafeDate(ev.endDate);
  const chosen=end&&ev.endDate>=ev.date?end:start;
  return new Date(Date.UTC(chosen.y,chosen.m-1,chosen.d+1)).toISOString().slice(0,10).replace(/-/g,'');
}
"""+s[b:]
# Single date-only calendar uses the same exclusive range as server feed.
edit("    lines.push('DTSTART;VALUE=DATE:' + safeDateSep(ev.date,'').replace(/-/g,''));","    lines.push('DTSTART;VALUE=DATE:' + safeDateSep(ev.date,'').replace(/-/g,''),'DTEND;VALUE=DATE:'+projectedExclusiveEnd(ev));")
a=s.index("    if(timeMatch&&ev.timezone){",s.index('function buildCalIcs'));b=s.index('    const loc=',a)
s=s[:a]+"""    const st=parseEventStart(ev);
    if(st&&st.ts!=null){
      lines.push(`DTSTART:${calIcsStamp(new Date(st.ts))}`);
    }else{
      lines.push(`DTSTART;VALUE=DATE:${ev.date.replace(/-/g,'')}`,`DTEND;VALUE=DATE:${projectedExclusiveEnd(ev)}`);
    }
"""+s[b:]
# Date-only modern format must be mirrored in generator (already verified strict
# generator handles explicit timezone and endDate). Keep no two-hour fabricated end.
idx.write_text(s,encoding='utf-8');before=hashlib.sha256(old).hexdigest();after=hashlib.sha256(idx.read_bytes()).hexdigest();q=sw.read_text();assert q.count(before)==1;sw.write_text(q.replace(before,after))
print('calendar alignment: explicit zone, gap/fold, single/bulk date-only end range')
