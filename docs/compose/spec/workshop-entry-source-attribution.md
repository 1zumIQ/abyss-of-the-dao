---
feature: workshop-entry-source-attribution
status: in-progress
updated: 2026-08-29
branch: preview-cf
commits: pending
---

# Workshop Entry Source Attribution

## Report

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

- [ ] T1: 原子重基线包级 display name 所有权 — acceptance: 新装与保留包都把签名作品名写入必需的 current Ledger/snapshot 字段，缺失或非法值失败关闭，且不存在 nullable/default/旧 reader/alias（covers: S2.1, S2.4）
- [ ] T2: 扩展 Workshop Entry API 当前快照 — acceptance: 每个合法 entry 含冻结的 `packageDisplayName`，它参与 entry revision，而 image-only 变化继续复用 entry snapshot；公开调用仍不扫描或查询（covers: S2.2, S2.4; depends: T1）
- [ ] T3: 渲染右对齐来源署名 — acceptance: Workshop record 显示 `——「作品名」` 并使用 attribution 专属右对齐样式；普通 Wiki summary 及 alternatives 切换行为保持正确（covers: S2.3, S2.4; depends: T2）
- [ ] T4: 完成验证与独立复杂度审查 — acceptance: 聚焦测试、相关 typecheck/lint、module boundaries、根检查/构建均有新鲜结果；fresh reviewer 对规范、正确性、数据完整性、一致性与复杂度分别给出结论，critical findings 全部关闭（covers: S2.4; depends: T1, T2, T3）
