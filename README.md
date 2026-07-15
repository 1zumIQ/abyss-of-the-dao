# 维护手册

站点运行时的人物 / 设定 / 运势数据只来自 `src/gen/datasets`。维护新版本时，同时要处理以下几类文件和产物：

- 原始输入：`data/《道渊》X.Y版本.json`
- 图片 sidecar manifest：`data/image-assets.json`
- 术语摘要输入：`data/term-summaries/<version>.json`
- 站点运行时输出：`src/gen/datasets/<version>`
- widget / script 本地镜像输出：`public/scripts/<channel>/latest`（构建产物，默认不提交）

## 当前架构与规范

- [项目结构与模块边界规范](./docs/architecture/project-structure.md)：稳定的目标目录、模块职责、依赖矩阵和运行时边界。
- [模块化单体架构决策](./docs/decisions/2026-07-15-modular-monolith.md)：Catalog、Auth、Platform Redis、Version Policy 与 Modal 所有权的决策依据。
- [模块化单体迁移计划](./docs/architecture/migrations/modular-monolith.md)：行为保持基线、阶段顺序、退出条件和 release gate；完成后归档。
- [DaoYuan Applause 第三方接入](./docs/daoyuan-applause.md)：脚本、组件属性、样式、事件和交互边界。
- [DaoYuan Applause iframe Widget 规范](./docs/applause-iframe-widget-spec.md)：共享 iframe 的架构、安全和消息协议事实源。
- [Gallery 发现与综合排序架构](./docs/gallery-ordering-architecture.md)：当前排序管线、稳定随机、热榜首行、SSR/虚拟化和排障入口。
- [人物点赞与热度统计 V1 规格](./docs/applause-counter-spec.md)：applause 与 Gallery 热度能力的产品和跨栈事实源。
- [人物点赞 V1 运维与本地验证](./docs/applause-counter-operations.md)：环境变量、Redis provider、WAF、Preview 和发布验证。

`docs/superpowers/specs` 下的 dated 文件是当时的设计决策记录；维护当前 Gallery 排序时应先阅读上面的当前态文档，不要直接照搬历史 Vite、`public/data.json` 或旧默认排序模型。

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

`pnpm build` 首先运行 `validate:runtime-env`，随后依次执行 agent-friendly 配置、Redis Lua、Catalog 数据、widget/script 与 Next.js build 校验。缺少或非法配置会在生成可部署产物前失败；错误只报告配置类别和变量名，不回显值。

普通 `pnpm build` 只校验 Redis 配置，不连接或写入 Redis。Vercel Preview 与 Production 统一运行 `pnpm build:deploy`：先通过 UUID namespace 隔离的 `pnpm test:redis:provider`，再执行普通 build。`test`、`typecheck`、`lint`、独立 `build:data` 和 `build:script` 不要求 production secret。

本地开发仍可使用 `.env.development.local` 配合 `vercel dev`。完整本地 build 使用 Next.js production env 文件语义；不要假定 development-only env 文件会被 `pnpm build` 自动读取，也不要提交任何真实 `.env*` 值。

模块化单体迁移期间，使用以下命令执行机器可读护栏：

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

下面的流程统一用 `5.3` / `v53` 举例。如果只是修补已有版本，把文中的 `v53` 换成目标版本，并跳过不需要新增 key 的步骤即可。

## 新版本接入流程

1. 放入原始数据文件。

   ```bash
   data/《道渊》5.3版本.json
   ```

   原始 JSON 是事实来源，不要为了图片 CDN、缩略图、术语摘要或生成字段去改它。人物例外修正继续放在 `data/character-overrides.json`，并优先使用窄范围、按角色名的修正。

2. 注册版本 key。

   更新 `src/config/versions.ts`：

   - 在 `CONCRETE_VERSION_KEYS` 加入 `v53`。
   - 在 `VERSION_SELECTOR_ORDER` 中放入展示顺序，通常新版本排第一。
   - 在 `VERSION_LABELS` 加入 `v53: '5.3'`。
   - 如果新版本要成为默认版本，更新 `LATEST_CONCRETE_VERSION`。
   - 如果不打算立刻把它设为默认版本，就不要改 `LATEST_CONCRETE_VERSION`。这会直接影响根路由默认版本，以及 `/scripts/*/term-index/latest.json` 指向的默认数据版本。
   - 不要随手改 `LEGACY_SHARE_VERSION_KEY`；它是旧分享 payload 缺版本时的兼容 fallback，只有产品明确决定迁移旧分享语义时才改。

