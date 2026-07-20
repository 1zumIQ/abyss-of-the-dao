# Workshop 本地配置预览与依赖检查规格

> 状态：V1 测试阶段产品与架构边界已确认，尚未实施
>
> 日期：2026-07-20
>
> 决策记录：[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
>
> 上位平台：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> CardComponent：[`workshop-card-components.md`](./workshop-card-components.md)
>
> PackageRelease：[`workshop-dymod-format.md`](./workshop-dymod-format.md)

本文定义 Workshop 配置页如何在不上传角色卡正文、不创建云端配置的前提下，读取真实角色卡、匹配官方 `CardManifest`、预览临时调整，并在浏览器本地完成 DLC/MOD 依赖与冲突检查。本文是该能力的稳定事实源；现有服务端 `configurationId`、revision/CAS、配置列表和 Neon 用户配置不再代表目标架构。

## 1. 阶段边界

### 1.1 V1：浏览器文件输入与临时预览

V1 文件适配器用于本地开发、自动化测试和 Vercel Preview 验证；当前没有 Production 发布计划。这是阶段状态，不增加一套与现有 Workshop zone 开关平行的 Production runtime 协议。

V1 的完整流程是：

```text
用户选择完整角色卡 JSON
  -> 浏览器本地解析和验证
  -> 匹配 CardManifest 与 SourceBinding
  -> 从 Worldbook / Regex 规范名称识别已安装 PackageRelease
  -> 以真实当前状态建立临时方案
  -> 用户调整 CardComponent / DLC / MOD
  -> 浏览器本地求解依赖与冲突
  -> 在一个统一差异视图中预览和检查
```

V1 明确不做：

- SillyTavern 插件或实时读取 SillyTavern 运行状态。
- 安装、卸载、升级或修改 SillyTavern 内容。
- 保存到 Neon、Redis、Blob、服务端 session、浏览器 `localStorage`、IndexedDB 或其它持久介质。
- 创建 `configurationId`、revision、配置列表、配置详情或升级记录。
- 导出可再次导入的配置文件或 durable lockfile。
- 把临时方案应用回角色卡。

页面刷新、关闭或导航离开导致当前页面文档被销毁后，角色卡快照和全部调整必须丢失；再次进入必须重新选择角色卡 JSON。公开 Registry Index 的 HTTP 缓存不属于用户配置持久化，可以跨页面复用。

### 1.2 V2：SillyTavern 插件提供完整本地快照

V2 尚未实现。未来插件实现与 V1 文件适配器同一语义的版本化 `LocalSnapshotProvider`，在本地提供：

- 当前完整角色卡 JSON 与主世界书。
- 插件安装和统一管理的额外世界书。
- 当前角色实际生效的角色级、全局级和预设级 Regex，用于完整冲突检查。
- 插件安装的精确 DLC/MOD 与 PackageRelease 来源登记。

Mod 世界书词条安装在插件统一管理的额外世界书中。插件不得新增、改写或删除主世界书词条；对于已经安全匹配到 `CardManifest` 的主世界书条目，只能有限修改 `enabled`，用于用户明确选择的 DLC 开关或冲突处理。

Mod 自带 Regex 只安装到角色级作用域并由插件管理。其它已有的角色级、全局级和预设级 Regex 可以进入本地冲突检查，但插件不得修改或删除非插件受控 Regex。

未来真正应用方案时，插件只能针对生成预览的同一次本地快照执行受控写入；应用前必须重新验证快照身份和受控目标仍未变化，发现漂移就中止并要求重新预览。本条不把应用能力纳入 V1。

## 2. 隐私与信任边界

角色卡、主世界书、额外世界书和 Regex 均视为用户私有的不可信输入：

- V1 由当前浏览器文档读取；V2 由插件在本地读取。
- 原始 JSON、正文、名称、comment、`SourceBinding` 实际定位值和本地内容哈希不得进入任何 HTTP 请求。
- 原始内容不得进入 Neon、Redis、Blob、Runtime Cache、服务端 session、日志、错误上报、分析或遥测。
- 浏览器只把原始内容用于本地验证、真实内容预览、`SourceBinding` 匹配和差异计算。
- Workshop 不执行角色卡或包中的 Regex、MVU、HTML、JavaScript 或 CSS。预览必须使用安全纯文本或既有受限渲染边界。
- V1 配置预览匿名可用，不要求 Discord 登录。登录态只服务作者创作、审核和管理能力。

服务端只公开与所有用户相同的 signed RegistrySnapshot 及其不可变 Index、ReleaseDocument 和 artifact。V1 不提供配置写 API，也不提供接收最小归一化用户状态的运行时求解 API。

## 3. LocalSnapshot 与覆盖范围

`LocalSnapshot` 是当前页面内存中的完整原始输入加一份经过验证的只读投影。原始对象保留真实内容用于预览；依赖求解器只接收从中派生的稳定 ID、开关和覆盖能力，不读取正文。

快照必须声明覆盖范围：

- `partial`：V1 文件输入。能够看到角色卡内的主世界书与卡内 Regex，但无法证明 SillyTavern 中独立存储的额外世界书、全局 Regex 或预设 Regex 状态。
- `complete`：未来 V2 插件提供主世界书、插件受控额外世界书和全部实际生效 Regex 后的完整本地视图。

V1 的测试角色卡 JSON 约定已经内嵌本次检查涉及的全量 Worldbook 与 Regex；因此，只要 Registry 对已识别 PackageRelease 提供 ReleaseDocument，它声明的条目闭包就必须在文件中完整出现。`partial` 只表示 V1 不能证明真实 SillyTavern 外部运行环境中是否还存在额外世界书、全局 Regex 或预设 Regex，不能用来容忍测试文件内的 PackageRelease 条目缺失。withdrawn tombstone 不提供 ReleaseDocument 的特殊降级见 4.5 节；它直接不能形成有效方案。

V1 的外部作用域检查结果固定为 `unverified`。页面只能宣称“角色卡文件内可见范围未发现冲突”，不得显示不加限定的“无冲突”。V2 完整快照才能产生完整环境兼容结论。

快照解析遵守以下边界：

- 文件、插件消息和其它跨进程输入一律从 `unknown` 开始，以版本对应的 Zod Schema 解码。
- V1 角色卡是第三方 SillyTavern JSON，不要求它携带 Workshop `schemaVersion`；解析器保留原始对象，同时建立有界、可验证的当前投影。
- V2 `LocalSnapshotProvider` 自身必须使用版本化 Envelope；writer 只写当前版本，reader 显式迁移受支持历史版本，未知未来版本失败关闭。
- 输入必须有明确的字节、条目数、深度和字符串上限；超过任一上限时本地失败，不得通过上传服务端规避限制。精确预算在实现规格中锁定。

## 4. CardManifest、SourceBinding 与 PackageRelease 匹配

### 4.1 组件语义只在构建期定义

以下事实必须由官方评审并随 `build:data`/CardManifest 生成流程固定：

- `CardComponent.id`、展示语义与成员 `entryId`。
- 每个 core 版本的 `SourceBinding`。
- 默认开关、依赖、冲突与版本范围。
- `聚宝乾坤`、`桃花灼灼` 等组件的版本成员变化。

现场不得根据名称、正文、目录、数组位置或相似度创造新的内置组件，也不得为未知条目推断依赖、冲突或官方默认值。现场只匹配真实内容并报告降级状态。

### 4.2 CardManifest 识别

浏览器按以下顺序本地识别 Manifest：

1. 用角色卡 `data.name` 对 Registry Index 登记的正式名称和别名做精确匹配，结果为 `exact`。
2. 名称被用户修改时，比较候选 Manifest 的稳定 `SourceBinding` 覆盖率和版本特征组件；只有唯一候选达到已测试阈值时才返回 `inferred`。
3. `inferred` 必须由用户明确确认候选版本，之后才能启用官方默认值比较和 PackageRelease 兼容性求解。
4. 候选并列或证据不足时返回 `ambiguous`；没有候选时返回 `unmatched`。

内容哈希只能作为辅助证据，不能因为用户修改正文就改变版本归属。无法识别 Manifest 时，页面仍提供通用只读 JSON 预览和解析诊断，并继续针对名称协议已识别的精确 PackageRelease 运行 package-to-package 历史依赖与冲突诊断；所有指向 `daoyuan.core` 或其它 CardComponent 的边标记为 `core-unverified`。此时停用官方默认值比较、候选版本搜索、添加、升级和“修复依赖”，不能产生完整 closure 或最终有效 verdict。

### 4.3 条目匹配与降级

在已确定的 Manifest 内，条目匹配遵循：

- Worldbook 使用该版本 `SourceBinding` 的数字 ID 与原始 comment 作为稳定定位事实。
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

未来 LocalSnapshot adapter 可以从插件受控辅助世界书和 Regex 暴露同一名称协议，但名称是否授予插件写权限属于 V2 决策，不在 V1 中提前定义。

### 4.5 PackageRelease 条目闭包与内容差异

识别出 available package 下的 available 或 yanked PackageRelease 后，浏览器按需加载并验证其 ReleaseDocument，再检查测试角色卡中的完整条目闭包：

- ReleaseDocument 声明的每个 `entryId` 必须在输入中恰好出现一次，且 Worldbook/Character/Regex 类型一致。
- 缺失、重复、未知 `entryId`、错误类型或同一 package 同时出现不同 version/hash 标记都是明确矛盾，产生 blocking error；PackageRelease 身份仍保留用于诊断，不能被降级成普通未知内容。
- `enabled` / `disabled` 是受控配置状态，不属于正文篡改。
- 其它正文、作用域、注入位置或 Regex 设置与 ReleaseDocument 不同时标记 `modified-package-content`。它不改变 PackageRelease/entry 身份，不阻断依赖有效性，只产生 warning。
- 每个修改项提供“还原原版”，但该操作只把 ReleaseDocument 正文写入内存 `proposed`；原始 `actual` 和用户选择的 JSON 始终只读，不生成或导出新角色卡文件。

withdrawn package 是唯一的内容验证降级：Index tombstone 仍可用 package/version/artifact 身份和历史 dependencies/conflicts 识别精确已安装节点并执行包级诊断，但故意不提供 ReleaseDocument locator，因此 entryId membership、完整条目闭包、正文差异和“还原原版”统一显示 `unverified-withdrawn`。该节点本身已经阻止有效 verdict；这项降级不能让它或缺少闭包验证的方案变为有效，也不放宽正常/yanked release 的上述完整性要求。

## 5. 实际状态、官方默认与临时方案

打开预览后的三类状态必须分开：

- `actual`：刚读取的真实本地状态，是 V1 临时方案的唯一初始基线。
- `default`：精确 CardManifest 或 PackageRelease 声明的官方默认，只用于对照、显式恢复默认以及新加入包的初始状态。
- `proposed`：用户在当前页面内存中调整后的目标状态；初始时与 `actual` 完全一致。

页面不得在导入后自动把用户修改恢复为 `source.json` 或 ReleaseDocument 默认。对于已匹配的内置条目，用户修改过正文仍标记为 `modified` 并保留；对于已识别 PackageRelease，非开关内容修改按 4.5 节产生 warning。显式恢复默认或“还原原版”都只改变当前内存 `proposed`，不改写原始 JSON。

名称协议识别出的每个 DLC/MOD 都作为普通已选节点进入 `actual`，参与依赖、冲突和 core 兼容分析；V1 不推断它当初是用户主动安装还是传递安装。其当前精确版本是“优先保留的已安装版本”，不是用户 hard pin；只有用户显式选择一个 exact version 后才形成 hard pin。

导入阶段必须原样检查 `actual` 的全部精确版本，`proposed` 初始与其完全一致，resolver 不得为了得到有效结果自动升级、降级、启用、关闭、添加或删除任何节点。只有用户主动添加、删除、升级 DLC/MOD，或点击“修复依赖”后，才进入可改变版本的拟议求解；所有自动引入依赖和版本变化都必须进入统一差异视图。

用户明确删除 package 会在当前会话形成 hard exclusion：resolver 不得把它作为依赖偷偷加回。resolver 可以为其它已选包尝试不再依赖它的可用版本；无解时保留删除意图并列出依赖者，不自动级联删除。只有用户接受“修复依赖”给出的完整级联变化，或逐项手动调整，才更新 `proposed`。

首次加入 DLC/MOD 时使用被选 PackageRelease 的默认开关。组件或包总开关继续遵守既有重置语义：关闭使节点退出拟议依赖图并关闭其条目；重新开启按精确 Manifest/Release 默认值初始化。V1 的所有变化都只作用于 `proposed`。

## 6. Registry Index

### 6.1 一个逻辑快照，三类不可变内容对象

V1 采用类似 APT `Release + Packages + artifact` 的发布模型。一份 signed descriptor 描述一个逻辑 `RegistrySnapshot` 一致性代次并指向三类不可变内容对象；它不是一个把全部正文塞在一起的超大 JSON：

```text
RegistrySnapshot
├─ signed current descriptor
├─ registry-index.json (HTTP Brotli)
├─ release-documents/{exact PackageRelease}.json (HTTP Brotli)
└─ packages/{exact PackageRelease}/artifact.dymod
```

- `Registry Index` 是唯一的全量求解与公开目录摘要索引。
- `ReleaseDocument` 是一个精确 `PackageRelease` 的完整、非二进制、不可变内容文档，进入拟议精确闭包后按需读取。
- `.dymod` 是未来实际安装使用的独立签名归档；V1 预览不得自动下载它。

`RegistrySnapshot` 是预先物化的一等发布物，不在请求路径中临时拼装。CardManifest 支持集合变化、PackageRelease 正式发布、PackageRelease yank/restore 以及 package withdraw/restore 都会触发新的确定性生成。发布器从当前正式 Git/Neon 事实构建并验证全部对象，写入不可覆盖位置并重新读取核对后，才原子切换 `current`；任何失败都继续公开上一份有效快照。

V1 每次公开目录 mutation 对应一个新 generation，不做时间窗口批处理。单写者队列或数据库 CAS 必须串行化并发发布：下一次发布从当前 generation 构建，旧任务不能覆盖新指针。一个 PackageRelease 只有在其 ReleaseDocument、artifact、Index 投影全部写入并验证，且 `current` 切换成功后才算公开可见。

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

签名复用 Workshop Production/Preview 相互隔离的平台发布 keyring 和公开 key registry，但使用独立 domain separation context `daoyuan.workshop.registry-snapshot`，不得复用 `.dymod` 的 protected-message context。Index 再通过哈希传递绑定每个 ReleaseDocument；`.dymod` 仍独立验证自己的 manifest 签名与归档闭包。

身份字段只有以下含义：

- `generation`：当前 trust domain 内单调递增的 RegistrySnapshot 发布序号，来自 PostgreSQL sequence，并以正十进制字符串编码，避免 JavaScript number 精度问题；允许有空洞。
- `indexSha256`：规范未压缩 Index bytes 的内容身份。重新签发新的 `expiresAt` 可以产生新 generation 而保持相同 hash。
- `schemaVersion`：只选择解释和迁移规则。
- `ETag`：只用于 HTTP 表示重新验证，不是领域身份或安全身份。

当前预览固定 `trustDomain + generation + indexSha256`。V1 校验签名、过期时间和会话内一致性，但浏览器不持久化“见过的最大 generation”，因此不得宣称具备完整 TUF rollback/freeze protection。未来会安装或应用内容的 V2 插件必须持久化每个 trust domain 已接受的最大 generation，或通过新的仓库安全 ADR 采用等价方案。

### 6.3 Registry Index wire 内容

Registry Index 是 Git `CardManifest` 与 Neon 正式 PackageRelease 的确定性公开投影，不是第三套领域事实源，也不是当前内部 `TrustedCatalogSnapshot` 的公开 wire 别名。

```text
RegistryIndex
├─ schemaVersion
├─ CardManifests
│  └─ aliases + SourceBinding + CardComponent/entry definitions + defaults
└─ Packages
   └─ packageId + type + availability + lightweight presentation
      └─ releases
         └─ version + availability + dependencies + conflicts + core facts
            + artifact identity + ReleaseDocument identity/relative locator
```

- CardManifest 保留本地真实内容匹配所需的完整 aliases、SourceBinding、内置组件/条目定义和官方默认。
- 可用 package 的 `available` release 投影只保存求解事实、轻量展示字段，以及 ReleaseDocument/artifact 的规范相对 pathname、SHA-256、byte length 和 media type。
- `yanked` release 保留历史展示、全部求解事实、artifact identity 以及只读 ReleaseDocument identity/locator，但不提供可发现的 artifact 安装 locator，也不能进入候选搜索。
- PackageRelease 的完整 entries、`defaultEnabled`、ordering、Worldbook/Character/Regex 正文、README/CSS 正文、图片二进制、`.dymod` 文件表、authoring snapshot、草稿与审核字段不进入 Index。
- public 列表、搜索、筛选、作者页、版本历史与详情页首屏摘要，以及对应 Server Component，都读取同一份物化 Index。不得另建一个请求时查询 Neon 的公开目录 read model；Neon 继续服务创作、审核、审计和发布事实。

版本求解只读取 Index；得到精确 closure 后才读取对应 ReleaseDocument。这样详情页与索引共享同一一致性代次，同时避免为列表和求解下载全部正文。

### 6.4 ReleaseDocument

每个精确 PackageRelease 恰好对应一个完整、压缩、可缓存的 ReleaseDocument。它是严格版本化、RFC 8785 规范化并由 Index 哈希绑定的不可变 JSON，包含：

- package/version/artifact 身份、标题、摘要、README 与内容检查需要的规范化 CSS 文本。
- 全部规范化 Worldbook、Character 和 Regex 正文，以及 `defaultEnabled` 与显式 ordering。
- dependencies、conflicts 和 core 关系的冗余副本，用于与 Index 交叉核对。
- 图片等外部 asset/blob 的相对 URL、SHA-256、byte length 和 media type 元数据。
- ReleaseDocument 自身的 `schemaVersion` 与 package/version 身份；其内容 hash/length 由 Index 绑定。

它不包含图片二进制、`.dymod` ZIP bytes、authoring snapshot、草稿来源 binding、submission/review 信息、编译 HTML 或其它可执行输出。详情页标题和摘要不需要加载 ReleaseDocument；展开完整内容、把包加入拟议方案或执行内容检查时才加载。一个 release 使用一个文档，避免逐条 N+1，并保持版本内容原子一致。

客户端先核对 hash 与 byte length，再从 `unknown` 通过对应严格 Zod Schema 解码，并核对 package/version/artifact 与 Index 冗余关系完全一致。任何不一致都阻断受影响闭包；不能把部分字段当作可信结果。

### 6.5 CDN、缓存和离线降级

- `current.json` 使用 strong ETag；每个新页面会话必须条件重新验证。它只指向已经完整发布并验证的对象。
- hash-addressed Index 使用 `Cache-Control: public, max-age=31536000, immutable`。ReleaseDocument 与 artifact 同样使用不可覆盖路径和长期公共缓存。
- 签名描述符固定一个当前环境的 canonical `contentBaseUrl`。Index 只携带同源规范相对 pathname，不接受作者提供的任意完整 URL；客户端以 descriptor base 解析并在读取后核对 hash/length/media type。
- 现有 `packages/{packageRecordId}/releases/{version}/...` 路径可以保留；同一路径永不复用或覆盖，因此不要求把 hash 再写入 pathname。hash 仍是内容验证权威。
- 新 generation 随正式发布动态产生，但每一代物理对象都是静态不可变的。CDN 暂时返回旧的、仍在有效期内的完整签名 generation 是允许的；当前会话不得静默切换。

若 `current.json` 重新验证失败，可以继续使用缓存的上一次 snapshot/index，但前提是 trust domain、签名、schema、hash 均有效且未过期，并明确提示“正在使用 generation X”。过期、未知 key/schema、签名或 hash 失败时，必须停用新的 package 选择与依赖求解；不依赖官方 Manifest 的通用本地角色卡只读预览仍可工作。禁止退回运行时服务端 resolver 或直接查询 Neon。

### 6.6 Package availability、Release yank 与 tombstone

V1 使用两个不同范围的状态：

- package：`available | withdrawn`。现有 package 级管理员软删除/恢复投影为该状态。
- PackageRelease：`available | yanked`。release yank/restore 只改变该精确版本的候选资格，不重写不可变 release 内容或 artifact。

候选和公开读取遵守：

- 只有 `available` package 下的 `available` release 能进入新版本搜索、用户 exact pin 或新的有效求解结果。
- 本地名称识别出的 `yanked` release 仍是 `actual` 中的精确历史安装状态，继续参与依赖、冲突和 core 诊断，但本次求解不能继续选择它；有效 `proposed` 必须升级或降级到同 package 的其它 `available` release。
- `yanked` release 保留在版本历史和精确详情中并显示撤回提示。Index 保留完整历史求解事实和只读 ReleaseDocument locator，以便验证本地内容；artifact 安装 locator 从公开发现中移除，既有可见性受控下载/redirect 入口也不再产生安装跳转。已知不可变对象 URL 或 cache 仍可能访问。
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
| proposed 精确 PackageRelease closure | 64 |
| 当前检查所需 ReleaseDocument 累计已验证 bytes | 32 MiB |
| closure 内 entries 总数 | 4,096 |

不在当前 closure 的 ReleaseDocument 可以从应用内存释放，公共 HTTP cache 不受影响；图片独立惰性读取，不计入 32 MiB。超过 profile 返回 `CLIENT_PROFILE_LIMIT_EXCEEDED`，表示本客户端无法完成检查，而不是依赖冲突。发布门禁使用同一 profile，任何最小可行 closure 必然超限的 release 不得发布。

## 7. 浏览器本地依赖求解

### 7.1 两阶段 solve、hydrate 与 check

浏览器针对固定 Registry Index 运行本地检查与求解；服务端不接收求解输入，也不返回用户专属结果。服务端只在正式发布门禁和 RegistrySnapshot 构建中针对公共目录运行同语义验证，不在用户打开或调整配置页时现场求解。

导入阶段先固定所有已识别 PackageRelease 精确版本并检查真实 `actual`，不运行会改变选择的版本搜索。只有用户添加、删除、升级或触发“修复依赖”后，才执行下面的拟议求解流程：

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

算法实现必须优先采用现有或成熟维护、可在 browser Worker 中运行、能满足确定性与解释需求的 PubGrub/约束求解依赖，不得直接手写新的通用 SAT/CDCL/PubGrub 内核。当前 workspace 已有 `semver` 和 `@dagrejs/graphlib`：前者继续负责范围解析与比较，后者继续负责最终图、循环和拓扑排序；二者都不是版本求解器，当前依赖集中也尚无 PubGrub/SAT 包。

实施前必须完成候选库的维护状态、许可证、供应链、bundle size、Worker 兼容性、确定性、取消能力和失败解释审计。选定的新依赖只能登记在根 `pnpm` catalog，并只由 `apps/workshop` 声明；Workshop 只编写 Registry Index 到求解库的薄领域 adapter、候选偏好和原因展示。若没有符合约束的成熟实现，必须暂停在实现设计检查点并新增 ADR，不得悄悄退回自研通用求解器。

不把“最多 100,000 次 candidate decision”写成协议正确性边界。实现应记录 decisions、propagations、learned incompatibilities、耗时与 peak memory，并通过代表性/对抗性基准确定 operational watchdog。用户取消、Worker 终止或资源耗尽统一返回 `resolution-incomplete`，绝不能冒充 `invalid/unsatisfiable`。

### 7.3 页面级 Worker 边界

每个配置页只有一个长生命周期 `ConfigurationPreviewWorker`，拥有已验证并解码的 Registry Index、按需 ReleaseDocument、本地原始 `LocalSnapshot`、`actual` 和 `proposed`。主线程只负责文件选择、受限公共 CDN 下载和把有界 view model 投影到 React；不得在主线程复制整份正文状态。

- 原始本地 bytes 只从文件选择器传给 Worker。网络 adapter 只接受 descriptor/Index 已认证的公共 locator，不能接收或序列化本地正文。
- Worker 负责本地 Zod 解码、hash、CardManifest/SourceBinding 匹配、求解 adapter、内容检查和 diff；它不调用业务 API，也没有服务端求解 fallback。
- UI 默认只接收汇总、稳定 ID、状态和有界摘要；用户展开一行时才请求对应正文 view model。
- 页面销毁时 terminate Worker，清除全部用户快照与临时方案。
- 纯 resolver 与 Worker adapter 分层。V1 代码保留在 `apps/workshop`；未来 V2 插件成为第二个真实交付单元后再提取稳定共享 package。

## 8. 单一差异视图与检查结果

配置页只使用一个统一差异视图，不使用“当前／拟议”两个窗口、双栏面板或第二个 JSON 编辑入口。

每个组件或包在同一行内展示：

- 来源与匹配状态。
- 当前开关、拟议开关和变化类型。
- 新增、移除、保留或版本变化。
- 自动引入的依赖及原因。
- 冲突、用户修改、未匹配和覆盖范围诊断。
- 按需在该行下方展开的本地真实正文或 PackageRelease 正文差异。

调整、“修复依赖”和“还原原版”都只改变 `proposed`；原始 `LocalSnapshot` 与 `actual` 始终只读。求解或 ReleaseDocument 检查进行中显示 `checking`，不携带有效/无效结论。检查完成后的汇总 verdict 只有：

- `valid`：没有 blocking error 或 warning，且当前快照覆盖范围足以支持该结论。
- `valid-with-warnings`：依赖图有效，但存在内置或 PackageRelease 正文修改、V1 外部作用域 `unverified`、与本次调整无关的未匹配内容或软冲突提示。
- `invalid`：缺失硬依赖、核心不兼容、互斥、依赖环、PackageRelease 条目闭包缺失/重复/矛盾、`proposed` 仍保留 withdrawn package 或 yanked PackageRelease，或准备调整的组件无法唯一定位。withdrawn/yanked 节点可以按真实历史版本继续诊断，但不能成为有效方案。

`resolution-incomplete`、网络导致的“检查未完成”和 `CLIENT_PROFILE_LIMIT_EXCEEDED` 都是无结论状态，不得归入 `invalid`。用户可以继续调整或重试；在得到完整最终 verdict 前，不得显示绿色“有效”状态。

PackageRelease/CardManifest 正式声明且命中版本范围的 `conflicts` 属于 blocking error。根据真实本地内容发现但没有正式关系声明的潜在 Regex 重复、作用域重叠或其它启发式风险只能作为 soft-conflict warning；它不得现场创造组件关系、让 resolver 自动关闭内容或被表述为已经确认的互斥。

Warning 不阻止继续调整。Blocking error 不能被手动忽略为有效；用户必须修改方案或重新提供可识别快照。V1 `partial` 快照通常最多得到带有外部作用域提示的 `valid-with-warnings`，不能伪装成完整验证。

无法唯一识别 CardManifest 时，精确 PackageRelease 之间的历史依赖与冲突诊断继续运行，但 `core-unverified`、候选搜索停用和缺少完整 closure 共同形成无 verdict 状态；它不能被归入 `invalid` 或伪装为 `valid-with-warnings`。

## 9. 与现有实现的关系

当前代码中的以下能力属于被本规格取代的旧目标：

- 只提交 `data.name` 并由服务端生成默认配置。
- 服务端创建 UUIDv7 `configurationId`。
- Neon 持久化 root intent、last valid closure、revision、catalog hash 和用户配额。
- 私有配置列表、详情、patch/delete CAS 和服务端升级 plan/apply。
- 服务端基于用户请求运行 resolver。

后续实现应复用现有 `semver`、`@dagrejs/graphlib`、Manifest/PackageRelease codec、签名 keyring 和图校验能力；现有朴素 resolver 可以作为行为兼容 oracle，但其按字典序选择节点、逐候选复制 Map 和时间顺序递归回溯的外层算法已被本规格取代。RegistrySnapshot/Index/ReleaseDocument 的公开 codec、发布器、Worker adapter 和成熟求解依赖仍尚未实施。

公开目录、列表与详情页最终必须改读同一个已物化 RegistrySnapshot。现有从 Neon 动态生成公开详情或以运行时 `307` 下载 API 作为可见性权威的入口可以在迁移期保留兼容，但不能成为新客户端 locator 的权威；新 locator 只来自已签名 descriptor 与固定 Index。

删除或迁移旧配置表、已有记录与兼容 API 属于单独实施计划；本文不授权破坏性清理，也不表示代码已经完成迁移。
