# CHASING｜UI-V2-PARALLEL-COORDINATION
固定基線：`6618da841c0ca46383ca9cfed750d0b8fc71c75b`。本候選僅前端；不得自行合併或部署。

## 介面與保留行為
以 R03 七頁預覽為準：手機頂部五項導覽、舞台獨立照片、唯一品牌句「Chase your star, go beyond」、直角與細線；藝人頁團名保留最大層級，成員橫排自然換行，英文 13px、繁中 11px，各組短底線（12/19 確認樣式）；多軌時間軸、場館示意圖與索引；「我的計畫 → 設定」獨立頁。詳情先看下一步、截止與既有官方入口，保留原官方驗證、場館搜尋／驗證、ICS、收藏快照與來源鏈。示意圖不是地圖定位，不畫虛構座標；多軌事件標籤不代表持續時間，其他時間、子場次不硬塞到猜測時段。保留原「完整行程日曆」，改為次級展開。
修改清單：`index.html`、`assets/r04-integration.js`、`assets/ui-v2-*.{js,css}`、`sw.js`（快取版本/前端資源）、本文及前端增量測試。未更改正式 JSON、工作流、採集、資料准入、藝人身份、帳號、原始事件／收藏 ID 或本機收藏鍵。

## 手頭並行工作怎麼接
此界面是**供 Codex/Muse 合併時對齊的前端契約，不是已批准的後端 API 或第二套資料模型**。先由負責方確認映射，最終整合時只讓原有真實控制器註冊。載入順序是基線主程式、`ui-v2-contract.js`、R04 呈現層、`ui-v2-coordination.js`。全域 `window.ChasingUIV2.version === 1`。每個 owner 在該頁只能 attach 一次：
- `attach('account', {version:1, actions})`：返回 `publish(snapshot)`、`detach()`。登入、註冊、找回密碼、管理帳號由 actions **打開 Codex 的真實表單或流程**，UI 不接收或保存帳密、token、user ID、私人請求或任何雲端資料。只有狀態與該 action 均存在才顯示入口；離線不可操作。
- `attach('catalog', {version:1})`：由 Muse 在正式准入完成後提供呈現投影。此介面不載入、批准或建立正式活動；索引對應只允許本頁正式 `ChasingDatabase.events` 既有同一 `eventId`。沒有 canonical 提供者，沿用既有 IVE；不會自行上架 aespa／TWICE。不得用 `baseline:IVE` 作同步 ID（僅用於尚未接手時的本機頁籤選取）。
- `read()` 回傳獨立副本：`{account,catalog:{artists:Map,events:Map}}`；未接入為空。只由 `publish` 更新畫面，無樂觀成功；`subscribe(fn)` 返回取消訂閱函數。不要將此 browser JS 當作授權邊界，服務端依然驗證身份、關注與提醒事件 ID。

### Codex：帳號、同步與可操作狀態
`publish({auth,sync,lastSyncedAt,followedArtistIds,reminderEventIds,reminderSessionIds,sessionScope?})`。
- `auth`：`checking | signed-out | signed-in`；未註冊或無效值為 `unavailable`。未登入不會沿用上個帳號的私有 UI 狀態。
- `sync`：`idle | syncing | synced | failed | offline`，只在 signed-in 詮釋；`synced` 僅在收到後端驗證後發布。`lastSyncedAt` 可選，標準 UTC ISO 字串。線上如失敗只顯示重試；瀏覽器離線優先顯示離線，本機收藏仍走原邏輯。
- actions（選填）：`login(), register(), recover(), manageAccount(), editProfile(), retrySync()`。在「我的計畫 → 設定」最上方渲染。帳號關閉或未接入時整組不顯示。editProfile() 由 Codex 開啟真實帳號的暱稱、頭像選擇與儲存流程；本機卡片仍只更新裝置端原有鍵，不標示雲端同步。
- `setFollow({artistId,enabled})`、`setReminder({eventId,sessionId?,enabled})`：布林值表示請求設定值，Promise resolve **不**表示 UI 成功；真實狀態由下一次 `publish` 提供。發布時將 canonical ID 放在 `followedArtistIds` / `reminderEventIds`；子場次提醒為 `reminderSessionIds: [{eventId,sessionId}]`，不能假定子場次 ID 全域唯一。登出、換帳號或初始化時先發布 checking/signed-out 並清除舊資料。若 owner 支持不經過 signed-out/checking 的 signed-in → signed-in 切換，必須提供 `sessionScope: Symbol()`，每次身分切換換新 Symbol；同一身分的同步狀態變更要重用同一 Symbol。禁止以 token、UID 或郵箱替代。Scope 只在契約內存使用，不出現在 read()、UI 或持久層。UI 在真正派發前重新核對 provider、身分代際、線上與操作資格；已開始的 SDK/請求仍由 Codex 檢查身分、取消或丟棄舊回應。
- 重複點按合併為一筆進行中請求，實際取消、跨裝置衝突、登入回呼與錯誤重試仍由服務方處理。雲端不接管本機 `savedKey`。任何帳號、同步和提醒應使用既有受保護端點與快取排除；不從 UI 靜態 Service Worker 增加 API 白名單。

