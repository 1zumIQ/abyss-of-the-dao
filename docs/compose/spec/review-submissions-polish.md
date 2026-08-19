---
feature: review-submissions-polish
status: delivered
updated: 2026-08-20
branch: feat/review-submissions-dashboard
commits: fbcc43d7a5f7f17c692e0cca9035d23ddc4bbeeb..4934c531c
---

# Review Submissions Polish

## Report

**What was built** — 区段选择由客户端 `useReviewSectionSelection` 所有：真实链接保留深链与修饰键打开能力，普通 chip 点击以 `history.replaceState` 同步地址栏且不触发 RSC 导航，同值选择为 no-op。冻结提交区段改用 `useSWRImmutable`；每个规范 key 首次读取一次，返回已访问区段复用 provider cache，focus/reconnect/stale 不自动重验，显式 `mutate` 仍提供失败重试。

概览正文网格显式使用 `minmax(0, 1fr)`；`ReviewIdentifier` 用隐藏测量层与 `ResizeObserver` 比较真实 `scrollWidth/clientWidth`，默认只有完整宽度的单列，仅在确实截断时增加按钮列和间距。短值与刚好容纳的值无按钮，哪怕只溢出 1 CSS 像素也会显示可访问的展开/收起控制；展开后完整值任意断行。此前交付的统一管理导航、chip 计数和重复统计卡删除保持不变。

**Verification** — Workshop 聚焦回归通过（review/admin/client 59 文件、263 测试；最终边界用例覆盖 `239/240` 不溢出与 `241/240` 溢出）；Workshop typecheck（4 个 tsconfig）与 lint 通过；`pnpm build:cloudflare` 5/5 通过；`pnpm validate:module-boundaries` 通过（3400 production sources）。正常 pre-commit 最终通过 42/42 tasks：Workshop 486 文件/3693 测试、Workflow 8/8、Cloudflare Workers 6 文件/15 测试、Wiki 235 文件/1579 测试。首次提交时出现一次 Wiki `StandaloneCharacterPage` 非相关瞬时失败，隔离复跑通过，随后未绕过 hook 的完整重跑通过。

真实 Chrome 验收：桌面与 390px 移动视口下文档、概览卡和 aside 均满足 `scrollWidth === clientWidth`；525px 临界视口中长 ID 完整容纳于单个 451px 轨道且无按钮，480px 时切换为文本轨道 + 8px 间距 + 按钮轨道且页面/卡片仍无横向溢出。chip 序列 `entries → relations → entries` 只对首次未缓存的 `relations` 发出一次 section API 请求，返回 `entries` 复用缓存且没有 RSC 请求；显式 mutate 回归证明仍可重新读取。最终独立评审对 specification、correctness、codebase consistency 全部 PASS，无 blocking 或 nonblocking code finding。

**Journey log** —
- 首轮 CSS 只阻断外层 min-content 不足以约束隐式 grid track；真实浏览器证明正文轨道本身才是溢出所有者，因此显式改为 `minmax(0, 1fr)`。
- 展开入口不能由原生 `details` 静态决定；测量层必须独立于按钮轨道，否则按钮自身的 gap 会制造测量反馈。最终布局默认单列，仅在已确认溢出后添加按钮列。
- 浏览器宽度 API 已返回整数 CSS 像素；额外 1px 容差会漏掉恰好 1px 的真实截断，因此判定严格使用 `scrollWidth > clientWidth`。
- 普通 `useSWR` 会在切回旧 key 时按 stale 策略重验；提交内容是冻结快照，immutable 语义才与数据所有权一致，同时保留显式 `mutate` 作为用户发起的重试边界。

## [S1] Problem

`/workshop/review/submissions/[submissionId]` 仪表盘交付后实测发现五个问题:

