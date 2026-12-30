// Frontend reads dynamic data without code redeploy: fetch current.json -> generation events/calendar.
export async function loadData(base,fetchFn=fetch){
  const m=await (await fetchFn(base+'/current.json')).json();
  const ev=await (await fetchFn(base+'/'+m.files.events)).json();
  return {manifest:m,events:ev.events,calendarUrl:base+'/'+m.files.calendar};
}
