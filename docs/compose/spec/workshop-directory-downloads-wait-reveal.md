---
feature: workshop-directory-downloads-wait-reveal
status: delivered
updated: 2026-09-18
branch: dev-cf
commits: 6bc74cad2..c7b90ba60
---

# 下载量读取期间复用目录加载动画

> 由 [shared-skeleton-primitives](shared-skeleton-primitives.md) 接续:复用的揭示组件现由 `@daoyuan/ui/reveal`
> 提供相位与时长;本文的等待接入语义不变。

## Report

**What was built** — 下载量排序等待计数期间不再把网格换成一行等待文字:`ConsumerPackageDirectory` 把这段阻断也交给 `DirectoryOrderReveal`(网格保持挂载但在 `hidden` 下、骨架替代绘制,计数到达后同一次"错落上浮 + 骨架淡出"让网格浮现),失败仍是可见的 alert + 重试。`DirectoryOrderReveal` 的相位机因此支持重入(等待再变真回到 pending、变假重新走揭示),骨架/揭示新增可选 `label` 承载等待原因(sr-only,缺省「正在整理目录内容」,水合帧仍用通用文案以与排序无感知的 ISR 壳一致)。`?sort=downloads` 深链的时间线由"骨架 → 等待文字 → 网格"收敛为"骨架 → 网格"。

阻断期间的开销同时被压下来:虚拟化以"网格有真实盒子"为前提(`enabled: measurable`),`display: none` 下不再按零测量撑出整份列表;`observeGridResize` 对"宽度归零/从零回来"的显隐切换立即测量而不走延迟重排;重排 FLIP 读实时盒子,隐藏网格不再起看不见的补间。

**Verification** — `pnpm check:affected` 34/34 tasks(workshop 605 文件 5235 测试、`@daoyuan/e2e` typecheck+lint、module boundaries 4063 sources);`apps/workshop` 聚焦 `src/modules/registry` + `src/modules/local-preview` 151 文件 1677 测试;wiki 全量 252 文件 1766 测试(`observeGridResize` 的三个消费者之一);`eslint --max-warnings=0`;e2e:`workshop-directory-reorder` + `workshop-sidebar-reflow` 6/6、`public-production`(含新增的 `?sort=downloads` 深链水合冒烟)7 passed / 13 skipped / 0 failed。4× CPU 降速下的阻断窗口实测(真实组件夹具):隐藏期间挂载项 120 → 40(桌面)/ 34(移动)并稳定在 12,阻断点击长任务 95–237 → 105–117ms,画布接管时间 217 → 91ms;解除阻断观察到卡片根上的 CSS 上浮且隐藏帧零补间。截图确认:阻断期间是骨架瓦片 + 金色进度线,解除后是按下载量降序的网格(498/497/496…)。

两轮独立审查:首轮 REQUEST_CHANGES(隐藏网格挂载整份列表、以及新用例的动画断言其实由一次看不见的补间满足),两项在根因上修掉后复核 **FINAL: APPROVE**(并确认虚拟化门槛没有引入卡死或竞态:静态窗口与画布的节点被 React 复用,重新激活后测量收敛);复核遗留的桌面残余(阻断峰值 120 项、长任务 225ms、画布接管晚)随后按同一根因修掉(`c7b90ba60`,峰值 40、117ms、91ms)。

**Journey log**

1. 首版把"网格保持挂载"当成"省下重挂载",独立审查用真实夹具证伪:隐藏网格的测量值全是零,TanStack 的窗口塌成整份列表(120 项、长任务 95–237ms、提交合计 521ms),而解除时窗口照样重挂载。收益其实是**形态连续**(骨架一直在、网格只出现一次),不是省重挂载。
2. 因此修在根因上:虚拟化需要真实盒子。同一改动顺带修掉首次揭示在真实页面上的同类开销——那台机器此前只在 13 项的 production 夹具里跑过,没人量过整份列表。
3. 空断言教训:新用例声称"观察到揭示动画",而采样器只统计作用在包装节点上的 WAAPI 动画(重排 FLIP),揭示的上浮作用在卡片根上——断言被一次隐藏网格上的无用补间满足。补上 `cardAnimations`(卡片根上的 CSS 动画)并把隐藏期间的补间一并去掉后,断言才真的在测它声称的东西。
4. 显隐切换与重排是两回事:`observeGridResize` 原先把"宽度归零/从零回来"也放进延迟 + 动画的重排路径,于是隐藏期间虚拟化多撑 150ms(桌面峰值 120 项、长任务 225ms)、重新可见后画布晚接管(揭示进行到一半才重排)。立即测量后两个数分别降到 40/117ms 与 91ms。

## [S1] Problem

目录按下载量排序时,拿到计数之前不能展示(下载量排序是全目录排名,缺项会被当成 0),于是 `ConsumerPackageDirectory` 把整块网格换成一行等待文字:`正在读取下载量…`,或完整目录仍在续读时的 `正在准备完整目录，可切换其他排序继续浏览。`。

结果是一段"有加载动画的目录"突然变成"一行灰字",读完计数后又跳回网格——同一个页面里出现两套加载表达,而 `?sort=downloads` 深链更明显:骨架 → 等待文字 → 网格,三次形态变化。计数读取期间网格还会整块卸载再重建(卡片与缩略图重挂载)。

项目里已经有专门的加载动画:`DirectoryOrderReveal`(金色发丝进度线 + 12 张错落微光瓦片 + 就绪后的错落上浮揭示),目前只服务于"随机序 seed 未就绪"这一段。

