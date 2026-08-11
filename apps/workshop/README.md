# Workshop

Workshop 是独立 delivery unit。Cloudflare Workers Builds 从本目录执行：

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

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
