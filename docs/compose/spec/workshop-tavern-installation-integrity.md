---
feature: workshop-tavern-installation-integrity
status: delivered
updated: 2026-08-29
branch: preview-cf
base: 30f4a0b8abadf1827715d30e7013178d27db7afb
commits: uncommitted
---

# Workshop → Tavern 安装完整性

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## [S1] Problem

Workshop 已经使用单一 source → target plan、签名 evidence、prepare/fresh CAS、分阶段写入与最终回读完成
Tavern 安装，但当前完整流程仍有五处会破坏这一模型的缺口：resolver 已计算依赖拓扑却在 proposal、plan 与
ledger 中重新按 package ID 排序；跨 Regex、主世界书、managed Worldbook 和角色绑定的部分写入会被下一次
捕获永久判为 drift；prepare → apply 的 CAS 没有覆盖环境、检查覆盖度与外部 Regex；多个私有 `.dymod`
只有单件上限与单件超时；跨区浏览器 fixture 在内联 JavaScript 中复制了已经过期的 `prepareApply` 调用。

此外，ledger 没有保存 package 是由用户直接安装还是由 resolver 作为依赖自动安装。页面刷新或重新捕获后
这一事实丢失，自动安装且已经没有任何内容依赖的 package 也没有可见提示，用户无法判断它为什么仍被保留。

本次修复必须在现有 owner 和单一状态流上完成，不增加兼容 reader、双写、事务日志、回滚系统、第二种 apply
plan、第二套依赖图或新的服务/运行时层。

## [S2] Decisions and design

### [S2.1] One durable installation ownership fact

- 当前未发布的 Workshop/Tavern contract 原子重基线：installation ledger、captured installation summary、
  actual/proposal package 和 target package 统一使用 `manual | automatic` 的安装所有权；所有 producer、reader、
  fixture 同步更新，不接受缺省字段，不迁移旧 bytes，也不保留历史 reader。
- 用户显式执行 package 级 `add-package`、`select-exact-release` 或 `pin-package` 时，目标所有权为 `manual`；
  resolver 新增而没有显式 package 意图的依赖为 `automatic`。条目开关、正文编辑和组件切换不提升所有权；
  undo 恢复整个动作前的所有权。
- 已安装 package 从 ledger 恢复所有权。普通角色卡文件没有 Tavern ledger，其本地已有 package 视为用户
  提供的 `manual` 内容。瞬时 `actual | user | solver` provenance 继续只服务 resolver 根与操作语义，不代替
  持久所有权，也不新增另一份所有权状态机。
- 所有权变化属于真实待应用差异；即使 release、正文和开关不变，也必须在确认视图中可见并写回 ledger。

### [S2.2] Resolver order is the package order

- resolver 对已选闭包做一次依赖图分析；成功结果中的 package 数组直接采用其 dependency-first load order。
  同层节点继续使用既有稳定优先级与二进制文本次序，不再在 proposal commit、actual projection、apply plan
  或 ledger 写入前按 package ID 二次排序。
- Tavern captured installation 与 subsequent proposal 保留 ledger 的既有拓扑顺序；没有 ledger 的普通导入
  才使用稳定确定次序。target package/entry、managed Worldbook 与 Workshop Regex 的物理顺序均由同一个
  resolver 结果派生，不保存额外 `loadOrder` 字段。
- schema 继续检查唯一 package 和无环闭包；数组本身就是顺序契约，避免数组加索引的两份事实源。

### [S2.3] Recover only one provable physical source

- Controller 把 ownership 分成 `exact`、`recovery-required` 和 `ambiguous`。唯一合法 binding/ledger 对、其
  managed Worldbook 及全部 Workshop marker 都能被精确定位时，库存缺失、额外条目或角色尚未绑定属于
  `recovery-required`，可进入 Preview；重复 control、多个候选、重复物理身份、冲突 marker、无法定位的
  世界书或无法由当前 Registry/签名材料证明的内容仍然阻断。
