---
feature: workshop-tavern-theme-sync
status: delivered
updated: 2026-08-18
branch: dev-cf
commits: ffca0530441a7797503b37d773cb4c90f61ba413..9ceab1c399acd0dc0bd99abf542cdb147828c630
---

# Workshop Tavern Theme Sync

## Report

**What was built** — Workshop Tavern 主题同步现在只响应可信宿主主题值的真实变化。连接订阅器使用 React 19 `useEffectEvent` 调用最新 `next-themes` setter，使 setter 身份变化不再成为同步触发源；因此 Workshop 用户可以在两次 Tavern 主题变化之间自由切换主题，而 Tavern 后续切换仍会覆盖为新的宿主主题。首绘 bootstrap、bridge 协议、主题持久化 API 与 Wiki 均未修改。

新增行为回归覆盖真实 `ThemeProvider`：首次宿主主题会应用，本地切换不会被旧宿主值回弹，后续不同宿主主题会再次同步。修复前测试按预期因 light 被重置为 dark 而失败，修复后通过。

**Verification** — 聚焦 Vitest `WorkshopTavernConnectionBadgeSlot.test.tsx` PASS（1 file / 2 tests）；聚焦 ESLint PASS；提交前完整受影响 gate PASS（42/42 Turbo tasks，Workshop unit 477 files / 3663 tests、workflow 8/8、Cloudflare workers 6 files / 15 tests、typecheck/lint）；module boundaries PASS（3398 production sources）；`git diff --check` PASS；独立 review 的规格符合性、正确性与代码库一致性均 PASS，无 findings。

**Journey log** — 1) 最初的“记录上次已应用主题”方案会额外维护镜像状态，不能直接表达 React 响应式边界，因此改用 React 19 `useEffectEvent`。2) 第一次失败测试先暴露 jsdom 缺少 `matchMedia`；补齐 `next-themes` 所需的最小浏览器夹具后，测试才以目标原因失败。3) 宿主主题值是 Effect 唯一响应式输入；setter 只是需要读取最新实现的非响应式操作。4) 二进制主题下，测试通过“本地切换两次后宿主切到另一值”同时证明区间内本地所有权与后续宿主覆盖。

## [S1] Problem

Workshop 嵌入 Tavern 后会在首绘前继承宿主主题，并在可信 Tavern 会话中接收后续主题变化。当前连接状态订阅器把 `next-themes` 的 `setTheme` 函数也列为宿主同步 Effect 的响应式依赖；用户在 Workshop 内切换主题后，该函数随主题状态更新而改变身份，Effect 因此以未变化的旧宿主主题再次执行，立即覆盖用户选择。

## [S2] Design

### S2.1 主题所有权

- Tavern 主题是外部输入：iframe 首次加载仍由白名单 `?theme=` bootstrap 在首绘前应用；可信 MessagePort 中 `theme` 值真正变化时，Workshop 跟随该新值。
- Workshop 主题按钮是本地交互：两次不同的 Tavern 主题输入之间，用户可自由切换亮色或暗色，`next-themes` 的内部状态更新、setter 身份变化和无关重渲染都不得重新应用旧宿主值。
- 不增加“是否跟随宿主”的持久化状态、时间闸门、设备分支或新的主题协议。下一次 Tavern 主题真正变化时，它仍作为新的外部输入覆盖当时的 Workshop 主题。

### S2.2 React 同步边界

- 保持 `WorkshopTavernConnectionStatusSubscriber` 对 bridge snapshot 的单一订阅。宿主 `inheritedTheme` 是同步 Effect 唯一的响应式输入。
- 使用 React 19 的 `useEffectEvent` 封装“把当前宿主主题写入最新 `setThemeMode`”这一非响应式操作，使 Effect 始终调用最新 setter，但 setter 身份本身不触发同步。
- 不修改共享 `useThemeMode` 的 API 或稳定性语义：`next-themes` setter 的身份变化属于依赖实现细节，不应迫使所有主题消费者承担兼容层。

### S2.3 行为验证

- 在真实 `ThemeProvider` 下渲染连接订阅器和一个用户可操作的主题切换入口，仅模拟可信 bridge 外部存储边界。
- 回归测试必须证明：首次宿主主题会应用；用户切换后旧宿主主题不会回弹；bridge 发布不同宿主主题后 Workshop 会再次跟随。
- 保留既有 bridge codec、身份校验和 host 主题观察测试；本次不重复测试协议解码或 Tavern 主题识别算法。

## [S3] Out of Scope

- 修改 Tavern 宿主主题识别、iframe 首绘 bootstrap、MessagePort schema 或会话身份验证。
- 为用户新增“永久覆盖宿主主题”偏好；宿主下一次真实主题变化仍有权同步 Workshop。
- 修改 Wiki、共享主题视觉令牌或任何部署配置；不执行部署或 Scripts 发布。

## Tasks

- [x] T1: 增加 Workshop Tavern 主题所有权回归测试 — acceptance: 测试在修复前因用户切换被旧宿主主题覆盖而失败，并覆盖首次继承、区间内本地切换、后续宿主变化三项可观察行为 (covers: S2.1, S2.3)
- [x] T2: 用 `useEffectEvent` 收窄宿主主题同步的响应式边界 — acceptance: Effect 只随 `inheritedTheme` 变化执行，始终调用最新主题 setter，且不新增协议、持久化状态或共享兼容层 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 运行聚焦测试、Workshop lint/typecheck 和变更完整性检查 — acceptance: 新增回归与既有相关测试通过，静态检查无新增错误，工作区 diff 仅包含本规格范围 (covers: S2.3; depends: T2)
