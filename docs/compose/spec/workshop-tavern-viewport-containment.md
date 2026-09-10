---
feature: workshop-tavern-viewport-containment
status: delivered
updated: 2026-09-10
branch: codex/workshop-tavern-viewport
commits: aaba4721a50d172f661347f8b486288a0b251dbb..6fe133b534f888898e80453020b232e975ff6dce
---

# Workshop Tavern 视口与容器尺寸约束

## Report

**What was built** — Workshop 的 Scripts host 现在以外层实际可用空间约束 dialog、iframe
和恢复卡。移动端填满宿主分配的容器；桌面保留原有首选尺寸、居中、圆角和阴影，并在空间
不足时收缩。恢复卡继续复用既有滚动与关闭/重载流程。生产变更仅为现有 CSS 的 11 行新增、
3 行替换，没有新增运行时依赖、监听器、设备分支、协议或抽象层。

浏览器回归复用真实 bootstrap/controller、桥接客户端与共享 MobileShell，在本地小型宿主
边界中验证安全区、横屏、动态高度缩小/恢复、普通手机/桌面和受限恢复操作。测试随既有
`pnpm test:e2e:workshop-runtime` 执行，不依赖第三方 checkout 或远端服务。

**Verification** — 以下命令均读取到最终退出状态：

- 修复前 `pnpm exec playwright test --config e2e/workshop-runtime.playwright.config.ts workshop-tavern-viewport --project chromium -g 'safe-area'`
  — 预期失败 1/1；真实 bridge 已 ready，iframe 可见范围断言失败。
- `pnpm test:e2e:workshop-runtime` — PASS，32/32，Chromium 与 WebKit；包括既有运行时升级回归。
- `pnpm exec playwright test --config e2e/workshop-runtime.playwright.config.ts workshop-tavern-viewport`
  — 最终测试代码 PASS，8/8；导航切换、页面关闭、恢复重载/关闭可用，成功场景无 pageerror。
- `pnpm --filter @daoyuan/scripts exec vitest run --config vitest.config.ts src/modules/workshop/tavern/runtime/host.test.ts`
  — PASS，52/52。
- `pnpm --filter @daoyuan/scripts typecheck`、`pnpm --filter @daoyuan/workshop typecheck`、
  `pnpm --filter @daoyuan/e2e typecheck` — PASS。
- `pnpm --filter @daoyuan/scripts exec eslint src/modules/workshop/tavern/runtime/host.ts --max-warnings=0`
  及 `pnpm exec eslint e2e/cross-zone/workshop-tavern-viewport.acceptance.ts e2e/workshop-runtime.playwright.config.ts apps/workshop/tooling/e2e/workshop-viewport-fixture.tsx --max-warnings=0`
  — PASS。
- 实现提交的 `pnpm check:affected` 钩子 — PASS，37/37 tasks（23 cached）；Scripts 733 tests / 63 files、
  Workshop 4608 tests / 552 files、Workflow 9 tests / 8 files、Cloudflare Workers 41 tests / 7 files。
- 本地 `/tmp/daoyuan-ios-layout-probe.cjs` 补充实验 — PASS，真实 TauriTavern
  `3a8c5401c859ac15ac11f3339846360615232896` 接管代码 + 当前 host/shared-shell CSS。
  两种浏览器的受控 402×874 视口、62/34 安全区下，iframe 从 874 高、底边 936 收敛至
  778 高、底边 840，与宿主可用边界一致。测试截图完成目视检查。
- 独立审查完整实现区间 — PASS；规格符合性、正确性、代码一致性和新增复杂度均通过，
  无可操作问题。`git diff --check` — PASS。

未执行整站 Cloudflare/Vercel 构建；本次没有改动部署、路由或跨单元协议，实际 Scripts
bootstrap/controller 在浏览器套件中构建并执行。未在原生 iOS 26.5 模拟器现场复验，
未推送、部署或发布 CDN；测试截图为隔离边界页面，不代表完整产品视觉验收。

**Journey log**

1. 先以真实 bridge ready 后的 iframe 越界建立失败回归，再修改 owning host 的尺寸关系。
2. `third-party/TauriTavern` 为忽略的本地 checkout；提交测试仅模拟宿主可用矩形，真实
   接管代码作为独立本地补充证据，避免引入不稳定的测试依赖。
3. React fixture 放在 Workshop 自有 tooling，复用已声明依赖与类型检查；现有 shell CSS
   由测试服务器读取，不为测试扩张生产 public-entry 策略。
4. 独立审查确认浏览器/iframe 测试设施的规模与缺陷机制相称，无需提取通用框架或重复
   CSS 文本单元测试。

## [S1] Problem

TauriTavern 的移动端弹层接管会把 Workshop 外层弹窗缩进安全区，但内层 dialog
仍以 `100dvh` 布局。iframe 因而超出宿主可见范围，其固定底栏被截断；横屏存在同类
宽度风险。现有普通酒馆 fixture 不包含宿主安全区接管，未覆盖此问题。

## [S2] Design

- Scripts host 继续拥有遮罩、dialog、iframe 和恢复卡。外层的实际内容空间是内层
  尺寸上限；Grid 轨道允许收缩，dialog 和 iframe 不以其内容最小尺寸撑破外层。
- 移动端填满可用容器，桌面保留现有居中、圆角、阴影和首选尺寸，但受可用空间约束。
  安全区由宿主已有布局处理，本次不增加 UA 分支、尺寸监听器或跨窗口协议。
- 恢复卡在受限高度下可滚动，关闭/重载可达。成功态仍由 Workshop 页面自身的
  shell 提供导航；不复制导航，不改变握手、焦点和会话关闭的实现。
- 提交的浏览器回归使用真实 Scripts bootstrap/controller，宿主边界以小型 fixture 提供
  安全区矩形，页面边界复用现有桥接和共享 shell 能力。另用本地 TauriTavern 的真实
  移动端接管代码做补充复现；提交的测试不依赖 gitignored 第三方 checkout。断言
  可见范围、导航可点击和恢复操作可达，不断言 BEM 名称或精确 CSS 数值。
- WebKit 与 Chromium 验证非零安全区、横屏、可用高度动态缩小和恢复；普通酒馆手机
  与桌面也保持内容可见。测试中的安全区/高度输入是受控条件，不冒充模拟器现场测量。

## [S3] Out of Scope

不修改 TauriTavern 第三方源码、Workshop 页面视觉设计、认证、持久化或跨进程协议。
不推送、部署或发布 CDN。原生 iOS WebView 的现场安全区数值与键盘策略不由桌面
Playwright 模拟结果替代；独立页面和 iframe 的额外安全区留白不作未经证实的改动。

## Tasks

- [x] T1: 增加宿主布局回归 — acceptance: 修复前浏览器测试因 iframe/导航越界失败，覆盖安全区与受限容器 (covers: S2)
- [x] T2: 统一容器尺寸约束 — acceptance: 移动端与桌面 dialog/iframe 不超出可用空间，恢复操作可达，保留既有外观和会话行为 (covers: S2; depends: T1)
- [x] T3: 验证并独立审查 — acceptance: 两种浏览器通过布局/交互回归，相关静态与单元检查通过；审查分别判断规格、正确性、一致性与复杂度 (covers: S2; depends: T2)
