---
feature: workshop-directory-reorder-animation
status: delivered
updated: 2026-09-18
branch: dev-cf
commits: 2ef41a072..1a0c43b2b
---

# Workshop 目录重排动画与切换开销

## Report

**What was built** — 目录切换排序或筛选时,卡片不再瞬间跳位:顺序变化用一次 FLIP 接管(复用侧栏重排同一套 `captureGridFrames` / `animateGridFrames`),进入视口的卡片淡入,重排结束后停止在静止布局。触发信号取自"`items` 引用变化 + 可见 key 序列变化";滚动只会让挂载窗口移动,不会误触发。揭示窗口(卡片被 `c-pub-rise` 持有)、侧栏列宽变化(由 `observeGridResize` 负责)与 `prefers-reduced-motion` 都会跳过。

同时让既有的卡片 `memo` 真正生效:两个页面把 `renderAction` / `renderStatus` 从每次渲染新建的箭头函数改为 `useCallback`,无关的页面渲染(集合续读、计数到达、搜索状态翻转)不再重渲染整个网格。

**Verification** — 测量夹具(`apps/workshop/tooling/browser-fixtures/directory-interaction`:真实 `ConsumerPackageDirectory` + 生成条目 + 本地计数端点可设 RTT)与 `e2e/workshop-directory-reorder.spec.ts` 在 390×844 + 4× CPU 降速下同时断言行为与开销:

| 交互(4× 降速) | 重排动画帧 | 结束残留动画 | 最长长任务 | React 提交合计 | 最大帧间隔 |
| --- | --- | --- | --- | --- | --- |
| 基线·切按时间排序 | 0 | 0 | 88ms | 59.1ms | 34ms |
| 基线·切随机排序 | 0 | 0 | 52ms | 34.7ms | 14.6ms |
| 基线·随机下切筛选 | 0 | 0 | 0 | 24.1ms | 13.9ms |
| 现在·切按时间排序 | 38 | 0 | 0 | 46.1ms | 32.3ms |
| 现在·切随机排序 | 41 | 0 | 0 | 23.5ms | 10.9ms |
| 现在·随机下切筛选 | 39 | 0 | 0 | 45.7ms | 27.5ms |

(基线那一轮的 DOM 变更数 108/76/64 → 102/80/114 只出现在诊断输出里,不作为断言;交付时已把"只打印不断言"的变更计数采样从夹具删除,保留的打印项是动画帧、长任务、React 提交与帧间隔。)

滚动帧间隔 21.4ms → 19.8ms(重排与滚动共用帧捕获,未退化)。命令:`pnpm check:affected` 34/34 tasks(workshop 605 文件 5232 测试、e2e 与 workshop 的 typecheck/lint、module boundaries 4063 sources);`apps/workshop` 聚焦 93 文件 1145 测试;`pnpm test:e2e:public-production` 6 passed / 9 skipped / 0 failed;`e2e/workshop-directory-reorder.spec.ts` 与 `e2e/workshop-sidebar-reflow.spec.ts` 合计 6/6。独立审查一轮 + 跟进复核一轮,均 FINAL: APPROVE(无 critical/major);复核提出的三处文本级收尾(共用元素选择器常量、删掉未使用的参数、补全基准帧注释)随最终提交一并落库。

**Journey log**

