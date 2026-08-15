---
feature: navigation-scroll-reset
status: delivered
updated: 2026-08-15
branch: dev-cf
commits: 738e4b4eb..5d4713199
---

# Navigation Scroll Reset

## Report

**What was built** — 通用组件 `ScrollToTopOnNavigation`（`@daoyuan/ui/scroll-to-top-on-navigation`），wiki 与 workshop 的 root layout 各挂载一次，补上 Next.js 16 在导航进入已预取的永久静态页面（`revalidate=false`，如 wiki 的 changelog / fortunes / lore）时缺失的"滚动到顶部"行为：push 导航后以 `window.scrollTo({ top: 0, behavior: 'instant' })` 同步归零，显式覆盖 changelog 页的 CSS smooth；回退/前进/`replace` 不干预，滚动恢复交由 Next.js。

push 与回退的区分（本次 amendment）：支持 `window.navigation` 的浏览器（全部现代浏览器）按历史条目 key 判定——push 创建新条目（key 从未见过）→ 滚动；回退/前进回到既有条目（key 已见）、replace 保持当前条目（key 不变）→ 不滚动。组件维护"已见 key"集合（挂载时与每次判定时并入 `navigation.entries()`），信号同步可读、无事件时序依赖。该方案消除了首版 `history.length` 启发式在"回退恰 1 级后再次 push（截断 forward 链，长度持平）"时的误判：gallery/lore/fortunes 打开并关闭路由 modal 后再切换到 changelog，不再继承旧页面的 scrollY；workshop 的"浏览器回退后点击链接"同样受益。无 Navigation API 的环境（旧 Safari、jsdom）保留 `history.length` 回退，其残留仅存在于该环境。

**Verification** —

- 组件单测 12 用例通过（vitest）：原 7 个回退路径用例 + 新增 5 个 Navigation API 路径用例；两个回归用例（modal 开闭后切页、回退后再次 push）在旧实现上均失败、新实现通过（git stash 实测）。
- wiki 全量 vitest：229 文件 / 1557 用例通过（基线 1552 + 新增 5）。
- `packages/ui` 与 wiki 的 typecheck、lint（`--max-warnings=0`）、e2e spec eslint 通过；pre-commit 全量门（`turbo run typecheck lint test` 42 任务 + module-boundaries 3357 源）通过。
- Playwright 真实浏览器（chromium）：`e2e/wiki-scroll-navigation.spec.ts` 全 7 用例通过；新增回归用例完整复现"gallery 滚动 → 打开角色 modal → 关闭 → 切 changelog"——旧实现 scrollY=3049 继承，新实现归零且 500ms 后不回弹；既有 6 个 modal 背景保持/几何用例不受影响。
- 独立审查：无 critical；Minor 1（back-then-push 单测在 jsdom 下不构成判别）已改为可变影子 length 成为真判别器；Minor 2（任务勾选/状态）随本 Finalize 处理；Minor 3（seen 并集先于跳过规则无单测判别）为防御性要求，由 e2e 与 dialog 选择器承载，不加测试。

**Journey log** —

- 根因排查先误判为"changelog 的 smooth CSS 与 virtualizer 竞争"——实测真正根因是 Next 16 segment-cache 对 cache 命中页面不创建 ScrollRef（gallery `revalidate=604800` 正常、fortunes/lore/changelog `revalidate=false` 全继承，页面配置与行为完全吻合）。
- 首版以 `history.length` 区分 push 与回退：popstate 事件实测派发晚于 React passive effect（可在数百毫秒后）；patch `history.pushState` 因 Next/vinext 在模块加载时缓存函数引用而从不被调用——length 是当时唯一同步可读的信号，代价是"回退恰 1 级后 push 长度持平"残留。
- 本次 amendment 的关键切换：`window.navigation` 的历史条目 key 是浏览器保证的同步身份信号（push 新 key、回退/前进旧 key、replace 不变），配合"已见 key 集合 + entries() 并集"消除残留；jsdom 不实现 forward 截断（pushState 单调追加），单测须以影子 length 模拟长度持平，回归用例才能在旧实现上失败。
- **测试伪影教训**：Playwright `locator.click()` 自动 scrollIntoView 污染 modal 滚动锁的 prime 捕获，须用原生 `element.click()`（不 scrollIntoView）；本地 3000 端口若存在其他 worktree 的遗留 dev server，`reuseExistingServer` 会复用它导致 e2e 跑到旧代码——验证前必须确认服务进程的工作目录与代码来源。
- 拦截路由打开 modal 时 `usePathname` **会变**（`/v53` → `/v53/characters/…`），组件会误判为普通 push 导航而滚顶；帧内被 scroll-lock 的 capture 滚动监听拉回锁定位置——最终以"路径变化后 DOM 是否存在 `role="dialog"` 浮层"（loading 壳与 resolved 壳均带 `aria-modal="true"`）区分 modal 打开与普通导航。

## [S1] Problem

