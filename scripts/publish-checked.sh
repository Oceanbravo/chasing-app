#!/usr/bin/env bash
# 只在成功採集後執行。所有驗證基於 Git index/commit。
set -eu

# 任何殘鎖、缺檔、預存其他暫存內容皆停止，保留工作樹作為故障證據。
if [ -e data/.publish-lock ]; then
  echo "STOP PUBLISH_LOCK" >&2
  exit 1
fi
# 與採集程序共用排他鎖。只解除自己取得的空鎖，不清除原有故障現場。
mkdir data/.publish-lock
trap 'rmdir data/.publish-lock' EXIT
test -f data/events.json && test -f data/state.json || { echo "STOP MISSING_PAIR" >&2; exit 1; }
git diff --cached --quiet || { echo "STOP PREEXISTING_INDEX" >&2; exit 1; }
parent=$(git rev-parse HEAD)
branch=$(git symbolic-ref --quiet --short HEAD)
git add -- data/events.json data/state.json

# 從 index 原始 bytes 核驗 JSON/時間戳/SHA 與允許清單，而非驗工作樹後再盲目提交。
verified_tree=$(git write-tree)
node - "$verified_tree" "$parent" <<'NODE'
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const fail=(msg)=>{console.error('STOP '+msg);process.exit(1);};
try {
  const allow=new Set(['data/events.json','data/state.json']);
  const changed=execFileSync('git',['diff','--no-renames','--name-only','-z',process.argv[3],process.argv[2]]).toString('utf8').split('\0').filter(Boolean);
  if(changed.length===1) fail('PARTIAL_PAIR');
  if(changed.some(x=>!allow.has(x))) fail('UNRELATED_STAGED_PATH');
  // 僅允許兩個正常檔案，驗證的樹與實際提交必須是同一個物件。
  for(const file of allow) if(!execFileSync('git',['ls-tree',process.argv[2],file]).toString().startsWith('100644 blob ')) fail('MODE');
  const read=(p)=>execFileSync('git',['cat-file','blob',process.argv[2]+':'+p],{maxBuffer:64*1024*1024});
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const raw=read('data/events.json'), e=JSON.parse(decoder.decode(raw)), s=JSON.parse(decoder.decode(read('data/state.json')));
  if(!e||!s||!Array.isArray(e.events)||typeof e.updatedAt!=='string'||!Number.isFinite(Date.parse(e.updatedAt))||e.updatedAt!==s.updatedAt) fail('PAIR_SHAPE_OR_TIME');
  if(s.eventsSHA256!==createHash('sha256').update(raw).digest('hex')) fail('PAIR_DIGEST');
  console.log('PASS STAGED_PAIR');
}catch(e){fail('PAIR_INVALID '+String(e.message));}
NODE
if git diff --cached --quiet; then
  echo "NO_CHANGE"
  exit 0
else
  rc=$?
  [ "$rc" = "1" ] || exit "$rc"
fi

# 固定已驗 index tree。提交後再驗證 parent/tree，防止 hook 或工作樹變化造成錯誤公開。
test "$(git write-tree)" = "$verified_tree"
git config user.name "chasing-bot"
git config user.email "chasing-bot@users.noreply.github.com"
git commit -m "chore: 更新共享行程 $(date -u +%Y-%m-%dT%H:%M:%SZ)"
candidate=$(git rev-parse HEAD)
test "$(git rev-parse "$candidate^")" = "$parent" || { echo "STOP WRONG_PARENT" >&2; exit 1; }
test "$(git rev-parse "$candidate^{tree}")" = "$verified_tree" || { echo "STOP TREE_CHANGED" >&2; exit 1; }

# 不用 force、不自動重試；push 失敗可能是遠端拒絕或確認丟失，後續須核對公開 ref。
test -d data/.publish-lock
test "$(git show -s --format=%P "$candidate")" = "$parent"
if git push origin "$candidate:refs/heads/$branch"; then
  echo "PUBLISHED_COMMIT $candidate"
else
  echo "STOP PUSH_UNCERTAIN_OR_REJECTED candidate=$candidate; verify remote ref before retry" >&2
  exit 1
fi
