---
feature: workshop-tavern-installability-parity
status: in-progress
updated: 2026-09-01
branch: dev-cf
commits: ad75760549fc61025425e7480f7e5af99ea9d892..ad75760549fc61025425e7480f7e5af99ea9d892
---

# Workshop Tavern 安装与发布准入对齐

## Report

## [S1] Problem

Production 中“人物/派系/事件扩展-欧阳灵” v1.0.5 已通过发布流程，但 Scripts Controller 在
`apply-preflight` 重建签名 ReleaseDocument 的世界书目标时拒绝安装。该版本 51 个世界书/角色条目
均使用非空 `group`，其中 50 个启用 `group_override`；现有 Tavern projector 把这些字段与真正无法
写入的字段一起判为不兼容，最终只返回通用的
`Workshop entry uses settings unavailable in the supported Tavern API`。

根因是两份能力模型分叉：Workshop 的 DYM/发布模型完整保存 group 语义，JS-Slash-Runner 的公开
`WorldbookEntry` TypeScript contract 没有声明 group 字段，但 4.8.14 的实际 reader/writer 会读取、
合并并持久化 `group`、`groupOverride`、`groupWeight` 与 `useGroupScoring`。Scripts 使用的
`workshopTavernWorldbookEntrySchemaV1` 又只描述公开 contract，导致作者本地校验、Tavern JSON
导入、后端 Validation Ruleset 与审核详情均无法在发布前复现最终安装准入；唯一的窄模型直到
Controller preflight 才执行。

Workshop、Scripts 与 Tavern 已上线且独立发布。世界书 V1、Tavern snapshot V1 和 iframe/controller
Envelope V1 均是已发布的持久化/跨进程基线，不能通过给 V1 schema 原地加字段来改变其语义。

## [S2] Design

### [S2.1] One installability owner

- `@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector` 提供唯一纯函数
  `inspectWorkshopDymodTavernInstallability`。输入为 `worldbook | character | regex` 和已发布 DYM V1
  正文，输出冻结的结构化 finding 列表；每项至少包含稳定 code、相对 DYM path 与可直接呈现的中文
  message。schema 解析失败继续抛出并由现有边界失败关闭，不伪装成兼容性 finding。
- 当前 installability owner 只拒绝经实际 JS-Slash-Runner contract 仍无法无损写入/读回的设置。
  `group`、`group_override`、`group_weight` 与 `use_group_scoring` 属于支持集合；Outlet、个性化/角色
  匹配、whole-word/case、automation、trigger、ignore-budget 及 Regex substitute mode 等既有未证明
  能力继续返回具体 finding。
- projector 的 fail-closed assertion 只消费该 finding 列表，不再维护第二份布尔条件。Controller、
  作者本地校验、导入校验和后端规则只负责把相对 path 映射到各自 locator/JSON pointer；不得复制
  支持矩阵或根据错误字符串反推字段。

### [S2.2] Versioned Tavern Worldbook and snapshot contracts

- `workshopTavernWorldbookEntrySchemaV1`、`workshopTavernObservedWorldbookEntrySchemaV1`、V1 observable
  hash domain 与 V1 snapshot schema/codec 保持字节和语义不变，继续承担已发布历史读取。
- 新增 Worldbook V2 write/observed schema，显式携带规范化的 `group`、`groupOverride`、
  `groupWeight` 与 `useGroupScoring`。写模型约束发布可产生的整数/布尔值；observed 模型允许 Tavern
  实际有限数值，并用 `same_as_global` 表示 host 的 `null` group-scoring 状态。V1 归一化为 V2 时使用
  历史 writer 的真实默认值：空 group、非 override、weight 100、group scoring 沿用全局。
- 新增 V2 projector，把 DYM group 字段传给 JS-Slash-Runner 实际支持的隐藏 camelCase 字段；adapter
  在 host raw shape 与 V2 间双向映射，最终 Controller readback 对完整 V2 entry 做 exact comparison。
  历史 V1 安装只在 source CAS 识别中保留一个集中兼容投影，允许旧默认 group-scoring 状态作为既有
  source；任何新 restore/write 与最终 target 验证只使用 V2。
- Tavern snapshot V2 以显式 `{ schemaVersion: 2, data }` canonical Envelope 编码并包含 observed
  Worldbook V2。当前 decoder 先严格验证原始 V1 raw snapshot 或 V2 Envelope 的 canonical bytes，
  再把 V1 归一化为 V2；未知未来 Envelope 失败关闭。历史 V1 encode/decode API 保持原样供 fixture
  与仍可达 bytes 使用。
- frame→Scripts 的 apply-plan/command 数据没有变化，继续写/读 Envelope V1。只有携带 snapshot bytes
  的 host→Workshop 方向升级为 Envelope V2：当前 writer 只写 V2，兼容 reader 接受 V1/V2 并归一化
  为当前 host message。该拆分避免为未变化的方向制造协商协议。

### [S2.3] Admission and review wiring

- 作者编辑器 `localEntryIssues` 在严格发布 schema 成功后调用 installability owner，并把 finding path
  前缀为当前条目 `/content/...`；group 条目不再误报，真正不兼容设置在保存/提交前显示具体字段。
- Tavern JSON importer 在完成现有字段映射与发布 schema 检查后调用同一 owner。finding 映射回来源
  JSON path，作为阻止导入的 `installation-incompatible` error；已支持 group 字段完整进入 candidate，
  不产生不兼容 warning。
