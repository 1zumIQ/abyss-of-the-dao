# ADR：迁移到 Vitest 并验证 Vercel Workflow

> 状态：Accepted
>
> 日期：2026-07-19
>
> 后续修订：本 ADR “不新增 GitHub Actions/远程阻塞门禁”的范围限制已由
> [`2026-07-27-secretless-ci-quality-gate.md`](./2026-07-27-secretless-ci-quality-gate.md)
> 取代；Vitest、Workflow Local World、测试分层与 provider test 边界保持有效
>
> 稳定规范：[`../architecture/project-structure.md`](../architecture/project-structure.md)
>
> 取代：[`2026-07-16-monorepo-turborepo-multi-zone.md`](./2026-07-16-monorepo-turborepo-multi-zone.md) 第 13 节中“测试框架保持 Jest”的决策；其余 monorepo、Multi-Zone、任务与部署决策不变

## Context

仓库的 unit/integration tests 当前分散在 Wiki、Workshop、Scripts、共享 packages 与 architecture tooling 中，由八份 Jest 配置执行。迁移前基线为 462 个 suites、3,608 个 tests，其中 3,574 passed、34 skipped，且没有 snapshot。现有测试仍依赖 `next/jest`、`--experimental-vm-modules`、Jest globals 与多份环境适配；Wiki 和 Catalog Data 的完整测试还会报告 worker 被强制退出，说明 timer、handle 或 DOM teardown 需要在迁移时显式收敛。

Workshop 的 publication release 已使用 Vercel Workflow DevKit：workflow function 声明 `use workflow`，六个 step functions 声明 `use step`。现有 unit tests 通过 mock Workflow runtime 或 step module 验证编排分支，architecture tests 则检查生成路由与配置边界；它们没有实际经过 WDK 编译、Local World、step metadata、自动 retry 与 durable serialization，不能替代 Workflow runtime integration tests。

本次决策需要同时避免两个错误方向：不能把普通项目测试改造成 Workflow，也不能只把 Jest API 机械替换为另一组 globals 而保留原有隐式环境和清理问题。

## Decision

### 1. Unit/integration tests 迁移到 Vitest

Wiki、Workshop、Scripts、Auth、Catalog、Catalog Data、Schema 与 Architecture 的普通 unit/integration tests 全部迁移到 Vitest。每个现有测试 workspace 保留自己的 `vitest.config.ts` 和 `test` script，由 Turborepo 按 workspace graph、affected 集合与缓存边界调度；不创建耦合整个仓库的根级 Vitest Project。

迁移分支允许按 workspace 短暂并存 Jest 与 Vitest，以便逐组对照。最终状态不得保留 Jest runner、Jest globals、`next/jest`、Jest environment、Jest config/setup 或 `--experimental-vm-modules`。

Vitest unit configs 只收集 `*.test.ts` 与 `*.test.tsx`，不吸收 Playwright 的 `*.spec.ts`。现有 Playwright 测试目录和命令保持独立。

### 2. 测试配置保持 workspace 所有权

`@daoyuan/config` 只提供可复用的 Vitest setup 与无业务含义的测试基础设施；每个 app/package 自己拥有 environment、alias、include、pool 和 Workflow plugin 等组合配置。

统一约束如下：

- `globals: false`；测试显式从 `vitest` 导入 API，mock 类型使用 Vitest 类型。
- DOM matcher 使用 `@testing-library/jest-dom/vitest`，并显式执行 Testing Library cleanup。
- Wiki、Scripts 与 Catalog 默认使用 jsdom；Workshop 默认使用 node，只有 DOM 文件按文件切换 jsdom；其余纯逻辑 workspace 使用 node。
- TypeScript production config 排除测试的 workspace 继续通过 `tsconfig.test.json` 进行语义检查；测试执行不能替代 typecheck。
- 路径优先由 TypeScript aliases 驱动；静态资源 query 和测试专用 alias 才在 Vitest config 中显式补充。
- `server-only` 通过测试配置内的 marker stub 处理，不改变生产 resolution conditions，也不在生产代码中增加测试分支。
- globals、env、timer 与 module state 使用 Vitest 原生 stub/reset 能力；不继续维护与 runner 重复的手写 environment helper。

`@testing-library/jest-dom` 的包名虽然保留 `jest`，其 `/vitest` 入口是 Vitest 的 matcher adapter，不视为遗留 Jest runner。

### 3. Workflow 使用独立的真实运行时集成测试

Workshop 新增独立 `vitest.workflow.config.ts` 与 `*.workflow.integration.test.ts` 命名空间，使用 `@workflow/vitest` 实际编译 publication workflow 和六个 step functions，并在每个测试隔离的 Local World 中通过 `workflow/api` 的 `start()` 执行和查询 run。

Workflow integration tests：

- 不 mock `workflow`、`workflow/api`、workflow function 或 step module。
- 只 mock `WorkshopPublicationWorkflowStepService` 业务端口，使 WDK 负责 compilation、durable boundary、step metadata、attempt 与 retry。
- 不连接真实 PGlite、Vercel Blob、Redis 或远程 provider；这些 adapter 的现有 integration/provider tests 继续作为普通 Vitest tests。
- 将 Workflow 临时数据和编译产物写入已忽略的隔离临时目录，不写入源码生成路由，也不成为 Turbo output。
- 不为尚未使用的 hooks、sleep、webhook、stream 或 cancel 重复测试 WDK 自身能力。

### 4. Workflow 场景矩阵

集成套件必须覆盖：

