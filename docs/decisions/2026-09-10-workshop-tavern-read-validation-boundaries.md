# ADR：收窄 Tavern 读取校验并分离归属发现与正文投影

> 状态：Accepted（原四项读取修正已本地交付；9 月 12 日收敛的验证状态见配套规格；A1／U1 继续单独核实）
>
> 日期：2026-09-10
>
> 2026-09-12 修订：归属发现只读取物理名称保留 `DaoYuan Workshop · ` 前缀的书，
> 不扫描普通附加绑定，取消任意非前缀改名的识别。保留前缀的改名与孤儿检查继续支持。
> 去掉前缀的历史安装无法自动发现；安装、更新或卸载前须由用户恢复前缀及原角色绑定。
> 不增加扫描、自动改名、迁移或恢复机制。F1–F5 保留原调查证据，其中 F5 的全库
> 扫描要求已撤销；当前边界以本文 Decision 和
> [Tavern 集成规范](../architecture/workshop-tavern-integration-v2.md) 为准。
>
> 源码核对基线：`a04dbdffe0b2f7cc74fd78a182caf1fddb985fd1`
>
> 组件状态语义补充核对：`1aa165068024e453a84a7e005011954053744c97`
>
> 依据：[Tavern 集成规范](../architecture/workshop-tavern-integration-v2.md)、
> [角色写入身份闭合](../compose/spec/workshop-tavern-character-write-identity.md)、
> [读取作用域](../compose/spec/workshop-tavern-capture-read-scope.md)
>
> 相关已交付工作：[准入简化](../compose/spec/workshop-tavern-admission-simplification.md)、
> [宿主失败责任](../compose/spec/workshop-tavern-host-contract-failure-ownership.md)
>
> 实施与交付记录：[Workshop Tavern 读取边界简化](../compose/spec/workshop-tavern-read-validation-boundaries.md)。
> 下文 Findings 保留修复前诊断证据；当前实现与验证状态以交付记录为准。
> 本 ADR 不授权发布或修改用户 Tavern 数据。

## Context

本提案的目标是删除不服务于当前操作的检查和依赖。实施以减少读取前提、复用
现有机制为准，不借修复之名新增全局阻断、通用状态机、通用脏编辑跟踪、预算
管理框架或效果证明系统。下面的调查记录用于限定事实，不全部转化为本次开发任务。

用户先提供经过 ACU 处理的 v5.4.2 世界书，随后报告缺少插件和降级助手后的
角色 Regex 读取失败。Chrome 现场排查进一步发现，同一角色的多个聊天共享
角色级 Regex，但编辑器隐藏 JSON 保留了旧聊天文件名。工坊把这个无关差异
解释成角色 Regex 不可安全读取。

这些现象不能统一归为助手版本不兼容。当前问题涉及五种职责：识别资源归属、
读取业务数据、准备写入、确认持久化和同步编辑器 UI。部分读取继承了过大的
校验前提，部分必要的归属发现又被名称过滤截断。

“过度防御”“BUG”“问题放大”不是互斥分类：前者可以是设计原因，误阻断是
可观察 BUG，共享调用链和恢复条件不足则扩大影响。本文只评价具体检查的
业务证据，不把所有校验、缓存、复制或状态机一概归为过度设计。

### 证据等级与时效

| 等级 | 含义 | 限制 |
| --- | --- | --- |
| 现场观测 | 本次对话中对用户 Chrome 页面执行的只读检查 | 页面可变化；未留存用户完整数据或不可变生产 bundle，不能当作后续自动回归 |
| 隔离复现 | 在内存中构造最小宿主，调用仓库实际 owner bridge / adapter | 证明指定输入下的行为，不证明该输入已存在于用户数据 |
| 代码与测试证据 | 调用路径、宿主实现、现有测试 | 不能扩大为生产所有用户已经受影响 |
| 待核实 | 用户报告、合理风险或尚未观测的时序 | 不据此宣布根因或已修复 |

