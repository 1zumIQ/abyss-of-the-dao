---
feature: workshop-preview-client-profile-alignment
status: delivered
updated: 2026-09-17
branch: ui
commits: 05761a1c132867f29e460ac4e190f9263ccc3b8f..22c514300
---

# Workshop 预览客户端预算与宿主协议对齐

## Report

**What was built** — 预览的客户端画像不再是一组独立魔数：闭包的 release 数与 entries 数直接取自
`WORKSHOP_TAVERN_PROTOCOL_LIMITS`（768 / 10,240，与酒馆宿主协议同额，宿主把安装集合、应用计划
的 source/target、已选组件与计划逻辑条目封在同一组数字上），字节预算 64 MiB，单文档 entries 上限
（4,096）与整机闭包上限分离；视图模型维度全部由该闭包与本地快照条目上限推导，纯展示维度改为截断。
闭包的每一处守卫改为调用 registry 侧唯一的三维评估，闭包内不再保留第二份上限表。

**真实超限现在说人话** — worker 与客户端拉取计划两条路径都把"撞到哪个维度、实测多少、上限多少"
带进失败诊断，浮动提示显示「内容过多：<维度> 已达 N（上限 M）」且不再可重试，复制诊断里带机器可读的
`预算 / 上限 / 本次检测到`。达到预算 75% 时按 worker 会话记录一次水位埋点（净化信封 + 有界
`counters`，隐私闸门改为保留声明 severity，因此既有 4xx 失败改为 `warning` 上报），差异视图的条目行
复用检查器已有的分页控件按页渲染。

**Verification** — `pnpm validate:module-boundaries` PASS（4048 sources）；workshop `tsc`（project /
test / cloudflare / workers-test 四套配置）PASS；workshop `eslint src --max-warnings=0` PASS；
workshop unit 590 文件 / 5125 测试 PASS；workflow 8/9 PASS；workers 7/41 PASS；`packages/catalog`
tsc+eslint+50 文件/353 测试 PASS；`apps/scripts` tsc+68 文件/944 测试 PASS；两次提交的 pre-commit
`pnpm check:affected` 均 42/42 PASS。Rust resolver 与浏览器 e2e 未在本机运行。

**Journey log** — 1) 先把 768/10,240 当成客户端数字实现，随后发现宿主协议 `packages` 上限才是
真实闸门（预览可过但写入必失败），于是把两个上限一起抬并让客户端从协议常量推导。2) 审查指出
`graphEdges`/`graphUnresolvedRelations` 是两侧并集：改乘 2 之后这两条断言（以及 `graphNodes` 的
两侧重复断言）变得可证明不可达，按"只为未被其他断言界定的维度保留断言"的规则删除。3) 审查还指出
客户端拉取计划的超限路径仍在邀请重试：读错误改由端口契约方拥有并携带维度与数值，该路径才与 worker
路径文案一致。4) 视口无关的差异视图分页选择复用检查器控件而不是引入虚拟化依赖，两条路径共用同一个
基准页容量。5) 迁移期两个 worker 测试原本依赖旧上限（128 个包），改为依赖推导值；其中"意图超限回滚"
一条因新上限需要约 1537 个包且夹具语义不允许，合并进"替换卡超限回滚"测试并保留其后续变更仍生效的断言。

## [S1] Problem

预览会话对"整套已安装内容 + 本次候选"做一次全量校验，上限是一组固定数字：
闭包 64 个 release、4,096 条 entries、32 MiB canonical bytes，以及视图模型 13 个
维度。真实用户装上数十个扩展后就会撞到其中一条，看到的却是
「检查没有完成，部分内容加载失败，请重试」——预算超限是确定性结果，重试永远不会
成功，复制的诊断也不含预算维度、上限与实测值。

代码审查进一步确认这组预算里有一批维度不成立：

- `diagnostics: 64` 面对的是闭集：诊断码全集只有 52 个（actual 37 + resolution 6 +
  check 10，其中 `DEPENDENCY_CYCLE` 重复），永不触发。
- `minimumConflictNodeIds: 128` 与 `graphNodes` 同值，且冲突证据里的 id 必须存在于图
  中（客户端 schema 以 non-dangling 校验），不会先触发。
- `packageSelections: 128` 是唯一硬上限（64 个包）的两倍。
- `graphRelationFactsPerSide: 1280`（约 250 KB）与 `graphEdges: 1024` 和真实成本项差
  1–2 个数量级：同一条状态消息里单条 entry 正文的字符串上限是 4 MiB。
- `diagnosticExplanations: 6` 断言失败，而同类展示数据 `diagnosticDetails: 12`
  是截断 + 省略计数，策略不一致。
- 差异视图逐条渲染每个变更条目、无分页无虚拟化（[LocalPreviewUnifiedDiff.tsx:145](../../../apps/workshop/src/modules/local-preview/ui/components/LocalPreviewUnifiedDiff.tsx)），
  同一面板的条目浏览器却是 6 条/页。

