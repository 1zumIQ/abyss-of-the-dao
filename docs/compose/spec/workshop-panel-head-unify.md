---
feature: workshop-panel-head-unify
status: delivered
updated: 2026-08-12
branch: compose/workshop-management-mobile-nav
commits: d8de9fb5d..working-tree # 交付时尚未提交;提交后回填
---

# Workshop 面板头部统一

## Report

**What was built** — 新建 workshop 全局头部原语:`apps/workshop/src/modules/shell/ui/WorkshopSectionHead.tsx` 组件 + `primitives.css` 的 `.c-section-head*` 全局类。布局统一为 graph 基准的两行 grid(title / 右侧 actions / 跨整行 meta 三槽),标题统一 h2 + `text-xl/650/-0.015em`,`compact` 变体(text-md 标题 + xs 描述)服务 dock、文件选择卡等 chrome 场景;移动端 40rem 下统一单列堆叠。Badge/Button 一律使用 `@daoyuan/ui` 标准 variants,卡片级局部缩小徽章全部移除;tooltip 维持原生 `title`。

三张卡全部迁移:依赖关系(`LocalPreviewGraph`)、调整内容(`LocalPreviewUnifiedDiff`)、组件卡(`LocalPreviewNodeInspector`,去除自带面板边框/背景,开关/锁定/移除/还原按钮组进 actions 槽,消息槽进 meta 槽,空态改为与 graph 一致的虚线占位)。dock 头部与文件选择卡头顺带收敛到同一原语(本地类仅保留 padding/border 容器职责)。被取代的局部头部 CSS(`previewGraph__head`、`unifiedDiff__head`、`nodeInspector__head` 及配套规则)全部删除,模块边界配置注册了新入口与 `local-preview.components -> shell.ui` 边。

**Verification** —
- `vitest run src/modules/local-preview src/modules/shell`:59 文件 / 452 测试 PASS(含 inspector/graph/panel 既有行为测试)
- `eslint`(变更目录 + 边界配置,`--max-warnings=0`):PASS
- `pnpm --filter @daoyuan/workshop typecheck`(4 个 tsconfig):PASS
- `pnpm validate:module-boundaries`:PASS(3310 sources)
- `pnpm check:root`:PASS
- Playwright 截图目视(1280px / 390px,空态 + 已读卡状态):三卡与文件选择卡头部风格统一,无布局回归;dev 环境无 registry 数据,有内容的 inspector 未做页面级目视,由单元测试覆盖
- 独立 reviewer 复审:5 项验收全部满足,无 critical;3 个 minor(未用的 `level` prop、dock live region 条件挂载、版本徽章 tabular-nums 丢失)已修复并复验