源码基线与现场生产脚本是两个独立版本。现场使用生产 CDN 的 mutable `latest`
脚本；本文没有记录其不可变 release ID，因此不宣称现场与上述提交完全同版。
第三方实现核对基线为 SillyTavern `8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8`
和 JS-Slash-Runner `71843967b272fb6f6011d9c645f24fae57865087`。

### 已有交付与本提案的边界

当前分支的[准入简化](../compose/spec/workshop-tavern-admission-simplification.md)
已经移除助手安装目录、扩展类型和版本字符串探测；未进入逻辑已选集合的可选
内置组件定位异常也已降为提示，已选／必需组件和实际写入目标仍有校验。
这是已交付行为的描述，不是方案语义安全已经完整证明的结论：“未进入已选
集合”可能来自定位失败后的选择推断，不等于确认未使用；不写该组件也不等于
它不会与新内容共同生效。写入安全、依赖／冲突判断完整性和宿主实际运行效果
必须分开评估，具体未闭合问题见 U1。

因此，早期截图中的“缺少插件”和 ACU 导致的全局定位阻断属于调查历史，不能
不加版本限定地描述为当前基线仍有的全部行为。本提案不重复设计插件别名、
版本检测或 UID-only 匹配；U1 保留为单独核实项，不能因相关策略已交付就声称
未知组件已关闭，也不能反过来要求所有读取修复先完成组件准入重构。

## Findings（2026-09-10 调查历史）

### F1：只读 Regex 依赖整份编辑器 JSON，产生误阻断

**分类：确定 BUG；不必要的防御条件；字段范围过大。**

生产调用链位于 [owner bridge](../../apps/scripts/src/modules/workshop/tavern/entrypoint/owner-bridge.ts)：
`captureWorkshopCharacterRegexes` 读取后端角色记录并检查角色身份，随后调用
`confirmCurrentCharacterRegexState`。后者除比较 Regex 外，还要求
`#character_json_data.value === character.json_data`，并在末尾再次比较整串 JSON。

现场记录：助手为 4.9.3，角色为 v5.4.2；后端、角色内存、角色 `json_data` 和
编辑器 JSON 中的 23 条 Regex 一致。整份 JSON 的唯一语义差异为顶层 `$.chat`：
当前对象指向新聊天，编辑器仍指向旧聊天。调用现有桥接的只读 capture 得到
`TypeError: SillyTavern character editor state was not synchronized`，外层显示
“当前角色内容投影，字段：当前角色 Regex”。

隔离复现结果：

| 输入变化 | 当前行为 |
| --- | --- |
| 全部一致 | 成功 |
| 仅编辑器 `chat` 不同 | 失败 |
| 仅编辑器 `creator_notes` 不同 | 失败 |
| 仅 JSON 缩进、换行不同，解析结果相同 | 失败 |
| 找不到编辑器隐藏字段，后端和角色对象正常 | 失败 |
| Regex 为空数组，仅 `chat` 不同 | 失败 |
| Regex 确实不一致 | 拒绝；此类真实冲突仍须受保护 |

整个编辑器字符串相等不能增加与本次 Regex 读取相关的安全证明。没有渲染特定
编辑器控件也不能证明后端数据不可读。这是应移除的职责依赖，不是应逐一增加
`chat`、备注或扩展字段白名单的理由。

[SillyTavern](../../third-party/SillyTavern/public/script.js) 的 `openCharacterChat`
先加载聊天，之后保存角色并调用 `getOneCharacter` 更新角色对象；编辑器字段由
`select_selected_character` 填充。这条顺序能够解释观测到的编辑器旧值，但本次
未主动切换用户聊天做事件级复现，不把降级或某次切换宣布为唯一触发源。

只读 capture 与写后同步共用此检查，因此删除只读依赖时要保留写入路径本来
需要的确认。现有 mutation 会调用 `getOneCharacter`、`selectCharacterById` 和
`reloadCurrentChat`；正常多聊天读取与应用需要回归。未保存输入丢失尚未在现场
复现，不把建设通用 dirty-state 跟踪或新的写前编辑器闸门作为本次修复前提；
若回归暴露具体损失，再修正该刷新路径，不把 UI 检查重新塞回只读查询。

