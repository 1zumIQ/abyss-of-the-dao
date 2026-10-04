# 维护手册

本仓库是单 lockfile 的 pnpm monorepo，由 Turborepo 编排：

- `apps/wiki`：当前 DaoYuan Wiki 与默认 zone。
- `apps/workshop`：`/workshop/**` 第二个 zone（Cloudflare 线由 vinext 构建，历史 Vercel 线为 Next.js）。
- `apps/scripts`：`/scripts/**` 测试 zone、Widget runtime 与 CDN 发布工具。
- `apps/check-ip`：独立诊断服务（`check-ip.mayuworld.com`，不参与 Multi-Zone rewrite）。
- `packages/catalog`：跨部署单元共享的 Catalog domain、routes 与 protocol。
- `packages/catalog-data`：Catalog 输入、生成器、已提交生成物与 server loader。
- `packages/ui`、`packages/config`：共享 UI primitives 与工程配置。
- `tooling/*`：模块边界校验与本地开发工具。

Catalog 的关键路径：

- 精确角色卡输入：`packages/catalog-data/data/cards/<coreVersion>/source.json`，来源与维护规则见 [cards/README.md](./packages/catalog-data/data/cards/README.md)。
- Wiki 系列输入：`packages/catalog-data/data/catalog/versions/<version>/{term-summaries.json,images.json,cover.png}`。
- Catalog 共享输入：`packages/catalog-data/data/catalog/{character-overrides.json,extraction-settings.json,image-assets.json}`。
- 永久掌声人物身份：`packages/catalog/src/applause/domain/character-registry.json`。
- 站点运行时生成物：`packages/catalog-data/generated/catalog/<version>`。
- 派生公开 registry：`packages/catalog-data/generated/public/applause-character-registry.json`。
- Scripts zone 本地资产：`apps/scripts/public/scripts/<channel>/latest`，属于忽略的构建产物。

Wiki 与 Scripts 只能通过 `@daoyuan/catalog-data/server` 或其它显式 package exports 消费数据，不得直接导入 `generated/`。

## 当前架构与规范

