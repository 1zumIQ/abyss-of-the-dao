# 模块化单体迁移记录

> 状态：已完成并归档
>
> 稳定架构：[`project-structure.md`](../../architecture/project-structure.md)
>
> 决策记录：[`../../decisions/2026-07-15-modular-monolith.md`](../../decisions/2026-07-15-modular-monolith.md)
>
> 约束：行为保持型重构，不包含产品、视觉、协议或存储语义变更。

本文保留模块化单体迁移的实施顺序、检查点和验收历史。当前目录、模块职责、依赖矩阵及长期 Redis 规则以稳定架构为准，不在这里重复维护。

## 1. 执行方式

一次执行只完成一个里程碑。接手者先查看当前 diff、已完成检查和失败点，再继续现有实现；不得因为换模型或换会话从头重做。

### 快速循环

完成一个内聚改动后只执行：

- 与改动直接相关的 Jest 测试。
- 对改动目录执行 ESLint；全量 `pnpm lint` 留到里程碑出口。
- Lua、生成器或 Widget build 发生变化时，按需执行对应的单项校验；后续 `pnpm build` 已覆盖的命令不重复执行。
- `git diff --check`。

不要在每个文件移动、import 修正或测试拆分后运行全量 Jest、Next build、provider test、架构基线和浏览器 E2E。

### 验证档位

每个里程碑只组合以下必要档位：

| 档位 | 命令/范围 | 使用时机 |
| --- | --- | --- |
| Core | `pnpm typecheck` → `pnpm lint` → `pnpm validate:module-boundaries` | 每个里程碑出口 |
| Artifact | `pnpm build` → `pnpm validate:architecture-baselines` | 生成物、route、runtime boundary 或 CSS 改变后 |
| Redis | `pnpm test:redis:provider` | Redis/Repository 改变或部署前 |
| Browser | 复用端口 3000 的 `vercel dev`，只验证本里程碑触及的流程 | 场景、路由、交互或 Widget 改变后 |
| Final | `pnpm test --runInBand` + 所有仍需在最终源码状态更新的档位 + 全量浏览器验收 | 迁移结束一次 |

`pnpm build` 已包含 runtime env、agent-friendly、Redis Lua、Catalog data、Widget assets 和 Next build；同一检查不得在它前后重复执行。只有为了快速失败或定位问题，才先运行其中的单项命令。

若某档位成功后，其相关源码、配置和生成输入均未变化，直接复用结果；发生相关变化后才重跑该档位。失败时先修复失败项，不机械重跑无关命令。

只保留一份简短检查记录：当前源码状态、通过的命令、失败原因和未完成项。不生成重复报告或临时计划文档。

### 迁移纪律

- 每个里程碑结束时必须可合并，不遗留失效 import、重复实现或失败检查。
- 旧路径 re-export shim 只能在当前里程碑内短暂存在，出口前删除。
- URL、API、Redis、Widget 和旧域名兼容层是外部契约，不属于可删除 shim。
- 尚未进入当前里程碑的模块保持原样，不提前搬运或制造占位目录。
- 优先移动完整所有权切片并一次更新消费者，避免“复制、兼容、再删除”的三遍操作。
- 保留现有公开 package script 名；只新增已批准的验证聚合命令。
- 不迁移 Jest、不拆 workspace、不顺便重写算法或视觉样式。

## 2. Milestone 0：完成基线与门禁

> 当前检查点：Milestone 1 已完成并通过出口验证；本轮停止于 Milestone 2 之前。

### 交付

- `validate:runtime-env` 复用模块纯配置 schema，并采用与 Next production build 一致的环境加载语义；只报告缺失/无效变量名，不输出值。
- 普通 `pnpm build` 严格校验 Auth、Applause、Redis 配置，但不写 Redis。
- `pnpm build:deploy` 先执行 `test:redis:provider`，再执行普通 build；Vercel Preview 与 Production 统一使用该命令。
- `validate:module-boundaries` 落地公开入口和 runtime 污染检查骨架。
- `validate:architecture-baselines` 只读比较以下稳定契约；更新必须显式使用 `update:architecture-baselines`：

  ```text
  tests/architecture/baselines/
  ├── routes.json
  ├── public-assets.json
  ├── widget-contract.json
  ├── generated-catalog.json
  ├── redis-scripts.sha256.json
  └── css-contract.json
  ```

- 基线忽略生成时间等允许变化字段，并能重复生成而不制造工作树漂移。
- README 说明完整 build 的环境前置条件和部署门禁。

### 出口验证

