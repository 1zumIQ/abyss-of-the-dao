# 维护手册

站点运行时的人物 / 设定 / 运势数据只通过 `@/modules/catalog/data/server` 装载，`src/generated/catalog` 是该模块的私有生成物。维护 Catalog 版本时涉及以下输入和产物：

- 版本输入：`data/catalog/versions/<version>/{source.json,term-summaries.json,cover.png}`
- Catalog 共享输入：`data/catalog/{character-overrides.json,extraction-settings.json,image-assets.json}`
- 站点运行时输出：`src/generated/catalog/<version>`
- widget / script 本地镜像输出：`public/scripts/<channel>/latest`（构建产物，默认不提交）

## 当前架构与规范

- [项目结构与模块边界规范](./docs/architecture/project-structure.md)：当前目录、模块职责、依赖矩阵和运行时边界。
- [模块化单体架构决策](./docs/decisions/2026-07-15-modular-monolith.md)：Catalog、Auth、Platform Redis、Version Policy 与 Modal 所有权的决策依据。
- [DaoYuan Applause 第三方接入](./docs/guides/daoyuan-applause.md)：脚本、组件属性、样式、事件和交互边界。
- [DaoYuan Applause iframe Widget 规范](./docs/architecture/applause-iframe-widget-spec.md)：共享 iframe 的架构、安全和消息协议事实源。
- [Gallery 发现与综合排序架构](./docs/architecture/gallery-ordering-architecture.md)：当前排序管线、稳定随机、热榜首行、SSR/虚拟化和排障入口。
- [人物点赞与热度统计 V1 规格](./docs/architecture/applause-counter-spec.md)：applause 与 Gallery 热度能力的产品和跨栈事实源。
- [人物点赞 V1 运维与本地验证](./docs/operations/applause-counter-operations.md)：环境变量、Redis provider、WAF、Preview 和发布验证。

## Production build 与部署 Gate

完整 `pnpm build` 是严格的 production build。运行前必须通过 shell、Vercel 环境变量或 Next.js production 加载顺序支持的未跟踪 `.env*` 文件提供以下配置：

```text
VERCEL_ENV=development | preview | production
DAOYUAN_AUTH_SESSION_SECRET=<标准 Base64，解码后恰好 32 字节>
DAOYUAN_AUTH_ORIGIN=<当前环境精确 origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client id>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 字节>
KV_REST_API_URL=<HTTPS Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
```

`pnpm build` 首先运行 `validate:runtime-env`，随后依次执行 agent-friendly 配置、Redis Lua、Catalog version validator、Catalog 数据、widget/script 与 Next.js build 校验。缺少或非法配置会在生成可部署产物前失败；错误只报告配置类别和变量名，不回显值。

普通 `pnpm build` 只校验 Redis 配置，不连接或写入 Redis。Vercel Preview 与 Production 统一运行 `pnpm build:deploy`：先通过 UUID namespace 隔离的 `pnpm test:redis:provider`，再执行普通 build。`test`、`typecheck`、`lint`、独立 `build:data` 和 `build:script` 不要求 production secret。

本地开发仍可使用 `.env.development.local` 配合 `vercel dev`。完整本地 build 使用 Next.js production env 文件语义；不要假定 development-only env 文件会被 `pnpm build` 自动读取，也不要提交任何真实 `.env*` 值。

使用以下命令执行机器可读架构护栏：

```bash
pnpm validate:module-boundaries
pnpm validate:architecture-baselines
```

架构基线验证同样要求上述 production 配置，并会在临时目录重建 Next、Catalog 与 widget 产物后只读比较。只有首次建立基线或已明确审查的契约变化才运行 `pnpm update:architecture-baselines`；普通重构和 CI 不得隐式更新基线。

## Agent-Friendly Markdown 构建开关

`DAOYUAN_ENABLE_AGENT_FRIENDLY` 是构建期环境变量，控制人物/词条 Markdown、内容协商和 agent discovery surface。

- 只接受小写 `true` 或 `false`；未设置默认 `true`，其它值会在 `pnpm build` 的数据和 script 构建之前失败。
- Preview 环境应显式设为 `false`，缩短日常部署；Production 应显式设为 `true`，保留已发布的 agent-friendly 能力。
- 关闭时，`/md/...`、`/sitemap.md`、`/llms.txt` 都返回 `404`；即使详情 URL 带 `Accept: text/markdown` 也仍返回 HTML，详情 HTML 也不会声明 Markdown alternate。
- 该变量不是密钥。部署值在 Vercel 环境变量中配置，不提交 `.env*` 文件。

在上述 runtime 配置已完整提供时，本地检查两种完整构建状态：

```bash
DAOYUAN_ENABLE_AGENT_FRIENDLY=false pnpm build
DAOYUAN_ENABLE_AGENT_FRIENDLY=true pnpm build
```

下面的流程统一用 `5.3` / `v53` 举例。Registry 与发布 Policy 是两个生命周期：先注册可构建版本，不会自动出现在公开 selector、路由、sitemap 或 widget term index；确认发布时再单独修改 Policy。

