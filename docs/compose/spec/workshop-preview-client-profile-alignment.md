---
feature: workshop-preview-client-profile-alignment
status: delivered
updated: 2026-09-17
branch: ui
commits: 566f0864187490e779e041a8f7e655ff6d37c780..09ca3801a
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
`预算 / 上限 / 本次检测到`；维度用用户数得出来的名字（`graphNodes` 报「扩展与组件数」而不是「配置图
节点数」），可报告的维度集合由类型穷尽。达到预算 75% 时按 worker 会话记录一次水位埋点（净化信封 +
有界 `counters`，隐私闸门改为保留声明 severity，因此既有 4xx 失败改为 `warning` 上报），差异视图的
条目行复用检查器已有的分页控件按页渲染；节点详情通道不再提供无谓的重试。

**Verification（含后续轮次）** — 第一轮：`pnpm validate:module-boundaries` PASS（4048 sources）；
workshop `tsc`（project / test / cloudflare / workers-test 四套配置）PASS；workshop
`eslint src --max-warnings=0` PASS；workshop unit 590 文件 / 5125 测试 PASS；workflow 8/9 PASS；
workers 7/41 PASS；`packages/catalog` tsc+eslint+50 文件/353 测试 PASS；`apps/scripts` tsc+68 文件/944
测试 PASS；两次提交的 pre-commit `pnpm check:affected` 均 42/42 PASS。后续轮次：workshop `tsc` 四套
配置 PASS；`eslint src --max-warnings=0` PASS；workshop unit 590 文件 / 5129 测试 PASS；
`validate:module-boundaries` PASS（4048 sources）；`packages/catalog` tsc + `src/embed/protocol` 14
文件/112 测试 PASS；`apps/scripts` tsc + `src/modules/workshop/tavern` 17 文件/422 测试 PASS；
workshop `build:cloudflare` PASS。P1 修复轮：workshop `tsc`（project / test 两套配置）PASS；三个改动文件
`eslint --max-warnings=0` PASS；workshop `src/modules/local-preview` + `src/modules/registry` +
`src/platform/observability` 153 文件 / 1679 测试 PASS；`validate:module-boundaries` PASS（4048
sources）。Rust resolver 与浏览器 e2e 未在本机运行。

**Journey log** — 1) 先把 768/10,240 当成客户端数字实现，随后发现宿主协议 `packages` 上限才是
真实闸门（预览可过但写入必失败），于是把两个上限一起抬并让客户端从协议常量推导。2) 审查指出
`graphEdges`/`graphUnresolvedRelations` 是两侧并集：改乘 2 之后这两条断言（以及 `graphNodes` 的
两侧重复断言）变得可证明不可达，按"只为未被其他断言界定的维度保留断言"的规则删除。3) 审查还指出
客户端拉取计划的超限路径仍在邀请重试：读错误改由端口契约方拥有并携带维度与数值，该路径才与 worker
路径文案一致。4) 视口无关的差异视图分页选择复用检查器控件而不是引入虚拟化依赖，两条路径共用同一个
基准页容量。5) 迁移期两个 worker 测试原本依赖旧上限（128 个包），改为依赖推导值；其中"意图超限回滚"
一条因新上限需要约 1537 个包且夹具语义不允许，合并进"替换卡超限回滚"测试并保留其后续变更仍生效的断言。

