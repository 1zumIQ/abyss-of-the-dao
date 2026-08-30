---
feature: workshop-preview-dependency-installation
status: delivered
updated: 2026-08-22
branch: dev-cf
commits:
  - e963739a050c1d27578b070d2bbda5d947e19359
  - 2c9fbaa411df9603b20cd55c2587d5f609d2f076
  - 11dd8425533f62fa8887c133dcf68df4507d9ffe
---

# Workshop Preview Dependency Installation

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

已完整交付并在真实 Chrome/SillyTavern 中验收。resolver 现在把 package 与互斥
CardComponent implementation 作为同一闭包求解和提交；`Workshop 角色池注入` 已替换
`原版角色池注入`，八项 Regex 与已安装 MOD「勇敢妞妞」均被确认为「与原版一致」，页面不再出现
「内容无法确认」或「自动检查引擎运行异常」。

本地门禁覆盖 resolver/Worker/UI、Tavern controller、durable ledger、private artifact、Scripts host、
WASM、类型检查、lint、production module boundaries 与 Cloudflare 全仓构建。提交 `11dd84255`
的 pre-commit affected suite 为 42/42 tasks；Scripts 定向测试 45 files/410 tests，Workshop
authenticated resource reader 13/13 tests，最终权限链定向回归为 host 17/17、term widget 69/69，
3422 个 production sources 的模块边界检查通过。

两个 Preview delivery unit 均已发布：Scripts immutable release
`20260822041518-11dd842` 指向提交 `11dd8425533f62fa8887c133dcf68df4507d9ffe`；Workshop
Cloudflare Preview 最终 deployment version 为 `fb62e313-c4d7-40ba-85c9-c7aca75b4189`。公开
Workshop 页面返回 200、`/workshop/api/healthz` 返回 204，Scripts immutable asset 保持
`public, max-age=31536000, immutable`，latest pointer 由 CDN 命中并按既有策略 revalidate。

最终 real-host reload 从当前《道渊》v5.3 读取到 9 项内容、8 条关系、已安装 1、调整 0、需处理
0；Workshop implementation 活动，legacy implementation 位于「未启用组件」。Inspector 第 1 页
6 项、第 2 页 2 项共八项全部为「与原版一致」，「勇敢妞妞」世界书条目也为「与原版一致」。
Tavern durable ledger 已由成功 apply 写为 schema v3、revision 13，记录 Preview Registry
generation 2、package `勇敢妞妞@1.0.0` 与完整 artifact/release identity。页面仍显示两个与本修复
无关的既有「需留意」状态（core 状态与基础世界书条目待确认），但它们不产生 proposal adjustment
或 blocker。

独立复审覆盖 resolver assignment 校验、mixed diagnostic evidence、Tavern compatibility
normalization、durable historical reader、LNA 权限委派与 immutable cache 语义；最终没有未解决的
High/Critical 或阻止部署/实机验收的问题。未修改 Production，未清空或重建 Preview DB/R2，未生成
新的 Registry generation，也未引入同源中继或缓存绕过。

## [S1] Problem

在真实 Chrome/SillyTavern 的本地配置预览中，为 v5.3 角色卡加入 MOD「勇敢妞妞」后，
Preview Registry 已明确声明该 release 依赖
`daoyuan.regex.workshop_character_injection@^5.3.0`，CardManifest 也已声明
`daoyuan.regex.legacy_character_injection` 与 Workshop 实现双向冲突，但依赖解析结果仍保留
原版实现、停用 Workshop 实现，并把两者关系显示为「冲突声明未生效」。点击「尝试自动处理」
返回「自动检查引擎运行异常，本次调整尚未应用；请重试。」，package 无法进入可应用状态。

Registry generation 2 的 package dependency、两个 component 关系和八项 build-generated Regex
均完整，因此问题不属于缺数据或远端发布顺序。当前 resolver request 把 CardComponent 仅作为
固定输入约束，resolved result 又只返回 package 选择；proposal 无法接收 solver 选中的
CardComponent 闭包，互斥实现也就无法随显式 package dependency 原子替换。