3. 维护显式版本映射和固定对象形状。

   更新 `scripts/build-data.ts`：

   - 在 `sourceJsonPaths` 加入 `v53: path.join(root, 'data/《道渊》5.3版本.json')`。
   - 在 `imageMapsForVersion()` 加入 `v53` 分支，确保每个版本只消费自己的图片表。
   - 如果新版本沿用 `v52+` 的女立绘能力，保持它排在 `v52` 之后，`supportsPortraitVariantsForVersion()` 会自动继续消费 `charPortraitsFemale`。

   更新 `scripts/sync-r2-images.ts`：

   - 在 `sourcePathForVersion()` 加入 `v53: '《道渊》5.3版本.json'`。

   如果 TypeScript 或测试提示缺少 `v53`，优先 grep 固定版本对象形状并同步补齐，尤其注意：

   - `src/domain/character.ts` 这类手写 `v49/v50/v51/v52` 键的类型。
   - `scripts/*.test.ts` 里的版本枚举断言和 fixture。

4. 先 dry-run R2 图片同步。

   ```bash
   pnpm sync:images:r2 --versions v53 --dry-run
   ```

   dry-run 会下载源图并生成 `portrait` / `thumb` / `og` 输出，但不会上传 R2，也不会写 `data/image-assets.json`。如果怀疑远端图片 URL 没变但内容变了，增加内容校验：

   ```bash
   pnpm sync:images:r2 --versions v53 --dry-run --verify-content
   ```

5. 上传 R2 图片并更新 manifest。

   dry-run 成功后再执行真实上传：

   ```bash
   pnpm sync:images:r2 --versions v53
   ```

   这一步会上传到 `daoyuan` R2 bucket，并写入 `data/image-assets.json`。公开 URL 使用 `https://cdn.daoyuan.mayuworld.com`。

   R2 key 格式固定为：

   ```text
   characters/images/{name}.{variant}.{hash}.{ext}
   ```

   例如：

   ```text
   characters/images/苏千媚.portrait.a13f9c.webp
   characters/images/苏千媚.thumb.91b72d.webp
   characters/images/苏千媚.og.4f21aa.jpg
   ```

   其中：

   - `portrait` 是完整大图，使用无损 WebP，保留原始宽高，不降采样。
   - `thumb` 是画廊卡片预览图，按当前卡片 2:3、居中 `cover` 规则预裁剪。
   - `og` 是分享 / OG 使用的 JPEG 变体。

   如果源 URL 没变但需要重编码或重新上传，使用：

   ```bash
   pnpm sync:images:r2 --versions v53 --force
   ```

6. 生成数据集。

   ```bash
   pnpm build:data
   ```

   生成结果应只落在 `src/gen/datasets`。不要恢复 `public/data`，不要引入客户端 dataset loader 或 `/api/datasets` 兼容层。

   `build:data` 会把 `data/image-assets.json` 中的 R2 结果写入角色数据：

   - `character.image`：完整 `portrait` URL。
   - `character.imageSize`：完整图宽高。
   - `character.imageThumb`：画廊 `thumb` URL。
   - `character.imageThumbSize`：缩略图宽高。
   - `character.imageOg`：OG 图 URL。
   - `character.imageOgSize`：OG 图宽高。

   画廊卡片使用 `imageThumb ?? image`，详情页、modal、分享和 OG 继续使用完整 `image` / `imageOg`。

