---
feature: workshop-preview-dock-compact-layout
status: delivered
updated: 2026-08-23
branch: preview-cf
commits: cbcd4b57ffe357bb0fd2ff1987034e12924b1832..7f83c0807771b4dc8e01b1b009d52e946e991255
---

# Workshop Preview Dock Compact Layout

## Report

### What was built

- Desktop 悬浮 dock 的自动处理、撤销、重置与完整预览入口统一进入 `WorkshopSectionHead.actions`；预览操作复用 bare 变体，收起状态可用，展开后不在 body 重复。
- `WorkshopPreviewGraphExplorer` 收敛为 graph surface 与节点详情的组合控制器；外层详情通过显式展示契约决定操作位置，并用 `afterGraph` 槽保持移动端既有“图 → 操作 → 节点详情”顺序。
- Desktop graph 使用 dock 自身 chrome，不再叠加 graph card；移动端弹层和完整配置页的既有操作位置、样式与行为保持不变。

### Verification

- Test-first regression: desktop 折叠状态操作测试先按预期失败 1/8；移动端选中节点后的键盘顺序测试先按预期失败 1/8。
- Targeted tests: `WorkshopPreviewPanel.test.tsx` 与 `WorkshopPreviewActions.test.tsx` 共 12/12 通过。
- Static checks: Workshop typecheck、Workshop lint、root lint、`git diff --check` 与 module boundaries（3453 production sources）通过。
- Fresh build: Workshop `build:cloudflare` 通过，仅保留既有 chunk-size warning。
- Repository hook: 最终实现提交正常通过 42/42 affected tasks；Workshop 主测试 504 files / 3868 tests、workflow 8/8、workers 18/18 通过。
- Review and acceptance: 用户完成桌面视觉验收；最终独立复核的 Spec compliance、Correctness、Codebase consistency 均通过，无 Critical 或待决问题。

### Journey log

- 在既有共享 head actions 所有权上继续组合预览级操作，没有新增平行操作实现或响应式分支组件。
- 首轮独立复核发现移动端选择节点后操作条被详情下推；用位置明确的 `afterGraph` 组合槽恢复原有视觉与键盘顺序。
- 回归测试通过真实 Tab 导航覆盖“已选择节点”分支，验证图节点控件之后先到预览操作，再到节点详情操作。
- 本地 3001 listener 与当前 worktree 匹配；浏览器扩展不允许本地文件上传，最终桌面布局由用户直接完成验收。

## [S1] Problem

Workshop 悬浮预览 dock 的“查看完整预览”操作已迁入头部，但依赖图之后仍渲染“自动处理”、撤销与重置组成的 `previewActions` 条状 footer。它在展开 dock 底部独占一行并重复 card chrome，既挤占依赖图空间，也让同一组预览级操作分散在头部和 body 两处。

## [S2] Design

- 将 desktop dock 的“查看完整预览”入口迁入现有 `WorkshopSectionHead` 右上角 actions 槽，与展开/收起按钮组成紧凑操作组；入口在 dock 收起和展开状态均可访问，展开后 body 内不再重复渲染 footer 操作行。内部导航复用 `WorkshopNavigationLink` 的 intent-prefetch 契约，常驻可见时不产生 idle RSC，hover/focus/touch 意图才预取完整配置路由。
- 共享详情组件以显式展示契约区分容器：desktop dock 关闭详情 footer，移动端依赖预览弹层继续保留底部“查看完整预览”入口，维持既有移动端导航能力。
- 将 desktop dock 的“自动处理”、撤销与重置操作也迁入同一个头部 actions 槽，并使用既有 bare 变体去除条状 card chrome；操作按状态按需出现，继续复用同一 `WorkshopPreviewActions` 组件、repair feedback 通道和禁用逻辑。共享依赖图控制器只负责图与选中详情，外层详情组件以显式 prop 决定是否在图后展示操作；移动端弹层保留原操作位置与样式，desktop body 不再重复渲染。
- desktop dock 的依赖图移除额外 padding、border、border-radius 与 background，直接使用 dock body 的间距和外层 dock chrome；移动端弹层的 graph card 外观保持不变。
- 保留现有 lazy-loading 边界、依赖图交互、诊断提示、自动处理、节点检查器、路由与响应式可见性。

## [S3] Out of Scope

- 不重设计完整配置预览页、移动端弹层、依赖图内部头部或节点画布。
- 不改变完整配置页和移动端弹层中 `WorkshopPreviewActions` 的位置、外观或交互。
- 不改变 Worker、session、view-model、路由和数据契约，不引入新依赖。
- 不调整悬浮 dock 的整体尺寸、定位、断点或展开状态逻辑。

## Tasks

- [x] T5: 补充 desktop dock 预览操作位置的行为回归 — acceptance: 有可用操作时，dock 收起状态即可访问操作；展开后同一操作不重复，移动端弹层仍可访问操作 (covers: S2)
- [x] T6: 将 desktop 预览操作迁入统一头部并收敛共享图控制器展示契约 — acceptance: desktop dock body 不再渲染 `previewActions` footer，自动处理、撤销和重置的既有行为及反馈不变，完整配置页与移动端弹层保持原布局 (covers: S2; depends: T5)
- [x] T7: 完成针对性验证与视觉检查 — acceptance: panel/actions 单测、Workshop typecheck/lint/module-boundaries/build 通过，desktop dock 右上角操作组和无重复 footer 经浏览器检查符合设计 (covers: S2; depends: T5, T6)
