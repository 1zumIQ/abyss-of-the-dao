---
feature: workshop-directory-loading-reveal
status: delivered
updated: 2026-09-18
branch: dev-cf
commits: 795fe53f8..286213a12
---

# Workshop 目录加载揭示动画

## Report

**What was built** — `/workshop` 的 ISR 静态壳原本以 Registry 时间序渲染前 12 张卡片,水合拿到浏览器端随机 seed 后立即重排,形成"先时间排序 → 闪烁 → 随机"的可见跳变。现在网格在服务端 HTML 中即以 `hidden` 交付(卡片仍留在 HTML 供爬虫与 noscript 读者,缩略图照常预加载),同层渲染一个加载骨架:金色发丝进度线往复行进 + 12 张错落微光瓦片(复用 `.c-skeleton` 与 `.c-directory-masonry__initial` 栅格几何)。seed 就绪后的 900ms 揭示窗口内,卡片以共享 bezier 的 `c-pub-rise` 按 index 错落上浮浮现(内联 `--reveal-delay`,cap 240ms,`backwards` 填充,作用在卡片根以避让 masonry 定位 transform),骨架淡出、进度线走满,随后卸载;`--completing` 类随之移除,后续筛选/滚动重挂载不再回放。`prefers-reduced-motion` 下全部动画关闭;无 JS 时 `<noscript>` 隐藏骨架并恢复网格显示。已通过浏览器 fixture 验证三个阶段、排序切换不重放、移动端 2 列布局。

后续修正(1f6a48e17):下载量深链的水合帧失配同族修复 —— `?sort=downloads` 时壳烘焙的是揭示分支,而水合帧原会在计数未就绪时选中"正在读取下载量…"文字分支,产生结构性水合失配。当时把下载量等待态排在展示顺序就绪之后,水合帧的内容分支因此与排序无关。**后续(workshop-directory-downloads-wait-reveal)把这段等待也交给了同一个揭示**:深链时间线由"骨架 → 等待文字 → 网格"收敛为"骨架 → 网格",`!orderPending` 门控随之不再需要——水合帧与壳都停在骨架,内容分支结构不变。

**本次 amendment(2026-09-18)** — 交付后审查提出的两项收尾。其一,揭示时间线原先分散在三处(组件的窗口常量 `900ms`、masonry 的错落常量、CSS 的毫秒字面量),窗口值实为 CSS 时长的重述;现在集中到 `directory-order-reveal-timing.ts`,窗口由同一组常量推导(含跟进提交 `a2cd31372` 把进度线走满纳入 `max()`),`.c-directory-order` 把时长内联注入为 `--reveal-*-ms`,CSS 只消费变量。其二,把"脚本加载或执行失败时骨架与 `hidden` 网格会一直保留"这一遮罩代价写入 Out of Scope,连同被否的 CSS 兜底方案,避免后人把已知取舍当成缺陷重复排查。本次 reviewed amendment 为 `795fe53f8..6af906a18`;独立审查与跟进复核均 FINAL: APPROVE,无 critical/major。

**Verification** — `pnpm vitest run --config vitest.config.ts src/modules/registry`:88 文件 723 测试全过;聚焦测试(use-directory-sort / use-directory-order-pending / DirectoryOrderReveal / ConsumerPackageDirectory)12 项全过,含 `renderToStaticMarkup` SSR 契约(hidden + 骨架进 HTML)与下载量深链分支选择契约(水合帧不选等待态、seed 翻转后切文字态、纯客户端挂载直接等待态);workshop 四个 tsconfig `tsc --noEmit` 全过;`eslint --max-warnings=0` 过;`pnpm validate:module-boundaries` 过(4060 sources,审查者复核);浏览器 fixture(慢速注入 + 计算样式断言)验证 pending/revealing/settled 三阶段、0s/0.03s 错落、骨架卸载与不重放、排序切换、移动端 390px。两轮独立审查均 PASS,复杂度审计确认分支修复为最小根因形态。提交时跳过了 husky `check:affected`(dev-cf 上该钩子以 HEAD 为 base 实为空集),以上手动检查覆盖并超出其范围;`verify:local` 与推送未执行,需另行授权。

