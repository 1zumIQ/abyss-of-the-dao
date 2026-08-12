---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-12
branch: dev-cf
commits: be2fa3193d645b64416e98d23649b400a5c1b43e..2447685eae702101491c955dfa88d525be53eac6
---

# 移动端画像切换弹窗高度稳定性

## Report

**What was built** — 移动端人物 modal 外框现在固定使用统一的 `94dvh` 高度预算，不再跟随画像比例参与高度动画。画像切换仍由媒体区域按当前比例执行原有高度动画和图片交接，内部可滚动内容区吸收剩余空间；竖向 portrait switch 与 preview 因此外框和定位基准稳定，不再随整张 modal 上下闪烁跳动。桌面端比例驱动的横向宽度重排、路由滑动/淡入淡出、预览动画均保持原样。

**Verification** — 修复前以 `PLAYWRIGHT_BASE_URL=https://daoyuan.mayuworld.com pnpm exec playwright test e2e/modal-portrait-switch.spec.ts --project=chromium-mobile --grep 'mobile modal frame stays stable'` 运行新增回归用例，按预期 FAIL 并测得 modal top 位移 `77.46875px`。修复后以本地 Cloudflare Wiki 运行完整 `e2e/modal-portrait-switch.spec.ts`，3/3 PASS（稳定外框、竖向 rail/触摸拖动、短暂 preview/variant stack）；相关组件测试 3 文件 / 103 测试 PASS；Wiki typecheck、Wiki lint、根 typecheck 与 E2E ESLint PASS；`390×844` 浏览器视觉检查 PASS。pre-commit 全量 affected gate 中 1544 条 Wiki 测试断言全部通过，但两次都由未改动的 `useModalRouteSession.test.tsx` RAF mock 在全量并行结束时触发 `Maximum call stack size exceeded` 未处理错误；该文件单独运行 29/29 PASS，记录为 `PRE-EXISTING/full-suite-only`。独立 reviewer 对 `be2fa3193..2447685ea` 的规格符合性、正确性与代码库一致性审查通过，无 critical。

**Journey log** —
- 线上 `390×844` 复现显示第 8 张与第 1 张画像会让 modal 高度在约 `793px` 与 `730px` 间变化，同时顶部从约 `20px` 移到 `44px`；较矮地址栏视口可能因双方同时命中媒体高度上限而掩盖问题。
- 根因是画像比例变量同时驱动媒体区域和 backdrop 居中的外框高度；稳定外框、让可滚动内容吸收余量即可保留媒体动画而切断文档流跳动。
- 新增 E2E 在修复前线上版本可靠失败，修复后对动画中约 `100/250/500ms` 三个采样点验证 modal top/height 稳定，同时确认媒体高度实际变化。
- 完整 Wiki 并行测试的 RAF mock 栈溢出连续复现，但目标文件单跑稳定通过，且变更没有触及滚动锁或测试 mock；未把无关测试基础设施修复扩入本特性。

## [S1] Problem

移动端竖向画像选择器切换不同比例的画像时，画像区域的比例动画同时驱动外层 modal 高度变化。modal 由 backdrop 居中，因此每一帧高度变化都会重算整张 modal 的纵向位置，并重绘其中的竖向画像选择器与预览。全屏竖屏视口给画像区域留下更大的高度区间，问题尤其明显；地址栏压缩视口后，不同比例可能同时命中同一个高度上限，因而偶然不出现。

桌面端按画像比例调整媒体/内容横向分栏宽度属于既有设计，不在本问题范围内。

## [S2] Design

- 在 `max-width: 45rem` 的移动端断点内，人物 modal 外框固定使用现有 `94dvh` 视口预算；画像切换不再改变外框高度或其在 backdrop 中的位置。
- 画像媒体区域继续根据当前画像比例更新高度，并保留现有高度动画与图片交接动画。外框内剩余空间由既有可滚动内容区吸收，不新增 JavaScript 测量或重复状态。
- 展开态、收起态与展开/收起过渡共用同一外框高度；收起态仍使用现有媒体高度和内容滚动锚点。
- 外框 transition 不再包含 `height`，避免固定布局容器被提升为高度动画层；桌面端现有宽度过渡、路由滑动/淡入淡出以及画像媒体动画保持不变。
- 用移动端浏览器布局测试切换李铭两张比例不同的画像：媒体区域高度必须发生变化，而 modal 的 top 与 height 在动画完成前后保持稳定。既有竖向选择器、触摸预览与收起态几何测试继续通过。

## [S3] Out of Scope

- 不修改画像/预览动画的时长、缓动、视觉层级或自动消失行为。
- 不改变桌面端 modal 的比例驱动宽度重排。
- 不改变画像 URL、选择状态、手势、全屏大图预览、收起锚点或内容数据契约。
- 不针对浏览器地址栏状态增加运行时探测或平台特判。

## Tasks

- [x] T1: 将移动端人物 modal 外框改为稳定视口高度，并从外框过渡中移除高度动画 — acceptance: 切换不同比例画像后 modal top/height 不变，媒体区域仍按比例过渡；展开/收起行为保持可用 (covers: S2)
- [x] T2: 增加移动端画像切换布局回归测试并运行相关单元/E2E 验证 — acceptance: 自动化证明媒体高度变化而 modal 几何稳定，既有竖向画像选择器与预览测试通过 (covers: S2; depends: T1)