### F2：世界书显示排序字段成为整本书读取门槛

**分类：确定兼容性 BUG；缺少历史默认值处理；错误扩大。**

`projectPersistedWorldbookEntries` 要求所有条目的 `displayIndex` 都是有限数字，
任一缺失便拒绝整本书。隔离复现中只删除普通条目的该字段，即使正文、UID 和
其他运行字段不变，主世界书仍报 `content-projection / worldbook-entry`。

排序信息本身有用途，问题是缺失即失败。[SillyTavern 世界书实现](../../third-party/SillyTavern/public/scripts/world-info.js)
允许 `entry.displayIndex ?? entry.uid`；[助手读取实现](../../third-party/JS-Slash-Runner/src/function/worldbook.ts)
使用 `sortBy('displayIndex')`，没有同样的强制缺失拒绝。后续需要按受支持宿主
语义明确回退与稳定顺序，不任意猜测损坏的正文、身份或控制信息。

### F3：归属扫描先完整投影普通条目，正文前提污染归属发现

**分类：读取／校验阶段混合；F2 的跨功能放大。**

[adapter](../../apps/scripts/src/modules/workshop/tavern/adapters/silly-tavern.ts) 的
`scanOwnership` 看似只严格解码固定名称的 binding / ledger 控制词条，但调用的
`host.getWorldbook` 已通过 owner bridge 对整本书执行排序和条目投影。

隔离复现：当前角色主世界书正常，绑定一本无任何工坊控制词条的普通副世界书；
其中一个普通条目缺少 `displayIndex`，整个扫描报
`ownership-scan / worldbook-control-entry`。本来不是控制词条的错误，却被归属
阶段包装成控制信息不可读。

检查该副世界书是否包含归属凭据是必要的；要求所有普通条目先满足完整正文
投影前提则无关。未绑定且无保留前缀的普通书在当前扫描中被跳过，不能据此
宣称当前代码会严格读取所有无关世界书。

### F4：名称列表和当前绑定依赖所有角色记录合法

**分类：独立 BUG；对象范围与解码依赖过大。**

`decodePersistedTavernSettings` 对全部 `charLore` 记录执行
`persistedCharacterBindingsSchema`，然后才由 `projectPersistedAdditionalBindings`
选择当前角色。`createPersistedWorldbookStore.listNames` 也复用这个完整解码器。

隔离复现中，当前角色记录正常，只向设置加入：

```json
{"name":"someone-else","extraBooks":null}
```

当前角色绑定读取和仅列出世界书名称的 `getWorldbookNames()` 都报
`SillyTavern settings persistence was not confirmed`。这不意味着该数据是当前
writer 的标准输出；证明的是无关角色记录的异常会污染本次读取。

[助手的绑定读取](../../third-party/JS-Slash-Runner/src/function/lorebook.ts) 先按角色
avatar 文件名匹配记录，再判断该记录的 `extraBooks` 是否为数组。宿主返回整份
设置不可避免，但消费 `world_names` 不应要求所有角色的 `extraBooks` 合法。

### F5：改名并解绑的合法归属标记被前缀过滤漏掉

**分类：独立漏检 BUG；不是过度校验，不能用继续缩小范围修复。**

`scanOwnership` 只扫描当前 `additional[]` 和名称以 `DaoYuan Workshop · ` 开头
的世界书。使用实际 `createWorkshopTavernControlEntry` 创建声明当前角色的合法
binding，放入未绑定的书中：保留前缀时扫描能看到 valid binding；书名改为
`Renamed Mod Book` 后，扫描结果没有该书。

这只证明归属发现漏检，不证明后续一定会错误覆盖或删除。规范 D-003c 明确要求
名称只能辅助排序、不能缩小凭据发现范围；改名孤儿书应可被报告，但不因发现
标记就自动获得写入权限。补扫描和拒绝不安全写入是两件事。

