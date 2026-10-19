# Wiki

Wiki is an independent delivery unit. Cloudflare Workers Builds executes from
this directory:

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

Local development uses root `pnpm dev:wiki`. Branches, build variables, watched
paths and release boundaries belong to the
[Workers Builds runtime](../../docs/architecture/cloudflare-workers-builds-runtime.md).
