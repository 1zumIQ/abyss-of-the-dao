---
feature: workshop-dev-preview-environment
status: delivered
updated: 2026-08-10
branch: compose/workshop-dev-preview-environment
commits: b7eaea4c1..c814a3ed1
---

# Workshop Dev Preview Environment

## Report

**What was built** — Workshop 本地 dev 的 R2 绑定从空模拟桶切换为 preview 真实桶(`daoyuan-workshop-preview-public` / `daoyuan-workshop-preview-private` + `remote: true`,`apps/workshop/wrangler.jsonc` 默认环境),与已远程的 hyperdrive(真实预览 Neon)、KV、flagship 对齐,使 dev 与 preview 使用同一套环境。`cloudflareDevelopmentEnvironment` 从 `.env.cloudflare.preview` 注入 `CLOUDFLARE_API_TOKEN` 到 dev 进程环境(miniflare 远程 R2 认证用,token 不落 `.dev.vars`),缺失时 fail closed。`.env.cloudflare.example` 注释同步更新。consumer 目录页 `/workshop` 现可在本地直接渲染 preview 的 materialized registry。

**Verification** —
- `pnpm --filter @daoyuan/workshop cf:types` — PASS(remote: true 通过 wrangler 4.115 schema)
- `pnpm --filter @daoyuan/workshop typecheck` — PASS(4 个 tsconfig)
- `pnpm --filter @daoyuan/workshop lint` — PASS
- 实证 dev 运行(`pnpm dev:workshop:cloudflare`):`GET /workshop-static/registry/v1/current.json` → 200(原 404),返回真实签名指针(generation 1);`GET /workshop` → 200,0 处 "Materialized Registry is unavailable",目录内容渲染
- pre-commit 全量(41 任务)+ 模块边界(3300 源文件)— PASS
- 独立审查:无 critical 发现,判定 ready to finalize

**Journey log** —
1. 原故障根因:指针从本地空模拟桶读 null → `MaterializedRegistryReadError`;DB/KV/flagship 早已远程,只有 R2 落后于 ADR「dev 与 Preview 共用同一 Neon/R2」的声明。
2. 机制验证:`r2_buckets.remote` 是 wrangler 4.115 官方字段,`@cloudflare/vite-plugin` 1.48 已透传给 miniflare——直接查已安装版本源码确认,未依赖在线文档。
3. 认证缺口:本机无 `wrangler login`,env 文件 token 为空 → 用户填入真实 token;dev 构建器注入到进程环境而非 `.dev.vars`。
4. 后续项(未在本次范围):`preview:cloudflare`(基于构建产物 `dist/server/wrangler.json`)需要重新 build 才拿到新绑定,且其 token 需来自 shell 导出——主 dev 路径 `dev:cloudflare` 不受影响。

## [S1] Problem

本地 dev 的 R2 绑定是 miniflare 本地模拟桶(`daoyuan-workshop-local-public` / `daoyuan-workshop-local-private`),模拟桶为空且从未被播种。materialized registry(签名指针 `workshop-static/registry/v1/current.json` + 不可变 Index)只存在于 preview / production 的真实 R2 桶,由 `registry:publish:cloudflare:*` 或已部署 worker 的发布 Workflow 产生。因此 consumer 目录页 `/workshop`(及所有 public registry 页面)在本地 dev 必然报 `Materialized Registry is unavailable`(指针读 null → `MaterializedRegistryReadError`)。

wiki 的 dev 命令通过 `sync:catalog-public` 同步数据,workshop 没有等价机制;而 ADR `docs/decisions/2026-07-20-workshop-local-preview-and-registry-index.md` 与 `docs/architecture/workshop-local-configuration-preview.md` 已声明「本地 development 与 Preview 共用同一 Neon/R2」。实际接线中 DB(hyperdrive 模拟连接真实预览 Neon)、KV(Upstash)、flagship 均已是远程,**只有 R2 例外**。

## [S2] Design

目标:workshop 本地 dev 与 preview 使用同一套 R2 环境,consumer 页面在本地可直接读取 preview 的 materialized registry。

### R2 绑定(wrangler.jsonc 默认环境)

`r2_buckets` 从本地模拟桶改为 preview 真实桶并启用 `remote: true`:

```jsonc
"r2_buckets": [
  {
    "binding": "WORKSHOP_PUBLIC_OBJECTS",
    "bucket_name": "daoyuan-workshop-preview-public",
    "remote": true
  },
  {
    "binding": "WORKSHOP_PRIVATE_OBJECTS",
    "bucket_name": "daoyuan-workshop-preview-private",
    "remote": true
  }
]
```

- 机制:wrangler 4.115 的 `r2_buckets.remote` 字段(本地开发直连真实桶);`@cloudflare/vite-plugin` 1.48 已把该字段透传给 miniflare(`dist/index.mjs` r2 case),`wrangler dev --local` 同样支持。
- 只改默认环境(本地 dev 用);`production` / `preview` env 段本就绑定真实桶,不动。
- `dist/server/wrangler.json` 由 `wrangler.jsonc` 生成:`preview:cloudflare` 命令需重新 build 才拿到新绑定;`dev:cloudflare`(vinext)直接读 `wrangler.jsonc`,无需重建。
- 运行时配置一致性:`resolveWorkshopR2RuntimeConfig` 已把 `DAOYUAN_ENVIRONMENT=development` 映射到 preview 桶前缀与 preview origin,与远程绑定天然一致,无需改动。
- **不保留本地模拟回退**(已确认):dev 的 R2 路径固定远程,断网/无认证时与 DB/KV 现状一样失败。

### 认证

远程 R2 需要 wrangler 认证。本机无 `wrangler login` 会话,`cloudflareDevelopmentEnvironment`(仅 `run-cloudflare-development.ts` 使用)从 `.env.cloudflare.preview`(经 `readCloudflareEnvironment` 的 rawInput)读取 `CLOUDFLARE_API_TOKEN` 放入 dev 进程环境:

- token 只进入 dev 进程 env,不写入 `.dev.vars`(`formatCloudflareDevelopmentVariables` 只输出 preview runtime 变量名)。
- `CLOUDFLARE_API_TOKEN` 缺失或为空 → dev 启动报清晰错误(fail closed,与 `parseCloudflareDeploymentInput` 的严格风格一致)。token 值由开发者填在 gitignored 的 `.env.cloudflare.preview` 中(已确认)。
- miniflare 远程 R2 通过进程 env 中的 `CLOUDFLARE_API_TOKEN` 认证。

### 不变项

- hyperdrive:已是真实 preview(`STORAGE_PREVIEW_DATABASE_URL` 映射为 `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_WORKSHOP_DATABASE`),不动。
- workflow 绑定:保持本地实例名(`daoyuan-workshop-local-*`),本地运行 Workflow 时写入真实 R2/DB 是「同一套环境」的预期后果,与 preview 部署实例不冲突。
- `DAOYUAN_ENVIRONMENT=development` 保持;consumer 页面的缓存/ISR 行为不变。

## [S3] Out of Scope

- `production` / `preview` env 段与部署管线改动。
- hyperdrive / 数据库相关改动。
- 本地模拟 R2 回退开关。
- 让 Workflow 远程运行(`--remote` 全局模式不采用)。

## Tasks

- [x] T1: `apps/workshop/wrangler.jsonc` 默认环境 `r2_buckets` 指向 preview 桶并加 `remote: true` — acceptance: wrangler 配置 schema 校验通过(`pnpm cf:types`),`git diff` 仅含默认环境两处 r2 条目 (covers: S2)
- [x] T2: `apps/workshop/tooling/environment/cloudflare-environment.ts` 的 `cloudflareDevelopmentEnvironment` 注入 `CLOUDFLARE_API_TOKEN` — acceptance: 缺失时启动报错;typecheck 通过 (covers: S2; depends: T1)
- [x] T3: 更新 `docs/architecture/workshop-local-configuration-preview.md` 中与实现矛盾的本地 R2 表述(如有) — acceptance: 文档描述与实现一致 (covers: S2)
- [x] T4: 实证验证 — acceptance: `pnpm dev` 后 `GET /workshop` 正常渲染 preview registry(不再报 Materialized Registry is unavailable),`GET /workshop-static/registry/v1/current.json` 返回指针内容 (covers: S2; depends: T1, T2)
- [x] T5: 回归检查 — acceptance: `pnpm --filter @daoyuan/workshop typecheck`、`lint` 通过 (covers: S2; depends: T1, T2)
