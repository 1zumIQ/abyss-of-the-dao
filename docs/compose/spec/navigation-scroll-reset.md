---
feature: navigation-scroll-reset
status: in-progress
updated: 2026-08-15
branch: dev-cf
commits: fda16f6ed..bbec9f8b7 (fix: <head>)
---

# Navigation Scroll Reset

## Report

**What was built** — 新增通用组件 `ScrollToTopOnNavigation`（`@daoyuan/ui/scroll-to-top-on-navigation`），在 wiki 与 workshop 的 root layout 各挂载一次，补上 Next.js 16 在导航进入已预取的永久静态页面（`revalidate=false`，如 wiki 的 changelog / fortunes / lore）时缺失的"滚动到顶部"行为：pathname 变化且 `history.length` 与上次记录不同（push 或截断型 push）时，以 `window.scrollTo({ top: 0, behavior: 'instant' })` 同步归零，显式覆盖 changelog 页的 CSS `scroll-behavior: smooth`；回退/前进/`replace`（长度不变）不干预，滚动恢复交由 Next.js。`history.length` 经 `hashchange`/`popstate` 事件同步基线，避免 hash 锚点导航漂移基线。

已知残留（与回退/前进信息论不可区分）：回退一次后对同一目标再次 push（截断 forward 链恰 1 条）时长度持平，组件保持不滚动；回退 ≥2 级后的 push（长度减少）已覆盖。

**Verification** —

- 组件测试 7 用例通过（vitest，wiki 全量 229 文件 / 1552 用例通过）。
- `packages/ui` / wiki 的 typecheck 与 lint（`--max-warnings=0`）通过。
- 真实浏览器矩阵（Playwright + dev server，移动端 390×844 与桌面端 1280×800）：gallery/lore/fortunes → changelog、gallery → fortunes/lore 全部滚回顶部（修复前全部 INHERITED）；back 恢复离开时位置（900）正确；回退 ≥2 级后 push 滚顶。back-then-push 1 级截断残留如实记录。
- 路由 modal 矩阵（真实原生点击，无 scrollIntoView 污染）：gallery/changelog 打开角色 modal 背景滚动保持且无中间跳动（scroll 事件序列无低于锁定值的帧）；modal 关闭（back）恢复原位。修复前（无 `skipWhenSelector`）组件在 modal 打开时误滚顶，帧内被 `modal-page-scroll-lock` 的 capture 监听拉回，产生用户可见闪烁。
- 独立审查：Major 1（back 后 push 的 length 持平误判，已复现）——按建议做 `!==` 判定硬化（≥2 级截断）并文档化 1 级残留；Minor 2（hash 锚点基线漂移）经 `hashchange` 同步修复；Minor 3（replace 用例名不副实）与 Minor 4（内联数组引用）已修正。

**Journey log** —

- 根因排查先误判为"changelog 的 `html:has(.c-changelog-page)` smooth CSS 与 virtualizer 竞争"——实测证明 wiki 的 `data-scroll-behavior` 属性让 Next.js 在路由过渡期间临时禁用 smooth，真正根因是 Next 16 segment-cache 对 cache 命中页面不创建 ScrollRef（gallery `revalidate=604800` 正常、fortunes/lore/changelog `revalidate=false` 全继承，页面配置与行为完全吻合）。
- 区分 push 与回退的方案两度失败：popstate 事件实测派发晚于 React passive effect（可在 setTimeout(0) 之后数百毫秒）；patch `history.pushState` 因 vinext/Next 在模块加载时缓存函数引用而从不被调用。`history.length` 是唯一同步可读、无时序依赖的信号。
- **测试伪影教训**：Playwright `locator.click()` 会自动 scrollIntoView，把滚动位置移到目标元素——用自动化点击测"modal 打开背景滚动"时，prime 捕获被污染（读到 0），得出"背景清零是既有行为"的错误结论；改用原生 `element.click()`（不 scrollIntoView）后，真实行为是背景滚动保持。早期"无组件对照也清零"的结论全部作废。
- 拦截路由打开 modal 时 `usePathname` **会变**（`/v53` → `/v53/characters/…`），组件误判为普通 push 导航而滚顶；帧内被 scroll-lock 的 capture 滚动监听拉回锁定位置——rAF 采样看不到帧内跳动，需以 scroll 事件序列判断。最终以"路径变化后 DOM 是否存在 `role="dialog"` 浮层"（loading 壳与 resolved 壳均带 `aria-modal="true"`）区分 modal 打开与普通导航。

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
- [ ] T5: 组件 push 判定改为 Navigation API 历史条目 key 优先、`history.length` 回退 — acceptance: 有 `window.navigation` 时"打开并关闭 modal 后再 push"与"回退恰 1 级后再次 push"都滚回顶部；无 Navigation API（jsdom）时既有 7 个用例行为不变；组件单测覆盖两条检测路径 (covers: S1; depends: T4)
- [ ] T6: 真实浏览器回归验证 — acceptance: Playwright 验证 gallery 滚动后打开并关闭角色 modal、再切到 changelog，`scrollY` 归零且 500ms 后不回弹；typecheck/lint 通过 (covers: S1; depends: T5)
