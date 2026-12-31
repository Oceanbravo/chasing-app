const HEX=/^[0-9a-f]{64}$/;
const GEN=/^gen-[0-9a-f]{64}$/;
const empty=()=>({revision:0,generation:null,withdrawalHashes:[],withdrawnHashes:[]});
const valid=x=>x&&Number.isSafeInteger(x.revision)&&x.revision>=0&&
  (x.revision===0?x.generation===null:GEN.test(x.generation))&&
  Array.isArray(x.withdrawalHashes)&&x.withdrawalHashes.every(h=>HEX.test(h))&&new Set(x.withdrawalHashes).size===x.withdrawalHashes.length&&
  Array.isArray(x.withdrawnHashes)&&x.withdrawnHashes.every(h=>x.withdrawalHashes.includes(h))&&new Set(x.withdrawnHashes).size===x.withdrawnHashes.length&&
  (x.revision!==0||(!x.withdrawalHashes.length&&!x.withdrawnHashes.length));
const contains=(a,b)=>b.every(h=>a.includes(h));
export function createFloor({base,policyHash,indexedDB=globalThis.indexedDB}){
  const key=new URL(base).href.replace(/\/$/,'')+'|'+policyHash;
  if(!HEX.test(policyHash))throw Error('invalid-policy');
  let db;
  function open(){
    if(!db) db=new Promise((resolve,reject)=>{
      if(!indexedDB)return reject(Error('floor-storage-unavailable'));
      const r=indexedDB.open('chasing-static-release-floor',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('floors');
      r.onsuccess=()=>resolve(r.result);
      r.onerror=()=>reject(Error('floor-storage-open'));
      r.onblocked=()=>reject(Error('floor-storage-blocked'));
    });
    return db;
  }
  async function transaction(manifest){
    const d=await open();
    return new Promise((resolve,reject)=>{
      let result,error;
      const tx=d.transaction('floors',manifest?'readwrite':'readonly'),store=tx.objectStore('floors'),req=store.get(key);
      const abort=e=>{error=e;try{tx.abort()}catch{}};
      req.onsuccess=()=>{
        const old=req.result===undefined?empty():req.result;
        if(!valid(old))return abort(Error('floor-corrupt'));
        if(!manifest){result=old;return;}
        const current={revision:manifest.revision,generation:manifest.generation,withdrawalHashes:manifest.withdrawalHashes,withdrawnHashes:manifest.withdrawnHashes};
        if(!valid(current))return abort(Error('invalid-floor'));
        if(current.revision<old.revision||(current.revision===old.revision&&current.generation!==old.generation))
          return abort(Error('floor-stale-generation'));
        if(!contains(current.withdrawalHashes,old.withdrawalHashes)||!contains(current.withdrawnHashes,old.withdrawnHashes))
          return abort(Error('floor-revocation-regression'));
        result=current;store.put(current,key);
      };
      tx.oncomplete=()=>resolve(structuredClone(result));
      tx.onabort=()=>reject(error||Error('floor-storage-abort'));
      tx.onerror=()=>reject(error||Error('floor-storage-error'));
    });
  }
  return {get:()=>transaction(null),observe:m=>transaction(m)};
}