同一页面的节点检查器还把 Workshop 组件八项全部显示为「内容无法确认」。实际 snapshot、
Tavern bridge、CardManifest binder 已把这些共享物理 Regex 精确判定为 `alternative`，但
interaction projection 只保留 `exact` 与 `modified`，把已确认的 alternative 错误降级为
`unverified`，并让 proposed content 机械复用 installed status。

进一步沿真实 prepare/apply 路径检查后确认，「引擎异常」不是单一 catch 文案问题，而是三个
互相独立的边界缺陷被同一通用错误掩盖：

- ordinary disabled-dependency UNSAT 的 dependency evidence 被误建模为 minimum semantic
  conflict，最终在 projection contract 处触发 Zod rejection；
- 私有制品已经由 capability 验明逻辑 DYMOD media/hash，但 R2 的存储 Content-Type 是
  `application/octet-stream`，client 又要求对象响应声明逻辑 DYMOD media；Upstash SDK 还会把
  Lua 返回的 versioned JSON 自动反序列化，越过 owning decoder；
- 真实 Tavern 保留 independently persisted ledger v1。当前 reader 曾被错误收窄为 v2-only，
  Controller 因而正确报告 ownership ambiguous；但跨 realm snapshot 丢弃了这个 blocking
  diagnostic，Worker 把 blocked capture 当作首次安装继续产出 plan，Provider 最后又把已知
  bridge action error 降级为通用“引擎异常”。

这个 v1 ledger 不能按 Workshop 未上线政策直接忽略：它由 Tavern 独立持久化，生命周期跨过
Workshop/Scripts checkout 和 session，明确属于 schema-evolution 要求保留 historical reader 的
边界。正确方案是严格读取已真实写出的历史形状、保留完整 ownership、只由成功 apply 写回唯一
当前格式，而不是手工删除或重建用户的世界书。

真实 Chrome 中 release closure 还暴露了一个独立 transport 边界：Clash/TUN 将 Preview 与 Objects
公网域名解析到 `198.18.0.0/15`/`fdfe:*` fake IP，Chrome Local Network Access 因而把 Objects
请求判断为 local address space。Workshop 作为顶层页面时请求成功，但从 localhost SillyTavern
嵌入的跨源 iframe 发起相同请求时，Chrome 在收到响应前拒绝，并明确报告没有本地网络权限；
`default`、`force-cache`、`no-cache`、`reload`、`no-store` 五种 cache mode 均同样失败。把域名固定
到公共 DNS 后，相同 iframe 拓扑立即成功，证明它不是 CORS、ReleaseDocument bytes、pathname 或
HTTP cache 问题。正确的浏览器边界是像既有 term-widget 一样向受信 Workshop iframe 委派 LNA
Permissions Policy，并由浏览器向用户请求授权，而不是破坏 immutable cache 或建立同源中继。

## [S2] Design

### [S2.1] Resolver-owned component closure

- 将尚未上线的 Local Preview resolver port 原子重基线为一个 current-only 最终契约：request
  明确区分固定参与的普通 CardComponent 与由 resolver 选择的互斥 implementation choice；
  resolved result 同时返回经过完整图验证的 component selections 与 package selections。
  writer/reader 一起更新，不保留旧 request/result reader、alias、可选兼容字段或双路径。
- 普通组件继续保留现有用户边界：启用组件是 root，停用组件是 blocked dependency target，
  未确认组件失败关闭。implementation choice 不把当前 alternative 误作用户硬停用，也不把当前
  selected 实现固定为不可替换 root；package 或其它活动节点的显式 dependency 可以选择其中
  一个，双向 conflict 保证不能同时选择。若有效闭包没有要求该组任何实现，proposal 保留用户
  当前或显式选择，不凭内容、package 类型或组件 ID 推断新选择。
