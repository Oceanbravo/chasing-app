import {plan,localLabel,CITIES,syntheticProvider,unknownProvider} from './engine.mjs';
const $=id=>document.getElementById(id),val=id=>$(id).value;
const text=(id,value)=>{$(id).textContent=value;};
const cities={HK:'香港',SEL:'首爾'};
let nextId=0,geoGeneration=0;
function placeLabel(city,place){return cities[city]+' · '+place;}
const flags={ARRIVAL_UNKNOWN:'跨城到達時間未知',DEPARTURE_UNKNOWN:'跨城離開時間未知',ARRIVAL_AFTER_EVENT_OR_WRONG_CITY:'到達錨點與活動不相容',DEPARTURE_BEFORE_EVENT_END_OR_UNKNOWN:'離開時間與活動結束不相容或未知',CUSTOM_BEFORE_ARRIVAL:'事項在到達前',CUSTOM_AFTER_DEPARTURE_OR_UNKNOWN:'事項超出離開時間或結束未知',RETURN_AFTER_DEPARTURE:'回程抵達超出跨城離開時間'};
const formatFlag=s=>{const [k,id]=s.split(':');return flags[k]||(({TIME_CONFLICT:'時間衝突',PREVIOUS_END_UNKNOWN:'上個事項結束時間未知',ROUTE_UNKNOWN:'交通資料未知',TRIP_WINDOW_CONFLICT:'事項超出行程時間範圍',UPSTREAM_UNRESOLVED:'前置行程未確認或有衝突'})[k]||k)+(id?'（'+id+'）':'');};
function changed(){ $('output').hidden=true; text('error',''); }
$('planner').addEventListener('input',changed);
$('planner').addEventListener('change',changed);
$('mode').addEventListener('change',()=>{$('trip').hidden=val('mode')!=='trip';if(val('mode')==='day')$('originCity').value=val('city');});
$('city').addEventListener('change',()=>{if(val('mode')==='day')$('originCity').value=val('city');});
$('theme').addEventListener('click',()=>{let root=document.documentElement;root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';});
$('locate').addEventListener('click',()=>{
 const mine=++geoGeneration;
 if(!navigator.geolocation){text('geo','定位服務不可用，請手動輸入。');return;}
 text('geo','等待定位權限…');
 navigator.geolocation.getCurrentPosition(()=>{if(mine!==geoGeneration)return;text('geo','已取得定位；無地點解析服務，不能用座標計算交通。請手動填寫出發地。座標不保存、不傳送。');},
 ()=>{if(mine===geoGeneration)text('geo','定位拒絕或不可用，仍可手動輸入。');},{enableHighAccuracy:false,maximumAge:0,timeout:8000});
});
function addExtra(sample={}){
 if($('extras').children.length>=30)return;
 const el=document.createElement('div');el.className='row';el.dataset.id='custom-'+(++nextId);
 // All inserted markup is static; user values assigned through DOM properties.
 el.innerHTML='<div class="grid"><label>事項名稱<input data-field="title" maxlength="120" required></label><label>地點<input data-field="place" maxlength="120" required></label><label>城市<select data-field="city"><option value="HK">香港</option><option value="SEL">首爾</option></select></label><label>開始<input data-field="start" type="datetime-local" required></label><label>結束<input data-field="end" type="datetime-local"></label></div><div class="actions"><button type="button" data-remove>刪除此事項</button></div>';
 for(const key of ['title','place','city','start','end'])el.querySelector('[data-field="'+key+'"]').value=sample[key]??(key==='city'?val('city'):'');
 el.querySelector('[data-remove]').addEventListener('click',()=>{el.remove();changed();});
 $('extras').append(el);changed();
}
$('add').addEventListener('click',()=>addExtra());
$('example').addEventListener('click',()=>{
 const city=val('city');const trip=val('mode')==='trip';
 $('source').value='synthetic';$('originCity').value=trip?(city==='HK'?'SEL':'HK'):city;
 $('origin').value='合成出發地';$('title').value='合成追星活動';$('venue').value='合成場館';
 $('start').value='2027-01-16T19:00';$('end').value='2027-01-16T22:15';$('returnLimit').value='2027-01-17T00:00';
 $('arrival').value=trip?'2027-01-15T12:00':'';$('arrivalPlace').value=trip?'合成抵達點':'';
 $('departure').value=trip?'2027-01-17T15:00':'';$('departurePlace').value=trip?'合成離開點':'';
 $('stay').value=trip?'合成住宿地點':'';$('extras').replaceChildren();
 addExtra({title:'合成用餐',place:'合成餐廳',city,start:'2027-01-16T15:00',end:'2027-01-16T16:00'});
 changed();
});
function travelAnchor(type,place,date,city){
 const t=val(date),p=val(place).trim();
 if(!t&&!p)return null;if(!t||!p)throw new Error('請同時填寫跨城時間及地點');
 return {id:type,title:type==='arrival'?'抵達':'離開',place:p,city,start:t,end:t};
}
function input(){
 const city=val('city'),mode=val('mode');
 return {mode,city,preference:val('pref'),origin:{place:val('origin'),city:val('originCity')},buffer:Number(val('buffer')),returnLimit:val('returnLimit'),
 event:{id:'event',title:val('title'),place:val('venue'),city,start:val('start'),end:val('end')},
 arrival:mode==='trip'?travelAnchor('arrival','arrivalPlace','arrival',city):null,
 departure:mode==='trip'?travelAnchor('departure','departurePlace','departure',city):null,
 stay:mode==='trip'&&val('stay').trim()?{place:val('stay')}:null,
 extras:[...$('extras').children].map(x=>({id:x.dataset.id,...Object.fromEntries(['title','place','city','start','end'].map(k=>[k,x.querySelector('[data-field="'+k+'"]').value]))}))};
}
const showTime=(t,c)=>localLabel(t,c)+(Number.isFinite(t)?' '+CITIES[c].zone:'');
const statusLabel={SYNTHETIC:'合成示例',UNKNOWN:'未知（不計算）',SAME_PLACE:'同地點',CONFLICT:'時間衝突'};
function render(p){
 text('modeText',p.sourceMode==='SYNTHETIC'?'合成測試 · 所有路線與住宿示例非真實':'真實交通未接入 · UNKNOWN');
 text('warnings',p.warnings.map(formatFlag).join('；')||'目前沒有已知時間衝突，不代表真實可達。');
 $('timeline').replaceChildren();
 p.items.forEach((a,i)=>{
   const l=p.legs[i], li=document.createElement('li'),title=document.createElement('strong'),line=document.createElement('p'),detail=document.createElement('p');
   title.textContent=a.title+' · '+placeLabel(a.city,a.place);
   line.textContent=showTime(a.start,a.city)+' → '+(a.end===null?'結束未知':showTime(a.end,a.city));
   detail.className='note';
   detail.textContent=(a.type==='departure'&&p.back.continuity==='ALTERNATIVE_NOT_CHAINED'?'直接赴離開點（獨立於備選回程）｜':'')+'從 '+placeLabel(l.from.city,l.from.place)+'｜'+statusLabel[l.status]+(l.route.status==='SYNTHETIC'?' · '+l.route.name+' · '+l.route.minutes+' 分鐘 · '+l.route.transfers+' 次轉乘 · '+l.route.cost+' 示例單位':'')+
    (l.cue?'｜建議出發 '+showTime(l.cue.at,a.city)+'（'+statusLabel[l.cue.status]+'）':'｜不提供出發提醒')+
    (a.type==='event'?'｜自訂提前入場 '+showTime(p.entryCue.at,a.city):'');
   li.append(title,line,detail);$('timeline').append(li);
 });
 const b=p.back;
 const separate=b.continuity==='ALTERNATIVE_NOT_CHAINED';
 const backReason={PREREQUISITE_CONFLICT:'前置行程有時間衝突',PREREQUISITE_END_UNKNOWN:'前置事項結束時間未知',PREREQUISITE_ROUTE_UNKNOWN:'前置交通路線未知',TRIP_RETURN_OUTSIDE_WINDOW:'回程超出跨城離開時間'}[b.route.reason];
 text('back',(separate?'獨立備選回程（與直接赴離開點分開）至 ':'回程至 ')+placeLabel(b.to.city,b.to.place)+'｜'+statusLabel[b.status]+'｜預計抵達 '+showTime(b.arrival,b.to.city)+'｜自訂時限 '+({NOT_SET:'未設定',UNKNOWN:'無法判斷',WITHIN_USER_LIMIT:'時限內（依所選資料）',AFTER_USER_LIMIT:'超過自訂時限'}[b.returnCheck])+(backReason?'｜'+backReason:'')+(separate?'｜兩路線未串接，不是同一可行行程；若先到住宿再赴離開點，後續交通及可達性未知。':''));
 text('official','官方末班：未知；末班提醒已停用。自訂時限與合成出發提示不是官方時刻表，亦未發送系統通知。');
 text('lodging',p.staySuggestions.length?p.staySuggestions.map(x=>x.area+'（'+x.reason+'，非真實推薦）').join('；'):'缺少已驗證的住宿區域交通證據，不推薦真實區域。');
 $('output').hidden=false;
}
$('planner').addEventListener('submit',e=>{e.preventDefault();changed();try{render(plan(input(),val('source')==='synthetic'?syntheticProvider:unknownProvider));}catch(err){text('error','無法規劃：'+err.message);}});


