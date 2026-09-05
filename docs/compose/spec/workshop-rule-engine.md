---
feature: workshop-rule-engine
status: delivered
updated: 2026-09-05
branch: dev-cf
commits: eb25df36c682aab64cc742792d04ffe7db8fcb2c..d8123455a949d23e246561672da6763148e799c2
---

# Workshop 共用规则引擎

## Report

**What was built** — 新增 `@daoyuan/rule-engine/engine`，提供共同的 rule 定义、保留源 rule
身份的 scope binding、版本化有序 ruleset、同步/异步执行、严重级别统计、遇错停止和失败归属。
编辑器、Tavern JSON 导入、作者完整校验及安装产物验证已经使用该核心；旧服务端 registry/types
及重复 entry 判断已移除。服务端仍拥有 Snapshot 冻结、整规则预算、lease 和原 V1 报告。

公共 worldbook/Regex 字段 schema 收敛到 Catalog 窄 leaf，作者 source images 与公开图片外壳
保留各自职责。Tavern inspector 和实际 projector 通过各自 ruleset 使用同一条可安装性 rule，
复用同次目标解析结果。安装原验证链拆成 15 条规则、10 个具体阶段 ruleset，原有 codec、Crypto、
受限 ZIP 和资源 parser 继续作为能力函数；Controller 的会话、CAS、写入顺序和完整读回不变。

各 ruleset 的差异显式登记：编辑器/作者启用角色冒号限制，安装按用户确认不选用，保留存量
签名包安装；导入继续把发布格式问题作为 warning、安装不兼容作为 error。没有变更 shipped
schema、签名、数据库、报告或跨 realm 协议，没有新增 DSL、动态插件、规则依赖图或通用事务框架。

**Verification** —

- PASS `pnpm check`：56/56 tasks（18 cache hits）；Rule Engine 36 tests，Catalog 43 files / 271 tests，Scripts 52 files / 572 tests，Workshop 525 files / 4140 tests，Workflow 9 tests，Cloudflare Workflow 36 tests，verification 10 files / 107 tests；相关 typecheck/lint 全部通过。Wiki 1613 passed / 34 按配置 skipped，Catalog Data 309 passed / 1 provider skipped。
- PASS `pnpm validate:module-boundaries`：3536 production sources。
- PASS `pnpm --filter @daoyuan/verification exec vitest run --config vitest.config.ts tests/workshop-public-initial-graph.test.ts`：19 tests，包含引擎独立于业务/平台、编辑器/导入不带 server/ZIP/transport/Worker 的静态闭包。
- PASS `pnpm build:cloudflare`：5/5 tasks（1 cache hit）。
- PASS `pnpm build:vercel`：5/5 tasks（1 cache hit）。构建后逐项确认并恢复 20 个仅 `generatedAt` 变化的生成文件；未纳入业务变更。
- PASS 最终实现提交的 `pnpm check:affected` pre-commit：42/42 tasks（23 cache hits），源代码再次通过相关静态和业务测试。`git diff eb25df36c682aab64cc742792d04ffe7db8fcb2c..d8123455a949d23e246561672da6763148e799c2 --check` 通过。
- 定向回归另有编辑器/导入 40、作者执行/持久化 86、共享字段/投影 15、真实签名 transport 26，均纳入后续全仓验证；同步嵌套 scope 失败不启动后续输入、整绑定预算/通知、签名安全阶段与历史冒号包兼容都有行为证据。
- PASS 集成后 fresh independent review：对以上固定范围分别检查规格符合性、正确性、代码库一致性和复杂度，无 critical 或 actionable finding。
- 未运行真实 Tavern/browser E2E、远端 provider 测试、push、部署、CDN 发布或远端写入。

**Journey log** —

- 先区分规则定义、输入/定位 binding 与执行阶段，使单 entry 和完整 Snapshot 共用源 rule，避免复制 wrapper 定义或引入万能 Context。
- 同步 scope 必须有明确执行能力，不能先挂起整条异步链再拒绝 Promise；最终用显式同步入口与共同遍历保留失败边界。
- 安装检查按真实信任阶段选取 ruleset，保留 decoder/ZIP 能力和原错误投影；没有把整个 verifier 包成巨型 rule，也没有把 CAS/写入改成规则流水线。
- 依赖变化限定为新 workspace 和消费链接；lockfile 保留原第三方版本及 peer resolution，未夹带升级。

## [S1] Problem

作者完整校验已有有序、版本化的 ruleset，但 rule 类型和执行器绑定服务端 Snapshot；
编辑器、导入、安装检查还通过各自固定调用组织。Tavern 可安装性已有共享投影实现，
各入口仍重复输入解析和定位适配；新增规则也不能通过明确的 ruleset 选择解释覆盖差异。