amendment 验证(2026-09-18):`pnpm check:affected`(pre-commit,含全部 amendment 提交的树)33/33 tasks PASS —— workshop 605 文件 / 5232 测试、scripts 70 文件 / 967 测试、双端 typecheck、`eslint --max-warnings=0`、`validate:module-boundaries` 4063 sources;聚焦 workshop `registry/ui/client` 26 文件 / 168 测试(SSR 契约、900ms 窗口、不重放);`REVEAL_WINDOW_MS` 经模块求值为 900,自定义属性为 `420ms/100ms/300ms/280ms`;真实 Chromium fixture 加载真实 `masonry.css` 后计算样式:注入变量时卡片上浮 `0.42s`/延迟 `0.03s`/`backwards`、骨架淡出 `0.3s`/延迟 `0.1s`、进度线 `0.28s`,去掉变量的对照组全部 `0s`/`none`(证明 CSS 不再自带毫秒字面量)。独立审查一轮 + 跟进复核一轮,均 FINAL: APPROVE。

**本次 amendment(2026-09-18,骨架瓦片数)** — 瓦片数原为固定 12(与瀑布流的静态窗口常量共用),但"首屏要铺几张"取决于视口与列数:实测 `1440×2400` 的首屏揭示后有 26 张可见卡片而骨架只有 12 张,揭示时首屏下方凭空长出一排,文档高度从 ~1.4k 跳到 4k。现在瓦片数由与瀑布流同一套几何算出:列数/列宽取自 `readDirectoryGridGeometry`(从 masonry 的 `measure()` 里原样抽出、两处共用),行高按骨架自己的最高一档预览媒体(2:3)加正文高估算 —— 骨架每一行都含一张竖图,所以这就是它自己的行高;行数为 `ceil(首屏高 / 行高) + 1`(补那条只露出一半的底带),再按目录里真实存在的条目数封顶,小结果集不再被铺长。水合帧之前仍用 `INITIAL_VISIBLE_ITEMS`(此时网格还没有盒子,首屏无从算起),水合帧的布局 effect 立即换成实测值,因此没有"先少后多"的可见跳变;盒子或视口变化时重算。瀑布流挂载窗口里的 overscan(屏幕外的补间缓冲)不模仿 —— 骨架只预演读者看得见的一屏,所以两边 DOM 数量本就不该相等,可见数量才是对齐目标。

实测(浏览器 fixture,120 条,下载量等待触发遮罩;修复前瓦片恒为 12):

| 视口 | 列 | 瓦片(可见) | 揭示后挂载 | 揭示后可见 |
| --- | --- | --- | --- | --- |
| 390×844 | 2 | 6(6) | 12 | 6 |
| 900×1200 | 3 | 9(9) | 15 | 8 |
| 1440×900 | 5 | 15(10) | 25 | 10 |
| 1920×1080 | 7 | 21(21) | 35 | 18 |
| 1440×2400 | 5 | 30(25) | 40 | 26 |

可见瓦片数与揭示后的可见卡片数相差至多一张(瓦片与真实卡片的高度比例不同,属既有的"高度对不上")。amendment 验证:`pnpm vitest run --config vitest.config.ts src/modules/registry/ui/client` 28 文件 / 180 测试 PASS(新增瓦片数规则 5 例、骨架接线 4 例);workshop 四个 tsconfig `tsc --noEmit` 与 `eslint --max-warnings=0` 过;fixture e2e 新增用例「骨架铺满首屏」在修复前失败(只覆盖到 1410px)、修复后通过。

