# Workshop

Workshop 是独立 delivery unit。Cloudflare Workers Builds 从本目录执行：

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

`cloudflare-builds:deploy` 是活动 Preview/Production deployment 入口：部署前只读确认目标
Registry metadata Queue，`wrangler deploy` 成功后发送一条
`card_manifest_reconciliation` 唤醒消息。`cloudflare-builds:upload` 只上传隔离 version，不切换活动
deployment，因此不发送 Registry 消息。本地 `workshop:deploy:publish:cloudflare:*` 与
`workshop:deploy:cloudflare:*` 复用同一 hook；prepare、check/dry-run、build 与 Vercel 路径均不触发。

Registry metadata 的正常异步执行由每环境唯一的 Cloudflare Queue 唤醒，既有 Registry
publication request ledger 继续拥有 FIFO、writer lease、失败事实与 generation/CAS。双小时 Cron
只补偿三条 cleanup Outbox、观测 overdue，并发送一次 Registry scheduled reconciliation；旧的
Registry maintenance HTTP route、跨环境 relay 与 `registry:publish:*` CLI 已删除。

公开目录、package、exact release 与 publisher 页面使用一年 Edge ISR TTL；业务发布与元数据
变更仍主动失效。首次例行检查没有处理内容变更时保留缓存，单纯签名快照续期也保留缓存。
同一 Queue 消息重投仍会补做失效，然后才确认完成；重试耗尽后由现有 DLQ 或下面的显式
revalidation smoke 恢复，新的无变化 Cron 不再反复清理页面。

精确词条 embed 与 opening-presets embed 也使用一年 ISR 的空外壳，不在 SSR 中读取内容或
session。Production 的 preview/opening-directory API 只读取当前 available 的已发布公共
内容，复用 Registry 标签与事件失效；Preview/Development 保留 Cookie/DPoP 鉴权和 no-store。
公开客户端省略凭据。下载、草稿、审核及写操作继续执行原授权。

部署后需要验证完整 revalidation 链路时，显式选择一个环境运行：

```sh
pnpm workshop:smoke:revalidation:preview
pnpm workshop:smoke:revalidation:production
```

该 smoke 会向目标环境的 Registry metadata Queue 写入一条现有的
`card_manifest_reconciliation`，因此属于远端写操作，不进入本地 `test`、`check` 或部署编排。
它先将公开 `/workshop` 预热到 `CF-Cache-Status: HIT`，再发送 Queue 消息；只有同一
Cloudflare data center 随后观测到 `HIT -> (MISS|EXPIRED) -> HIT` 时才成功。Queue API 接受消息、
consumer 内部 `204` 或来自另一 data center 的冷缓存都不能单独构成成功证据。

本地开发使用仓库根目录的 `pnpm dev:workshop:cloudflare`（Vercel 运行时用
`pnpm dev:workshop:vercel`）。Git 分支、构建变量、监视路径和发布边界以
[`docs/architecture/cloudflare-workers-builds-runtime.md`](../../docs/architecture/cloudflare-workers-builds-runtime.md)
为准。

需要通过 Wiki 同源入口测试 Workshop vinext 与 Discord 登录时，先从
`.env.cloudflare.development.example` 复制 `.env.cloudflare.development`，再在仓库根目录运行：

```sh
pnpm preview:workshop:vinext-auth
```

该命令先构建 Workshop vinext artifact，再由 Wrangler 在 3001 运行，并在 artifact
就绪后启动 3000 的 Wiki vinext development server。浏览器只访问
`http://127.0.0.1:3000/workshop`；Wiki 拥有 OAuth 路由并把 Workshop 路径 rewrite
到 3001。该模式没有 HMR，源码变化后需重启命令；3000 或 3001 被占用时命令直接失败，
不会漂移端口。
`.env.cloudflare.development` 只允许覆盖两个本地 origin；数据库、R2、密钥与其余
runtime 配置继续来自 `.env.cloudflare.preview`。

只测试 Workshop 本身的编辑、提交、审核或管理 API 时，也可以直接访问
`http://127.0.0.1:3001/workshop`。Development 与 Preview 的 Workshop direct origin
接受同源 mutation，并通过 `/workshop/api/auth/session` 识别手工注入的、由对应环境
`DAOYUAN_AUTH_SESSION_SECRET` 签发的合法 Cookie；Development Cookie 名为
`daoyuan-session-development`，Preview Cookie 名为 `__Host-daoyuan-session`。该入口
不会签发或刷新 Cookie，也没有 Discord OAuth、logout 或 avatar proxy；需要真实登录流程
时仍使用 3000 的 Wiki 同源入口。session introspection 是唯一不经过 Preview access flag 的
只读端点，不授予页面、数据或 mutation 访问能力；Preview access flag、Workshop profile
与 RBAC 仍照常执行，审核账号仍需 moderator/admin。Production 不暴露该 session endpoint，
direct-origin mutation 继续失败关闭。
