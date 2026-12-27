# 日曆訂閱（webcal）方案評估與實作（2026-12-28）

## 需求

日曆頁已有「＋ 加入我的日曆」一次性 .ics 匯出（所選藝人未來行程）。
訂閱版要的是：一個 URL 貼進 Apple/Google 日曆，之後行程更新自動同步，
且按所選藝人區分。

## 方案評估

| 方案 | 做法 | 免費額度 | 需要 Kamen 帳號操作 | 結論 |
|---|---|---|---|---|
| A. 管線預生成靜態 .ics（本輪實作） | `scripts/generate-calendar-ics.mjs` 在管線發布時按白名單六組的每個子集生成 `calendar/<slug>.ics`（63 檔），與 `data/events.json` 同一筆 bot 提交推出；GitHub Pages 與 Cloudflare workers.dev 雙站都能直接 serve | 靜態託管既有額度內，零新增成本 | 無（合併 PR 後下一輪管線自動接手；首批 63 檔已隨 PR 入庫，合併即生效） | ✅ 採用 |
| B. Supabase Edge Function 動態生成 | 新增 `supabase/functions/calendar-ics`，`?artists=IVE,IU` 即時讀 events.json 生成；需 `verify_jwt=false`（日曆客戶端不帶 JWT，倉內已有 tip-review 等先例） | 免費方案函數呼叫額度內 | 要：Kamen 本人用 Supabase 控制台或 CLI 部署函數並確認 Verify JWT 關閉；助理不代操作帳號 | 備選：若日後要「任意參數即時生成」再做，生成邏輯可直接搬 A 的純函數 |
| C. Cloudflare Worker 路由 | 在現有 chasing-app Worker 加 `/calendar.ics?artists=` 路由 | Workers 免費方案額度內 | 要：倉內沒有 wrangler 設定，現有 Worker 的部署方式（控制台設定）在倉外；加 wrangler 設定有改動既有靜態部署行為的風險，須 Kamen 先在控制台確認部署方式 | 不採用：風險與收益不對等，A 已覆蓋需求 |

A 的代價：63 個預生成檔（每檔約 1–15 KB）；bot 提交 diff 變大（DTSTAMP
取 events.json 的 updatedAt，資料沒變時 .ics 不變、不多出提交）。
換來的是零帳號操作、雙站一致、訂閱 URL 穩定不依賴第三方函數可用性。

## 訂閱 URL

- 全部六組：`webcal://chasing-app.chasing4u.workers.dev/calendar/all.ics`
- 單組：`.../calendar/ive.ics`、`i-dle.ics`、`kiiikiii.ics`、`iu.ics`、`aespa.ics`、`nayeon.ics`
- 多選：白名單順序、底線連接，如 `ive_iu.ics`、`i-dle_kiiikiii_iu.ics`
- GitHub Pages 鏡像同路徑：`webcal://oceanbravo.github.io/chasing-app/calendar/all.ics`
- Google 日曆不吃 webcal://，用 https 版同 URL「其他日曆 → 通過網址添加」。
  前端「訂閱日曆」按鈕會同時複製 https 連結並跳 webcal://。

前端 slug 規則在 index.html `calSubscriptionSlug()`，與生成器
`slugForArtists()` 一致；白名單增減藝人時兩處與生成器常數要同步改，
訂閱檔數量隨之變化（2^n − 1）。

## 更新節奏與口徑

- 管線每輪發布（外部觸發約 15 分鐘）重生成 .ics；訂閱端按自己的節奏
  回源（Apple 日曆可設每小時/每天；檔內 `X-PUBLISHED-TTL:PT12H`、
  `REFRESH-INTERVAL:P1D` 只是建議值）。
- 只含未來行程（Asia/Shanghai 當日起）、白名單六組、排除已下架 id；
  UID 與一次性匯出同為 `<id>@chasing`，兩邊不會重複建事件。
- timezone 缺失時從 time 文字的時區縮寫推斷（KST/JST/ICT…），
  推不到退回 Asia/Shanghai；一次性匯出版直接退回上海，KST 場次差 1 小時，
  本輪未動匯出版（避免擴大改動面），要修另開一輪。

## 未驗證（NOT RUN）

- 真機訂閱：iPhone/macOS 日曆點 webcal:// 是否彈出訂閱確認、Google
  日曆 https 添加是否成功——需 Kamen 合併部署後真機點一次。
- Cloudflare/GitHub Pages 對 .ics 的 Content-Type（預期 text/calendar；
  即使是 octet-stream，多數日曆客戶端仍按 URL 內容解析）。
- 管線實跑：publish-checked.sh 改動只做了 bash 語法檢查與邏輯走查，
  未在 Actions 真跑；合併後第一輪 bot 提交需確認 calendar/ 有跟著更新，
  若 STOP ICS_GENERATE_FAILED 會整輪不發布（fail-closed，Slack/管線告警
  規則照舊盯）。