- 新增 backend `tavern.installability@1` Validation Rule，遍历冻结 snapshot 中的 worldbook、character
  与 Regex，调用同一 owner，输出 entry locator 和稳定 finding code/message。规则以 error 加入 active
  ruleset，并递增 ruleset version，使旧通过报告按现有 lineage 机制变 stale；不改写历史报告。
- 审核详情继续消费持久 Validation finding 的通用 transport/UI，不增加第二种审核模型；新规则的
  message、code、entry locator 与 rule identity 必须在现有校验报告详情中完整可见。
- Scripts Controller 的 source/target materialization 通过 V2 projector 间接调用同一 owner；若任何
  未被准入覆盖的签名历史产物仍到达 Controller，preflight 在写入前失败关闭，并保留结构化 finding
  作为本地原始 error 诊断，不扩大公开跨 realm 错误 payload。

### [S2.4] Rollout, verification, and complexity budget

- 本次只修改本地源码、测试与稳定文档；不部署 Workshop/Scripts，不发布 CDN，不改 Registry、R2、
  Neon、Tavern 或任何 Production 作品/安装状态。
- 真正发布时执行 expand→migrate：先发布包含 host V1/V2 与 snapshot V1/V2 reader、但仍能消费旧
  Scripts V1 writer 的 Workshop；读回兼容后再发布写 host/snapshot V2 的 Scripts。回滚顺序相反，
  先回滚 Scripts writer，再回滚 Workshop reader。支持组合为 new Workshop + old/new Scripts；
  old Workshop + new Scripts 不属于切换窗口允许组合并由发布顺序阻止。
- 回归覆盖 owner 支持矩阵、Worldbook V1 冻结/V2 group round-trip、snapshot V1→V2 migration、host
  V1/V2 Envelope、adapter 实际 hidden field 映射、Controller preflight/write/readback、编辑器、导入、
  Validation 与审核详情。随后运行 Catalog/Scripts/Workshop focused tests、各 workspace typecheck/lint、
  module boundaries、root affected check 与 Cloudflare build。
- 复杂度上限为一个支持矩阵 owner、一个 Worldbook V2、一个 snapshot V2 compatibility codec 和一个
  Validation rule。不新增 capability negotiation、双写、数据库 migration、第二套队列/状态机、通用
  migration framework 或页面专用 validator。独立 reviewer 必须单独判断这些版本边界是否均由真实
  shipped reachability 要求，是否存在可删除的 alias/pass-through/重复投影。

## [S3] Out of Scope

- 不撤下、重发、改写或直接修改“人物/派系/事件扩展-欧阳灵”及其他线上作品、ReleaseDocument、
  `.dymod`、Registry generation、数据库行或 Tavern 持久状态。
- 不扩大到 JS-Slash-Runner 实际代码中其他未由本问题证明的隐藏字段；其公开 contract 后续若补齐，
  仍需按单一 owner 和 schema 演进规则单独评估。
- 不改变 DYM V1、ReleaseDocument V1、CardManifest V1 observable hash、Installation Ledger V1、apply
  plan V1、公开 URL/API、认证、依赖解析、组件选择或页面布局。
- 不通过删除 Controller preflight、放宽 Zod 为 passthrough、忽略 readback 或捕获并继续来实现安装。

## Tasks

- [x] T1: 建立单一 installability owner 的失败回归 — acceptance: group 四字段均无 finding，所有现有未支持字段产生稳定 code/path/message，projector 只从 finding 列表 fail closed (covers: S2.1, S2.3)
- [x] T2: 建立 V1 冻结与 V2 协议回归 — acceptance: V1 schema/bytes 仍拒绝 V2 字段，V2 完整 round-trip group，当前 snapshot decoder 兼容 canonical V1/V2 且拒绝未来/非 canonical，host writer 发 V2 并读 V1/V2，frame 保持 V1 (covers: S2.2, S2.4; depends: T1)
- [x] T3: 实现 Scripts V2 adapter 与 Controller 闭环 — acceptance: hidden camelCase group 字段写入后完整读回并参与 target exact verification，legacy V1 source 仅按历史默认值兼容，非兼容签名内容在任何写入前失败 (covers: S2.1, S2.2, S2.3; depends: T2)
- [x] T4: 接入作者本地校验与 Tavern JSON 导入 — acceptance: group JSON 可导入且本地无误报，真实不兼容字段在来源 path/编辑器 pointer 上以同 owner message 阻止导入或提示修正 (covers: S2.1, S2.3; depends: T1)
- [x] T5: 接入 Validation Ruleset 与审核详情 — acceptance: 当前规则集以 error 阻止不兼容 entry，group entry 通过；持久 finding 的 code/message/entry locator/rule identity 由现有 review detail 可见，旧 report 因规则集版本变化变 stale (covers: S2.1, S2.3; depends: T1)
- [ ] T6: 完成最终工程验证与 rollout 文档 — acceptance: focused suites、Catalog/Scripts/Workshop typecheck/lint、module boundaries、affected check 与 Cloudflare build 在最终实现上有新鲜结果，schema-evolution 登记准确描述 writer/reader 和顺序且无线上写入 (covers: S2.2, S2.4; depends: T3, T4, T5)
- [ ] T7: 完成独立规格/正确性/复杂度审查 — acceptance: fresh reviewer 对每项 acceptance 给出证据，并确认没有重复支持矩阵、无依据版本层或第二套状态机；所有 critical finding 修复后重新验证和复审 (covers: S2.1, S2.2, S2.3, S2.4; depends: T6)
