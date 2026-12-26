import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../assets/'+file,import.meta.url),'utf8');
const js=read('fan-spots.js');
const pure=js.split('FAN-SPOTS-LOGIC-START')[1].split('FAN-SPOTS-LOGIC-END')[0].split('\n').slice(1).join('\n');
const load=new Function(pure+'\nreturn loadPublishedThread')();
const id='12345678-1234-1234-1234-123456789abc';
const post={id,star_id:'old',status:'published',kind:'free',title:'Older post',body:'{"v":1,"reportType":"support"}'};
const comment=(i,parentId=id)=>({...post,id:String(i),body:JSON.stringify({v:1,parentId,reportType:'comment',description:'Comment '+i})});
const thread=await load(id,async path=>{
  assert.match(path,/status=eq.published&deleted_at=is.null/);
  if(path.includes('id=eq.'+id))return [post];
  assert.ok(path.includes('body=like.*'+id+'*'));
  if(path.endsWith('offset=0'))return Array.from({length:200},(_,i)=>comment(i));
  assert.ok(path.endsWith('offset=200'));
  return [comment(200),comment(201,'other'),{...comment(202),status:'closed'}];
});
assert.equal(thread.id,id);
assert.equal(thread.comments.length,201);
assert.equal(thread.comments.at(-1).id,'200');
for(const rows of [[],[{...post,id:'other'}],[{...post,status:'closed'}],[{...post,status:'rejected'}],[{...post,deleted_at:'2026-12-26'}]]){
  assert.equal(await load(id,async()=>rows),null);
}
assert.equal(await load('invalid',()=>assert.fail('unexpected request')),null);
await assert.rejects(load(id,async()=>{throw Error('offline')}),/offline/);
await assert.rejects(load(id,async()=>null),/Invalid post/);
const handler=read('me-settings.js').split('async function openNotification')[1].split('function openLanguagePicker')[0];
assert.ok(handler.includes('item?.post_id')&&handler.includes('notificationPost: id'));
assert.doesNotMatch(handler,/setTimeout|querySelector/);
assert.ok(js.includes("host.querySelector('.fan-checkins')")&&js.includes('comments.scrollIntoView'));
console.log('PASS notification post lookup, pagination, visibility, errors and comment routing');
