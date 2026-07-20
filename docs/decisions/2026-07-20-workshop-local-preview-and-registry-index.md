# ADR：Workshop 使用本地临时预览、物化 RegistrySnapshot 与本地求解

> 状态：Accepted（尚未实施）
>
> 日期：2026-07-20
>
> 稳定规范：[`../architecture/workshop-local-configuration-preview.md`](../architecture/workshop-local-configuration-preview.md)
>
> 影响规范：[`../architecture/workshop-content-platform.md`](../architecture/workshop-content-platform.md)、[`../architecture/workshop-card-components.md`](../architecture/workshop-card-components.md)、[`../architecture/workshop-dymod-format.md`](../architecture/workshop-dymod-format.md)

## Context

现有 Workshop 配置实现只接收角色卡 `data.name`，由服务端选择 `CardManifest` 默认值、运行 resolver，再创建带 UUIDv7、revision/CAS、配额和升级计划的 Neon 用户配置。该模型无法读取用户真实修改后的 Worldbook/Regex 内容，却把推导出的期望状态描述成实际 SillyTavern 配置；它也让配置页必须登录并引入用户配置存储生命周期。

新的产品要求是全量读取真实角色卡 JSON，在当前设备匹配 `CardManifest`、通过严格名称协议恢复已安装的精确 PackageRelease、对照官方默认、调整 DLC/MOD，并检查依赖、冲突和真实内容差异。角色卡、世界书和 Regex 可能包含私有内容；V1 不需要跨设备恢复、云端保存、导出或实际安装。V1 文件适配器用于本地、自动化测试和 Vercel Preview 验证，当前没有 Production 发布计划。

依赖求解所需的 CardManifest、PackageRelease 版本、依赖、冲突和发布物身份都是公开目录事实。服务端在用户交互时没有额外秘密或求解权威。另一方面，PackageRelease 会持续由用户上传和审核发布，因此“完整索引”在逻辑上会变化，但每一个公开代次可以而且应当是预先生成、签名、不可变、可由 CDN 缓存的静态快照。

现有内部 `TrustedCatalogSnapshot` 可以作为迁移时的领域输入和测试 oracle，但它混合内部记录并包含不适合公开 wire 的字段；它不是本 ADR 定义的 `RegistrySnapshot` 或 Registry Index schema。

## Considered options

### 1. 继续保存服务端用户配置

拒绝。它不能反映真实本地正文，扩大隐私、鉴权、配额、迁移和删除范围，也不符合 V1“刷新即丢失”的目标。

### 2. 把完整角色卡临时 POST 到服务端但不落库

拒绝。即使不写 Neon，正文仍会穿过 HTTP、函数内存、代理、日志和遥测边界，且服务端没有必须读取正文的能力。

### 3. 浏览器只发送最小归一化状态，由服务端无状态求解

拒绝并取代访谈早期的暂定结论。公开目录可以在客户端完整验证；运行时求解 API 只增加往返、请求日志和目录代次一致性问题。

### 4. 请求时从 Git 与 Neon 动态拼装全量 Index

拒绝。它把数据库可用性、慢查询、并发发布和部分失败引入公开读取路径，也很难保证列表、详情与求解看到同一目录代次。Index 必须是正式发布流程预先物化的结果。

### 5. 把所有 PackageRelease 完整正文放进一个全量 Index

拒绝。求解与列表只需要很小的关系摘要；把全部条目、README/CSS 和顺序放进 Index 会让每次目录变化和每个新会话承担无关正文成本。采用一个逻辑快照、Index 与 ReleaseDocument 分层的模型。

### 6. V1 直接使用 npm/Cargo 式逐包 sparse registry

暂不采用。当前受审核目录可以在固定预算内用一个全量 Index 完成即时本地求解，协议更简单。规模达到预算 75% 时启动新的 sparse/sharded ADR；V1 不并行维护第二套协议。

### 7. 手写新的通用回溯、SAT/CDCL 或 PubGrub 求解内核

拒绝。版本求解属于正确性关键能力。现有 `semver` 和 `@dagrejs/graphlib` 分别解决范围与最终图，但不是版本求解器；实施时应审计并优先采用成熟维护、browser Worker 兼容的 PubGrub/约束求解库，只保留薄领域 adapter。没有合适依赖时必须回到 ADR 检查点，不能静默扩张为自研通用求解器。

### 8. 把单一坏 Release 与整个 package 共用一种撤下状态