1. 成功：按 register attempt、plan objects、publish assets、build artifact、finalize publication 的顺序执行，验证 run identity、generation fence、durable envelope、返回结果和 completed 状态。
2. Terminal claim：register 返回 terminal 后立即结束，后续 step 不执行。
3. 自动重试成功：业务端口首次返回 retryable failure，WDK 使用新的 attempt 重试，随后成功并继续流程。
4. 重试耗尽：初始尝试加配置的三次 retry 后进入 safe failure，执行 record execution failure，停止后续业务 step，run 最终为 failed。
5. 非法 durable input：在第一个业务 step 前由 codec/FatalError 拒绝，业务端口没有调用。

六个 step functions 由整套场景共同覆盖；成功路径只执行五个主流程 steps，record-failure step 由失败路径覆盖。

### 5. 命令、缓存与门禁

Workshop 提供：

```text
test:resolver-wasm        -> Rust Resolver tests
test:unit                 -> Vitest unit/integration config
test:workflow             -> @workflow/vitest Local World config
test:workflow:cloudflare  -> Cloudflare Workers config
test                      -> the four suites above, in order
```

根 `pnpm test`、`pnpm check` 与 `pnpm check:affected` 直接请求同一组真实 Turbo 任务：普通 workspace 的 `test:unit`，以及 Workshop 的 Resolver、unit、Local World Workflow 与 Cloudflare Workers 四个独立任务。affected 门禁只增加 `--affected` 选择范围，不替换任务身份或测试命令，因此完整门禁可复用每个子任务的内容哈希缓存。Workshop 自己的公开 `test` 仍保留顺序聚合语义，根级 `test:workflow` 只负责显式转发 Workshop，便于单独调试。

Local World 测试无外部副作用，可以随 Workshop `test` 使用 Turbo cache。真实 Redis、Blob 或其他 provider tests 继续显式执行且禁止缓存。

本次不新增真实 Vercel Preview/Vercel World canary、GitHub Actions、branch protection 或远程阻塞门禁。未来若需要远程 canary，必须作为独立决策设计凭据、成本、清理、失败归属和非阻塞语义。

### 6. Next.js 与浏览器测试边界

能够 `await` async Server Component 并对已解析 JSX 做断言的测试继续留在 Vitest。依赖 `headers()`、`notFound()`、`redirect()`、parallel/intercepting routes 或真实 navigation history 的测试，优先把纯 resolver/composition 从 route adapter 中提取；只有无法忠实脱离 Next runtime 验证的行为才补充 Playwright。

迁移不得改变 URL、route ownership、modal/history、Auth、cache、DOM/CSS 或其他生产行为，也不得把普通 route、PGlite、Blob 或 publication service tests 移入 Workflow runtime。

### 7. Coverage、稳定性与性能

本次不安装 coverage provider，不设置全局 coverage threshold。覆盖率基线作为迁移后的独立任务评估，避免用未经校准的百分比阻塞 runner 迁移。

迁移必须保留当前 3,574 个 passing tests 的行为，不新增 skip/todo，不静默删除测试；现有 34 个 provider/环境相关 skip 保持原意。迁移后不得再有被强制退出的 worker、开放 handle、未恢复 fake timer、未清理 DOM 或依赖执行顺序的全局状态。

性能在相同机器、禁用 Turbo 命中、一次预热后三次运行取中位数。普通测试中位数不得出现无法解释的约 20% 以上退化；Workflow suite 单独记录耗时，不与原 Jest unit baseline 混算。

## Migration order

1. 记录 Jest 基线，先提交本 ADR 与稳定架构文档。
2. 增加共享 Vitest setup、catalog dependencies、workspace configs 和 scripts。
3. 按 Schema/Auth/Catalog Data/Architecture、Catalog/Scripts、Workshop、Wiki 的顺序迁移普通测试。
4. 迁移 provider runners、timer/module mocks、environment annotations 与 test tsconfigs。
5. Workshop 普通测试稳定后增加 Workflow Local World suite。
6. 删除 Jest 依赖、配置、setup 和只为 `next/jest` 存在的无关 Next devDependency。
7. 执行 workspace focused checks、`pnpm test`、`pnpm check`、`pnpm build`；仅在 route adapter 发生重构时扩展对应 Playwright 验证。

## Consequences

### Positive

- 普通测试与 Vite/ESM 生态统一，不再依赖 Jest VM modules 和 `next/jest` 包装。
- 测试配置继续跟随 workspace 所有权，保留 Turbo affected checks 和缓存价值。
- Publication Workflow 的 compiler、Local World、durable boundary、step retry 与状态第一次由真实运行时覆盖。
- Workflow 测试和业务 adapter/provider 测试分层清晰，失败能归属到编排、业务端口或外部 provider。

### Costs

- 大量 Jest globals、hoisted mocks、fake timers 与类型需要一次性迁移。
- Vitest 和 Jest 的 mock、hook、timer、module isolation 语义不同，不能只做文本替换。
- Workflow integration suite 需要额外编译和隔离 runtime，Workshop 测试耗时会单独增加。

### Guardrails

- 不得把普通 unit/integration tests 包装成 Workflow。
- 不得通过 mock Workflow runtime 声称完成 Workflow integration coverage。
- 不得长期保留 Jest/Vitest 双栈或让 workspace 隐式依赖测试 globals。
- 不得为测试修改 durable schema、retry/failure 语义或生产 service composition。
- 不得让测试运行触发 Vercel deployment、CDN 发布、Blob/Redis 写入或其他外部副作用。