- adapter 从 WASM 的完整 selected-node assignment 投影 component/package 两类结果，并在返回前
  继续验证依赖、冲突、循环、版本与 core 可达性。proposal 对 result 重新校验：固定启用/停用
  组件不得被省略/注入；implementation result 必须属于当前已验证、可应用的同一互斥组且每组
  至多一个；component 版本必须与绑定 CardManifest 一致。
- resolved commit 在 authenticated ReleaseDocument hydration 完成后，一次性提交 package release
  与 component implementation。实现替换复用 domain 已有的 group selection 操作，保留八个共享
  物理 Regex 的运行开关，只改变 source/generated 正文身份、entry editability 与参与状态。
  任一 result、release closure、revision 或 action identity 不一致时整次 action 不提交。

### [S2.2] Verified alternative content semantics

- CardManifest binder 的 `alternative` 是「当前物理内容精确匹配同组另一实现」的已验证事实，
  不是 unknown。interaction view model 保留该语义，并让 inspector 显示稳定的用户可理解状态；
  只有 unmatched、ambiguous、unrecognized、invalid 等真实不确定输入继续显示「内容无法确认」。
- component entry 的 installed content 由 actual binding 决定；next content 由 proposed
  implementation selection 决定。选择当前 target 后，target 八项的 next content 为 exact，
  installed alternative 与 next exact 形成明确的 planned content change；未选中的已验证 peer
  显示「当前使用另一实现」，不得伪称本地内容被任意修改，也不得泄露 Regex 正文。
- entry 与 node 的 bounded interaction schema、accessible text、检查器文案和聚合状态使用同一
  枚举事实；不在 React 组件里重复推断 binding 或 implementation 关系。

### [S2.3] Repair, plan, and apply transaction

- 「尝试自动处理」继续是一个 Worker-owned repair action。成功求解并完成 release hydration 后，
  package 加入与 implementation replacement 形成一个 proposal revision、一个 undo frame 和一份
  完整 projection；无变化才返回 unchanged，领域 UNSAT/incomplete 使用既有可操作诊断，未知
  internal failure 才使用引擎异常文案。
- 修复后的 proposal 必须通过完整 `createLocalPreviewProjectionV1()` 路径：活动依赖图包含 MOD、
  Workshop 角色池实现及其 core dependency，原版实现退出活动图；关系不再标记未生效；八项内容
  不再是 unverified。不能以 graph-only 或 inspector-only 测试代替组合投影。
- Tavern prepare 继续复用现有声明式 apply plan：一个 package installation 与八项
  `builtinRegexChanges` 同属同一 snapshot/revision 计划。Controller 的 fresh preflight、整表
  Regex CAS/write/readback、package ledger 与 apply-success baseline 语义不放宽；失败、取消、过期
  或 readback 不一致时保留 proposal/history，成功后才接受当前状态为新基线。

### [S2.4] Diagnostics and action ownership

- resolution reasons 是一般诊断证据；只有 semantic conflict reasons 才能成为 minimum conflict。
  projection 分别携带 `diagnosticEvidence` 与 `minimumConflict`，ordinary dependency/presence UNSAT
  可以引用节点/边但不得伪造 conflict，也不得触发 conflict-evidence contract rejection。
- Controller capture 的 diagnostics 经 Tavern Envelope、LocalSnapshot 与 actual-state 完整保留并
  映射为 bounded domain codes。ownership ambiguous、installation drift、host incompatible、primary
  Worldbook unreadable 与 resource limit 都阻断 verdict/plan；orphan marker 仅产生 warning。UI copy
  来自统一 presentation map，不在 Provider 猜测 Controller 语义。
- 已知 `WorkshopTavernBridgeActionError` 由调用 prepare/apply 的 Picker 展示精确 action diagnostic；
  Provider 仍负责取消 prepared state，但不得吞掉并重分类成 check-engine failure。真正未知的 Worker
  protocol/runtime failure 才使用自动检查引擎异常文案。
- `valid-with-warnings` 与既有产品文案一致，属于可应用 verdict。Picker 的 prepare gate 与 Worker
  runtime apply gate复用同一 bounded predicate；`invalid`、checking 与 no-verdict 仍失败关闭。