运行 env/baseline/boundary/provider targeted tests，然后执行 `Core → Redis → Artifact`。最后执行一次 `git diff --check`。

真实 Redis 测试遵循稳定架构中的 UUID namespace、精确清理和禁止扫描规则；不得因缺少 Redis 环境跳过本里程碑。

### 完成记录（2026-07-15）

- 已落地 runtime env 纯 schema、严格本地/部署 build gate、UUID provider runner、模块边界骨架及六份架构基线；尚未移动业务实现或创建后续模块占位目录。
- Targeted Jest：9 suites、84 tests 通过；真实 Redis provider：21 tests 通过，测试 namespace 已精确清理。
- Core：`pnpm typecheck`、`pnpm lint`、`pnpm validate:module-boundaries` 通过；边界扫描 1481 个生产源码/资源，保留 11 个精确 legacy ratchet。
- Artifact：完整 `pnpm build` 通过，Next.js 生成 11,814 个静态页面；首次六份契约快照通过显式 `update:architecture-baselines` 建立，不代表外部契约变化。
- 可重复性：随后在 `zh_CN.UTF-8` 下由全新临时 Next、Catalog 与 Widget 构建执行只读比较，六份基线一致；随机 distDir、Next 可改写配置和 tracked 生成数据均无残留漂移。
- 允许的实现差异只有护栏本身：Tailwind 排除机器生成的基线目录，避免契约快照反向生成 utility；生产 CSS 语义基线保持一致。完整 build 产生的 `generatedAt` 噪声已恢复。
- 后续项保持在既定里程碑：Milestone 2 随 Platform/Sharing/Embed Grant Repository 落地扩充 provider 聚合；Milestone 4 完整边界 enforcement 时加入 CSS `@import` 图检查。

## 3. Milestone 1：Catalog 基础边界

按以下顺序一次完成基础层，避免重复修改相同消费者：

1. 建立 Version Registry 与独立 Policy，固定旧到新；`published`、`default`、`termIndexLatest` 和 Sharing legacy fallback 保持现值。
2. 将输入调整到 `data/catalog/versions/<version>`，生成物迁至 `src/generated/catalog`，`catalog/data` 只负责 manifest/生成物装载。
3. 迁移 Character、Lore、Fortune、Search 与 path contracts；业务查询回到各自所有者，Character 只保留无派生依赖的展示原语。
4. 迁移 Terms resolution、index、popover 和 browser-safe contract，使后续场景与 Widget 不再依赖旧 `TermPopoverHost`/`term-popover-element`。
5. 建立这些模块的 runtime-specific 公开入口，并启用对应边界规则。

### 出口条件

- 规范化 Catalog 数据、版本顺序、selector、默认跳转、legacy fallback、term-index latest、sitemap、metadata、SSG、canonical path 和查询结果不变。
- staged Registry 条目不会自动公开。
- Foundation 不依赖 Applause、Sharing、Preferences 或任何 surface。
- Web、Markdown 和现有 Widget 的 Terms 消费入口保持绿色。

### 出口验证

运行 version/data/character/lore/fortune/terms targeted tests 和 `pnpm validate:catalog-versions`，然后执行 `Core → Artifact`。最后执行一次 `git diff --check`。

### 完成记录（2026-07-15）

- 已落地独立 Version Registry/Policy、Catalog 输入与生成物新路径、Data server loader，以及 Character、Lore、Fortune、Search、Terms 的完整所有权切片；旧实现、旧生成目录和里程碑内临时 shim 均已删除。
- staged 隔离已通过内存覆盖编译：Registry 加入未发布版本且生成 manifest 完整时，app 与 Node/build 类型链无新增诊断；公开 route、selector、sitemap、Widget 与 Applause projection 继续只消费 Policy。共享图片已有 published usage 时，staged-only 同步只合并 usage，不下载、上传或改写现有 variants。
- 数据可重复性：迁移输入与四个版本共 1,136 个 JSON 逐文件和迁移前内容一致；12 个 `generatedAt` 已固定恢复，只有 generated manifest 的路径和类型入口按新结构改变。
- Targeted Jest：31 suites、249 tests 通过，1 个显式 provider 测试按环境跳过；`pnpm validate:catalog-versions` 通过。Core 全部通过，边界扫描 1,494 个生产源码/资源，legacy ratchet 从 11 个收紧到 8 个。
- Artifact：最终 `pnpm build` 与独立临时 baseline build 均生成 11,814 个静态页面，六份架构基线匹配。唯一显式接受的快照变化是删除 8 条由本里程碑起点之前已移除的旧计划文档所生成、且无消费者的 Tailwind 幽灵 utility；其余 CSS 语义及对外契约不变。
- `git diff --check` 通过；本轮未迁移 Milestone 2 的 Platform、Redis、Auth、Applause 或 Sharing 所有权边界。

