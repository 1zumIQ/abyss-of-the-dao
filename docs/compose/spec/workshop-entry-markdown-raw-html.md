---
feature: workshop-entry-markdown-raw-html
status: delivered
updated: 2026-08-29
branch: preview-cf
commits: 759a7d15b6863974c9072f93c097bb6b7c15f704..319c530f102c7f7878e96aafa6333f93238cf17d
---

# Workshop Entry Markdown Raw HTML

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — Worldbook 与 Character 的注入 Markdown 现在允许 raw HTML 作为不透明文本
贯通 Validation、发布 compiler、签名 archive closure 与 Tavern hostile verifier；既有 Markdown
link/image 受管资源解析和 immutable URL 改写保持不变。README 仍在四个独立边界失败关闭，全部
Workshop Web 预览/详情继续丢弃或转义 raw HTML。

**Verification** — 3 个核心文件 62 项聚焦回归、4 个展示/转换文件 36 项回归、Workshop 与
Catalog typecheck、相关 ESLint、3532 个生产 source 的 module-boundary validation 均通过；最终
`check:affected` 40/40，Workshop 524 个文件/4066 项与 Wiki 241 个文件/1613 项测试通过；
Cloudflare 根构建 5/5，`git diff --check` 通过。独立 reviewer 对 spec compliance、correctness、
codebase consistency 与 complexity 均无 critical 或 actionable finding。

**Journey log** —

- 旧契约测试先分别在 Validation、compiler、archive closure 按预期失败，证明阻塞不是展示层文案。
- 第一次 affected gate 被无关 Wiki `FortuneGallery` 并发波动拦住；该文件隔离 19/19 通过，完整
  affected gate 随后重跑 40/40。
- Cloudflare 构建只产生 20 个 Catalog `generatedAt` 时间差；逐字段验证后恢复了这些无关副作用。
- Raw HTML attribute 明确不进入 signed asset closure；Web consumer 也不新增 `rehypeRaw` 或 HTML
  sanitizer/renderer。

## [S1] Problem

Workshop 当前把所有 Markdown raw HTML 统一视为提交错误。Worldbook 与 Character 的
`content.worldbook.content` 实际是注入 Tavern 提示词的文本，作者会使用 XML/HTML-like 标签
组织上下文；这些标签当前在 Validation、发布编译、archive closure 与 Tavern transport
verification 四个边界连续失败，导致合法条目无法提交。

README 和公共条目视图属于面向浏览器的展示面，不能因为放宽注入文本而获得执行或渲染任意
HTML 的能力。

## [S2] Design

### [S2.1] 条目原始 HTML 是不透明的注入文本

全部非 Regex Worldbook/Character 条目的 `content.worldbook.content` 允许 Markdown AST 中的
raw HTML node。Validation 不再生成 `entry_markdown_raw_html_forbidden`；发布编译保留原始 HTML
文本，并继续只对 Markdown link/image node 执行既有受管资源解析与 immutable URL 改写。raw HTML
内部的 attribute、URL 或标签不进入图片/资源闭包，也不获得浏览器执行语义。

Workshop 尚未发布，因此删除失去所有者的 entry-only finding/compiler error code，直接保留一个
current-only 最终契约；不增加 alias、历史 reader、兼容分支、schema 版本或双写。

### [S2.2] 独立 artifact 边界接受同一最终契约

Archive closure 与 Catalog/Tavern hostile transport verifier 对条目 Markdown 接受 raw HTML，同时
继续复验 Markdown link/image 的 exact signed asset closure、安全外链规则和未声明资源失败条件。
原始 HTML 必须从 submission 经 compiler、签名 artifact、ReleaseDocument 到 Tavern material
保持可观察内容，不在任一边界被净化或改写。

### [S2.3] README 和公共渲染边界保持关闭

README 在 Validation、compiler、archive closure 与 transport verifier 中继续禁止 raw HTML。
Authoring preview、Review、Registry 详情与共享 Workshop `SafeMarkdown` 继续使用 `skipHtml`；本次不
引入 `rehypeRaw`，不执行、不输出也不为 raw HTML 建立 DOM。也不放宽 external/data/script 图片、
CSS `@import`、受管相对路径或资源闭包规则。

## [S3] Out of Scope

- 不允许 README raw HTML，不为 README 增加 HTML allowlist 或 sanitizer。
- 不在任何 Workshop Web UI 渲染或执行条目 raw HTML。
- 不解析 raw HTML attribute 中的资源引用，也不把它们加入 signed asset closure。
- 不修改 Regex 内容、第三方 SillyTavern 格式或既有 Draft/Release schema shape。
- 不执行 push、deploy、release、数据库/R2 操作或任何远端写入。

## Tasks

- [x] T1: 固化分层回归行为 — acceptance: Validation 接受条目 raw HTML；compiler 保留 raw HTML 并继续改写 Markdown 图片；签名 archive 与 Tavern verifier 接受并保留同一内容；README 拒绝断言仍通过 (covers: S2.1, S2.2, S2.3)
- [x] T2: 原子放宽所有 entry Markdown owner — acceptance: Validation、compiler、archive closure、Catalog transport verifier 只对 entry raw HTML 放行，删除失去用途的 entry-only error code，其余资源规则不变 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 验证安全展示边界与仓库一致性 — acceptance: SafeMarkdown/README raw HTML 丢弃行为通过，相关测试、typecheck、lint、module boundaries 与 affected checks 获得 fresh PASS，独立 review 无 critical finding (covers: S2.2, S2.3; depends: T2)
