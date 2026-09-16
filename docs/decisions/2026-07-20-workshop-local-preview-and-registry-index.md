# ADR：Workshop 使用本地临时预览、物化 RegistrySnapshot 与本地求解

> 状态：Accepted（V1 已实施）
>
> 日期：2026-07-20
>
> 实施完成：2026-07-21
>
> 稳定规范：[`../architecture/workshop-local-configuration-preview.md`](../architecture/workshop-local-configuration-preview.md)
>
> 求解器决策：[`2026-07-20-workshop-local-resolver-backend-checkpoint.md`](./2026-07-20-workshop-local-resolver-backend-checkpoint.md)
>
> 影响规范：[`../architecture/workshop-content-platform.md`](../architecture/workshop-content-platform.md)、[`../architecture/workshop-card-components.md`](../architecture/workshop-card-components.md)、[`../architecture/workshop-dymod-format.md`](../architecture/workshop-dymod-format.md)
>
> CardComponent lifecycle 修订（2026-08-23）：package presence 继续由 ledger 物理
> ownership 表达；普通可选 CardComponent 改为 current selection 中的逻辑 membership，关闭即
> 退出依赖闭包并全关成员。角色池 implementation group 仍只在受评审 peers 间替换。本文中把
> PackageRelease 与普通 CardComponent 一概视为不可摘除 `actual` 根的旧表述由本修订取代。
>
> 维护调度修订（2026-08-14）：本文的“Vercel Cron 每 15 分钟 + Production
> relay Preview”维护模型已被取代：周期先由
> [`2026-07-28-workshop-neon-scale-to-zero-maintenance-cadence.md`](./2026-07-28-workshop-neon-scale-to-zero-maintenance-cadence.md)
> 改为 8 小时、再由
> [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
> 确认为 `10 */2 * * *`；Cloudflare 线每环境独立 Cron Trigger、无 relay
> （见 [`2026-07-30-workshop-vinext-cloudflare.md`](./2026-07-30-workshop-vinext-cloudflare.md)）。
>
> Registry Queue 修订（2026-08-27）：上述 Cloudflare Cron 不再直接执行 Registry maintenance；
> 它只发送 `scheduled_reconciliation`。正常 metadata mutation 在事务提交后唤醒每环境唯一 Queue，
> CardManifest drift 由 active Cloudflare deployment hook 触发。内部 HTTP route、手工
> `registry:publish:*` CLI、Vercel Cron 与跨环境 relay 已删除，见
> [`2026-08-27-workshop-registry-metadata-queue.md`](./2026-08-27-workshop-registry-metadata-queue.md)。
>
> 部署状态修订（2026-08-14）：下文“仅用于 Vercel Preview、无 Production
> 计划”描述的是本 ADR 决策时的阶段状态。V1 文件适配器已随 Workshop
> Cloudflare Preview / Production 上线，Production 自 2026-08-03 起沿用同一
> 访问门禁和实现，不存在第二套运行时。

## Context

现有 Workshop 配置实现只接收角色卡 `data.name`，由服务端选择 `CardManifest` 默认值、运行 resolver，再创建带 UUIDv7、revision/CAS、配额和升级计划的 Neon 用户配置。该模型无法读取用户真实修改后的 Worldbook/Regex 内容，却把推导出的期望状态描述成实际 SillyTavern 配置；它也让配置页必须登录并引入用户配置存储生命周期。

新的产品要求是全量读取真实角色卡 JSON，在当前设备匹配 `CardManifest`、通过严格名称协议恢复已安装的精确 PackageRelease、对照官方默认、调整 DLC/MOD，并检查依赖、冲突和真实内容差异。角色卡、世界书和 Regex 可能包含私有内容；V1 不需要跨设备恢复、云端保存、导出或实际安装。本 ADR 决策时，V1 文件适配器只用于本地、自动化测试和 Vercel Preview 验证，尚无 Production 发布计划；当前部署状态以顶部 2026-08-14 修订为准。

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

拒绝。版本求解属于正确性关键能力。现有 `semver` 和 `@dagrejs/graphlib` 分别解决范围与最终图，但不是版本求解器；后续检查点已接受 Route A，以固定的 Rust `pubgrub 0.4.0` browser WASM kernel 承担通用算法，Workshop 只维护薄领域 adapter。该决定不允许静默扩张为自研通用求解器。

### 8. 把单一坏 Release 与整个 package 共用一种撤下状态

拒绝。只保留 package 级 `available | withdrawn` 时，本地已经安装的单一坏版本无法参与历史诊断，也不能升级或降级到同 package 的其它可用版本。V1 区分 package 级 `withdrawn` 与 PackageRelease 级 `yanked`；两者都保留历史事实，但候选资格和公开发现范围不同。

### 9. 用页面级 `RegistrySnapshotLease` 绑定 SSR 与浏览器 Worker

拒绝。服务端传递“已验证”的 descriptor 不能替代浏览器验签；同时把 SSR、Server Components 与 Worker 强行绑定到同一 generation，会扩大页面协议并让导航、缓存和失效边界变脆弱。公开列表和详情 SSR 可以独立读取当前 Registry；浏览器首次进入 Workshop 消费者界面后自行验签并固定一个 Index，水合后的列表、详情、预览与配置详情统一投影到这个浏览器版本。

不使用 generation URL 参数、Cookie、服务端 session、页面 Lease 或额外运行时 API 协调二者。

### 10. 从详情页把单个 package 通过 URL 交给配置页，或让每页维护独立候选集

拒绝。真实操作需要把当前已安装内容与从列表、详情等入口增加的两个、三个或更多 MOD/DLC 一起分析，而不是每选一个版本就离页，也不是维护一份与真实安装状态分离的“候选篮子”。这些入口共享同一个浏览器内存状态；添加、删除、锁定版本和修复依赖只改变同一个临时 `proposed`，不会跳转配置页，也不会产生安装或持久化效果。

### 11. 持久区分主动安装与传递依赖

拒绝。SillyTavern 的实际内容只能证明某个 PackageRelease 已安装，无法在重新读取后证明它最初是用户主动选择还是由依赖求解加入。所有已识别安装包必须作为同一种普通依赖节点；只允许在尚未应用的当前内存动作中临时记录“用户加入”或“求解器加入”，用于解释、撤销和清理本次会话自动加入且已无用的包。

### 12. 求解器自动启用或停用已有节点以消除冲突

对 PackageRelease 与单个 entry activation 仍然拒绝：求解器不得静默卸载 package，也不得替用户改动 package/entry 的运行开关。普通可选 CardComponent 是修订后的窄例外：它不是物理 package 根，而是按稳定 ID 逐个尝试保留的 soft preference；当用户显式 package 目标与之冲突时，完整解可以省略该组件，语义是可见且可撤销的“关闭组件”并全关成员。显式恢复/关闭组件分别形成 hard root/exclusion，角色池 implementation candidates 不使用该语义。

## Decision

### 1. 原始快照严格留在本地，V1 只有内存预览

V1 由用户选择完整角色卡 JSON；测试输入约定包含本次检查涉及的全量 Worldbook 与 Regex。未来 V2 由 SillyTavern 插件提供主世界书、插件受控额外世界书和实际生效 Regex 的版本化本地快照。V1 的 `partial` 只表示无法证明真实 SillyTavern 外部环境状态，不能用来容忍可取得 ReleaseDocument 的已识别 PackageRelease 条目闭包缺失；withdrawn tombstone 没有内容 locator，只能降级诊断且本身无法形成有效方案。

原始 JSON、正文、名称、comment、实际 SourceBinding 和本地内容哈希不得进入 HTTP、Neon、Redis、Blob、服务端缓存、日志或遥测。配置页匿名可用。`actual` 来自刚读取的本地状态，`proposed` 初始与其一致；官方默认只用于对照、显式重置和新包初值。

临时方案不写服务端或浏览器持久存储，不导出、不应用、不创建配置 ID。列表、package/release 详情、可展开的“预览”面板和配置详情共享一个当前标签页内存会话；内部导航保留它，刷新、关闭或离开 Workshop 消费者界面后全部丢失。V1 更换角色卡会立即清空此前所有调整、锁定、排除与撤销历史，再从新文件重建并检查。公开 RegistrySnapshot 对象可以使用普通 HTTP/CDN cache，因为它们不包含用户状态。

### 2. 组件语义构建期定义，现场只匹配与降级

CardComponent、成员、默认值、依赖、冲突和 SourceBinding 由官方评审并在 `build:data`/CardManifest 构建期固定。现场不得根据真实正文创造组件、依赖或冲突。

浏览器只按构建期登记的 CardManifest 正式名称或 alias 做精确匹配，再把真实条目标记为 `exact | modified | ambiguous | unmatched`。不使用正文、SourceBinding 覆盖率、近似名称或“唯一候选”推断 CardManifest。名称匹配失败进入 `unsupported-card`：通用本地只读 JSON 预览和可由固定 Index 证明的精确 PackageRelease 历史诊断仍工作，但官方默认比较、core/CardComponent 兼容求解和未来应用能力停用；这是 error-level 无 verdict，不等同于依赖方案 `invalid`。

PackageRelease 身份不是现场推断出的组件语义。V1 对 Worldbook/Character `comment` 与 Regex `scriptName` 只接受 `[DLC][title][x.y.z][packageId#artifactHashPrefix][entryId]` 或对应 `[MOD]` 形式；`title` 仅展示且不得包含方括号，V1 不定义转义形式。机器身份由 `packageId + exact version + artifactSha256` 承担，`entryId` 负责条目映射。任一合法标记经固定 Index 核对完整 release 身份后即可识别该精确已安装 Release；随后再用 ReleaseDocument 核对 entryId 和闭包，不做标题、正文或近似名称猜测。withdrawn tombstone 因没有 ReleaseDocument locator 而只保留 release 级历史诊断，条目映射显示 `unverified-withdrawn`。

CardManifest 正式名称或 alias 精确匹配失败时，名称协议已识别的 PackageRelease 仍按其真实精确版本执行 package-to-package 历史依赖与冲突诊断；core/CardComponent 边统一为 `core-unverified`。此模式不搜索候选、不添加/升级、不执行“修复依赖”，也不产生完整 closure 或最终有效 verdict。

### 3. 一个 RegistrySnapshot 代次，物理分为三层

一个逻辑一致性代次包含：

```text
RegistrySnapshot
├─ signed current descriptor
├─ one full registry-index.json (HTTP Brotli)
├─ one release-document.json (HTTP Brotli) per exact PackageRelease
└─ artifact.dymod per exact PackageRelease
```

Registry Index 是唯一的全量求解与公开目录摘要索引；ReleaseDocument 是精确 release 的完整非二进制内容；`.dymod` 是未来安装使用的独立签名归档。版本求解先完成，只有精确 closure 对应的 ReleaseDocument 才按需读取，V1 不为预览自动下载 artifact。Patch 1 取代 artifact 的 public locator/cache 边界，但不改变这里的逻辑快照、identity 或本地求解模型。

CardManifest 在 Index 中保留本地匹配需要的 aliases、SourceBinding、组件/条目定义和默认。PackageRelease 投影只保留求解事实、轻量展示信息，以及 ReleaseDocument/artifact 的 identity、hash、length 和 media type；ReleaseDocument 按 availability 携带相对 locator。当前 Index v1 的 artifact relative locator 保持 public 语义，Patch 1 Index v2 将其移除，客户端只以 `packageId + exact version` 构造 canonical Workshop 安装入口；yanked release 只保留只读 ReleaseDocument locator。完整 entries、默认值、ordering、正文、README/CSS、图片、authoring/review 字段不进入 Index。

每个 ReleaseDocument 原子包含该 release 的 package/artifact 身份、展示正文、全部规范化 Worldbook/Character/Regex、默认值、ordering、内容检查需要的文本、资源元数据，以及用于与 Index 交叉核对的依赖/冲突。它不包含图片 bytes、ZIP、草稿来源、审核字段、编译 HTML 或其它可执行输出。

### 4. RegistrySnapshot 预先物化，浏览器消费者会话统一固定版本

CardManifest 支持集合、正式 PackageRelease、PackageRelease yank/restore 或 package withdraw/restore 都会触发新 generation。发布器确定性构建、严格验证、写入并重新读取核对全部不可变对象，最后才通过单写者/CAS 原子切换 `current`；失败继续公开上一代。

V1 一个公开目录 mutation 对应一个 generation，不做时间窗口批处理。一个 PackageRelease 只有在 ReleaseDocument、artifact、Index 投影和 `current` 切换全部成功后才公开。

未发布 package 的硬删除只可清理由该 package 产生、仍可证明位于公开前的 `release_published` reservation：`pending | failed` request 及 `building | failed` snapshot。`running`、`ready` 与 CAS 不明确状态必须返回可重试的进行中结果，已 `succeeded` 或进入 `current | superseded` 的历史不得删除。每个 ReleaseDocument ledger 先以独立 `registry_release_document` BlobCleanup identity 持久交接：`planned` 以空 destination 交接预期身份并由 worker 探测崩溃窗口对象，`written | verified` 交接完整 URL/ETag；随后才能按 snapshot、ReleaseDocument object、request 的 FK 顺序清理 ledger。BlobCleanup batch writer 使用当前 V2 envelope，reader 显式迁移 V1，未知未来版本失败关闭；全局 Index 留给独立 GC。该兼容清理不授权删除任何旧配置记录。

公开列表、搜索、筛选、作者页、版本历史、详情首屏和 Server Component 都读取同一物化 Index，不另建请求时查询 Neon 的公开目录 read model。Neon 继续作为创作、审核、审计、发布状态和不可变 release 事实源；author/admin/review API 可以按权限直接读取 Neon。

公开 SSR 只保证其自身读取物化 RegistrySnapshot，不与浏览器会话强制共享 generation。浏览器首次进入 Workshop 消费者界面时自行读取 `current.json`、验签并固定精确 Index；水合后的目录卡片、公开 publisher/作者页、package/release 详情、交互按钮、“预览”面板和配置详情都由这一版本重新投影并共享同一临时状态。SSR 可先显示另一代完整公共内容，但不能继续作为水合后交互的事实源。authoring、review 与 admin 工作台不加入该消费者会话。

会话不追踪 `current.json`，也不在后台换代。Workshop 内部导航沿用固定 Index；完整刷新创建新会话并重新读取当前 Registry。公开 SSR 与浏览器刚接管时可能短暂来自不同代次，但页面不得长期并列展示两套版本事实。

### 5. 使用签名描述符固定信任域、代次与内容

稳定入口 `/workshop-static/registry/v1/current.json` 返回小型 signed RegistrySnapshot descriptor，并指向 `/workshop-static/registry/v1/indexes/{indexSha256}.json`。后者可用 HTTP Brotli 传输，hash 始终针对 RFC 8785 canonical uncompressed Index bytes。

描述符至少签名覆盖 `schemaVersion + trustDomain + generation + createdAt + expiresAt + contentBaseUrl + indexPath + indexSha256 + indexByteLength`，其中 hash 与 length 都描述 canonical uncompressed Index bytes。签名复用 Production/Preview 隔离的 Workshop Ed25519 平台 keyring，但使用独立 context `daoyuan.workshop.registry-snapshot`，不得复用 `.dymod` context。

浏览器允许信任的 Production/Preview RegistrySnapshot 公钥集合必须随 Workshop 应用构建产物内置；运行时下载的 public-key registry 不能扩张这个信任根。轮换采用先部署同时包含旧、新公钥的应用，再切换 signer 的方式；用于验证仍可能有效 descriptor 的历史公钥只追加、不原地替换。

`generation` 是每个 trust domain 内 PostgreSQL sequence 产生的单调正十进制字符串；允许空洞。`indexSha256` 是内容身份；`schemaVersion` 只决定解释；ETag 只做 HTTP 验证。当前浏览器消费者会话固定 `trustDomain + generation + indexSha256`，会话内不静默漂移。

V1 descriptor 固定有效期为 7 天并由浏览器每会话重新验证。Production Deployment 上的 Vercel Cron 每 15 分钟调用同一个幂等维护入口；入口只在 descriptor 剩余有效期不超过 24 小时时轻量续签，所以没有目录变化时通常约每 6 天产生新的 generation、时间戳和签名，并复用相同 `indexSha256`，不重建 ReleaseDocument 或 artifact，也不增加运行时签名 API。Production 请求还通过固定内部 relay 同时维护稳定 Preview；Preview Deployment 自身不承担 Cron。浏览器不持久化最大 generation，因此不宣称完整 TUF rollback/freeze protection。未来 V2 插件安装/应用前必须持久化最大已接受 generation，或经新 ADR 采用等价方案。

ReleasePublication Workflow 直接完成正式 release 对应的 Registry mutation；其它公开 metadata mutation 进入持久化队列，并由相同维护入口排空。CardManifest 变化、首次初始化和续签也复用该入口。根命令 `pnpm workshop:registry:publish:cloudflare:preview` 只调用 Cloudflare Preview，`pnpm workshop:registry:publish:vercel:production` 调用 Vercel Production 并由服务端同时 relay Preview；本地 `development` 与 Preview 共用同一 Neon/R2，因此没有第三个 dev 发布命令。两个命令都是 Provider/target 显式外部写操作，只触发幂等决策而不提供 `force`。缺失的 `current.json` 表示该 trust domain 尚未初始化；合法的空目录也必须先发布一份 signed RegistrySnapshot。

### 6. CDN locator、缓存与 last-known-good

descriptor 固定当前环境唯一 canonical `contentBaseUrl`。Index 只携带受控相对 pathname、SHA-256、byte length 和 media type，不接受任意完整 URL。已存在的 `packageRecordId + version` 不可覆盖路径可以继续使用；hash 仍是验证权威。

`current.json` 使用 strong ETag 并在每个新的浏览器消费者会话条件重新验证；
hash-addressed Index 和 ReleaseDocument 使用长期
`public, max-age=31536000, immutable`。当前 V1 public artifact 在 Patch 1
切换前沿用相同公共缓存；Patch 1 private `.dymod` 改由 `private, no-store`
能力 Envelope 与 300 秒签名 URL 交付，不属于 public cache contract。新
generation 逻辑上动态产生，但每代 bytes 物理静态不可变。CDN 暂时返回旧而
完整、签名有效、未过期的一代是允许的。

浏览器为每个 trust domain 使用专门的公共 Cache Storage，最多保留一个已验证 descriptor+Index 作为 last-known-good；替换时先完整写入新不可变对象，再原子切换小型指针。该缓存绝不保存角色卡、`LocalSnapshot`、`actual`、`proposed`、本地内容 hash、差异或任何用户派生状态。ReleaseDocument 只使用普通 HTTP cache，不进入这份 last-known-good 状态。

重新验证失败时，可以使用缓存的 last-known-good snapshot/index，但每个会话都必须重新验证 domain、signature、schema、hash 与 expiry，并以“暂时无法检查更新，正在使用上次成功读取的内容”等面向用户的文案提示。过期、未知 key/schema、坏签名或坏 hash 时停用 package 选择与依赖求解；通用本地角色卡只读预览继续工作。界面不展示 generation、hash 或内部快照术语，也不得 fallback 到服务端 resolver 或 Neon 公开查询。

### 7. Package withdrawal、Release yank 与公开 tombstone

V1 保留 package 级 `available | withdrawn`，并增加 PackageRelease 级 `available | yanked`。只有 available package 下的 available release 可以进入新候选、用户 pin 或新的有效闭包。

`yanked` release 仍在版本历史和精确详情中展示撤回状态；Index 保留它的完整历史求解事实、artifact identity 与只读 ReleaseDocument locator，使浏览器能够识别和检查本地历史安装。它不再暴露 artifact 安装 locator，既有可见性受控下载入口也不再签发能力，并且不参与版本搜索；当前 V1 历史 public URL/cache 无法追溯撤回，Patch 1 下 yank 前已经签发且尚未过期的 300 秒 URL 仍可能访问。有效方案必须升级或降级到同 package 的其它 available release。

`withdrawn` package 的全部 release 一起退出候选，并从目录、搜索、作者页、详情和 locator 发现消失，精确详情为 `404`。Index 只保留 `packageId`、versions、artifact hash、依赖/冲突与 core 兼容事实的最小 tombstone；本地历史安装可以参与诊断，但不能进入新的有效结果。

yank 与 withdrawal 都不销毁历史记录和 bytes，也不是访问控制。草稿、submission、未发布 package 完全不进入公开 Index。

### 8. 一个浏览器会话执行两阶段检查并展示同一安装状态

Workshop 消费者 client layout 拥有一个 `WorkshopPreviewSession` 和一个按需启动的 `WorkshopPreviewWorker`，供目录卡片、package/release 详情、“预览”面板与配置详情共享。Worker 持有浏览器自行验签并固定的 Index、按需 ReleaseDocument、原始 `LocalSnapshot`、`actual` 与 `proposed`。主线程负责文件选择、只允许认证公共 locator 的 CDN I/O 和有界 React view model；原始私有内容不进入任何网络 API。会话不使用服务端 session、Cookie、URL generation 或页面 Lease 传递 Registry 身份。

名称协议识别出的每个 PackageRelease 都作为同一种普通已安装节点进入 `actual` 并参与依赖与冲突分析；导入后不保留“主动安装”或“传递依赖”身份。其精确版本是优先保留的 installed preference，只有用户显式选择 exact version 才形成 hard pin。导入阶段只检查真实 exact `actual`，绝不自动升级、降级、添加、删除、启用或关闭。withdrawn package 或 yanked release 保持真实版本用于诊断，但不能产生有效 verdict，也不会在导入时被静默替换。

用户添加、删除、升级或点击“修复依赖”的动作本身即授权本地求解，不再增加“接受完整修复”的第四状态。成功结果原子替换当前内存 `proposed`，所有直接和传递变化先完整呈现在差异预览中，并提供整次动作撤销；不得逐项静默应用。无解时保留用户的直接意图并展示最小冲突集，不提交任何部分求解结果。

当前未应用会话可临时记录某节点由本次用户动作还是求解器加入，仅用于原因解释、整次撤销和清理。repair 可以添加缺失传递依赖、改变未 pin 的 package 版本，并移除仅由本次会话求解器自动加入、尚未真实安装且现已无用的 package；它不得删除或停用任何 `actual` package、覆盖 hard pin 或撤销 hard exclusion。普通可选 CardComponent 作为 soft preference 与 hard package 目标冲突时可以从结果省略，但必须在统一差异中显示逻辑关闭；其它必须卸载 package 才可满足的冲突仍只解释并等待用户显式动作。

available package 下识别出的 available/yanked ReleaseDocument 条目必须在 V1 测试 JSON 中完整、唯一且类型一致；缺失、重复、未知 entryId 或同 package 多个 Release 标记为 blocking error。合法 marker 的 `packageId + version` 不存在于当前固定 Index 时返回 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 无 verdict，提示它可能属于较新 generation，当前会话不换代；用户需刷新并重新选择文件。已知 `packageId + version` 但 16 位 artifact hash prefix 不匹配时返回 blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`；marker 的 title 差异不影响机器身份。

非开关正文变化保留 PackageRelease 身份并产生 warning，不阻断依赖有效性。“还原原版”只把 ReleaseDocument 控制的正文、scope、injection 与 Regex 设置恢复到默认，保留当前 `proposed.enabled`；“重置开关默认值”是单独动作。单项和整包还原都只改变内存 `proposed`、在差异视图逐项展示，不写入或导出角色卡。withdrawn package 没有 ReleaseDocument locator，只执行 tombstone 支持的包级历史诊断并把条目/正文能力标为 `unverified-withdrawn`；它已经不能产生有效 verdict，不得借此降级为可接受方案。

用户删除 package 形成 hard exclusion，resolver 不得把它作为传递依赖重新加入，也不得静默级联删除其它已选包。它可以尝试其它未 pin 版本；无解时保留删除意图并解释依赖者。

如果求解需要一个仍在 membership 中但条目运行停用的 PackageRelease 或 CardComponent，运行停用不影响依赖满足；resolver 不读取单个 entry activation。未选中的普通 CardComponent 只能从当前 Manifest 中物理可寻址的 candidate 加入，用户显式恢复时形成 hard root。Package owner 开关继续是直接运行状态，普通 CardComponent owner 开关则是 resolver-backed membership 动作；resolver 不得自动卸载其它已有 package。

目录每个 package 卡片提供 split `+`：直接点击按 latest 偏好加入但不锁定，求解器可以选择其它兼容版本；下拉只列当前 Index 中最新三个 `available` exact release，选择后形成 hard pin。package 详情在浏览固定 `available` release 时只显示针对该 exact release 的普通 `+` 或“切换到 vX.Y.Z”，执行后 hard-pin；同版本已存在时改为“已安装”或“已选择”，不再重复显示版本下拉。`yanked` release 只有撤回与历史状态，没有新增、切换或锁定入口。版本锁定、取消锁定和移除可在“预览”图节点详情、配置详情及相应 package/release 详情中明确执行；目录卡片的 `+` 不承担移除。

可展开的“预览”面板直接展示 `actual + proposed` 的完整合并依赖图，而不是 package 集合。每个 `packageId` 或已识别 CardComponent（包括 `daoyuan.core`）只有一个可视节点；package 节点同时携带当前与拟议的精确 PackageRelease，换版不复制节点。共享依赖通过多条入边自然表达，不额外打标签。节点与边区分已安装、保留、新增、更换版本、package 卸载、component 关闭和条目停用等状态；仍在 membership 中的运行停用节点保留并参与求解，已关闭普通组件退出拟议闭包但保留 before 差异。图的布局是确定性只读布局，允许平移、缩放、聚焦和选择，不允许拖拽节点或编辑依赖边，并提供键盘访问及不只依赖颜色的状态区分。配置页是这一状态和图的展开详情，不建立第二份状态。

没有本地且成功匹配 CardManifest 的角色卡快照时，面板仍可对共享状态给出 package-to-package 依赖与冲突检查，并以面向用户的提示说明还需选择角色卡才能完成 core/CardComponent 检查；用户可在同一面板本地选择文件，正文仍不出浏览器。V1 首次选择角色卡会与此前加入的 package 合并；更换角色卡则清空当前调整并从新快照重建。

流程固定为 `Index solve -> exact closure -> fetch/verify ReleaseDocuments -> hydrate defaults/order/bodies -> diff/content checks -> final verdict`。求解成功只是中间状态，不能直接显示有效。网络、hash、schema、identity 或交叉核对失败产生“检查未完成”或阻断受影响闭包，不能伪造依赖冲突；不受影响的本地预览继续工作。

同一视图在节点或条目详情中展示原始值与拟议值的差异，不创建当前/拟议双窗口或双面板。无解时保留上一份完整图，只叠加本次直接动作与求解器已经证明的最小冲突关系；不得展示部分候选 closure 或看似可用的半成品图。“尝试修复”直接在面板中运行，成功后更新同一图并支持整次撤销。进行中显示 `checking` 且无 verdict；完整结论仍为 `valid | valid-with-warnings | invalid`。`unsupported-card`、`PACKAGE_RELEASE_NOT_IN_SNAPSHOT`、`snapshot-expired`、取消、资源耗尽、网络未完成和客户端 profile 超限都是无结论状态，不得冒充 `invalid`。

每个异步动作带 `sessionRevision + actionId`；角色卡更换、撤销或后续动作后到达的旧 Worker 结果必须丢弃，不能覆盖较新的 `proposed`。浏览器固定 snapshot 到期后不静默续签或换代：进行中结果失效，添加、升级、调整与 repair 停用，既有公共内容、本地预览和差异只读保留；完整刷新并重新选择角色卡后才建立新会话。

### 9. 采用成熟约束求解依赖，不自研通用内核

求解语义采用 PubGrub 风格的 constraint propagation、incompatibility learning 和 non-chronological backjumping，并结合候选预裁剪、range 交集、unit propagation、最少剩余候选优先和稳定 tie-breaker。候选先排除 withdrawn package、yanked release 与用户 hard exclusion；其余偏好为用户 exact pin、V1 名称识别或未来 V2 登记的当前安装版本、SemVer 降序。版本选定后才构建最终图并检查循环、core 可达性和加载顺序。

这是确定性的 first-solution policy，不做全局最小变更优化，也不宣称结果“最优”。hard pin、hard exclusion 与未经用户删除的 `actual` package presence 是硬约束；其它候选先尝试当前精确版本，再按 SemVer 降序，MRV 相同时按完整 `packageId` 升序。界面只使用“需要处理”“将更换版本”等面向用户的文案，不展示 hard pin、actual/proposed、generation 或求解器内部术语。

求解后端采用后续 Accepted Route A：`apps/workshop/solver` 固定 Rust `1.92.0`、`pubgrub = 0.4.0`、`wasm-bindgen = 0.2.126` 和完整 `Cargo.lock`；已生成的 browser artifact 提交到 `apps/workshop/generated/resolver`，普通 Next/Vercel build 不安装 Rust。TypeScript 以 strict Zod 与 `semver` 把固定 Index 编译为有界离散候选，WASM 只执行 PubGrub 求解；`@dagrejs/graphlib` 继续处理最终已选图。上游 MPL-2.0 源码不被 vendor 或修改，升级必须重新完成依赖审计、差分/property tests、真实 Worker 与 production build 验证。

不规定任意“100,000 candidate decisions”正确性上限。实现记录稳定 counters、耗时和单调 WebAssembly memory 的最终 byte length，并用迭代、deadline、取消与 Worker 生命周期执行 operational watchdog。取消、资源不足、Worker 失效或 malformed output 返回 `resolution-incomplete`，绝不能表述为无解。

### 10. V1 固定资源预算

Registry Index hard cap 为：规范未压缩 16 MiB、发布 Brotli 4 MiB、10,000 packages、10,000 PackageReleases、每 package 256 releases、100,000 条 dependency+conflict 边、64 CardManifests。发布端和客户端都执行；超过任一项拒绝整代，禁止截断。达到 75% 时告警并启动下一版索引 ADR。

单个 ReleaseDocument 规范未压缩最多 12 MiB；一次 proposed exact closure 最多 768 个 PackageRelease、累计验证 ReleaseDocument 最多 64 MiB、entries 最多 10,240。闭包的两个维度直接取自 `WORKSHOP_TAVERN_PROTOCOL_LIMITS`（`packages` / `entries`），与酒馆宿主协议同额，因此可预览的安装一定可写入：宿主把安装集合、应用计划的 source/target、已选组件与计划的逻辑条目闭包都封在同一组数字上。2026-09-17 的调整把两者一起提高（256/4,096 → 768/10,240），读取端只放宽上限。图片独立惰性读取，不计入该累计值。超限返回 `CLIENT_PROFILE_LIMIT_EXCEEDED`，携带具体预算维度与实测/上限数值，不是依赖冲突；视图模型预算（图节点、边、关系声明、差异条目等）由该闭包与本地快照条目上限推导，不再各自
持有魔数；纯展示类上限（诊断解释、明细条数）只截断并计省略数，不构成检查失败。达到 75% 时客户端记录水位埋点。发布门禁尚未按同一 client profile 校验：未实现的门禁需要真实安装规模分布，属于独立决策（见 `docs/compose/spec/workshop-preview-client-profile-alignment.md` 的 S3），当前只有预览侧执行这些上限。

V1 本地角色卡 JSON hard cap 为：UTF-8 文件 16 MiB、JSON 最大深度 32、Worldbook 与 Regex 条目合计 4,096、JSON 总节点 200,000、任一字符串 4 MiB。浏览器在进入领域匹配前执行有界解码；超过任一项拒绝整个输入，不截断、不做部分检查，也不回退为上传服务端。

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
- 列表、详情、预览和配置详情共享一个浏览器消费者会话、一份固定 Index 与一份安装状态；公开 SSR 仍不需要页面 Lease。
- 交互式求解即时、可离线复用，不产生用户专属请求。
- 用户可以从目录卡片和 release 详情连续增加多个 MOD/DLC，并在一个依赖图中查看当前安装与拟议变化；版本选择没有安装或保存副作用。
- 重新读取后不再伪造“主动/传递安装”来源；所有已安装包使用同一种可证明的节点语义。
- 正式目录变化仍能通过原子发布快速生效，而每代对象可以获得高命中 CDN cache。
- 求解器的正确性关键内核优先由成熟依赖承担，Daoyuan 只维护较小的领域 adapter。
- 服务端不再承担配置 CRUD、配额、CAS、升级 plan/apply 或运行时用户求解。

代价与约束：

- 发布流程必须生成、签名、验证并原子切换 RegistrySnapshot；公开页面也要迁移到该 read model。
- 浏览器必须下载和验证完整 Index，并按 closure 下载 ReleaseDocument；Worker 和资源预算成为可测试协议。
- 公开 SSR 与浏览器接管时可能短暂来自不同 generation；客户端必须及时统一投影到自己的固定 Index，产品不展示内部 generation，也不允许会话内静默换代。
- V1 测试文件必须完整包含 Registry 可提供 ReleaseDocument 的已识别 PackageRelease 条目闭包；withdrawn tombstone 只能包级诊断且不能有效。文件仍无法证明外部世界书和全局/预设 Regex 环境，完整环境结论必须降级。
- 新 generation 不会在已打开会话中自动出现；离线缓存可能是旧但一致的一代。
- package withdrawal 与 release yank 必须在持久化、Index、公开详情和 resolver 候选中保持两个清晰范围。
- Workshop 增加独占的 Rust/WASM build source boundary 和 MPL-2.0 依赖审计责任；生成物可复现门禁、false UNSAT 回归与差分/property tests 是升级前提。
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
- 通过页面级 `RegistrySnapshotLease`、URL generation、Cookie 或服务端 session 强制配置预览与 SSR 共用 generation。
- 从详情页点击一个 package 后立即跳转配置页，或把 package/version 作为未核验求解状态写入 URL。
- 目录、详情、预览面板和配置页分别维护候选集、Registry 版本或 Worker，或把临时状态建模成与真实已安装内容分离的 package 篮子。
- 把已安装 package 持久分类为主动安装与传递依赖，或在再次读取时猜测这种来源。
- 添加或 repair 自动启用、停用或删除任何真实已安装节点。
- 通过 SourceBinding 覆盖率、近似名称或唯一候选现场推断 CardManifest。
- repair 可以自动删除/停用导入包，或需要用户再进入一个“接受完整修复”状态才更新临时 `proposed`。

当前交付路径已经建立 RegistrySnapshot publication/read model、自动维护入口和 Preview/Production 显式发布命令，并停止旧配置运行时与配置写入口；数据库历史 schema 或记录仍可能存在。当前下载 redirect 只承担 Patch 1 迁移前兼容职责，新客户端的目录/identity 只信任 signed descriptor 与 Index，Patch 1 下载能力 wire 则由其专项 ADR 单独取代。V1 不再写配置不等于可以删除既有配置：任何物理清理必须另行设计、审计并获得明确授权。本 ADR 对命令和运行边界的记录不授权实际执行发布、部署或自动删除数据。
