#!/usr/bin/env bash
# Only the scheduled job after successful collection may invoke this entry.
set -euo pipefail
stop() { echo "STOP $*" >&2; exit 1; }
lock=data/.publish-lock
mkdir -m 700 "$lock" 2>/dev/null || stop PUBLISH_LOCK
trap 'rm -f "$lock/index" "$lock/index.lock"; rmdir "$lock"' EXIT
test -f data/events.json && test -f data/state.json || stop MISSING_PAIR
git diff --cached --quiet || stop PREEXISTING_INDEX
parent=$(git rev-parse HEAD)
branch=$(git symbolic-ref --quiet --short HEAD) || stop DETACHED_HEAD
inputs=(scripts data-layer assets/founder-approved.mjs data/founder-approved.json data/curated-events.json .github/workflows/update-events.yml calendar)
git diff --quiet HEAD -- "${inputs[@]}" || stop DIRTY_DEPENDENCY
untracked=$(git ls-files --others -- "${inputs[@]}")
test -z "$untracked" || stop UNTRACKED_DEPENDENCY
export GIT_INDEX_FILE="$PWD/$lock/index"
tree=$(node scripts/stage-events.mjs "$parent")
if [ "$tree" = "$(git rev-parse "$parent^{tree}")" ]; then
  echo NO_CHANGE
  exit 0
fi
# Never replay a prior collection onto a different source revision. Another
# winning writer requires a fresh collection, even on a clean textual rebase.
git fetch --quiet origin "refs/heads/$branch" || stop FETCH_FAILED
test "$(git rev-parse FETCH_HEAD)" = "$parent" || stop REMOTE_MOVED
test "$(git rev-parse HEAD)" = "$parent" || stop HEAD_MOVED
test "$(git write-tree)" = "$tree" || stop TREE_CHANGED
git diff --quiet "$tree" -- data/events.json data/state.json || stop STALE_PAIR
candidate=$(git -c user.name=chasing-bot -c user.email=chasing-bot@users.noreply.github.com \
  commit-tree "$tree" -p "$parent" -m "chore: 更新共享行程 $(date -u +%Y-%m-%dT%H:%M:%SZ)")
test "$(git rev-parse "$candidate^{tree}")" = "$tree" || stop WRONG_TREE
test "$(git show -s --format=%P "$candidate")" = "$parent" || stop WRONG_PARENT
if ! git push origin "$candidate:refs/heads/$branch"; then
  actual=$(git ls-remote --heads origin "refs/heads/$branch" | cut -f1) || stop "PUSH_UNCERTAIN $candidate"
  test "$actual" = "$candidate" || stop "PUSH_REJECTED_OR_SUPERSEDED $candidate"
fi
echo "PUBLISHED_COMMIT $candidate"