- [Monorepo、Multi-Zone 与模块边界规范](./docs/architecture/project-structure.md)
- [Schema 演进与版本兼容](./docs/architecture/schema-evolution.md)
- [Wiki Cloudflare 运行时](./docs/architecture/wiki-cloudflare-runtime.md)
- [Workshop Cloudflare 运行时](./docs/architecture/workshop-cloudflare-runtime.md)
- [Cloudflare Git 部署与 Workers Builds 运行时](./docs/architecture/cloudflare-git-deployment-spec.md)
- [App Router 页面依赖与客户端边界 ADR（Frozen，首个切片与门禁已实施）](./docs/decisions/2026-07-28-route-owned-app-router-boundaries.md)
- [pnpm Monorepo、Turborepo 与 Multi-Zones ADR](./docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md)
- [模块化单体历史 ADR](./docs/decisions/2026-07-15-modular-monolith.md)
- [Discord 账户认证与嵌入流程规格](./docs/architecture/discord-auth-spec.md)
- [能力驱动认证流程 ADR](./docs/decisions/2026-07-23-capability-driven-auth-flow.md)
- [Workshop 内容平台架构](./docs/architecture/workshop-content-platform.md)
- [Workshop 本地配置预览与依赖检查规格](./docs/architecture/workshop-local-configuration-preview.md)
- [Workshop 本地临时预览、RegistrySnapshot 与本地求解 ADR](./docs/decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
- [DaoYuan Applause 第三方接入](./docs/guides/daoyuan-applause.md)
- [DaoYuan Applause iframe Widget 规范](./docs/architecture/applause-iframe-widget-spec.md)
- [Gallery 传统、随机与周榜排序架构](./docs/architecture/gallery-ordering-architecture.md)
- [人物点赞与热度统计 V1 规格](./docs/architecture/applause-counter-spec.md)
- [人物点赞 V1 运维与本地验证](./docs/operations/applause-counter-operations.md)
- [状态监控矩阵](./docs/operations/status-monitoring.md)

## 本地开发

```bash
pnpm dev             # Wiki 3000 + Workshop 3001 + Scripts 3002 + Check IP 3003（Cloudflare 运行时）
pnpm dev:cloudflare  # 同上，显式 Cloudflare 运行时
pnpm dev:vercel      # 同上，Vercel 运行时
pnpm dev:wiki        # 仅 Wiki
pnpm dev:workshop:cloudflare # 仅 Workshop，Cloudflare runtime
pnpm dev:workshop:vercel     # 仅 Workshop，Vercel runtime
pnpm dev:scripts     # 仅 Scripts，并启用该 zone
pnpm dev:check-ip    # 仅 Check IP
```

默认 `pnpm dev` 使用各 app 的 Cloudflare 运行时；`pnpm dev:vercel` 使用各 app 已链接 Vercel Project 的 `vercel dev`。启动前先检查 3000 端口；若已由本项目提供服务，直接复用。每个 zone 都返回 `X-Daoyuan-Zone` 以确认端口与 rewrite 所有权。

Codex Cloud 与 Dot 的远程源码环境、工具准备及 Preview 配置入口见
[远程开发手册](./docs/operations/codex-cloud-development.md)。

Preview origins：

```text
Wiki       https://preview.daoyuan.mayuworld.com
Workshop   https://preview.workshop.daoyuan.mayuworld.com
Scripts    https://preview.scripts.daoyuan.mayuworld.com
```

Workshop 与 Scripts 默认关闭，只有对应 enable flag 严格等于 `true` 时才开放业务路径。Wiki 还要求配置有效的 zone origin 才注册 rewrite。

三个 app 的 `.env.example` 都是本地模板；复制到对应 app 的 `.env.local`。仓库根
`.env.example` 只登记根级构建输入与非部署 tooling，例如历史 Vercel Wiki 构建的公开资产
origin 和术语摘要生成。部署运行时变量仍应配置在 owning delivery unit 的部署环境：
当前 Wiki/Workshop 使用 Cloudflare Workers，Scripts 保持 Vercel-only，历史
Wiki/Workshop Vercel 线使用各自 Project；这些变量都不从根文件隐式继承。

公开 origin 与 provider-specific upstream 使用以下契约：

| 配置用途 | Preview | Production |
| :--- | :--- | :--- |
| Wiki public/auth/canonical | `https://preview.daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com` |
| Workshop `PUBLIC_SITE_ORIGIN` | `https://preview.daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com` |
| 历史 Vercel Wiki `WORKSHOP_ZONE_ORIGIN` | `https://preview.workshop.daoyuan.mayuworld.com` | `https://workshop.daoyuan.mayuworld.com` |
| Scripts app/canonical origin | `https://preview.daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com` |
| Wiki/Scripts asset upstream | `https://preview.scripts.daoyuan.mayuworld.com` | `https://scripts.daoyuan.mayuworld.com` |

Cloudflare Production ingress 直接把 `/workshop*` 分流到 Workshop Worker；Wiki Worker
不配置 `WORKSHOP_ZONE_ORIGIN`，该变量只属于本地 loopback 组合与历史 Vercel
Multi-Zone。Scripts 仍由 Vercel 部署；Cloudflare Wiki 只有需要代理 Scripts zone
时才同时启用 flag 并配置 `SCRIPTS_ZONE_ORIGIN`。Workshop 与 Scripts 自身部署时仍把
各自 enable flag 设为 `true`。Secret 进入 owning provider 的环境配置（当前
Wiki/Workshop 为 Cloudflare Workers，Scripts 与历史 Vercel 线为 Vercel Environment
Variables）或未跟踪的 `.env.local`。

## Build、配置与验证

### 重塑仙缘开局创建器

在仓库根目录显式指定工坊地址构建：

```bash
pnpm build:character-creator --workshop-origin https://preview.daoyuan.mayuworld.com
```

产物默认写入仓库内固定目录 `artifacts/character-creator/`，已加入 Git 忽略规则。
目录包含用于导入的 `character-creator.regex.json`、编译后的 JS/CSS、`debug.html`、
演示用 Vue runtime 和 `authoring-notes.md`。重复构建会覆盖同名产物；工坊地址在构建时
写入 Regex，Production 构建须显式改用 `https://daoyuan.mayuworld.com`。

可用 `--out-dir` 指定其他目录，或用 `--skip-debug` 跳过演示文件生成。默认目录位于
公开资源目录之外，不需要开启 Scripts zone；显式输出到原公开创建器目录时仍需开启该 zone。
此命令只生成本地产物，后续通过 Workshop 导入、发布与安装流程更新创建器。

### 站点构建与验证

`pnpm build` 与 `pnpm build:cloudflare` 构建完整 Cloudflare 目标；Vercel 对等构建使用
`pnpm build:vercel`。三者都不会连接 Redis、写 R2 或发布 CDN。Vercel Wiki 构建必须
显式提供 `NEXT_PUBLIC_ASSET_CDN_BASE_URL`，Preview/Production Project 也必须分别配置
对应的公开资产 origin；该变量缺失时按设计失败关闭。

真实 Wiki 部署前显式运行：

```bash
pnpm validate:runtime-env
```

该命令使用 Production build 的加载顺序，不读取 `.env.development.local`。本地 `pnpm dev`（Cloudflare 运行时）/`vercel dev`（Vercel 运行时）可以使用 `.env.development.local`；部署前校验应依赖部署平台注入的变量（Cloudflare 注入 `DAOYUAN_ENVIRONMENT`，历史 Vercel 线注入 `VERCEL_ENV`）、当前进程变量、`.env.local` 或 `.env.production.local`。

该命令校验以下运行时配置，只报告变量名和类别，不回显值（Cloudflare 线读取 `DAOYUAN_ENVIRONMENT`，历史 Vercel 线读取 `VERCEL_ENV`）：

```text
DAOYUAN_ENVIRONMENT=development | preview | production
DAOYUAN_AUTH_SESSION_SECRET=<标准 Base64，解码后恰好 32 字节>
DAOYUAN_AUTH_ORIGIN=<当前环境精确 origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client id>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 字节>
KV_REST_API_URL=<HTTPS Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
```

各项目还应按自己的 `.env.example` 配置 public/canonical origin、zone enable flag 与 upstream origin。真实 Redis provider 验证仍是独立、显式的发布前检查：

```bash
pnpm test:redis:provider
```

核心 gate：

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build:cloudflare
pnpm build:vercel
pnpm validate:module-boundaries
pnpm validate:catalog-versions
pnpm peers check
```

## Agent-Friendly Markdown 构建开关

`DAOYUAN_ENABLE_AGENT_FRIENDLY` 是构建期环境变量，控制人物/词条 Markdown、内容协商和 agent discovery surface。

- 只接受小写 `true` 或 `false`；未设置默认 `true`。
- Preview 应显式设为 `false`，Production 应显式设为 `true`。
- 关闭时，`/md/...`、`/sitemap.md`、`/llms.txt` 返回 `404`，详情 URL 不再协商 Markdown。
- 该变量不是密钥。

## 新版本接入流程

下面统一用 `5.3.0` / `v53` 举例。游戏版本只在 `packages/catalog/src/versioning/definitions.ts` 的 `VERSION_DEFINITIONS` 登记：`catalog` 选择各 Wiki 系列当前输入，`catalogPolicy` 控制公开/default/术语最新系列，`cards` 保存精确身份及各功能能力。它们是同一处配置中的独立选择。

1. 保存精确角色卡输入，并建立 Wiki 系列输入目录。

   ```text
   packages/catalog-data/data/cards/5.3.0/source.json
   packages/catalog-data/data/catalog/versions/v53/term-summaries.json
   packages/catalog-data/data/catalog/versions/v53/images.json
   packages/catalog-data/data/catalog/versions/v53/cover.png
   ```

   人物例外、提取规则和图片 sidecar 分别位于 `packages/catalog-data/data/catalog/character-overrides.json`、`extraction-settings.json` 与 `image-assets.json`。

   v53 的 `images.json` 是完整 ImageIndex v2 版本快照，包含 character 与 sect；当前
   Catalog 只投影 character 图片。上游地址同时保存在
   `source.json` 的面板脚本中；维护时从
   `https://raw.githubusercontent.com/YttriumCarbide/Daoyuan/main/images.json`
   重新拉取并覆盖该快照，确认 JSON 有效后再执行第 4 步图片同步与第 3 步数据重建。
   上游替换但 Wiki 仍需展示的旧图追加到
   `character-overrides.json` 的 `$historyImages.<version>.<portraitType>.<character>`；
   当前图保持在前，历史图按配置顺序追加并去重，同时参与图片同步与数据生成。

2. 在 `packages/catalog/src/versioning/definitions.ts` 登记。

   `cards` 按精确 SemVer 从旧到新排列。新卡只增加一行身份和明确审核过的能力：正式名、别名、所属系列、Manifest 组件 profile / 身份祖先，以及是否支持角色池、开局创建器。仅声明已有相同能力时不再修改消费者的版本数组、类型、文案或 loader；新协议或真实内容差异仍需对应实现和审查。

   同系列补丁保留原系列键。需要推进 Wiki 时，在同一配置的 `catalog` 中更新该系列的 `coreVersion`；例如 `v54` 当前选择 `5.4.2`。`sourceFile` 从精确版本自动派生，不再手写。新系列增加 `catalog` 条目后仍可保持未发布；确认公开时再更新同一文件的 `catalogPolicy`。历史精确输入和 Manifest 身份不得覆盖或删除。

   生成精确版本相关文件：

   ```bash
   pnpm generate:versions
   ```

   命令生成 CardManifest、显式 lazy import 表、角色池，以及已声明支持的开局数据与精确身份。生成物没有手写登记职责；创建器能力必须逐版核对，不能从 Wiki 默认版本或相近卡名推断。

3. 生成 Catalog 数据并校验。

   ```bash
   pnpm build:data
   pnpm validate:catalog-versions
   ```

   生成结果只落在 `packages/catalog-data/generated/catalog`。运行时代码统一通过 `@daoyuan/catalog-data/server` 装载；不要恢复 `public/data`、客户端 dataset loader 或 `/api/datasets` 兼容层。

4. 同步图片。

   ```bash
   pnpm sync:images:r2 --versions v53 --dry-run
   pnpm sync:images:r2 --versions v53 --dry-run --verify-content
   pnpm sync:images:r2 --versions v53
   ```

   dry-run 不上传也不写 manifest，但会读取目标 CDN 对象、核对不可变内容并报告预计
   上传数量；真实同步会更新
   `packages/catalog-data/data/catalog/image-assets.json`。需要强制重编码时增加
   `--force`。

   图片 profile 变化时必须同步全部注册版本，先检查迁移计划，再单独授权真实 R2
   写入：

   ```bash
   pnpm sync:images:r2 --all --dry-run
   pnpm sync:images:r2 --all --dry-run --verify-content
   pnpm sync:images:r2 --all
   ```

   `https://cdn.daoyuan.mayuworld.com/**` source 会先验证公网引用闭包；默认使用
   `HEAD`，`--verify-content` 才下载 source、主图和 OG 并核对完整 SHA-256。真实
   `--all` 和后续 `sync:image:clean --apply` 是两次独立外部操作，均不得由普通
   build、CI 或任何部署构建自动执行。

5. 生成并 review 术语摘要。

   ```bash
   pnpm generate:term-summaries --version v53 --no-llm
   pnpm generate:term-summaries --version v53
   ```

   输出是 `packages/catalog-data/data/catalog/versions/v53/term-summaries.json`。人工确认的条目可标记 `locked: true`。

6. 决定公开发布时，再修改 `definitions.ts` 的 `catalogPolicy`；完整核对登记、投影和 Wiki 输入。

   ```bash
   pnpm validate:versions
   ```

   - 将 `v53` 加入 `published`。
   - 只有产品明确需要时才修改 `default`。
   - 只有产品明确需要时才修改 `termIndexLatest`。
   - `default` 与 `termIndexLatest` 相互独立，但都必须已注册且已发布。

7. 构建 Widget/Scripts 资产。

   ```bash
   pnpm build:script
   ```

   `term-index/<version>.json` 只覆盖 `published`；`term-index/latest.json` 取 `termIndexLatest`。`apps/scripts/public/scripts/*/latest/` 不作为源码提交。

8. 验证并发布。

   ```bash
   pnpm build:data
   pnpm validate:catalog-versions
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build:script
   pnpm build
   ```

   对外更新 Widget/CDN 时先发布 preview channel，再发布 production channel：

   ```bash
   pnpm release:script:preview --app-origin https://preview.daoyuan.mayuworld.com
   pnpm release:script:prod
   ```

   当前 Cloudflare 分支归属为 `dev-cf`→Preview、`main-cf`→Production；目前只有
   Wiki/Workshop Preview Workers Builds projects 已连接 `dev-cf`，Production
   Workers Builds projects 与 `main-cf` triggers 尚未配置。历史 Vercel 线只保留
   `dev` 分支自动生成 Vercel Preview；
   Wiki、Workshop 与 Scripts 的 `vercel.json` 均禁止 `main` 自动部署 Vercel
   Production，现有 Vercel Production deployment 不会因此停止。