1. 触发信号第一版取"挂载窗口的 key 序列",被 `workshop-sidebar-reflow` 的既有用例抓出真实回归:滚动会让窗口 key 变化,于是每一步滚动都触发 FLIP,卡片被补间到过期的视口坐标并重叠。改成 `items` 引用变化 + 可见序列变化后两套用例同时转绿——**信号必须来自条目顺序,不是窗口**。
2. view transition(`animateGridReflow`)看似是首选(仓库已有全局 CSS 与 `registerGridReflowLayout`),但它的更新必须在 `startViewTransition` 回调里同步提交,而排序/筛选状态由 nuqs 以 `startTransition` 更新,快照会取在新旧之间——放弃,改用与侧栏同族的 WAAPI FLIP,它对更新时机没有要求。
3. "下载量计数跨集合累积"尝试后回滚。首版理由(服务端省略零下载量的包)经独立审查核对为**错误**:零下载量的 available 包会以 0 返回,省略的是快照里不存在的 id;真正的风险是列表与计数快照版本错位后某个 id 永久缺失,按"每个 id 都存在"门控会把下载量排序钉在等待态。收益本来也只有个位数 DOM 变更。
4. 独立审查还抓出两处基准帧缺陷:动画途中捕获的"当前矩形"是过渡态,会让下一次重排先把卡片倒回中间;网格曾被隐藏时捕获到零尺寸帧,从那里补间会从零放大。现在分别用"进行中 FLIP 的目标帧"与"至少一个非零尺寸帧"守卫。
5. 复杂度审计(把 diff 复制到 /tmp 后逐项删除再跑用例)量化了两件事:两段式触发信号是必需的——只按 `items` 引用会在计数到达那次提交上产生 18 个无意义动画,只按可见序列会在第一步滚动上产生 12–20 个;而列宽守卫被证明冗余(`observeGridResize` 在 RO 回调里同步置位 `reflowing`,早于度量提交),已删除。审计同时删掉了夹具里只打印不断言的 DOM 变更采样、没有任何用例读取的 `__directorySampleDone`、`noop` 控件与未使用的查询参数,并把两个 e2e 共用的卡片 SVG 替身与重叠断言提到 `e2e/fixtures/workshop-directory-cards.ts`。

## [S1] Problem

公开目录切换筛选或排序时,卡片直接跳到新位置(没有任何过渡),移动端上这次跳变还伴随一次明显的卡顿。

用真实组件 + 4× CPU 降速 + 390×844 视口的测量夹具(`tooling/browser-fixtures/directory-interaction` + `e2e/workshop-directory-reorder.spec.ts`)拿到基线:

| 交互 | 重排动画帧 | 最长长任务 | React 提交合计 | 最大帧间隔 |
| --- | --- | --- | --- | --- |
| 切到按时间排序 | 0 | 88ms | 59.1ms | 34ms |
| 切到随机排序 | 0 | 52ms | 34.7ms | 14.6ms |
| 切到下载量排序 | 0 | 55ms | 31.7ms | 13ms |
| 随机排序下切筛选 | 0 | 0 | 24.1ms | 13.9ms |

两个独立问题:

1. **没有重排动画**:`VirtualizedPackageMasonry` 只把 FLIP 用在"侧栏宽度变化"这一种重排上(`observeGridResize` → `measure(true)`),顺序变化(排序/筛选)走的是普通重排,卡片直接落到新坐标。
2. **卡片 memo 失效**:`MasonryPackageCard` 是 `memo` 的(注释写明"布局更新移动包装节点,不得重渲染图片、菜单与操作槽"),但两个页面把 `renderAction`/`renderStatus` 以**每次渲染新建的箭头函数**传入,`memo` 的比较永远不通过,于是任何一次页面渲染(集合续读、计数到达、搜索状态翻转)都会重渲染整个网格。

## [S2] Design

### 重排动画:复用既有 FLIP 原语

`VirtualizedPackageMasonry` 增加一条与侧栏重排并列的路径,复用 `captureGridFrames` / `animateGridFrames`(不引入新的动画机制):

- **触发信号必须来自条目顺序,而不是挂载窗口**。滚动会让窗口内的 key 序列变化,那是窗口在移动;`items` 引用变化 **且** 可见序列变化才是列表被重排。首帧(服务端顺序)不参与。
- **跳过与既有路径重叠或冲突的时机**:列数/列宽变化是侧栏重排(由 `observeGridResize` 的 FLIP 负责,两条路径同时驱动同一批元素会互相改写目标位置);揭示窗口内卡片正被 `c-pub-rise` 持有;任一卡片已有动画在跑。
- `prefers-reduced-motion: no-preference` 才启动;进入视口的卡片按既有的 `!from` 分支淡入,离开的自然卸载,`motions` 与侧栏路径共用同一张表(重定向语义一致)。
- 每次提交缓存当前帧作为下一次重排的"起始位置";已在播放的 FLIP 用它的**目标帧**而不是当前视觉位置(动画途中读到的矩形是过渡态,拿它当基准会让下一次重排先把卡片倒回中间),零尺寸基准(网格曾被隐藏)直接弃用。
- "已有动画"守卫只认 CSS 入场动画(`'animationName' in animation`):悬停过渡与本组件自己的 FLIP 由 `animateGridFrames` 重定向,不该拦住重排。
- 两条 FLIP 路径共用同一个 `itemTargets()` 与同一组元素选择器,避免两者漂移。