拒绝。只保留 package 级 `available | withdrawn` 时，本地已经安装的单一坏版本无法参与历史诊断，也不能升级或降级到同 package 的其它可用版本。V1 区分 package 级 `withdrawn` 与 PackageRelease 级 `yanked`；两者都保留历史事实，但候选资格和公开发现范围不同。

## Decision

### 1. 原始快照严格留在本地，V1 只有内存预览

V1 由用户选择完整角色卡 JSON；测试输入约定包含本次检查涉及的全量 Worldbook 与 Regex。未来 V2 由 SillyTavern 插件提供主世界书、插件受控额外世界书和实际生效 Regex 的版本化本地快照。V1 的 `partial` 只表示无法证明真实 SillyTavern 外部环境状态，不能用来容忍可取得 ReleaseDocument 的已识别 PackageRelease 条目闭包缺失；withdrawn tombstone 没有内容 locator，只能降级诊断且本身无法形成有效方案。

原始 JSON、正文、名称、comment、实际 SourceBinding 和本地内容哈希不得进入 HTTP、Neon、Redis、Blob、服务端缓存、日志或遥测。配置页匿名可用。`actual` 来自刚读取的本地状态，`proposed` 初始与其一致；官方默认只用于对照、显式重置和新包初值。

临时方案不写服务端或浏览器持久存储，不导出、不应用、不创建配置 ID。刷新或关闭后全部丢失。公开 RegistrySnapshot 对象可以使用普通 HTTP/CDN cache，因为它们不包含用户状态。

### 2. 组件语义构建期定义，现场只匹配与降级

CardComponent、成员、默认值、依赖、冲突和 SourceBinding 由官方评审并在 `build:data`/CardManifest 构建期固定。现场不得根据真实正文创造组件、依赖或冲突。

浏览器识别精确或唯一推断的 CardManifest，再把真实条目标记为 `exact | modified | ambiguous | unmatched`。单项失败只降级相关能力；未匹配数据原样保留并提示。无法唯一识别 Manifest 时，通用本地只读预览仍工作，但官方默认比较、PackageRelease 兼容求解和未来应用能力停用。

PackageRelease 身份不是现场推断出的组件语义。V1 对 Worldbook/Character `comment` 与 Regex `scriptName` 只接受 `[DLC][title][x.y.z][packageId#artifactHashPrefix][entryId]` 或对应 `[MOD]` 形式；`title` 仅展示且不得包含方括号，V1 不定义转义形式。机器身份由 `packageId + exact version + artifactSha256` 承担，`entryId` 负责条目映射。任一合法标记经固定 Index 核对完整 release 身份后即可识别该精确已安装 Release；随后再用 ReleaseDocument 核对 entryId 和闭包，不做标题、正文或近似名称猜测。withdrawn tombstone 因没有 ReleaseDocument locator 而只保留 release 级历史诊断，条目映射显示 `unverified-withdrawn`。

无法唯一识别 CardManifest 时，名称协议已识别的 PackageRelease 仍按其真实精确版本执行 package-to-package 历史依赖与冲突诊断；core/CardComponent 边统一为 `core-unverified`。此模式不搜索候选、不添加/升级、不执行“修复依赖”，也不产生完整 closure 或最终有效 verdict。

### 3. 一个 RegistrySnapshot 代次，物理分为三层

一个逻辑一致性代次包含：

```text
RegistrySnapshot
├─ signed current descriptor
├─ one full registry-index.json (HTTP Brotli)
├─ one release-document.json (HTTP Brotli) per exact PackageRelease
└─ artifact.dymod per exact PackageRelease
```

Registry Index 是唯一的全量求解与公开目录摘要索引；ReleaseDocument 是精确 release 的完整非二进制内容；`.dymod` 是未来安装使用的独立签名归档。版本求解先完成，只有精确 closure 对应的 ReleaseDocument 才按需读取，V1 不为预览自动下载 artifact。

CardManifest 在 Index 中保留本地匹配需要的 aliases、SourceBinding、组件/条目定义和默认。PackageRelease 投影只保留求解事实、轻量展示信息，以及 ReleaseDocument/artifact 的 identity、hash、length、media type 和按 availability 允许公开发现的相对 locator；yanked release 只保留只读 ReleaseDocument locator，不暴露 artifact 安装 locator。完整 entries、默认值、ordering、正文、README/CSS、图片、authoring/review 字段不进入 Index。

每个 ReleaseDocument 原子包含该 release 的 package/artifact 身份、展示正文、全部规范化 Worldbook/Character/Regex、默认值、ordering、内容检查需要的文本、资源元数据，以及用于与 Index 交叉核对的依赖/冲突。它不包含图片 bytes、ZIP、草稿来源、审核字段、编译 HTML 或其它可执行输出。

