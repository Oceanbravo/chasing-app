// HOLD 原始留存包已移私有證據倉，不進公開候選。需要原文的測試經
// CHASING_HOLD_SOURCE 指向私有 fixture（證據倉 retention 副本）執行；
// 未提供時明確 SKIP 原文相關用例，不假裝 PASS，雜湊／指紋守衛的
// 公開檢查仍照常執行。
import fs from 'node:fs';
export function loadHoldSource() {
  const p = process.env.CHASING_HOLD_SOURCE;
  if (!p) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
