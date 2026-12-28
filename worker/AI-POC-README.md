# Workers AI POC（未部署，等批准）

管线候选预筛分类 + 翻译草稿。**合并进 main 不等于已部署**，部署须 Kamen 批准后手动操作。

## 做什么

- `POST /api/ai/prescreen`：候选公告批量分类（是否活动/艺人/类别/置信度），
  只产出建议，候选仍进待核 + Slack 人工确认，**永不自动上站**。
- `POST /api/ai/translate-draft`：四语翻译草稿，永远标 `draft + needs_review`。
- 规则预筛先行（生日/回归等明显非活动零额度判掉），判不了才调 AI。
- 模型 `@cf/meta/llama-3.2-3b-instruct`（便宜档）；短分类约 5–15 Neurons/次，
  免费额度 10,000/天够约 700–1,800 次，远超管线量（每 15 分钟一轮、候选个位数）。

## 不扣费保证

- 只用 Workers **Free**：超额 Cloudflare 直接报错（3036），不扣费、不自动转付费。
- 代码捕获一切 AI 错误并降级（预筛标 `other` 低置信进待核；翻译回原文标
  `untranslated`），**不重试**。
- 每日软上限默认 8,000 Neurons（`AI_DAILY_SOFT_CAP` 可调），留余量。
- **绝不升 Workers Paid**——升了超额就真扣费，这是唯一的风险开关。
- 接口必须带 `Authorization: Bearer <AI_POC_TOKEN>`，未配 token 返回 503，
  防止公开端点被刷爆额度。

## 部署（批准后，Kamen 操作或授权后代做）

1. Cloudflare 控制台 → 现有 `chasing-app` Worker → Settings → Bindings →
   加 Workers AI binding，变量名 `AI`。
2. 同 Worker 加 Secret `AI_POC_TOKEN`（随机长字符串，不进聊天/仓库）。
3. 把 `ai-prescreen-poc.mjs` 并入 Worker 代码，`fetch` 里路径以
   `/api/ai/` 开头时走 `handleAIPoc(request, env)`。
4. 管线侧（GitHub Actions）加 Secret 同名 token，候选进待核前调用预筛，
   结果只写进 Slack digest 供人工参考。

## 已知限制

- 软上限计数在 isolate 内存，多 isolate 下是近似；硬上限靠 Cloudflare Free。
- 3B 模型分类质量未实测（POC 本地只 mock 测试）；上线先影子模式跑一周，
  对比人工判定再决定是否采信置信度排序。
- 翻译草稿质量只够初稿，上站前必须人工/强模型复核。