1. **长标识符溢出**:概览卡片的 packageId(`mod:pub_v1_…`)是不可断行的 inline `<code>`,其 min-content 宽度撑爆 `c-review-section__body` 网格轨道。桌面端 aside 固定 19rem,内容溢出卡片边界;移动端单栏共享同一轨道,整个页面被撑出横向滚动。截图中提交编号、所有者、领取框的溢出均为同一根因的连带表现。
2. **页头导航样式不一**:review 页头把「审核队列」outline 按钮与 `AdministrationTabs` 的 4 个分段项混排,5 个控件两种样式。`MANAGEMENT_NAVIGATION_DESTINATIONS` 的注释明示「桌面分段控件与移动端顶栏菜单都由这份描述生成」,但 `AdministrationTabs` 过滤掉 review 项、由两个页面各自手写按钮补洞——正是漂移点。
3. **统计卡与过滤 chips 重复**:提交内容区段的 5 张 `c-stats` 卡(依赖/冲突/条目/样式/图片)只做计数展示,与下方 chips 的区段过滤功能重复且占一整行高度;计数数据本就在 detail SWR 响应的 `contentSummary` 中。
4. **区段切换双请求**:点一次 chip 产生两个 section 相关请求——Next Link 同页导航的 RSC 负载请求(服务端仅 parse searchParams 再透传)+ SWR 的 section API 请求。数据完全由客户端拉取,RSC 往返纯属浪费。
5. **重复点击仍请求**:点击已激活 chip 是同 URL 导航,Next 对同 URL 导航照常 refetch RSC 负载;只读页面没有任何理由重复请求。
6. **首轮修复未覆盖真实布局与缓存生命周期**:显式 `min-width: 0` 只加在网格容器外层,其隐式单列轨道仍按长标识符的 min-content 扩张,所以桌面 aside 与移动单列仍会溢出。`ReviewIdentifier` 的原生 `details` 指示符也无法判断内容是否实际截断,短值仍显示展开入口。区段 key 虽稳定,但普通 `useSWR` 在切回已访问 key 时会按 stale 策略重新验证,没有表达冻结提交快照的不可变语义。

## [S2] Design

### D1 长标识符单行折叠、点击展开(问题 1)

- `ReviewIdentifier`(`apps/workshop/src/modules/review/ui/display/ReviewIdentifier.tsx`)以真实容器宽度判断单行文本是否溢出:用 `ResizeObserver` 响应桌面/移动布局变化;仅当值实际被截断时渲染可访问的展开按钮。闭合时单行省略,展开后任意断行完整展示;`title` 属性始终暴露完整值;容器重新变宽且值已能完整显示时移除按钮并收敛展开状态。
- `.c-review-section__body` 显式声明 `grid-template-columns: minmax(0, 1fr)`,使面板正文的唯一轨道可收缩到卡片宽度;`ReviewIdentifier` 与事实列表继续以 `min-width: 0` 截断内部 min-content 传播。这一组合修复真实溢出所有权,而不是依赖外层裁切。
- 应用点:`SubmissionSummary` 的 packageId 头行、提交编号、所有者 publisherId;`SubmissionContent` 包信息区段的包 ID。relations/条目/样式行的 `<code>` 已有 `overflow-wrap: anywhere` 覆盖,不动。

### D2 管理区导航统一为分段 tabs(问题 2)

- `AdministrationTabs`(`apps/workshop/src/modules/administration/ui/administration-navigation.tsx`)渲染 `MANAGEMENT_NAVIGATION_DESTINATIONS` 全部 5 项(不再过滤 review),`section` prop 放宽为 `ManagementNavigationSection`,`aria-current="page"` 标记当前区。
- `ReviewPage`:删除手写的「审核队列」按钮与 `c-review-context-nav` 包裹,页头直接渲染 `<AdministrationTabs section="review" />`;review.css 删除 `.c-review-context-nav` 规则,移动端隐藏改为 `.c-review-page .c-admin-tabs`(<40rem 不渲染,导航仍在移动顶栏菜单)。
- `AdministrationPage`:删除「审核工作台」ghost 按钮,actions 只留 `<AdministrationTabs section={section} />`。
- 可见文案变化:review 页头的导航项由「审核队列」改为「审核工作台」(与导航清单一致)。

### D3 计数并入过滤 chips,删除统计卡(问题 3)

- 删除 `SubmissionContent` 的 `c-stats` 五卡;chips 携带计数:依赖与冲突 = `dependencyCount + conflictCount`、条目 = `entryCount`、样式 = `styleCount`、图片 = `assetCount`;包信息/README 无计数。计数渲染为 chip 内的 `.c-review-chip__count`(tabular-nums、faint)。
- `c-stats` 共享原语不动(ValidationReport、ReviewDiff 仍在使用)。

### D4 区段选择客户端化(问题 4+5)

区段选择从「URL → 服务端 parse → prop → SWR」改为「客户端状态 → SWR」,URL 仅作深链入口与地址栏同步:

- 新增 `useReviewSectionSelection(submissionId, initialQuery)`(`apps/workshop/src/modules/review/ui/data/use-review-section-selection.ts`,带单测):
  - 返回 `[selection, selectSection]`;`selection` 初始值为 server prop(首屏深链、非法参数仍由服务端 `notFound`)。
  - server prop 变化时按值重同步(React render-time adjust;同步键 = submissionId + canonical JSON),真实导航(ReviewDiff 定位锚点、浏览器前进/后退)继续生效。
  - `selectSection(query)`:与当前值等值(比较 `reviewSubmissionPagePath` 序列化结果)时完全 no-op;否则 `setSelection` + `window.history.replaceState(window.history.state, '', path)` 同步地址栏——沿用 `EntryWorkspace.replaceEntryUrlParam` 的既有模式:保留 `history.state`、不堆历史栈。
