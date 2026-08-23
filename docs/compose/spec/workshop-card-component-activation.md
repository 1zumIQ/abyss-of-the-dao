---
feature: workshop-card-component-activation
status: delivered
updated: 2026-08-23
branch: dev-cf
commits: b072f56dac0ad50f88989332b2859363af190f83..d4a35e78663eaba2df5048f989c713067939292b
---

# Workshop Card 组件激活语义

## Report

### What built

- 将普通 Card 组件从安装生命周期收口到激活生命周期，并在关系图、摘要、空态、详情检查器与
  操作反馈中统一使用“未激活 / 激活 / 准备激活 / 已激活 / 停用”语义。
- 依据 CardManifest `implementation` 结构事实把互斥注入项分流为角色池方案，单独呈现
  “其他角色池方案 / 切换到 / 当前角色池方案 / 准备切换 / 将切换”；没有使用 ID、标题或
  Package 类型做推断。
- 以共享 `componentChoices` 投影和复用的 React 呈现组件承载两类 Card 选择，并把同一构建闭包内
  的 Worker 动作原子重基线为 `select-component`（Envelope v10）；退役的 `install-component`
  继续失败关闭，不增加兼容别名、双读或双写。
- Package、DLC、MOD 的安装/卸载语义以及 resolver root、角色池互斥替换、八个 Regex 开关、
  durable acceptance、Tavern apply plan、Registry 与持久化状态均保持原有边界；同步更新当前架构文档。

### Verification

- 测试先行：新增回归在旧实现上因“未安装组件 / 安装 / 尚未安装”失败，完成实现后通过。
- 聚焦功能集：18 个测试文件、304 个测试通过；Local Preview：52 个测试文件、584 个测试通过。
- Workshop 完整 Vitest：508 个测试文件、3920 个测试通过；Workshop 四套 TypeScript 配置、ESLint、
  根级检查、3458 个生产源文件的模块边界检查与 Cloudflare build 全部通过。
- `git diff --check` 通过；实现提交的 pre-commit 全套检查 26/26 通过（受影响范围 40 个文件、
  450 个测试；Workflow 8/8、Cloudflare Workflow 18/18）。
- 独立审查覆盖 `b072f56dac0ad50f88989332b2859363af190f83..d4a35e78663eaba2df5048f989c713067939292b`，
  规格符合性、正确性、安全性、数据完整性、回归风险、可维护性与测试缺口均无可执行或严重发现。
- 未执行真实浏览器窄视口视觉检查或真实 Tavern Controller 手工应用体验；未部署、未发布、未写入远端。

### Journey

1. 从关系图打开“未激活组件”，普通 Card 组件显示“激活”，角色池候选不混入该列表。
2. 激活普通组件后，它成为显式 resolver root，并在方案与详情中显示“准备激活”或“已激活”。
3. 从“其他角色池方案”选择候选时，界面显示“切换到”，既有互斥替换与 Regex 开关行为保持不变。
4. 停用普通组件时使用“停用组件 / 将停用组件”；Package 仍完整使用安装/卸载生命周期。

## [S1] Problem

Workshop 本地配置预览把所有未参与当前配置的 Card 组件投影为“未安装组件”，并以“安装”按钮
触发 `install-component` 动作。组件加入、移除后的关系图、详情检查器与无障碍摘要也继续显示
“准备安装”“已安装”“尚未安装”。这把 Card 组件是否参与当前角色卡配置的选择，错误地表达成
Package 的安装生命周期；同时，普通可选组件与互斥的角色池注入方案共用一个折叠区和同一种动作，
无法准确表达前者是激活、后者是方案切换。

## [S2] Design

### [S2.1] 用户可见语义

- 普通、非角色池注入的 Card 组件统一使用激活语义：未参与当前配置时显示“未激活组件”，可用
  动作为“激活”；加入方案后显示“准备激活”，当前已参与时显示“已激活”；从方案移除的动作与
  状态使用“停用组件”与“将停用组件”。组件详情中没有当前版本时显示“尚未激活”。
