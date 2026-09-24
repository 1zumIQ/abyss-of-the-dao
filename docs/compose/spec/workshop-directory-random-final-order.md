---
feature: workshop-directory-random-final-order
status: delivered
updated: 2026-09-19
branch: workshop-random-order-reveal
commits: 815f92757..2d90be9fa
---

# 随机排序的揭示等待完整目录（/workshop 加载后重排的根因修复）

## Report

**What was built** — `/workshop`（与作者作品页共用同一目录组件）默认随机排序的揭示不再播出"注定被改写"的排列。随机序是稳定随机总序,已加载条目之间的相对顺序永不变,但**完整集合到齐之前不是最终排列**:续读到达的新条目会按分数插到可见卡片之前。揭示门控因此补上缺失的那块信号——`ConsumerPackageDirectory` 的等待现在由三部分构成:seed 未就绪、`sort === 'random' && collectionLoading`(新增)、下载量排名等待(不变);计数失败不旁路随机门控(随机不消费计数),续读失败则揭示已读到的部分集合(失败不是加载态,可操作的重试仍在页面下方的 `loadStatus`)。组件输入随之拆成 `collectionLoading` / `collectionFailed` 两个原始状态,下载量排序的阻断语义逐字不变;**wiki 画廊无需改动**,它的数据在水合时就是完整列表,揭示播出的必然是最终顺序。

`useDirectoryCollection` 的完成态续读按「快照来源 + 起始页游标 + 查询范围」记入会话缓存(每个 registry 客户端一份的 `WeakMap`,与 pinned 会话同构):路由返回与筛选往返的重挂载首帧即得到完整集合,不闪骨架、不重播揭示,`latest` 的"返回后末尾追加一截"也随之消失。起始页游标进键是独立审查后的修正——壳陈旧时壳的第一页与快照的第一页是两个窗口,壳起步的续读不得挡住 registry 的权威页;重挂载复现同一页,命中不变。缓存只记忆成功结果(失败与重试必须真的重走),快照会话离开 `ready` 即失效,上限 16 是保留量的界(一条完整集合持有整份条目数组)。

代价是明确的:冷访问的骨架窗口从"seed 就绪"延长到"快照就绪 + 续读完成"(续读是本地快照上的两页游标,网络长杆仍是快照本身);壳陈旧窗口内以壳起步的续读若先于 pinned 换页完成,会先播一次揭示再走一次,规范把它记为已接受残留。

**Verification** —

- `pnpm check:affected` → 30/30 tasks PASS(workshop 四个 tsconfig typecheck、`eslint --max-warnings=0`、`test:unit` 608 文件 / 5253 测试、`validate:module-boundaries`);提交 `2d90be9fa` 的 pre-commit 复跑同样 30/30。
- `npx vitest run src/modules/registry src/modules/local-preview` → 154 文件 / 1695 测试 PASS(含新增 hook 用例与改写后的页面级用例)。
- `pnpm validate:module-boundaries` → PASS(4068 production sources)。
- 真浏览器(静态夹具,`PLAYWRIGHT_BASE_URL` 指向空地址以避免启动 dev server):`npx playwright test e2e/workshop-directory-reorder.spec.ts` → 4 passed(揭示/重排/骨架覆盖的浏览器路径无回归)。
- 变异验证(每条只让对应用例失败):门控置 `false` → 3 个组件用例失败;缓存读取置 `null` → 重挂载用例失败;删掉失效清除 → 快照离开 ready 的用例失败;键里去掉起始页游标 → "不同第一页不得复用"用例失败。
- 未验证:真实 Rust/Neon registry 上的端到端时间线(本地无可用快照);浏览器层未新增续读用例,理由见 S2.4。
- 独立审查两轮:首轮 APPROVE(3 minor:缓存键的首帧盲区、上限取值缺依据、S2.4 夹具理由引错)+ 跟进复核 APPROVE(确认键修正正确充分、16 的取向成立、复杂度审计无新增冗余)。

**Journey log** —

1. 根因不在揭示机制而在**门控信号**:揭示原语早已与 wiki 共用,但 workshop 的"顺序未最终确定"只覆盖了 seed 与下载量排名;集合仍在增长这件事没人告诉它。顺着"谁在顺序确定前修改 items"排查,自然落在续读上。
2. 页面级用例 "keeps filters and existing cards while completing the directory" 的旧前提正是本次要取消的行为(续读期间画出部分集合),改写为"未完成不绘制 + 控件可交互 + 完成后可排序";组件级补充失败路径用例,保证"部分集合仍可读"这条旧契约没有丢失。
3. 缓存作用域踩坑:模块级 `Map` 让同 scope 的不同 registry(测试替身)互相穿透,一个无关用例因此变红;改为按 registry 客户端实例的 `WeakMap`(仓库既有 pinned 会话形状)后,会话作用域与测试隔离同时成立。
4. 独立审查的第一轮指出键只看到(来源, 范围)会让壳起步的续读挡住快照页——"会话内一致性 vs 权威内容"的取舍被重新裁定为内容权威优先;游标只标识窗口起点(等量增删的巧合不保证同集合),这条残留与"壳先于换页完成"一起写进规范的残留窗口,不再继续加门控。
5. 浏览器 e2e 不可得的边界:签名 registry 夹具的条目上限(30)低于页大小(60),游标链在夹具里根本不会出现;浏览器套件里的静态页直接以 props 挂载组件,加开关只会重证 prop 接线。同一条 `displayPending → DirectoryOrderReveal` 路径已由下载量阻断用例在浏览器里覆盖。