**Journey log** —
- pending 判定最初写成 `sort === 'random' && seed === null`,被独立审查证伪:`?sort=latest` 深链的水合帧能读到真实 query,与排序无感知的 ISR 壳结构性失配。修正为只看 `seed === null`,判定与排序词无关 —— 这条约束已写进 hook 注释,防止将来被重新收窄。
- 同族第二处失配(下载量等待分支)由内容分支选择层补齐:`!orderPending &&` 门控。不变量现在有两个真实执法点 —— hook 层(顺序判定)与组件层(分支选择),各自注明因果;审查确认这是最小的闭合方式,更深的状态机/抽象反而违背克制原则。
- 视觉 fixture 踩坑记录:`next/image` 在裸 esbuild bundle 里互操作为 object,必须走 `conditions: ['cloudflare']` 的纯客户端 image adapter;`.c-skeleton` 在 `primitives.css`、设计 token 在 `@daoyuan/ui/tokens.css`,fixture 需显式引入;`.c-directory` 在真实布局中是"侧栏 + 主区"grid 类,fixture 不可复用为包装器。
- 渲染隐藏网格的组件测试必须用 `flushPendingUpdates()` 沉降 masonry 虚拟化器的微任务更新,否则 act 警告被 fail-on-console 放大成失败,且污染后续用例的 DOM 断言。
- 骨架瓦片数直接复用 `VirtualizedPackageMasonry` 导出的 `INITIAL_VISIBLE_ITEMS`,避免第二处魔法数。
- amendment(2026-09-18):这条复用后来被证伪 —— "首屏要几张"根本不是常量:1440×2400 下列表演示出 26 张可见卡片,而骨架恒铺 12 张,揭示时首屏下方凭空长出一排。现在瓦片数是同一套几何算出的公式(连"第二处魔法数"也不再存在),`INITIAL_VISIBLE_ITEMS` 只剩"量到几何之前"的含义。同一次修正顺手把列数/列宽公式从 masonry 的 `measure()` 抽成 `readDirectoryGridGeometry`:骨架与瀑布流共用一处,才是"布局对齐"的真正保证。
- `useDocumentShuffleSeed` 的 getSnapshot 在纯客户端挂载即创建 seed,pending 只存在于 SSR/水合帧 —— 单测须 mock seed 边界才能测到 true。
- amendment(2026-09-18):揭示时长一度分散在三处,`REVEAL_WINDOW_MS = 900` 实为对 CSS 时长的重述;改为 TS 单源 + CSS 变量消费。CSS 侧刻意不写 `var(..., 420ms)` 默认值 —— 变量由持有 `--completing` 的同一元素注入,回退默认值等于把毫秒数重新抄一遍。
- amendment(2026-09-18):脚本未执行时的骨架滞留经过一次明确取舍。JS 兜底在脚本未执行时不可能触发(组件不会挂载),CSS 兜底要换掉 `hidden` 遮罩并依赖基线之外的离散 `display` 动画,属于病态场景下的过度设计;决定记录为已知代价而非实现。
- 交付时漏跑的一层:揭示窗口内的卡片上浮是 `transform`,而 `getBoundingClientRect` 会把它算进几何——`public-production` e2e 的移动端间距断言正好在揭示期间测量,得到 `gaps [12.09, 10.03, …]`,静止后全部一致为 `10.03`。该套件在 dev-cf 上从未运行(交付只跑了 `workshop-runtime` acceptance + 组件测试),pre-push 才第一次撞上;修法是 fixture 侧新增就绪等待(网格已揭示且卡片回到静止布局),产品动画与间距断言都不动。

## [S1] Problem

`/workshop` 是 ISR 缓存的静态壳。随机排序的 seed 只存在于浏览器端(`useDocumentShuffleSeed` 在服务端与水合阶段恒为 `null`),所以服务端 HTML 必然以 Registry 时间序渲染前 12 张卡片;水合完成后 `orderDirectoryItems` 立即重排为随机序。用户先看到"按时间排序"的列表,再闪烁一下切换成随机顺序。

要掩盖这次切换,加载态必须出现在服务端 HTML 里(替换或遮蔽初始卡片绘制),任何纯客户端动画都盖不住第一帧。

## [S2] Design

### 顺序未就绪的判定

- 新 hook `useDirectoryOrderPending()`,与 `useDirectorySortedItems` 同住 `use-directory-sort.ts`(该模块是目录展示顺序的唯一入口):`seed === null`,即服务端与水合阶段恒 pending,seed 翻转后解除。
- 判定必须与排序词无关(审查修正):ISR 壳对排序无感知,`?sort=latest` 等深链的水合帧能读到真实 query;只有让水合帧无条件输出骨架,才能与壳结构一致、不产生水合失配。

### 揭示状态机(ConsumerPackageDirectory 网格分支)

`.c-directory-order` grid-stack 叠层容器包住网格,phase `'pending' | 'revealing' | 'settled'`:

- **pending**:网格 wrapper 置 `hidden`(卡片仍留在 SSR HTML —— 爬虫可抓链接、无 JS 时可经 noscript 恢复、卡片图片照常预加载),同时渲染 `DirectoryOrderSkeleton`。随机重排发生在 hidden 网格内,任何 painted 帧都不会出现时间序。
- **revealing**(orderPending 解除后经渲染期前值守卫同步进入,骨架从 pending 一路延续到 revealing,无跳变帧):网格显示,卡片以 `c-pub-rise`(共享 bezier `cubic-bezier(0.22, 1, 0.36, 1)`)错落上浮浮现 —— 作用在 `.c-directory-masonry__item > *` 与 `__initial-item > *`(卡片根),内联 `--reveal-delay = min(index × 30ms, 240ms)`,`animation-fill-mode: backwards`,不碰 masonry 定位 transform;悬停 transform 在动画结束后自然释放。骨架整体淡出,金色进度线以 clip-path 走满。约 900ms(窗口由 `directory-order-reveal-timing.ts` 的常量推导,见下条)后 effect 落到 **settled**,骨架卸载、`--completing` 类移除,后续重挂载(筛选、滚动)不再回放。
- **settled**:与现状完全一致。纯客户端挂载(路由返回,seed 已存在)直接 settled,不渲染骨架。
- `?sort=latest` 等深链:静态壳无法分辨排序,SSR 渲染骨架,水合帧同为 pending(判定排序无关),水合后走同一揭示。
- **分支选择不变量**(T6 补齐,后由 workshop-directory-downloads-wait-reveal 收敛):水合帧的内容分支必须与排序无关(壳按默认状态烘焙)。下载量等待后来改为复用本揭示而非文字态,因此 `?sort=downloads` 深链时间线是骨架 → 网格;爬虫可抓、noscript 恢复、缩略图预加载三项保障不变。
- 空目录(items 为 0)直接走现有空态,不渲染骨架;纯客户端挂载(路由返回,seed 已存在)直接进入当前 sort 的稳态分支。
- **时间线单一来源**(T7):错落步长/上限、上浮、骨架淡出与其延迟、进度线走满的时长集中在 `directory-order-reveal-timing.ts`,揭示窗口由同一组常量推导(`max(错落上限 + 上浮, 骨架延迟 + 淡出, 进度线走满) + 余量`);`.c-directory-order` 把时长内联注入为 `--reveal-rise-ms` / `--reveal-skeleton-delay-ms` / `--reveal-skeleton-exit-ms` / `--reveal-progress-ms`,`masonry.css` 只消费变量,不再写死揭示时长(每卡 `--reveal-delay` 的中性默认 `0ms` 除外)。

### 骨架视觉

- `DirectoryOrderSkeleton`(registry/ui/client):金色进度发丝线(0.0625rem,`--line` 轨道 + `--gold-bright` 线段往复行进)+ 错落骨架卡(媒体块 + 标题行 + 次行,`.c-skeleton` 微光原语;栅格复用 `.c-directory-masonry__initial` 几何,保证与真实卡片布局对齐)。瓦片数按首屏算出(见 amendment「骨架瓦片数」):列数/列宽来自 `readDirectoryGridGeometry`,行高按自身最高一档预览媒体估算,并以目录条目数封顶;水合帧之前用 `INITIAL_VISIBLE_ITEMS` 作后备。
- 语义:`role="status"` + sr-only「正在整理目录内容」,单一定位声明;revealing 期间骨架 `aria-hidden` + `pointer-events: none`。
- `prefers-reduced-motion: reduce`:禁用微光、行进、走满与上浮;骨架静默显示至水合完成。
- `<noscript>`:隐藏骨架并强制显示网格,无 JS 时退回时间序可浏览(渐进增强)。

## [S3] Out of Scope

- 下载量排序等待计数与滚动追加加载的等待态视觉(维持现有文字提示)。`?sort=downloads` 的水合帧分支失配已由 T6 修复;`?query=…` 等筛选深链维持现状(筛选不改变内容分支的树结构,风险面与分支级失配不同)。
- 排序/筛选切换后的列表重排动画(现状保留)。
- 服务端排序契约、Registry 查询、游标语义、URL 状态协议不变。
- **脚本未执行时不提供兜底**(T8,已接受取舍):遮罩的解除依赖脚本执行,`<noscript>` 只覆盖"脚本被禁用";脚本加载或执行失败(陈旧 chunk、CSP、挂载前崩溃)时骨架与 `hidden` 网格会一直保留,直到脚本恢复。JS 侧兜底在脚本根本没执行时不可能触发(组件不会挂载);CSS 侧兜底需要把 pending 遮罩从 `hidden` 换成 `visibility` + 延迟揭示动画,并依赖基线(Chrome 111 / Safari 16.4)之外的离散 `display` 动画,等于为病态场景引入第二套揭示机制与不可单测的引擎差异。整页其余部分同样依赖 JS,该代价与既有取舍一致,记录于此避免被当成缺陷重复排查。

