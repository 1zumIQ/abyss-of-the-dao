---
feature: workshop-vinext-browser-entry-trimming
status: delivered
updated: 2026-08-19
branch: preview-cf
commits: 5d63f5533a0599d7cd8a3b4f834ba5b737c7c5a1..10c6602c8
---

# Workshop Vinext Browser Entry Trimming

> 后续修订（2026-09-06）：本文记录 beta5 的首次裁剪交付。beta9 的乐观导航开始读取
> route 参数名与 layout 身份元数据，[升级规格](./vinext-beta9-upgrade.md) 接替下文
> [S2.2] 的当前字段选择；原始交付与验证记录保留。

## Report

### Delivered

- Workshop browser instrumentation 只保留 exact enable gate；Sentry 初始化、Zod DSN 解码与隐私
  清洗迁入 enabled-only 动态 chunk。Vite 构建边界递归扫描 browser entry 的静态 import
  closure，禁止 Sentry、Zod 或 observability 实现重新污染首屏。
- Vinext patch 生成 5-map browser route manifest，并将每条 route 投影为 7 个运行时字段；
  navigation runtime 的类型与 validator 同步收敛，注册 functions 后继续保留 manifest 与 RSC
  bootstrap。patch capability schema 升为 v5。
- Cloudflare browser entry 从 529,142 B 降至 189,371 B（-64.2%），gzip 41,137 B，
  Brotli 34,936 B；159,328 B observability bootstrap 只出现在 `dynamicImports`，不在静态
  `imports`。

### Verification

- Focused：Workshop observability 与 static-closure 4 tests；Wiki Vinext projection/runtime 与
  patch contract 6 tests；verification 82 tests，全部通过。
- Workshop、Wiki、verification typecheck，changed-scope lint，3,403 个 production source 的
  module-boundary validation，以及 Workshop Cloudflare build 全部通过。
- 首次 implementation commit 的 affected hook 42/42 tasks 全部通过。review 修复后的第二次
  hook 在 39/42 tasks 后被未改动 Wiki modal 测试的 deferred React `act(...)` warning 中止；
  该文件随即单独重跑 29/29 通过。此次边界未通过修改无关测试规避。
- 独立 reviewer 首轮发现并阻止了 manifest validator 契约断裂；修复后两轮 fresh review 关闭
  runtime、static closure 与 route value 类型问题。最终三轴均 pass，critical=no。

### Journey Log

1. 先用 module-aware build guard 在旧静态 Sentry 链上复现失败，再拆 enabled-only loader。
2. 初版测试直接修改 `NEXT_PUBLIC_*` 失败，因为 Vite 在 transform 时内联；改测显式 loader
   contract，避免把构建器实现细节当运行时环境。
3. 直接修改 pnpm 硬链接安装副本污染了本地 patch cache；恢复后改用 `pnpm patch` 从发布包
   重建补丁，并以干净安装验证补丁源。
4. reviewer 发现生成器已裁剪但 navigation runtime validator 仍要求 12 maps；原子收敛类型、
   validator 与真实注册行为测试后关闭 critical。
5. static bundle guard 从单 chunk 检查升级为递归静态 closure；动态 chunk 明确保留在边界外。

## [S1] Problem

Workshop 的 Vinext App Router browser entry 在 Cloudflare 构建后超过 Vite 的 500 kB
chunk warning 阈值。当前真实产物约 529 kB，主要由两个与首屏水合无关的依赖链造成：

1. `instrumentation-client.ts` 静态导入可选的 `@sentry/nextjs`、隐私清洗器及其 Zod
   schema；即使浏览器 Sentry 未启用，这些模块仍进入必加载入口。
2. Vinext 将完整服务端 `RouteManifest` 序列化给浏览器，包括浏览器导航运行时不读取的
   route-handler、page、layout、template、slot、default 和 boundary 索引，以及每条 route
   上仅供服务端使用的字段。

提高 warning 阈值、把静态依赖移动到 manual chunk，或删除导航所需 route graph 都不会解决
首次下载与解析成本。

## [S2] Design

### [S2.1] Enabled-only browser observability

根级 `instrumentation-client.ts` 只拥有严格的公开 enable gate 和一个不阻塞 hydration 的
动态 import。仅当 `NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED === "true"` 时，才加载
Workshop browser observability bootstrap；关闭或缺失时不请求 Sentry、privacy sanitizer
或 Zod chunk。