修正漏扫时复用现有读取限制和失败通道，按实际扫描职责调整必要的限额应用，
不另建预算管理器。未完成扫描就不能返回“已确认没有标记”；这个限制只保护
依赖该归属结论的操作，不成为与扫描无关功能的新全局门槛。原始响应字节限制
等更广的资源加固不属于本次删减提案。

### A1：后台索引传播与恢复条件

**分类：代码确认的放大路径；是否还有独立恢复 BUG 待核实。**

[controller](../../apps/scripts/src/modules/workshop/tavern/controller/controller.ts)
的 `readWorkshopTavernRuntimeEntities` 也读取角色 Regex；F1 可以导致后台索引
刷新失败。[runtime host](../../apps/scripts/src/modules/workshop/tavern/runtime/host.ts)
将失败保存为 `read-failed` 并清空当前内容索引，此后 `getEntry` / `getImages`
可以分别返回 `WORKSHOP_ENTRIES_READ_FAILED` / `WORKSHOP_IMAGES_READ_FAILED`，
已安装人物候选也受影响。

这些公共查询读取最近一次后台结果，不每次重扫；恢复依赖现有聊天事件、桥接
重新注册或应用终态等触发。重复查询本身不触发恢复。现有 host 测试覆盖失败
清空和重复查询失败；本次现场两个 API 仍成功，不能写成现场索引已坏。

“不每次重扫”是合理缓存策略，“角色变更后不返回旧角色内容”是必要保护。
本次先修复共享读取，复用现有刷新触发，不新增重试或缓存机制。修复后若仍有
可复现的恢复缺口，再单独处理。

## 调查中混杂的历史问题与未证实假设

### ACU 标题改动

本次对话早期的用户附件对比记录：357 个词条，其中原有 356 个 UID 和正文与
官方 v5.4.2 一致；284 个标题追加 ACU 元数据，281 个启停状态、52 个常驻设置
与官方不同，另有一个 ACU 配置词条。仅在内存恢复标题后，356 个内置来源均
能定位。这份附件未提交仓库，成文时原临时路径已不可读，未能补记文件哈希；
数字属于先前会话观测，不作为独立 reviewer 已重跑的证据。

[条目匹配](../../apps/workshop/src/modules/local-preview/domain/card-manifest-binding.ts)
要求 UID 与完整名称共同匹配。同 UID 改标题与真正多候选均可能归为 ambiguous，
原提示“找到多个相似条目”不能准确解释前者。

这是外部改动、匹配状态粒度和提示表达叠加。身份联合匹配仍保护真实目标，
不能据此改为 UID-only。当前基线已经按准入简化交付改变可选未选中组件的
全局阻断政策；本文不将先前 284 项全局阻断视为当前基线行为。已交付的是
缩小全局阻断范围，不是证明所有不可定位、未进入已选集合的组件都与方案无关。

### U1：未推断为已选，不等于已证实关闭或无影响

**分类：代码路径已确认；方案语义完整性待端到端核实，不能作为已解决历史问题略过。**

[匹配实现](../../apps/workshop/src/modules/local-preview/domain/card-manifest-binding.ts)
对无法定位的条目返回 `sourceIndex: null`、`enabled: null`。
[实际状态构建](../../apps/workshop/src/modules/local-preview/domain/actual-state.ts)
的 `componentCatalogAndStates` 在没有持久化组件选择记录时，仅将
`addressable && entries.some(enabled === true)` 的普通可选组件推断为已选。
因此存在以下路径：

```text
无持久化组件选择记录
→ 条目定位失败，enabled 未知，组件不可寻址
→ 不满足推断为已选的条件
→ 未进入 actual.components
```

这不是说整个实际状态已经把 unknown 改写为 false：`availableComponents` 中
仍保留条目未知状态和诊断。但不能因为已选集合没有它，就由下游消费者推断
它已关闭、已不存在或与方案无关。多个条目的组件还可能因其中一项不可定位
而不可寻址，即使其他成员已观测为启用，也无法满足上述推断条件。

