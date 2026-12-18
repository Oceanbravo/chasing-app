#!/bin/bash
# 本機手動執行。資料只落在私人暫存區，不把金鑰傳給 Node 或網頁伺服器。
set -eu
set +x
umask 077
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/kopis-input.XXXXXXXX")
python3 -B scripts/kopis.py "${1:-}" > "$work/batch.json"
unset KOPIS_API_KEY
node scripts/kopis-preview.mjs "$work/batch.json" "${2:-}" > "$work/result.json"
cat "$work/result.json"
site=$(python3 -c 'import sys,json; print(json.load(open(sys.argv[1]))["dir"])' "$work/result.json")
echo "隔離預覽 http://127.0.0.1:8765/#kopis"
exec python3 -m http.server 8765 --bind 127.0.0.1 --directory "$site"