## 4. Milestone 2：Redis、Auth、Applause 与 Sharing

这些改动共享 composition root 和 account/storage contract，必须在同一里程碑闭合，避免 Auth 与 Applause 之间出现临时双向适配。

### 实施顺序

1. 建立 `platform/redis` 的完整 `RedisStore`、窄能力接口和唯一 Upstash adapter，保持 `SET NX EX/PX`、`GETDEL`、单次 `HMGET`、`EVALSHA`/`NOSCRIPT`、deadline 和 retry 语义。
2. 为 Applause、Sharing、Embed Grant 建立业务 Repository，只注入所需能力；业务 keyspace、TTL、payload schema、兼容解析和 Lua 留在业务模块。
3. Auth 暴露 server-only principal；Applause 读取自己的 `APPLAUSE_IP_HMAC_SECRET` 并派生 account identifier。Auth 不再读取 applause secret 或导入 Catalog。
4. 一次内聚 Applause 的 domain/application/protocol/client/server/UI/embed/widget contract，以及 Sharing 的完整能力；API route 和 server action 仅保留交付适配。
5. 将 Applause 静态输入归入 `data/catalog/applause`，构建脚本归入 `scripts/catalog/applause`，WAF/Redis migration 归入 `scripts/operations/applause`。

### 出口条件

- API body/status/headers、Auth cookie/OAuth/session/embed grant、Redis key/TTL/Lua、quota、ranking、share URL/OG 和 iframe protocol 不变。
- Auth 无 Catalog 反向依赖，browser contract 不包含 Discord subject。
- Lua 渲染字节一致，真实 provider contract 全部通过并完成 namespace 清理。

### 出口验证

运行 auth/applause/sharing/redis targeted tests，然后执行 `Core → Redis → Artifact`。最后执行一次 `git diff --check`。`pnpm build` 已校验 Redis Lua，不再额外重复运行同一校验。

### 完成记录（2026-07-15）

- 已建立 `platform/http` 与 `platform/redis` 公开入口、窄能力接口和唯一 Upstash adapter；Auth、Applause、Sharing 分别拥有自己的 Repository port、Redis adapter、keyspace、TTL、兼容解析与业务 Lua，application 不感知 provider。
- Auth 已按 contracts/config/session/Discord OAuth/embed session/client/UI/server facade 拆分，只向服务端暴露 principal；Applause 在自己的 server composition 中读取 HMAC 配置并派生 account identifier。Auth 无 Catalog 依赖，browser session contract 不包含 Discord subject。
- Applause 已内聚 domain/application/protocol/client/server/UI/embed/build，Sharing 已内聚 domain/client/UI/server/modal-opening；Next route、server action 与根布局只保留交付和 composition。Widget runtime 留待 Milestone 3，但只消费 Applause 公开 protocol；发布版本策略由 composition 注入，protocol v2 的有效契约基线保持不变。
- Applause 永久 registry 已迁入 `data/catalog/applause`，构建、运维和验证脚本分别归入 `scripts/catalog/applause`、`scripts/operations/applause` 与 `scripts/verification`；公开 pnpm command、Lua 渲染字节及公开 registry 输出保持不变。
- Targeted Jest：62 suites、515 tests 通过；真实 Redis provider：Platform、Auth Embed Grant、Applause、Sharing 共 4 suites、30 tests 通过，测试 UUID namespace 已清理。Core 全部通过，边界扫描 1,532 个生产源码/资源，保留 8 个精确 legacy ratchet。
- Artifact：完整 `pnpm build` 与独立临时 baseline build 均生成 11,814 个静态页面，六份架构基线匹配且未更新快照；12 个构建产生的 `generatedAt` 噪声已恢复。
- 浏览器验收通过 Gallery、Auth 设置、Standalone 分享弹窗与 Applause embed；无 error overlay、page error 或 console error。匿名 Auth session 为 `200/private, no-store` 且不含 subject，quota 保持 `401/no-store`，weekly rankings 保持 `200/public, max-age=0, must-revalidate`；未执行 Redis 写操作。
- `git diff --check` 通过；本轮停在 Milestone 2 出口，尚未迁移 Milestone 3 的场景与 Widget runtime 所有权。

## 5. Milestone 3：场景与 Widget 交付

### 场景层