**Journey log** —
1. 组件归属选择 `shell/ui` 全局原语而非 `packages/ui`,符合「两个以上交付单元消费才入 packages/*」的边界约定;跨模块深引用必须在 `tooling/verification/module-boundaries/config.ts` 同时注册入口与依赖边,否则 `daoyuan-boundaries/path-imports` lint 失败。
2. 复用方有隐藏的 a11y 契约:文件选择卡的 description 需 `id` 供 `aria-describedby`,dock 的状态行需常驻 `aria-live` region——原语 props(`descriptionId`/`descriptionAriaLive`,且空字符串也挂载)是被这些契约驱动的,不是凭空设计。
3. `data-compact` 的 filePanel 用后代选择器覆写 `.componentHead`,迁移时保留原模块类名作为 `className` 叠加,旧覆写继续生效,避免改动网格布局逻辑。

## [S1] Problem

Workshop「本地配置预览」页的三张卡片(依赖关系 `previewGraph`、组件/节点检查器 `nodeInspector`、调整内容 `unifiedDiff`)在头部布局、容器装饰、标题层级、Badge/Button 用法上各自分叉:

- 容器三种处理:graph 裸 section、inspector 自带边框+背景面板、diff 上下发丝线。
- 头部三种布局:graph 两行 grid(title/stats/counts)、inspector 单行 wrap flex(标题+多个 Badge+开关+按钮组)、diff 单行 flex(仅标题+counts)。
- 标题层级 h2/h3 混用,kind/版本徽章是局部缩小定制样式。
- 同一模块内还有 dock 头部(`dockHead`)、文件选择卡头(`componentHead`)等近似但独立实现的头部模式。

分叉导致视觉不统一、用户明确反馈组件卡风格差,且同类改动需要多点维护。

## [S2] Design

### 目标

统一抽象出一套 workshop 全局「面板/头部」原语,三张卡与近似头部模式全部迁移到该原语;风格以目前最完整的 `previewGraph__head`(两行 grid:title / 右侧 counts / 可选 stats 行)为基准,**不采用** inspector 的单行 wrap 风格。容器统一为 graph 的裸 section 风格(无面板边框/背景容器)。信息密度保持 compact。

### 原语形态(workshop 全局,不进入 packages/ui)

扩展 `apps/workshop/src/modules/shell/ui/primitives.css` 的全局 `c-*` 原语系列,并配套一个轻量 React 组件(同模块下,如 `Panel.tsx` 或 `panel-head.tsx`),供 workshop 内各模块复用:

- `Panel`(section 容器):裸 section,仅 `display: grid + gap`,无面板边框/背景。
- `PanelHead`:两行 grid(`"title actions" / "meta meta"`),三个具名槽位:
  - `title`:标题(统一层级与字号,沿用现有 `text-xl / 650 / -0.015em` 标题规则)+ 可选紧贴标题的行内辅助元素(kind/版本等 Badge)。
  - `actions`:右上角统一操作区,Badge 计数与 Button 组混排,右对齐 wrap flex。
  - `meta`(可选,跨整行):graph 的 stats pill 行、inspector 的消息槽等副信息统一落在此槽。
- Badge/Button 统一使用 `@daoyuan/ui/badge`、`@daoyuan/ui/button` 现有 variants/sizes,不再新增局部缩小定制徽章;tooltip 统一用原生 `title` 属性(仓库无 Tooltip 组件,不新增)。
- CSS 沿用 workshop 约定:BEM 类名、`data-*` 状态变体、设计令牌(`--space-*`、`--text-*`、`--panel-*`、`--line-*`)、移动端仅 40rem/64rem 两档断点、尺寸用 rem/clamp。

### 迁移范围

1. 依赖关系卡(`LocalPreviewGraph` 头部):迁移到新原语,外观保持基准风格。
2. 调整内容卡(`LocalPreviewUnifiedDiff` 头部):迁移到新原语;其内部 `unifiedDiffGroup`/`unifiedDiffItem` 条目头不在本次范围内。
3. 组件卡(`LocalPreviewNodeInspector`):放弃自带面板容器(边框/背景/内边距)与单行 wrap 头;标题、kind/版本 Badge、启用开关、恢复默认按钮、操作按钮组统一进 `title`/`actions` 槽,消息槽落入 `meta` 槽。
4. 顺带收敛的近似头部:dock 头部(`dockHead`/`dockTitleLine`)、文件选择卡头(`componentHead`)等迁移到同一原语或共享同一套样式规则;逐处评估,无法自然套用的保留并记录原因。

### 样式方向

允许在统一过程中调整风格细节(间距、对齐、徽章组合),目标是精致、紧凑、高信息密度;以 graph 头为基准,不做大面积视觉重设计。统一后删除被取代的局部头部 CSS(`previewGraph__head`、`unifiedDiff__head`、`nodeInspector__head` 等)与重复规则。

## [S3] Out of Scope

- 不改动卡片主体内容:graph canvas/交互、diff 条目渲染、inspector 表单与业务逻辑。
- 不修改 `packages/ui` 现有组件,不新增 Tooltip 组件。
- 不改路由、数据流、embed 模式行为等任何功能契约。
- 不做 workshop 全站视觉重设计;其它非头部区域不动。

## Tasks

- [x] T1: 在 `apps/workshop/src/modules/shell/ui/` 建立统一面板原语(`primitives.css` 的 `c-panel*` 规则重写/扩展 + 轻量 `Panel`/`PanelHead` React 组件,含 title/actions/meta 三槽)— acceptance: 组件导出可被 local-preview 模块引用,Storybook 式手工渲染(或页面内临时挂载)下三槽布局与 graph 基准头一致 (covers: S2)
- [x] T2: 迁移依赖关系卡头部到新原语并删除 `previewGraph__head` 等被取代 CSS — acceptance: 页面依赖关系卡外观保持基准风格,counts/stats 行正常,`local-preview-visuals.module.css` 中对应规则移除 (covers: S2; depends: T1)
- [x] T3: 迁移调整内容卡头部 — acceptance: 调整内容卡头部与依赖关系卡结构一致,`unifiedDiff__head`/`__counts` 规则移除 (covers: S2; depends: T1)
- [x] T4: 迁移组件卡:去除面板容器与单行头,开关/按钮组/Badge/消息槽进入统一槽位 — acceptance: 组件卡不再有自己的面板边框背景与局部缩小徽章,所有操作可用,选中/切换/恢复默认行为不变 (covers: S2; depends: T1)
- [x] T5: 收敛 dock 头部、文件选择卡头等近似模式 — acceptance: 可迁移的头部均使用统一原语/规则,保留者记录原因;无重复头部 CSS 残留 (covers: S2; depends: T1)
- [x] T6: 验证:`pnpm check`(typecheck+lint)、workshop 构建、本地页面目视检查(桌面+移动宽度)三卡与收敛头部 — acceptance: 检查通过,目视无回归,记录验证命令与结果 (covers: S2; depends: T2, T3, T4, T5)