在 wiki 中从 gallery / lore / fortunes 页面滚动后切换到 changelog，新页面会**继承旧页面的滚动位置**（停在旧滚动高度，而不是从顶部开始）。移动端与桌面端均复现；fortunes、lore 作为目标页时同样受影响。workshop 的 `configurations` 页（`force-static` + `revalidate=false`）存在相同模式。

根因（两层）：

1. **Next.js 16 segment-cache 滚动生命周期**：App Router 只在导航创建了"新 segment"（freshness 非 reused）时才建立 ScrollRef 并滚动到顶部。进入已被预取的**永久静态页面**（`revalidate=false`，如 changelog / fortunes / lore）时 cache 命中（freshness=reused），**不创建 ScrollRef，scroll-to-top 不执行**，旧页面的窗口滚动位置原样保留。gallery 页（`revalidate=604800`）导航时需要重新验证，会建立新 segment，因此以 gallery 为目标页的导航正常。
2. **`useWikiWindowVirtualizer` 的挂载校正**（放大项）：gallery / fortunes / changelog 共用的 window virtualizer 在 `enabled` 变 `true` 时（`navigationScrollSettled` 微任务后）读取 `window.scrollY` 作为内部 offset，随后 `_willUpdate` 立即 `scrollToFn` 把窗口"校正"回读到的值。若此刻窗口还停留在旧页面位置，virtualizer 会把滚动拉回旧位置并打断 App Router 的滚动处理。

changelog 页面的 `html:has(.c-changelog-page) { scroll-behavior: smooth }` 与 `data-scroll-behavior="smooth"` 属性不是本次故障的根因：Next.js 16 会因该 data 属性在路由过渡期间临时禁用 smooth，且修复使用显式 `behavior: 'instant'` 不受其影响，因此保留现有 CSS。

### 残留缺陷（本次 amendment 修复）

首版用 `history.length` 区分 push 与回退/前进，存在文档化残留：**回退恰 1 级后再次 push**（浏览器截断 forward 链 1 条再追加新条目）时长度持平，与前进信息论上不可区分，组件保持不滚动 → 新页面继承旧页面滚动位置。真实触发路径：gallery/lore/fortunes 滚动后打开路由 modal（push），关闭 modal（回退，forward 残留 1 条），再点击 changelog 等链接（push 截断该 forward 条目）→ 长度持平 → changelog 继承 wiki 的 scrollY。workshop 无 modal，但"浏览器回退后点击链接"同样触发该残留。

## [S2] Design

在 `@daoyuan/ui` 新增通用组件 `ScrollToTopOnNavigation`，由 wiki 与 workshop 两个 delivery unit 在各自 root layout 挂载，补上 Next.js 16 在缓存命中导航中缺失的"滚动到顶部"行为。

### 组件契约

- 位置：`packages/ui/src/components/scroll-to-top-on-navigation.tsx`，经 `packages/ui/package.json` exports 以 `@daoyuan/ui/scroll-to-top-on-navigation` 导出。
- Props：
  - `skipPathnamePrefixes?: readonly string[]` — 新旧 pathname 任意一端命中前缀的导航不滚动（用于 wiki 的 `/modal/*` 等显式 `scroll: false` 的导航）。用可序列化数组而非函数 prop，保证 root layout（Server Component）可以直接传值。
  - `skipWhenSelector?: string` — 路径变化后 DOM 中存在匹配元素时不滚动。用于路由 modal（拦截路由）打开的场景：拦截路由打开 modal 时 URL 与 `history.length` 都会变化（`usePathname` 从 `/v53` 变为 `/v53/characters/…`），组件无法与普通 push 导航区分，但页面会立即挂载 `role="dialog"` 浮层（loading 壳与 resolved 壳都带 `aria-modal="true"`）——以浮层存在与否区分"新页面导航"与"背景之上打开浮层"。wiki 传 `[role="dialog"][aria-modal="true"]`；普通 UI 弹窗（设置等）不改变 pathname，组件不触发，不受影响。
