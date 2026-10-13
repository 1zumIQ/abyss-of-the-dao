# Workshop 本地配置预览与依赖检查规格

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中 pre-launch/current-only 协议是发布时 baseline；后续 Workshop/Scripts/Tavern 演进须按 [`schema-evolution.md`](./schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md) 处理部署偏斜和历史 bytes。

> 状态：V1 已实施并通过本地验证；Production 已部署（2026-08-03，Cloudflare 线）
>
> 日期：2026-07-20
>
> 最近更新：2026-08-24
>
> 决策记录：[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
>
> 求解器决策：[`2026-07-20-workshop-local-resolver-backend-checkpoint.md`](../decisions/2026-07-20-workshop-local-resolver-backend-checkpoint.md)
>
> 上位平台：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> CardComponent：[`workshop-card-components.md`](./workshop-card-components.md)
>
> PackageRelease：[`workshop-dymod-format.md`](./workshop-dymod-format.md)

本文定义 Workshop 公开目录、Package/Release 详情、可展开“预览”面板与配置完整视图如何共享同一个浏览器本地状态：在不上传角色卡正文、不创建云端配置的前提下读取真实角色卡、匹配官方 `CardManifest`，把当前已安装内容与用户通过 Workshop 准备进行的安装、移除、换版和开关调整合并求解，并展示一张当前拟议选择的有效依赖图。本文是该能力的稳定事实源；现有服务端 `configurationId`、revision/CAS、配置列表和 Neon 用户配置不再代表目标架构。

## 1. 阶段边界

### 1.1 V1：浏览器文件输入与临时预览

V1 文件适配器用于本地开发、自动化测试和 Cloudflare Preview/Production；已随 Workshop Cloudflare Production 于 2026-08-03 部署。该能力沿用现有 Workshop access gate 与 runtime，不增加一套平行的 Production zone 开关协议。

V1 的完整流程是：

```text
浏览器进入 Workshop，获取、验签并固定当时最新 RegistrySnapshot
  -> 公开列表、Package/Release 详情和交互控件统一读取该固定 Index
  -> 用户可以先通过 + 准备安装一个或多个 DLC/MOD
用户选择完整角色卡 JSON
  -> 浏览器本地解析和验证
  -> 匹配 CardManifest 与 SourceBinding
  -> 从 Worldbook / Regex 规范名称识别已安装 PackageRelease
  -> 以真实已安装状态建立 actual，并与此前准备安装内容合并
  -> 用户继续添加、移除、换版或调整 CardComponent / DLC / MOD
  -> 浏览器本地求解完整安装状态的依赖与冲突
  -> 在一张合并依赖图和同一配置详情中预览、检查与撤销
```

V1 明确不做：

- SillyTavern 插件或实时读取 SillyTavern 运行状态。
- 安装、卸载、升级或修改 SillyTavern 内容。
- 保存到 Neon、Redis、Blob、服务端 session、浏览器 `localStorage`、IndexedDB 或其它持久介质。
- 创建 `configurationId`、revision、配置列表、配置详情或升级记录。
- 导出可再次导入的配置文件或 durable lockfile。
- 把临时方案应用回角色卡。

同一浏览器标签页内，公开目录、Package/Release 详情与配置完整视图共享一个内存态会话；Workshop 消费者页面之间的客户端导航保留它。页面刷新、关闭标签页、离开 Workshop 消费者路由或 `pagehide` 导致文档进入 bfcache 时，角色卡快照和全部调整必须清除；再次进入必须重新选择角色卡 JSON。公开 Registry Index 的 HTTP 缓存不属于用户配置持久化，可以跨页面复用。

### 1.2 Tavern：Scripts host 提供受控本地快照与应用

当前 Tavern 集成通过 Scripts host、session-scoped Envelope v1 与同一语义的
`LocalSnapshotProvider`，在本地按实际可读能力提供：

- 当前完整角色卡 JSON 与主世界书。
- 插件安装和统一管理的额外世界书。
- 角色级、全局级和预设级 Regex，以及每个作用域的实际执行门禁；读取失败的
  facet 明确记为未覆盖，不伪造关闭、授权或无冲突。
- Workshop 安装的精确 DLC/MOD、PackageRelease 来源、ledger 与 component selection。

MOD 世界书词条安装在 Workshop 统一管理的额外世界书中。Controller 不得新增、
改写或删除主世界书词条；对于已经安全匹配到 `CardManifest` 的主世界书条目，
只能在用户明确调整运行配置时有限修改 `enabled`。安装冲突必须通过安装集合变化
解决，不能靠关闭条目绕过。

MOD 自带 Regex 只安装到角色级作用域并由 Workshop 管理。其它已有的角色级、
全局级和预设级 Regex 可以进入本地冲突检查，但 Controller 不得修改或删除非
Workshop 受控 Regex。

Controller 只能针对生成预览的同一次本地快照执行受控写入；应用前必须从持久
宿主状态重新验证快照身份和受控目标，发现漂移就中止并要求重新预览。正文保留
与签名恢复、single-writer、最终回读和 terminal ACK 的完整边界见
`workshop-tavern-integration-v2.md`。

## 2. 隐私与信任边界

角色卡、主世界书、额外世界书和 Regex 均视为用户私有的不可信输入：

- V1 由当前浏览器文档读取；Tavern snapshot 由 Scripts host 在本地读取。
- 原始 JSON、正文、名称、comment、`SourceBinding` 实际定位值和本地内容哈希不得进入任何 HTTP 请求。
- 原始内容不得进入 Neon、Redis、Blob、Runtime Cache、服务端 session、日志、错误上报、分析或遥测。
- 浏览器只把原始内容用于本地验证、真实内容预览、`SourceBinding` 匹配和差异计算。
- Workshop 不执行角色卡或包中的 Regex、MVU、HTML、JavaScript 或 CSS。预览必须使用安全纯文本或既有受限渲染边界。
- V1 配置预览匿名可用，不要求 Discord 登录。登录态只服务作者创作、审核和管理能力。

服务端只向所有用户公开相同的 signed RegistrySnapshot 及其不可变 Index 与
ReleaseDocument。当前 V1 artifact 仍是 public；Patch 1 目标只公开 artifact
identity，并把 `.dymod` bytes 改为登录后从 private Store 取得短期能力。V1
不提供配置写 API，也不提供接收最小归一化用户状态的运行时求解 API。

## 3. LocalSnapshot 与覆盖范围

`LocalSnapshot` 是当前 Workshop 消费者标签页内存中的完整原始输入加一份经过验证的只读投影。原始对象保留真实内容用于预览；依赖求解器只接收从中派生的稳定 ID、开关和覆盖能力，不读取正文。

快照必须声明覆盖范围：

- 文件输入固定为 `partial`：能够看到角色卡内的主世界书与卡内 Regex，但无法
  证明 SillyTavern 中独立存储的额外世界书、全局 Regex、预设 Regex 或执行门禁。
- Tavern snapshot 为每个内容 facet 独立记录 coverage；主世界书、受控额外世界书、
  各 Regex 作用域与 `regexExecution` 全部为 `true` 时是 `complete`，其中任一
  facet 为 `false` 都是合法 `partial`，对应值保持未知语义。历史 `runtime`、
  `extensions` 字段继续解码，但不参与准入、覆盖范围或告警；已运行的 owner bridge
  不再通过安装目录和版本字符串重复证明自身可用性。

V1 的测试角色卡 JSON 约定已经内嵌本次检查涉及的全量 Worldbook 与 Regex；因此，只要 Registry 对已识别 PackageRelease 提供 ReleaseDocument，它声明的条目闭包就必须在文件中完整出现。`partial` 只表示 V1 不能证明真实 SillyTavern 外部运行环境中是否还存在额外世界书、全局 Regex 或预设 Regex，不能用来容忍测试文件内的 PackageRelease 条目缺失。withdrawn tombstone 不提供 ReleaseDocument 的特殊降级见 4.5 节；它直接不能形成有效方案。

V1 的外部作用域检查结果固定为 `unverified`。页面只能宣称“角色卡文件内可见范围未发现冲突”，不得显示不加限定的“无冲突”。只有 coverage 完整的 Tavern snapshot 才能产生完整环境兼容结论。

快照解析遵守以下边界：

- 文件、Tavern 消息和其它跨进程输入一律从 `unknown` 开始，以版本对应的 Zod Schema 解码。
- V1 角色卡是第三方 SillyTavern JSON，不要求它携带 Workshop `schemaVersion`；解析器保留原始对象，同时建立有界、可验证的当前投影。
- Tavern `LocalSnapshotProvider` 的发布时 baseline 是 Envelope v1；writer 当前只写 v1，reader
  接受 shipped v1，不补回从未发布的旧 v1-v11 shape。后续破坏性版本必须覆盖 Workshop 页面、
  Scripts controller 与 Tavern session 的支持部署偏斜；损坏输入与未知未来版本失败关闭。
- V1 文件适配器固定以下 hard cap：原始 UTF-8 文件最多 16 MiB、JSON 最大深度 32、Worldbook 与 Regex 条目合计最多 4,096、JSON 总节点最多 200,000、任一字符串最多 4 MiB。读取前先检查 `File.size`，解码后再对真实 UTF-8 bytes 与结构执行独立检查；超过任一上限时拒绝整份文件，禁止截断，也不得通过上传服务端规避限制。

## 4. CardManifest、SourceBinding 与 PackageRelease 匹配

### 4.1 组件语义只在构建期定义

以下事实必须由官方评审并随 `build:data`/CardManifest 生成流程固定：

- `CardComponent.id`、展示语义与成员 `entryId`。
- 每个 core 版本的 `SourceBinding`。
- 默认开关、依赖、冲突与版本范围。
- `聚宝乾坤`、`桃花灼灼` 等组件的版本成员变化。

现场不得根据名称、正文、目录、数组位置或相似度创造新的内置组件，也不得为未知条目推断依赖、冲突或官方默认值。现场只匹配真实内容并报告降级状态。

### 4.2 CardManifest 识别

浏览器只用角色卡 `data.name` 对 Registry Index 随 CardManifest 构建期登记的正式名称和别名做严格精确匹配。每个受支持名称必须唯一映射到一个精确 CardManifest；命中结果为 `exact`。

V1 删除 `inferred` 路径。名称未命中时，不再根据 `SourceBinding` 覆盖率、版本特征组件、内容哈希、正文相似度或用户确认推断 core 版本，而是返回 `CARD_MANIFEST_NAME_MISMATCH`，页面状态为 `unsupported-card`。`SourceBinding` 和内容哈希只在名称已经确定精确 Manifest 后用于条目定位以及 `exact | modified` 判断，不承担 Manifest 身份发现。

`unsupported-card` 是错误级无结论状态，不等于已经证明配置 `invalid`。页面仍提供通用只读 JSON 预览和解析诊断，并继续针对名称协议已识别的精确 PackageRelease 运行 package-to-package 历史依赖与冲突诊断；所有指向 `daoyuan.core` 或其它 CardComponent 的边标记为 `core-unverified`。此时停用官方默认值比较、候选版本搜索、添加、升级和“修复依赖”，不能产生完整 closure 或最终有效 verdict。

### 4.3 条目匹配与降级

在已确定的 Manifest 内，条目匹配遵循：

- Worldbook 按主世界书内唯一数字 ID 与 comment 首行定位；首行严格等于官方完整标题，后续行原样保留。完整规则与诊断共用要求见 [CardComponent D24](./workshop-card-components.md#d24sourcebinding-容忍正文修改但拒绝模糊定位)。
- Regex 使用 UUID 与 scriptName 作为稳定定位事实。
- 定位成功且规范内容哈希一致时为 `exact`。
- 定位成功但正文、开关、注入深度或其它非定位字段变化时为 `modified`；它仍是同一条目。
- 多个候选或定位证据矛盾时为 `ambiguous`。
- 无可靠候选时为 `unmatched`。
- 名称或正文相似度只能显示候选提示，必须由用户确认，不能自动认定。

匹配按组件和条目隔离失败：

- 已匹配组件继续正常预览、调整和检查。
- `ambiguous`、`unmatched` 或其它非受控内容原样保留并显示提示，不参与自动修改。
- 与本次调整无关的匹配失败产生 warning；准备调整但定位不唯一的组件产生 blocking error。
- 任何降级都不得丢弃、重排或隐式覆盖原始数据。

### 4.4 PackageRelease 规范名称识别

V1 不根据正文相似度猜测已安装 DLC/MOD。它只读取角色卡内 Worldbook 条目的 `comment` 与卡内 Regex 的 `scriptName`，并接受一个严格、唯一的规范名称：

```text
[DLC][title][x.y.z][packageId#0123456789abcdef][entryId]
[MOD][title][x.y.z][packageId#0123456789abcdef][entryId]
```

约束如下：

- 五个分段必须完整、连续匹配；不接受大小写、空格、缺段、宽松 SemVer、模糊标题或相似名称回退。
- 第一段必须是字面量 `DLC` 或 `MOD`，并与 `packageId` 的 `dlc:` / `mod:` namespace 一致。
- `title` 是该 Release 的人类可读展示快照，不承担身份；它不得包含 `[` 或 `]`，V1 不定义转义形式，解析器不得用它查找 package。
- `x.y.z` 必须是正式精确 SemVer，并与固定 Registry Index 中该 package 的一个正式 PackageRelease 唯一对应。
- hash 分段固定为该 Release 完整 `artifactSha256` 的前 16 位小写十六进制；完整 hash 仍以 Index 为权威，短前缀不单独承担密码学证明。
- `entryId` 必须使用稳定 Workshop entry ID 语法。正常或 yanked release 还必须在其 ReleaseDocument 中存在且类型一致；withdrawn package 不再公开 ReleaseDocument locator，只能把该段保留为 `entry-unverified-withdrawn`。
- 规范名称从任一可见受支持来源命中，并由固定 Index 以 `packageId + exact version +` 完整 `artifactSha256` 核对后，就足以把该精确 PackageRelease 识别为 `actual` 中的已安装节点；同一 Release 的其它名称标记随后聚合到该节点。ReleaseDocument 核对属于紧随其后的条目映射与闭包验证，不反向改变 package/release 身份。
- 语法正确但 `packageId + exact version` 不存在于当前固定 Index 时返回 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT`。这是无结论状态，因为本地内容可能来自更新 generation；当前消费者会话不得换代或查询 Neon，只能在完整刷新并重新导入后用新快照重试。
- 当前 Index 已知该 `packageId + exact version`，但名称中的 16 位 hash 前缀与不可变 `artifactSha256` 不一致时返回 blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`。`title` 不参与身份，单独变化不产生该错误。

未来 LocalSnapshot adapter 可以从插件受控辅助世界书和 Regex 暴露同一名称协议，但名称是否授予插件写权限属于 V2 决策，不在 V1 中提前定义。

### 4.5 PackageRelease 条目闭包与内容差异

识别出 available package 下的 available 或 yanked PackageRelease 后，浏览器按需加载并验证其 ReleaseDocument，再检查测试角色卡中的完整条目闭包：

- ReleaseDocument 声明的每个 `entryId` 必须在输入中恰好出现一次，且 Worldbook/Character/Regex 类型一致。
- 缺失、重复、未知 `entryId`、错误类型或同一 package 同时出现不同 version/hash 标记都是明确矛盾，产生 blocking error；PackageRelease 身份仍保留用于诊断，不能被降级成普通未知内容。
- `enabled` / `disabled` 是受控配置状态，不属于正文篡改。
- 其它正文、作用域、注入位置或 Regex 设置与 ReleaseDocument 不同时标记 `modified-package-content`。它不改变 PackageRelease/entry 身份，不阻断依赖有效性，只产生 warning。
- 每个修改项提供“还原原版”，但该操作只把 ReleaseDocument 控制的正文、作用域、注入位置和 Regex 设置写入内存 `proposed`；它保留当前 `proposed.enabled`。恢复默认开关是独立操作。包级“全部还原原版”遵守相同规则，并在统一差异视图中逐项展示。原始 `actual` 和用户选择的 JSON 始终只读，不生成或导出新角色卡文件。

withdrawn package 是唯一的内容验证降级：Index tombstone 仍可用 package/version/artifact 身份和历史 dependencies/conflicts 识别精确已安装节点并执行包级诊断，但故意不提供 ReleaseDocument locator，因此 entryId membership、完整条目闭包、正文差异和“还原原版”统一显示 `unverified-withdrawn`。该节点本身已经阻止有效 verdict；这项降级不能让它或缺少闭包验证的方案变为有效，也不放宽正常/yanked release 的上述完整性要求。

### 4.6 CardManifest 构建生成组件

每个受支持 core 的精确 CardManifest 为 legacy 随机人物 Regex 发布两个普通
CardComponent：原版实现与 Workshop 实现。两者继承相同 core 版本、使用相同 core
依赖并双向冲突。包含 Character 的 MOD/DLC 是否依赖 Workshop 组件，由发布者手动
声明；resolver 不扫描 package 内容生成隐式依赖。CardManifest 不增加字段级
override。

LocalSnapshot 通过原版 SourceBinding 定位八条角色 Regex，再以 CardManifest 中的
整组规范内容识别当前是原版、Workshop 版或未可靠识别；`disabled` 不参与实现身份。
命中一套时另一套是 Manifest 中可用但未选中的角色池方案，不产生条目缺失诊断，也没有当前版本。组件替换进入统一差异
视图，apply 保留当前 `disabled`，并受同一 snapshot CAS 约束。详细规则以
[`workshop-daoyuan-card-integration.md`](./workshop-daoyuan-card-integration.md)
为准。

构建生成能力只接纳共享 reviewed contract 的精确八对 relation 与精确组件 owner。
八个 locator 唯一且内容、开关可观测但正文 modified/mixed/custom 时，actual 仍保留一个
受评审 carrier：逐项比较两套规范内容并选择距离更近的实现，平局稳定选择 Legacy。这样用户升级或
自定义 Regex 后仍可原子替换整个实现组。只有 locator 缺失、重复、定位矛盾、额外派生或状态不可观测时
才 `applicable=false`。

## 5. 实际状态、官方默认与临时方案

打开预览后的三类状态必须分开：

- `actual`：刚读取的真实 package 安装、普通 CardComponent 逻辑 membership 与条目开关状态，是临时方案的唯一基线。Package 由严格 marker/ledger 恢复；普通组件由精确匹配当前角色卡的 sidecar 恢复，sidecar 缺失时执行一次无阻断 bootstrap，同一卡版本 hash 变化时保留旧选择并补入有实际启用条目的组件，维持实际开关；coreVersion 变化时才清空旧的可选组件选择；角色池 implementation 由物理 carrier 识别。
- `default`：精确 CardManifest 或 PackageRelease 声明的官方默认，只用于对照、显式恢复默认以及新加入包的初始状态。
- `proposed`：把 `actual` 与用户通过 Workshop 发起的新增、移除、换版、版本锁定和开关操作合并求解后的目标状态；没有预先选择 package 时初始与 `actual` 完全一致。

这些名称只用于架构、消息和测试。用户界面不得暴露 `actual`、`proposed`、root intent、hard pin、Registry generation 或“安装预览”等内部术语。Package 只使用“已安装”“准备安装”“将卸载”等安装语义；普通 CardComponent 使用“未激活”“准备激活”“已激活”“将停用”等参与语义；互斥 implementation 使用“当前角色池方案”“切换到”“准备切换”等方案语义。两者共同使用“预览”“将更换版本”“版本已锁定”“需要处理”等面向用户的文案。

页面不得在导入后自动把用户修改恢复为 `source.json` 或 ReleaseDocument 默认。对于已匹配的内置条目，用户修改过正文仍标记为 `modified` 并保留；对于已识别 PackageRelease，非开关内容修改按 4.5 节产生 warning。显式恢复默认或“还原原版”都只改变当前内存 `proposed`，不改写原始 JSON。

名称协议识别出的每个 DLC/MOD 都作为普通已安装节点进入 `actual`，参与依赖、冲突和 core 兼容分析。SillyTavern 名称协议只能恢复 package/release 身份，不能恢复“主动安装”或“传递依赖”来源；所有重新读取的已安装 package 地位相同，不保存或推断 root/manual/auto 分类。它们都必须保留，除非用户明确移除；当前精确版本只是优先保留的 installed preference，不是 hard pin。只有当前会话中用户明确选择 exact version 才形成临时 hard pin。

尚未应用的当前会话可以为了说明与撤销，临时区分“用户本次直接加入”和“求解器本次自动加入”。这只是 action provenance，不是 package 类型或可持久化安装属性。只有本次会话中自动加入、尚未真实存在于 `actual` 且后来不再被需要的 package 可以自动从 `proposed` 清理；一旦未来 V2 真正应用并重新读取，本次来源信息必须消失，该 package 与其它已安装 package 完全相同。

导入阶段通常原样检查投影后的 `actual`，`proposed` 初始与其完全一致，resolver 不得仅为了得到有效结果静默改写节点。导入期只在三种已有意图要求协调时自动复用一次普通“修复依赖”求解：component-selection sidecar 的 coreVersion 不匹配并已清空旧可选组件、导入前已有 package intent，或 Projection 已根据当前依赖事实给出 final unchecked repair capability。这样缺失 sidecar/空 ledger 不需要特殊升级器，现有 package 也会先尝试当前 Registry 中与新 core 兼容的版本；网络或 closure 未完成仍保留为显式重试，不会立即自旋。除此之外，只有用户主动添加、删除、升级 DLC/MOD、停用/激活普通 CardComponent，或点击“修复依赖”后，才进入拟议求解；这些动作本身就是授权，不再增加一层“接受方案”状态。求解成功时，直接在一次原子内存变更中更新 `proposed`，把所有自动依赖、package 版本变化和普通组件停用写入统一差异视图，并提供整次撤销。无解时保留清空后的组件基线与原 package 事实，只记录当前图的依赖解析失败，不写入任何部分求解结果。

用户明确删除 package 会在当前会话形成 hard exclusion：resolver 不得把它作为依赖偷偷加回。resolver 可以为其它已选包尝试不再依赖它的可用版本；无解时保留删除意图并列出依赖者，不自动级联删除。

“修复依赖”可以添加缺失传递依赖、调整未 hard-pin package 的版本，以及清理本次会话自动加入、尚未真实安装且已经不再需要的 package。它不得删除或关闭任何 `actual` package、覆盖 hard pin/hard exclusion。普通可选 CardComponent 不按 package 根处理，而是按稳定 ID 顺序逐个尝试保留的 soft preference：若它与显式 package 目标冲突，resolver 可以省略该组件；省略必须表现为“将停用组件”、全关成员并支持整次撤销，不能伪装成条目运行开关或静默变化。implementation completion 与这些 soft preference attempt 共用一次 action 的迭代和时长预算；每次 attempt 前扣除累计 solver metrics 与单调墙钟耗时并重新检查取消，不能把单次预算乘以组件数量。若所有当前兼容 package 版本与允许的组件选择都无解，才返回真正的依赖解析失败；共享预算耗尽则保持 `resource-exhausted`/`cancelled` 的检查未完成语义。

精确角色卡首次导入后，proposal 在 resolver 尚未运行时保持 `unchecked`；历史关系检查即使已经给出缺少依赖、版本范围不满足、声明冲突或依赖环形成的 `invalid`，仍必须提供一次“自动处理”入口。该能力由 Projection V1 根据 proposal resolution 历史与 verdict 原子投影，UI 不自行从 verdict 猜测。resolver 已完成并得到稳定 `unsatisfiable` 时不重复提供空转入口；`resolution-incomplete` 与 `closure-incomplete` 继续允许重试。只读、过期、非精确角色卡和其它 no-verdict 原因不提供此动作。

仍在 membership 中但成员全部停用的 package 或 CardComponent 继续满足依赖、参与冲突与加载顺序；单个 entry activation 不进入 resolver。普通 CardComponent owner 的“停用/激活”是例外：它分别形成 hard exclusion/hard root，并通过 resolver 改变 membership。若依赖目标未选中，resolver 只能选择 Registry 或当前 Manifest 中真实可选择且可寻址的候选；不能把单个条目的“停用/启用”当作组件激活或 Package 安装状态，也不得为规避冲突自动移除既有 package 根。

首次加入 DLC/MOD 时使用被选 PackageRelease 的默认开关。Package owner 与单个 entry 的运行开关直接编辑 `proposed`，不改变 membership；普通 CardComponent owner 停用/激活通过 resolver 改变 membership，并分别全关成员或按精确 Manifest 默认激活。apply materializer 以当前 Manifest 的安全可寻址普通组件为物理闭包：任何不在 `proposed` membership 的普通组件都必须目标为全关，即使它也不在 `actual`，从而收敛角色卡升级恢复默认开关或宿主外部重新启用造成的漂移。角色池 implementation owner 仍执行受评审 peer 替换，不使用普通停用语义。所有变化在 apply 前都只作用于 `proposed`。

普通组件 membership 的 durable authority 是禁用世界书条目 `DaoYuan Workshop · Installation Ledger` 中独立的 `daoyuanWorkshopComponentSelection` Envelope v1。它只保存当前 `coreVersion + cardManifestHash + selectedComponentIds`，并与 package ledger 共用 `installationId + revision + planHash` 原子写入；`selectedComponentIds` 不包含必选 core 或角色池 implementation candidates。package ledger 的当前 exact-image 形状同样只以 Envelope v1 读写；旧 v1/v2 形状、原 v3 version tag 与未知输入全部失败关闭，不迁移、不回填，ownership 与 package 物理卸载语义不变。

component-selection reader 只接受 current v1；未知或未来版本失败关闭，不增加历史 reader。空 `selectedComponentIds` 是有效且权威的“所有普通可选组件均未激活”。sidecar 完全缺失时，为兼容首次应用或空 ledger，只从当前 Manifest 中“物理可寻址且至少一个成员启用”的普通组件 bootstrap，不阻断 Workshop，并在下一次成功 apply 写入 current v1。sidecar 的 core/hash 与当前角色卡不同时，不读取旧 Manifest、不迁移稳定 ID，也不保留旧组件偏好：普通可选组件从空集开始，角色池 implementation 重新按当前物理 carrier 识别，并在 hydrate 后自动调用现有 repair/resolver。package 的旧 exact release 仍只是 installed preference；resolver 优先尝试它，再搜索当前 Registry 中满足新 core 的兼容版本，只有显式 exact pin、候选全集无解或当前物理绑定不安全才阻断。

### 5.1 共享“预览”面板、公开入口与配置完整视图

公开目录、Package/Release 详情与配置完整视图共享同一个标签页内存态会话和一个可展开的“预览”面板。它不是 package 收藏篮或另一份配置；面板展示的是 `actual + 本次调整 -> proposed` 完整状态的依赖分析结果。所有入口只修改同一状态，不通过 URL、Cookie、服务端 session 或运行时 API 传递用户配置。Package command 的 pending/failed/retry/success 与 selection 同属每个 `WorkshopPreviewReactStore` Boundary；旧 Boundary 的异步结果必须经 session/action/command identity fence，不能回写新会话。

会话内状态遵守：

- 公开目录每个 package card 提供可访问的 split `+`。直接点击主 `+` 创建未锁定的 package 安装意图，候选优先使用当前浏览器固定 Index 中最新可用版本，但 resolver 可以为了完整兼容选择其它版本；所有变化必须在图中明确显示。
- card 的下拉菜单只提供当前固定 Index 中最新三个 `available` 精确版本；选择任一版本形成 hard pin。菜单不按当前角色卡或已有 package 的兼容性预先过滤，允许用户先组合多项调整再查看结果；`yanked` release、`withdrawn` package 或当前 Index 不存在的版本不可选择。
- package 已存在于 `actual` 或 `proposed` 时，card 显示“已安装”“已停用”或“准备安装”等状态，不让主 `+` 重复添加或隐式升级。版本改变必须来自精确版本选择、Release 详情操作、取消版本锁定后的重新求解，或用户明确触发的修复。
- 目录、Package 与 Release actions 只读取 Projection V1 的规范化 package selection。该 selection 从同一 effective proposal state 原子保留 actual/proposed 精确版本、hard pin 与 direct intent；actual-only package 准备移除后即使退出主图，仍显示“已安装 vX.Y.Z，将卸载”并提供发送 `clear` 的“撤销卸载”。在相同 exact Release 上撤销不得转换为新的 exact hard pin；浏览其它 available Release 仍可显式切版并形成 hard pin。
- Package 详情自身提供 Release 切换。展示精确 `available` Release 时只提供普通 `+`，用于安装并锁定当前所见版本，不再重复版本下拉框。若同 package 已安装其它版本，操作显示“切换到 vX.Y.Z”；若相同 available 版本已存在则显示“已安装/已选择”，并在 Release 详情、图节点详情和配置详情提供“锁定 vX.Y.Z”或“取消版本锁定”。`yanked` Release 只显示撤回和历史安装状态，没有新增、切换或锁定入口。
- 移除操作只出现在“预览”图节点详情、配置完整详情和 Package 详情中；公开 card 不使用 `+` 兼任删除。移除 `actual` package 形成当前会话 hard exclusion，不自动级联删除依赖者。取消一个尚未安装的直接新增时，只清理由本次会话自动加入且已经无用的依赖。
- 用户可以累计两个、三个或更多 DLC/MOD。点击 `+` 后更新并展开同一个“预览”面板，不跳转配置页；只有用户主动选择查看完整配置和正文差异时才导航到配置完整视图。

面板主体是一张单一、合并的有向依赖图：

- 默认图直接展示 `proposal` 的完整选择集合及其 dependency/conflict/load-order 关系。`actual` 只为同一 owner 提供 before 对照；actual-only、已停用/卸载或已被替换的节点不进入主图，完整变化保留在统一差异与 Projection V3 action selection 中。所有拟议选中节点都显示，成员条目全关但 owner 仍在 membership 时继续显示，并以运行状态 badge 表示 `disabled`。
- 画布边角的组件选择区由 `CardManifest candidates - (actual.components ∪ proposal.components)` 派生。物理可寻址的普通 component candidate 进入“未激活组件”并提供“激活”；未选中的互斥 implementation 单列为“其他方案”并提供“切换到”，当前角色池方案不以安装状态表达。locator 不安全的普通内置组件不得现场合成。
- 每个可达 `packageId` 或 CardComponent 只有一个可视节点；package 节点同时携带 `actual` 与 `proposed` 的精确 PackageRelease 版本，换版不复制成两个节点。共享依赖通过多条入边自然表达，不复制节点，也不增加“同时被谁依赖”的冗余说明。条目正文不成为依赖节点。
- 节点直接区分保留、换版、版本锁定与冲突，并按 owner 类型表达变化：Package 使用“准备安装 / 已安装 / 将卸载”，普通 component 使用“准备激活 / 已激活 / 将停用”，互斥 implementation 使用“当前角色池方案 / 准备切换 / 将切换”。actual-only owner 只出现在统一差异而不进入 proposed 主图。dependency 始终按 membership 扩张：仍被选择但全部停用的目标正常满足依赖并继续扩张，未选择且没有可操作 component choice 或 Package candidate 的目标形成阻断证据；conflict 只有两个选中端点都在 proposed 图中时才展示，不能把仅有冲突声明的组件拉入默认图。
- 图布局是确定性的只读分析结果。用户可以平移、缩放、聚焦和选择节点，但不得拖拽节点或边来暗示依赖、加载顺序或配置已经改变；所有状态改变通过明确操作完成。
- ELK 几何计算运行于由同一构建发射的专用 Worker，使用库自身协议与既有 Provider
  资产管线。仅复用当前 node IDs、edge IDs/端点及固定尺寸对应的几何 Promise，标题、状态、
  诊断和无障碍文本使用最新投影；不为每条 progress/state 消息重新布局。
- 求解无解时保留调整前最后一张完整图，只叠加用户刚发起的直接操作与已经证明的最小冲突关系。不得渲染求解器中途候选或不完整 closure。
- “尝试修复”可以从面板问题摘要直接执行。成功结果原子更新同一张图并提供整次撤销；无解遵守上一条。配置完整视图只增加完整原因、开关和正文差异，不拥有第二份状态。

没有本地且成功匹配 CardManifest 的角色卡快照时，用户仍可先添加 package，面板显示面向用户的“选择角色卡后检查与现有内容是否兼容”，内部状态为 `pending-card-context`；此时只给出 package-to-package 关系，不得声称完整 core/CardComponent 兼容。首次选择 V1 文件时保留此前的 package 调整并与真实 `actual` 合并；V1 已经读取一张角色卡后再选择另一张文件，则直接清除当前全部调整、pin/exclusion 与撤销历史，基于新文件重新识别、重建和求解。V2 插件绑定当前 SillyTavern 角色，不设计手动换卡流程。

## 6. Registry Index

本节锁定 RegistrySnapshot 的产品与发布语义；三个 strict lineage 的精确 JSON shape、JCS/signature/hash 链、确定性顺序和 V1 hard caps 统一以 [`workshop-registry-wire-v1.md`](./workshop-registry-wire-v1.md) 为事实源。

### 6.1 一个逻辑快照，三类不可变内容对象

V1 采用类似 APT `Release + Packages + artifact` 的发布模型。一份 signed descriptor 描述一个逻辑 `RegistrySnapshot` 一致性代次并指向三类不可变内容对象；它不是一个把全部正文塞在一起的超大 JSON：

```text
RegistrySnapshot
├─ signed current descriptor
├─ registry-index.json (HTTP Brotli)
├─ release-documents/{exact PackageRelease}.json (HTTP Brotli)
└─ private packages/{exact PackageRelease}/artifact.dymod（Patch 1）
```

- `Registry Index` 是唯一的全量求解与公开目录摘要索引。
- `ReleaseDocument` 是一个精确 `PackageRelease` 的完整、非二进制、不可变内容文档，进入拟议精确闭包后按需读取。
- `.dymod` 是未来实际安装使用的独立签名归档；V1 预览不得自动下载它。Patch 1
  只改变 bytes 的访问边界，不把 artifact 或用户状态塞入 Registry JSON。

`RegistrySnapshot` 是预先物化的一等发布物，不在请求路径中临时拼装。CardManifest 支持集合变化、PackageRelease 正式发布、PackageRelease yank/restore 以及 package withdraw/restore 都会触发新的确定性生成。发布器从当前正式 Git/Neon 事实构建并验证全部对象，写入不可覆盖位置并重新读取核对后，才原子切换 `current`；任何失败都继续公开上一份有效快照。

V1 每次公开目录 mutation 对应一个新 generation，不做时间窗口批处理。单写者队列或数据库 CAS 必须串行化并发发布：下一次发布从当前 generation 构建，旧任务不能覆盖新指针。一个 PackageRelease 只有在其 ReleaseDocument、artifact、Index 投影全部写入并验证，且 `current` 切换成功后才算公开可见。

未发布 package 的永久删除只能回收可证明仍处于发布前的 Registry reservation：request 必须是 `release_published` 且为 `pending | failed`，关联 snapshot 只能是 `building | failed`。`running`、`ready` 或指针 CAS 结果仍不明确时返回可重试的进行中冲突；`succeeded | current | superseded` 历史永久保留。删除 ledger 前，每个 ReleaseDocument 都必须交给独立 BlobCleanup：`planned` 记录预期 pathname/hash/byte length 并保留空 destination，让 worker 探测并清理由 Blob 写入与 ledger 更新之间崩溃产生的对象；`written | verified` 再原样冻结 URL 与 ETag。Index 是全局内容寻址对象，不随 package 删除。此流程不删除任何历史或现存用户配置数据。

### 6.2 签名描述符、代次和内容身份

稳定入口与不可变对象分离：

```text
/workshop-static/registry/v1/current.json
  -> signed RegistrySnapshot descriptor
  -> /workshop-static/registry/v1/indexes/{indexSha256}.json
```

HTTP 可以对后一个 URL 使用 Brotli `Content-Encoding`；`indexSha256` 始终计算 RFC 8785 规范化后的未压缩 Index bytes，压缩表示不是内容身份。描述符至少签名覆盖：

- `schemaVersion`、`trustDomain`、`generation`、`createdAt`、`expiresAt`。
- `contentBaseUrl`、规范相对 `indexPath`、`indexSha256`、canonical uncompressed `indexByteLength`。
- Ed25519 `keyId` 与签名。

签名复用 Workshop Production/Preview 相互隔离的平台发布 keyring，但使用独立 domain separation context `daoyuan.workshop.registry-snapshot`，不得复用 `.dymod` 的 protected-message context。浏览器的 RegistrySnapshot 信任根是随 Workshop 应用构建产物发布、按 trust domain 隔离的允许公钥集合；运行时从 descriptor/CDN 取得的公钥不得自行扩张信任范围。轮换必须先部署同时包含新旧公钥的应用，再切换 active 签名私钥；历史公钥只追加、不删除。Index 再通过哈希传递绑定每个 ReleaseDocument；`.dymod` 仍独立验证自己的 manifest 签名与归档闭包。

身份字段只有以下含义：

- `generation`：当前 trust domain 内单调递增的 RegistrySnapshot 发布序号，来自 PostgreSQL sequence，并以正十进制字符串编码，避免 JavaScript number 精度问题；允许有空洞。
- `indexSha256`：规范未压缩 Index bytes 的内容身份。重新签发新的 `expiresAt` 可以产生新 generation 而保持相同 hash。
- `schemaVersion`：只选择解释和迁移规则。
- `ETag`：只用于 HTTP 表示重新验证，不是领域身份或安全身份。

每个 Workshop 消费者标签页在首次进入时获取并验签当时最新 descriptor，然后固定 `trustDomain + generation + indexSha256`，供公开目录、Package/Release 详情、“预览”面板和配置完整视图共同使用。标签页打开期间不轮询、不后台追踪新发布，也不静默换代；完整刷新才建立新会话。V1 校验签名、过期时间和会话内一致性，但浏览器不持久化“见过的最大 generation”，因此不得宣称具备完整 TUF rollback/freeze protection。descriptor 有效期固定为 7 天；Cloudflare Production 与 Preview 各自的 Cron Trigger 以 `10 */2 * * *` 在每个偶数小时的 `:10 UTC` 调用同一个幂等维护入口，但只有 descriptor 剩余有效期不超过 24 小时才轻量续签。2 小时周期在最坏相位下提供约 11 次有效续签机会；在没有目录变化时通常约每 6 天产生一个新的 `generation + createdAt + expiresAt + signature`，继续指向相同 `indexSha256`，不重建 Index、ReleaseDocument 或 artifact，也不增加运行时签名 API。未来会安装或应用内容的 V2 插件必须持久化每个 trust domain 已接受的最大 generation，或通过新的仓库安全 ADR 采用等价方案。

#### 发布触发与显式运维

正式 PackageRelease 的 ReleasePublication Workflow 在 artifact、ReleaseDocument 与 Index 全部写入并验证后，直接调用串行 RegistrySnapshot publisher 完成本次目录 mutation。package/release 可见性变化和公开 publisher 投影变化在业务事务内 prepare 同一持久 Registry publication request，事务提交后再向当前环境唯一的 Registry metadata Queue 发送 `request_committed`。Queue 只负责唤醒和 delayed redelivery；请求 FIFO、writer lease、失败 lineage、generation 分配与 CAS 继续完全由既有 ledger 拥有。发送失败不回滚业务事务，双小时 Cron 会以 `scheduled_reconciliation` 补偿仍 pending 的 request。

消费者每次有界处理最多四条 metadata mutation，`hasMore` 时发送 `continuation`。日常 CardManifest 漂移只由成功的 active Cloudflare deployment 发送 `card_manifest_reconciliation` 触发；显式空库 rebaseline 复用同一重建操作。descriptor 续期只由 Cron 的 scheduled message 检查。只有 descriptor 进入 24 小时续期窗且 Git CardManifest 与当前 Index 无 drift 时，续期才可在同一 writer/head fence 下越过等待中的 mutation，继续绑定当时已发布且完整验真的 Index。续期不能越过 active writer，pending mutation 彼此仍保持 FIFO；CardManifest drift 必须先完成兼容重算或失败关闭，不能借续期静默延长旧目录。所有来源最终共享同一套 reservation、单写者/CAS、确定性构建和原子 `current` 切换语义，不存在第二条“手工拼 Registry”路径。

Cloudflare Production 与 Preview 各自拥有独立 Queue、ledger 和存储，不存在跨环境 relay。旧 Registry maintenance HTTP endpoint、`registry:publish:*` CLI 和 reset-only `registry:rebuild-empty:*` operator 已删除。空 Registry 初始化只属于对应环境的 database rebaseline：它在持久只读 fence 内通过同一 Queue 发送 reconciliation，等待并精确验签首个 RegistrySnapshot 后才允许释放 fence，不存在第二条 destructive Registry 入口。

`/workshop-static/registry/v1/current.json` 的 `404` 表示该 trust domain 尚未成功初始化，不表示“一个合法的空 Registry”。即使尚无任何正式 PackageRelease，初始化也必须发布一份经过签名、包含空 package 集合的有效 RegistrySnapshot；消费者只把这份 descriptor 视为可用的空目录。

### 6.3 Registry Index wire 内容

Registry Index 是 Git `CardManifest` 与 Neon 正式 PackageRelease 的确定性公开投影，不是第三套领域事实源，也不是当前内部 `TrustedCatalogSnapshot` 的公开 wire 别名。

```text
RegistryIndex
├─ schemaVersion
├─ CardManifests
│  └─ exact recognized names + SourceBinding + CardComponent/entry definitions + defaults
└─ Packages
   └─ packageId + type + availability + lightweight presentation
      └─ releases
         └─ version + availability + dependencies + conflicts + core facts
            + artifact identity + ReleaseDocument identity/relative locator
```

- CardManifest 保留构建期评审的正式名称/别名精确集合、SourceBinding、内置组件/条目定义和官方默认；Index 不携带运行时推断阈值或模糊匹配规则。
- 可用 package 的 `available` release 投影保存求解事实、轻量展示字段、
  ReleaseDocument 的规范相对 pathname，以及 ReleaseDocument/artifact 的
  SHA-256、byte length 和 media type。当前 Index v1 的 artifact relative
  pathname 保持原 public locator 语义；Patch 1 Index v2 移除该字段，客户端只
  从 `packageId + exact version` 构造 canonical Workshop 安装入口，绝不公开
  private pathname 或短期 URL。
- `yanked` release 保留历史展示、全部求解事实、artifact identity 以及只读 ReleaseDocument identity/locator，但不提供可发现的 artifact 安装 locator，也不能进入候选搜索。
- PackageRelease 的完整 entries、`defaultEnabled`、ordering、Worldbook/Character/Regex 正文、README/CSS 正文、图片二进制、`.dymod` 文件表、authoring snapshot、草稿与审核字段不进入 Index。
- public 列表、搜索、筛选、作者页、版本历史与详情页首屏摘要都读取物化 Index。不得另建一个请求时查询 Neon 的公开目录 read model；Neon 继续服务创作、审核、审计和发布事实。

公开 SSR 可以在一次渲染内独立读取服务端当时有效的 RegistrySnapshot，提供可索引、可读的首屏内容，但它只是浏览器完成验签前的只读初始投影。客户端会话建立后，列表、筛选、Package/Release 详情、版本菜单和所有交互统一重投影到浏览器自行验签并固定的同一 Index；SSR 与客户端短暂处于不同 generation 时，不显示两套结果、不传递 Lease，也不让 SSR 决定交互版本。版本求解只读取这份客户端固定 Index；得到精确 closure 后才读取对应 ReleaseDocument。

### 6.4 ReleaseDocument

每个精确 PackageRelease 恰好对应一个完整、压缩、可缓存的 ReleaseDocument。它是严格版本化、RFC 8785 规范化并由 Index 哈希绑定的不可变 JSON，包含：

- package/version/artifact 身份、标题、摘要、README 与内容检查需要的规范化 CSS 文本。
- 全部规范化 Worldbook、Character 和 Regex 正文，以及 `defaultEnabled` 与显式 ordering。
- dependencies、conflicts 和 core 关系的冗余副本，用于与 Index 交叉核对。
- 图片等外部 asset/blob 的相对 URL、SHA-256、byte length 和 media type 元数据。
- ReleaseDocument 自身的 `schemaVersion` 与 package/version 身份；其内容 hash/length 由 Index 绑定。

它不包含图片二进制、`.dymod` ZIP bytes、authoring snapshot、草稿来源 binding、submission/review 信息、编译 HTML 或其它可执行输出。详情页标题和摘要不需要加载 ReleaseDocument；展开完整内容、打开精确 Release 正文或执行内容检查时才加载。一个 release 使用一个文档，避免逐条 N+1，并保持版本内容原子一致。

客户端先核对 hash 与 byte length，再从 `unknown` 通过对应严格 Zod Schema 解码，并核对 package/version/artifact 与 Index 冗余关系完全一致。任何不一致都阻断受影响闭包；不能把部分字段当作可信结果。

### 6.5 CDN、缓存和离线降级

- `current.json` 使用 strong ETag；每个新的 Workshop 消费者标签页会话必须条件重新验证。它只指向已经完整发布并验证的对象。配置页 SSR 只提供不依赖具体 Registry generation 的页面外壳，公开 SSR 也不能代替浏览器选择或验证交互快照。
- hash-addressed Index 与 ReleaseDocument 使用
  `Cache-Control: public, max-age=31536000, immutable`。当前 V1 public artifact
  在 Patch 1 切换前沿用长期公共缓存；目标 private `.dymod` 不再属于该 public
  cache contract，Workshop 能力 Envelope 固定 `private, no-store`，Blob 只在
  短期签名 capability 下由 provider/CDN 交付。
- 签名描述符固定一个当前环境的 canonical `contentBaseUrl`。Index 只携带同源规范相对 pathname，不接受作者提供的任意完整 URL；客户端以 descriptor base 解析并在读取后核对 hash/length/media type。
- 现有 `packages/{packageRecordId}/releases/{version}/...` 路径可以保留；同一路径永不复用或覆盖，因此不要求把 hash 再写入 pathname。hash 仍是内容验证权威。
- 新 generation 随正式发布动态产生，但每一代物理对象都是静态不可变的。CDN 暂时返回旧的、仍在有效期内的完整签名 generation 是允许的；当前会话不得静默切换。

浏览器可以在每个 trust domain 的专用 Cache Storage 中最多保留一组已经完整验签的 descriptor + Index；新代验证完成后以先写内容、后切换指针的方式替换旧代。该缓存只允许公共 Registry bytes，严禁写入角色卡、`LocalSnapshot`、`actual/proposed`、本地内容哈希或其它用户派生状态；ReleaseDocument 继续使用普通 HTTP cache。

若 `current.json` 重新验证失败，可以继续使用这组 last-known-good snapshot/index，但必须重新验证 trust domain、签名、schema、hash 与 expiry，并用“暂时无法检查更新，正在使用上次成功读取的内容”等用户文案提示；不得向普通用户展示 generation、hash 或其它内部身份。Cache Storage 不可用或缓存被浏览器驱逐时正常降级为无缓存。过期、未知 key/schema、签名或 hash 失败时，SSR 公共正文仍可只读显示，但必须停用新的 package 选择与依赖求解；不依赖官方 Manifest 的通用本地角色卡只读预览仍可工作。禁止退回运行时服务端 resolver 或直接查询 Neon。

共享会话到达 descriptor 的 `expiresAt` 后进入内部 `snapshot-expired`，不得在当前标签页续签或换代；进行中的求解不能产生最终有效 verdict，添加、升级、调整与“修复依赖”全部停用。已有公开内容、角色卡预览、依赖图和差异可以只读保留，界面只提示“内容需要刷新后才能继续调整”。用户必须完整刷新取得新 RegistrySnapshot，并重新选择角色卡文件。

### 6.6 Package availability、Release yank 与 tombstone

V1 使用两个不同范围的状态：

- package：`available | withdrawn`。现有 package 级管理员软删除/恢复投影为该状态。
- PackageRelease：`available | yanked`。release yank/restore 只改变该精确版本的候选资格，不重写不可变 release 内容或 artifact。

候选和公开读取遵守：

- 只有 `available` package 下的 `available` release 能进入新版本搜索、用户 exact pin 或新的有效求解结果。
- 本地名称识别出的 `yanked` release 仍是 `actual` 中的精确历史安装状态，继续参与依赖、冲突和 core 诊断，但本次求解不能继续选择它；有效 `proposed` 必须升级或降级到同 package 的其它 `available` release。
- `yanked` release 保留在版本历史和精确详情中并显示撤回提示。Index 保留完整历史求解事实和只读 ReleaseDocument locator，以便验证本地内容；artifact 安装 locator 从公开发现中移除，既有可见性受控下载入口也不再签发能力。当前 V1 的历史 public URL/cache 无法追溯撤回；Patch 1 下 yank 前已签发且尚未过期的 300 秒 URL 仍可能访问。
- `withdrawn` package 的全部 release 一起退出候选。它从目录、搜索、作者页、详情与 locator 发现中消失，精确公开详情返回 `404`；Index 只保留 `packageId`、历史 versions、artifact hash、dependencies/conflicts 和 core compatibility 的最小 tombstone，不含展示文案或任何 locator。
- 本地识别出的 withdrawn 历史安装仍可使用 tombstone 做依赖与冲突诊断，但不能形成新有效结果；有效方案必须移除/替换该 package，或等待恢复。
- 草稿、submission、从未正式发布的 package 完全不进入公开 Index。

yank 与 withdrawal 都不是物理销毁或访问控制。历史对象、审计记录和 CDN/cache 中已知 bytes 可以继续存在；公开 Index 只控制发现、诊断和候选资格。

### 6.7 V1 固定预算

RegistrySnapshot 发布端与客户端共同执行以下 hard cap，超过任一项都拒绝整代快照，禁止截断：

| 项目 | V1 上限 |
| :--- | ---: |
| Registry Index 规范未压缩 bytes | 16 MiB |
| Registry Index 发布 Brotli bytes | 4 MiB |
| packages | 10,000 |
| PackageReleases 总数 | 10,000 |
| 单个 package releases | 256 |
| dependencies + conflicts 总边数 | 100,000 |
| CardManifests | 64 |

客户端必须对实际解压流和解码结构独立执行 16 MiB 与上述计数上限，不能只信任 `Content-Length` 或 descriptor 声明。发布系统在任一上限达到 75% 时告警并启动新的 sparse/sharded ADR；V1 不预建第二套并行协议。

ReleaseDocument 和单次预览闭包另有客户端 profile：

| 项目 | V1 上限 |
| :--- | ---: |
| 单个 ReleaseDocument 规范未压缩 bytes | 12 MiB |
| proposed 精确 PackageRelease closure | 768（= Tavern Host `packages`） |
| 当前检查所需 ReleaseDocument 累计已验证 bytes | 64 MiB |
| closure 内 entries 总数 | 10,240（= Tavern Host `entries`） |

closure 的 release 数与 entries 数取自 `WORKSHOP_TAVERN_PROTOCOL_LIMITS`，与酒馆宿主协议同额：宿主把安装集合、应用计划的 source/target、已选组件和计划的逻辑条目闭包封在同一组数字上，所以可预览的安装一定可写入。视图模型预算（图节点、边、关系声明、包选择、差异条目等）由该闭包与本地快照条目上限推导，
不再各自持有常数；不可达或纯展示类维度改为截断并给出省略计数。不在当前 closure 的 ReleaseDocument 可以从应用内存释放，公共 HTTP cache 不受影响；图片独立惰性读取，不计入 64 MiB。主线程最多并发读取 6 个 ReleaseDocument，并在发起读取前按已认证的精确 `byteLength` 预留内存；`reserved + retained` 的实时高水位不得超过 64 MiB。读取结果的所有权直接转移给 Worker，主线程不保留第二份正文 bytes。超过 profile 返回 `CLIENT_PROFILE_LIMIT_EXCEEDED`，携带预算维度与实测/上限，并在失败文案中写明；达到同一预算的 75% 时记录水位埋点。发布门禁尚未按同一 profile 校验（未实现；需要真实安装规模分布，属于独立决策），当前只有预览侧执行这些上限。

## 7. 浏览器本地依赖求解

### 7.1 两阶段 solve、hydrate 与 check

Workshop 消费者标签页建立两个共享但职责分离的生命周期。首次进入时，轻量
`RegistrySession` 获取、验签并固定 RegistrySnapshot，公开目录与
Package/Release 详情都针对同一固定 Index 读取；它不加载 Solver、Tavern 或
本地角色卡能力。只有用户首次加入、锁定、导入角色卡、打开依赖预览或进入本地
配置时，才建立 `PreviewSession` 与其 Worker，并从同一个
`RegistrySession` 取得固定 snapshot bytes。服务端不接收求解输入，也不返回
用户专属结果；只在正式发布门禁和 RegistrySnapshot 构建中针对公共目录运行
同语义验证，不在用户打开或调整时现场求解。

导入阶段先固定所有已识别 PackageRelease 精确版本并检查真实 `actual`，通常不运行会改变选择的版本搜索；coreVersion 不匹配导致组件选择清空、导入前已有 package intent，或当前投影已证明需要 repair 时，hydrate 后自动复用同一拟议求解流程一次。用户可以在导入前先添加 package，但此时只产生 `pending-card-context` 的包间结果；首次导入后才与真实 `actual` 合并。其余情况下，只有用户添加、删除、升级、锁定/解锁版本、停用/激活普通 CardComponent、选择受评审 implementation 或触发“修复依赖”后，才执行下面的拟议求解流程。Package owner 与单个条目的运行激活动作直接编辑既有 proposal；普通 CardComponent owner 必须调用 resolver：

一次调整依次经过：

```text
Index solve
  -> exact PackageRelease closure
  -> fetch + verify ReleaseDocuments
  -> hydrate defaults/order/bodies
  -> actual/default/proposed diff
  -> content and scope checks
  -> final verdict
```

求解成功只是中间结果，不得直接显示“配置有效”。下载、hash、schema、身份或 Index 冗余关系校验失败会阻断受影响闭包；网络失败时可以复用同 hash 的已验证 cache，否则只能显示“检查未完成”，不能伪造依赖冲突。未受影响的本地角色卡预览继续工作。

成功结果形成仅存在于当前内存中的临时 lock/closure，至少包含每个精确 `packageId + version + artifactSha256 + releaseDocumentSha256`、CardComponent 有效版本、依赖原因、冲突声明和确定性加载顺序。它不导出、不持久化，也不具有安装效果。

每个会话变更分配单调 `sessionRevision` 和唯一 `actionId`。新的用户操作取消或废弃较旧的求解、ReleaseDocument hydrate 与内容检查；异步结果只有在 `trustDomain + generation + indexSha256 + sessionRevision + actionId` 全部仍匹配时才能原子提交。同步 WASM 求解运行在可抛弃的内层 module Worker：新 epoch 到达时必须终止旧 Worker realm，而不是等待其 5 秒 deadline 后只丢弃结果；最新操作的等待上界因此只包含自己的一次求解预算。一次 action 内为完成 implementation 与普通组件 preference 发起的多个 solver attempt 必须共同扣减这一次预算，并在 attempt 之间重新读取取消状态。针对同一 package 的连续 intent 先合并为最新 desired overlay；如果最新 intent 已等于最后提交状态，则取消旧求解后不再启动无效求解。快速连续点击两个、三个 package 时，过时 Worker 结果不得覆盖新状态。

### 7.2 求解语义与实现依赖

Daoyuan V1 只有“一个 package 选择一个 version”、硬合取 SemVer dependencies/conflicts 和 core 根约束，不支持 Debian 的 alternatives、provides、architectures、recommends、removal optimization。求解器仍必须避免朴素深度优先回溯造成的组合爆炸，并提供可解释失败原因。

目标求解语义是 PubGrub 风格的约束传播、incompatibility learning 与非时间顺序 backjumping：

1. 先按 package/release availability、core 版本、精确 pin、hard exclusion 和 SemVer range 裁剪候选；withdrawn package 与 yanked release 不进入搜索。
2. 交叉收紧 range 并执行 unit propagation。
3. 选择剩余候选最少的 package；数量相同按完整 `packageId` 升序。
4. 候选偏好依次为用户精确 pin、V1 名称识别或未来 V2 登记的当前已安装精确版本、SemVer 降序。
5. 使用 decision trail/checkpoint 撤销，不为每个候选复制整张 Map。
6. 从失败约束导出 incompatibility，学习后跳回真正相关的 decision level。
7. 版本选定后，再用最终图检查完整循环、core 可达性和确定性加载顺序。

这是一套确定性的 first-solution policy，不是全局“最小改动”优化器：hard pin、hard exclusion 与所有必须保留的 `actual` package 先形成不可违反的约束，但 `actual` package 不因此获得 root/manual/auto 领域分类；在这些约束内先尝试当前精确版本，再按上述稳定顺序返回第一个兼容方案。界面只展示“调整结果”或“建议调整”，不得向用户暴露 first-solution、root intent 或宣称“最优方案”。

已接受的 Route A 使用 [`pubgrub 0.4.0`](https://github.com/pubgrub-rs/pubgrub/releases/tag/v0.4.0) 承担正确性关键算法，Workshop 只维护薄领域 bridge：

- TypeScript 以 strict Zod 和 `semver` 校验固定 Index，把 exact releases、依赖、冲突、pin/exclusion 与稳定候选偏好预编译为有界离散 IDs；WASM 不读取 Registry wire、SemVer 字符串或本地正文。
- `apps/workshop/solver` 固定 Rust `1.92.0`、`pubgrub = 0.4.0`、`wasm-bindgen = 0.2.126` 和完整 `Cargo.lock`。上游 MPL-2.0 源码不被 vendor 或修改；版本升级必须重新完成 ADR 审计和全部 conformance gates。
- `apps/workshop/generated/resolver` 保存已提交的 browser artifact，普通 build（Cloudflare/Vercel）不安装 Rust。显式 `build:resolver-wasm` 负责再生，`verify:resolver-wasm` 负责格式、Clippy、Rust tests、locked release rebuild 与 artifact drift 检查。
- WASM 只在 module Worker 首次真正求解时惰性加载。synthetic conflict nodes 只存在于 bridge 内部，失败通过版本化领域 reason schema 返回，不暴露 panic、任意内部 model 或 derivation 实现细节。

固定 Registry snapshot 被接受后，adapter 只编译一次静态 package/component catalog；每次操作只叠加 request overlay，并把从当前 roots 可达的依赖/冲突闭包编码到求解 wire，不能为每次点击重复遍历或复制完整 Index。内层 resolver Worker 在连续求解间复用已加载 WASM；初始化 Promise 失败后必须按 identity 清除，使下一次操作可以重新初始化。Worker 被终止或会话销毁时，其 WASM memory 也随 realm 一并回收。

现有 `semver` 继续负责严格范围解析与比较，`@dagrejs/graphlib` 继续负责已选版本的最终图、循环和拓扑排序。求解器记录稳定 counters、耗时和单调 WebAssembly memory 的最终 byte length，并使用迭代数、deadline、取消与 Worker 生命周期作为 operational watchdog。领域层的取消或资源耗尽返回 `resolution-incomplete`，绝不能冒充 `invalid/unsatisfiable`；Worker 构造/装载/通信、WASM 初始化、求解执行和 malformed output 属于基础设施失败，必须中断当前 action 并沿 Worker failure contract 上报，不得改写成依赖诊断。

### 7.3 浏览器交互会话与 Worker 边界

每个 Workshop 消费者标签页由 consumer layout 持有一个长生命周期
`RegistrySession`。它拥有已验签并固定的 Registry handle、公开目录与
Package/Release projection query，以及按需读取并验证的公开
ReleaseDocument；内部客户端导航复用同一实例。它不包含 Solver、Tavern、
`LocalSnapshot`、`actual/proposed` 或撤销历史，也不建立
`WorkshopPreviewWorker`。

首次真实预览操作才建立同一标签页唯一的 `PreviewSession` 与
`WorkshopPreviewWorker`。它从 `RegistrySession` 复制同一固定 snapshot 的
canonical bytes 并在 Worker 内重新接受，随后拥有本地原始
`LocalSnapshot`、`actual`、`proposed`、action provenance 与撤销历史。
内部 consumer 导航复用已经建立的 Worker；authoring、review 和 admin 路由
不在该 provider 下，不得获得 LocalSnapshot 或用户调整。

浏览器 `WorkshopPreviewSession` 在 Worker state/progress/expiry 输入处完成版本化
解码和递归冻结。此后本地 checking/incomplete 转换复用已验证的不可变 projection/card，
只新建并冻结 analysis 与顶层 state，不重复完整 Schema、投影交叉引用检查或整树冻结。
初始／终止状态和跨线程详情响应继续保留原验证；新 Worker 结果仍完整验证后替换状态。
这项同进程复用不改变通知、只读、取消、过期或历史 wire 兼容语义，详见
[本地状态转换决策](../decisions/2026-09-13-preview-session-local-state-transitions.md)。

公开 Server Component 仍可从服务端 RegistrySnapshot 输出首屏只读投影；
`RegistrySession` 验签完成后，浏览器从同一固定 Index 生成目录、筛选与
Package/Release 详情的有界 view model，替换首屏交互投影。不得把服务端
props、页面 Lease、URL generation、Cookie 或服务端 session 当作浏览器
Registry 身份。

主线程负责文件选择、轻量公开 Index projection、受限公共 CDN 下载和把有界
view model 投影到 React。它可以短期持有公开、已验证的 Registry Index 与
ReleaseDocument，但不得持有或复制完整私有 `LocalSnapshot` 正文。当前不为
公开查询预建第二个 Worker；若可重复 bundle/interaction 测量证明主线程查询
超出预算，再在保持相同 RegistrySession contract 的前提下迁移执行位置。

- 原始本地 bytes 只从文件选择器传给 Worker。网络 adapter 只接受 descriptor/Index 已认证的公共 locator，不能接收或序列化本地正文。
- Registry Index 只能由 canonical verifier 签发 realm-private capability；后续消费者以 `WeakSet`/`WeakMap` identity 做 O(1) 验证，不重新读取 bytes、深遍历结构或接受冻结的结构仿冒。跨 Worker 的 bytes 在目标 realm 仍须重新完成完整验证，不能传递源 realm 的 capability。
- Tavern host 在发送端把完整 snapshot 编码为 RFC 8785 canonical bytes，并在跨 `postMessage` 前执行 16 MiB 总量上限；shipped Envelope v1 对世界书正文与 Regex 查找/替换文本采用共享 1 MiB 单段上限，只转移 `snapshotBytes`。当前不补读未发布旧对象 wire；未来版本必须在支持窗口内读取 v1。当前 v1 snapshot 必须携带 captured component selection 或明确的 `null`、SillyTavern 本地版本、本地扩展安装状态，以及 Regex 实际执行门禁或明确的 `null`；每个可选 facet 都携带对应 coverage，值与 coverage 必须一致。未发布的 rebaseline 前 session shape、flat input 与未知未来版本均失败关闭。`apply-state` 只携带 phase，关闭权限由共享 phase 谓词唯一推导；`modal-state.dismissible` 仍独立表达 apply phase 之外的 modal lifecycle。apply wire 只接受一个完整 `source-target` plan：source/target 覆盖本次 Workshop 可控的 package/entry 库存、component selection、Card Regex 与主世界书开关，target entry 只声明 `preserve-current | restore-signed` 正文意图，不携带正文、展示元数据或物理 Regex ID/世界书 UID；source-only package 或 entry 自然表达移除。根级 `evidence` 是唯一签名 release 证据集合。每次 `prepare-apply` 另行传递同一次 preview bootstrap 固定的 signed descriptor canonical bytes 与完整 canonical Index bytes，Scripts 在自己的 realm 重新验证签名、有效期、Index hash/length 与所选 release membership；这些 proof bytes 不进入 plan、plan hash 或 durable ledger，zero-artifact preserve 也不能跳过证明。Controller prepare 一次物化并固定 source/target，确认后用 fresh normalized source 做 CAS，分阶段持久化，最后只以 normalized authoritative readback 与完整 target canonical equality 判定成功。apply success 区分原计划 `sourceSnapshotId` 与写后验证的 final `snapshotId/snapshotBytes`，Worker 通过既有 import pipeline 把 final snapshot 原子替换为下一轮基线；matching terminal 由 host 保留到页面的精确 ACK。角色池 replacement 还必须携带相反 reviewed peer 的非空 source/target carrier。目标 Worker 只解码一次，主线程仅保留 snapshot identity。
- Worker 负责本地 Zod 解码、hash、CardManifest 精确名称匹配、SourceBinding 条目匹配、求解 adapter、内容检查和 diff；它不调用业务 API，也没有服务端求解 fallback。
- 外层 Preview Worker 使用当前 Envelope v1 返回按 `registry / lifecycle / input / action / resolver / internal` 分类的 failure 与 Projection V1。Projection V1 原子携带 graph/diff/overlay、repair/Tavern apply capabilities、规范化 package action selections，以及按普通组件激活或角色池方案切换判别的 component choices；`tavernApply` capability 可区分普通 source-target proposal 与真实 Tavern snapshot 上 ledger-backed、无混合变化的 unsupported-card package removal，但这只是 UI/eligibility 判别，两者都由 planner 降为同一种完整 `source-target` wire plan。Removal-only 的“无混合变化”同时覆盖 package/component/entry 开关与 Worker-owned package-content workspace；已 hydration 但 `proposed` 正文和开关仍分别等于 `actual` 不构成变化，任一 `contentChangedFromActual` 或 `switchChangedFromActual` 则关闭 capability。组件选择动作统一为 `select-component`；browser view 只保留生产 UI 消费的 `packageIntentDirection`、card `status/coreVersion` 与 analysis/projection，不再投影 Worker 内部 transition、closure summary 或 card coverage/managedEntries/diagnostics，也不重复发送 `installedReleases`、`packageIntents`、`locks` 或 `exclusions` 消费摘要。Worker、Tavern apply Worker、detail Worker 与内层 resolver Worker 都只解码各自当前 Envelope v1；Local Preview resolution request/result、graph/interaction projection 与 apply plan 的当前生产标识也统一为 V1。原 v2/v3/v4/v12 shape、未知或损坏输入全部失败关闭，不保留 migration 或 alias。Tavern apply 响应继续携带 plan 所需的唯一 evidence ReleaseDocument closure。创建这些协议的 client chunk 与内容哈希 Worker asset 是同一 Workshop build 的原子静态资产组合；刷新不会混用另一 build 的 Worker。resolver failure 只携带稳定 stage，不携带 URL、异常正文或本地内容，并继续以 `worker-construction / worker-load / worker-runtime / worker-communication / wasm-initialization / solver-execution / output-validation` 区分基础设施阶段。浏览器会话将该安全身份交给统一 UI policy 和 Workshop client observability；只有领域可恢复结果才能进入 graph diagnostic/no-verdict 投影。
- `WorkshopPreviewWorkerRuntime` 只保留协议 dispatch、commit fence 与会话生命周期 facade；resolver intent overlay、锁定/排除和 stale-intent coalescing 由同目录私有 coordinator 负责，纯 action checkpoint/rollback 由第二个私有模块负责，两者都不进入公共 Worker barrel。architecture test 将 facade、checkpoint 与 coordinator 分别限制在 1,800、175 和 200 行以内，防止职责重新汇聚。
- UI 默认只接收目录/详情摘要、依赖图节点与边、稳定 ID、状态和有界摘要；用户展开节点或条目时才请求对应正文 view model。原始正文和完整 LocalSnapshot 不进入 React context。定位诊断允许在当前本地会话展示预期名称/ID、候选名称/ID/读取位置及匹配事实，环境诊断允许插件版本与 Regex 冲突双方信息；这些值仅从已解码的 Worker 状态生成，不上传或持久化。全局诊断保留未选入图的条目，不通过图节点反推对象。overlay item 的可选 `details`（默认空数组，每项最多 12 条、每条 768 字符）与 `omittedDetailCount`（默认 0）是当前 Projection V1 的加法扩展，旧 reader 剥离新增字段，新 reader 归一化缺省字段；不改变已有字段语义或 Tavern/Worker action。超长标签明确标记截短，多余提示计数并要求处理后重新读取。阻断与提醒分组，定位部分匹配不能被当作唯一可编辑实体。
- V1 重新选择角色卡时，Worker 先使全部进行中结果失效，再清除 `actual/proposed`、pin/exclusion、action provenance 与撤销历史，然后从新文件完整重建；不能把旧卡调整迁移过去。
- snapshot 到期时 Worker 立即使进行中结果失效并进入只读 `snapshot-expired`。consumer provider 卸载、页面刷新/关闭或 `pagehide` 时 terminate Worker，清除全部用户快照与临时方案；bfcache 恢复不得复活旧 LocalSnapshot。
- 纯 resolver 与 Worker adapter 分层。V1 代码保留在 `apps/workshop`；未来 V2 插件成为第二个真实交付单元后再提取稳定共享 package。

## 8. 单一差异视图与检查结果

“预览”面板和配置完整视图共享一张 proposed-selected 有效依赖图，并以 `actual` 作为可见节点的变更对照；不使用“当前／拟议”两个窗口、两张图、双栏差异面板或第二个 JSON 编辑入口。窄面板显示同一图的可平移/缩放 viewport；配置完整视图只扩展可视面积、原因和正文详情，不复制状态。统一差异仍可列出默认图之外的完整组件调整，两者不要求节点集合相等。

每个组件或包节点展示：

- 来源与匹配状态。
- 当前与拟议的安装 membership、运行状态摘要和变化类型。
- 拟议条目全部关闭时，节点仍以“已安装、全部停用”留在安装图中；不得显示“应用后移除”。
- 新增、移除、保留或版本变化。
- 自动引入的依赖及原因。
- 冲突、用户修改、未匹配和覆盖范围诊断。
- 对仍在拟议集合、且 Projection 明确允许退出的冲突节点，在节点卡右侧直接提供可撤销的退出动作：
  尚未提交移除意图的已安装 Package 为移除、用户本次直接选择且尚未安装的 Package 为取消安装、
  普通可选 CardComponent 为停用。solver 自动引入且没有 direct intent 的 Package、required、implementation
  角色池、不可寻址或只读节点不显示伪入口；动作只改变 membership，不能用条目运行开关绕过安装集合冲突。
- 按需在选中节点下方展开的本地真实正文或 PackageRelease 正文差异。

resolver 判定版本组合不可满足时，当前 wire/result/state 必须携带至少一条已验证原因，Projection 直接把结构化
`presence / dependency / conflict / no-versions / dependency-cycle` 外部约束事实转成同一诊断项内的
有界中文说明，包含固定 Index 中的展示名称、精确版本/范围，以及本次 hard pin / hard exclusion 选择。
每项最多显示 6 条，超过时保留 5 条稳定说明和剩余数量；这是可读约束摘要，不宣称为唯一根因或最小冲突
证明。Projection V1 的 overlay item 必须携带 `explanations`（无说明时为空数组），producer、decoder 与
consumer 在发布前曾原子更新为 v1；该 v1 现在是 shipped baseline，未来版本必须在支持窗口内归一化它。未登记内容使用“未识别的扩展/
角色卡组件”，基础设施 failure stage、异常正文、solver metrics、原始 proof tree 和本地私有内容不得混入
说明。

依赖边直接连接一个节点到其依赖；同一依赖的多条入边表达共享关系。冲突边、缺失目标、循环和版本范围失败使用与普通依赖不同且不只依赖颜色的线型、图标与可访问名称。节点与边必须可通过键盘聚焦和选择；图只允许浏览，不允许拖动、连线或删除来修改领域状态。
Flow 自身的通用 Delete 键和 React Flow 删除能力继续关闭；只有上述由 Projection capability 驱动的
显式节点退出按钮可以提交既有 proposal mutation。

调整、“修复依赖”和“还原原版”都只改变 `proposed`；原始 `LocalSnapshot` 与 `actual` 始终只读。求解或 ReleaseDocument 检查进行中显示 `checking`，不携带有效/无效结论。检查完成后的汇总 verdict 只有：

- `valid`：没有 blocking error 或 warning，且当前快照覆盖范围足以支持该结论。
- `valid-with-warnings`：依赖图有效，但存在内置或 PackageRelease 正文修改、V1 外部作用域 `unverified`、与本次调整无关的未匹配内容或软冲突提示。
- `invalid`：缺失硬依赖、核心不兼容、互斥、依赖环、PackageRelease 条目闭包缺失/重复/矛盾、已知 package+version 的 artifact hash prefix 不匹配、`proposed` 仍保留 withdrawn package 或 yanked PackageRelease，或准备调整的组件无法唯一定位。withdrawn/yanked 节点可以按真实历史版本继续诊断，但不能成为有效方案。

`unsupported-card`、`PACKAGE_RELEASE_NOT_IN_SNAPSHOT`、`snapshot-expired`、`resolution-incomplete`、网络导致的“检查未完成”和 `CLIENT_PROFILE_LIMIT_EXCEEDED` 都是无结论状态，不得归入 `invalid`。其中前两项仍允许通用 JSON 预览和可由固定 Index 证明的精确 PackageRelease 历史诊断；在得到完整最终 verdict 前，不得显示绿色“有效”状态。

PackageRelease/CardManifest 正式声明且命中版本范围的 `conflicts` 属于 blocking error。根据真实本地内容发现但没有正式关系声明的潜在 Regex 重复、作用域重叠或其它启发式风险只能作为 soft-conflict warning；它不得现场创造组件关系、让 resolver 自动停用组件或被表述为已经确认的互斥。

Warning 不阻止继续调整。Blocking error 不能被手动忽略为有效；用户必须修改方案或重新提供可识别快照。V1 `partial` 快照通常最多得到带有外部作用域提示的 `valid-with-warnings`，不能伪装成完整验证。

CardManifest 正式名称或已登记 alias 精确匹配失败时，精确 PackageRelease 之间的历史依赖与冲突诊断继续运行，但 `unsupported-card`、`core-unverified`、候选搜索停用和缺少完整 closure 共同形成无 verdict 状态；它不能被归入 `invalid` 或伪装为 `valid-with-warnings`。

## 9. 与现有实现的关系

当前代码中的以下能力属于被本规格取代的旧目标：

- 只提交 `data.name` 并由服务端生成默认配置。
- 服务端创建 UUIDv7 `configurationId`。
- Neon 持久化用户选择、last valid closure、revision、catalog hash 和用户配额。
- 私有配置列表、详情、patch/delete CAS 和服务端升级 plan/apply。
- 服务端基于用户请求运行 resolver。

当前实现已经移除服务端配置运行时与配置写 API，匿名消费者会话只在一个按需 Worker 中保留本地快照和临时方案；有界 JSON 解码、CardManifest/marker 精确识别、历史依赖诊断、ReleaseDocument 按需验真、条目内容差异、统一依赖图和跨消费者路由的同标签页状态均已接通。RegistrySnapshot/Index/ReleaseDocument 的版本化 codec、物化发布、浏览器验签固定代次、公共目录重投影，以及 package/release/publisher 治理事件也已实现。

候选版本搜索、添加、升级与 repair 已按 Accepted Route A 接通本地 WASM resolver。每个动作先求出 exact closure，再由主线程只按 Worker 签发的一次性计划获取并验证精确 ReleaseDocuments，最后在相同 `sessionRevision + actionId` 下原子 hydrate/commit；任何 fetch、hash、schema、identity、取消或过期失败都不提交部分方案。成功动作可以整次撤销，repair 与直接添加/换版共享同一两阶段路径。没有服务端 resolver、配置存储或正文上传 fallback。

公开目录、列表与详情页已改读物化 RegistrySnapshot 协议。服务端读取当时的当前 generation 输出首屏只读内容；浏览器首次进入 Workshop 后自行获取、验签并固定一个 generation，在同一标签页的公开目录、详情、“预览”面板和配置完整视图间共享，并用它统一交互投影。运行时 `307` 下载 API 只保留兼容职责，不能成为新客户端 locator 的权威；新 locator 只来自浏览器已验签 descriptor 与其固定 Index。

旧配置运行时、路由和写 API 已退出交付路径；删除旧配置表或已有记录仍属于单独实施计划。本文不授权破坏性数据清理。

### 导入诊断与依赖目标恢复（2026-09-15）

依赖图的 actual/proposed 两侧共用 proposed-visible 节点集合定位关系端点。实际状态中缺失、
但新方案已补齐的目标进入同一条正常边，保留 actual 未满足与 proposed 已满足的事实；目标在
新方案中仍不可见时才保留 unresolved relation。不可用旧侧的 null locator 将已经可见的目标
继续列为断链，也不可放宽图 schema 的端点、重复项和汇总一致性校验。

Tavern 快照导入依次记录 `snapshot-decode`、`snapshot-import`、`release-document-load`、
`automatic-check`。Worker 在每次请求的局部上下文记录阶段，结果投影失败使用固定错误码
`LOCAL_PREVIEW_PROJECTION_INVALID`。其余未知内部错误按所处阶段使用受限错误码；已有
领域、输入、求解器错误仍保留原分类和代码。Session 用本地 import error 的 cause 保留跨多个
Worker/下载步骤的上下文，优先采用 Worker 已给出的精确阶段；superseded/teardown 的报告策略
不变。下载原因只留在本地 cause，不进入 Worker 消息或可复制文本。

UI 的 presentation code 继续决定文案与恢复动作，独立 diagnosticCode 来自已审核的 Worker
诊断、领域错误码或既有 report projection。可复制诊断优先展示 diagnosticCode，避免把具体
错误压成 check-engine-failed；任意 thrown value 的自定义 code 不参与该投影。没有诊断信息的
历史 Worker 错误仍可读取，并由外层本地操作补充能够确认的阶段。