- 角色池注入的互斥 Card 组件不进入“未激活组件”集合。未选中的候选单列为“其他角色池方案”，
  动作为“切换到”；当前选中项显示“当前角色池方案”，切换中的新旧节点显示“准备切换”或
  “将切换”。不以组件 ID、标题或 Package 类型识别这类组件，只使用现有 CardManifest
  `implementation` 结构事实。
- Package、DLC、MOD 继续使用“安装 / 卸载 / 准备安装 / 已安装 / 尚未安装”；单个条目及 owner
  的运行开关继续使用“启用 / 停用”。空态与关系图摘要分别统计准备激活的普通组件、角色池方案
  切换、准备安装的 Package 和将卸载的 Package，不再用“准备安装”汇总所有新增节点。

### [S2.2] 单一组件选择契约

- 依赖图投影以一个有界 `componentChoices` 集合承载图外 Card 组件候选。每个候选显式携带
  `action: activate | switch-role-pool` 与 `actionable`，React 只按该判别字段复用同一折叠区组件，
  不在页面层重新推断 CardManifest 语义。图内节点同时携带 `componentRole: ordinary | role-pool | null`，
  供共享详情检查器区分“尚未激活”“尚未切换”和 Package 的“尚未安装”。
- 当前 `uninstalledComponents`、`installable`、`installComponent` 与 `install-component` 命名从
  Card 组件链路移除，统一为选择语义；会话向 Worker 发送 `select-component`，领域层根据受验证的
  available component 判断是激活普通组件还是选择互斥实现。选择普通组件仍形成显式 resolver
  root；选择角色池方案仍只更新既有 implementation preference，并保留八个物理 Regex 开关。
- Local Preview Worker、client 与 Projection 属于同一 Workshop build 的内容哈希原子闭包，本次
  current-only contract 原子重基线，不保留旧 request、字段 alias、双读或双写。持久化的 component
  selection sidecar、Package Installation Ledger、Tavern apply plan 与 Registry 契约不改变。

### [S2.3] 行为验证

- React 回归覆盖普通组件折叠区的“未激活 / 激活 / 正在激活 / 当前无法激活”，以及角色池方案
  折叠区的“其他角色池方案 / 切换到”，并通过角色、名称与 live 状态验证可访问行为。
- 投影测试覆盖普通候选和 implementation 候选由 CardManifest 结构分流、组件与 Package 状态文案
  分离、摘要分别计数；Worker/领域测试证明 `select-component` 保留原有 resolver 与角色池替换结果。
- 只验证可观察状态、解码边界与求解结果；不复制 resolver 算法、不断言 CSS 数值或私有 DOM 结构。

## [S3] Out of Scope

- 不改变 Package 安装/卸载、版本选择、依赖求解、hard pin/exclusion、条目开关或恢复原版行为。
- 不改变 CardManifest、角色池 Regex 内容、组件选择 sidecar、Tavern durable ledger、apply 写入或
  成功后 acceptance 生命周期；不增加迁移或历史兼容路径。
- 不修改 Wiki、Scripts、Registry、数据库、R2、部署或远端状态；本次不发布、不部署。

## Tasks

- [x] T1: 增加组件激活与角色池切换的可观察回归测试 — acceptance: 修复前普通组件仍显示安装语义、角色池候选未分流而失败，且测试分别覆盖两类动作和 Package 安装文案不变 (covers: S2.1, S2.3)
- [x] T2: 原子重基线组件选择动作与投影契约 — acceptance: Card 组件链路不再暴露 install/uninstalled 命名，普通组件与角色池方案仅由 `implementation` 结构事实分流，resolver、互斥替换和开关保留行为通过领域及 Worker 测试 (covers: S2.2, S2.3; depends: T1)
- [x] T3: 收口共享 React 呈现与组件/Package 状态文案 — acceptance: 普通组件完整呈现激活/停用语义，角色池呈现方案切换语义，Package 继续呈现安装/卸载，空态、详情、关系图和无障碍摘要一致 (covers: S2.1, S2.2; depends: T2)
- [x] T4: 同步当前架构事实并完成聚焦与完整验证 — acceptance: 架构文档不再把 Card 组件选择称作安装；相关 Vitest、Workshop typecheck/lint、协议检查与变更完整性检查通过 (covers: S2.1, S2.2, S2.3; depends: T3)
