#!/usr/bin/env bash
# Invoked after collection and notification. Never publish a mutable index.
set -euo pipefail
stop() { echo "STOP $*" >&2; exit 1; }
lock=data/.publish-lock
mkdir "$lock" 2>/dev/null || stop PUBLISH_LOCK
trap 'rm -f "$lock/index" "$lock/index.lock"; rmdir "$lock"' EXIT
test -f data/events.json && test -f data/state.json || stop MISSING_PAIR
git diff --cached --quiet || stop PREEXISTING_INDEX
parent=$(git rev-parse HEAD)
branch=$(git symbolic-ref --quiet --short HEAD) || stop DETACHED_HEAD
inputs=(scripts data-layer assets/founder-approved.mjs data/curated-events.json .github/workflows/update-events.yml calendar)
git diff --quiet HEAD -- "${inputs[@]}" || stop DIRTY_DEPENDENCY
untracked=$(git ls-files --others -- "${inputs[@]}")
test -z "$untracked" || stop UNTRACKED_DEPENDENCY

# Build independently of the real index, stage all 63 subscriptions from
# the same verified bytes and do not write generated files to the worktree.
export GIT_INDEX_FILE="$PWD/$lock/index"
verified_tree=$(node scripts/stage-events.mjs "$parent")
if [ "$verified_tree" = "$(git rev-parse "$parent^{tree}")" ]; then
  echo NO_CHANGE
  exit 0
fi
git fetch --quiet origin "refs/heads/$branch" || stop FETCH_FAILED
remote_head=$(git rev-parse FETCH_HEAD)
tree=$verified_tree
if [ "$remote_head" != "$parent" ]; then
  # Reuse only for unrelated fast-forwards. A competing writer, changed input
  # or changed generator needs a fresh run, even if textual rebase would succeed.
  git merge-base --is-ancestor "$parent" "$remote_head" || stop DIVERGED
  git diff --quiet "$parent" "$remote_head" -- "${inputs[@]}" data || stop STALE_DEPENDENCY
  git read-tree "$remote_head"
  git restore --source="$verified_tree" --staged -- data/events.json data/state.json calendar
  tree=$(git write-tree)
  git diff --quiet "$verified_tree" "$tree" -- data calendar || stop PAIR_CHANGED
  git diff --quiet "$remote_head" "$tree" -- . ':(exclude)data' ':(exclude)calendar' || stop UNRELATED_CHANGE
fi

test -d "$lock" && test "$(git rev-parse HEAD)" = "$parent" || stop HEAD_MOVED
test "$(git write-tree)" = "$tree" || stop TREE_CHANGED
candidate=$(git -c user.name=chasing-bot -c user.email=chasing-bot@users.noreply.github.com \
  commit-tree "$tree" -p "$remote_head" -m "chore: 更新共享行程 $(date -u +%Y-%m-%dT%H:%M:%SZ)")
test "$(git show -s --format=%P "$candidate")" = "$remote_head" || stop WRONG_PARENT
test "$(git rev-parse "$candidate^{tree}")" = "$tree" || stop WRONG_TREE
if ! git push origin "$candidate:refs/heads/$branch"; then
  actual=$(git ls-remote --heads origin "refs/heads/$branch" | cut -f1) || stop "PUSH_UNCERTAIN $candidate"
  test "$actual" = "$candidate" || stop "PUSH_REJECTED_OR_SUPERSEDED $candidate"
fi
echo "PUBLISHED_COMMIT $candidate"