### [S2.5] Durable Tavern ownership and artifact boundaries

- Tavern ledger writer 提升为 current `schemaVersion: 3`，只接受 canonical exact entity image metadata
  并只写 v3。reader 严格识别所有已真实落盘的形状：v1、asset-reference legacy v2、exact-image v2
  与 current v3；unknown future、额外字段或不完整 asset closure 继续 fail closed。
- historical ledger 归一为 capture-only nullable inventory：package、entry、Regex UUID、artifact hash、
  release hash 与 revision 必须完整保留；历史格式不存在的 display/image metadata 显式为 null。
  nullable metadata 不允许重新编码成 v3，也不能参与 runtime image reuse；它只会令 plan 重新取得并
  验证 release/artifact。成功 Controller apply 后才写 exact v3 并推进 revision。
- cross-realm snapshot 的 installation summary 使用 capture schema承载 nullable historical metadata；
  apply-plan/current ledger summary 继续使用严格 exact schema。两类语义不通过可选字段混用，也不
  删除历史 package 以绕开协议验证。
- private R2 object 的存储 media 固定为 `application/octet-stream`；capability 继续验明逻辑
  `application/vnd.daoyuan.dymod+zip`、身份、hash、长度、时效与单次授权。client 同时校验 capability
  和对象存储响应，但不要求 R2 伪装逻辑媒体类型。Upstash client 关闭 automatic deserialization，
  Lua response 作为 raw versioned JSON 交给已有 decoder/Zod owner。

### [S2.6] Verification and Preview delivery

- 用已发布 v5.3 CardManifest 结构和真实 WASM kernel 覆盖「legacy 当前选中 + MOD 显式依赖
  Workshop」；结果必须选择 Workshop、排除 legacy，并保留普通 disabled dependency 的既有
  hard-boundary 行为。domain/Worker 回归覆盖 multi-stage release hydration、原子 commit、undo、
  full projection 与 apply-plan closure。
- view-model/React 回归只断言用户可观察语义：alternative 已确认、target next exact、unknown
  仍不可确认，以及检查器不再为八项显示「内容无法确认」；不断言私有 DOM、CSS 或内部调用次数。
- 完成本地 focused tests、Workshop typecheck/lint/unit、resolver WASM、相关跨 workspace 测试、
  module boundary 与 Cloudflare build。随后在现有 Chrome/SillyTavern 会话中重新加载真实角色卡，
  自动处理、准备并应用 MOD，重新读取/重载后确认 package 已安装、Workshop 实现生效、legacy
  退出活动闭包、八项内容已确认且 ledger 由 v1 通过成功 apply 自然升级为 v3。
- Scripts Tavern controller/durable reader 与 Workshop Worker/UI 是同一真实链路的两个独立交付单元，
  因此 Preview Scripts release 和 Workshop Cloudflare Preview deployment 都属于必要交付。发布前
  分别执行 dry-run/identity 检查，发布后核对公开 asset/endpoint 与 real-host reload；不制造新的
  Registry generation，不清空 DB/R2，不发布 Production。
- Scripts 只向用户主动打开的、经过 `exactOrigin()` 约束且固定导航至 Workshop configuration route
  的 iframe 委派浏览器 LNA 权限。复用 term-widget 与 Workshop host 共同拥有的 browser-safe
  permission constant，保持兼容顺序 `local-network-access`、`local-network`、`loopback-network`；
  `allow` 只授予子框架发起权限请求的资格，grant/deny 仍完全由 Chrome 管理，不自建重复授权 UI。
- authenticated immutable ReleaseDocument 继续从签名 Objects URL 直接读取并验证 length/hash，browser
  fetch 保持 `cache: 'force-cache'`，对象 CDN 保持一年 immutable。LNA 拒绝作为 transport failure
  失败关闭；不得以 `no-cache`/`reload`、权限绕过或同源 relay 掩盖权限边界。

## [S3] Out of Scope

- 不扫描 Character 内容、不自动补 package dependency，也不按 package 名称、类型或组件 ID
  特判「勇敢妞妞」或角色池；发布者声明仍是唯一依赖意图。