## [S2] Design

**阻断的条件与既有揭示的语义是同一件事**:两者都表示"展示顺序还不是最终顺序,先别画网格"。因此不再新增加载 UI,而是把下载量等待也喂给同一个揭示组件。

- `ConsumerPackageDirectory` 计算 `displayPending = orderPending || (sort === 'downloads' && downloadsSortPending && !countsFailed)`,作为 `DirectoryOrderReveal` 的 `orderPending`。等待期间网格保持挂载但在 `hidden` 下(与首次揭示一致),顺序在隐藏状态下完成排名,解除阻断时走同一次"错落上浮 + 骨架淡出"揭示。因此这里保证的是**形态连续**(骨架一直在、网格只出现一次),不是省下重挂载——解除阻断时卡片本来就会重挂载一次。
- **虚拟化在网格没有盒子时停用**(`VirtualizedPackageMasonry` 的 `enabled: measurable`)。`display: none` 下测量值全是零,TanStack 的窗口会塌成整份列表:独立审查实测隐藏期间挂载了全部 120 项、4× 降速下长任务 95–237ms、提交合计 521ms,骨架自己的动画就在这些长任务里抖。停用后隐藏期间只保留首屏静态窗口(实测峰值 120 → 34 → 12),同一改动也修掉了首次揭示在真实页面上的同类开销。
- 重排 FLIP 也读实时盒子:网格不可见时不起补间(隐藏期间从可见状态捕获的基准帧仍会让 FLIP 触发一次看不见的动画),判定放在提交里而不是用会上报延迟的状态。已经在播放的补间不会被中断,它会在隐藏网格上自行结束。
- 显隐切换不走重排路径:`observeGridResize` 里宽度归零或从零回来时立即测量并结束重排(改 `packages/ui/src/lib/live-grid-reflow.ts`,同时惠及 wiki 角色网格与素材画廊的同类切换),否则隐藏期间会按旧测量继续撑窗口、重新可见后窗口迟迟不接管——桌面 1280 宽实测阻断峰值 120 → 40 项、长任务 225 → 117ms、画布接管时间 217 → 91ms。
- **失败不是加载态**:`countsFailed` 且处于下载量排序时,仍然用可见的 `role="alert"` + `重试下载量` 按钮替换网格(保持现有可操作路径),不套骨架。
- `DirectoryOrderReveal` 的相位机改为可重入:等待信号再次变真时回到 `pending`(骨架重现、网格重新隐藏),变假时进入 `revealing` 走完窗口。原先"纯客户端挂载直接 settled、绝不回放"的性质保留(挂载时若无需等待仍是 settled;重挂载不会凭空播动画)。
- `DirectoryOrderReveal` / `DirectoryOrderSkeleton` 增加可选 `label`(默认 `正在整理目录内容`),等待下载量时传 `正在读取下载量…` / `正在准备完整目录，可切换其他排序继续浏览。`,这条文案继续作为 `role="status"` 的 sr-only 文本被朗读——阻断原因与"可切换其他排序"的提示不丢,只是不再占据版面。
- 排序控件、失败重试、`collectionPending` 的判定条件都不动。

## [S3] Out of Scope

- 不改计数接口、缓存策略与"下载量排序需要完整目录"这一产品规则;不改目录续读(游标链)的实现。
- 不改首次揭示的视觉(骨架瓦片、进度线、错落上浮的时长与曲线)与 `prefers-reduced-motion` / `noscript` 行为。
- 不新增第二套加载动画或骨架变体;不把等待文案做成可见的提示条。
- 不改 `ConsumerPackageDirectory` 的其它分支(空态、`loadStatus`、筛选结果标题)。
- 计数失败后重试成功仍是一次硬切(失败分支卸载了揭示,重试成功直接进网格),不加过渡;它属于既有的失败—恢复路径。
- 完整目录续读失败时骨架会持续动画,可操作的重试在页面下方的 `loadStatus` 里;本次不引入"阻断失败"这一新状态,也不改续读的判定。

## Tasks

- [x] T1: 揭示组件支持重入与自定义等待文案 — acceptance:`orderPending` 由假变真时回到 `pending`(骨架在、网格隐藏),再变假时重新走 `revealing`;`label` 缺省仍为「正在整理目录内容」;纯客户端挂载(无需等待)直接 settled、不播动画 (covers: S2)
- [x] T2: 下载量等待接入揭示 — acceptance:下载量排序且计数未就绪(或完整目录续读中)时渲染骨架 + 隐藏网格而非等待文字,解除后同一次揭示让网格浮现;隐藏期间不虚拟化(只挂载首屏静态窗口),不起看不见的重排补间;计数失败仍是可见 alert + 重试;随机/最新排序行为不变 (covers: S2; depends: T1)
- [x] T3: 组件与 e2e 契约更新 — acceptance:分支选择用例改为断言"骨架在、网格不可见",深链时间线变为骨架 → 网格;`workshop-directory-reorder` 的下载量等待用例断言骨架(而非等待文字)并在计数到达后观察到揭示动画 (covers: S2; depends: T2)
- [x] T4: 验证与独立审查 — acceptance:聚焦单测/typecheck/lint/module boundaries、`workshop-directory-reorder` / `workshop-sidebar-reflow` / `public-production`(含 `?sort=downloads` 深链的水合帧冒烟)三套 e2e 通过;独立审查(含复杂度审计)无 critical finding (covers: S2, S3)