## 新版本接入流程

1. 建立版本输入目录。

   ```text
   data/catalog/versions/v53/source.json
   data/catalog/versions/v53/term-summaries.json
   data/catalog/versions/v53/cover.png
   ```

   `source.json` 是原始事实来源。人物例外修正放在 `data/catalog/character-overrides.json`，提取规则和图片 sidecar 分别位于 `data/catalog/extraction-settings.json` 与 `data/catalog/image-assets.json`。

2. 在 `src/modules/catalog/versioning/registry.ts` 的 `CATALOG_VERSION_REGISTRY` 末尾注册版本。

   Registry 固定按旧到新排列；每项显式声明 `key`、`label`、`sourceFile: 'source.json'` 和完整 capabilities。图片能力必须由 Registry capability 声明，不得在生成器中用 `version >= 'v52'` 或固定版本映射推断。

   此时先不要修改 `CATALOG_VERSION_POLICY`。新 Registry 项只是 staged、可构建版本，不会自动公开，也不会改变系统默认版本或 `term-index/latest`。

3. 生成 Catalog 数据并校验完整事实。

   ```bash
   pnpm build:data
   pnpm validate:catalog-versions
   ```

   新 Registry 项首次接入时先生成 manifest，再运行包含 generated coverage 的 validator；普通 `pnpm build` 会在再次执行 `build:data` 前 fail-fast 校验已提交输入和生成物的一致性。

   生成结果只落在 `src/generated/catalog`。其它运行时代码不得直接导入该目录；统一通过 `@/modules/catalog/data/server` 装载。不要恢复 `public/data`、客户端 dataset loader 或 `/api/datasets` 兼容层。

4. 同步图片。

   ```bash
   pnpm sync:images:r2 --versions v53 --dry-run
   pnpm sync:images:r2 --versions v53 --dry-run --verify-content
   pnpm sync:images:r2 --versions v53
   ```

   dry-run 不上传也不写 manifest；真实同步会写 `data/catalog/image-assets.json`。需要在源 URL 未变化时强制重编码可增加 `--force`。R2 key 继续使用 `characters/images/{name}.{variant}.{hash}.{ext}`，variant 为 `portrait`、`thumb` 或 `og`。

5. 生成并 review 术语摘要。

   ```bash
   pnpm generate:term-summaries --version v53 --no-llm
   pnpm generate:term-summaries --version v53
   ```

   输出是版本控制输入 `data/catalog/versions/v53/term-summaries.json`。baseline 摘要只用于初始化和本地联调；正式构建要求可发布摘要。人工确认的条目仍可标记 `locked: true`。

6. 决定公开发布时，再修改 `src/modules/catalog/versioning/policy.ts` 的 `CATALOG_VERSION_POLICY`。

   - 将 `v53` 按旧到新加入 `published`；公开 selector 会自动反向派生。
   - 只有产品明确要切换根路由、默认 widget 与偏好 fallback 时才修改 `default`。
   - 只有产品明确要切换 `/term-index/latest.json` 时才修改 `termIndexLatest`。
   - `default` 与 `termIndexLatest` 相互独立，但都必须是 registered 且 published。
   - 分享缺失版本的 legacy fallback 属于 Sharing policy，不在 Versioning Registry/Policy 中维护。

7. 构建 widget/script 资产。

   ```bash
   pnpm build:script
   # 仅 baseline 本地联调：
   pnpm build:script --allow-baseline-term-summaries
   ```

   `term-index/<version>.json` 只覆盖 `published`；`term-index/latest.json` 与发布 manifest 的 source version 取 `termIndexLatest`，不隐式取 `default`。`public/scripts/*/latest/` 是忽略的构建产物，不作为源码提交。

8. 验证并发布。

   ```bash
   pnpm build:data
   pnpm validate:catalog-versions
   pnpm test --runInBand
   pnpm typecheck
   pnpm lint
   pnpm build:script
   pnpm build
   ```

   检查新版本缺图、过期摘要、生成 manifest 覆盖和 `public/data` 回流。对外更新 widget/CDN 时先运行 preview channel，再运行 production channel：

   ```bash
   pnpm release:script:preview --app-origin https://<your-preview>.vercel.app
   pnpm release:script:prod
   ```

   `dev` 分支对应 Vercel Preview，`main` 分支对应 Vercel Production；只有生产发布时才推 `main`。

## 常用命令

```bash
pnpm sync:images:r2 --versions v53 --dry-run
pnpm sync:images:r2 --versions v53 --dry-run --verify-content
pnpm sync:images:r2 --versions v53
pnpm sync:images:r2 --versions v53 --force
pnpm validate:catalog-versions
pnpm build:data
pnpm generate:term-summaries --version v53 --no-llm
pnpm generate:term-summaries --version v53
pnpm build:script
pnpm build:script --allow-baseline-term-summaries
pnpm release:script:preview --app-origin https://<your-preview>.vercel.app
pnpm release:script:prod
pnpm test --runInBand
pnpm typecheck
pnpm lint
pnpm validate:agent-friendly
pnpm build
```
