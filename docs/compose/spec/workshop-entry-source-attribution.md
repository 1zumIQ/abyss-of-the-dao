---
feature: workshop-entry-source-attribution
status: delivered
updated: 2026-08-29
branch: preview-cf
commits: 991826ff82f9463d03cf2e0e96d82c39a544178c..c81982bf6888726405b66b4e15e9181342a4a5d7
---

# Workshop Entry Source Attribution

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### Delivered

- 将 Dymod 的签名 package `displayName` 作为必需字段原子写入 current-only Installation Ledger、
  captured snapshot、authoritative runtime entity 与 Workshop Entry Index；缺失或非法值沿现有严格
  codec 失败关闭，没有迁移、旧 reader、alias、默认值、双写或 schema-version bump。
- `DaoyuanWorkshopAPI.getEntry()` 的 current snapshot 现在为每个 entry 投影冻结的
  `packageDisplayName`。它参与既有 entry signature；作品名变化推进 revision，image-only 变化仍复用
  entry snapshot/revision。
- Workshop term record 精确显示 `——「{{packageDisplayName}}」`。共享 popover 使用窄
  `description | attribution` presentation discriminator 与语义化 `cite`；attribution 右对齐并采用较小
  字号和字距，普通 Wiki summary 保持原布局与行为。

### Verification

- 实现提交的 pre-commit affected graph：38/38 tasks 通过；Workshop unit tests 516 files、3932 tests
  通过。随后根级 `pnpm check` 50/50 tasks 通过，module boundaries 验证 3499 production sources 通过。
- 聚焦验证：Catalog unit 40 files、247 tests；Scripts unit 50 files、547 tests；Workshop apply-plan
  34 tests 与 local-preview runtime 32 tests；相关 Catalog/Scripts/Workshop typecheck、lint 均通过。
- 构建：`pnpm build:cloudflare` 5/5 tasks、`pnpm build:vercel` 5/5 tasks、
  `pnpm build:script --channel preview` 均通过。未部署、未发布、未 push。
- Chrome 使用真实 Preview bundle 与 current `DaoyuanWorkshopAPI.getEntry()` 链验收：桌面与
  390×844 移动 viewport 均显示精确署名；`cite` 存在、普通 summary 节点不存在、署名与卡片右边界
  对齐；Escape 可关闭，console 无 warning/error。临时 fixture 与静态服务已清理。

### Independent review

Fresh reviewer 只读审查冻结范围
`991826ff82f9463d03cf2e0e96d82c39a544178c..c81982bf6888726405b66b4e15e9181342a4a5d7`，
Critical / High / Medium / Low findings 均为零：

- Spec compliance：通过；T1-T4 的 current-only 数据链、API 投影与展示要求均实现。
- Correctness / security / data integrity：通过；来源保持为已验签 ReleaseDocument → Ledger → snapshot
  → runtime → strict Entry Index → escaped attribution 的单向闭合链，未放宽 URL、origin、auth 或写能力。
- Codebase consistency：通过；Catalog 继续拥有共享 contract/presentation，Scripts 继续拥有 Tavern 与
  Widget composition，没有 app-to-app import 或平行 owner。
- Complexity / no-overdesign：通过；新增复杂度仅为一个复用 schema 的必需字段、沿既有链路的一次投影、
  一个两值展示 discriminator 和一个 CSS modifier；没有兼容成本、第二状态机、metadata cache、远程
  lookup、renderer/skin framework 或不必要依赖。

### Journey

1. 从机械 fallback 反查到真正缺口是 Installation Ledger 丢弃已签名作品名，而不是文案本身。
2. 选择在 Workshop pre-launch closure 内原子重基线唯一当前契约，不引入历史 shape 兼容。
3. 复用现有 Entry Index materialization 与 popover presentation owner，避免第二套动态词条运行时。
4. Chrome 首次验收发现默认脚本构建只生成 prod 渠道；改用显式 Preview channel 后验证真实目标产物。
5. 冻结实现提交交给 fresh reviewer，分别关闭规范、正确性、一致性与复杂度审查。

## [S1] Problem

Workshop 动态词条没有 Wiki 简介时，term popover 当前把“当前角色已安装并启用的 Workshop
角色词条／世界书词条”放进普通 summary。它重复了动态索引已经成立的安装状态，语气机械，也让来源
提示与真实内容摘要使用同一种排版。

签名 Dymod / ReleaseDocument 已拥有 mod、DLC 的作品 `displayName`，但当前 Tavern Installation
Ledger 在应用时丢弃了这项包级元数据，`DaoyuanWorkshopAPI.getEntry()` 因而只能提供 entry
display name，不能给 term-widget 一条可信的作品署名。不得从 `packageId`、Worldbook 名称或 UI 文案
反推作品名。

## [S2] Design

### [S2.1] 安装所有权链保存唯一的作品名

