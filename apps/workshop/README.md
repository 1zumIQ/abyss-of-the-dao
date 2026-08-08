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
