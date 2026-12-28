# 机票代理 Worker（未部署，需 Kamen 操作）

`flights-proxy.mjs` 是新增的 Cloudflare Worker 代码，仓库此前没有 Worker 代码，
现有 workers.dev 站点是怎么部署的不在仓库里。**本文件合并进 main 不等于已部署**：
在 Kamen 完成下面任一方式之前，线上 `/api/flights` 不存在，详情页机票区会显示
降级文案（查不到价格 + 静态交通/住宿建议），不会报错白屏。

## 方式 A：合并进现有 chasing-app Worker（推荐）

1. Cloudflare 控制台 → Workers & Pages → 现有 `chasing-app` → 编辑代码。
2. 把 `flights-proxy.mjs` 的内容并入现有 Worker：`fetch` 里先判
   `url.pathname === '/api/flights'` 走 `handleFlights(request)`，
   其余保持原有静态资源逻辑不变。
3. 保存并部署后，浏览器打开
   `https://chasing-app.chasing4u.workers.dev/api/flights?from=广州&to=东京&date=2027-01-15&return=2027-01-18`
   应返回 `{"ok":true,...,"itineraries":[...]}`。

## 方式 B：wrangler 部署为独立 Worker 再绑路由

见 `wrangler.toml.example`。独立 Worker 需要把 `*/api/flights` 路由绑到站点域名，
workers.dev 子域不支持自定义路由时只能用方式 A。

## 说明

- 上游是 Kiwi.com 官方免费 MCP `https://mcp.kiwi.com`，无 key、无账号，
  不需要任何 Secret。工具 `search-flight` 的参数与返回结构 2026-12-28 实测。
- 同城同日结果在 Worker 边缘缓存 1 小时；参数不合法返回 400，上游失败返回 502，
  前端一律降级，不显示假价格。
- GitHub Pages 站（oceanbravo.github.io）没有 Worker，机票区在那边同样降级；
  只有 workers.dev 站部署了本代理后才有实时价格。