## [S1] Problem

`/workshop`（与作者作品页共用同一目录组件）默认随机排序。用户仍然看到:加载动画(骨架 + 错落上浮揭示)播完之后,网格过一会儿自己重排一次——新卡片插到可见卡片前面,已加载的卡片被挤走。

根因在数据管线而不是揭示机制:

- 随机排序是稳定随机总序(score = f(seed, packageId)),已加载条目之间的相对顺序永不改变;但**完整集合到齐之前,排列不是最终排列**——续读到达的新条目会按分数插到可见卡片之前。
- 页面的 ISR 壳只烘焙第一页(`limit: 60` + `nextCursor`);客户端挂载后由 `useDirectoryCollection` 走 Registry 游标链补齐整个目录。揭示门控 `displayPending = orderPending || (downloads 排名等待)` 只覆盖"seed 未就绪"与"下载量排名等待",**不覆盖集合增长**:seed 在水合后立即可用,揭示随即播出"第一页 60 条的随机排列",快照加载 + 续读完成后条目从 60 → 全量,首屏可见地重排一次。
- 每次客户端路由返回目录都会重走续读(`useDirectoryCollection` 无缓存;下载量计数有 SWR 缓存,续读没有),所以返回目录也会重演一次。

wiki 画廊没有这个现象,原因不是揭示原语不同——`useRevealPhase` 已是共享原语——而是 wiki 的画廊数据在水合时就是**完整列表**(服务端渲染,没有客户端续读),揭示播出的必然是最终顺序。workshop 的"顺序未最终确定"信号少了一块:集合尚未到齐。

## [S2] Design

沿用既有概念:凡是"展示顺序还不是最终顺序"的等待,都交给同一个揭示(种子等待、下载量排名等待已是先例)。随机排序补上缺失的那块。

### S2.1 展示门控补全(ConsumerPackageDirectory)

- 组件的等待信号改为三部分:`orderPending`(seed 未就绪,不变)、`insertionPending = sort === 'random' && collectionLoading`、`rankingPending`(下载量,不变)。`displayPending = orderPending || insertionPending || (rankingPending && !countsFailed)`。
- `countsFailed` **不得**旁路随机门控:随机排序不消费下载量计数,计数失败与集合是否到齐无关;旁路会让随机在 seed 就绪时提前揭示部分集合,重演本缺陷。
- 续读失败不是加载态:失败时 `collectionLoading` 为 false,随机排序揭示部分集合(随机对子集完全可用),可操作的重试仍走页面下方既有 `loadStatus`。下载量排序在续读失败时保持阻断(部分排名会把缺项当成 0,是已记录的既有取舍),其语义不变。
- 集合到齐后解除阻断,走既有的同一次揭示;`useRevealPhase` 的重入语义不变。
- 水合帧不变量保持:`!orderPending` 仍是结构层面的分支保证,水合帧(永远 `orderPending`)输出骨架,与 ISR 壳一致;`insertionPending` 只在既有分支之内延长 pending,不引入新的分支结构。

### S2.2 续读结果按会话记忆(useDirectoryCollection)

- 完整集合的续读是(快照, 起始页, 查询范围)的纯函数,一次会话内不必重走。完成的续读按「快照来源 + 起始页游标 + 查询范围」记入模块级缓存(每个 registry 会话一份,`WeakMap` 与 pinned 会话同构):重挂载(路由返回、筛选往返)立即得到完整集合,`loading` 从首帧起为 false,既不闪骨架也不重播揭示,`latest` 的"返回后末尾追加一截"也随之消失。
- 起始页游标参与键:游标标识这一页的位置(keyset 窗口起点),不同游标 ⇒ 不同窗口,两者的续读结果不得互相套用——registry 是内容的权威,壳只是起点,这一窗口内仍按既有语义收敛(pinned 换页后重走)。游标相同不保证集合相同(窗口内等量增删的巧合归入下面的残留窗口);重挂载复现的是同一页,游标相同,照旧命中。
- 缓存只在续读**成功完成**时写入;失败不记忆(重试必须真的重走)。快照会话状态离开 `ready`(过期、重试)即整体失效——那是文档内快照被替换的唯一时机。缓存按写入次序封顶(上限是保留量的界:一条完整集合持有整份条目数组,16 条与 pinned 会话 32 条路由页同量级;被淘汰的范围只是重走一次本地游标链)。
- 缓存读取以 `status === 'ready'` 为前提,避免快照替换过程的过渡帧读到旧条目。
- 残留窗口(已接受):壳陈旧且以壳第一页起步的续读先于 pinned 换页完成时,揭示会先播出壳起步的集合,换页后再走一次续读与揭示。它需要两条微任务链的逆序(pinned 查询先发出且通常先落地),且只在壳陈旧的窗口内;不为此引入"等待权威页"的第二道门控。