### 4. RegistrySnapshot 预先物化，所有公开读取共享它

CardManifest 支持集合、正式 PackageRelease、PackageRelease yank/restore 或 package withdraw/restore 都会触发新 generation。发布器确定性构建、严格验证、写入并重新读取核对全部不可变对象，最后才通过单写者/CAS 原子切换 `current`；失败继续公开上一代。

V1 一个公开目录 mutation 对应一个 generation，不做时间窗口批处理。一个 PackageRelease 只有在 ReleaseDocument、artifact、Index 投影和 `current` 切换全部成功后才公开。

公开列表、搜索、筛选、作者页、版本历史、详情首屏和 Server Component 都读取同一物化 Index，不另建请求时查询 Neon 的公开目录 read model。Neon 继续作为创作、审核、审计、发布状态和不可变 release 事实源；author/admin/review API 可以按权限直接读取 Neon。

### 5. 使用签名描述符固定信任域、代次与内容

稳定入口 `/workshop-static/registry/v1/current.json` 返回小型 signed RegistrySnapshot descriptor，并指向 `/workshop-static/registry/v1/indexes/{indexSha256}.json`。后者可用 HTTP Brotli 传输，hash 始终针对 RFC 8785 canonical uncompressed Index bytes。

描述符至少签名覆盖 `schemaVersion + trustDomain + generation + createdAt + expiresAt + contentBaseUrl + indexPath + indexSha256 + indexByteLength`，其中 hash 与 length 都描述 canonical uncompressed Index bytes。签名复用 Production/Preview 隔离的 Workshop Ed25519 平台 keyring 与 public key registry，但使用独立 context `daoyuan.workshop.registry-snapshot`，不得复用 `.dymod` context。

`generation` 是每个 trust domain 内 PostgreSQL sequence 产生的单调正十进制字符串；允许空洞。`indexSha256` 是内容身份；`schemaVersion` 只决定解释；ETag 只做 HTTP 验证。当前页面固定 `trustDomain + generation + indexSha256`，会话内不静默漂移。

V1 descriptor 有 expiry 并每会话重新验证，但浏览器不持久化最大 generation，因此不宣称完整 TUF rollback/freeze protection。未来 V2 插件安装/应用前必须持久化最大已接受 generation，或经新 ADR 采用等价方案。

### 6. CDN locator、缓存与 last-known-good

descriptor 固定当前环境唯一 canonical `contentBaseUrl`。Index 只携带受控相对 pathname、SHA-256、byte length 和 media type，不接受任意完整 URL。已存在的 `packageRecordId + version` 不可覆盖路径可以继续使用；hash 仍是验证权威。

`current.json` 使用 strong ETag 并在每个新页面会话条件重新验证；hash-addressed Index、ReleaseDocument 和 artifact 使用长期 `public, max-age=31536000, immutable`。新 generation 逻辑上动态产生，但每代 bytes 物理静态不可变。CDN 暂时返回旧而完整、签名有效、未过期的一代是允许的。

重新验证失败时，可以使用缓存的 last-known-good snapshot/index，但必须验证 domain、signature、schema、hash 与 expiry，并提示“正在使用 generation X”。过期、未知 key/schema、坏签名或坏 hash 时停用 package 选择与依赖求解；通用本地角色卡只读预览继续工作。不得 fallback 到服务端 resolver 或 Neon 公开查询。

### 7. Package withdrawal、Release yank 与公开 tombstone

V1 保留 package 级 `available | withdrawn`，并增加 PackageRelease 级 `available | yanked`。只有 available package 下的 available release 可以进入新候选、用户 pin 或新的有效闭包。

`yanked` release 仍在版本历史和精确详情中展示撤回状态；Index 保留它的完整历史求解事实、artifact identity 与只读 ReleaseDocument locator，使浏览器能够识别和检查本地历史安装。它不再暴露 artifact 安装 locator，既有可见性受控下载/redirect 入口也不再产生安装跳转，并且不参与版本搜索；有效方案必须升级或降级到同 package 的其它 available release。

`withdrawn` package 的全部 release 一起退出候选，并从目录、搜索、作者页、详情和 locator 发现消失，精确详情为 `404`。Index 只保留 `packageId`、versions、artifact hash、依赖/冲突与 core 兼容事实的最小 tombstone；本地历史安装可以参与诊断，但不能进入新的有效结果。