- 行为（`usePathname()` 驱动的 `useEffect`）：
  - pathname 变化（非首次渲染）时先判定"是否新建历史条目（push）"并同步检测状态，未命中跳过条件 → `window.scrollTo({ top: 0, behavior: 'instant' })`。
  - **push 判定（Navigation API 优先）**：支持 `window.navigation` 的浏览器（全部现代浏览器）以历史条目 `key` 的身份判定——push 创建新条目（key 从未见过），回退/前进回到既有条目（key 已见），replace 保持当前条目（key 不变）。组件维护"已见 key"集合：挂载时并入 `navigation.entries()` 的全部条目（覆盖刷新前创建的条目），每次判定时并入当前会话历史的全部条目（覆盖被跳过的导航与截断后的残留），随后以当前条目 key 是否已见判定 push。该信号同步可读、无事件时序依赖，彻底消除 `history.length` 的"回退恰 1 级后 push 长度持平"残留。
  - **push 判定（回退）**：无 Navigation API 的环境（旧 Safari、jsdom 测试）回退到 `history.length` 启发式：长度变化即 push；回退/前进/replace 不改变长度。该启发式对"回退恰 1 级后 push"仍存在与前进不可区分的残留，保持不滚动、交由 Next.js 处理（仅在无 Navigation API 的环境生效）。
  - `behavior: 'instant'` 显式覆盖 CSS `scroll-behavior: smooth`，保证同步归零，不与 virtualizer / App Router 的滚动处理竞争。
  - 跳过条件的判定顺序在 push 判定之后，但已见集合的同步必须在跳过判断之前完成：被跳过的导航（如打开 modal）同样创建新条目，必须记录其 key，否则关闭 modal 后的回退会被误判为 push 而滚顶。
  - hash 锚点导航（pathname 不变但 `history.length` +1）与历史遍历后经 `hashchange`/`popstate` 事件同步基线（仅回退路径需要），避免基线漂移导致后续回退被误判为 push。
  - 首次渲染不滚动：硬导航/刷新后的浏览器滚动恢复不受影响。

### 挂载

- wiki：`apps/wiki/src/app/layout.tsx` 挂载，传 `skipPathnamePrefixes={['/modal/']}` 与 `skipWhenSelector={[role="dialog"][aria-modal="true"]}`。wiki 的 modal 导航（打开/切换/关闭）全部显式 `scroll: false`（`MODAL_ROUTE_NAVIGATION_OPTIONS`），背景滚动位置必须保持；拦截路由打开 modal 时 `usePathname` 变化（触发组件），由 `skipWhenSelector` 命中 dialog 浮层跳过；`/modal/*` 前缀兜底完整页面渲染参与导航的场景。
- workshop：`apps/workshop/src/app/layout.tsx` 挂载，无 `skipPathnamePrefixes`/`skipWhenSelector`（workshop 无同类 modal 路由）。

### 与现有机制的关系

- `useWikiWindowVirtualizer` 不改动：组件滚动后产生的 scroll 事件会经 `observeWindowOffset` 把 virtualizer 内部 offset 同步到 0，`_willUpdate` 不再拉回；组件 effect（passive）与 virtualizer attach（`enabled` 微任务后）无论先后均收敛到顶部。
- changelog 的 `html:has(.c-changelog-page)` smooth CSS、`data-scroll-behavior="smooth"` 属性、mobile shell 的返回顶部行为均保留。

## [S3] Out of Scope

- 不修改 `useWikiWindowVirtualizer`、Next.js 配置或 changelog 的 smooth CSS。
- 不处理页面内 hash 导航（changelog 版本目录链接）的滚动行为——现有 CSS smooth + `scroll-padding-top` 已满足。
- 不修改 modal 的滚动锁定/恢复逻辑（`modal-page-scroll-lock`）。
- workshop 的 `scroll-behavior: smooth` 全局样式不在本次范围（组件用 `behavior: 'instant'` 不受影响）。

## Tasks

- [x] T1: 新增 `ScrollToTopOnNavigation` 组件并注册 `@daoyuan/ui/scroll-to-top-on-navigation` 导出 — acceptance: 组件在 pathname 变化且 `history.length` 变化时以 `behavior: 'instant'` 滚顶；首次渲染、回退/前进/replace、命中 `skipPathnamePrefixes` 时不滚动；组件测试覆盖这些分支 (covers: S2)
- [x] T2: wiki root layout 挂载组件并传 modal 跳过前缀与浮层选择器 — acceptance: 浏览器验证 gallery/lore/fortunes → changelog 后 `scrollY=0`（桌面与移动端）；拦截路由打开 modal 时背景滚动保持且无帧内跳动、关闭后恢复原位 (covers: S2; depends: T1)
- [x] T3: workshop root layout 挂载组件 — acceptance: workshop 静态页导航后窗口回到顶部；typecheck/lint 通过 (covers: S2; depends: T1)
- [x] T4: 全量验证 — acceptance: typecheck / lint / `pnpm build:cloudflare` 通过；Playwright 滚动矩阵（双向导航、回退/前进恢复、back-then-push 序列）验证通过；独立审查发现的 Major/Minor 项已处理 (covers: S1)
- [x] T5: 组件 push 判定改为 Navigation API 历史条目 key 优先、`history.length` 回退 — acceptance: 有 `window.navigation` 时"打开并关闭 modal 后再 push"与"回退恰 1 级后再次 push"都滚回顶部；无 Navigation API（jsdom）时既有 7 个用例行为不变；组件单测覆盖两条检测路径 (covers: S1; depends: T4)
- [x] T6: 真实浏览器回归验证 — acceptance: Playwright 验证 gallery 滚动后打开并关闭角色 modal、再切到 changelog，`scrollY` 归零且 500ms 后不回弹；typecheck/lint 通过 (covers: S1; depends: T5)
