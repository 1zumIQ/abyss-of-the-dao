---
feature: workshop-entry-markdown-resource-closure
status: delivered
updated: 2026-08-27
branch: dev-cf
commits: 7607a04c2a32ed54a19314ee33f7cc6d28b11efb..0acdc9a07d129492c8fbe93b8ab4d296feb9f6dc
---

# Workshop Entry Markdown Resource Closure

> 发布状态修订（2026-08-30）：Workshop 已发布。本文的 first-release/current-only 说明只记录当时交付背景；后续 contract 演进遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

- Built: README 与全部非 Regex Worldbook/Character `worldbook.content` 现共用一个受控
  package-root Markdown 资源语义，贯通 Draft preview/rewrite、Validation、发布 compiler、archive
  closure、Tavern hostile reader 与公开详情 release allowlist；正文问题导航由真实视图 owner 切回
  source 并聚焦 CodeMirror。
- Verified: 相关目标测试先后 150 与 61 项通过；Workshop 3912 项、Catalog 201 项、Verification
  workspace 104 项通过；module-boundary 验证覆盖 3484 个 source；Cloudflare 根构建 5/5；最终
  pre-commit affected gate 38/38。
- Reviewed: 独立审查首次发现公开详情仍以 gallery 限制正文图片、Tavern reader 未扫描 entry
  Markdown；补回归时又暴露 archive closure 同类缺口。三处均在当前版 owner 内闭合，最终复审对
  spec compliance、correctness、codebase consistency 均无 critical 或 actionable finding。
- Boundaries: 未执行 push、deploy、release、远端写入或数据库/R2 rebaseline。

## [S1] Problem

Worldbook 与 Character 共用的 `worldbook.content` 已在编辑器和公开详情中按 Markdown
展示，但它尚未进入 README 已有的受控资源闭包。编辑预览会把相对图片路径解析为草稿图片，
Validation 却不检查这些路径，发布编译也原样保留正文；因此编辑时可见的图片会在公开页被
白名单隐藏，正文独占的资源还会被误报为未使用。资源重命名或删除同样只维护 README/CSS，
会让正文留下悬空路径。

切换到正文预览后，CodeMirror 源文控件会被卸载。条目问题列表仍按字段 ID 直接聚焦，导致
正文问题在预览态点击后既不切回源文，也没有可聚焦目标。

## [S2] Design

### [S2.1] 一个包根 Markdown 相对路径语义

README 与嵌入 Worldbook/Character JSON 的 Markdown 正文共用一个 package-root virtual
source owner。合法资源引用必须是 NFC、POSIX、无 query/fragment、不能逃逸包根的相对路径；
安全 `http`、`https`、`mailto` 只允许作为链接，图片只能引用当前 package 的 managed image。
Raw HTML 统一失败关闭。内联与 reference-style Markdown 节点由既有 AST inspector/transformer
负责，不增加正则解析器或第二套 URL policy。

### [S2.2] Validation 拥有提交前资源诊断

资源分析遍历每个非 Regex entry 的 `content.worldbook.content`，以 entry locator 与 Markdown
text range 报告 raw HTML、危险外链、越界路径和悬空资源。合法正文资源加入同一个
`referencedAssetIds`，共同参与图片数量、字节与 unused-assets 规则。README、entry content 与
CSS 继续由一个 bounded analysis 结果结算，不增加独立校验状态机。

### [S2.3] 发布编译拥有唯一 immutable URL 改写

`.dymod` 编译在构造每个 Worldbook/Character 当前版 JSON 前，使用同一受控 Markdown policy
把合法相对 link/image destination 改写为该 release 已验证 Blob 的 immutable HTTPS URL，并把
引用加入现有 artifact closure。正文、entry image metadata、README 与 CSS 仍在一次纯编译中
原子完成；archive closure 与 Tavern transport hostile reader 独立复验同一 compiled Markdown
闭包，任一引用非法或悬空时不产生部分输出。公开条目详情从同一已验证 ReleaseDocument 投影
release 级 immutable asset URL allowlist，不再把 entry gallery metadata 当作正文资源 authority。
Workshop 首发 current-only closure 直接只写最终形状，不新增 schema 版本、历史 reader、alias、
dual write 或 migration。

### [S2.4] Authoring 生命周期保持引用闭包

共享 Markdown 预览使用同一个 package-root resolver，只加载当前 Draft descriptor 精确匹配的
资源；受管相对链接也指向 authenticated Draft preview，非法或悬空引用显示阻止态。资源重命名
与删除在现有原子 Draft mutation 中同步改写 README、全部非 Regex entry content 与 CSS，并把
真实变化的 entry 纳入 Draft slice 通知；不增加独立保存 API 或客户端资源状态。

### [S2.5] 正文视图拥有可恢复焦点

WorldbookFields 继续拥有 source/preview 状态与 CodeMirror ref，并暴露最小的正文聚焦 handle。
跨组件的问题导航通过该 owner 请求“切回 source 后聚焦”，普通字段仍沿用现有 DOM field-ID
导航。相同 handle 也服务外部 validation text-position 导航，避免两套切换/聚焦流程。

## [S3] Out of Scope

- 不接受 external/data/script 图片，不允许 raw HTML，也不放宽 package resource path schema。
- 不修改 Regex 内容、第三方 SillyTavern 格式或已发布历史 artifact 的读取方式。
- 不执行 Preview/Production 数据清理、rebaseline、部署、发布、push 或任何远端写入。
- 不新增通用 Markdown 框架、资源 registry/facade 或额外协议版本。

## Tasks

- [x] T1: 扩展共享 Draft rewrite 与 Validation resource analysis — acceptance: Worldbook/Character 正文的合法相对引用参与 used/quota closure，非法/raw HTML/悬空引用带 entry locator 失败；资源 rename/delete 原子维护所有正文 (covers: S2.1, S2.2, S2.4)
- [x] T2: 扩展 `.dymod` 当前编译投影 — acceptance: inline/reference-style 正文资源改写为 exact verified public URL，archive/Tavern reader 独立闭合正文独占资源，公开详情按 release allowlist 渲染，非法引用不产生部分输出，README/CSS 既有行为保持 (covers: S2.1, S2.3; depends: T1)
- [x] T3: 收敛 authoring preview 与正文焦点 owner — acceptance: 预览只解析同契约受管资源，预览态点击正文问题或外部 text-position 导航会切回源文并聚焦正确位置 (covers: S2.4, S2.5)
- [x] T4: 完成相关单元/集成、类型、lint、边界与构建验证并独立审查 — acceptance: 所有验收项有 fresh PASS 证据，review 对 spec compliance、correctness、codebase consistency 均无 critical finding (covers: S2.1, S2.2, S2.3, S2.4, S2.5; depends: T1, T2, T3)