- 首次安装在 managed Worldbook 已提交、角色绑定尚未提交时，只接纳名称、installation ID、character ID、
  ledger/control revision 全部一致的唯一 orphan；它仍使用同一个 installation 和 revision，后续 apply 只
  通过现有角色绑定 owner 补齐绑定。
- 恢复计划仍是现有 `source-target` plan。source 描述捕获到的真实 Workshop 物理 release/entry closure，
  因而允许在 `recovery-required` 时出现不完整 release 库存，或同一 package 的不同 release 各自占有互不
  冲突的物理条目；target 仍只允许每个 package 一个 release、完整库存、确定所有权和 resolver 顺序。
- ledger 仍是上一次完整提交的逻辑安装事实。存在 ledger 时 actual/proposal 以 ledger package、所有权和顺序
  为基线；额外物理 marker 只属于 source，不会被猜成手动/自动根。若 resolver 证明它仍是依赖则 target 以
  `automatic` 接纳；若用户显式选择则以 `manual` 接纳；否则 target 自然删除。ledger 声明但物理缺失的条目
  由当前 release defaults 形成显式 restore target，或者随 package 移除。
- prepare 必须用当前 RegistrySnapshot 和完整签名 evidence 独立证明所有非 ledger 物理来源与所有 restore
  正文，然后才生成 mutation。用户重新确认该完整 source → target 后才写入；不自动重试、不自动接管、
  不猜上一轮 target、不写 pending transaction、也不提供独立 repair/removal plan。

### [S2.4] One complete prepare-to-apply CAS

- 既有 normalized apply admission projection 增加本次 capture 的 coverage、environment 与 external Regex
  canonical facts；角色、revision、绑定、managed Worldbook、Workshop/Card Regex、主世界书仍在同一投影。
- apply 前 fresh capture 只要运行时版本、扩展声明、Regex 执行门、覆盖能力、global/preset Regex 或其他
  已纳入 source 的资源变化，就在首个 mutation 前以 stale 拒绝。
- mutation owner 继续作为各自 durable commit boundary；写入后不恢复逐步重复 readback。最终 capture
  继续只比较持久 target scope，环境与外部 Regex 是 admission-only CAS，不被误当成 apply 写入 target。

### [S2.5] Bounded artifact preparation

- 共享 Tavern profile 增加全部 `.dymod` artifact bytes 的 128 MiB aggregate 上限。Worker/main realm 在请求
  授权与下载前先按 Registry 声明长度拒绝超限 closure；bridge frame schema、Controller ingress 和共享
  Dymod verifier 再按真实 transferred bytes 复核，不能只依赖调用方。
- 一次完整 preparation 使用一个 120 秒 wall-clock deadline，覆盖授权、全部顺序下载与送入 Controller；
  用户取消、session 失效和 deadline 共用已有 AbortSignal 清理。每个下载仍保留自身 30 秒上限，整体 deadline
  只增加总边界，不引入下载调度器、队列或无界并发。

### [S2.6] Typed browser fixture and orphan notice

- 跨区 Playwright fixture 的 Workshop 调用代码由 TypeScript 源参与现有 esbuild browser bundle，HTML 只负责
  加载 bundle 与 host wiring；fixture 直接调用生产签名 `prepareApply(plan, registrySnapshot, artifacts)`，
  以后签名变化由 e2e typecheck/build 立即发现。
- proposed graph 中，`automatic` package 若仍在 target、且没有任何其他 proposed node 的有效 dependency
  declaration 指向它，则它保持安装但显示非阻断提示：`B为自动安装，但是当前没有其它内容依赖 B`，其中
  `B` 使用当前 package 展示标题。直接依赖足以判定；被移除的 package、manual package、仍有依赖者的 package
  不显示该提示。
- 提示从既有 proposed dependency facts 和持久所有权派生，经现有 interaction node 投影进入选中节点检查器；
  不新增 domain diagnostic、apply 阻断规则、图遍历缓存或专用 UI 状态。

## [S3] Out of scope