同时，宿主协议与客户端预算是同源不同值：`WORKSHOP_TAVERN_PROTOCOL_LIMITS` 把安装集合、
应用计划的 source/target、已选组件与计划逻辑条目闭包封在 256 个包 / 4,096 条条目
（[workshop-tavern.ts:1507](../../../packages/catalog/src/embed/protocol/workshop-tavern.ts)），
而客户端闭包上限可被配置成更高——闭包超过宿主上限时预览通过、写入酒馆必然被拒绝。

最后，客户端预算没有任何水位与埋点：没有 75% 预警，没有上报，团队看不到"接近上限"
的真实分布，只能靠用户截图定位。

## [S2] Design

### 单一来源：宿主协议即客户端上限

`WORKSHOP_TAVERN_PROTOCOL_LIMITS` 表达"一次安装/一次应用涉及的发布数与条目数"，成为
唯一权威数字；客户端预算从它推导，不再保留独立魔数。

- `packages: 256 → 768`：安装集合、应用计划 source/target、已选组件、环境扩展、
  计划 evidence 共用。
- `entries: 4_096 → 10_240`：计划逻辑条目闭包（source ∪ target 的包条目 + 卡正则 +
  主世界书）与每个包的账本清单共用。
- 删除 `artifacts`：它的两处用法（计划 evidence、artifact transfers）都是一条一个
  release，与 `packages` 同义；`artifactAggregateBytes`（128 MiB）保留为真正的字节闸门。
- 删除同样无人读取的 `worldbooks`：快照记录预算由 `WORKSHOP_TAVERN_READ_LIMITS` 承担。
- `REGISTRY_PREVIEW_MAX_RELEASES = WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages`，
  `REGISTRY_PREVIEW_MAX_ENTRIES = WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries`。

读取端只放宽上限：历史快照、历史发布文档、历史应用计划都不会因为本次改动被拒绝。

### 分离"单文档"与"闭包"上限

单文档与整机闭包是两个不同的资源，现在共用一个常量，导致"一个 mod 就能吃掉整份额度"。

- 新增 `RELEASE_DOCUMENT_MAX_ENTRIES = 4_096`（值不变），用于 ReleaseDocument schema、
  公开条目分页投影与内容会话的条目偏移上限；已发布字节的读取行为完全不变。
- 闭包上限 `REGISTRY_PREVIEW_MAX_ENTRIES = 10_240` 只用于一次预览/一次应用的聚合预算。
- `REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES: 32 MiB → 64 MiB`（决策）：条目上限提高
  2.5× 后保持每条约 6.4 KB 的宽裕度；字节仍是浏览器内存的真实闸门。

### 视图模型 profile 全部由闭包预算推导

`local-preview/ui/view-model/profile.ts` 不再声明独立数字，改为推导（括号内是结构依据）：

- `graphNodes = releases × 2`（节点 = 包 + 卡清单声明的已选组件；宿主把已选组件同额封在
  `packages`，因此两侧都受该上限约束。本地卡识别出的包不受宿主约束，此时先撞这一维，报出的
  维度是图而不是闭包——文案与处置相同，spec 不再声称它一定是闭包上限）。
- `packageSelections = releases × 2`（actual ∪ proposed ∪ intents ≤ 两侧各一份）。
- `diffNodeItems = graphNodes × 2`（差异覆盖 actual ∪ proposed 两侧节点）。
- `diffEntryItems = entries + 本地快照 `localEntries` 上限`（包条目 ≤ 闭包条目，卡侧开关受本地
  快照输入上限约束，两个来源分别有据）。
- `graphRelationFactsPerSide = entries`（关系声明是逐条记录载荷，与条目共用预算——这是共享
  预算，不是可证明的上界：release 内的依赖/冲突 map 没有条数上限）。
- `graphEdges = graphUnresolvedRelations = entries × 2`（图的两侧各自累积，并集可达单侧预算的
  两倍）。
- `diagnostics = 诊断码全集大小`（由三个码表推导，跟随码表增长，永不成为新的魔数）。

规则：只为"取值没有被另一个断言先行界定"的维度保留断言，它负责在 wire 解码失败之前给出带
名字的失败。据此删除：`minimumConflictNodeIds`（= `graphNodes` 的子集）、
`minimumConflictEdgeIds`、`minimumConflictUnresolvedRelationIds`、`diagnostics`（诊断码是闭集，
上界即全集大小）、`graphEdges` 与 `graphUnresolvedRelations`（在 union 预算 ×2 生效后，它们被
逐侧的 facts 断言界定）、以及 `graphNodes` 在 actual/proposed 两侧的重复断言（`diff.nodes`
已是并集，`assertDiffCoversState` 维持该不变量）。`diagnosticExplanations` 由断言改为截断
（与 `diagnosticDetails` 一致，省略计数由既有生成器给出）。

### 75% 水位与埋点

- 闭包自身的每一处守卫改为调用 registry 侧唯一的三维评估
  （`assertRegistryPreviewClosureBudgetUsageV1`），它因此成为生产路径上的谓词，闭包内不再
  保留第二份上限表与断言。
- 75% 水位由客户端按同一比率（`REGISTRY_BUDGET_WARNING_RATIO = 0.75`）从用量推导
  （`localPreviewClosureWatermarksV1`），因此线上只传三个计数器，不额外传维度名枚举。