7. 生成并维护术语摘要文件。

   `pnpm build:script` 和 `pnpm build` 严格依赖 `data/term-summaries/<version>.json`。维护 `v53` 时，至少要准备：

   ```bash
   data/term-summaries/v53.json
   ```

   常见做法有两种：

   - 本地基线快照：

     ```bash
     pnpm generate:term-summaries --version v53 --no-llm
     ```

     这会把当前 `buildTermIndex()` 的摘要快照写成 baseline 文件，适合初始化、人工 review 或临时本地联调。

   - 正式可发布摘要：

     ```bash
     pnpm generate:term-summaries --version v53
     ```

     这需要 `.env` 里准备 `DAOYUAN_OPENAI_API_KEY`、`DAOYUAN_OPENAI_BASE_URL`、`DAOYUAN_OPENAI_MODEL`。生成器会优先复用其它版本中 `sourceHash` 未变化的摘要，只补真正新增或变化的记录。

   维护要点：

   - `data/term-summaries/v53.json` 是版本控制中的输入文件，不是临时缓存。
   - 可以人工编辑；优秀条目可以标记为 `locked: true`。
   - `--ignore-existing-summaries` 只在你明确要重跑而不复用旧摘要时使用。
   - baseline 摘要默认不允许进入正式 `build:script` / 发布链路；`pnpm build:script --allow-baseline-term-summaries` 只用于临时本地验证，不是 release-safe 流程。

8. 构建 script / widget 资产。

   如果当前已经准备好了正式可发布摘要，运行：

   ```bash
   pnpm build:script
   ```

   如果当前只是 baseline 本地联调，还没有正式摘要，可以临时运行：

   ```bash
   pnpm build:script --allow-baseline-term-summaries
   ```

   这一步会生成：

   - `public/scripts/prod/latest/term-index/v53.json`
   - `public/scripts/prod/latest/term-index/latest.json`（仅当 `v53` 已成为 `DEFAULT_VERSION_KEY` / 默认版本时会切到它）
   - `public/scripts/prod/latest/daoyuan-term-widget*.js`
   - `public/scripts/prod/latest/manifest.json`

   注意：

   - `public/scripts/*/latest/` 是构建产物，默认被 `.gitignore` 忽略，不要当成源码提交。
   - `pnpm build` 会先严格校验 runtime 配置，再执行 `pnpm build:data && pnpm build:script && next build`；所以缺少部署配置或 `build:script` 失败时，站点构建都会失败。

   如果这次新版本还需要对外更新 Tavern widget / CDN 脚本，再执行远端发布：

   ```bash
   pnpm release:script:preview --app-origin https://<your-preview>.vercel.app
   pnpm release:script:prod
   ```

   其中 preview 发布必须显式传 `--app-origin`，否则 term-index 中的 `href` / `embedHref` 会指向错误的站点 origin。

9. 验证。

   维护 `v53` 时，至少跑下面这些命令：

   ```bash
   pnpm build:data
   pnpm test --runInBand
   pnpm typecheck
   pnpm lint
   ```

   然后根据当前摘要状态补一条构建验证：

   - 只有 baseline 摘要时，本地临时验证：

     ```bash
     pnpm build:script --allow-baseline-term-summaries
     ```

   - 正式可发布状态：

     ```bash
     pnpm build:script
     ```

   正式发布前建议再跑：

   ```bash
   pnpm build:script
   pnpm build
   ```

   重点检查：

   - `pnpm build:data` 输出里，新版本的 `missing image` 和 `missing image size` 是否为 `none`。
   - `pnpm build:script` 是否报 `missing term summary`、`stale term summary` 或 `baseline term summary rejected`。
   - 没有 `public/data` 产物回流。
   - 没有误把 `public/scripts/*/latest` 当源码加入提交。

10. 提交和部署。

   维护 `v53` 时，通常需要提交：

   - `data/《道渊》5.3版本.json`
   - `data/image-assets.json`
   - `data/term-summaries/v53.json`
   - `src/config/versions.ts`
   - `scripts/build-data.ts`
   - `scripts/sync-r2-images.ts`
   - 其它被新版本 key 触发的类型 / 测试更新
   - `src/gen/datasets/**`

   `dev` 分支对应 Vercel Preview，`main` 分支对应 Vercel Production。日常新版本先推 `dev` 看 preview，确认后再合入或推向 `main` 发布生产。外部 widget script 如果也要同步上线，先做 preview channel，再做 prod channel。

## 常用命令

```bash
pnpm sync:images:r2 --versions v53 --dry-run
pnpm sync:images:r2 --versions v53 --dry-run --verify-content
pnpm sync:images:r2 --versions v53
pnpm sync:images:r2 --versions v53 --force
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
