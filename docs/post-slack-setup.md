# FanHub 新帖 Slack 通知＋一鍵下架部署（2026-12-25）

先發後管：帖子照常直接上站，Slack #chasing-tips 同步收到通知，管理員可點「保留」或「下架」。
下架只把 `posts.status` 由 `published` 改 `rejected`（作者不能自己復活，見 docs/fanhub-cloud.sql 守衛）。

## 步驟（創始人 Dashboard 操作，密鑰不進聊天／倉庫）

1. Supabase → Edge Functions → Deploy a new function → Via Editor
   - 名稱 `post-to-slack`，貼 `supabase/functions/post-to-slack/index.ts` 全文，部署
   - Settings 關閉 Verify JWT
2. 【必做，漏了下架就靜默失效】更新既有 `tip-review` 函數：Code 全選換成倉庫最新 `supabase/functions/tip-review/index.ts`（新增 post_keep／post_takedown 動作），Deploy updates；Verify JWT 保持關閉
3. Secrets 复用既有 `TIP_WEBHOOK_SECRET`、`SLACK_BOT_TOKEN`、`SLACK_CHANNEL_ID`、`SLACK_SIGNING_SECRET`；可选加 `SLACK_ADMIN_USER_IDS`（逗号分隔 Slack 用户 ID，设了就只有名单内的人点按钮有效；频道目前私密单人，可不设）
4. Database → Webhooks → Create a new hook
   - Name `post-to-slack`，Table `posts`，Events 只勾 Insert
   - Type HTTP Request，Method POST
   - URL `https://<PROJECT_REF>.supabase.co/functions/v1/post-to-slack`
   - Headers 加 `x-tip-secret` = 既有 TIP_WEBHOOK_SECRET 同一串
5. 驗證：站上真帳號發一條測試帖 → Slack 收到「FanHub 新帖（已上站）」帶保留／下架按鈕
   - 點下架 → 訊息變「已下架 ❌」，FanHub 刷新後該帖消失
   - 再發一條點保留 → 訊息變「已保留 ✅」，帖子仍在站上；驗完自己刪測試帖

## 注意

- 只通知 `published` 新帖；pending／closed／rejected 插入不通知
- 下架只作用於仍為 `published` 的帖，重複點不會二次改狀態
- Slack 簽名驗證沿用 tip-review 既有邏輯（HMAC＋5 分鐘窗）

## 下架點了沒反應排查（2026-12-27 事故）

- 先看 Slack 有沒有跳出 ⚠️ 提示（新版 tip-review 失敗會回寫原因）；完全沒提示＝請求沒進函數或線上還是舊版。
- Supabase → Edge Functions → tip-review：確認 Code 是倉庫最新版、Verify JWT 關閉，再 Deploy updates。
- 仍不行：tip-review → Logs 看點按鈕那一刻的錯誤（not_admin／bad_action／patch status）。
