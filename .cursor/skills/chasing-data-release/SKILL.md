---
name: chasing-data-release
description: CHASING 活动数据核实、修改、发布前检查与证据交接流程。在修改 data/*.json、准备上站、运行或解读自动抓取、撰写数据发布报告时使用。
---

# CHASING 数据发布

修改活动数据或准备上站前，先读完本 Skill。本文件只固化核实、修改、检查、复核和交接，不改网站功能。

仓库事实以当前工作树为准。读不到就写明，不要猜。

## 当前数据落点

- 正式共享行程：`data/events.json` 的 `events` 数组。人工主档：`data/curated-events.json`。
- 创始人限定签核：`data/founder-approved.json`。页面经 `assets/catalog.mjs` 合并显示列。
- 场馆：`data/venues.json`。票务节点：`data/tickets.json`。FanHub 编辑帖：`data/fan-spots.json`。
- 抓取状态：`data/state.json`。自动抓取脚本：`scripts/fetch-events.mjs`。
- 页面入口：`index.html`。`events.json` 的 `events` 目前只含 IVE；aespa / NAYEON 在 `founder-approved.json`。

修改前先记录：条数、全部 ID、日期最小/最大值。`data/events.json` 与 `data/curated-events.json` 的共有 ID 必须对账。

## 1. 数据源等级

官方艺人、主办方、场馆、票务平台优先；
X、Instagram、YouTube 只作候选发现；
粉丝站和媒体转载不能单独支持上站；
核不到官方来源就不上站，不能用“未核实”标签代替核实。

补充：

- Berriz 公告/日历、艺人官网、主办方页、票务平台页，须打开原文核对日期、场次、场馆和票务节点。
- `scripts/fetch-events.mjs` 仍会给自动条目标 `自动抓取` / `待核实`。带这类标签的条目不得当作已核实上站。
- 媒体引述只能写成“媒体引述，本站未直核到官方页”，且不得单独支撑新上站。

## 2. 逐场核实

多日期、多场次拆开逐场核日期、时间、时区、场馆和票务节点。
官方没写时区就写“官方未明示时区”，禁止猜 JST、KST、HKT。
售票截止、序号登记、抽选结果、付款截止必须分开。
“AND MORE”不得推断为已确定加场。

补充：

- 同一巡演的不同日期、不同城市必须各写一条，禁止合成一条代表多场。
- `time` 未公布就写 `未公布`。倒计时和 ICS 只解析数据里已经写明的时区，见 `index.html` 的 `parseEventStart`。
- 购买截止、序号登记截止、抽选结果公布、付款截止是四个节点，文案不得互相替代。

## 3. 状态和过期

区分申请中、已截止、结果公布、付款中、已结束。
截止后必须检查首页、卡片和详情页是否仍在邀请申请。
过去与未来活动必须明确分段。

补充：

- 首页分段在 `index.html` 的 `renderEvents`：`即将举行` / `过去活动`，过去卡片标 `已结束`。
- 截止后详情、`deadline`、`steps`、`eligibility` 不得再写“现在申请 / 现在购买”。
- 已结束活动可以留在过去分段，但不得继续展示有效申请入口。

## 4. 数据修改

修改前记录条数、ID 和日期范围；ID 唯一，日期格式统一。
diff 只能出现预期变化，不得顺手重排整个文件。
真活动不得误删，假数据和演示数据不得进入正式数据。

补充：

- 日期格式：`YYYY-MM-DD`。
- 先改 `data/curated-events.json` 中的人工条目；不要为了“对齐”重排 `data/events.json`。
- `scripts/fetch-events.mjs` 合并后会按日期排序。人工修改不要额外重排。
- 演示、合成 fixture、隔离名单中的 ID 不得写回正式数据。
- 本轮若任务写明“不修改活动数据”，则 `data/` 下任何文件都不得改。

## 5. 发布前检查

只能使用仓库中真实存在的检查命令，不得编造。
检查 JSON、ID、日期、链接、移动端主要页面和截止文案。
没做真机或真实账号验证就写 NOT RUN，不得写 PASS。

当前仓库真实存在的检查命令：

```bash
node tests/test.mjs
node tests/test-archive-notes.mjs
node tests/test-clean-fake.mjs
node tests/test-cloud-favorites.mjs
node tests/test-fan-spots.mjs
node tests/test-fanhub-submit.mjs
node tests/test-founder-approved.mjs
node tests/test-ive-kokuritsu-20261223.mjs
node tests/test-layout.mjs
node tests/test-profile-cloud.mjs
node tests/test-rc2-closure.mjs
node tests/test-roundtable-20261223.mjs
node tests/test-section-head-20261223.mjs
node tests/test-venues.mjs
node tests/kopis-preview.mjs
node --test tests/ui-v2-contract.test.cjs
python3 tests/kopis-offline.py
node --check sw.js
python3 -c 'import json,pathlib; [json.loads(pathlib.Path(p).read_text()) for p in ["data/events.json","data/curated-events.json","data/founder-approved.json","data/venues.json","data/tickets.json","data/fan-spots.json","data/state.json","data/groups.json"]]'
```

`bash scripts/publish-checked.sh` 只在成功采集后、且任务明确授权发布时使用。它会提交并 push 当前分支。未授权不得运行。

没有 `package.json`，不要编造 `npm test`。

检查时至少核对：

- JSON 能解析；ID 唯一；日期为 `YYYY-MM-DD`
- 官方链接可打开，且与该场日期/场馆对应
- 移动端主要页面：首页、时间轴、场馆、FanHub、我的
- 已截止活动的首页、卡片、详情页文案

真机、真实账号、真实邮件：未做就写 `NOT RUN`。

## 6. Maker / Checker 分离

施工者不能验收自己的成果。
复核者必须回到官方来源和真实站点逐项检查：
真东西有没有误删、假数据有没有漏网、过期文案有没有清干净。
复核不通过就退回，不允许自报 PASS。
报告写清谁施工、谁复核、退回修改几项。

本轮若只有一名 Agent，复核栏写 `NOT RUN`，不得自报 PASS。

## 7. 自动抓取管线

管线停止、失败或跳过数据源时立即报告：
什么停了、何时停的、证据是什么、影响哪些数据。
抓取失败不能写成“没有新活动”。
恢复后的首轮运行必须逐源对账。

补充：

- 工作流：`.github/workflows/update-events.yml`。先查 GitHub Actions 里该 workflow 的 `state` 和最近一次 run。
- `data/events.json` 的 `autoFetchedAt` 只许管线成功运行时推进。人工改数据不得冒充自动抓取成功。
- 来源失败、跳过、缺 token，必须逐源写进报告。`ALL_FAILED` 或长时间无 run，都不是“无新活动”。
- `scripts/fetch-events.mjs` 在来源失败时会保留旧的 `auto-` 条目，不能据此宣称数据已是最新。

## 8. 证据与交接

每轮报告必须包含：
任务范围、修改文件、commit 或 PR、官方来源、核实时间、
检查结果、NOT RUN 事项、施工者、复核者、退回项数量，
以及写给下一个 Agent 的交接说明：
已确认什么、未确认什么、下一步做什么。
不得写入密钥、令牌、账号和私人资料。

报告上传到 `Oceanbravo/chasing-evidence`。不要把密钥、publishable key、token、邮箱写进报告。

完成门槛（对所有任务生效，不只改数据）：
每个任务做完必须把回报上传 Oceanbravo/chasing-evidence 并开 PR，再把 evidence PR 链接贴回 app 仓对应 PR 评论。
没上传回报、没贴链接，任务视为未完成，不得报告完成。
回报包含：任务范围、改了哪些文件、commit/PR、检查命令与退出码、NOT RUN 事项、施工者、复核者、退回项数、交接说明。
不得写入密钥、token、账号、私人资料。

## 9. 停止条件

官方来源冲突、日期场馆时区无法确认、需要删除真实活动、
需要修改后端权限或密钥、需要直接推送 main、
检查失败原因不明时，必须停下报告，不得自行决定。

另外必须停下：

- 任务禁止改活动数据或网站功能，但继续做下去必须改它们
- 需要重新启用或改写已停用的抓取工作流
- 创始人签核范围未确认，却被要求扩大或下架已上线场次

## 规则冲突

发现仓库内规则互相冲突时，列入报告，不要自行裁决。当前已知冲突见本轮通读报告，包括：

- `scripts/fetch-events.mjs` 仍写自动条目标 `待核实`，同文件又写待核不得进入 `events.json`
- `TODO_LIST.md` / `README-DEPLOY.md` 与现行代码不一致

## 验收案例

### 案例 1：aespa 东京两场、大阪两场不能合并成一条

输入：官方公布东京 2027-03-06、2027-03-07，大阪 2027-04-03、2027-04-04。
合格：四条独立 ID，日期、场馆、开演时刻分别核实。
不合格：一条记录写“东京两场 + 大阪两场”，或用首日代表四场。

### 案例 2：NAYEON 购买截止与序号登记截止不能混写，官方未写时区时不得补 JST

输入：购买截止 2026-12-20 23:59，序号登记截止 2026-12-25 18:00，官方未写时区。
合格：两个节点分开写；时区写“官方未明示时区”。
不合格：写成同一个“截止日”；或补写 JST / Asia/Tokyo。

### 案例 3：只有粉丝站消息时拒绝上站

输入：只有粉丝站或媒体转载，打不开艺人、主办方、场馆或票务平台原文。
合格：拒绝上站，报告写明缺哪一类官方来源。
不合格：先上站再标“未核实”或“待核实”。

### 案例 4：自动抓取失败时报告故障，不能报告“无新活动”

输入：workflow 停用、Actions 失败、来源跳过或 `ALL_FAILED`。
合格：报告什么停了、何时停的、证据、影响哪些数据。
不合格：写“本轮没有新活动”或推进 `autoFetchedAt`。