yank 与 withdrawal 都不销毁历史记录和 bytes，也不是访问控制。草稿、submission、未发布 package 完全不进入公开 Index。

### 8. 浏览器使用单一 Worker 执行两阶段检查

每页一个 `ConfigurationPreviewWorker` 持有解码后的 Index、按需 ReleaseDocument、原始 LocalSnapshot、`actual` 与 `proposed`。主线程负责文件选择、只允许认证公共 locator 的 CDN I/O 和有界 React view model；原始私有内容不进入任何网络 API。

名称协议识别出的每个 PackageRelease 都作为普通已选节点进入 `actual` 并参与依赖与冲突分析；V1 不推断其主动/传递安装来源。其精确版本是优先保留的 installed preference，只有用户显式选择 exact version 才形成 hard pin。导入阶段只检查真实 exact `actual`，绝不自动升级、降级、添加、删除、启用或关闭；只有用户添加、删除、升级或点击“修复依赖”后，版本求解才可以改变 `proposed`。withdrawn package 或 yanked release 保持真实版本用于诊断，但不能产生有效 verdict，也不会在导入时被静默替换。

available package 下识别出的 available/yanked ReleaseDocument 条目必须在 V1 测试 JSON 中完整、唯一且类型一致；缺失、重复、未知 entryId 或同 package 多个 Release 标记为 blocking error。非开关正文变化保留 PackageRelease 身份并产生 warning，不阻断依赖有效性；“还原原版”只改变内存 `proposed`，不写入或导出角色卡。withdrawn package 没有 ReleaseDocument locator，只执行 tombstone 支持的包级历史诊断并把条目/正文能力标为 `unverified-withdrawn`；它已经不能产生有效 verdict，不得借此降级为可接受方案。

用户删除 package 形成 hard exclusion，resolver 不得把它作为传递依赖重新加入，也不得静默级联删除其它已选包。它可以尝试其它版本；无解时保留删除意图并解释依赖者，“修复依赖”产生的级联变化必须先完整进入统一差异视图并由用户接受。

流程固定为 `Index solve -> exact closure -> fetch/verify ReleaseDocuments -> hydrate defaults/order/bodies -> diff/content checks -> final verdict`。求解成功只是中间状态，不能直接显示有效。网络、hash、schema、identity 或交叉核对失败产生“检查未完成”或阻断受影响闭包，不能伪造依赖冲突；不受影响的本地预览继续工作。

页面只使用一个统一差异视图，不创建当前/拟议双窗口或双面板。进行中显示 `checking` 且无 verdict；完整结论仍为 `valid | valid-with-warnings | invalid`。取消、资源耗尽、网络未完成和客户端 profile 超限都是无结论状态，不得冒充 `invalid`。

### 9. 采用成熟约束求解依赖，不自研通用内核

求解语义采用 PubGrub 风格的 constraint propagation、incompatibility learning 和 non-chronological backjumping，并结合候选预裁剪、range 交集、unit propagation、最少剩余候选优先和稳定 tie-breaker。候选先排除 withdrawn package、yanked release 与用户 hard exclusion；其余偏好为用户 exact pin、V1 名称识别或未来 V2 登记的当前安装版本、SemVer 降序。版本选定后才构建最终图并检查循环、core 可达性和加载顺序。

实施必须先审计成熟维护、browser Worker 兼容的 PubGrub/约束求解包；选定依赖登记到根 `pnpm` catalog，仅由 `apps/workshop` 声明。Workshop 只维护领域翻译、偏好和原因展示。`semver` 继续处理 range，`@dagrejs/graphlib` 继续处理最终图；现有朴素递归 resolver 只作为兼容 oracle，其外层算法被本 ADR 取代。

不规定任意“100,000 candidate decisions”正确性上限。实现记录 decision、propagation、learned incompatibility、耗时和 peak memory，并用基准确定 operational watchdog。取消或资源不足返回 `resolution-incomplete`，绝不能表述为无解。

### 10. V1 固定资源预算

Registry Index hard cap 为：规范未压缩 16 MiB、发布 Brotli 4 MiB、10,000 packages、10,000 PackageReleases、每 package 256 releases、100,000 条 dependency+conflict 边、64 CardManifests。发布端和客户端都执行；超过任一项拒绝整代，禁止截断。达到 75% 时告警并启动下一版索引 ADR。

单个 ReleaseDocument 规范未压缩最多 12 MiB；一次 proposed exact closure 最多 64 个 PackageRelease、累计验证 ReleaseDocument 最多 32 MiB、entries 最多 4,096。图片独立惰性读取，不计入该累计值。超限返回 `CLIENT_PROFILE_LIMIT_EXCEEDED`，不是依赖冲突。发布门禁使用同一 client profile，不能发布最小可行 closure 必然超限的 release。