- 不建立通用 override/patch、任意 implementation framework、dual writer 或 staged migration；历史
  reader 只覆盖已证明能从 Tavern 独立生命周期进入当前 reader 的严格落盘形状。
- 不改变八项 Regex 的 UUID、名称、运行开关、Prompt Template 正文契约、Tavern ledger ownership
  或 Controller CAS/readback 安全边界。
- 不手工删除、改写或重建现有 Tavern worldbook，不以 rebaseline 掩盖 ownership；真实 apply 是
  唯一写回路径。
- 不建立同源 Registry/ReleaseDocument 中继，不把 public immutable Objects 转为每次网络重验，也不
  给用户设置代理/DNS 作为产品前置条件。浏览器原生 LNA grant/deny 是唯一新增权限边界。
- 不修改 Wiki、Production 环境或 Production Registry/R2/数据库，不 push 或合并分支。

## Tasks

- [x] T1: 建立 resolver/proposal 失败回归 — acceptance: 真实 WASM + v5.3 代表闭包证明显式 MOD dependency 选择 Workshop implementation、排除 legacy，普通 disabled dependency 仍返回 hard-boundary 诊断；proposal 组合回归覆盖 component/package 原子提交与 undo (covers: S2.1, S2.6)
- [x] T2: 重基线 resolver request/result 与原子 proposal commit — acceptance: resolved result 同时携带严格 component/package selections；implementation 由 solver closure 选择并与 hydrated package 一次提交，无 dependency 时保留当前选择，非法/重复/跨组 result 无状态提交 (covers: S2.1, S2.3; depends: T1)
- [x] T3: 修复 alternative content 的 interaction 投影 — acceptance: 已验证 peer 显示「当前使用另一实现」，被 proposal 选中的 target next content 为 exact，真正 unknown 仍显示「内容无法确认」，entry/node/accessibility 使用同一事实 (covers: S2.2; depends: T1)
- [x] T4: 分离普通诊断证据与 semantic conflict — acceptance: ordinary disabled dependency UNSAT 的完整 projection 不抛异常、显示 blocked 且 minimumConflict 为 null；真实 conflict 仍产生 bounded minimum set (covers: S2.4; depends: T1)
- [x] T5: 恢复 durable ownership 与 snapshot blocking diagnostics — acceptance: 严格读取 v1/两种 v2/v3、只写 exact v3、保留完整 nullable ownership；真实 v1 envelope 回放成功；capture diagnostics 阻断 plan，已知 bridge error 不再冒充引擎异常 (covers: S2.4, S2.5)
- [x] T6: 收口私有 artifact 与 warning verdict 边界 — acceptance: octet-stream R2 read仍由 capability 验明逻辑 DYMOD；Redis raw response 由 owning decoder 解析；warning-only verdict 在 Picker/Worker 一致可应用 (covers: S2.4, S2.5)
- [x] T7: 完成本地工程门禁 — acceptance: focused/full tests、三包 typecheck/lint、WASM artifact、production module boundaries、diff check 与 Cloudflare build 全部通过 (covers: S2.6; depends: T2-T6)
- [x] T8: 完成真实 Chrome 安装验收 — acceptance: SillyTavern 中自动处理、准备、应用、重新读取/重载后 package 已安装；Workshop implementation 活动、legacy 退出、八项内容已确认、ledger 成功写为 v3 (covers: S2.3-S2.6; depends: T7)
- [x] T9: 发布并验证两个 Preview delivery units — acceptance: Scripts Preview release 与 Workshop Cloudflare Preview dry-run/deploy 成功；公开资产和 endpoint 运行新 artifact；既有 Registry generation 只读校验不变，未清空或重建 DB/R2 (covers: S2.6; depends: T7)
- [x] T10: 完成独立审查与交付记录 — acceptance: reviewer 无未解决 critical/high finding；spec 记录 reviewed range、验证、发布和真实宿主证据，最终只提交文档 (covers: S1, S2; depends: T8, T9)