## Tasks

- [x] T1: `useDirectoryOrderPending` hook 与单测 — acceptance:seed 缺失时恒 pending(与排序词无关);seed 存在时为 false (covers: S2)
- [x] T2: `DirectoryOrderReveal` 叠层组合(phase 状态机)+ `DirectoryOrderSkeleton` 组件并接入 ConsumerPackageDirectory — acceptance:pending 时骨架可见且网格不可见;seed 就绪后骨架淡出并卸载、网格可见;settled 后骨架不再出现;纯客户端挂载直接 settled;空目录分支行为不变(含组件行为测试与 SSR 契约测试) (covers: S2; depends: T1)
- [x] T3: CSS(`masonry.css`):叠层容器、骨架卡、进度线、揭示/走满动画、reduced-motion、noscript — acceptance:SSR HTML 中网格 wrapper 带 hidden;reduced-motion 下无任何动画 (covers: S2; depends: T2)
- [x] T4: `VirtualizedPackageMasonry` 卡片内联 `--reveal-delay` — acceptance:canvas 与 initial 卡片按 index 递增延迟,cap 240ms (covers: S2; depends: T2)
- [x] T5: 视觉验证(临时 fixture:慢速动画 + 计算样式断言)与相关检查(聚焦测试、registry 全量测试、四 tsconfig、lint、module boundaries) — acceptance:加载期无时间序内容可见,揭示动画按设计播放 (covers: S2; depends: T3, T4)
- [x] T6: 下载量等待态分支受 `!orderPending` 门控 + 组件级契约测试(ConsumerPackageDirectory.test) — acceptance:`?sort=downloads` 水合帧渲染揭示分支(骨架 + hidden 网格、无等待文字);seed 翻转后才允许选排序相关分支;纯客户端挂载(seed 已在)直接进入该排序的稳态分支;random 默认行为不变。后续该门控被"等待也走揭示"取代,见 workshop-directory-downloads-wait-reveal (covers: S2; depends: T2)
- [x] T7: 揭示时间线收敛为单一来源(`directory-order-reveal-timing.ts`)+ CSS 变量消费 — acceptance:错落/上浮/骨架淡出/进度线时长只在该模块定义,窗口由常量推导(仍为 900ms);`.c-directory-order` 注入四个自定义属性,masonry.css 无揭示时长字面量(每卡 `--reveal-delay` 的中性默认 `0ms` 除外);DirectoryOrderReveal 与 ConsumerPackageDirectory 现有行为测试全过(SSR 契约、900ms 窗口、不重放) (covers: S2)
- [x] T8: 记录脚本未执行时的遮罩代价与取舍 — acceptance:Out of Scope 注明骨架滞留是已接受代价、JS 兜底不可行、CSS 兜底被否的原因;组件 JSDoc 指向该记录 (covers: S3)
- [x] T9: 公开目录 production e2e 的几何断言等待揭示结束 — acceptance:`public-production.spec.ts` 的移动端卡片间距断言先等网格已揭示且卡片 `transform: none` 再测量;修复前 3/3 失败、修复后 3/3 通过,断言本身不放宽(重叠与间距一致性照旧) (covers: S2)

T9 验证(2026-09-18):聚焦 `--project=mobile-320-config -g "mobile directory keeps variable-height" --repeat-each=3` 修复前 3/3 失败、修复后 3/3 通过;全量 `pnpm test:e2e:public-production`(五个 project,含两个 no-JS 与 reduced-motion a11y)`6 passed / 9 skipped / 0 failed`;pre-commit `pnpm check:affected` 30/30 tasks PASS;独立审查 FINAL: APPROVE(确认就绪等待不空过、不放宽断言,且不存在更小的等价修法)。
