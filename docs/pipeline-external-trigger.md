# 管线外部触发步骤（cron-job.org）

背景：GitHub Actions schedule 整点不可靠（2026-12-25 起多次未跑）。方案：外部定时 ping `workflow_dispatch`，schedule 保留兜底。

## 前置（Kamen 本人操作，助理不代建）
1. GitHub 建 fine-grained PAT：仅 `Oceanbravo/chasing-app` 一仓，权限 Actions: Read and write，到期 2027-01-07。
2. 注册 cron-job.org 账号。

## cron-job.org 配置
- URL: `https://api.github.com/repos/Oceanbravo/chasing-app/actions/workflows/<workflow文件名>/dispatches`
- Method: POST
- Headers: `Authorization: Bearer <PAT>`、`Accept: application/vnd.github+json`、`Content-Type: application/json`
- Body: `{"ref":"main"}`
- 频率：每小时（与现有 schedule 错开，如 :07）
- PAT 只存 cron-job.org，不进仓库/聊天/evidence。

## 验证
1. 手动触发一次，GitHub Actions 出现新 run 且 success。
2. 查 pendingReview 与 Slack digest 是否正常；重复触发不重复写入（幂等已验）。
3. 失败时 cron-job.org 邮件告警打开；管线停了立刻报 Kamen（什么/何时/证据）。

## 回滚
停用 cron-job.org 任务即回到纯 schedule；撤销 PAT 即断外部触发。