**后续轮次（2026-09-17，两轮独立评审之后）** — 6) 第二轮评审指出视图模型预算名枚举里有 5 个维度
不可达（`graphEdges`/`graphUnresolvedRelations`/`diagnostics`/`diagnosticExplanations`/
`diagnosticDetails`）：预算名枚举收窄为"拥有断言、且没有被更早的断言先界定"的维度，标签表因此天然
穷尽；这个规则由类型 + 清单共同维持——`assertLocalPreviewViewModelProfileV1` 只接受
`localPreviewReportableProfileNamesV1`（不在清单里的维度编译不过），清单本身由 profile 测试钉住，
所以放宽"能怪哪个维度"是一次显式改动；`diffNodeItems`（与 `graphNodes` 断言同一个
`diff.nodes.length`、界更大）据此删除断言并退为 schema 兜底。7) 第一轮评审
判定 `packageSelections` 是 `graphNodes` 的影子、应当删除；实测反例：先 `add-unlocked` 再 `remove`
一个从未安装的包，install 清单会保留一条 `intent: remove` 条目，而该 id 既不在 actual 也不在
proposed，图里没有对应节点——`packageIds ⊆ diff.nodes` 不成立，所以该断言保留，并把这条路径写成
worker 测试（发布 UI 的三类 remove 入口——成员按钮、安装菜单与图冲突动作——都要求已安装，所以它是
协议边界的纵深防御而不是活路径）。
8) 第一轮评审指出 `graphNodes` 的维度名（配置图节点数）用户看不懂：改名为「扩展与组件数」，
并把上报维度与 `graphNodes` 显式绑定到测试里。9) 节点详情通道的超限失败原本仍提供重试：第一版把它
做成携带维度数值的详情响应字段，但 `components → client` 与 `client → view-model` 两条新依赖边被
模块边界校验拒绝（面板内自行分类需要在 components 层新开前者；也可以改由 panel/session 层分类后再把
结果当 prop 传下来，但为一条今天不可达的硬化路径不值得），改为面板不再提供重试、只指向
"收起后重新打开"这一对两类失败都成立的恢复动作（与该面板里节点详情失败的既有处置一致）。10)
`WORKSHOP_TAVERN_PROTOCOL_LIMITS` 的拆分尝试已回退：把常量搬进叶子模块后实测 registry domain 的
静态闭包**没有减少**（回退后 `snapshot-common.ts` 是 86 个模块，拆分态 87——多出的正是叶子模块
本身，它被 `workshop-tavern.ts` 转出；酒馆协议在两种状态下都仍经
`modules/assets/domain → workshop-dymod/contracts` 与 `catalog-data/workshop-card-manifests`
到达），即第一轮评审对该 import 的影响面判断不成立；与其为一个测不到的收益扩大已发布导出面，不如
记录真实耦合边——真正要收敛这条闭包，需要先断开 `assets/domain → workshop-dymod/contracts`
（独立项）。11) 分页控件收敛成一种计数文案（沿用公开内容清单的「已显示至 X / Y」），
`counter` 分支删除；差异视图不再为不在本页的分组渲染空 `<ul>`。

**P1 修复轮（2026-09-17 第三轮评审之后）** — 12) 第三轮独立评审实测发现：客户端拉取计划那条超限路径
的**失败类别**仍是 `RELEASE_DOCUMENT_CLOSURE_INVALID`，而 UI 按类别分派新文案，于是这条路径的用户
看到的是「检查没有完成，部分内容加载失败，请重试。」（`retryable: true`），复制诊断也不含维度与数值——
S2 声称的"两条路径文案一致"与 T5 的验收行都不成立，且是最常见的入口（真实用户装太多时先撞的就是
客户端端口：Worker 生成 fetch plan 时不校验闭包预算，第一道闸门是客户端的三维检查）。修法选的是
**让类别说实话**而不是放宽 UI 分派：端口测到预算时，失败与状态都取 `CLIENT_PROFILE_LIMIT_EXCEEDED`
（与 Worker 侧"测到的上限一律是该类别"同一条规则，`#classifyError` 早已如此），审计用诊断码仍是
`RELEASE_DOCUMENT_LOAD_FAILED`；这样 UI 的类别分派、文案表、标签表一个字都不用改，也没有新增分支。
实测两条输出：超限 →「内容过多：已安装扩展数已达 769（上限 768）…」`retryable: false` 且带
`profileViolation`；端口抛出的**裸**读错误（瞬时故障）→ 仍是「请重试」`retryable: true`，重试邀请
只在真正可能成功时保留。会话测试改为钉住类别 + 诊断码 + 数值，policy 侧补一条按生产形状
（`WorkshopPreviewImportError` 包装、`release-document-load` 阶段、`RELEASE_DOCUMENT_LOAD_FAILED`
诊断码）的用例，钉住该审计面也渲染同一句文案。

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
- `packageSelections = releases × 2`（安装清单 = 图的包节点 + 意图覆盖层里只属于覆盖层的移除条目：
  前者受 `graphNodes` 界定，后者既不在 actual 也不在 proposed，所以这一维不是 `graphNodes` 的影子，
  保留自己的断言）。
- `diffNodeItems = graphNodes × 2`（差异节点集与图的节点集相等，`assertDiffCoversState` 维持该
  等式，因此它是 schema 兜底而不是可达断言）。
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
逐侧的 facts 断言界定）、`diffNodeItems`（与 `graphNodes` 断言同一个量：`diff.nodes.length`，
且界更大）、以及 `graphNodes` 在 actual/proposed 两侧的重复断言（`diff.nodes` 已是并集，
`assertDiffCoversState` 维持该不变量）。`diagnosticExplanations` 由断言改为截断
（与 `diagnosticDetails` 一致，省略计数由既有生成器给出）。

该规则由类型 + 钉住的清单共同维持，而不是只靠注释：`assertLocalPreviewViewModelProfileV1` 只接受
`localPreviewReportableProfileNamesV1`，`localPreviewProfileViolationSchemaV1` 的预算名枚举只由
这一列表与闭包三项组成，`profileBudgetLabels` 因此天然穷尽——不在清单里的维度（既没有名字可报，
也没有标签）编译不过。类型判断不了某个清单成员是否已被更早的断言遮蔽，那一份判断由 profile 测试
钉住清单来承担：增删"能怪哪个维度"都必须显式改测试。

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
  预算名 = 闭包三项 + 可报告的视图模型维度；闭包维度在 worker 内把 registry 的预算名翻译成本地
  维度名，UI 再映射成中文维度标签），历史读者忽略。