- 不实现 SillyTavern 跨资源事务、自动回滚、后台恢复、持久 transaction journal 或自动卸载 orphan dependency。
- 不改变 package dependency/conflict 求解规则、版本选择策略、Registry 发布格式、CardManifest 语义、CSS/Image
  安装范围或第三方 Tavern 状态。
- 不为歧义 marker、未知 release、重复物理身份或不完整签名材料提供猜测、别名、兼容读取或人工强制接管。
- 不修改数据库、R2、Registry 或 Tavern 真实用户数据，不 push、不部署、不发布。

## Tasks

- [x] T1: 原子重基线安装所有权契约 — acceptance: ledger/snapshot/actual/proposal/target 均保存明确所有权；
  显式 package 操作提升为 manual，solver dependency 为 automatic，非 package 操作不提升，undo 精确恢复；
  ownership-only 变更可确认并持久化 (covers: S2.1)
- [x] T2: 贯通 dependency-first 顺序 — acceptance: resolver 的 load order 直接成为 proposal、target plan、ledger、
  managed Worldbook 与 Regex 顺序；依赖始终先于依赖者，稳定同层次序不变，生产路径没有后续 package ID 排序
  (covers: S2.2)
- [x] T3: 实现可证明的前向恢复 — acceptance: Regex/主世界书/managed Worldbook/首次绑定各阶段失败后的唯一
  物理 source 可重新捕获、重新准备并由用户显式收敛；orphan bind 可补齐；重复/冲突/无签名证据状态在首写前
  阻断；无 journal、rollback 或第二 plan kind (covers: S2.3)
- [x] T4: 完整 prepare CAS — acceptance: prepare 后环境、coverage、global/preset Regex 任一变化都 stale 且
  mutation 次数为 0；不变时既有 staged write 与单次 final durable target readback 保持 (covers: S2.4)
- [x] T5: 增加 artifact aggregate budget 与整体 deadline — acceptance: 声明总量在授权前拒绝，真实 bytes 在
  bridge/host/verifier 重检，整体 deadline 会取消停滞的多件 preparation，取消与单件上限仍通过 (covers: S2.5)
- [x] T6: 类型化跨区 fixture 与自动 orphan 提示 — acceptance: 浏览器 fixture 不再内联复制生产调用签名；
  automatic 且无 proposed dependency inbound 的 B 显示精确提示，manual/有依赖者/将移除三类均不显示
  (covers: S2.6)
- [x] T7: 完成分层验证与独立审查 — acceptance: Catalog protocol、Workshop domain/Worker/UI、Scripts
  Controller/host、e2e typecheck 与跨区测试通过；fresh reviewer 分别给出规格符合性、正确性/安全/数据完整性、
  代码库一致性和新增复杂度/过度设计结论，所有必须修复项闭环 (covers: S2.1-S2.6)

## Verification

- `pnpm check`：53/53 tasks 通过；包含 Catalog 42 files / 256 tests、Scripts 51 files / 558 tests、
  Workshop 524 files / 4033 tests、全部 lint/typecheck/workflow/Cloudflare workflow、resolver WASM 与 3529 个
  production source 的 module-boundary 验证。
- `pnpm build:cloudflare` 与 `pnpm build:vercel`：均为 5/5 build tasks 通过；构建产生的 Catalog
  `generatedAt` 副作用已恢复，生成目录无残留 diff。
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:9 pnpm exec playwright test
  e2e/cross-zone/workshop-tavern.spec.ts --grep 'real browser'`：2/2 通过，覆盖跨源 MessagePort artifact
  ownership 与私有 Blob 请求不携带 Cookie、Authorization、DPoP 或 referrer。
- 独立 reviewer 二轮结论：P0/P1/P2/P3 均无 finding；规格、正确性/安全/数据完整性、代码库边界均通过；
  新增复杂度合理，没有兼容层、双写、第二状态机、第二 plan、恢复日志或过度设计。
- 未执行真实 SillyTavern/JS-Slash-Runner 宿主验收；cross-zone 文件中的该场景依赖可用的 Workshop bootstrap
  服务，不属于本地自包含的两项浏览器回归。
