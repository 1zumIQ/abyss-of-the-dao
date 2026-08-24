---
feature: workshop-conflict-recovery-apply
status: delivered
updated: 2026-08-24
branch: preview-cf
base: 28299185b715e968c380c0b3cf606657d630acca
commits: 5df6541e3..c6d36fa2b
---

# Workshop 冲突处理后的组件恢复与应用

## Report

### What was built

- CardComponent 的当前选择统一由 proposal 持有；actual 只提供完整候选库存。冲突自动处理后退出
  proposal 的 `MVU 状态栏` 会进入既有“未激活组件”，继续使用同一激活 action，撤销后恢复安全方案，
  没有新增页面状态、备用列表或组件 ID 特判。
- Tavern 控制器统一拥有本地 Regex 身份。签名 ID 被无关 Regex 占用时只重映射新目标并把最终 UUID
  写入 ledger；唯一 marker 且完整 observable 正文等于本次已验证签名材料时，首次应用原位纳管现有
  Regex。prepare/apply 之间的新分配身份、已纳管身份、内置 Regex 和首次纳管 Regex 都有 stale/CAS
  保护；首次纳管候选在确认前被删除、改开关、替换身份或改正文时会在任何写入前拒绝。
- 制品验证与本地物化诊断已经分层。Registry、ReleaseDocument、artifact hash、媒体类型、schema 和签名
  仍由 verifier 严格验证；verified transport 之后的本地 Regex/世界书/plan 问题报告
  `apply-preflight`。私有制品失败分为登录失效、暂时不可用、校验失败，UI 给出不同下一步，Console
  只记录安全阶段，不记录 URL、状态码、令牌、响应正文或角色内容。

### Verification

- 聚焦控制器回归：PASS，1 file / 62 tests；最终 Scripts Tavern 模块：PASS，9 files / 157 tests。
- Workshop Local Preview 模块：PASS，54 files / 632 tests；Scripts 与 Workshop typecheck、lint 全部
  PASS；module boundaries：PASS，3462 production sources。
- 最终提交 hook：PASS，29/29 tasks；Scripts 全套 48 files / 505 tests，Workflow 8/8，相关
  typecheck、lint 与 module-boundary gate 均通过。
- 最终本地 Preview bundle 使用
  `pnpm build:script --channel preview --app-origin http://127.0.0.1:3001 --asset-origin http://127.0.0.1:3002`
  构建通过；未发布、未部署、未写 Registry/R2/数据库或 Git 远端。
- Fresh independent review：PASS；reviewed range 为
  `28299185b715e968c380c0b3cf606657d630acca..c6d36fa2b`。首轮审查发现无台账首次纳管 Regex 的
  prepare/apply CAS 缺口；`c6d36fa2b` 增加完整 identity/observable preflight 比较和删除/开关漂移
  回归后复核通过，无剩余 Critical、High 或 Medium finding。

### Real Chrome / SillyTavern journey

1. 在真实 Chrome、`http://127.0.0.1:8000` SillyTavern、当前 3001 Workshop 和 3002 Preview Scripts
   中读取 `《道渊》v5.3`；冲突恢复与自动处理把内置 `MVU 状态栏` 从主图移入“未激活组件”。详情继续
   提供“激活 MVU 状态栏”，实际点击会重新形成预期冲突；撤销后回到自定义状态栏方案。
2. 首次应用在私有制品服务可用后完成 prepare → 用户确认 → apply → final capture；随后重新读取显示
   Tavern 已连接、检查完成、11 个节点/11 条关系、已安装 1、零调整和零待处理。最终 Preview bundle
   重建后再次完整重载并重新读取，结果相同；旧的“安装内容读取或校验失败”与“写入中途失败”均未出现。
3. 持久化终检确认 `《道渊》v5.3.png` 中两个内置状态栏 Regex 均为 `disabled: true`，自定义状态栏
   Regex 为 `disabled: false`，且同一发布 marker 只有 1 项。新 managed Worldbook
   `DaoYuan Workshop · 4faa171e-4b96-4f20-ae6e-f7952add3473.json` 包含 binding v1、ledger v3、
   revision 1 与 component selection；ledger 复用现有 Regex ID
   `39e14711-8acd-49b9-aa8b-b5c2ab88111b`，没有复制条目。
