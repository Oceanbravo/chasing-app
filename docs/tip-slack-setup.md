# 报料线索 Slack 通知部署（创始人）

本说明只给 Dashboard 手工部署用。仓库里没有、也不要写入任何真实密钥。

本轮不改网站前端、不改活动数据、不改 `event_tips` 表现有权限。函数代码在：

`supabase/functions/tip-to-slack/index.ts`

准备好两样东西（都只放在你自己的密码管理器或 Supabase Secrets 里，不要发到聊天、不要提交进 git）：

- Slack Incoming Webhook URL：记作 `<SLACK_WEBHOOK_URL>`
- 你自己生成的一长串随机字符：记作 `<TIP_WEBHOOK_SECRET>`  
  建议至少 32 字节随机值。生成后只用于本函数和 Database Webhook 请求头，不要复用网站 publishable key。

下面每一步都用占位符。看到尖括号就换成你自己保存的值，换完不要把真值贴回本文档。

---

## 1. 打开项目

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard)。
2. 进入 CHASING 正在用的那个项目。
3. 确认左侧能看到 **Edge Functions**。如果没有，先不要继续，把页面截图留给复核（截图里不要出现密钥）。

## 2. 新建 Edge Function 并粘贴代码

1. 左侧点 **Edge Functions**。
2. 点 **Deploy a new function**。
3. 选 **Via Editor**（在浏览器里贴代码，不需要本机安装 CLI）。
4. 函数名必须填：`tip-to-slack`  
   名字不一致时，后面的函数 URL 会对不上。
5. 如果编辑器先放入了示例代码，全部删掉。
6. 打开本仓库文件 `supabase/functions/tip-to-slack/index.ts`，全文复制，粘贴进编辑器。
7. 点 **Deploy function**（若是更新已有函数，则点 **Deploy updates**）。
8. 等到部署成功。成功后函数地址形如：

   `https://<PROJECT_REF>.supabase.co/functions/v1/tip-to-slack`

   `<PROJECT_REF>` 是项目自己的编号，不是密钥。先把这个 URL 记下来，第 5 步要用。先不要把 URL 发到公开地方。

## 3. 关闭 Verify JWT

Database Webhook 不会带用户登录 JWT。Verify JWT 如果开着，请求会在进入函数代码之前就被平台 401 挡掉。

1. 仍在 **Edge Functions**，点开 `tip-to-slack`。
2. 打开该函数的详情 / 设置。
3. 找到 **Verify JWT**（有的界面写作 **Enforce JWT Verification**）。
4. 把它关掉，保存。
5. 确认开关现在是关闭状态。本函数改由请求头 `x-tip-secret` 校验，不再依赖用户 JWT。

## 4. 在 Secrets 里填写两个环境变量

1. 打开 Edge Functions 的 **Secrets** 页面（有的界面在 Edge Functions 页里叫 **Secrets** / **Manage secrets**）。
2. 新增第一条：
   - Key：`SLACK_WEBHOOK_URL`
   - Value：`<SLACK_WEBHOOK_URL>`  
     这里粘贴你已经拿到的 Slack Incoming Webhook URL。不要把这个 URL 写进仓库、PR、聊天或本文件。
3. 保存。
4. 新增第二条：
   - Key：`TIP_WEBHOOK_SECRET`
   - Value：`<TIP_WEBHOOK_SECRET>`  
     这里粘贴你自己生成的那串长随机字符。
5. 保存。
6. 回到 Secrets 列表，确认两个 Key 名字完全一致：`SLACK_WEBHOOK_URL`、`TIP_WEBHOOK_SECRET`。  
   列表里通常只显示名字、不回显完整值，这是正常的。
7. 不要新增以 `SUPABASE_` 开头的自定义名字，平台会拒绝。

改完 Secrets 后一般不用重新部署函数；如果第 6 步验证失败，再部署一次 `tip-to-slack`。

## 5. 建 Database Webhook：event_tips INSERT → 函数

1. 左侧打开 **Database**。
2. 进入 **Webhooks**（有的界面在 **Integrations** 里也能看到 Database Webhooks）。
3. 点创建新 webhook。
4. 名称可填：`event-tips-insert-to-slack`。
5. 表选择：`public.event_tips`（或界面上的 `event_tips`）。
6. 事件只勾选 **Insert**。不要勾选 Update / Delete。
7. 类型如果可以选 HTTP Request，按下面填；如果界面先让你选 Edge Function，选 `tip-to-slack` 之后，仍要保证最终请求带上下面这个自定义头，并且 Verify JWT 已在第 3 步关闭。
8. Method：`POST`。
9. URL 填第 2 步记下的函数地址：

   `https://<PROJECT_REF>.supabase.co/functions/v1/tip-to-slack`

10. HTTP Headers 新增一行：
    - Header 名：`x-tip-secret`
    - Header 值：`<TIP_WEBHOOK_SECRET>`  
      必须与第 4 步 Secrets 里的 `TIP_WEBHOOK_SECRET` 完全相同。
11. 如界面还要求 `Content-Type`，填 `application/json`。
12. 保存 webhook。
13. 不要把带有 `<TIP_WEBHOOK_SECRET>` 真值的截图发到聊天或 PR。需要截图时先遮住 Header 值。

说明：Webhook 会把新插入的行放进 JSON 的 `record` 字段。函数只转发 `status` 为 `pending` 的插入；其它状态会直接忽略。

## 6. 用真账号提交一条，确认 Slack 收到

这一步必须由创始人在真实环境做。施工和本地测试都没有部署、也没有向真实 Slack 发消息。

1. 打开已上线的 CHASING 网站，用一个真实登录账号。
2. 提交一条报料：正文和 `https://` 来源链接都要填。可以挂一个已有活动，也可以不挂。
3. 页面应提示进入审核队列、不会自动上站。
4. 打开 Slack 私密频道 `#chasing-tips`。
5. 应看到一条新消息，至少包含：
   - 标题：`新線索待審`
   - 昵称
   - 内容（超过 500 字会被截断）
   - 来源链接
   - 如有活动 ID，会有 `event_id`
   - 提交时间
6. 再到 Supabase：**Table Editor** → `event_tips`，确认刚才那条仍是 `pending`。Slack 通知不等于审核通过，也不会自动上站。
7. 若 Slack 没收到：
   - 看 Edge Function `tip-to-slack` 日志，只核对状态码和是否 401 / 502，不要把日志里的请求头原文贴出来。
   - 核对 Verify JWT 已关闭。
   - 核对 webhook 的 `x-tip-secret` 与 Secret `TIP_WEBHOOK_SECRET` 一致。
   - 核对 Secret `SLACK_WEBHOOK_URL` 仍是 `#chasing-tips` 那条 Incoming Webhook。
   - 不要为了排查把密钥写进 issue 或聊天。

## 7. 不要做的事

- 不要把 `<SLACK_WEBHOOK_URL>` 或 `<TIP_WEBHOOK_SECRET>` 写进前端、git、PR 描述或聊天。
- 不要为了这次通知去改 `event_tips` 的 RLS、GRANT 或审核规则。
- 不要把 Slack 通知当成自动上站。通过仍要人工核官方来源。
- 不要打开 Verify JWT 后再指望 Database Webhook 能直接打进这个函数。