- UI 文案改为「内容过多」+「<预算名> 已达 N（上限 M）」，`retryable: false`，不再引导
  重试；复制诊断包含同一组上限/实测值。维度标签、实测/上限的措辞与整句都在
  `ui/session/workshop-preview-failure-policy.ts` 的 `profileBudgetLabels` 与
  `profileViolationPresentation` 里单点给出，只有浮动失败提示渲染它。
- 客户端拉取计划超限（>资源数、>字节、实时高水位）由端口错误携带它测到的维度与数值，会话把它放进
  同一个 `profileViolation`，**并把失败类别取 `CLIENT_PROFILE_LIMIT_EXCEEDED`**——UI 按失败类别分派
  文案，只有类别与 Worker 路径相同，这条路径才拿到同一句文案（审计用诊断码仍是
  `RELEASE_DOCUMENT_LOAD_FAILED` + `release-document-load` 阶段，说明它停在读取那一步）。
- 节点详情通道（选择节点/展开条目）超限时只回 `CLIENT_PROFILE_LIMIT_EXCEEDED`，不带维度数值：该面板
  既区分不了容量超限与瞬时故障，也不能为了读错误类型去跨 `components → client` 的注册边界
  （见"后续轮次"）。所以它不再提供重试按钮——收起后再打开会重新发起读取，这个恢复动作对两类
  失败都成立，也与同一面板里节点详情失败的既有处置一致。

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
- 闭包跨文档累加 bytes 的路径由 `usage.releaseDocumentBytes` 的精确断言覆盖
  （`release-document-closure.test.ts` 的两文档用例等于两份字节之和）；64 MiB 这一条边界不在
  闭包层重复测试——它已在三层各覆盖一次：共享谓词（`snapshot-budgets.test.ts` 的 cap/cap+1）、
  worker protocol 的聚合解码（`protocol.test.ts` 用 6 段声明长度相加 = 上限 + 1 被拒）、客户端
  拉取计划（`preview-release-document-fetch.test.ts`，`fetchResource` 未被调用），重建约 64 MiB
  的真实 canonical 字节夹具不划算。

- 不实现 ADR 声称但从未落地的"发布门禁按 client profile 校验"（需要真实安装规模分布，
  属于独立决策）；ADR §10 与本地配置预览架构文档已按此改写，不再声称门禁存在。
- 不改 `localPreviewViewModelTextMaxLengthV1` / 解释文本上限的 `INTERNAL` 语义。
- 不引入虚拟化库；不改节点检查器已有的视口自适应分页。
- 不改宿主侧其它字节预算（`artifactAggregateBytes`、`snapshotBytes`、读取上限）。
- 不改本地快照输入预算（16 MiB / 4,096 条本地条目 / 20 万 JSON 节点）。

## Tasks

- [x] T1: 对齐宿主协议上限 — acceptance: `packages`=768、`entries`=10240 被安装集合/应用计划/组件选择共享，`artifacts` 字段移除且协议测试通过 (covers: S2)
- [x] T2: 分离单文档与闭包上限，闭包上限从协议推导、字节上限 64 MiB — acceptance: 单文档 4,096 条仍被接受、闭包 4,096 条不再触发上限、闭包跨文档 10,240 条被接受、10,241 条被拒 (covers: S2)
- [x] T3: 视图模型 profile 推导化 — acceptance: profile 值等于推导公式；不可达断言删除后 `diagnostics`/`minimumConflict*` 不再抛错；`diagnosticExplanations` 超限截断而非失败 (covers: S2; depends: T2)
- [x] T4: 75% 水位与埋点 — acceptance: 投影的闭包用量字段（releases/entries/releaseDocumentBytes）被客户端按同一比率换算成水位，provider 每会话每水位集合上报一次，载荷只含标签与安全整数 (covers: S2; depends: T2)
- [x] T5: 超限文案与诊断 — acceptance: 超限失败显示「内容过多」+ 预算名/实测/上限，`retryable=false`，复制诊断含同组数值；worker 与客户端拉取计划两条路径一致 (covers: S2; depends: T2)
- [x] T6: 差异视图条目分页 — acceptance: 差异项条目行按页渲染，共享分页控件同时服务于检查器与差异视图 (covers: S2)
- [x] T7: 文档更新 — acceptance: ADR 固定资源预算节与 registry wire 文档记录新数值与单一来源 (covers: S2)