- `character-detail` 只组合 canonical standalone 人物详情。
- `modal` 统一拥有 Character/Lore modal 的渲染、history、focus、gesture、loading 和 route session；`modal/embed` 复用 Modal，不经过 Character Detail。
- Gallery、Changelog 和 Sharing 只保留 modal-opening adapter。
- 迁移 Gallery、Preferences、Changelog、Publishing UI 和共享 route implementation；Next parallel/intercepted route 文件仍留在 `src/app`，不得 route-to-route import。

### Widget

- 迁移 Terms 与 Applause Widget entrypoint/runtime，但保留独立 tsconfig、bundle、manifest、CDN 路径和协议。
- 通用 parent-window/module injection 使用 `platform/embedded`。
- SillyTavern bridge 留在 Terms；Applause Widget 不依赖 Terms-owned helper。

场景和 Widget 共享 Terms/Applause 的最终入口，因此合并验证，但按“场景层 → Widget”顺序实施。

### 出口条件

- Standalone、Gallery、Changelog、Share、Character/Lore Modal 与 Embed 的 URL、返回目标、history、focus、gesture、prefetch 和响应式结果不变。
- Character foundation、Character Detail 与 Modal 之间没有反向依赖。
- Widget global API、自定义元素、bundle/manifest/CDN 文件名、protocol v2 及 SillyTavern/JS-Slash-Runner 适配不变。
- 已迁移范围不再使用旧 `components`、`domain`、`navigation` 或顶层 `widget` 路径。

### 出口验证

运行 scene/modal/widget targeted tests，然后执行 `Core → Artifact → Browser`。Browser 只 smoke test Gallery、standalone detail、modal、embed 和两个 Widget fixture。最后执行一次 `git diff --check`。

### 完成记录（2026-07-15）

- 场景所有权已按既定边界落地：Gallery、Preferences、Changelog、Character Detail、Modal、Publishing 与 Sharing modal-opening 均通过公开 entry 协作；共享 UI 进入 `shared/ui`，Next parallel/intercepted route 只保留 delivery/composition adapter，8 个 route-to-route legacy ratchet 已清零。
- Modal 统一拥有 Character/Lore renderer、history、focus、gesture、loading、route session 与 embed surface；Gallery、Changelog、Sharing 只注入各自 modal-opening adapter。Standalone Character Detail 保持独立 canonical composition，embed 直接复用 Modal，不经过 Character Detail。
- Terms 与 Applause Widget 已迁入各自 `catalog/*/widget`；通用 accessible parent discovery/module injection 进入 `platform/embedded`，SillyTavern bridge 留在 Terms。Applause 通过通用 predicate 保持 `#chat` surface owner 与跨源 fail-closed 行为，不依赖 Terms helper。
- 新增独立 `tsconfig.widget.json`；Widget 根目录不直接导入 React、Next、Node 或 Markdown TSX，Versioning policy 仅由 `scripts/catalog/*` build composition 注入。六个 bundle、manifest、CDN 文件名、global API、自定义元素、事件、protocol v2 与 JS-Slash-Runner 动态注入契约保持基线一致。
- 历史 streaming perf 比较会按每个 checkout 独立探测 modular/legacy Widget entry，不会用当前工作树路径破坏 `origin/main` 或旧 HEAD 基线。
- Targeted：Scene/App Jest 71 suites、526 tests 通过；Widget/Platform Jest 23 suites、254 tests 通过；Applause nested-surface Playwright 1 test 通过。Widget 独立 TypeScript、build/publish/release/architecture contract 定向验证均通过。
- Core 全部通过；模块边界扫描 1,585 个生产源码/资源，legacy ratchet 为 0。完整 `pnpm build` 生成 11,814 个静态页面，独立临时 Next/Catalog/Widget 构建的六份架构基线全部匹配且未更新快照；12 个构建产生的纯 `generatedAt` 噪声已恢复。
- Browser 验收通过 Gallery、Character Modal 关闭/history、Standalone Character Detail、Lore embed、Terms fixture 与 Applause fixture；全部目标为 200，无 console error、4xx/5xx 或加载失败。Applause 两个元素均进入 `ready`，网络仅有只读 weekly ranking GET，未发送 applause POST 或执行 Redis 写操作。
- 已迁移生产源与当前构建消费者不再使用旧 `components`、`domain`、`navigation` 或顶层 `widget` 路径；仅 streaming perf 为识别未迁移历史 checkout 保留两条 legacy entry 字符串。`git diff --check` 通过。本轮停在 Milestone 3 出口，CSS 所有权拆分、完整 boundary enforcement 与最终验收仍留在 Milestone 4。