本次让编辑器、作者完整校验、导入与安装的内容/产物校验使用同一个 rule engine 和一致的
rule/ruleset 组织形式。不同阶段可以选择不同规则与严重级别，同一条业务规则只有一个定义。

## [S2] Design

### [S2.1] Small shared execution core

- 新增 `@daoyuan/rule-engine/engine`，只提供 browser-safe 的 typed rule、binding、ruleset、
  同步/异步有序执行和结果统计。Workshop 作者/编辑器与 Scripts 消费的 Catalog 安装校验
  是真实的跨交付单元消费者。核心不依赖 app、Node、React、数据库或任何业务 DTO。
- Rule 持有稳定 `ruleId`、`ruleVersion`、描述性 `target` 和 `evaluate(input)`，返回 findings。
  Ruleset 持有 `rulesetVersion`、有序注册项和各项 severity。注册检查非空集合、重复 ruleId、
  合法身份与 severity，并冻结定义；不使用字符串查找函数或动态规则注册。
- Binding 保留源 rule 对象，只适配输入与 finding 定位，不重新定义同 ID 的业务规则。
  `scopeRule` 将根输入映射为有序的 `{input, scope}`，再把局部 findings 定位到调用方。
  类型筛选和业务判断仍由 rule 拥有；边界解码与草稿适配由对应领域 owner 负责。
- 同步/异步入口共用绑定执行和结果组织，支持收集全部问题或遇到 error 后停止；异常不能
  被吞成通过。同步入口拒绝 Promise，异步入口保留现有 Promise rule 能力。输出携带规则
  身份、severity 和 findings；引擎统计 error/warning/info，不替业务入口决定是否可提交或写入。
- Binding 与编译注册项显式提供同步执行能力，嵌套 scope 遇到 Promise 后不得继续启动后续
  输入。同步/异步使用同一个作用域遍历与执行流程，不通过 Symbol 或私有函数注册表分发。
- 执行适配仅保留现有实际需要的单规则执行包装、finding 规范化和完成通知。一次绑定的
  全部输入属于同一逻辑规则；服务端预算覆盖整条绑定，完成通知也只触发一次。
- 不增加 DSL、数据库规则表、动态插件、DAG、服务定位器、通用缓存、可变万能 Context、
  规则结果驱动的数据流水线或通用事务引擎。

### [S2.2] Domain rules and explicit selection

- 规则代码留在行为所属域：跨 app 的 Tavern 可安装性由 Catalog 共享域拥有；仅作者阶段
  使用的角色命名、Submission、版本、依赖和私有资源规则保留 Workshop 所有权。
- 编辑器、导入、作者完整校验和安装分别声明 ruleset。严重级别只由注册项选择，业务
  code/message 和规则身份由 rule 定义提供；输入/定位适配不偷偷改变规则判断。
- `character.name` 继续由编辑器/作者 ruleset 启用，安装 ruleset 明确不选用。这是用户确认的
  存量兼容策略，不增加包版本白名单；历史带冒号的签名包继续通过原安装检查。
- Tavern 安装能力的 inspector 与实际 projector 使用同一 rule 及同一投影结果，不能复制
  能力矩阵。关键词/trimStrings 限制、不可表达的 vectorized/secondary 组合和完整目标 schema
  继续由现有 owner 判断，保留现有六种 finding code/message/path。
- 将作者和 DYM 重复的 worldbook/Regex 公共字段 schema 收敛为窄共享 leaf，保留已发布
  接受集合及作者现有精确错误定位。作者 `{assetId,...}` 图片外壳与公开图片 URL 外壳不同，
  继续各自拥有；不把宽 DYM/归档验证依赖引入编辑器。

### [S2.3] Editor, import and author execution

- 编辑器同步运行 entry ruleset，原有 touched、pointer→field、中文字段提示和去重由 UI
  adapter 保留。草稿数字字符串、空字段和未绑定图片仍可暂存；真正越界仍提示。
- 名称规则独立于严格条目解析执行，其他字段处于临时草稿状态时不能漏报冒号。当前严格
  内容不合法时跳过 Tavern 投影诊断，由字段问题负责；不增加异步 editor store 或请求。
- Tavern JSON 导入使用同一规则组织与安装能力 rule，保留发布格式问题为 warning、真正
  安装不兼容为 error 的既有语义及源 JSON 路径映射。