### 让既有 memo 真正生效

两个页面(`ConsumerDirectoryPage` / `ConsumerPublisherPage`)把渲染槽改为 `useCallback`,依赖 `[DirectoryPackageAction|Status, pinned.interactive]`;槽组件来自 props(稳定)、`interactive` 是布尔量,因此引用跨渲染稳定,memo 的卡片不再被无关渲染拖下水。

### 明确不做的取舍

- **不引入 view transition 重排**:`animateGridReflow` 要求更新在 `startViewTransition` 回调里同步提交(`flushSync`),而排序/筛选状态由 nuqs 以 transition 方式更新,无法保证同一提交;强行接会在快照后才落地更新,等于没有动画。
- **不做下载量计数的跨集合累积**(曾尝试并回滚)。首版理由写错了,独立审查核对服务端后更正:零下载量的包**不会**被省略(`visiblePackageCounts[pkg] = counts.get(pkg) ?? 0`,只对 available 的包写入),`readPackages` 省略的是快照里不存在的 id。真正的风险是两侧版本错位——ISR 壳、缓存页面或 Registry 身份切换后,列表可能比计数快照旧,某个已下架/未知的 id 会**永远**从响应里消失,于是"每个 id 都存在"这种齐备判定会把下载量排序长期钉在等待态。加上实测收益只有个位数 DOM 变更,回滚是正确的选择:计数语义保持"当前查询成功即非空,失败即撤回"。
- **不按 key 固定 DOM 顺序来省掉节点移动**:绝对定位下那样确实能让重排只改内联样式,但屏幕阅读器的阅读顺序会脱离可见排序,属于可访问性回归。

## [S3] Out of Scope

- 下载量排序下切换筛选仍会阻断展示(计数是全目录排名,必须先拿到完整集合);本次仅用用例钉住阻断行为。阻断期间的表现其后由 workshop-directory-downloads-wait-reveal 改为复用目录加载动画。
- 页面级网络路径(客户端游标续读、Registry 首次投影)与 URL 状态协议不变。
- 侧栏重排(列宽变化)的动画保持原样,只确保两条路径互不干扰。
- 不改卡片内部结构、图片加载策略与虚拟化阈值。

## Tasks

- [x] T1: 夹具与测量规格 — 真实组件 + 生成的条目 + 本地计数端点(可设 RTT),在 390×844 + 4× CPU 降速下采样帧、长任务、React 提交与作用在卡片上的动画数;报告落地为可读输出 (`e2e/workshop-directory-reorder.spec.ts`) — acceptance:基线测量可重复,切排序/筛选记录到"动画帧 0 与长任务"
- [x] T2: 重排 FLIP — 顺序信号取自 `items` 引用变化 + 可见序列变化;跳过揭示窗口、侧栏重排、已有动画;`prefers-reduced-motion` 尊重;复用 `captureGridFrames`/`animateGridFrames` — acceptance:排序与筛选切换出现作用于 `.c-directory-masonry__item` 的动画帧,重排结束后静止(无残留动画、无重叠、滚动位置不变、单次交互长任务 < 200ms);滚动帧间隔不因新增的帧捕获退化;既有 `workshop-sidebar-reflow` 用例保持通过
- [x] T3: 渲染槽稳定化 — 两个页面的 `renderAction`/`renderStatus` 改为 `useCallback` — acceptance:排序切换的 React 提交合计低于基线(59.1/34.7 → 46.1/23.5 ms),且不再出现长任务(88/52 → 0);既有目录页面测试全过
- [x] T4: 验证与独立审查 — acceptance:聚焦单测/typecheck/lint/module boundaries、`public-production` 与 `workshop-directory-reorder` 两个 e2e 套件通过;独立审查含复杂度合理性审计且无 critical finding