这里需要区分写入安全、已声明的依赖／冲突关系和实际启停状态。写入目标没有
被误改，不能证明保留的旧组件已关闭；逻辑选择记录也不是实际开关回读。

继续核实的消费者包括[方案候选构造](../../apps/workshop/src/modules/local-preview/domain/proposal.ts)
与[判定诊断作用域](../../apps/workshop/src/modules/local-preview/domain/verdict.ts)。本次确认了
上游推断链，但没有新增覆盖新 MOD 依赖／冲突／替换／关闭场景的端到端复现，
不宣称所有这些检查目前都能被绕过，也不宣称现有目标检查已保证全部运行效果。

本次保留现有 `enabled: null` 和诊断，不为 unknown 新建状态系统或全局闸门。
无关方案继续沿现有机制处理，不要求额外证明任意自定义内容在语义上互不影响。
只有本次明确操作该组件，或已声明关系实际依赖其状态时，才在对应 owner 核实
已有检查是否足够；发现具体缺口后做局部修复。允许继续不等于宣称未知组件
已关闭或整体运行效果已验证。U1 不作为 F1–F5 修复的前置工程。

### 助手版本与登记名称

用户报告 4.9.5 降至 4.9.3 后似乎改名。Chrome 现场实际读到 4.9.3、
`third-party/JS-Slash-Runner`、`global`，旧检测 API 返回 `true`。
[官方版本比较](https://github.com/N0VI028/JS-Slash-Runner/compare/4.9.3...4.9.5)
没有扩展识别和 Regex 读写源码变更；这不排除打包依赖或安装过程中间状态，
也不证明降级曾经改变了持久格式。

当前基线已移除这类元数据准入探测，不能再追加安装别名或版本探测框架。
跨版本数据是否兼容仍以真实字节、实际执行能力与已发布合同判断。

## Decision（已接受，含 2026-09-12 范围收敛）

| 本次修改 | 删除或收窄的内容 | 复用的现有机制 |
| --- | --- | --- |
| Regex 只读 capture | 删除整份编辑器 JSON 比较和 DOM 控件前提；与写后同步分开调用 | 持久读取、当前角色身份、实际 Regex 校验与既有写入确认 |
| 世界书读取 | 对缺失 `displayIndex` 使用宿主默认值，取消缺失即整书失败 | 现有条目投影和稳定排序 |
| 归属发现 | 仅扫描保留工坊前缀的书内控制凭据，跳过普通正文和非前缀附加书；取消任意改名识别 | 既有 binding／ledger decoder、读取限制和归属诊断 |
| 设置读取 | 全局名称索引只校验有界字符串数组，寻址与重复校验只作用于当前主书、前缀候选和实际读／写目标；当前绑定只校验匹配角色记录 | 现有设置请求、目标状态读取和 Zod，无需新增端点 |
| 可选 Regex | 全局、当前预设和执行环境各自校验消费字段，删除互相无关的准入前提 | 原有读取与 coverage 未知语义 |

这些调整在现有 owner 内完成，以减少条件和依赖为验收方向，不增加平行
reader、service 层或框架。名称仅限定发现范围，实际绑定、角色与 installation ID、
控制凭据和 ledger 完整性仍决定写权限；前缀候选读取失败不解释成未安装。
全量名称保留作发现和新建碰撞检查，原始绑定保留作完整 CAS 与持久确认。
全局 Regex 只要求 extensionSettings 与全局数组，当前预设只要求其能力与数组；
执行环境只消费 enable／allow 字段，有活动预设时才校验其授权容器和当前 API 名单。
目标无效继续失败或表达 coverage 未知，不伪装为空、已关闭或已完整覆盖。

历史关系／ledger Envelope 和旧 reader 保留；旧缓存 Controller 可能继续使用原扫描
范围，收敛随 Scripts Controller 更新生效，不声称历史字节已被删除或原子替换。
诊断表达复用已有信息，不增加协议 code、schema、别名或自动修复。

**本次不建设：** 通用未保存编辑跟踪、全局扫描预算管理器、新的 unknown 状态
系统、任意 MOD 效果证明、全局准入闸门、自动重试或第二套缓存。A1 与 U1 保留
证据和后续核实场景，不自动扩展本次实施范围，也不作为读取修正的前置条件。

### 保留的安全边界与反例

- 当前角色的精确身份、操作时序、真实 Regex 冲突与实际写入目标的最后复核。
- 组件选择意图与实际启停／执行观测的区别；未定位、未观测不能充当否定证据。
- binding / ledger / artifact 的身份、签名、实际绑定、版本及完整性校验。
- 对正在消费的边界数据从 `unknown` 解码、明确的资源限制。
- 写入完成不等于持久化成功；保留精确后端回读和提交后未知／部分成功语义。
- 主世界书只改变选中开关，但宿主接口提交整本书；保留未选中内容和核对实际
  提交结果有意义，不照搬删除只读编辑器比较的结论。其编辑器刷新目前已经是
  best-effort，不应人为重新提升为持久成功的前提。
- 同角色聊天重载本来不会使 controller 的角色会话失效，应继续保持。这里不是
  新建多聊天身份系统，也不是把角色级安装改成聊天级安装。

### What we give up / 拒绝的替代方案

放弃“读之前证明整个 UI、所有对象和全部宿主元数据一致”的伪保证；以更窄的
证据换取正确可用性。其代价是不能借一次 Regex 查询顺带发现所有编辑器问题，
这些问题应由真正消费它们的行为负责。

拒绝字段白名单堆叠、UID-only 认领、名称前缀认领、跳过当前角色异常、复制多套
读取器、增加通用校验框架、无界全局正文扫描、无限重试，以及删除用户 MOD 或
重装角色卡来掩盖本次缺陷。

## Acceptance criteria

| 行为 | 最窄验证层 |
| --- | --- |
| 同角色多聊天、仅无关 JSON 字段／格式不同、编辑器控件缺失、空 Regex 均可只读获取业务数据 | 实际 owner bridge 回归 |
| 缺少显示排序字段的合法历史条目按明确规则稳定读取 | owner 投影，包含排序和 UID 关系 |
| 非前缀附加书不请求，保留前缀的改名书与孤儿继续发现，损坏控制词条仍保留诊断 | owner + adapter 组合回归，不能只 mock 已投影数组 |
| 无关角色绑定异常不阻断名称枚举和当前绑定，当前角色重复／损坏记录仍拒绝 | settings owner |
| 无关非法寻址名称或重复项不阻断当前操作，实际主书／前缀／读写目标仍严格检查 | owner + adapter 目标读取回归 |
| 全局 Regex、当前预设和执行环境的无关字段失败互不传播，各自目标异常仍如实表达 | owner 回归与既有 coverage 消费 |
| 多聊天下读取、正常应用及既有后台刷新不回归；角色切换、实际目标冲突、持久化失败等既有保护仍有效 | 定向复用现有 owner／controller／host 回归；不按层重复相同断言 |
| 扫描未完成不伪装成完整“无标记”结果；保留既有失败处理 | 归属 reader 与现有授权路径 |

下列调查期验证不能证明修复已交付；实现后的验收与测试结果见配套 feature 文档。

### 后续核实场景（A1／U1，不是本次新增机制的交付清单）

- 修复共享读取后，是否仍有后台索引无法沿既有事件恢复的具体复现。
- 无选择记录且启用条目被改名时，现有 unknown 是否在方案消费者中被错误当作关闭。
- 新 MOD 的已声明依赖、冲突、替换或关闭要求实际涉及该组件时，现有检查是否遗漏它。
- 无关内容是否仍可继续；逻辑移除是否被错误报告为实际关闭。

这些场景分别验证现有行为；出现实际缺陷才补最小局部处理。保留 unknown 和
准确说明结果不等于新增阻断，更不要求证明用户全部内容的运行效果。

## Verification and review

此前会话使用内存宿主执行 F1–F5 的对照实验，未写入真实 Tavern，也未把临时
复现程序作为生产测试提交。首轮成文验证重新运行了以下八项现有定向测试，
它们用于确认保留行为和证据路径，不是新缺陷的已修复证明：

```sh
cd apps/scripts
node_modules/.bin/vitest run --config vitest.config.ts \
  src/modules/workshop/tavern/entrypoint/owner-bridge.test.ts \
  src/modules/workshop/tavern/adapters/silly-tavern.test.ts \
  src/modules/workshop/tavern/controller/controller.test.ts \
  src/modules/workshop/tavern/runtime/host.test.ts \
  -t 'captures final character Regex and bindings from persistent authority|ignores a chat reload while the pinned character is unchanged|preserves unrelated Regex drift when no character Regex write is needed|atomically refreshes installed entries, character candidates, and images|does not project unrelated Worldbooks during ownership scanning|switches only selected raw Worldbook entries and durably confirms the clone|rejects duplicate Worldbook UIDs and stale enabled state before saving|recovers a unique orphan install only after its source-target plan is confirmed'
```

- 定向测试：2026-09-10 成文复核 PASS，4 files / 8 passed / 203 skipped；
  未运行全量检查、构建或真实 Tavern 写入测试。
- 文档检查：`git diff --check` 及新文件的 `git diff --no-index --check /dev/null` PASS；
  初稿 17 个相对链接均存在，U1 修订后 21 个相对链接也已复核通过。
- 首轮独立审查：2026-09-10 由 `review_tavern_read_boundaries_doc` reviewer subagent
  在 `fork_turns=none` 的独立上下文完成；当轮修订后报告无剩余可行动发现或阻断问题。
  reviewer 对照生产调用链、第三方 fixture、现行架构及已交付规格确认 F1–F5
  和 A1 的表述，并推动补充了两项实现约束：只读放宽不能丢失未保存编辑或
  改变当前聊天；归属扫描超限／超时／不可读必须保留不完整状态而非认定无安装。
  审查未重演用户现场写入，未独立重跑本文定向测试或宣称提案已经实施。
- 后续用户审阅指出首轮未覆盖“未推断为已选不等于无影响”的判断完整性缺口，
  当轮增加了 U1 和相关验收。首轮结论不作为 U1 已闭合的证据；
  此前八项测试没有覆盖 U1 的端到端场景。
- U1 修订由 `review_unknown_component_semantics` reviewer subagent 在
  `fork_turns=none` 的独立上下文完成专项审查，未发现阻断性文档问题。审查确认
  上游推断链、未知状态仍保留在 `availableComponents`，以及 proposal／resolver
  候选对逻辑集合与 `addressable` 的依赖均与代码一致。下游依赖／冲突／替换／
  关闭及宿主实际效果仍待具体场景核实；此次审查不构成其已经
  安全或已交付的证据。专项 reviewer 未重审 F1–F5、未运行测试或访问浏览器。
- 用户随后明确要求避免提案自身再次过度设计。本轮收敛为四项现有读取路径的
  删减／修正，把 A1、U1 和未复现的写入风险从扩展建设要求改为后续核实项。
  不再以 dirty-state 系统、额外资源加固、unknown 全局准入或运行效果证明作为
  本次修复前提；独立 reviewer 已专项复核此次范围收敛，未发现阻断性文档问题。
  本轮复核未重跑源码审计或测试。

## Risks and ownership

生产实现主要归属 Scripts 的 owner bridge、adapter、controller 和 runtime host；
Workshop 只拥有消费侧定位与诊断表达。不得跨 app 导入源码或为此建立新包。
若只调整本地投影与私有读取前提，应优先保持既有公开 API 和存储形状；若触及
snapshot、diagnostic 或 durable 数据，遵循[Schema 演进](../architecture/schema-evolution.md)
和[发布后兼容策略](./2026-08-30-workshop-post-launch-compatibility.md)。旧技能或历史
规格中的 pre-launch 例外不再适用。

实施同步更新 Tavern 集成规范中对应的读取与归属描述，并补足现有回归；不改
历史迁移、不发布 Scripts、不修改用户内容。A1／U1 不自动扩展当前实施范围。
