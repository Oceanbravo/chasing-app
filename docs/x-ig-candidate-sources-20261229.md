# X / IG 候选源方案（2026-12-29，IVE 漏抓复盘）

状态：方案，未接 token、未改管线。背景：STARSHIP WEEK 纽约展（bubble HOUSE 官方 IG
2026-12-20 帖）与 AN-YOUNG 台北站预告（2026-12-29）均先在社媒出现，现有免费源
（Berriz / Starship 官网公告 / IVE 日本官网 / KOPIS）抓不到，X/IG 因无 token 被
skipped，漏抓到人工发现为止。本方案只做候选发现：社媒命中一律进
`state.pendingReview` 待核，人工回官方源逐项核实后写 curated 才上站，绝不自动发布。

## 账号清单（候选发现，非上站依据）

| 平台 | 账号 | 盯什么 | 备注 |
|---|---|---|---|
| X | @IVEstarship | IVE 官方公告/行程 | 管线 fetchX 已写好，只差 X_BEARER_TOKEN |
| X | @IVE_Exhibition | AN-YOUNG 展览后续（台北站日期场馆） | 2026-12-29 台北预告出处，优先盯 |
| IG | @ivestarship | IVE 官方帖/海报图 | 管线 fetchInstagram 已写好（Apify），只差 APIFY_TOKEN |
| IG | @bubblehouse_glb | bubble HOUSE 展览/预约变更 | STARSHIP WEEK 出处；DearU 体系活动 |
| IG | @IVE_Exhibition | AN-YOUNG 展览后续 | 与 X 同名账号互为备份 |
| IG | @kiiikiii_official（待核实账号名） | KiiiKiii 官方帖 | 接入前须回官方渠道核实账号名，不凭印象写死 |

其余白名单团（i-dle / IU / aespa / NAYEON）暂不扩社媒账号，先把 IVE/KiiiKiii
漏抓口堵上；扩围须创始人拍板（白名单纪律不变）。

## 方案一：官方/付费 token（管线已就绪）

- X 官方 API v2：`X_BEARER_TOKEN` 存 GitHub Secrets，fetchX 用 since_id 只拉新帖，
  约 $0.005/条（代码注释口径），IVE 官方号日均 1–3 条，月成本约 $0.15–0.5。
  需创始人本人开 X 开发者账号并填 Secrets，助理不经手 token 值。
- IG 走 Apify Instagram Profile Scraper：`APIFY_TOKEN` 存 Secrets，
  每 2 小时查最新 12 条（IG_CHECK_INTERVAL_HOURS 可调），费用按结果计
  （代码注释口径 $2.30/1,000 条）。需创始人本人注册 Apify 并填 Secrets。
- 缺点：两处都要绑卡/付费；X 开发者审核与 IG 抓取合规风险由账号方承担；
  token 失效时源变 failed——本轮已修 failed 进 Slack 告警，不再静默。

## 方案二：免费替代（无 token，先行）

1. RSSHub 自建/公共实例：X/IG 路由可用性随平台反爬波动，公共实例常被限流，
   只作候选发现可接受，命中进待核、人工回官方核；自建需一台常开机器，
   与现有 Actions 管线不天然契合，维护成本高于省下的 token 费，暂不推荐自建。
2. 人工巡检清单（立即可做，零成本）：每日固定时点人工看
   @IVE_Exhibition（X+IG）、@bubblehouse_glb（IG）、@IVEstarship（X）四处，
   发现新活动按待核格式记入 pendingReview（日期未公布写占位并注明，
   如本轮 watch-ive-anyoung-taipei-20261229），核实后上站。
   缺点是靠人、周末易漏，只作 token 接入前的过渡。
3. 官方二手转载监测：韩媒/官方新闻稿（如 STARSHIP WEEK 12-29 韩媒报道）
   只能作线索回官方源核，不作上站依据，不单独建源。

## 建议顺序（等创始人拍板，本轮不执行）

1. 先人工巡检四账号（零成本，堵 AN-YOUNG 台北后续）。
2. 创始人愿意绑卡时，优先 X token（便宜、官方、管线现成），IG Apify 次之。
3. RSSHub 只在不想付费且接受不稳定时作补充，不作唯一社媒源。

## NOT RUN

未申请/未填任何 token，未改 fetchX/fetchInstagram 逻辑，未验证
@kiiikiii_official 账号名，未实测 RSSHub 路由可用性。