bootstrap 通过 observability 的公开入口复用现有 Zod DSN 解码与隐私清洗，并直接拥有 Sentry
初始化。它继续保留默认 integration 禁用、安全 integration 白名单、PII 清洗和 fail-open
错误边界。动态模块加载或初始化失败不得阻止 hydration。

该优化有意把可选观测初始化移出 hydration 前的同步关键路径；开启观测时允许在动态模块完成
前存在一个短暂的未观测窗口。不增加事件缓冲、重试器或第二套 observability contract。

### [S2.2] Browser-owned Vinext route manifest

现有 `vinext@1.0.0-beta.5` 仓库 patch 将为 browser entry 生成专用 route manifest，而不把
服务端 manifest 原样序列化。浏览器 manifest 只保留当前 navigation、optimistic routing、
parallel slot、interception 和 root-boundary 运行时真实读取的图：

- `routes`
- `slotBindings`
- `interceptions`
- `interceptionsBySlotId`
- `rootBoundaries`

每条 browser route 只保留 `id`、`patternParts`、`isDynamic`、`rootBoundaryId`、`pageId`、
`layoutIds` 和 `slotIds`。服务端的 `pages`、`routeHandlers`、`layouts`、`templates`、`slots`、
`defaults`、`boundaries` map，以及 route 上的 `pattern`、`paramNames`、`rootParamNames`、
`routeHandlerId`、`templateIds` 不进入浏览器代码。

输入端继续接受现有完整 `RouteManifest`，服务端 route graph、URL、prefetch、parallel route、
intercepted route 和缓存行为不变。patch capability manifest 增加该能力，安装后校验必须拒绝
缺失 projection 的 Vinext 包。browser navigation runtime 的类型和运行时 validator 与该投影
原子收敛；注册投影后继续注册 navigation functions 不得替换 runtime，也不得丢失 manifest 或
已有 RSC bootstrap。

### [S2.3] Build ownership and verification

Workshop Vite 的现有 module-aware bundle boundary 将扩展到 App Router browser entry：
入口的静态模块闭包不得包含 Sentry packages、Zod 或 Workshop browser observability 实现；
它们可以存在于 enabled-only 动态 chunk。违规时构建失败并报告入口与污染模块。

行为测试覆盖 disabled 不加载、enabled 加载且初始化、加载/初始化失败不产生未处理拒绝；Vinext
生成器测试证明 browser-needed route、slot、interception 和 root-boundary 数据保留，同时
服务端-only sentinel 不出现在生成入口。最终 Cloudflare 构建必须不再产生超过 500 kB 的
browser entry，并通过 artifact manifest 证明 observability chunk 不属于入口静态 imports。

## [S3] Out of Scope

- 不改变 Sentry 事件 schema、隐私策略、服务端或 Worker observability。
- 不引入早期错误缓冲、第三方 loader、通用 lazy-service 框架或 manual chunk 策略。
- 不删除或弱化 Vinext optimistic navigation、parallel slot、interception、prefetch 或
  root-boundary 语义。
- 不升级 Vinext、Next.js、Vite、Sentry 或 Zod，不提高 chunk warning 阈值。
- 不部署、发布、push、运行数据库/R2/Registry 写操作。

## Tasks

- [x] T1: 建立 browser observability 动态所有权边界并先证明现有入口污染 — acceptance:
  disabled build/test 不加载 bootstrap，enabled path 复用现有安全配置，构建边界在静态污染时
  失败关闭 (covers: S2.1, S2.3)
- [x] T2: 将 Vinext route manifest 投影为 browser-owned contract — acceptance: 生成入口保留
  navigation 所需图和 route 字段，排除所有声明的服务端-only sentinel，patch capability 校验
  接受新能力并拒绝旧能力集 (covers: S2.2, S2.3)
- [x] T3: 验证行为、类型、边界和最终交付物 — acceptance: focused tests、Workshop typecheck、
  changed-scope lint、Vinext patch verification、module-boundary validation 与 Workshop Cloudflare
  build 通过；最终 browser entry 小于 500 kB 且静态闭包不含 optional observability 依赖
  (covers: S2.1, S2.2, S2.3; depends: T1, T2)
