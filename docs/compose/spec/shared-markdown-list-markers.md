---
feature: shared-markdown-list-markers
status: delivered
updated: 2026-08-26
branch: dev-cf
commits: 947c300aab32bdc00f1c0edc375f37d1309d9652..5d7d337f0e923361cb66d7665d85fcb90f9a923e
---

# Shared Markdown List Markers

## Report

**What was built** — Workshop public README、Workshop authoring preview 和 Wiki
Markdown 已继续复用同一个 `@daoyuan/ui/markdown.css` presentation owner。共享样式现在在
Tailwind Preflight 之后显式恢复 ordered list 的原生 `decimal` marker，并保留现有 unordered
`✦` marker、Grid 间距、嵌套缩进与 GFM task-list 的 markerless checkbox presentation。没有新增
app override、自定义 counter、兼容层、renderer 或依赖。

**Verification** — 新增真实 Wiki reader 回归先在旧样式下以 computed
`listStyleType: none` 失败，修复后精确证明 ordered `decimal`、nested unordered `✦`、所有直接子项
`display: list-item`，且页面横向溢出不超过 1px。Workshop public/authoring 与 Wiki renderer 测试覆盖
ordered、unordered、nested 和 disabled GFM task list；聚焦测试、`pnpm check` 47/47、修订提交的
affected gate 27/27、`pnpm build:cloudflare` 5/5 以及 `git diff --check` 全部通过。桌面与
390×844 移动端实页复验均显示序号和嵌套 `✦`，横向溢出为 0，console 无 warning/error；移动端设置
菜单完成打开与关闭交互。独立 reviewer 首轮指出 Workshop public task-list 与 E2E 断言过宽，补齐后
复审在规格符合性、正确性/安全性和代码库一致性上全部 PASS，无剩余 actionable finding。

**Journey log**

1. 源码与实页计算样式共同确认 Markdown parser 仍输出正确 `ol`/`ul`/`li`；根因只是 Preflight
   清除列表样式后，共享 CSS 只恢复了 `ul`。
2. 浏览器证明现有 Grid 没有把直接 `li` 改成 block，unordered `✦` 也仍可见，因此没有为假设问题
   删除布局或引入自定义 marker 实现。
3. 修复保持在唯一共享 presentation owner；Wiki 与 Workshop 无需各自补丁，也不涉及数据、API、
   sanitizer、route 或持久化契约。
4. 构建与 dev server 会因当前 catalog source drift 重写无关 generated snapshot；每次验证后都只撤回
   该命令生成的噪声，最终工作树保持干净。
5. 全程未 push、deploy、release，也未写 Preview/Production 数据、R2、Registry 或 Workflow。

## [S1] Problem

Workshop README preview and public Markdown render ordered-list items without
their numeric markers. Wiki uses the same shared Markdown renderer and stylesheet,
so its character and Lore readers have the same defect.

The shared stylesheet currently relies on browser list defaults for ordered
lists even though Tailwind Preflight resets `ol` and `ul` to markerless lists.
It restores the intended DaoYuan marker for `ul` but never restores the numeric
marker for `ol`. The Markdown parser still emits correct `ol`/`ul`/`li`
structure; the defect belongs to the single shared presentation owner.

## [S2] Design

### [S2.1] Restore native list semantics in the shared owner

Keep `@daoyuan/ui/markdown.css` as the only owner of neutral Markdown list
presentation for Wiki and Workshop. Explicitly restore decimal markers for
ordered lists and the existing DaoYuan marker for unordered lists after the
global reset. Ordinary list items must remain native list items so ordered
`start` values, nesting, copy behavior, and accessibility semantics continue to
come from HTML rather than a custom counter or generated-content implementation.

Preserve the existing Grid spacing, nested-list inset, and separation: browser
verification shows its direct children retain `display: list-item` and the
explicit unordered markers remain visible. GFM task lists remain intentionally
markerless with their current disabled checkbox presentation; they must not
inherit ordinary markers.

### [S2.2] Regression boundary

Add observable renderer coverage for ordered, unordered, nested, and GFM task
lists on Workshop public Markdown, Workshop authoring preview, and Wiki Markdown.
Add browser-level coverage against a real Wiki reader route whose content
contains ordered and nested unordered lists, because DOM-only tests cannot prove
that CSS markers survive Preflight and layout computation. The browser proof
must show non-markerless computed list presentation without horizontal overflow.

## [S3] Out of Scope

- Do not change Markdown source data, parsing, sanitization, URL handling,
  heading mapping, image policy, Registry/API/persistence contracts, or routes.
- Do not add app-specific Wiki or Workshop list overrides, compatibility
  selectors, custom counter state, duplicated renderers, or a styling framework.
- Do not deploy, push, release, or mutate Preview/Production data.

## Tasks

- [x] T1: Establish list regressions at renderer and browser boundaries — acceptance: focused tests cover ordered, unordered, nested, and task-list structure across Workshop public/authoring and Wiki, and the real Wiki reader browser test fails on the current markerless computed presentation (covers: S2.1, S2.2)
- [x] T2: Restore shared native list presentation — acceptance: the shared stylesheet explicitly restores ordered markers alongside the existing unordered markers, ordinary list items retain native marker generation and current spacing, and task lists remain markerless without app-specific overrides (covers: S2.1; depends: T1)
- [x] T3: Verify the integrated Wiki and Workshop surfaces — acceptance: focused renderer tests, the real-route browser regression, affected workspace checks, module-boundary validation, and the relevant production build pass; desktop and mobile visual checks show visible nested markers with no relevant console error or horizontal overflow (covers: S2.1, S2.2; depends: T2)