4. 三个原有 Worldbook 与恢复副本逐字节 hash 相同；settings 只保留成功绑定和测试期间 SillyTavern UI
   所需的变更。恢复目录为 `/tmp/daoyuan-tavern-conflict-e2e.spRtwS`，包含测试前 settings、三个原有
   Worldbook 和当时当前角色 `《道渊》v5.31.png`。真实写入随后明确切换并作用于用户已授权修改的
   `《道渊》v5.3`；该成功配置按授权保留，没有伪称恢复目录包含它的写前副本。

## [S1] Problem

真实 SillyTavern 角色 `《道渊》v5.3` 中，内置 `MVU 状态栏` CardComponent 与已安装的
`自定义 MVU 状态栏` MOD 发生冲突。执行“自动处理”后，resolver 正确停用内置组件，主图也正确
移除该节点，但组件没有进入“未激活组件”，因此用户失去了重新激活它的入口。根因是候选投影把
`actual.components` 与 `proposal.components` 的并集误作当前选中集合；actual 只应描述应用前状态，
不能继续占用 proposal 已退出的组件。

同一路径在准备应用时还会以“安装内容或应用计划验证失败 / 安装内容验证”结束。当前控制器把
已验签安装内容的物化与本地 Regex 目标身份核对放在同一个诊断阶段；当新目标的签名内 ID 与角色卡
已有 Regex 冲突时，控制器直接把本地身份冲突错误归到安装内容。结果既阻止了本可安全隔离身份的
应用，也让用户误以为需要重试下载或校验安装包。

真实链路还存在一条更具体的所有权断层：Workshop 能按发布标记和 Registry 内容把一个已有 Regex
识别为已安装 MOD，但控制器只承认安装台账，因此首次应用时会把同一个、正文与签名包完全一致的
Regex 当成未受控名称冲突。与此同时，私有安装内容客户端把授权失效、服务暂不可用和内容校验失败
全部压成“读取或校验失败”，既不能指导用户，也不给 Console 留下安全的失败层级。

## [S2] Design

### [S2.1] Proposal-owned component choices

- `proposal.components` 是“当前选中组件”的唯一事实源；`actual.availableComponents` 继续提供完整、
  可寻址的 CardComponent 候选库存。候选投影只排除仍在 proposal 中的组件，不再排除仅存在于
  actual 的组件。
- 普通组件从 proposal 退出后进入“未激活组件”，角色池实现从 proposal 退出后进入“其他角色池方案”。
  重新激活/切换继续发送既有 `set-owner-activation` action，并由同一 Worker 投影把它移回主图；
  不新增组件 ID 特判、第二套组件列表或页面本地状态。
- 完整 projector/Worker 回归覆盖 actual → proposal → graph，而不是只测试手工构造的 React fixture；
  UI 继续通过现有可访问名称提供激活入口。

### [S2.2] Controller-owned Regex target identity

- 签名 Dymod Regex 的 `content.id` 只作为首选身份，不假设它在目标角色卡中全局唯一。Tavern 控制器
  在准备阶段统一解析目标：已由当前 ledger/marker 精确拥有的 Regex 始终复用现有 ID；新托管 Regex
  的首选 ID 若已被任何本地 Regex 或本批次另一目标占用，则分配一个新的 UUID，并把最终 ID 写入
  resolved target 与安装 ledger。
- 分配结果必须在 prepare 与 apply preflight 之间稳定。preflight 重新读取本地状态后，复用 prepared
  resolved target 中的分配作为 identity hint，再次验证该 ID 仍未被占用；任何角色切换、外部写入、
  owned marker 漂移、重复/歧义身份仍失败关闭，不覆盖或接管本地内容。
- 世界书 UID 继续复用既有确定性空位分配；本次不增加通用 ID 框架。Regex UUID 生成使用控制器现有
  随机能力并提供最窄的测试注入点，避免 Worker 预先分配 Tavern 身份或把宿主写入细节泄漏到协议。

### [S2.3] Verification and local-preflight diagnostics

- Registry descriptor/index、release document、artifact hash、媒体类型与 Dymod schema 的验证仍由
  artifact verifier 独立完成，并继续报告 `artifact-verification`。本次不得通过放宽签名、hash、
  schema 或版本校验来换取应用成功。
- verified transport 产出之后的 plan-to-local-target 物化属于 `apply-preflight`。Regex 身份、保留正文、
  本地碰撞和 ledger 对齐失败报告字段 `regexes`；世界书正文、UID、库存和 ledger 对齐失败报告字段
  `worldbook`；跨类型或无法安全归属的 plan 闭包仍报告 `plan`。用户看到的是实际可行动的阶段，
  Console 可保留隐私安全的内部原因，但 UI 不展示 Regex/世界书正文。