### 11. V2 插件写入边界

插件管理的 Mod 世界书进入插件统一拥有的额外世界书。插件不得新增、改写或删除主世界书条目，只能切换安全匹配条目的 `enabled`。Mod Regex 安装到角色级并由插件管理；其它 Regex 只读。

未来应用必须针对生成预览的同一次本地快照重新校验并受控写入；发现快照漂移时中止。V1 不实现应用。

## Existing package-manager precedents

- Debian 仓库用签名 Release 元数据绑定 Packages 索引，让客户端本地缓存目录、按需获取 artifact：<https://wiki.debian.org/DebianRepository/Format>。
- APT 3 solver 采用更完整的回溯、传播和 reason graph，说明成熟包管理求解不能退化为逐节点贪心：<https://magenta.jak-linux.org/bin/solver3.pdf>。
- PubGrub 规范展示 constraint propagation、derived incompatibility 和 backjumping 的可解释版本求解模型：<https://dart.googlesource.com/pub.git/%2B/f27dcfdb/doc/solver.md>。
- npm registry API 展示目录元数据与精确 package artifact 分离：<https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md>。
- Cargo registry/sparse index 展示按包索引与 HTTP cache，可作为单文件预算耗尽后的迁移参考：<https://doc.rust-lang.org/cargo/reference/registry-index.html>。
- TUF metadata 说明 timestamp/snapshot/targets 的新鲜度与一致快照边界；本 ADR 明确不把 V1 浏览器校验宣传为完整 TUF：<https://theupdateframework.io/docs/metadata/>。

## Consequences

正向结果：

- 私有角色卡正文从根本上不跨设备信任边界。
- 列表、详情、求解和内容文档共享一个可验证的一致性代次，不会出现 DB 页面与旧 Index 的 split brain。
- 交互式求解即时、可离线复用，不产生用户专属请求。
- 正式目录变化仍能通过原子发布快速生效，而每代对象可以获得高命中 CDN cache。
- 求解器的正确性关键内核优先由成熟依赖承担，Daoyuan 只维护较小的领域 adapter。
- 服务端不再承担配置 CRUD、配额、CAS、升级 plan/apply 或运行时用户求解。

代价与约束：

- 发布流程必须生成、签名、验证并原子切换 RegistrySnapshot；公开页面也要迁移到该 read model。
- 浏览器必须下载和验证完整 Index，并按 closure 下载 ReleaseDocument；Worker 和资源预算成为可测试协议。
- V1 测试文件必须完整包含 Registry 可提供 ReleaseDocument 的已识别 PackageRelease 条目闭包；withdrawn tombstone 只能包级诊断且不能有效。文件仍无法证明外部世界书和全局/预设 Regex 环境，完整环境结论必须降级。
- 新 generation 不会在已打开会话中自动出现；离线缓存可能是旧但一致的一代。
- package withdrawal 与 release yank 必须在持久化、Index、公开详情和 resolver 候选中保持两个清晰范围。
- 若找不到合适的 browser-compatible 求解库，实施必须暂停并重新决策，不能以赶进度为由自研通用内核。
- 未来目录超过单文件预算，或 V2 需要强防回滚与 durable install lock 时，需要新的 ADR/schema。

## Migration

本 ADR 取代现有架构中的以下目标：

- 只提交 `data.name`、由服务端解析版本和默认配置。
- Neon 保存用户配置、exact closure、revision 与配置配额。
- 服务端 resolver 响应和升级 plan/apply 是配置页权威结果。
- 请求时从 Neon 生成公开目录/详情，或把运行时下载 redirect API 作为新 locator 权威。
- Registry Index 内嵌每个 release 的条目默认、ordering 与正文。
- Workshop 自己实现朴素跨候选版本回溯。
- V1 把本地角色卡中的 DLC/MOD 一律当作无来源未知内容，或在导入时自动把 installed version 改成 resolver 偏好的其它版本。
- 只有 package 级 withdrawal、无法撤回单一坏 Release 的 availability 模型。

当前代码与数据库仍可能包含这些能力。后续迁移必须盘点现有数据和 API 使用方，先建立 RegistrySnapshot publication 与读路径，再停止旧配置写入并安全退役入口。已有下载 redirect 可以迁移期兼容，但新客户端只信任 signed descriptor 与 Index locator。本 ADR 不授权自动删除数据、发布或部署。