- 作者八条既有规则迁入共同的定义/注册接口，删除旧 server-only registry/types 实现。
  服务端 runner 只保留 detached Snapshot 冻结、5 秒单规则预算、aggregate deadline、逐规则
  lease 通知、现有失败分类和 V1 report adapter；规则顺序及每规则 finding 排序保持不变。
- Snapshot、ExecutionReport、HTTP/Workflow envelope、数据库和旧报告继续使用既有契约。
  当前语义无变化时保留 rulesetVersion；如果交付中有语义变化，必须显式升级版本并说明。
  metadata-only/status 读取不得因本次重构引入 executable ruleset。

### [S2.4] Installation rulesets and safety stages

- Catalog transport verifier 按明确、具体输入阶段运行 ruleset：Registry 信任、传输集合与字节
  身份、归档/签名、签名内容/文件/资源一致性、计划库存。不得只把旧 verifier 整体包成一个 rule。
- Zod、Crypto、ZIP 和 Markdown/CSS parser 继续作为现有底层能力使用。少数显式阶段负责传递
  已解码产物，不让后续规则从可变 Context 取尚未验证的数据。规则失败立即阻止依赖它的阶段。
- 保留 Registry descriptor 先验证、Index 身份绑定、原字节 protected signature、受限 ZIP 读取、
  文件内容与资源闭包和有序库存检查。验签前的有界归档读取不能变成信任内容或宿主写入。
- 零 artifact 的 preserve/remove 路径仍验证 Registry；source 库存允许有序子集，target 所需
  签名库存必须精确。非 Regex 正文允许 raw HTML、README 禁止 raw HTML 的差异不变。
- 安装异常仍投影到既有 `WorkshopDymodVerificationError` 和已有跨 realm stage/field；
  不把内部 rule findings、原始数据或宿主异常暴露成新的 wire contract。
- Controller 继续拥有角色/session、action epoch、capture、preview token、source/target
  materialization、CAS、写入顺序与最终 readback。规则引擎不持有 Tavern adapter，也不控制写入。

### [S2.5] Verification and complexity review

- 核心行为测试覆盖注册有效性、同一 rule 的不同 ruleset severity、同步/异步执行、scope
  定位、顺序、error 停止、异常不放行，以及整绑定预算/完成通知边界。
- 保留并扩展真实业务回归：编辑器临时字段、完整作者报告/进度/失败、导入差异、Tavern
  projector 历史契约、真实签名包、零 artifact/source 子集/target 精确库存、Controller 写前拒绝
  与写后读回。用规则元数据/绑定关系与真实结果证明复用，不用源码字符串断言。
- 运行受影响定向检查、全仓 `pnpm check`、`pnpm build:cloudflare`、`pnpm build:vercel`、
  module boundaries 与相关静态依赖图检查，确认 editor/status 闭包未引入 server/ZIP/Worker。
- 全部验证退出后由 fresh reviewer 分别检查规格、正确性、代码库一致性和复杂度，特别检查
  是否只是增加包装层、是否残留平行执行器/重复判断，以及安全阶段是否被错误泛化。

## [S3] Out of Scope

- 不建设可远程编辑的规则平台，不引入业务表达式解释器、依赖图调度器或数据库迁移。
- 不更改 shipped schema、签名、历史 reader、Tavern durable state、public URL 或安装事务协议。
- 不 push、部署、发布 Scripts CDN，或写入 Preview/Production、Registry、R2、Neon、Tavern。

## Tasks

- [x] T1: 建立共同规则核心与行为回归 — acceptance: typed rule/binding/ruleset 支持同步与异步，
  规则身份、顺序、severity、停止策略和失败边界由同一实现拥有 (covers: S2.1, S2.5)
- [x] T2: 收敛共享内容 schema 与 Tavern rule — acceptance: 公共字段只定义一次，作者图片外壳
  保留；检查与投影仍得到相同 target/findings，历史契约不变 (covers: S2.2; depends: T1)
- [x] T3: 迁移编辑器、导入和作者完整校验 — acceptance: 各 ruleset 显式选用规则，名称规则和
  Tavern rule 无重复定义；旧 server registry/types 删除，报告与草稿行为保持 (covers: S2.2, S2.3; depends: T1, T2)
- [x] T4: 迁移安装产物检查为分阶段 ruleset — acceptance: 主要格式/签名/内容/资源/库存检查
  有明确 rule 身份并由共同引擎执行，安全顺序、历史包和异常 contract 保持 (covers: S2.4; depends: T1, T2)
- [x] T5: 完成跨入口验证、构建与独立审查 — acceptance: 新鲜门禁有最终结果，复用与静态闭包
  有证据，独立审查四项通过且没有不合理复杂度 (covers: S2.5; depends: T3, T4)