- 对没有台账、但发布标记唯一的现有 Regex，控制器只在它的可观察正文逐字段等于本次已验证签名材料
  时采用现有本地 ID 并写入新台账；这是一条由签名内容证明的首次纳管路径，不是 marker-only 接管。
  同名标记若正文有任何改动、重复或歧义仍在写入前失败。prepare 后该候选的 identity 或完整可观察
  状态发生任何变化，也必须以 stale 在首个 mutation 前失败；已纳管 Regex 继续完全由 ledger 身份驱动。
- 共享 Tavern failure schema 已有 `apply-preflight`、`regexes`、`worldbook` 和 `plan`，因此不扩展跨 realm
  协议。Workshop 私有安装内容读取错误收敛为授权失效、暂时不可用和校验失败三类；UI 分别给出登录、
  稍后重试和重新读取指引，暂不可用/校验失败只向 Console 投影安全阶段，不记录状态码、URL、令牌或正文。

### [S2.4] End-to-end acceptance

- 先保存当前角色 PNG、settings 和 worlds 的恢复副本；测试允许按用户授权修改现有角色卡 Regex、
  世界书与绑定。
- 在真实 Chrome + SillyTavern + 当前 3001/3002 bundle 中完成旅程：读取角色 → 恢复冲突 → 自动处理 →
  原 `MVU 状态栏` 出现在“未激活组件”并可激活 → 激活验证后撤销该显式选择 → 应用成功 → 重新读取当前角色 →
  冲突保持解除、已安装 MOD 与停用组件状态可恢复、没有部分写入或错误的安装内容提示。
- 应用前后核对角色 PNG、settings 与 worlds 的持久化结果；失败用例证明真实 artifact 验签错误仍在任何
  Tavern 写入前终止。端到端结束后保留用户已授权的成功配置，并报告恢复副本位置。

## [S3] Out of Scope

- 不改变 resolver 的冲突选择策略、CardManifest 依赖/冲突声明、自动处理按钮语义或 package 生命周期。
- 不把 actual 与 proposal 合并成兼容读取，不新增隐藏组件缓存、别名、双写或旧协议 reader。
- 不自动覆盖、删除或接管无法由 ledger/marker 唯一证明所有权的 Regex/世界书；歧义状态继续要求重新读取
  或人工处理。
- 不修改 Registry、发布数据、数据库、R2、远端对象，不 push、不部署、不发布 Scripts。

## Tasks

- [x] T1: 建立真实投影与控制器失败回归 — acceptance: actual-only 普通组件/角色池实现当前会从候选
  消失；新托管 Regex 的签名 ID 与本地 Regex 冲突时当前 prepare 失败，且本地物化错误当前误报为
  artifact verification (covers: S2.1, S2.2, S2.3)
- [x] T2: 修复 proposal-owned component choices — acceptance: 退出 proposal 的普通组件与角色池实现
  分别进入既有候选组，激活/切换后回到主图并退出候选组；projector、Worker 与可访问 UI 回归通过
  (covers: S2.1; depends: T1)
- [x] T3: 收敛 Regex 身份分配与本地 preflight 诊断 — acceptance: 新目标只在首选 ID 被占用时获得稳定
  UUID，prepare/preflight 复用同一分配并持久化到 ledger；已拥有 ID、外部写入、重复身份和 artifact
  验签仍严格失败；本地 Regex/世界书物化错误报告正确阶段与字段 (covers: S2.2, S2.3; depends: T1)
- [x] T3.1: 收敛首次纳管与私有安装内容错误 — acceptance: 唯一标记且正文等于已验证签名材料的现有
  Regex 原位写入 ledger，不重复、不重分配 ID；正文漂移的同名标记仍失败；授权、可用性和校验错误得到
  不泄露隐私的独立 UI/Console 投影 (covers: S2.3; depends: T3)
- [x] T4: 完成本地工程与真实端到端验证 — acceptance: 聚焦测试、Workshop/Scripts 相关模块测试、
  typecheck、lint、module boundaries、fresh local Scripts bundle 与必要构建通过；Chrome 旅程在恢复副本
  保护下完成实际 apply/readback，并核对持久化结果 (covers: S2.4; depends: T2, T3)
- [x] T5: 完成 fresh 独立审查与交付记录 — acceptance: reviewer 覆盖规格符合性、正确性、数据完整性、
  安全边界和代码库一致性，无未解决 critical finding；spec 记录 reviewed range、验证与 journey evidence
  (covers: S1, S2; depends: T4)
