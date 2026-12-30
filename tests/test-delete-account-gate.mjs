// Run with Node 24. No credentials, DB or network.
import assert from 'node:assert/strict';
import {handleDeleteAccount} from '../supabase/functions/delete-account/index.ts';
const uid='00000000-0000-4000-8000-000000000001';
async function attempt({method='POST',token='synthetic',confirm='DELETE',status=200}={}){
  const calls=[];
  const req=new Request('https://local.invalid/',{method,
    headers:token?{authorization:'Bearer '+token}:{},
    body:method==='POST'?JSON.stringify({confirm}):undefined});
  const res=await handleDeleteAccount(req,{
    envGet:k=>k==='SUPABASE_URL'?'https://local.invalid':'dummy',
    fetchImpl:async(url,{method})=>{
      calls.push([method,new URL(url).pathname]);
      // Simulate acknowledgement without deleting the live identity.
      if(method==='DELETE')return new Response(null,{status:204});
      return Response.json({id:uid},{status});
    }
  });
  const body=await res.json();
  console.log(res.status,body,calls);
  return {status:res.status,body,calls};
}
const blocked={status:503,body:{error:'deletion_unavailable'},calls:[['GET','/auth/v1/user']]};
assert.deepEqual(await attempt(),blocked);
assert.deepEqual(await Promise.all([attempt(),attempt()]),[blocked,blocked]);
for(const [opts,code] of [[{method:'GET'},405],[{token:''},401],[{confirm:'NO'},400],[{status:401},401]]){
  const r=await attempt(opts);
  assert.equal(r.status,code);
  assert.ok(r.calls.every(([m])=>m==='GET'));
  assert.equal(r.body.deleted,undefined);
}
