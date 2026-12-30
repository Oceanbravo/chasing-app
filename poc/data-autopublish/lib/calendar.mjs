import {subscriptions,localDateTime,isHeld} from './common.mjs';
// Same UTF-8 75-octet folding and escaping contract as the existing calendar generator.
export const icsEscape=x=>String(x??'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r\n|\r|\n/g,'\\n');
export function foldLine(line){
  const enc=new TextEncoder();let parts=[],cur='',n=0;
  for(const ch of line){const size=enc.encode(ch).length;if(n+size>75){parts.push(cur);cur=' ';n=1}cur+=ch;n+=size}
  parts.push(cur);return parts.join('\r\n');
}
const stamp=dt=>dt.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
export function ics(events,artists,now){
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CHASING//Data channel fixture//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
  for(const e of events){
    if(e.status==='cancelled'||isHeld(e)||!artists.includes(e.artist))continue;
    const start=localDateTime(e.date,e.timezone);if(!start)throw Error('ambiguous-time');
    lines.push('BEGIN:VEVENT','UID:'+e.id+'@chasing','DTSTAMP:'+stamp(new Date(now)),'DTSTART:'+stamp(start),'SUMMARY:'+icsEscape(e.artist+' '+e.title),'LOCATION:'+icsEscape(e.venue));
    if(e.ticketUrl)lines.push('URL:'+icsEscape(e.ticketUrl));
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR','');return lines.map(foldLine).join('\r\n');
}
export function calendars(events,now){
  return Object.fromEntries(subscriptions().map(s=>['calendar/'+s.slug+'.ics',ics(events,s.artists,now)]));
}