- 投影以新增字段暴露本次检查的闭包用量（`releases` / `entries` / `releaseDocumentBytes`），
  缺失即视为生产端缺陷（字段必填），历史读者忽略。
- Provider 在应用状态时检查该字段：任一预算 ≥ 75% 时按"每会话每水位集合一次"上报埋点
  （水位集合按 worker 会话重置）。埋点复用既有净化失败信封，新增一个有界 `counters`
  字段（标签 + 安全整数），并把隐私闸门改为保留信封声明的 severity。**影响面**：该闸门原先
  把所有事件压成 `error`，因此这次改动会让既有的 4xx Workshop 失败以 `warning` 上报
  （与契约声明的等级一致，但会改变依赖 level 的告警/过滤行为）。
- 不新增 UI 表面：水位是运维信号，用户侧只通过超限文案感知。

### 超限失败：正确的文案与可诊断的数值

保留硬失败（决策），但让它可读、可定位：

- worker 失败诊断新增可选 `profileViolation { budget, actual, limit }`（附加字段，
  预算名 = 闭包三项 + 视图模型维度名；闭包维度在 worker 内把 registry 的预算名翻译成本地
  维度名，UI 再映射成中文维度标签），历史读者忽略。
- UI 文案改为「内容过多」+「<预算名> 已达 N（上限 M）」，`retryable: false`，不再引导
  重试；复制诊断包含同一组上限/实测值。
- 客户端拉取计划超限（>资源数、>字节、实时高水位）沿用既有
  `RELEASE_DOCUMENT_LOAD_FAILED`，由端口错误携带它测到的维度与数值，会话把它放进同一个
  `profileViolation`，因此这条路径与 worker 路径文案一致。

### 差异视图分页

把节点检查器已有的分页语言抽成一个共享控件（"已显示至 X / Y" + 上一页/下一页 +
`aria-live`），差异项复用同一控件对其条目行分页（沿用 6 条/页），不再逐条全量渲染。

### 事件与文档

`sanitizedWorkshopErrorSchema` 新增可选 `counters`；隐私闸门保留声明 severity；ADR §10、
registry wire 文档与本地配置预览架构文档同步记录新数值、单一来源与"单文档 ≠ 整机闭包"。

### 部署顺序

`apps/scripts`（酒馆脚本，独立发布）先于 Workshop 上线：新脚本才接受 768 包 /
10,240 条的应用计划；旧脚本遇到超过 256 包的计划会拒绝。对现有用户不构成回退——
这批用户今天在预览阶段就已经失败。

## [S3] Out of Scope

- 逐维上界的廉价边界测试留在共享谓词（`snapshot-budgets.test.ts`）上；publisher 侧"未解码
  原始输入度量"助手（`inspectRegistryPreviewClosureBudgetsV1`）已随本次改动删除，未实现的门禁
  需要时再按同一谓词重建。

- 不实现 ADR 声称但从未落地的"发布门禁按 client profile 校验"（需要真实安装规模分布，
  属于独立决策）。
- 不改 `localPreviewViewModelTextMaxLengthV1` / 解释文本上限的 `INTERNAL` 语义。
- 不引入虚拟化库；不改节点检查器已有的视口自适应分页。
- 不改宿主侧其它字节预算（`artifactAggregateBytes`、`snapshotBytes`、读取上限）。
- 不改本地快照输入预算（16 MiB / 4,096 条本地条目 / 20 万 JSON 节点）。

## Tasks

- [x] T1: 对齐宿主协议上限 — acceptance: `packages`=768、`entries`=10240 被安装集合/应用计划/组件选择共享，`artifacts` 字段移除且协议测试通过 (covers: S2)
- [x] T2: 分离单文档与闭包上限，闭包上限从协议推导、字节上限 64 MiB — acceptance: 单文档 4,096 条仍被接受、闭包 4,096 条不再触发上限、闭包跨文档 10,240 条被接受、10,241 条被拒 (covers: S2)
- [x] T3: 视图模型 profile 推导化 — acceptance: profile 值等于推导公式；不可达断言删除后 `diagnostics`/`minimumConflict*` 不再抛错；`diagnosticExplanations` 超限截断而非失败 (covers: S2; depends: T2)
- [x] T4: 75% 水位与埋点 — acceptance: 用量 ≥75% 时闭包结果携带 warningBudgets；provider 每会话每预算上报一次，载荷只含预算名与整数 (covers: S2; depends: T2)
- [x] T5: 超限文案与诊断 — acceptance: 超限失败显示「内容过多」+ 预算名/实测/上限，`retryable=false`，复制诊断含同组数值；worker 与客户端拉取计划两条路径一致 (covers: S2; depends: T2)
- [x] T6: 差异视图条目分页 — acceptance: 差异项条目行按页渲染，共享分页控件同时服务于检查器与差异视图 (covers: S2)
- [x] T7: 文档更新 — acceptance: ADR 固定资源预算节与 registry wire 文档记录新数值与单一来源 (covers: S2)