- `ReviewSectionLink` 改为自带拦截的区段链接:props 收 `submissionId` + `query` + `onSelectSection`,内部用 `reviewSubmissionPagePath` 构造真实 `href`(新标签/Cmd 打开仍走整页加载,深链契约不变);仅拦截无修饰键左键点击(`preventDefault` 后调 `onSelectSection`)。
- 接线:`SubmissionContent`(chips、收起、分页、条目行、样式行)、`ValidationReport`(查看发现、下一页)、`ReviewDecision`(按页查看、下一页)全部改走 `onSelectSection`;`ReviewDiff`/`LocatorLink` 的 `#anchor` 定位链接保持真实导航(异步内容的锚点滚动行为不变)。
- `ReviewSubmissionData`:prop `sectionQuery` 更名 `initialSectionQuery`(语义即初始种子);`useReviewSubmissionSection` 改吃 selection state;`returnTo` 与重试逻辑使用 selection 当前值。详情页 `page.tsx` 同步更名。
- 效果:一次 chip 点击 = 恰好一次 SWR API 请求、零 RSC 往返;点击已激活 chip = 零请求。
- 审核提交区段来自已冻结的提交快照;`useReviewSubmissionSection` 使用 SWR immutable 语义。首次访问某个规范 key 时读取一次,切换离开再返回直接复用 provider cache,不因 stale/focus/reconnect 自动重验;显式 `mutate` 的失败重试能力保留。

## [S3] Out of Scope

- 不改审核队列页(`/workshop/review`)的 chips 与布局(跨页导航)。
- `ReviewDiff`/`LocatorLink` 的 `#anchor` 定位链接保持真实导航,不做客户端拦截与手动滚动。
- 不改动 section API、`transport` 契约、SWR key 结构;`parseReviewSubmissionSectionSearch` 服务端入口行为不变。
- `c-stats`、`c-facts` 等 shell 共享原语本身不动。
- 移动端触控目标与既有移动菜单行为不变。

## Tasks

- [x] T1: `ReviewIdentifier` 组件 + CSS + 应用到概览与包信息区段 — acceptance: 长标识符默认单行省略,点击/键盘操作展开为完整换行文本;组件有 `title` 暴露完整值;相关渲染测试通过 (covers: S2/D1)
- [x] T2: `AdministrationTabs` 渲染全部 5 项 + `ReviewPage`/`AdministrationPage` 接入 + 清理 `c-review-context-nav` — acceptance: review 页头只有分段控件,当前区 `aria-current="page"`;review-page 与 admin-page 测试更新通过 (covers: S2/D2)
- [x] T3: 删除统计卡,chips 携带计数 — acceptance: 提交内容区段不再渲染统计卡;chips 可访问名包含对应计数 (covers: S2/D3)
- [x] T4: `useReviewSectionSelection` + `ReviewSectionLink` 拦截改造 + 全量接线与 prop 更名 — acceptance: hook 单测覆盖初始值/选择同步 URL/同值 no-op/prop 重同步;chip 点击测试断言 `preventDefault` 且 `onSelectSection` 恰好调用一次 (covers: S2/D4)
- [x] T5: 验证 — `pnpm validate:module-boundaries`、review+administration+client-data 单测、workshop typecheck、lint、`pnpm build:cloudflare` — acceptance: 全绿并记录命令与结果 (covers: S2; depends: T1, T2, T3, T4)
- [x] T6: 约束概览正文轨道并让 `ReviewIdentifier` 按真实溢出显示展开控制 — acceptance: 桌面 aside 与移动单列均无横向溢出;短值无展开按钮;长值可通过按钮展开/收起且完整值仍可访问 (covers: S2/D1)
- [x] T7: 将冻结提交区段接入 SWR immutable 缓存语义 — acceptance: 首次访问两个不同 chip 各请求一次,切回任一已访问 chip 不再请求;显式重试仍可重新读取 (covers: S2/D4)
- [x] T8: 回归验证与桌面/移动 Chrome 验收 — acceptance:相关行为测试、typecheck、lint、构建通过;Chrome 记录桌面/移动无页面或卡片横向溢出及 chip 请求序列 (covers: S2/D1, S2/D4; depends: T6, T7)