### S2.3 组件输入的形态

- `collectionPending`(loading ∥ failed)一个布尔同时服务两个语义不同的消费方:下载量阻断(需要 failed 也算"未就绪")与随机门控(只需要 loading)。拆成 `collectionLoading` 与 `collectionFailed` 两个原始输入,组件内部自行推导 `collectionPending`;两个调用方(目录页、作者作品页)机械跟随。`needsCompleteDirectory` 保持 downloads 专用(它驱动排序选项禁用,随机必须始终可选——它就是默认排序)。

### S2.4 测试边界

- 组件(ConsumerPackageDirectory):随机默认 + 续读中 → seed 就绪仍停留骨架、网格隐藏;续读完成 → 同一次揭示;续读失败 → 揭示部分集合(无骨架);计数失败不旁路随机门控;latest + 续读中 → seed 就绪即揭示(门控最小化)。既有 downloads 分支用例不动。
- 续读 hook:重挂载命中缓存(立即完整、`loading` 首帧 false、不重走);同一范围换了起始页不得沿用旧集合;会话状态离开 ready 后缓存失效并重走;失败不缓存、重试重走。
- 页面级集成(真实 `ConsumerDirectoryPage` + 真实 hook + 真实门控,registry 上下文为替身):续读未完成时第一页不绘制(骨架在、网格隐藏),筛选与排序控件保持可交互,续读完成后揭示完整集合并可继续排序。原用例"续读期间保留既有卡片"的前提被本次修复取代,改为断言新的"未完成不绘制"契约。
- 不新增浏览器 e2e:签名 registry 夹具的目录条目上限是 30(`public-route-registry-fixture.ts`)低于 60 的页大小,游标链在那里永远不会出现;而浏览器套件用的 `directory-interaction` 静态页直接以 props 挂载 `ConsumerPackageDirectory`(不经 registry 上下文与续读),在它上面加一个 `collectionLoading` 开关只会把已单测过的 prop 接线再证一遍,而 `displayPending → DirectoryOrderReveal` 这条路径的浏览器行为已由 downloads 阻断用例覆盖(骨架在、网格隐藏、隐藏期间零补间)。
- 不为排序切换、筛选切换增加新用例(既有 FLIP/揭示覆盖不变)。

## [S3] Out of Scope

- 不改数据管线:ISR 壳仍是第一页 + 客户端续读(把完整目录烘焙进壳会线性放大载荷,且客户端快照查询仍按页返回,需要成对改造);不改 Registry 查询契约、游标语义、URL 状态协议。
- 不改下载量排序的等待与失败语义(含"续读失败时骨架持续"的已记录取舍)。
- 不改揭示视觉、时长、骨架瓦片数与 `prefers-reduced-motion`/`noscript` 行为。
- 不改 wiki 画廊(其数据在水合前完整,无需门控);不为 wiki 增加任何东西。
- 不给 `latest` 加门控(Registry 顺序只追加,首屏永不重排)。
- 代价接受:冷访问的骨架窗口从"seed 就绪"延长到"快照就绪 + 续读完成"(本地快照上的两页游标,网络仍是长杆);这是"揭示即最终顺序"的固有代价,用户目标明确选择它。
- 不给陈旧壳窗口再加一道"等待权威页"的门控(见 S2.2 残留窗口):它需要把 pinned 的来源/状态穿进 hook,并在 pinned 失败时另立释放条件,复杂度高于该窗口的收益。

## Tasks

- [x] T1: `useDirectoryCollection` 完成态记忆(按 registry 会话的模块缓存 + 失效规则)+ hook 测试 — acceptance: 重挂载立即得到完整集合且不重走;状态离开 ready 后重走;失败不缓存 (covers: S2.2)
- [x] T2: 组件等待信号补全(prop 拆分为 loading/failed、`insertionPending` 接入门控、`countsFailed` 不旁路)+ 两个调用方跟随 + 组件测试 — acceptance: 随机默认在续读期间保持骨架、续读完成走揭示、失败揭示部分集合、latest 不受门控 (covers: S2.1, S2.3)
- [x] T3: 页面级集成用例改到新契约(续读期间不绘制第一页、控件可交互、完成后揭示完整集合)— acceptance: 原"续读期间保留既有卡片"用例被替换为新契约且通过 (covers: S2.4)
- [x] T4: 验证与独立审查 — acceptance: 聚焦单测/typecheck/lint/`validate:module-boundaries`/`check:affected` 全绿;独立审查含"新增复杂度是否合理"专项结论且无 critical finding (depends: T1, T2, T3)