在 Catalog 的窄 Dymod identity contract 中拥有一个规范的 package display-name schema，并让 Dymod
package identity、Tavern Installation Summary 与 captured snapshot 共同复用。每个 Ledger package
新增必需的 `displayName`，值只来自已经通过 Registry/签名校验且与目标 release 精确匹配的
ReleaseDocument package；保留当前 release 时复用 source Ledger 中同一个必需值。

Workshop first-release 的 Installation Ledger、snapshot 与 public entry projection 仍是 current-only
闭包：所有 producer、decoder、consumer 与 fixture 原子切换，不增加 nullable 字段、默认值、旧 reader、
schema version bump、alias、迁移、双写或从 marker/package ID 恢复的 fallback。缺失或非法作品名使现有
ownership / inventory 校验失败关闭。

### [S2.2] `getEntry()` 直接投影作品来源

authoritative Tavern scan 在每个已安装且启用的 Character / Worldbook runtime entity 上携带
`packageDisplayName`。现有 content runtime 的同一次 materialization 将它作为必需字段写入每个
Workshop Entry Index entry；共享 v1 codec 使用同一个窄 package display-name schema 解码并 deep
freeze。它参与既有 entry signature，因此作品名变化生成一个新 revision；图片单独变化仍复用 entry
snapshot/revision。公开调用不增加扫描、Registry 读取、lookup、缓存或第二状态机。

`getEntry()` 仍只返回批量 current snapshot，不公开 package type、publisher、summary、ReleaseDocument、
安装控制或写能力。字段命名为 `packageDisplayName`，与 entry 自身的 `displayName` 明确区分。

### [S2.3] popover 使用语义化来源署名

Workshop overlay 不再伪造普通 summary，而是生成精确文本：

```text
——「{{packageDisplayName}}」
```

Scripts 已有 `RegisteredTermRecord.source` 是 Wiki / Workshop presentation ownership 的唯一判据。
它在转换为共享 `TermPopoverRecord` 时把 Workshop 文案标记为一个窄的 attribution summary kind；
Catalog popover 根据该语义增加 modifier，并将署名右对齐。普通 Wiki summary 保持现有两行截断、字号、
间距与左对齐行为。切换同名 alternatives 时，同一个 popover 按当前 record 同步切换文本和样式。

该区分只属于共享 popover 的运行时 presentation contract，不扩展持久化 Wiki TermIndex schema，也不
增加 Workshop 专用 popover、HTML renderer、CSS skin、slot framework 或任意样式配置 API。

### [S2.4] Verification and complexity boundary

验证覆盖窄 package display-name schema、Ledger/current snapshot、apply 的新装/保留路径、authoritative
runtime scan、entry index encode/decode/deep freeze/revision reuse、公开 Host snapshot、term overlay 与
popover 普通/attribution 两种可观察展示。随后运行相关 workspace typecheck/lint、module boundaries、
根级检查及受影响构建。

冻结验证后的完整 diff，交给 fresh reviewer 分别审查 spec compliance、correctness / data integrity、
codebase consistency，以及新增复杂度是否仅为一个包级字段、一条既有投影链和一个语义化展示变体；
不得接受 provider framework、第二 metadata owner、兼容层或通用样式系统。

## [S3] Out of Scope

- 不从远端 Registry、exact embed route、packageId、marker 或 Tavern DOM 在 popover 打开时查询作品名。
- 不公开 package type、publisher、版本、安装状态、正文或其他作品 metadata，也不把署名拼进 badge。
- 不修改普通 Wiki summary 文案和布局，不新增第二 popover / matcher / observer / Workshop UI state。
- 不处理已发布协议或历史 Ledger；Workshop first-release closure 直接使用唯一最终契约。
- 不部署、不发布 Scripts/CDN、不写 Preview/Production 数据、不 push。

## Tasks

- [x] T1: 原子重基线包级 display name 所有权 — acceptance: 新装与保留包都把签名作品名写入必需的 current Ledger/snapshot 字段，缺失或非法值失败关闭，且不存在 nullable/default/旧 reader/alias（covers: S2.1, S2.4）
- [x] T2: 扩展 Workshop Entry API 当前快照 — acceptance: 每个合法 entry 含冻结的 `packageDisplayName`，它参与 entry revision，而 image-only 变化继续复用 entry snapshot；公开调用仍不扫描或查询（covers: S2.2, S2.4; depends: T1）
- [x] T3: 渲染右对齐来源署名 — acceptance: Workshop record 显示 `——「作品名」` 并使用 attribution 专属右对齐样式；普通 Wiki summary 及 alternatives 切换行为保持正确（covers: S2.3, S2.4; depends: T2）
- [x] T4: 完成验证与独立复杂度审查 — acceptance: 聚焦测试、相关 typecheck/lint、module boundaries、根检查/构建均有新鲜结果；fresh reviewer 对规范、正确性、数据完整性、一致性与复杂度分别给出结论，critical findings 全部关闭（covers: S2.4; depends: T1, T2, T3）