## 6. Milestone 4：机械清理与最终验收

### 交付

- 按所有权机械拆分全局 CSS，由 `src/app/globals.css` 严格保持原 import 顺序。
- `css-contract.json` 比较有序 imports 和规范化后的 selector/declaration、media query、layer、keyframe；不进行视觉重设计。
- 整理测试与文档，启用完整 boundary enforcement，删除所有临时 shim 和已证明无入口的旧文件。
- 将本文移至 `docs/archive/architecture/modular-monolith.md`，并在同一变更中更新 README、稳定规范与 ADR 链接。

### 最终验收

最终只执行一次 `Final`：`pnpm test --runInBand`、`pnpm validate:catalog-versions`、`Core → Redis → Artifact` 和 `git diff --check`。`pnpm build` 已包含 Redis Lua、Catalog data 与 Widget assets 校验，不再重复执行它们。若某档位成功后相关输入未再变化，直接引用该结果。

最后在最终源码状态上完成一次浏览器验收：桌面与移动端 Gallery、Standalone Character Detail、Character/Lore Modal、Changelog、Fortune、Share、Auth、Migration、Applause embed、modal embed、term widget 和 daoyuan-applause fixture；检查 console error 及关键请求的 status/header/body。

### 完成记录（2026-07-15）

- 全局 CSS 已按既定所有权机械拆分为 40 个项目 leaf 与 2 个外部 import，`src/app/globals.css` 是唯一生产入口；ordered import 与完整 leaf closure 受架构测试约束。拆分前后的规范化编译结果保持同一 SHA-256：`c71120946e30cc1d3d63d1f54a179d04b91372892131c83a1beba4aef41edf50`，没有视觉语义变更。
- 完整 boundary enforcement 已覆盖生产、Jest、E2E、静态与动态 import、`require`、`require.resolve` 和 Jest loader；模块图扫描 1,628 个生产源码/资源。`src` 顶层仅剩 `app`、`generated`、`modules`、`platform`、`shared`，Next route convention、app composition 与测试私有导入规则均通过可执行 ESLint plugin 和架构测试强制执行。
- TypeScript project references 收敛为根配置及 `next`、`widget`、`scripts`、`test` 四个项目；旧 `tsconfig.app.json`、`tsconfig.node.json`、临时 alias/shim、退役顶层目录和已证明无入口的旧文件均已删除。测试、文档与跨模块 composition 已迁至其最终 owner。
- Final Jest 为 203 suites、1,655 tests 通过，5 suites、31 tests 按既有条件跳过；Catalog version validation、TypeScript、ESLint、模块边界与 Redis provider 全部通过，Redis 为 4 suites、30 tests。Provider 测试清理由并发单键删除收敛为一次精确多键删除并校验所有已知 key 不存在，不改变业务 Redis 语义。
- 完整 `pnpm build` 成功生成 11,814 个静态页面；Next、Catalog、Widget 六份架构基线在最终源码状态上全部匹配。构建产生的 12 个纯 `generatedAt` 时间戳噪声已恢复，唯一获准更新的是反映机械 CSS 拆分的 `css-contract.json` source schema。
- 桌面 1440×900 与移动 390×844 的 Gallery、独立人物详情、Character/Lore Modal、Changelog、Fortune、Share、设置与 Migration 均通过浏览器验收；Lore 目录原生链接保持文档导航，人物 modal 内设定词条保持统一 modal coordinator 软切换。无横向溢出、Next 错误浮层、console/page error、4xx/5xx 或 POST。
- 桌面与移动端 Character/Lore embed、Applause bridge 和 fixture 均通过；fixture 自动安装 281 个术语，两个 applause 元素均为 `ready/closed` 并复用单一 runtime/iframe。全程未点赞、未认证、未发生 applause POST；匿名 embed fallback 的 3 次自动清理 DELETE 均返回 204。
- 匿名 session、quota、weekly/all-time ranking、Applause embed、fixture 与发布 manifest 的 status、cache/header/body 契约均通过无副作用检查；会话响应未暴露用户标识。迁移计划已归档，稳定架构规范与 ADR 链接已更新为长期事实源。

## 7. 完成定义

- 五个里程碑出口条件全部满足，且没有未解释的行为基线变化。
- 目标目录、依赖矩阵和 runtime entry 落地。
- 没有跨里程碑 shim、route-to-route import、重复实现或边界例外。
- 完整测试、build、架构基线、Redis provider 和浏览器验证均对最终源码状态有效。
- 迁移计划已归档，稳定架构规范成为唯一长期入口。