### Muse：多藝人頁、共同演出、子場次與變更
`publish({artists:[{id,name,aliases?:string[],members?:[{name,nameZhHant?}]}],events:[{eventId,artistIds:string[],sessions?:[{id,label,timeLabel?,artistIds?}],change?:{id,kind,summary}}]})`。
- 輸入皆是**已准入**的顯示投影。IVE、aespa、TWICE 都按真實 canonical ID 走同一藝人頁組件（藝人切換在頁內），名字僅用於顯示與搜尋，不做 identity matching。不得未接入就用三個名稱硬造正式頁面。
- 所有共同藝人引用需指向目錄已存在 ID。每個已有正式活動可顯示在多個藝人頁，但活動父 ID、全站計數、收藏和日曆不複製。子場次只有描述與提醒入口，未確認時間寫「時間待官方確認」，不生成假日曆項。
- `change.kind` 為 `cancelled | postponed | updated`；變更內容由上游已准入來源整理，UI 不把活動票務倒數或過期去推定。歷史收藏快照不注入即時變更、不渲染即時提醒。提醒契約只接受 catalog 現時存在且非取消的父活動（子場次亦須屬於該父活動）；頁面另外要求目前正式活動物件。未知 ID／歷史快照不下放 provider，且服務端必須獨立驗證。基線已有的取消／延期狀態優先。
- 不讓這個合併覆蓋 Muse 對真實資料結構或准入程式的變更。若兩邊碰到 `index.html`，只手合 UI markup 與呈現 hook，保留兩邊資料／身份准入規則，再只跑受影響路徑。

## 驗收範圍
無 provider 的生產候選只能看本機收藏及既有正式 IVE 資料；不顯示假登入／假雲同步／假關注／假提醒。測試狀態由獨立測試注入、不是候選服務或正式資料；執行時不觸及真實帳號。真實帳號、雲同步，以及 aespa/TWICE 的正式資料接入需 Codex/Muse 實際分支合流後測。iPhone Safari 真機不以桌面代替。


### 夜班 R02 整合界線
- 本增量父提交是 `bc3def8bcf65c8b17348cc3bd48208262d799a58`；`ui-r02.patch` 只可套在前一版 UI 或相應的整合樹。若尚未匯入前一版，使用 `ui-from-main.patch` 或 Git bundle；不要重複套兩份。共用檔與最終 Service Worker 快取版本只交 Codex 合成。
- 已核讀 Codex R01 `683d5a2fa64aaaa8d881f7f92ddb89b2eb044281` 的開發契約；`login/register/reset` 與帶參數/驗證碼的 SDK 流程不能直接綁成無參數 UI action。只有真實帳號表單可掛接，資料、錯誤及身分由 owner 發布。這個候選不啟用已知仍待修的 R01，也不自行接 Supabase、實作帳密或儲存遠端頭像。
- 沒有可驗證的 R02 真實 owner 契約與綁定時，維持原可操作降級行為；測試注入不分發為產品程式。未掛載的服務保持不可用，禁止因本前端 PASS 宣告整合 GO。
