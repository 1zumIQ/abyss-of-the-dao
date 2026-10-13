# Workshop 创意工坊内容平台架构

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的 pre-launch rebaseline 是历史实施记录；现行数据库与 wire 演进遵循 [`schema-evolution.md`](./schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：V1 平台与本地配置预览已实施；创作器架构已确认
>
> 日期：2026-07-20
>
> 最近更新：2026-09-15
>
> 适用范围：Workshop、共享登录会话、DaoYuan 角色卡组件、本地配置预览、DLC/MOD 创作、版本与依赖解析、审核、Blob 资源、`.dymod` 发布物
>
> 仓库与 Multi-Zone 的现行事实源：[`project-structure.md`](./project-structure.md)
>
> MOD 创作器专项：[`workshop-authoring-editor.md`](./workshop-authoring-editor.md)
>
> 认证与嵌入鉴权：[`discord-auth-spec.md`](./discord-auth-spec.md)
>
> 认证编排 ADR：[`2026-07-23-capability-driven-auth-flow.md`](../decisions/2026-07-23-capability-driven-auth-flow.md)
>
> 本地配置预览专项：[`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)
>
> 本地预览 ADR：[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)

本文记录 Workshop 第一阶段已经确认的架构，锁定领域、数据与安全边界；各专项的实施状态以本文末尾和对应专项文档为准。后续实现必须以本文及配套专项文档为事实源；出现新的产品边界时应先补充设计决策，不得在实现中静默补全。

## 1. 产品目标

Workshop 是 DaoYuan 角色卡生态的创意工坊平台，而不是通用 SillyTavern 本地管理器。

第一阶段目标：

1. 把 DaoYuan 角色卡内置的 Worldbook、Regex、Character、MVU 等内容投影为可识别激活、可独立控制运行状态、可参与依赖解析的受控组件。
2. 为官方 DLC 与社区 MOD 建立统一、可版本化、可审核、可签名的内容模型。
3. 提供人性化的 Web 创作器。作者通过表单填写 Worldbook 字段、词条、Regex 设置、注入深度、角色资料与文本资源，并直接上传图片二进制；作者不手写最终 manifest。
4. 使用 SemVer 解析对 `daoyuan.core` 和其它节点的依赖范围、冲突与确定性加载顺序。
5. 复用 Wiki 签发的 Discord 登录 Cookie；Wiki 点赞继续独立使用会话身份，Workshop 单独维护只影响 Workshop 的发布、审核和管理权限。
6. 为管理员提供逐版本审核、package 级可恢复 withdrawal、PackageRelease 级可恢复 yank、Workshop 发布者限制与审计能力。
7. 允许普通用户在浏览器本地读取完整角色卡 JSON，以真实当前状态为基线，匹配官方 `CardManifest`，并通过公开包索引在本地预览 DLC/MOD 调整、依赖和冲突；角色卡正文不离开当前设备。

## 2. 第一阶段非目标

第一阶段明确不包含：

- 真实 SillyTavern 插件。
- 在用户本地安装、卸载或升级 `.dymod`。
- 自动连接或读取 SillyTavern 运行状态；V1 只允许用户明确选择一个本地角色卡 JSON 文件。
- 把角色卡、世界书或 Regex 正文上传给 Workshop 服务端。
- 保存云端配置、跨设备同步、配置列表、命名预设或当前方案切换。
- 把临时方案写入浏览器持久存储、导出为配置文件或应用到 SillyTavern。
- 修改 DaoYuan 原始角色卡中既有条目的名称。
- 在 Workshop 页面或服务端执行 MOD 的 Regex、HTML、JavaScript、CSS 或 MVU 内容。
- 允许发布物引用任意第三方图片 URL。
- 可选依赖、peer dependency、recommend、provide 或 replace 等扩展依赖语义。
- MOD 共同维护者、所有权转移、组织发布者或 Workshop fork 功能。

第一阶段在当前 Workshop 消费者标签页内存中保留一次本地快照、共享临时方案和结构化 resolver/检查结果；目录、package/release 详情、预览与配置详情之间的内部导航沿用该状态，刷新、关闭或离开消费者界面后全部丢失。服务端只向所有用户发布相同的 signed RegistrySnapshot（完整 Index 与按 release 的 ReleaseDocument），不创建或保存用户配置，也不提供运行时求解 API。正式 `.dymod` 已按 Patch 1 走 private 交付：canonical Workshop 入口以 `200` 能力 Envelope 签发短期 exact-object 读取能力，浏览器再以无 Cookie/Auth/DPoP headers 的独立请求读取 private 对象；pre-launch public artifact bytes 已在环境 rebaseline 中清理，当前 Registry 不保留 public artifact locator。未来 V2 插件读取完整 SillyTavern 状态并受控应用方案，但不属于 V1。

## 3. 核心术语

### 3.1 共享 DaoYuan 登录会话

Wiki 与 Workshop 共用 Wiki 签发的 Discord 登录 Cookie，但不共用 PostgreSQL 权限状态。当前 Workshop runtime 仍是 primary-only；目标 Cookie source、嵌入 fallback 与风险矩阵只维护在 [`discord-auth-spec.md`](./discord-auth-spec.md)：

- Wiki 从加密会话取得 Discord subject，用现有 HMAC 与 Redis 处理点赞身份和额度。
- Wiki 点赞不查询 Workshop PostgreSQL，也不受 Workshop 用户、角色或处罚状态影响。
- Workshop 从共享 Cookie 验证 Discord principal，再在自己的 PostgreSQL 中查找发布者资料、包所有权和 RBAC。
- Discord OAuth、callback 和 Cookie lifecycle 仍由 Wiki 路由拥有；OAuth 成功不依赖 Workshop PostgreSQL。
- 只有纯弹窗外观进入 `@daoyuan/ui/account-settings-dialog`；Wiki 与 Workshop 通过目标 `@daoyuan/auth/browser` facade 复用无 React 的 policy、coordinator、类型化失败、穷尽 presenter 与协议客户端。两个 package 不互相依赖；presenter 统一产生精确文案和语义恢复动作，各 app wrapper 只提供会话 DTO、surface、受约束 `returnTo` 和动作，并选择 toast、Dialog 或页内呈现位置，不能改写或折叠认证错误。
- Workshop 登录按钮在同一主域名 origin 内调用共享 browser facade，再由 facade 调用 Wiki 拥有的认证入口；不硬导航或重新加载当前 Workshop document，原 iframe、页内内存状态与顶层 Cookie 分区保持不变。认证完成后必须重新权威读取共享会话，再执行 profile/RBAC；共享 client 不读取或缓存 `WorkshopActor`，认证成功不等于拥有创作、审核、发布或管理员权限。
- 同一请求若同时携带不同账户的有效 primary/embed Cookie，primary 固定胜出；不创建账户冲突状态或双 profile 查询。显式 adoption 只把当前可见 embed 分区同步为 primary，普通 Workshop 读取不写 Cookie，也不触碰其它 Tavern 分区。

### 3.2 `CardManifest`

某个 `daoyuan.core` 版本随角色卡实际交付的内置组件清单。它来自官方、版本控制的数据，不是 Workshop 下载或安装的包。

### 3.3 `CardComponent`

角色卡内置的可解析节点：

```text
daoyuan.core                 # 必选、不可停用
daoyuan.<官方组件名称>       # 门派等内置扩展，可停用
daoyuan.regex.<namespace...> # 正则注入与 MVU 状态栏等，可停用
```

`CardManifest` 中所有 `CardComponent` 是当前 core 的可用组件目录。完整物理 locator 只证明组件可寻址；普通可选组件的逻辑 membership 由 Installation Ledger 同条目内已发布的 strict v1 component-selection sidecar 表达，当前 writer/reader 均支持 v1。停用普通组件会把它从依赖闭包摘除并停用全部成员，激活则重新选入并套用 Manifest 默认；物理内置条目不删除。角色池 Legacy/Workshop implementation candidates 是窄例外，只在受评审 peers 之间替换 carrier。成员条目仍可独立启停，条目开关不改变 owner membership；与第三方 MOD 的依赖和冲突严格描述 owner 选择关系。

### 3.4 `WorkshopPackage`

由 Workshop 独立创作和分发的原子内容包，类型只有：

- `dlc`：DaoYuan 官方或管理员维护。
- `mod`：社区作者维护，每个版本都需要管理员审核。

`.dymod` 是 `WorkshopPackage` 的发布物，不是 `CardComponent` 的交付形式。

### 3.5 `AuthoringDraft`

作者在 Workshop 编辑器中维护的可变草稿。草稿由结构化字段、文本内容和 Blob 图片引用组成，不要求作者生成 manifest 或 ZIP。

### 3.6 `PackageRelease`

某个 DLC/MOD 的不可变 SemVer 版本。版本、审核、依赖、回滚、签名和下载都以完整 release 为单位。

### 3.7 `ManagedEntry` 与 `SourceBinding`

`ManagedEntry` 是 Workshop 条目的稳定身份概念；具体 schema 使用 `WorldbookEntry`、`CharacterEntry` 与 `RegexEntry`。普通 Worldbook 与 Character 共用 `displayName + worldbook + ordered images` 实体主体，其中 `worldbook` 与 Regex 正文直接采用 DaoYuan `source.json` 当前使用的 SillyTavern 字段结构，不建立平行的 Workshop 正文 DTO；两种 Worldbook 实体的 discriminant 只决定 Character 是否参与随机角色池。`SourceBinding` 把内置条目映射到某个 `daoyuan.core` 版本中的真实 SillyTavern 条目。内置条目直接列在 `CardComponent` 的具体数组中，DLC/MOD 条目直接列在 `WorkshopPackage` 的具体数组中，不建立通用 `contentOwner`。

Workshop `entryId` 与 SillyTavern 条目自身的 `id` 是不同层次：DLC/MOD Worldbook 数字 `id` 只在当前 release 内唯一，Regex UUID 由 Workshop 生成并跨 release 稳定；PackageRelease 差异、临时方案和资源关联始终使用 `entryId`。未来客户端合并多个包时重新分配 Worldbook 本地数字 `id`，V1 不实现该应用流程。

### 3.8 `LocalSnapshot`

当前设备读取到的完整原始角色卡及其经过验证的只读投影。文件导入只能覆盖角色卡 JSON 内的主世界书与角色 Regex；Tavern capture 则按本次实际成功采集的主世界书、受控额外世界书、角色/全局/预设 Regex、运行时和扩展状态生成逐项 capability coverage，不使用固定 `partial` 标签。只有全部规定能力都成功采集时，依赖与冲突分析才可声明覆盖完整；缺失能力只降级相应检查。原始正文只存在于插件或当前浏览器内存。

### 3.9 `RegistryIndex`

类似包管理器 `Packages` 索引的单一、压缩、公开目录。它包含全部受支持 CardManifest，以及每个 DLC/MOD 的每个公开 PackageRelease 的规范化求解元数据。浏览器下载并缓存该索引，在固定索引上本地完成依赖求解；实际 `.dymod` 和 release 正文按精确版本惰性下载。

### 3.10 临时方案

Workshop 消费者标签页内存中共享的 `actual -> proposed` 差异。`actual` 始终来自刚读取的真实本地快照，`proposed` 初始与其一致；目录卡片、package/release 详情、预览和配置详情都修改同一状态。CardManifest/PackageRelease 默认值只用于对照、显式重置和新加入包。临时方案没有服务端 ID、revision、持久化或安装效果。

## 4. 系统上下文

```mermaid
flowchart LR
  User["用户 / 作者 / 管理员"] --> WikiAuth["Wiki Discord OAuth"]
  WikiAuth --> Session["共享加密 Cookie"]
  Session --> WikiLikes["Wiki 点赞 / Redis"]
  User --> Workshop["/workshop/**"]
  User --> LocalFile["本地角色卡 JSON"]
  PreviewWorker --> Preview["浏览器本地匹配 / 合并依赖图与差异"]
  Workshop --> RegistrySnapshot["signed RegistrySnapshot / CDN"]
  RegistrySnapshot --> PreviewWorker["消费者会话级预览 Worker"]
  LocalFile --> PreviewWorker
  PreviewWorker --> LocalResolver["本地约束求解 + 内容检查"]
  Workshop --> SharedAuth["共享会话验证"]
  Session --> SharedAuth
  Workshop --> Postgres["PostgreSQL"]
  Workshop --> Blob["Blob 对象存储"]
  Postgres --> Publisher["规范发布构建器"]
  Blob --> Publisher
  Publisher --> RegistrySnapshot
  Publisher --> ReleaseDocument["不可变 ReleaseDocument"]
  Publisher --> Dymod["签名的 private .dymod（Patch 1）"]
```

Multi-Zone 划分路由、构建和部署；登录 Cookie 共享，但业务状态保持独立：

- Wiki 继续拥有 `/api/auth/**`、OAuth callback 和 Cookie lifecycle。
- Workshop 拥有 `/workshop/**` 与 `/workshop/api/**`。
- 用户必须通过 Wiki 主域名访问 `/workshop/**`；直接 Workshop upstream origin 不降低 Cookie 安全属性。
- Workshop 不通过 HTTP 调用 Wiki 获取当前用户，而是通过共享 server-only verifier 本地验证同一会话。
- 本地配置预览、Registry Index、ReleaseDocument 和正式图片匿名可用；共享
  登录保护创作、审核、管理写操作，以及 Patch 1 的 `.dymod` 短期能力签发入口。
- Workshop 成为第二个真实 Auth 消费者后，共享 session contracts、codec 和 principal verifier 进入 `packages/auth`；Wiki OAuth delivery adapter 仍留在 Wiki。
- `packages/auth` 不读取 Workshop PostgreSQL，也不承载 Workshop RBAC。
- Wiki 点赞继续使用自己的 Redis 数据路径，不依赖 Workshop 数据库可用性。

## 5. 共享登录与 Workshop 权限

### 5.1 Workshop 发布者资料

概念字段：

```ts
type WorkshopPublisherProfile = {
  profileId: string;           // PostgreSQL uuid，服务端生成 UUIDv7
  discordSubjectKey: string;   // dsk_v<keyVersion>_<64 hex>，仅服务端
  publisherId: string;         // pub_v<keyVersion>_<32 hex>，可公开
  lastKnownUsername: string;
  lastKnownDisplayName: string;
  lastKnownAvatarHash: string | null;
  status: 'active' | 'banned';
};
```

三种身份不能合并：

| 标识 | 可见性 | 稳定性 | 用途 |
| :--- | :--- | :--- | :--- |
| `profileId` | 仅 Workshop 服务端与数据库 | 永久不变 | profile 主键、owner 外键、RBAC、审核与审计 |
| `discordSubjectKey` | 仅 Workshop 服务端 | 可随 lookup HMAC 密钥惰性换代 | 把已验证 Discord subject 定位到 `profileId` |
| `publisherId` | 公开，可进入 URL、API 与 `.dymod` | 创建后永久不变 | 发布者公开假名与 MOD package ID |

约束：

- `WorkshopPublisherProfile` 是 Workshop 权限和发布领域记录，不是第二套登录账户。
- `profileId` 是 Workshop PostgreSQL 原生 `uuid` 主键，由服务端生成 UUIDv7；它是用户在 Workshop 内的唯一 UID，但不进入 `.dymod` 或公开 package ID。
- Discord 原始用户 ID 只在 OAuth 和受保护的会话边界中使用；Workshop 按已验证 subject 生成 server-only `discordSubjectKey` 和公开 `publisherId`。
- `publisherId` 固定为 `pub_v<keyVersion>_<32位小写十六进制>`。digest 取独立 publisher HMAC-SHA-256 输出的前 16 字节；版本号是正整数。数据库对完整 `publisherId` 建唯一约束。
- `publisherId` 只在 profile 首次创建时生成并持久化，之后不根据 Discord subject 重新计算。publisher HMAC 换代只让新 profile 使用新的 `pub_vN_` 前缀；已有用户、新建 package 和历史 package 永远继续使用该 profile 已保存的旧 `publisherId`。
- `discordSubjectKey` 使用另一把 lookup HMAC 密钥和完整 32 字节 digest，编码为 `dsk_v<keyVersion>_<64位小写十六进制>`。登录时用当前及仍保留的旧 lookup key 计算候选；命中旧版本后，在同一事务中把该 profile 惰性改写为当前版本。旧 lookup key 在所有休眠 profile 都完成迁移前不能移除。
- session encryption、Discord subject lookup HMAC、publisher HMAC 与 `.dymod` Ed25519 active/retained signing seed 使用相互独立且全量不复用的服务端密钥材料；HMAC 输入继续通过用途前缀域隔离，Ed25519 另使用 protected message context 域隔离。
- 公开或泄露 `publisherId` 不会授予任何权限；即使 publisher HMAC 密钥泄露，也只能推导公开假名，不能代替有效 Discord 会话或数据库中的 `profileId`/RBAC。
- Workshop 权限检查先验证共享 Cookie，再以 subject key 查询当前 `profileId` 和 RBAC；不信任 Discord 昵称、公开 `publisherId` 或 manifest 声明。
- 前端优先显示会话中的当前 Discord 用户名、昵称和头像；PostgreSQL 快照只服务于作者历史、审核和离线展示。
- Workshop PostgreSQL 不可用时，Wiki 登录与点赞不受影响；Workshop 需要数据库的功能独立失败。
- 浏览公开 Workshop 内容、完成 Wiki 登录或仅进入 Workshop 页面都不创建 PostgreSQL 发布者记录。
- 第一次执行需要持久化的 Workshop 写操作时，服务端才按已验证 Discord subject 事务性创建 `WorkshopPublisherProfile`、生成 `publisherId` 并执行该操作。
- 同一 subject 的惰性创建必须由数据库唯一约束保证幂等；并发首写不能产生多个 profile 或多个 `publisherId`。

### 5.2 RBAC

Workshop 权限只存在于 Workshop PostgreSQL：

```text
默认发布能力
├── 创建和维护自己的 MOD
└── 提交自己的新版本

显式角色：moderator
├── 审核与驳回 MOD
├── 软删除或恢复 MOD/DLC
└── 记录审核与管理备注

显式角色：admin
├── moderator 全部权限
├── 创建和发布 DLC
├── 审核 CardManifest 与 bindings 的官方变更
└── 授予或撤销 Workshop 角色
```

- `publisher` 不是需要写入 RBAC 表的角色。任意有效 Discord 会话在惰性创建 active profile 后都拥有默认发布能力。
- 默认发布能力只允许创建草稿和提交审核，不允许绕过逐版本审核直接发布。
- 默认发布能力只允许修改当前用户单独拥有的 MOD，并可在首个 release 产生前硬删除整个 package；V1 不授予协作者写权限、不转移所有权、也不提供 fork。管理员可以审核和软删除，但不能把 package 重新挂到另一发布者。
- `banned` 是所有 Workshop mutation 的总门禁：除默认发布能力外，现有 moderator/admin 角色也停止生效，不能审核、发布 DLC、软删除、恢复或修改角色。
- 角色关联不因 banned 被删除；profile 恢复为 `active` 后原角色重新生效。
- 角色不进入固定 30 天会话，管理操作每次读取当前数据库权限。
- `moderator` 或 `admin` 可以审核自己拥有的 MOD；V1 不要求 reviewer 与 `ownerProfileId` 不同，也不设置双人复核。
- 第一阶段不依赖 Discord guild 或 Discord role，不扩大 OAuth/bot 权限。
- 首位管理员必须已经拥有惰性创建的 profile，并通过受保护的根级 `workshop:bootstrap-admin:preview|production` 命令按 `publisherId` 一次性引导；不接受 Discord ID，且默认 dry run、显式 `--apply` 才写入。
- 首位管理员引导后，角色可以由当前 active admin 授予或撤销，也可以由拥有目标环境凭据的运维人员通过根级 `workshop:grant-moderator:*` / `workshop:grant-admin:*` 命令授予。运维入口不提供撤销，固定使用空 actor、`grantSource=operator` 和固定原因，并要求数据库中存在历史 bootstrap grant。
- 角色变更和管理操作全部进入审计日志；运维授予与请求内 admin 授予复用同一套安全 revision、CAS 与不可变审计事务。
- 目标认证策略实施后，`/workshop/admin` 与所有嵌套管理 document 只允许顶层渲染：响应统一包含 `Content-Security-Policy` 的 `frame-ancestors 'none'` 指令和 `X-Frame-Options: DENY`，允许嵌入页面中的管理入口使用受约束站内 href、`target="_blank"` 与 `rel="noopener noreferrer"` 打开隔离 opener 的新顶层页面，不替换 Tavern 宿主页面。这不改变共享 Cookie 或 RBAC；页面读取与 `/workshop/api/admin/**` mutation 仍分别重新验证当前 profile/角色、`banned`、来源、CAS 和审计。
- 新顶层管理页只接受 primary Cookie，不把原 Tavern 分区 embed Cookie 通过 opener/message、URL grant、Cookie 复制或新 relay 转成 primary。缺少 primary 时调用 Wiki 顶层登录，保留精确管理 `returnTo`；成功后重新读取 Workshop profile/RBAC。

### 5.3 处罚边界

Workshop 只有 Workshop 范围内的发布限制：

```text
WorkshopPublisherStatus
├── active
└── banned                    # 仅限制 Workshop 发布与管理
```

`active` 才能使用默认发布能力或任何显式管理角色；`banned` 禁止全部 Workshop 写操作与管理操作，但仍可登录和浏览公开内容。不存在由 Workshop PostgreSQL 控制的“全站封禁”，`banned` 不能阻止 Wiki 读取共享 Cookie、计算点赞身份或使用点赞额度。作者被禁不会自动删除其历史发布物；管理员需要隐藏内容时软删除整个 MOD/DLC。

## 6. DaoYuan 角色卡组件模型

`CardComponent` 的详细划分原则、源条目归属、官方默认、现场匹配与版本隔离单独记录在 [`workshop-card-components.md`](./workshop-card-components.md)。本节只保留 Workshop 总体架构需要依赖的边界。

### 6.1 角色卡不是 Workshop 包

`daoyuan.core`、realm/encounter、正则注入和 MVU 状态栏等共同组成角色卡。Workshop 从 current component selection 与物理 locator 投影普通组件 membership，并用官方 `CardManifest` 建立依赖、冲突与独立运行状态；普通组件停用/激活只操作既有内置条目，当前仍只为受评审的 Legacy/Workshop 角色注入实现组提供正文物理替换路径，不现场创建任意普通内置条目。

`daoyuan.core` 具体代表 Worldbook、Regex 之外的基础角色卡本体，包括角色卡元数据、description、system prompt 与 first message 等源字段。这些字段可以留在本地快照中供真实只读预览，但 Workshop 不把它们复制到服务端、独立可编辑模型或临时方案写集。

### 6.2 版本语义

- `daoyuan.core` 是解析根节点，必选且不可关闭。
- 同一角色卡版本中的所有内置组件继承 `daoyuan.core` 版本，不单独维护 SemVer。
- 每个组件在解析时的有效版本就是所继承的精确 core 版本；依赖或冲突组件仍必须携带 SemVer 约束，并以该有效版本进行匹配。
- resolver 的 core 版本来自当前设备读取的真实 `LocalSnapshot`。版本识别、Manifest 匹配和依赖求解全部在浏览器本地完成，原始快照不得进入 HTTP。
- 浏览器只用 `data.name` 对固定 Registry Index 中构建期登记的 CardManifest 正式名称或 alias 做精确匹配。SourceBinding 只在 Manifest 已确定后匹配真实内置条目，不参与 Manifest 身份选择。
- 名称未命中或登记冲突时返回 `CARD_MANIFEST_NAME_MISMATCH` 并进入 `unsupported-card`；不再以 SourceBinding 覆盖率、版本特征组件、正文相似度或唯一候选推断。页面仍保留通用 JSON 只读预览和可证明的 PackageRelease 历史诊断，但不声称完成 core/CardComponent 兼容检查。
- 内容哈希只能帮助判断官方原样或用户已修改，不能因为正文变化就改变 core 版本归属。
- Workshop 不安装或升级角色卡，也不把 5.1 的 CardComponent 或临时方案迁移成 5.2；5.1 与 5.2 是两个独立本地解析上下文。
- 角色卡本身不为 Workshop 增加版本字段或 metadata。Manifest 识别规则和受支持名称/别名来自构建期事实，现场不得动态生成未知 core 版本。
- 当前 Wiki 版本键 `v49`–`v54` 在 Workshop 边界对应 `4.9.0`、`5.0.0`、`5.1.0`、`5.2.0`、`5.3.0`、`5.4.2`（以 `packages/catalog/src/versioning/definitions.ts` 登记为准）；Wiki 现有 URL 和版本键不改变。
- 如果未来某个内置组件可以独立下载和升级，它应提升为 DLC，而不是继续作为独立版本的 `CardComponent`。

概念结构：

```json
{
  "schemaVersion": 1,
  "coreVersion": "5.2.0",
  "components": [
    { "id": "daoyuan.core", "required": true },
    { "id": "daoyuan.worldbook.core", "required": false },
    {
      "id": "daoyuan.桃花灼灼",
      "required": false,
      "dependencies": {
        "daoyuan.worldbook.core": ">=5.2.0 <6.0.0"
      }
    },
    {
      "id": "daoyuan.聚宝乾坤",
      "required": false,
      "dependencies": {
        "daoyuan.worldbook.core": ">=5.0.0 <6.0.0"
      }
    },
    { "id": "daoyuan.regex.core", "required": false },
    { "id": "daoyuan.worldbook.core.mvu", "required": false },
    {
      "id": "daoyuan.regex.core.mvu.statusbar",
      "required": false,
      "dependencies": {
        "daoyuan.worldbook.core.mvu": "5.2.0"
      }
    }
  ]
}
```

组件的有效版本均由 `coreVersion` 提供，不在每个组件上重复维护独立发布版本。

### 6.3 真实当前状态与官方默认

V1 临时方案必须以刚读取的真实本地角色卡为初始状态，不能在导入后自动套用官方默认。官方默认仍严格从目标版本 `source.json` 推导，不在 Workshop 另建一套手工默认值：

- Worldbook 条目直接读取 `enabled`。
- Regex 条目读取 `disabled`，并以 `enabled = !disabled` 归一化到 Workshop 配置模型。
- 其它条目类型只能使用其源格式中有明确语义的开关字段；缺失或无法识别时构建失败，不猜测默认值。
- 名称、目录、关键词或管理员数据库状态不得覆盖 `source.json` 的默认开关。
- `CardManifest` 保存从源数据生成的默认状态与来源哈希，以便验证默认配置确实对应目标角色卡版本。
- 本地快照提供 `actual`，当前 Workshop 消费者标签页内存中的 `proposed` 初始与 `actual` 完全一致；用户已修改的开关和正文都必须保留。
- 默认状态只用于统一差异视图中的参考、用户显式恢复某个组件默认值，以及首次加入 DLC/MOD 时初始化对应 release。
- `proposed` 固定当前精确 `coreVersion + cardManifestHash + trustDomain + RegistrySnapshot generation + indexSha256`，但不写入服务端或浏览器持久存储。

### 6.4 既有条目的稳定投影

现有源角色卡中：

- Worldbook 条目只有角色卡内部数字 `id`、`comment` 等字段，没有跨版本稳定 UID。
- Regex 条目有 UUID `id` 和 `scriptName`，但仍属于具体角色卡版本的源定位信息。

因此不得直接使用名称、数组下标或源 ID 作为 Workshop 永久身份。每个条目使用平台自有稳定 `entryId`；每个 core 版本的 `CardManifest` 只保存该版本自己的 binding：

```json
{
  "coreVersion": "5.2.0",
  "entries": [
    {
      "entryId": "daoyuan.character.桃幽",
      "kind": "character",
      "defaultEnabled": true,
      "binding": {
        "sourceType": "worldbook",
        "sourceId": 293,
        "sourceName": "人物详情：桃幽",
        "contentHash": "sha256:...",
        "tavernObservableHash": "sha256:..."
      }
    }
  ]
}
```

规则：

- 原始 SillyTavern 条目名称始终保持不变。
- Workshop 的分类、展示名或路径变化不得回写源名称。
- binding 由官方构建流程或管理员显式维护；运行时只能把名称或正文相似度作为需要用户确认的候选提示，不能自动认定身份。
- 某个 core 版本没有 binding，表示该条目在该版本不存在。
- 5.1 与 5.2 使用两份独立 `CardManifest`；相同 `entryId` 表示同一稳定条目，但每份清单只携带本版本的定位信息。
- Character 的底层类型仍是 Worldbook；普通 Worldbook 与 Character 复用同一实体结构与有序 Image，类型转换只改变 discriminant，不复制、清空或改写展示名、源 Worldbook 条目和图片。
- 内置 `entryId` 不编码所属 CardComponent 或 core 版本；组件成员调整只修改对应 `CardManifest`，条目身份和源 SillyTavern 名称均保持不变。
- 用户运行时先按稳定 locator 匹配：Worldbook 按主世界书内唯一源数字 ID 与 comment 首行匹配官方完整标题（见 [CardComponent D24](./workshop-card-components.md#d24sourcebinding-容忍正文修改但拒绝模糊定位)），Regex 继续检查 UUID 与完整 scriptName。文件导入以原始 V1 源记录的 `contentHash` 比较完整源身份；Tavern capture 以显式可观测投影的 `tavernObservableHash` 比较内容身份，不得从 Tavern DTO 反向拼装 V1 JSON。locator、名称、开关和 Tavern 未暴露字段不进入该 hash；可观测行为变化仍用于区分 `exact` 与 `modified`，正文修改不改变条目归属。历史 Registry generation 若尚未携带 `tavernObservableHash`，已定位条目必须标为 `unverified` 并提示目录元数据待更新，不能把“缺少比较基准”误报为 `modified`，也不能回退到 V1 反向拼装。
- 定位证据矛盾或存在多个候选时标记 `ambiguous`，无可靠候选时标记 `unmatched`。两者都原样保留并提示，只降级相关组件，不使其它可靠匹配内容失效。
- 与本次调整无关的 `ambiguous/unmatched` 是 warning；准备修改但定位不唯一的目标是 blocking error。现场不得按数组位置或模糊相似度静默回退。

官方 `CardManifest` 与 bindings 跟随角色卡源数据进入版本控制，并由构建验证检查源定位和内容哈希。

## 7. DLC/MOD 包模型

### 7.1 身份与所有权

包身份与显示标题分离：

```text
dlc:daoyuan.<dlc_name>
mod:<publisherId>.<mod_name>
```

示例：

```json
{
  "id": "mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack",
  "type": "mod",
  "name": "pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack",
  "displayName": "雪景增强",
  "version": "1.0.0"
}
```

- DLC 只允许官方管理员创建和发布。
- DLC 不保存个人 `ownerProfileId`。`createdByProfileId`、`updatedByProfileId` 等只记录操作审计，不能转化为个人所有权或永久管理权限；编辑和发布 DLC 的每次请求都重新检查当前有效 admin 角色。
- DLC 与 MOD 共用 draft、ValidationSnapshot、ValidationRun、immutable submission、审批和发布构建流水线。admin 可以审批自己创建的 DLC，不要求第二人复核，但不能绕过校验、submission 或审批记录直接写 PackageRelease。
- MOD 所有权绑定已验证的 Workshop `profileId`。
- 一个 MOD 在创建时绑定唯一、不可变的 `ownerProfileId`；package ID 中的 `publisherId` 永久对应该所有者。
- MOD 的公开 manifest 必须保存并校验 `publisherId`；DLC 不保存或伪造 Discord 发布者 ID。
- `dlc_name`、`mod_name` 等ID段统一使用小写 ASCII `snake_case`：点号分隔命名空间，下划线分隔名称中的单词。
- ID段必须匹配 `[a-z][a-z0-9]*(?:_[a-z0-9]+)*`；不允许大写字母、空格、中文、连字符或其它 Unicode 字符。
- `publisherId`、规范包 ID、ID段和已发布版本不可修改。
- V1 不支持共同维护、所有权转移、组织发布者或 fork；独立创作只能从空白草稿创建新的 package。
- `displayName` 与说明只能随新 PackageRelease 变化，当前 Discord 昵称可以随账户资料变化；三者都不参与依赖或鉴权。
- `.dymod` manifest 只保存稳定 `publisherId`，不保存 Discord 昵称或头像；页面通过 Workshop 发布者资料显示当前值。
- manifest 保存 release 发布时的 `displayName` 快照供离线展示；后续 release 改名不重写历史 `.dymod`，详细说明仍由 README 提供。
- 公开标题、简介与 README 都随 PackageRelease 版本化，不能脱离 release 原地修改；任何文案变化都必须使用更高 SemVer 创建新版本，历史版本保留原文，MOD 新版本仍须重新审核。
- manifest 不保存创建、更新、审核或发布时间；这些字段只存在于 PostgreSQL/API，不参与签名或确定性归档构建。
- 下载文件名不承担包身份语义。
- 上述小写 ASCII ID规则只约束 DLC/MOD 包 ID，不约束官方 `CardComponent.id`；后者可以使用 `daoyuan.桃花灼灼` 这类稳定中文 ID。

### 7.2 原子版本边界

一个 DLC/MOD 可以包含多个 Worldbook、Regex、Character 和文本资源，但整个包是唯一发布单位：

- 所有条目原子发布和回滚。
- 包内条目不独立维护 SemVer。
- 依赖只能指向完整 DLC/MOD 包，不能指向包内文件或单个条目。
- 依赖图中的冲突开关也以完整 DLC/MOD 为单位，不使用包内条目解决包冲突。
- 如果某个条目必须被独立升级或依赖，应拆成独立包。

### 7.3 创作管理名称与本地识别名称

新创作的 DLC/MOD 条目由平台生成规范管理名称：

```text
DLC-{{name}}-{{worldbook item}}
DLC-{{name}}-{{character name}}
DLC-{{name}}-{{regex}}
MOD-{{name}}-{{worldbook item}}
MOD-{{name}}-{{character name}}
MOD-{{name}}-{{regex}}
```

- DLC 的 `name` 使用官方命名空间，例如 `daoyuan.winter`。
- MOD 的 `name` 使用公开 `publisherId` 与 package slug，例如 `pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack`。
- 编辑器让作者填写友好的条目标题或 slug，最终规范名称由服务端生成。
- DLC/MOD 条目在草稿创建时由服务端生成不可变 UUIDv7 `entryId`；它不从标题、类型或路径推导，后续 release 沿用以支持条目开关迁移。
- 既有角色卡条目使用第 6.4 节的投影，不套用新名称，也不侵入原角色卡。

上述 `DLC-...` / `MOD-...` 是创作器中的管理名称，不承担本地 PackageRelease 身份。PackageRelease 内容投影到 V1 测试角色卡的 Worldbook/Character `comment` 或 Regex `scriptName` 时，使用独立严格协议：

```text
[DLC][title][x.y.z][packageId#0123456789abcdef][entryId]
[MOD][title][x.y.z][packageId#0123456789abcdef][entryId]
```

- 第一段必须与 `packageId` 的 `dlc:` / `mod:` namespace 一致。`title` 只供人阅读，不得包含 `[` 或 `]`，V1 不定义转义形式；本地机器身份是 `packageId + exact version + artifactSha256`，最后一段是稳定 `entryId`。
- hash 前缀是完整 artifact SHA-256 的前 16 位小写十六进制；浏览器必须先在固定 Registry Index 中核对完整 hash 以识别精确 Release，再从可用 ReleaseDocument 核对 `entryId`。
- 任一合法标记经 Index 身份核对即可识别该精确已安装 PackageRelease；不接受标题、正文或相似名称猜测。
- 合法标记的 `packageId + version` 不在当前固定 Index 时返回 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 无 verdict，当前会话不换代；已知 package+version 的 hash prefix 不匹配时返回 blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`。`title` 差异不影响身份。
- available package 下的 available/yanked Release 必须在 V1 测试输入中包含完整条目集合；缺失、重复、未知 ID、错误类型或同 package 多 Release 是错误。正文修改不改变身份，只产生 warning，并可在内存 `proposed` 中还原原版。
- “还原原版”恢复 ReleaseDocument 控制的正文、scope、injection 与 Regex 设置，但保留当前 `proposed.enabled`；重置开关默认值是单独动作。
- withdrawn package 只保留无 ReleaseDocument locator 的 solver tombstone，因此只做 package 级历史诊断；entryId/闭包/正文与还原能力标为 `unverified-withdrawn`。该 package 仍不能进入有效方案，也不能借此绕过正常 release 的完整闭包检查。

### 7.4 公开目录与版本详情

V1 的公开发现模型保持 package 级，不为每个 release 或条目生成独立目录卡片：

```ts
type PublicPackageListItem = {
  packageId: string;
  type: 'dlc' | 'mod';
  latestRelease: {
    version: string;
    displayName: string;
    summary: string;
    publishedAt: string;
  };
  publisher: null | {
    publisherId: string;
    currentDisplayName: string;
    currentAvatarUrl: string | null;
  };
};
```

- 目录中每个 `available` 且至少有一个 `available` 正式 release 的 package 只出现一次，内容投影自 SemVer 最高的 available release；更新但已 yanked 的 release 不会取代目录默认版本。草稿、待审 submission、驳回内容和没有正式 release 的 package 永不进入公开 RegistrySnapshot。
- `displayName`、`summary` 与 README 都属于具体 PackageRelease；其中 `summary` 是用于卡片和 metadata 的短简介，保存在 release 快照与 Neon，不重复写入 manifest。README 继续作为 `.dymod` 内的完整说明。
- Neon 在不可变 PackageRelease 行上保存经过内容契约约束的 `displayName` 与 `summary` 小型发布事实。RegistrySnapshot publication 把目录、搜索、版本历史、关系摘要与详情首屏需要的轻量字段确定性投影进同一 Index；公开 Server Component 和浏览器不得请求时回查 Neon 形成第二套 read model。精确版本的完整非二进制正文只从该代 Index 绑定的 ReleaseDocument 读取，不从最多 8 MiB 的 authoring snapshot 直接公开。
- DLC 的 `publisher` 为 `null` 并由 UI 展示官方标识；MOD 展示 RegistrySnapshot 物化时的 profile 当前 Discord 昵称和头像。昵称或头像变化不修改历史 release 或 `.dymod`，但若需要影响公开目录，会作为公开目录 mutation 生成新 generation。
- 历史 Index v1/v2 的 `currentAvatarUrl` 仍严格为 `null`。Index v3 接受由已验证 session 构造的 Discord CDN 公开头像 URL，明确允许 URL 暴露 Discord 用户 ID 与 avatar hash；同步、历史兼容和上线限制见 [Discord 外链头像规范](./workshop-registry-discord-avatars.md)。
- 关键词搜索只覆盖最新 release 的展示标题、短简介、完整 package ID 和发布者当前昵称；V1 不索引 README 正文、历史 release 或条目正文。
- 已实施的共享搜索 provider 架构见
  [`catalog-search-provider-spec.md`](./catalog-search-provider-spec.md)。Workshop
  公开目录是首个真实 Workshop consumer，只用 `@daoyuan/search/provider` 的泛型
  contract 与 `@daoyuan/search/substring` adapter 包装现有 Registry Index 查询；
  不使用 Orama，不新增搜索
  artifact/manifest、`searchRevision`、contract lineage 或 RegistrySnapshot wire。
  它不读取 Catalog version 的 character/lore/fortune manifest。现有 SSR、URL
  query、类型筛选和无 JavaScript form 在目标实施后仍保留。
- 结构化筛选只有 `type = dlc | mod`。V1 不增加标签、评分、热度或推测出的兼容分类；依赖可解性仍由 resolver 针对明确 core 版本计算。
- 默认顺序固定为 `latestPublishedAt DESC, packageId ASC`。分页使用这两个字段形成的 opaque keyset cursor，不使用会随新增内容漂移的 offset pagination。
- package 详情默认展示最新 available release，并使用 Index 中按 SemVer 降序的完整正式版本历史；yanked release 仍显示撤回状态并允许打开精确历史详情，但没有新安装入口。若一个 available package 的全部 release 都已 yanked，它不进入目录/搜索，精确 package 页面仍展示历史与“没有可安装版本”。选择历史版本时，标题、简介、关系摘要和 artifact identity 来自同一 Index release 投影，README、条目、顺序和资源元数据来自该投影绑定的同一 ReleaseDocument，不能混用最新文案。
- 精确 release 首屏只读取 Index 的 release summary、关系/条目/资源计数和 artifact 元数据，不加载 ReleaseDocument。README、entry inventory、asset inventory 与正文展开按需读取一份绑定同一 `packageId + version` 的有界 ReleaseDocument；React 只投影当前可见的有界部分，不能把完整文档整体放入 client props。
- 公开 README 只渲染当前所选 PackageRelease 的 release assets 中已冻结的 exact HTTPS 图片 URL；仅匹配域名、pathname 前缀或其它 release 的 URL 都不能放行，未在该精确集合中的图片节点不渲染。
- README 页面预览同时受 UTF-8 source bytes 与 Markdown block/AST node 数量约束，截断只能发生在完整 UTF-8 字符和 Markdown block 边界，并明确显示“预览已截断”。合法的 2 MiB README 全文不进入 React tree；完整原文由绑定 exact release、服从相同软删除可见性规则的 `text/markdown; charset=utf-8` 响应提供，并带 `nosniff`、安全 `Content-Disposition`、准确长度和 HEAD。relations 与 inventories 的页面渲染也必须分页或使用明确 hard cap 并提供完整数据入口，不能因原始 JSON 小于 3.5 MB 就无界创建 React/HTML 节点。
- release yank/restore 的新 generation 更新版本历史、候选资格和 locator 投影，但不重写历史 ReleaseDocument/artifact。package withdraw 的新 generation 把它从目录、搜索、作者页和详情中排除，只在 Index 中保留不可选择、无 locator 的最小 tombstone；恢复后沿用原 `publishedAt`，不会伪装成一次新 PackageRelease。

当前 V1 不建立 Workshop 点赞、评论、排行榜或下载计数；Patch 1 只修订下载
计数这一项：

- Wiki 点赞额度和数据路径继续独立，不映射为 Workshop 热度。
- 图片和公开 Registry 可以经过 public Blob/CDN 缓存；private `.dymod` 也由
  Blob/CDN 交付，因此任何 bytes 请求、Range、cache hit、controller 或 Tavern
  结果都不能代表真实安装或使用量。
- Patch 1 的 durable download count 只统计成功
  `artifact_url_issued`：已鉴权 `GET` 通过应用 limiter/current Registry、
  signer 与计数 authority，并即将返回 `200` 下载能力 Envelope。它是“成功
  签发能力次数”的明确产品指标，不是传输或安装证明；详细去重、公开排行与
  缓存契约只见
  [`workshop-v2-patch-1-private-artifact-delivery.md`](./workshop-v2-patch-1-private-artifact-delivery.md)。
- 公开目录排序是纯客户端展示状态（`sort=latest|random|downloads`，默认随机，公开目录与
  作者页共用同一状态与默认值），不进入 Registry 查询契约、游标语义或签名快照字节：
  `latest` 保持 Registry 游标顺序，`random` 以当前 document 的 seed 建立稳定随机总序，
  `downloads` 通过独立查询 API 的下载量降序排列并在同量时保持 Registry 顺序。下载量排序
  要求客户端先走完整个目录（`useDirectoryCollection` 的 Registry 游标链），随机排序对任意
  子集保持同一总序；seed 在服务端与 hydration
  阶段不可用，此时保持 Registry 顺序，不先渲染一版随后被替换的占位随机序。seed 生命周期与
  `mixUint32` 由 `@daoyuan/ui/stable-random` 与 `@daoyuan/ui/use-document-shuffle-seed` 统一
  提供，与 Wiki Gallery 共用同一 document 级 seed（见
  [`gallery-ordering-architecture.md`](./gallery-ordering-architecture.md) §5）。下载量本身在
  目录卡片与 package 详情中仍以下载图标和 compact 数字展示，不预留隐藏 popularity score。

公开目录与详情的服务端事实读取在一次渲染内固定 RegistrySnapshot generation。Next.js 可以缓存从同一 Index 派生的规范化 query/type/cursor 投影，但不能把 cache 当作第二套目录；正式发布、release yank/restore、package withdraw/restore 或公开 publisher 投影变化均通过新 generation 原子生效。草稿、审核和管理员查询直接读权限控制后的 Neon，且不复用公开缓存。Workshop 消费者 client layout 另行拥有一个跨目录、package/release 详情、预览和配置详情的浏览器会话；它自行验签并固定 Index，水合后把公共展示与交互统一投影到该版本。服务端首屏与浏览器会话不需要页面级 Lease，也不得长期并列形成两套版本事实。

所有普通浏览器 JSON 响应和进入 client component 的 RSC props 使用 `3,500,000` UTF-8 bytes 的统一上限。HTTP 端必须对当前 Zod transport 完成 parse/strip 后只序列化一次，检查并发送同一字符串；预算包含完整版本化 envelope。RSC 对最终组合 props 执行同一检查，并为 Flight/HTML 渲染另外保留余量；原始 JSON 合法不代表可以无界 server-render 数组或 Markdown 节点。RegistrySnapshot descriptor、静态 Index 和 ReleaseDocument 不是普通 API/RSC transport，分别执行本地配置预览规格中的签名与 16/12 MiB 专用 profile。

## 8. Web 创作器

创建 MOD、编辑草稿、资源选择、版本差异与提交页面的具体产品行为由 [`workshop-authoring-editor.md`](./workshop-authoring-editor.md) 负责。本节保留跨领域工作流和服务端边界。

### 8.1 创作方式

Workshop 编辑器是 `.dymod` 的权威创作入口。作者操作领域字段，不操作发布实现字段。

编辑器至少包含：

- 包类型、slug、展示标题、版本与说明。
- 必需依赖和冲突；每个正式 release 必须沿依赖路径最终连接到 `daoyuan.core`。
- Worldbook 条目表单：关键词、内容、启用默认值、位置、注入深度、顺序等受支持字段。
- Regex 条目表单：匹配、替换、作用范围、深度、placement、启用默认值等受支持字段。
- 普通 Worldbook 与 Character 表单：共用展示名、底层 Worldbook 内容和有序 Image 编辑器；Character 类型只额外决定是否进入随机角色池。
- README 与允许的文本资源编辑。
- 图片二进制上传、规范化结果预览、替换/删除和已上传资源选择；V1 不提供裁剪、手动旋转、滤镜或其它图片编辑。
- 提交前的结构检查、依赖预解析和发布内容摘要。

作者不会填写：

- `profileId`
- 内部 `packageRecordId`
- `publisherId`
- 最终 package ID
- `releaseId`
- Blob 永久对象键
- 文件哈希清单
- 平台签名
- 发布审核字段

每个 WorkshopPackage 创建时获得一个永不复用的内部 UUIDv7 `packageRecordId`，作为 PostgreSQL package 主键与 Blob 存储命名空间。公开 package ID 仍是 `dlc:${name}` 或 `mod:${publisherId}.${slug}`，公开 release 仍由不可变 `packageId + version` 唯一标识。`packageRecordId` 不参与对外身份或鉴权，但会作为正式图片 URL、当前 V1 public artifact URL，以及 Patch 1 的短期 private artifact capability 的路径段被观察到；它不是秘密。PostgreSQL 内部 `releaseId` 仍不进入公开 `.dymod`。

编辑器排序使用 `@dnd-kit` 的 pointer、touch 与 keyboard 输入，以稳定 `entryId` 维护相互独立的 `worldbookOrder`（Worldbook + Character）和 `regexOrder` 两个域；每次排序仍走整份 draft 的全局 revision CAS，并保留上移/下移控件。脏草稿的同文档、可取消且可拦截 traverse 在 Navigation API 路径以 `destination.key` 固定目标并通过 `info` 重放，在 fallback 路径只解释同一页面会话写入的 history marker；跨文档导航只由 `beforeunload` 兜底。真实 Chromium E2E 必须在测试自有的 `127.0.0.1:0` 端口覆盖 Forward、跨两项 `history.go(-2)`、保存中连续 Back、`409` 冲突的取消/接受，以及 popstate fallback 共五个场景。

### 8.2 草稿与提交

草稿可变，校验快照和提交快照不可变。校验运行不是 submission 状态，实际关系是：

```text
draft revision
  -> immutable ValidationSnapshot
  -> ValidationRun (queued | running | completed | failed)

current revision 的校验快照满足提交门禁
  -> 将同一快照原子提升为 immutable Submission
  -> WorkItem(awaiting_review)
  -> rejected
  或
  -> ApprovalDecision(approved) + WorkItem(approved)
  -> ReleasePublication(pending | running | failed | succeeded)
  -> Cloudflare Workflow run（只负责执行）
  -> PackageRelease + WorkItem(published)
```

V1 数据库分别保存 package withdrawal 与 PackageRelease yank。从未产生正式 release 的 package 可以由 owner 整体硬删除，即使 submission 已进入审核；这属于删除未发布 aggregate。只要 package 已产生过正式 release，就不能硬删除：管理员可以通过 package 上的 `deletedAt` 与 `deletedBy` 撤下/恢复整个 MOD/DLC，也可以通过精确 release 上的 `yankedAt` 与 `yankedBy` 撤回/恢复单一坏版本。两类操作都写入审计并生成新 RegistrySnapshot generation，不修改不可变 release 内容、版本或 artifact。

未发布 aggregate 若已有 Registry 发布 reservation，硬删除必须与 Registry 单写者串行化，并且只回收 `pending | failed` 的 `release_published` request 及其 `building | failed` snapshot。`running`、`ready` 或 CAS 不明确状态返回可重试冲突；`succeeded | current | superseded` 保留为发布历史。每个 ReleaseDocument ledger 都必须先交给独立 BlobCleanup：`planned` 保存预期路径、hash、长度和空 destination，以覆盖 Blob 已写但账本尚未更新的崩溃窗口；`written | verified` 还要冻结完整 URL/ETag 物理身份。随后才能删除 reservation ledger；内容寻址的 Index 不属于 package aggregate。停止 V1 服务端配置写入不授权删除任何现存 `workshop_configurations` 数据。

提交时服务端：

1. 验证共享 Cookie，并以 Discord subject 解析 Workshop `profileId` 和 `publisherId`。
2. 要求作者提交的 `expectedRevision` 等于当前 draft revision，并取得该 revision 在当前 active ruleset 下完成的校验运行。
3. 确认校验运行绑定的 `snapshotHash`、`rulesetVersion` 与当前草稿完全一致，并满足提交门禁；过期报告不能提交。
4. 在同一事务中把校验使用的结构化字段、文本内容和 Blob 引用原样提升为不可变 submission，生成作者不需要处理的规范 package ID、管理名称、哈希与审核快照。
5. 重新检查当前账户权限、版本唯一性与会变化的依赖/删除状态，然后进入人工审核；校验报告不能替代提交时的鉴权和事务约束。

每个 MOD 和 DLC 的每个新版本都必须经过对应权限的明确审批。MOD 由 moderator/admin 审核，DLC 由 admin 审批；两者都允许具备当前权限的创建者自审，不要求第二人复核。提交后不能原地修改；驳回后作者基于原内容创建下一份草稿。

ApprovalDecision 与 ReleasePublication 分开持久化。批准事务固定绑定 `submissionId + snapshotHash + packageId + version` 并创建待执行发布记录；Blob、归档、签名或数据库最终确认的技术失败只把 ReleasePublication 标记为 `failed`，不得撤销批准、伪装成驳回或要求作者重新提交。MOD 的 moderator/admin、DLC 的 admin 可以基于同一不可变 submission 幂等重试。

ReleasePublication 的执行引擎固定为 [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)（历史 Vercel build 仍通过 Workflow SDK 提供对等实现）。批准事务提交后，审核请求只把 `releasePublicationId` 交给统一 `platform/workflow-dispatch` owner；该 owner 先以 Neon lease 取得派发权，再调用窄平台 adapter 并确认 provider run。provider 缺失、返回损坏或启动失败会在同一 lease fence 下终止当前 attempt、把 ReleasePublication 置为可见 `failed` 并保存脱敏失败信息；WorkItem 仍保持已经成立的 `approved`，不能回写成驳回。拥有对应审核权限的 moderator/admin 通过既有入口基于同一 immutable submission 创建新 attempt 并重新启动。V1 不把发布链路塞进审核请求，也不另写 worker、队列消费或通用重试框架。

Workflow 的首个持久化步骤必须通过 Neon 条件更新取得执行权，随后把资源复制与验证、README/CSS 编译、归档签名、最终对象验证和 PackageRelease 事务确认拆成可重试的幂等步骤。自动步骤重试属于同一运行，人工重试创建新的运行记录但仍复用同一 ReleasePublication 与冻结输入。不可重试的身份、哈希或目标对象不一致必须停止运行，不能被自动重试解释为可覆盖冲突。

首次写入任一正式 public/private Store 前，Workflow 必须先在 Neon 为 ReleasePublication 建立完整的目标对象账本。每项 ReleasePublicationObject 固定保存环境/Store、内部 `packageRecordId`、pathname、对象类型、状态 `planned | written | verified`，以及当时已知的预期哈希与字节数；artifact 的哈希在确定性构建完成、写入前补齐。这样进程无论在 Blob 写入前还是写入后中断，都有确定路径可以重试、验证或清理。

Workflow 输入输出只传 `releasePublicationId`、数据库主键、哈希和小型结果元数据；图片、README、CSS 与 artifact 字节由步骤直接读取当前环境的 Neon/Blob，禁止经过 Workflow payload。Production 与 Preview 的 Workflow 只能连接各自环境的 Neon 数据库和 Blob 前缀/Store，不能凭传入 ID 跨环境读取。人工审批已在 Workflow 启动前完成，不使用 Workflow hook 承载 reviewer 决策。

所有持久化步骤输入、步骤输出、失败记录和最终结果使用当前版本化 Zod envelope。writer 与 reader 只接受当前版本；同版本 envelope/data 或 step-outcome 根的 additive 字段由当前 Schema 剥离，步骤身份和值绑定、failure 等嵌套结构保持严格，历史、损坏和未知未来版本都失败关闭。

PackageRelease 的 artifact、ReleaseDocument 与正式图片先全部写入并验证，再由串行 RegistrySnapshot publisher 将这次唯一目录 mutation 编入下一 generation 并原子切换 signed `current`。公开页面只读取该 Index，因此切换前继续展示上一代，首次发布失败的 package 继续不可见；切换成功并确认相同 generation/hash 后才把 ReleasePublication 标记为 `succeeded`。发布重试必须复用冻结的资源映射、目标 pathname 和构建配置；已存在且字节身份完全匹配的对象可以复用，不匹配对象禁止覆盖。ReleasePublication 及尝试记录以 Neon 为事实源，不能只存在于 Redis、请求内存或日志。

同一个 DLC/MOD package 的版本工作流在 V1 串行执行：任一时刻最多存在一个未完成的 draft/submission/publication。提交事务创建 immutable submission 并把 WorkItem 直接从 `draft` 更新为 `awaiting_review`；作者此后不能再创建或编辑下一版本，直到该 submission 发布或驳回。WorkItem 只持久化 `draft | awaiting_review | rejected | approved | published`；`publishing` 与 `publish_failed` 仅由 submission、publication aggregate/attempt/lease 和 failure facts 派生为 UI stage。Neon 的部分唯一约束只覆盖真正未完成的 `draft | awaiting_review | approved`，不为 publication 瞬态增加镜像状态。首发前删除整个 package 是终止并删除这份 aggregate，不是绕过串行规则创建下一版本。

已发布 package 创建下一版本时，服务端只允许以当前最高 SemVer 的最新正式 PackageRelease 为基线，在同一事务中克隆全部可编辑内容并保存内部 `baseReleaseId`。`entryId`、`assetId`、顺序和其它稳定身份必须沿用，作者再基于该草稿修改内容并选择更高 SemVer。克隆和版本差异都读取 Neon 中随 PackageRelease 冻结的 authoring snapshot，其中保留 README/CSS 相对虚拟路径；不能从已编译发布的 `.dymod` 反向还原。V1 不允许选择历史 release、创建空白续版、建立版本分支或执行 rebase；`baseReleaseId` 只用于 PostgreSQL 中的血缘、差异和审核，不进入正式 `.dymod`。驳回后的修订草稿继续从被驳回 submission 派生并沿用原基线。

### 8.3 V1 建立可扩展校验系统

当前执行核心为跨运行环境的 `@daoyuan/rule-engine/engine`：编辑器、Tavern JSON 导入、作者
完整校验与安装产物检查分别显式声明 ruleset，共用 rule 定义和执行机制。规则绑定只适配输入
与定位；作者 Snapshot、服务端 deadline/lease 和 V1 报告仍由原 Validation adapter 拥有。
安装 verifier 保留具体的信任阶段，Controller 保留会话、CAS、写入和读回。各 ruleset 可以
选择不同规则和 severity；目前角色名称冒号规则只选入作者侧，以保留存量安装兼容。
完整设计与验证边界见 [`workshop-rule-engine.md`](../compose/spec/workshop-rule-engine.md)。

V1 必须实现完整的校验框架和端到端工作流；“第一版规则不完善”只表示规则覆盖可以逐步增加，不允许把 Schema、SemVer、依赖图和资源检查继续散落在页面或提交路由中。

校验系统拥有四类明确对象：

- `ValidationRule`：代码注册的单条规则，拥有稳定 `ruleId`、独立 `ruleVersion` 和适用目标；规则实现不可修改输入。
- active ruleset registry：代码拥有的有序规则集合，以唯一 `rulesetVersion` 标识整套语义；每条规则继续携带用户可见的 `ruleId`、`ruleVersion` 与 severity。新增、删除或改变规则语义必须更换 `rulesetVersion`。
- `ValidationSnapshot`：从指定 draft revision 冻结出的结构化字段、文本和经过服务端验证的 Blob source binding，拥有确定性 `snapshotHash`。
- `ValidationRun`：固定绑定 `draftId + revision + snapshotHash + rulesetVersion`，保存运行状态和不可变报告。

每条报告项至少包含稳定 `ruleId`、规则版本、`error | warning | info` 严重级别、人话说明，以及能指向 package、文件、`entryId`、`assetId`、JSON Pointer 或文本位置的 locator。基础字段校验、人工审核反馈和未来新增规则共用 locator 结构，但保留不同来源。

提交门禁由严重级别统一解释：当前 run 存在任何 `error` 就禁止创建 submission，作者、moderator 和 admin 都没有单次忽略或强制放行权限；`warning` 与 `info` 不阻止提交，但必须随报告进入审核页面。规则的严重级别属于版本化 ruleset，只能通过新 `rulesetVersion` 改变，不能在某个 draft、submission 或审核操作上临时覆盖。

运行规则如下：

1. 只有作者明确执行“完整校验”或“提交审核”时，服务端才用 `expectedRevision` 冻结当前草稿并创建/复用 ValidationRun；自动保存绝不运行完整 ruleset。浏览器不能上传自称可信的 snapshot hash。
2. 相同 `draftId + revision + snapshotHash + rulesetVersion` 的成功结果可以复用；基础设施失败保留为失败状态，不能把系统异常伪装成内容问题，也不由后台自动重试。
3. 请求先持久化 run 和 snapshot，事务提交后立即启动 Validation Workflow；规则不在数据库事务内执行。首次启动持有 dispatch lease，provider 明确失败会把同一 run 终结为带完整身份的 `workflow_start_failed`。provider ACK 只建立 30 秒首步交接 fence，不冒充 Workflow 已经执行；作者对相同当前草稿显式“重试启动”时，fence 内精确复用且不重复启动，fence 超时后由同一 dispatch owner 持 lease 创建带独立 dispatch 身份的新 provider instance。重驱失败在 aggregate deadline 前保留旧 ACK；旧/新实例只有匹配当前 ACK 或在 ACK 前先取得 Neon 首步 CAS 的 winner 可以执行，迟到实例不能覆盖当前执行权。aggregate deadline 到期仍无人取得首步时才终结同一 run。该恢复不使用 scanner、successor run 或 reviewer 手工重启 route。
4. 草稿 revision 或 active ruleset 改变后，旧 run 本身保持不可变，界面通过版本比较把它显示为过期；旧报告不得用于提交。
5. 校验器只能读快照并返回报告，不能自动修复字段、改变依赖、重排条目、替换资源或创建 submission。
6. 只有当前 draft revision 在当前 ruleset 下完成校验且没有 `error` 时，服务端才把完全相同的 ValidationSnapshot 原子提升为 submission；不能重新读取一份可能已经变化的草稿来冻结。

Validation 与 Publication 不配置定时 Workflow dispatch Cron，三个独立 heavy maintenance
Cron 继续使用 `10 */2 * * *` 且不得附带 dispatch。Better Stack 中会访问 Neon 的 Monitor
保持 30 分钟周期，只承担可用性监控，不启动业务 Workflow。Validation 的 3 分钟 aggregate
deadline 只约束一次实际执行预算，不是自动恢复 SLA；启动或执行失败均终结为不可变的
failed fact，作者从既有校验入口显式重试。Publication 仍由有权限的审核员从发布任务显式重试。

编辑过程可以基于共享字段 Schema 和 locator 显示即时表单提示，并持续展示依赖图预解析，但这些临时提示不是持久化 run，也不能解锁提交。这样避免每次键入或自动保存都制造马上过期的快照和报告，同时保证完整门禁只有一套服务端事实。

submission 保存其来源 `validationRunId`、`rulesetVersion` 和报告引用。active ruleset 在提交后更新，不得自动重跑、替换报告或让待审 submission 失效；否则审核目标会随部署漂移。新 ruleset 只约束后续 submission。审核员可以根据新政策人工驳回并要求重提，但不能改写原校验历史。

规则所有权固定在对应领域代码，作者 active ruleset 由 Workshop 组合：每条规则和 active ruleset 通过显式有序 registry 注册，经过正常代码审查、测试和部署后才能生效。`rulesetVersion` 是整套代码语义的唯一身份；不维护手工 semantic fingerprint、definition hash、进程内 function map、descriptor/manifest 自校验链或数据库 ruleset ledger。Neon 只在 ValidationRun、report 与 submission lineage 中持久化 `rulesetVersion`、实际 findings 和内容身份，不保存或执行规则源码。claim/execute 发现 run 版本与当前 active ruleset 不同即失败关闭。V1 不建立管理员规则编辑器、数据库表达式 DSL 或任意规则开关；严重级别和规则组合只能由新代码定义的新 `rulesetVersion` 改变。禁止通过 `eval`、`Function`、动态模块 URL 或反序列化数据库内容执行规则。

首批规则至少把 V1 已经不可省略的 Schema、标识、SemVer、依赖、冲突、资源/README/CSS 引用和归档闭包检查接入统一 registry，并继续调用 Zod、`semver`、`@dagrejs/graphlib`、`remark`、`remark-gfm`、`postcss` 与 `postcss-value-parser` 等成熟依赖。规则框架负责编排和报告，不重新实现这些库的算法。

校验通过不代表可以跳过其它安全边界。账户权限、owner、版本唯一约束、依赖目标当前可用性在创建 submission、批准和发布时仍须重新检查；最终归档哈希、Blob 复制和 Ed25519 签名继续由发布构建器针对实际输出验证。这些动态领域约束的复查不等于用新 ruleset 重写旧 submission 报告。

## 9. 图片与 Blob 资源

### 9.1 图片不进入 `.dymod`

所有图片上传到 Workshop 管理的 Blob。正式 `.dymod` 在 manifest 中集中保存平台生成的资源记录：

```json
{
  "assets": {
    "asset_018f2f3e-7c8d-7abc-8def-0123456789ab": {
      "label": "晓光默认图片",
      "path": "assets/xiaoguang.webp",
      "blobId": "sha256:abc123..."
    }
  },
  "blobs": [
    {
      "blobId": "sha256:abc123...",
      "url": "https://.../packages/019f6f23-b56f-77e1-9ff0-3e65a3b0d84c/releases/1.2.0/assets/abc123....webp",
      "sha256": "abc123...",
      "mimeType": "image/webp",
      "width": 1024,
      "height": 1536,
      "byteLength": 284193
    }
  ]
}
```

`assetId` 是同一 package 内跨版本稳定的逻辑资源身份；`assets[assetId].path` 是作者在 README/CSS 中使用的 package 内规范虚拟路径；`blobId` 是某次规范化图片字节的不可变内容身份。Authoring/Submission 中普通 Worldbook 与 Character 的每个有序 source Image 都引用 `assetId` 并保存 `theme`、`tags` 与可选 `comment`；README/CSS 使用相对于自身文件位置的普通 POSIX 路径。内容编译器通过 manifest `assets` 将 source Image 的 `assetId` 一次解析为该 release 的 canonical Blob URL；编译后的 `.dymod`、ReleaseDocument、Tavern plan/ledger 与 Scripts runtime 只传 exact `{ url, theme, tags, comment? }`，不保留图片 `assetId` 或第二套 URL 字典。

`assetId` 使用平台生成的 UUIDv7，是 package 后续版本匹配同一资源、生成差异和沿用关系的唯一身份。资源不维护独立 SemVer；同一 `assetId` 在新 PackageRelease 中可以改名，也可以把内容覆盖为新的 `blobId`。`blobId` 固定为最终图片字节的 `sha256:<64位小写十六进制>`，不承担逻辑资源身份；虚拟路径也不承担身份。同一 asset 可以被多个 Worldbook/Character Image 行、README 节点和 CSS 位置复用；不同 release 各自冻结 `virtualPath -> assetId -> blobId` 映射并保存自己的正式对象副本。虚拟图片不进入 ZIP，它的 `path` 只是 package 命名空间中的作者界面与发布编译输入。

### 9.2 资源约束

- 作者只能上传图片二进制，不能为正式 release 填写任意第三方图片 URL。
- 浏览器先创建一个绝对有效期为 3 分钟的 upload intent，再把 JPEG、PNG 或静态 WebP 作为同源 binary body 发送到该 intent 的 normalize endpoint。服务端在读取 body 前完成身份与 intent 校验，同时要求 exact `Content-Length`、声明 MIME 与实际流字节数一致；单次 source 上限固定为 10 MiB，不签发 provider PUT grant，也不允许跨小时恢复旧 intent。
- 服务端只在完整有界读取 source bytes 后取得 normalization claim；source bytes 只存在于当前 invocation 内存，不写 Raw/quarantine 对象。服务端完整解码，并拒绝动画、超过 4000 万像素、任一边超过 8192 像素、损坏或类型不符的输入；Cloudflare provider 经 Images binding 解码与校验，历史 Vercel provider 保留 sharp 实现。
- 合法输入先 `.autoOrient()`，再以 `fit: "inside"`、最长边 4096、`withoutEnlargement: true` 规范化为剥离全部元数据且保留透明通道的静态 WebP。规范结果超过 8 MiB 时拒绝，不发布不确定的自动降质循环。
- 首版草稿中新增图片使用规范化 private WebP；从最新正式 release 创建下一版本时，未修改图片只保存服务端受控的 `inherited_release` binding，指向本 package `baseReleaseId` 中完全匹配的 `assetId + blobId`，不复制二进制。新增或替换图片使用 `draft_private` binding。submission 同时冻结内容、`virtualPath -> assetId -> blobId` 映射和已验证来源。规范化 plan 首次冻结 exact canonical bytes 时，把 8 MiB processing headroom 原子转换为该对象的 exact allocation；ready intent 短暂拥有初始零引用对象，attach 后清除这份 owner。plan 前失败、取消和 intent 到期立即释放未转换 reservation；plan 后失败统一把对象标记为 `pending_delete` 并立即交给 Asset GC Queue。
- 服务端针对规范 WebP 计算 SHA-256、宽高、媒体类型和字节数；审核看到的必须是这些最终字节。
- 正式图片固定写入当前环境 public Store 的 `packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp`；正式归档只写入当前环境 private Store 的同一逻辑前缀 `artifact.dymod`。`packageRecordId` 必须是 package 创建时生成且永不复用的内部 UUIDv7，`version` 必须来自已验证的 release identity，二者都不能使用展示标题或作者提供的任意路径片段。
- 同一 release 最多包含 100 个图片引用；按不同 `blobId` 去重后的规范图片总字节数不得超过 100 MiB。
- 每个 profile 的 private Blob 创作配额为 128 MiB，按短期 upload reservation 与仍实际存在的不同 private canonical 对象计费；从 `baseReleaseId` 继承的 public 正式图片不计入作者 private 配额。对象失去最后 owner 后仍计量 exact bytes，直到 R2 `DELETE + HEAD` 成功结算；已冻结 submission 的 private 审计保留对象不因作者后续编辑重复计费，但仍受平台风控和 `banned` 管理。
- 正式对象只在同一 release 内按内容哈希去重，不跨 release 或 package 复用物理对象；private 对象也不跨作者进行可观察的存在性去重。
- private 规范图片在失去最后一个 draft/submission 引用且没有未到期 ready intent owner 时记录 `unreferencedAt`，同一事务写立即可用的 `asset_gc` Outbox。Queue consumer 重新锁定对象并复验 owner、引用、环境、identity 与 lease 后才能删除；仍被任何可变草稿、不可变审核快照或短期 ready intent 引用的对象不是孤儿。
- 垃圾回收以 Neon owner 与引用关系为事实源，对象状态固定为 `planned -> active | pending_delete -> deleted`；标记删除后禁止建立新引用，Queue consumer 在 provider I/O 前再次确认零 owner/引用，只有 R2 `DELETE + HEAD` 确认不存在后才释放 exact allocation。失败保留 `pending_delete` 并重试，不得只根据 Blob `list()` 结果推断孤儿。
- release 发布后，发布构建器重新读取、解码并校验冻结的规范 WebP，然后把完全相同的字节复制到该 `packageRecordId/version` 前缀下的哈希 pathname；批准阶段不得再次转码，避免审核内容与公开内容不同。
- 已发布 public 图片永久保留，不进入 orphan GC；同一 release 内按最终内容哈希去重，不同 release 即使内容相同也保存独立对象，且任何已发布对象都不得原地覆盖。
- 管理员软删除整个 MOD/DLC 时，相关 release artifact、Blob 与引用全部保留，不进入清理流程。
- Blob URL、哈希和元数据进入签名覆盖范围。
- 重命名当前草稿资源时必须使用 draft revision CAS，在同一 mutation 中保留 `assetId`、更新虚拟路径，并通过 Markdown/CSS AST 把所有当前引用改写为相对于各自文件的新路径；Worldbook/Character Image 行继续引用同一 `assetId`。替换图片内容只更新同一 `assetId` 的当前 `blobId`。历史 submission、release、正式图片 Blob 和 `.dymod` 永不被这两种操作覆盖。
- 草稿 source binding 是严格判别联合，作者不能填写 Store、pathname 或 URL。`inherited_release` 必须属于同 package 的 `baseReleaseId` 并与该 release 冻结的 `assetId + blobId` 完全一致；`draft_private` 必须属于当前环境且当前 profile/package 有权引用。路径改名保留来源，图片替换才切换为新的 private 对象。
- 作者删除草稿图片时不因存在引用而阻止删除。该 mutation 必须使用当前 `expectedRevision`，并在同一次原子保存中删除资源映射、把所有 Worldbook/Character Image 对该资源的 `assetId` 置为 `null`（保留 theme/tags/comment），以及通过 Markdown/CSS AST 清空当前 README/CSS 中命中该资源的目标；保留周围作者文本并产生可定位的校验错误。待审 submission 和历史 release 不受影响。

除条目 JSON 外，V1 `.dymod` 只允许一个可选 `README.md` 和多个 `assets/*.css`；JavaScript、HTML、SVG、字体、嵌套压缩包及其它文件都禁止。图片不进入归档。

草稿与 submission 的 README/CSS 使用标准文件相对路径引用当前 package 的虚拟图片。例如根目录 `README.md` 使用 `![](./assets/snow.webp)`，`assets/theme.css` 使用 `url("./snow.webp")`，两者都解析为 manifest 中的规范路径 `assets/snow.webp`。路径按引用文件所在目录使用 POSIX 语义解析，必须命中当前 package 的唯一 `assetId`，并禁止绝对路径、反斜杠、越出 package 根、scheme、query、fragment 和悬空引用。

发布构建器使用 `remark` 与 `remark-gfm` 解析 README Markdown/GFM AST，使用 `postcss` 与 `postcss-value-parser` 解析 CSS AST，再把命中冻结映射的图片路径替换为当前 release 的 public Blob URL；禁止用正则或字符串替换实现。README 普通外部超链接可以保留，但外部图片禁止；最终 CSS 禁止 `@import`、第三方网络 URL、`data:` 与 `javascript:`。最终 README/CSS 不得留下虚拟图片路径，其 URL 必须命中同一 manifest 声明的 Workshop Blob，然后才进行文本规范化、文件哈希、归档与签名。

## 10. `.dymod` 发布格式

`.dymod` 的包身份、作者输入、归档内容、精确 Schema、版本和签名细节由专项文档 [`workshop-dymod-format.md`](./workshop-dymod-format.md) 负责；本节只保留主架构依赖的发布边界。

### 10.1 作者格式与发布格式

作者在 Web 编辑器中维护结构化草稿。正式 `.dymod` 由 Workshop 服务端生成，不要求与任何作者本地文件逐字节一致。

`.dymod` 是 ZIP 兼容、确定性构建的单文件归档。概念结构：

```text
winter-dlc.dymod
├─ manifest.json
├─ worldbooks/
│  └─ winter.json
├─ regex/
│  └─ snow-ui.json
├─ characters/
│  └─ xiaoguang.json
├─ assets/
│  └─ theme.css
└─ README.md
```

图片不在归档中。

manifest 根对象固定为 `schemaVersion + payload + signature`；payload 固定分为 package、dependencies、conflicts、entries、ordering、files、assets 与 blobs。

每个 Worldbook、Character 和 Regex 条目各占一个 JSON 文件；manifest 只保存索引、默认状态、顺序和文件哈希，不重复条目正文。

manifest 的条目索引使用 `entryId` 作为对象 key；对象顺序没有加载语义，实际顺序只来自 `worldbookOrder` 与 `regexOrder`。

manifest `EntryIndex.defaultEnabled` 由条目正文的 SillyTavern 开关单向生成：Worldbook/Character 取 `enabled`，Regex 取 `!disabled`。作者不能分别编辑两处；发布校验重新计算并拒绝不一致。

manifest `files` 必须完整且无重复地覆盖 manifest 自身之外的所有归档文件；未登记、缺失、大小或哈希不符都验证失败。manifest 不哈希自身，由平台签名保护。

条目 JSON 直接保存一个完整的 SillyTavern 对应条目，并沿用 `source.json` 的现有字段名与语义；Workshop 编辑器只提供表单化输入和严格校验，不建立第二套正文结构。Character 文件保存完整 Worldbook 条目及 Workshop 肖像外层。所有内容文件统一使用根 manifest 的 `schemaVersion`，不各自维护格式版本。

### 10.2 规范构建

管理员批准后，发布构建器：

1. 读取不可变提交快照和已确认 Blob。
2. 生成平台控制的 manifest 字段。
3. 规范化 JSON、Unicode、换行、路径、文件顺序和 ZIP 元数据。
4. 在 manifest `payload` 中生成文件 SHA-256 清单。
5. 使用 Workshop Ed25519 私钥签署域分离的 protected message（固定 context、schemaVersion、algorithm、keyId 与完整 payload），并把签名写入同一 manifest。
6. 写入不可变 release 对象并更新数据库发布状态。

相同规范输入应产生相同内容哈希。归档拒绝绝对路径、`..`、重复路径、符号链接、非法文件类型和超限解压大小。

### 10.3 签名语义

- 所有正式 `.dymod` 必须带 Workshop 平台签名。
- 签名输入固定为 RFC 8785 JCS 规范化后的 `{ context: "daoyuan.workshop.dymod", schemaVersion, algorithm, keyId, payload }` UTF-8 字节；算法固定为 RFC 8032 Ed25519，签名值使用 canonical 无 padding Base64URL。精确 wire 与 reader 顺序以 [`workshop-dymod-format.md`](./workshop-dymod-format.md) 为准。
- 签名证明“该 release 经过 DaoYuan Workshop 发布”，不代表作者持有签名私钥。
- 私钥只存在于发布环境；`.dymod`、Blob、前端和仓库只暴露 public key/key ID。
- 同一时间只有一个 active 私钥用于新的 ReleasePublication；轮换新增 key ID，旧私钥退出 active 后只供已冻结该 keyId 的 publication 确定性重试，相关 publication 全部成功或被明确终止后才可移除。旧公钥永久保留，V1 不实现自动 key revocation。
- `publisherId` 和作者昵称不是签名，也不能用于鉴权。
- 将来客户端可以在不信任下载来源的情况下验证 manifest、文件内容和 Blob 引用。

签名 envelope、key rotation 与 canonical serialization 已在专项文档 [`workshop-dymod-format.md`](./workshop-dymod-format.md) 中锁定；主架构不再维护第二份格式定义。

## 11. 依赖与冲突

### 11.1 必须连接到 core 根节点

没有其它前置的独立 DLC/MOD 可以直接声明：

```json
{
  "dependencies": {
    "daoyuan.core": ">=5.1.0 <6.0.0"
  }
}
```

这只是最短路径，不是每个包的固定字段要求。一个包也可以依赖其它 DLC、MOD 或 CardComponent，只要这条硬依赖链最终到达当前用户角色卡对应的 `daoyuan.core`。`daoyuan.core` 是解析图中的 CardComponent 根节点，不是可下载包，因此无需再设置重复的 `compatibility` 字段。

发布校验和 resolver 都必须拒绝无法沿 dependencies 到达当前 `daoyuan.core` 根节点的孤立 DLC、MOD 或 CardComponent。指向 core 的最后一条边使用 SemVer 范围约束当前识别出的精确 core 版本。

新 PackageRelease 在进入人工审核或发布前，必须至少针对当前受支持的一个 `CardManifest.coreVersion` 完成全依赖求解；若不存在任何可解 core 版本则验证失败。用户在临时方案中启用或切换 release 时，仍针对本地角色卡识别并确认的精确 core 版本重新求解。

### 11.2 两类图节点

解析图包含：

- `CardComponent`：不作为独立下载包。普通组件来自 current component-selection、无 sidecar bootstrap 或 resolver 选择；角色池组件来自受评审 implementation carrier。图中只包含 `proposal.components` 的激活集合；成员条目全部停用但 owner 仍被选择时继续满足依赖，owner 被停用后则退出闭包。
- `PackageRelease`：来自已发布 DLC/MOD，拥有精确 SemVer 与 artifact hash。

DLC/MOD 可以依赖或冲突 `CardComponent`。内置组件也可以声明彼此之间的必需关系或冲突。

`CardComponent` 没有独立 release，但在解析图中的有效版本等于当前精确 `daoyuan.core` 版本。因此所有指向组件的依赖和冲突都使用 SemVer 约束；例如 `"daoyuan.桃花灼灼": ">=5.2.0 <6.0.0"`。

除 `daoyuan.core` 外，每个官方 `CardComponent` 都必须通过硬依赖路径最终连接到 `daoyuan.core`；官方构建流程拒绝孤立组件。具体根链和版本范围由对应版本的 `CardManifest` 声明。

### 11.3 V1 关系类型

第一阶段只支持硬关系：

```json
{
  "dependencies": {
    "daoyuan.core": ">=5.1.0 <6.0.0",
    "dlc:daoyuan.winter": "^2.1.0"
  },
  "conflicts": {
    "mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.old_snow": "<2.0.0"
  }
}
```

- `dependencies`：必需前置，自动进入解析，并先于依赖它的包加载。
- 每个正式 PackageRelease 必须通过依赖传递路径最终到达 `daoyuan.core`；只有没有其它前置承接该路径时才直接依赖 core。
- `conflicts`：命中时解析失败，不能由用户强制忽略。
- `conflicts` 在解析语义上是无向关系：任意一方声明且版本范围命中后，双方同时启用即构成冲突，不要求另一方反向声明。
- 冲突判断不得受声明方、安装先后或加载顺序影响；解析结果保留原始声明方与范围，仅用于诊断和审核追溯。
- 不支持 optional、peer、recommend、provide 或 replace。
- 包间依赖只能指向完整包。
- `dependencies` 与 `conflicts` 固定使用目标 ID 到 SemVer 范围的对象映射；同一目标只能出现一次。没有冲突时 `conflicts` 编码为 `{}`；正式 DLC/MOD 的 `dependencies` 不能是空对象，因为必须存在通往 core 的路径。

### 11.4 版本解析

- 浏览器首次进入 Workshop 消费者界面时读取 signed RegistrySnapshot descriptor，以 Workshop 应用构建产物内置的 Production/Preview 公钥集合验签，再下载 descriptor 绑定的一份完整、压缩、不可变 Registry Index。运行时下载的 key registry 不能扩大浏览器信任根。
- 目录卡片、package/release 详情、可展开的“预览”面板和配置详情共享该浏览器会话固定的 `trustDomain + generation + indexSha256`。公开 SSR 可以独立读取当时的当前 Registry，但水合后的公共文案和交互必须重新投影到浏览器固定 Index；不通过 URL、Cookie、服务端 session 或页面 Lease 与 SSR 强制共享 generation。
- 浏览器会话不追踪 `current.json`，Workshop 内部导航不换代；完整刷新才创建新会话。公开 publisher/作者页面仍属于消费者界面；authoring、review 和 admin 工作台不加入该会话。
- descriptor 有效期固定 7 天。Cloudflare Production 与 Preview 各自的 Cron Trigger 以 `10 */2 * * *` 在每个偶数小时的 `:10 UTC` 补发三条 cleanup lane 中已提交但尚未成功交接的 Outbox、观测 overdue，并向 Registry metadata Queue 发送一条 `scheduled_reconciliation`；Cron 不加载 CardManifest、不直接发布 Registry，也不扫描或执行 Asset/Publication cleanup。Queue consumer 先补偿 ledger pending request，再仅在 descriptor 剩余有效期不超过 24 小时时轻量续签，内容未变时复用 `indexSha256`。2 小时周期在最坏相位下提供约 11 次有效续签机会。两环境各自独立承担本环境维护，不存在 Production relay Preview。浏览器 snapshot 到期后不静默续签或换代，停止变更和求解并保留既有结果只读。
- 每个 trust domain 的专用公共 Cache Storage 最多保存一个已验证 descriptor+Index last-known-good，并在每次会话重新验证；它不保存 LocalSnapshot、actual/proposed、正文、内容 hash 或其它用户派生状态。ReleaseDocument 只使用普通 HTTP cache。
- Index 包含全部受支持 CardManifest、每个公开 package/release 的求解事实和 ReleaseDocument/artifact 身份，不包含 PackageRelease entries/default/order/正文。版本求解得到精确 closure 后才按 hash 加载完整 ReleaseDocument。
- Workshop 消费者 client layout 只拥有一个按需启动的 Worker，在共享会话中运行本地 resolver 与两阶段内容检查；服务端不接收本地开关、匹配状态或临时方案，也不提供运行时求解 API 或 Neon fallback。
- 同一套解析结果中，每个包只能选择一个活跃版本。
- 所有约束必须共同收敛；不能通过并排加载两个版本解决冲突。
- Resolver 只在 `available` package 的 `available` 正式 release 中搜索满足依赖范围、冲突和 core 约束的可行组合；`withdrawn` package tombstone 与 `yanked` release 只能诊断本地历史安装，不能进入新结果或新的 exact pin。
- 不能使用“各节点先贪心选择最高版本，最终冲突就失败”的算法；最高候选导致冲突而较低候选可解时，必须回溯并选择可行的较低版本。
- 求解语义采用 PubGrub 风格的约束传播、incompatibility learning 和 non-chronological backjumping。先排除 withdrawn package、yanked release 与用户 hard exclusion；每步选择剩余候选最少的 package，平局按完整 ID 升序；package 候选偏好为用户 exact pin、当前已安装 exact version、SemVer 降序，并解释非最高候选。当前 exact version 不是 hard pin，因此角色卡/core 升级后必须先搜索 Registry 中的兼容 release，不能被旧 ledger 偏好提前阻断。
- 必选 core、用户 package intent、package 传递依赖和显式 component activation 是 hard roots；显式 component deactivation 是 hard exclusion。受评审 role implementation group 先补全一个 carrier，普通已选组件随后按稳定 ID 作为 soft preferences 逐个尝试保留；某组件与 hard package 目标冲突时允许省略，省略即“停用组件”并进入统一差异。Resolver 不静默卸载 `actual` package。
- Resolver 返回这套稳定顺序找到的第一个兼容方案，不运行全局最小变更优化，也不得宣称结果“最优”；UI 只使用“需要处理”“将更换版本”“建议调整”等面向用户的结果文案，不暴露求解器内部术语。
- V1 PackageRelease 只允许正式 `x.y.z` 版本，不发布 prerelease 或 build metadata。
- 无公共版本、缺失前置、命中冲突或没有完整版本组合时返回可解释失败；版本确定后才由最终图检查依赖循环、core 可达性和加载顺序。
- `semver` 负责范围解析、满足判断和候选版本比较。
- `@dagrejs/graphlib` 负责最终已选版本图、完整循环诊断和拓扑排序；V1 不使用 `dependency-graph`。
- 跨候选版本求解使用 Accepted Route A：固定 Rust `1.92.0`、`pubgrub 0.4.0` 与 `wasm-bindgen 0.2.126` 的 browser WASM kernel；Workshop 只维护 strict Zod/`semver` 离散候选 adapter、稳定偏好和领域原因映射，不手写通用 SAT/CDCL/PubGrub 内核。生成物提交到 `apps/workshop/generated/resolver`，普通 build（Cloudflare/Vercel）不安装 Rust。
- Resolver 的可信候选只来自已验证 Index；默认值、顺序和正文只来自已验证 ReleaseDocument。Index/ReleaseDocument 的发布和浏览器读取都执行固定结构/字节 profile，超过上限失败关闭，不能截断。
- 图节点只包含已经选定精确版本的 PackageRelease 和拟议激活的 CardComponent；版本求解完成前的候选不得混入最终加载图。
- 依赖边决定的先后关系永远优先。当前同时可加载的无依赖节点按 `CardComponent -> DLC -> MOD -> 完整节点 ID 升序` 稳定排序。
- tie-breaker 只保证确定性，不表达语义依赖；作者需要某节点先加载时必须声明 dependency，不能依赖类别或字典序巧合。

浏览器本地生成结构化解析结果，至少包含：

- `daoyuan.core` 精确版本。
- 每个已选择 CardComponent 的 activation membership、派生运行状态，以及继承自 core 的精确有效版本。
- 每个 DLC/MOD 的精确版本。
- release/artifact SHA-256。
- ReleaseDocument SHA-256。
- Blob 资源哈希。
- 确定性加载顺序。
- resolver 与结果 schema 版本。

V1 把上述精确闭包作为当前 Workshop 消费者标签页内存中的临时 lock 使用，仅用于差异预览和检查；不导出、不持久化，也不具有安装效果。未来插件使用 durable lock 或安装登记需要新的 V2 契约。

### 11.5 包内条目顺序

每个 PackageRelease 显式保存两张顺序表：

```ts
type EntryOrdering = {
  worldbookOrder: string[];
  regexOrder: string[];
  styleOrder: string[];
};
```

- `worldbookOrder` 同时包含普通 Worldbook 与 Character 的 `entryId`，因为 Character 最终仍进入 SillyTavern Worldbook。
- `regexOrder` 只包含 Regex `entryId`；Regex 与 Worldbook 不建立无意义的全局交错顺序。
- `styleOrder` 包含全部 CSS 路径；每个 CSS 恰好出现一次，没有 CSS 时为 `[]`。
- 每个相关 `entryId` 必须在对应顺序表中恰好出现一次，不能遗漏、重复或跨类型出现。
- Workshop 编辑器使用 `@dnd-kit` 的 pointer、touch 与 keyboard 输入，以稳定 `entryId` 在 `worldbookOrder` 和 `regexOrder` 两个独立域内排序；mutation 服从整份 draft 的全局 revision CAS，并保留上移/下移控件。`.dymod` 文件名、目录枚举和 ZIP 文件顺序不具有加载语义。
- 内置 CardComponent 的顺序从目标版本 `source.json` 原数组投影，Workshop 不重排用户已有角色卡条目。

第一阶段只生成结果，不把它应用到 SillyTavern。

### 11.6 本地临时方案、统一差异视图与冲突处理

精确交互、隐私和降级契约由 [`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md) 统一维护。本节保留依赖平台需要遵守的总边界：

- V1 用户明确选择完整角色卡 JSON；原始快照只存在于当前浏览器内存，其 coverage 明确只覆盖主世界书与角色 Regex，独立额外世界书、全局 Regex、预设 Regex、运行时和扩展状态保持未验证。Tavern capture 按各采集 facet 的实际成功结果生成 coverage：已采集的全局/预设 Regex 参与只读冲突检查，角色卡声明的扩展参与安装、启用、版本范围与状态检查；只有全部规定 facet 完整时才移除外部作用域未验证提示。
- V1 输入在领域匹配前执行有界解码：UTF-8 文件最多 16 MiB、JSON 深度 32、Worldbook 与 Regex 条目合计 4,096、JSON 总节点 200,000、任一字符串 4 MiB；超过任一项拒绝整份输入，不截断也不上传服务端。
- V1 文件适配器用于本地、自动化测试和 Cloudflare Preview 验证；测试角色卡约定包含本次检查涉及的全量 Worldbook 与 Regex。严格名称协议从 Worldbook `comment` / Regex `scriptName` 恢复精确已安装 PackageRelease；它们作为普通已选节点参与依赖和冲突分析，不推断主动或传递安装来源。
- 临时方案的 `actual` 来自真实本地开关、名称识别出的 exact PackageRelease 与普通组件 current selection；`proposed` 初始与其一致。导入只检查真实版本，不启动会改变方案的搜索；CardManifest/Release 默认只用于对照、显式重置和首次加入内容，不能覆盖用户现状。重新读取后所有已识别 package 都是同一种普通已安装节点，不保存或猜测主动/传递来源；当前 exact version 只是 installed preference，除非用户本次显式选择，否则不是 hard pin。
- CardComponent 与 DLC/MOD 的依赖和冲突只读取完整 owner membership；单个条目开关不参与依赖图，也不能绕过组件级冲突。Package owner 开关只批量重置 `proposed` entries，不改变 package membership；普通 CardComponent owner 停用/激活必须通过 resolver 改变 membership，并同步全关成员或按 Manifest 默认激活。
- 候选在 hard pin、hard exclusion 和未经用户移除的 `actual` package presence 约束内先尝试当前精确版本，再按稳定 MRV/packageId/SemVer 顺序返回第一个兼容方案；不做全局最小变更优化。用户显式选择的 available exact version 形成 hard pin，withdrawn/yanked 或当前固定 Index 不存在的版本不得静默替换。
- PackageRelease 版本变化在内存方案中按稳定 `entryId` 计算：同 ID 保留拟议开关，新增使用新 release 默认，删除从拟议闭包移除，语义替换必须使用新 ID。V1 不保存或应用这次迁移。
- 解析器不得为了得到可行结果而静默移除 package 冲突一方。仍在 membership 中但运行停用的 PackageRelease/CardComponent 继续满足依赖；依赖未选中组件时只能选择当前 Manifest 中物理可寻址的候选。Resolver 不接收或修改单个 entry activation，但接收普通 component hard root/exclusion，并可省略冲突的普通 component soft preference。
- 用户添加、删除、升级或点击“修复依赖”的动作本身授权求解；成功结果原子更新内存 `proposed`，全部直接和传递变化进入同一预览并提供整次动作撤销，不再增加“接受完整修复”状态。无解时不提交部分 closure；保留上一份完整图，仅叠加直接动作与已证明的最小冲突关系。
- 当前未应用动作可以临时区分用户加入与求解器加入，用于解释、撤销和清理。用户卸载 package 或停用普通 component 分别形成 hard exclusion，resolver 不得偷偷重加。repair 可以添加缺失传递依赖、改变未 pin package 版本、移除仅由本次会话求解器自动加入且尚未真实安装的 package，并省略冲突的普通 component soft preference；不能删除或停用任何 `actual` package、覆盖 pin 或撤销 exclusion。
- 目录 package 卡片使用 split `+`：主按钮按 latest 偏好加入但不锁定，下拉列当前 Index 最新三个 `available` exact versions 并在选择后 hard-pin。固定 `available` release 详情只使用普通 `+` 或“切换到 vX.Y.Z”，不再重复版本下拉；同版本显示“已安装/已选择”。锁定、取消锁定和移除从 package/release 详情、预览图节点详情或配置详情显式执行；`yanked` release 没有新增、切换或锁定入口。
- 可展开的“预览”面板不是候选篮子，而是 `proposal` 的单一选择依赖图，并以 `actual` 提供 before 对照。每个 `packageId` 或 CardComponent（含 `daoyuan.core`）只出现一个可视节点；package 节点同时携带当前与拟议的精确 PackageRelease，换版不复制节点，共享依赖由多条入边自然展示。运行停用但仍被选择的节点留在图中；已停用普通组件进入统一差异并从主闭包退出，物理可寻址普通 candidate 进入“未激活组件”并提供“激活”，未选中的受评审 implementation 单列为“其他方案”并提供“切换到”。图采用确定性只读布局，允许平移、缩放、聚焦和选择，不允许拖拽节点或编辑关系，并提供键盘与非颜色状态提示。
- 配置详情是同一状态和依赖图的展开视图，不创建左右窗口、第二面板或另一份 `actual/proposed`。真实本地正文和 PackageRelease 正文差异在同一节点或条目详情中展开。没有精确匹配 CardManifest 的本地角色卡时，只能给出 package-to-package 分析，并用面向用户的提示说明尚未完成 core/CardComponent 检查；用户可在同一面板本地选择角色卡。
- 每个异步动作使用 `sessionRevision + actionId`；更换角色卡、撤销或后续动作后到达的旧 Worker 结果必须丢弃。V1 首次选择角色卡会合并之前加入的 package；更换角色卡会清空调整、锁定、排除与撤销历史后重建。
- 完整结果只有 `valid`、`valid-with-warnings` 与 `invalid`。缺少硬依赖、核心不兼容、互斥、依赖环、PackageRelease 条目闭包矛盾、artifact hash prefix 矛盾、拟议结果仍包含 withdrawn/yanked 节点，或准备调整的组件无法唯一定位时必须阻断；用户修改、PackageRelease 非开关正文变化、外部作用域不可见和与本次调整无关的未匹配内容为 warning。
- `ambiguous` 与 `unmatched` 内置内容原样保留；可靠匹配的其它组件继续工作。浏览器不得根据宽松名称、路径、source ID 或正文相似度创造 CardComponent/PackageRelease 身份；只有 7.3 节严格协议可以定位 Registry 已发布的 PackageRelease。
- CardManifest 正式名称或登记 alias 精确匹配失败时进入 `unsupported-card`；严格 marker 已识别的 exact PackageRelease 仍运行 package-to-package 历史依赖/冲突诊断，core/component 边为 `core-unverified`，候选搜索、添加、升级和 repair 停用。`unsupported-card`、`PACKAGE_RELEASE_NOT_IN_SNAPSHOT`、`snapshot-expired`、网络/资源中断和 `resolution-incomplete` 都是无 verdict，不得冒充 `invalid` 或 `valid-with-warnings`。
- PackageRelease 非开关正文修改只产生 warning；“还原原版”仅恢复 ReleaseDocument 控制的正文、scope、injection 与 Regex 设置，保留 `proposed.enabled`。重置开关默认值是单独动作；两者都只改内存并进入统一差异视图，不改写或导出角色卡。
- V1 不登录、不创建 `configurationId`，不写 Neon、Redis、服务端 session、`localStorage` 或 IndexedDB，不导出 lockfile，不提供应用按钮。目录、详情、预览和配置详情共享的临时状态只随 Workshop 消费者标签页内部导航保留；刷新、关闭或离开该界面后必须重新读取角色卡。
- 浏览器交互会话的 RegistrySnapshot 到期后不静默续签或换代；进行中结果失效，添加、升级、调整和 repair 停用，既有公开内容、本地预览与差异只读保留。完整刷新后仍需重新选择角色卡。
- 未来 V2 插件把 Mod 世界书安装到插件统一管理的额外世界书；不新增、改写或删除主世界书词条，只有限控制安全匹配条目的开关。Mod Regex 安装到角色级并由插件管理，其它作用域 Regex 只读。应用前必须重新验证仍是生成预览的同一次本地快照。

## 12. 数据与存储边界

### 12.1 Git 与 Catalog Data

版本控制保存官方事实：

- `CardManifest`
- `CardComponent` 定义
- 稳定 `entryId`
- 每个 core 版本的 `SourceBinding`
- 源定位与内容哈希验证输入

这些数据跟随 DaoYuan 角色卡源数据构建，并通过显式 workspace export 提供给 Workshop。不得把官方映射改成只能在生产数据库中手工维护的隐藏状态。

V1 的官方组件清单与登记边界以 [`workshop-card-components.md`](./workshop-card-components.md) 的 D21 为准（最多十五个组件，含 `daoyuan.core`、基础兜底、MVU/修真/机缘专项、创作器与 Realm/Encounter 组件）；其它内置内容不得在运行时自动拆分新组件。

公开 RegistrySnapshot 是 Git CardManifest 与 Neon 正式 PackageRelease 的确定性派生投影，不成为第三套事实源：

RegistrySnapshot descriptor、Registry Index、CardManifest 与 ReleaseDocument 的已发布 strict v1 精确 wire 统一见 [`workshop-registry-wire-v1.md`](./workshop-registry-wire-v1.md)；当前 writer/reader 均支持 v1，后续版本必须保留仍被 Registry/history 引用的 v1 reader。本节只维护平台所有权与生命周期语义，不复制字段定义。

- 正式目录 mutation 由单写者/CAS 生成新的单调 generation，先写入并验证 Index、ReleaseDocument 与 artifact，最后原子切换 signed `current.json`；失败继续公开上一代。
- Index 是单一、压缩、完整的求解与目录摘要，使用 hash-addressed immutable URL；CardManifest 保留完整本地匹配事实，PackageRelease 只投影求解/轻量展示与内容 locator。
- 每个精确 PackageRelease 的 entries、默认、顺序和非二进制正文进入一个独立 ReleaseDocument；`.dymod` 和图片仍独立按需读取。
- public 列表、搜索、作者页、版本历史、详情首屏与浏览器 resolver 读取同一套物化 Index schema 和发布事实。公开 SSR 可按请求读取当时的当前 generation；浏览器消费者会话则在目录、package/release 详情、预览和配置详情之间统一固定另一代。服务端不根据用户状态动态裁剪目录，也不在请求时从 Neon 组装第二套公开投影；浏览器会话不通过 Lease、URL、Cookie 或 session 与 SSR 强制共用 generation。
- descriptor、Index 和 ReleaseDocument 都使用独立 strict 版本化 schema、确定性编码、hash/signature 链与固定资源预算；未知未来版本失败关闭。

Registry 发布只有一条领域路径：ReleasePublication Workflow 直接提交正式 release mutation；其它 metadata mutation 原子 prepare 现有持久 Registry request，并在事务提交后向每环境唯一的 metadata Queue 发送 wake-up。Queue 不是另一份领域队列：FIFO、单写者 lease、failure lineage 与 generation/CAS 仍由 Registry ledger 拥有。成功的 active Cloudflare deployment 发送 CardManifest drift wake-up；双小时 Cron 只发送 pending-request/descriptor-renewal reconciliation；有界 consumer 最终都复用串行 publisher 和原子 `current.json` 切换。旧 Registry maintenance HTTP route、Vercel Cron/Preview relay 与 `registry:publish:*` CLI 已删除。`development` 与 Preview 共用 Neon/R2 及 Preview Queue；Cloudflare Production 与 Preview 仍完全独立。缺失 `current.json` 是未初始化状态，合法空目录也必须发布 signed RegistrySnapshot。

正式 release 的 Registry 可见性不另存 release-state 镜像。治理读取直接证明唯一的
`succeeded release_published request → published snapshot → verified release_document object`
闭包，并从 immutable snapshot 取得首次可见时间；request、object、snapshot、head CAS 与 R2 pointer
仍是原子发布的真实账本。Registry source 的 current v1 codec 同时拥有 encode/decode 的 32 MiB
canonical UTF-8 上限，数据库不以 `jsonb::text` 或镜像长度列冒充 RFC 8785 字节身份。

### 12.2 Neon PostgreSQL

Workshop 的 PostgreSQL provider 固定为 Neon。Neon PostgreSQL 是以下数据的事实源：

- Workshop 发布者资料及其最新 Discord 展示快照。
- Workshop RBAC 与发布限制。
- package 身份与所有权。
- authoring draft、结构化 entry 和文本字段。
- 不可变 ValidationSnapshot、版本化 ValidationRun 和逐规则报告。
- submission、逐版本 ApprovalDecision、ReleasePublication 及每次发布尝试。
- release、依赖、冲突、签名元数据和正式发布状态。
- 管理员备注、处罚和审计日志。

需要唯一性或原子发布的数据必须使用数据库约束与事务，不以 Redis key 约定代替。

持久化采用混合模型：

- package 身份、所有权、PackageRelease、依赖、冲突、审核决定、ReleasePublication、发布尝试、权限、软删除、Blob 引用和审计使用规范化关系表、外键、唯一约束与事务。
- Worldbook、Regex、Character 正文、可变草稿以及不可变 validation/submission/release 内容快照使用带显式 `schemaVersion` 的 JSONB，并在进入领域层时通过对应 Zod Schema 严格验证。
- WorkItem 只保存 `draft | awaiting_review | rejected | approved | published` 的业务生命周期；publication `pending | running | failed`、派发 lease 与 provider run 由 ReleasePublication/attempt ledger 拥有，Dashboard 的 `publishing | publish_failed` 是读取时投影，不双写 WorkItem。
- Validation ruleset 由部署代码拥有，数据库只持久化 `rulesetVersion` 和实际 run/report/submission lineage；不保存 ruleset descriptor、manifest hash 或 evaluator registry。
- 不把 SillyTavern 条目的大量可演进字段拆成数据库列；需要检索或约束的稳定业务字段才投影为关系列。
- 已发布 release 与审核提交快照不可变，不在数据库中原地迁移；可变草稿按既定 lazy migration 规则在下一次成功写操作中事务性保存为当前 schema。
- 高频草稿保存保留整份 Draft Envelope 作为 immutable base，并以固定字段、relations、README、ordering、assets、单 entry 与单 style 为 owning slice；父行只推进全局 revision、materialized hash/bytes 与 updatedAt。初始 base hash/bytes 必须与初始内容身份相等；slice insert/update 必须和父行 CAS tuple 同属当前 PostgreSQL transaction，revision 与 updatedAt 必须匹配，既有地址只能递增，业务删除写 tombstone，只有父行级联删除才能物理删除 slice。父行 revision 的 deferred constraint trigger 要求提交前至少存在同事务 current-revision slice；ValidationSnapshot 在数据库门禁中从 base 加全部 slice 物化当前 Draft 后，才继续执行原 lineage、source hash、asset source 与 trusted catalog 检查。
- 审核队列摘要是数据库拥有的有界派生投影，不是第二份 submission 内容事实。projection 引入前的历史行只允许在显式 phased backfill 中从仍受约束的 immutable submission content 执行一次 `NULL -> deterministic current envelope` 物化；该操作不得改写 content envelope、hash、snapshot/validation lineage 或其它 submission 字段，失败必须回滚并恢复 immutable trigger。projection 一旦存在即随 submission 不可变；未来版本由 reader 显式迁移，不能借 schema 升级重写历史 submission。
- 图片规范化的账户级与全局并发槽由 PostgreSQL permit 行和唯一约束拥有；permit 与 upload-intent lease ID 一一绑定，
  其有效性直接截止到该 intent 唯一的三分钟 `uploadDeadlineAt`，不再拥有独立 TTL 或续租策略。图片规范化计算与
  canonical plan 只能在 permit admission 成功后开始；过期 permit 可按父 intent deadline 回收，任何最终状态写入仍须通过原
  upload-intent lease ID 与同一个 deadline fence。
- 图片和 `.dymod` 二进制不进入 Neon；数据库只保存对象引用、内容哈希、媒体元数据和引用关系。

用户角色卡、LocalSnapshot、匹配结果、临时方案、临时 lock、当前开关和预览正文都不得进入 Neon。`workshop_configurations` 表已删除；保留的 `/workshop/api/configurations/**` 只返回固定退役响应，不读取配置数据。

Tavern 本地 apply 的普通 CardComponent membership 不属于 Workshop 服务端配置。Scripts 在禁用的 `DaoYuan Workshop · Installation Ledger` 世界书控制条目中，以独立 `daoyuanWorkshopComponentSelection` Envelope v1 保存 `coreVersion + cardManifestHash + selectedComponentIds`，并与 package ledger 的 `installationId + revision + planHash` 同步 CAS 写入。这个 sidecar 只接受 current v1；空 selection 合法，缺失 selection 走当前 Manifest bootstrap，core/hash 不匹配则清空旧的可选组件选择，并复用普通 resolver 从当前 Manifest/Registry 重新协调 package 与组件依赖。package ledger 的当前 exact-image 形状直接成为唯一 Envelope v1；reader 不再接受旧 v1/v2 形状或原 v3 tag，不做 migration、回填或 grandfather。component-selection 同样不增加历史 reader，未知或损坏输入失败关闭。

每个 profile 拥有独立的 8 MiB PostgreSQL 可变草稿逻辑配额：

- 只计算该 profile 拥有的全部 MOD 可变 draft，把版本化 Draft envelope、Worldbook/Regex/Character 字段、README、CSS 和其它草稿文本规范编码后的 UTF-8 字节相加；新增或替换图片的 private 二进制只计入 Blob 配额，从 `baseReleaseId` 继承的 public 图片不计入个人 private 配额。
- ValidationSnapshot、ValidationRun、submission、release、审核、索引、关系行和数据库物理开销不计入个人草稿配额。官方 DLC 没有个人 owner，其草稿也不计入某个 admin 的个人 PostgreSQL 配额。
- 8 MiB 是稳定的逻辑 payload 上限，不使用 `pg_database_size()`、压缩率、TOAST 大小或 Neon 账单值计算个人占用。
- 每次草稿 mutation 在同一事务中按“当前总量 - 旧 payload + 新 payload”检查并更新 profile 用量；必须与 draft revision CAS 一起成功或一起失败，不能先保存超额内容再异步修正计数。
- 超额时保留浏览器本地未保存内容并返回明确的 quota finding；校验通过不能绕过写入配额。

完整校验另有每个校验发起账号 32 份／256 MiB 的临时快照额度。只统计关联草稿
`frozen_at IS NULL` 且工作流 `status = 'draft'` 的快照；应用准入、清理目标计算与
数据库插入约束采用相同范围。排队或运行中的快照占用额度且不能清理，已结束快照
继续按现有保留期和批次清理。提交冻结后自然退出这份临时额度，审核打回和发布历史
原样保留；新修订草稿重新计入，不新增额度释放流程或历史归档。单份 16 MiB、
账号两个活动校验及 5 分钟 12 次限制独立保留。频率限制、活动校验容量与临时快照额度
错误分别返回明确原因；快照额度不足不附带保证等待即可恢复的重试时间。

Production 与 Preview 使用两个独立的 Neon 数据库和两条独立连接配置。运行时只注入当前部署环境的数据库连接，应用不实现跨环境连接、动态数据库选择或 Production/Preview 联表查询。两个数据库使用同一套 schema 定义，但迁移分别执行、分别记录；Preview 迁移或数据损坏不能影响 Production。

数据库访问和迁移工具固定为 Drizzle：

- `apps/workshop` 直接依赖 `drizzle-orm` 与 `@neondatabase/serverless`，通过 Workshop 自己的 repository/adapters 使用 Neon；数据库代码不进入共享 Catalog package。
- `drizzle-kit` 是 Workshop 的开发依赖。TypeScript table schema 是 Drizzle
  能忠实表达的关系结构声明源；版本控制的 integrity SQL 拥有 PostgreSQL
  functions、constraint triggers 与 deferred cross-row invariants；catalog
  contract 另行盘点 owner、对象 ACL 与 default privileges。当前 SQL 不生成
  `GRANT`/`REVOKE`，不得把它描述成另一套 role policy。
  Workshop 已上线，生成并提交 Git 且应用到 Production 的 SQL migration、journal、snapshot
  lineage 与 identity 是不可变部署历史。后续只追加 forward migration，并按需要执行
  expand/backfill/validate/contract；pre-launch 原子 rebaseline 只记录发布前已完成的收敛，不能作为
  新变更或 Production 重置的依据。禁止只在数据库控制台
  手工改表后再反向猜测代码结构。
- Workshop 首次公开发布前的 migration 基线收敛已获得有条件的两环境执行授权，
  详见
  [`2026-07-27-workshop-prelaunch-database-rebaseline.md`](../decisions/2026-07-27-workshop-prelaunch-database-rebaseline.md)。
  2026-07-27 09:41:06 UTC 的只读观察显示 Preview 已有 38 行分布在 19 张
  Workshop 表；Production 的版本、journal 与行数仍未核验。两库内测数据已
  获准丢弃，但任何外部重建都必须先完成事故凭据轮换和本地全门禁、冻结
  writer，并在动作紧邻之前分环境重新只读核验身份、PostgreSQL version、
  journal 与行数。先完成 Preview 全验收，再处理 Production；目标不符立即停止。
- Next.js 运行时只读取 pooled 连接：Production 使用 `STORAGE_PROD_DATABASE_URL`，Preview 使用 `STORAGE_PREVIEW_DATABASE_URL`。数据库 client 必须通过普通的 lazy `getDb()` 工厂创建，不能在模块顶层因为缺少环境变量而让 `next build` 失败，也不使用 JavaScript `Proxy` 包装 client。
- 环境为 `development` 或未设置时只允许使用 Preview 连接（Cloudflare 线读取 `DAOYUAN_ENVIRONMENT`，历史 Vercel 线读取 `VERCEL_ENV`）；本地开发不得回退或动态选择 Production 数据库。
- `drizzle-kit migrate` 只读取对应环境的 unpooled 连接：Production 使用 `STORAGE_PROD_DATABASE_URL_UNPOOLED`，Preview 使用 `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED`。运行时请求不得读取 unpooled 凭证。
- 迁移目录只有一份，两个数据库分别通过自己的 Drizzle migration journal 记录已应用版本。Production 和 Preview 不维护两套手写 SQL 分支。

Workshop workspace 提供不可缓存的显式命令：

```text
db:generate
db:check
db:verify-rebaseline
db:verify-rebaseline:pg17
db:preflight:preview
db:preflight:production
db:verify-remote:preview
db:verify-remote:production
db:rebaseline:preview
db:rebaseline:production
db:migrate:preview
db:migrate:production
```

`db:generate` 根据 table schema 生成可审查 SQL；`db:check` 检查 migration
history 冲突；`db:verify-rebaseline` 从固定旧 commit 的独立临时目录重放并逐
对象比较当前完整 journal 产生的 catalog；`:pg17` 变体只使用本地预缓存、固定 digest
的无网络 PostgreSQL 17 容器验证目标 major，绝不连接远端。两个
`db:migrate:*` 只把已提交 migration 应用到指定数据库。禁止使用
`drizzle-kit push` 修改 Production，也禁止在 `next build`/`vinext build`、
Cloudflare/Vercel 部署构建入口、应用启动、普通请求、`pnpm dev` 或 Turbo
可缓存任务中隐式执行
migration。

Workshop 发布前基线收敛，以及发布后仅限灾难恢复或已确认可丢弃环境重建的恢复流程，只有两个固定环境的根入口：
`pnpm workshop:db:rebaseline:preview --destructive-reset [--apply]` 与
`pnpm workshop:db:rebaseline:production --destructive-reset [--apply]`。workspace operator 归
`apps/workshop/tooling/database` 所有；根脚本只通过对应的隔离 environment 精确转发，不在根
workspace 复制 provider、catalog 或对象账本逻辑。命令默认只读，并把 Neon、PostgreSQL、
journal/catalog、连接/事务、逐表行数、Cloudflare Worker/Hyperdrive/Workflow/deployment、
对应环境两个 R2 bucket 的完整分页 inventory，以及 Registry 与数据库外部对象 ledger 组合成
一次 go/no-go 证据。只有进入该恢复 operator 时，`--destructive-reset` 才是必需且唯一的 operation；
缺少该 flag 或传入旧 `--asset-in-place` 都直接拒绝。该命令的存在不表示任何已 provisioned 环境应当
重置，也不能替代正常的 forward migration。dry-run 只采证，只有同时显式传入 `--apply`、目标环境
满足灾难恢复或可丢弃重建条件且另行授权后，才执行完整 R2 purge、database reset、fresh apply
完整已提交 journal、Registry 重建与验证。
两条命令都不能由 build、deploy、应用启动
或 migration runner 隐式调用；
Production 入口存在不代表已获得 Production apply 或部署授权。

operator 内部的证据采集、门禁判断、错误投影和步骤编排由环境无关的 rebaseline 模块实现；
`rebaseline-preview.ts` 与 `rebaseline-production.ts` 分别固定 Neon、Cloudflare 和旧
lineage/catalog 身份。这只是代码复用，不是可在命令行动态选择环境的通用清理器；不得复制
第二套流程，也不得让某个环境命令、`--target` 或环境变量切换到另一环境。Production 必须在
Preview 完成验收后重新核验其资源、source fingerprint，并获得单独授权。

Preview 与 Production 的 database、Worker、Hyperdrive、Workflow 和 R2 bucket 分别配置。
operator 用数据库内版本化 control record、环境唯一 advisory lock、database default
read-only 与 fresh-connection readback 持久化维护 fence；恢复运行必须匹配同一环境、endpoint、
role、Cloudflare account/resource、migration tree、catalog 和初始 R2 inventory。显式的
destructive-reset 路径在破坏性
边界前紧邻确认 active Workflow、non-idle connection、open transaction 和数据库非终态 work
均为 0，并完整分页枚举两个固定 bucket。对象先于数据库删除的顺序、partial failure、恢复
checkpoint 与不可逆边界由
[`2026-08-13-workshop-database-consolidation-rebaseline.md`](../decisions/2026-08-13-workshop-database-consolidation-rebaseline.md)
的 operator runbook 定义。不得把命令改成接受动态 target 的通用清理器，也不得使用模糊
prefix、glob 或未展开变量决定删除范围。

R2 purge 完成前绝不删除数据库；target baseline 完成后必须先回读 100% traffic Worker 的
catalog compatibility tag，匹配后才进入 Registry write window。该 window 只允许现有 Registry
publisher 所需表写入，其余 Workshop 表用 statement-level DML/TRUNCATE guard 继续 fail
closed。成功后重新认证 database/Registry/R2 与公开运行时，最后才移除 control/guards 并恢复
数据库默认可写。再次执行已完成环境只返回 `idempotent-verify-only`，不会重复 purge/reset。

仓库/PGlite/PG17 的 raw target catalog hash 与远端 provider-neutral runtime hash 分开固定：
前者用于 Worker compatibility tag，后者只剥离 provider-local owner/ACL 后比较结构；实际
owner、ACL 和 default privileges 必须由独立安全策略核验。所有 rebaseline CLI 失败统一为稳定
且脱敏的 code/stage/cause codes，并在内存异常链中保留 provider 原因及 operation/cleanup 的
`AggregateError`，不得用空 `catch`、无条件 fallback 或 cleanup 忽略吞错。

2026-08-14 Cloudflare Preview 完成过当时基线的真实 rebaseline、兼容 Worker 部署、空 Registry
重建和正常验收；该记录是发布前历史证据。2026-08-29 single-baseline amendment 随后在本地改变了
migration tree 与 catalog compatibility tag，但该 amendment 当时没有连接或改写 Preview/Production，
因此它只描述当时尚未完成的发布前 cutover，不能继续作为现行 reset 要求。

Workshop 后续已发布；首个发布源码、Scripts release、database journal/migration hash、catalog manifest
与 Worker compatibility tag 已固定在
[`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)
的 shipped-baseline inventory。任何环境是否实际处于该 lineage，必须通过自身的 journal、catalog、Worker
version/tag 与 Registry readback 判断，不能由旧段落推断。已承载发布历史的 Production 差异使用追加
forward migration 修复；只有另行授权的灾难恢复或已确认可丢弃环境重建才能进入上述
destructive-reset operator。发布时 lineage 恰好为两项是一项冻结事实，不是把未来完整 journal 永久
限制为两项的运行时契约；migration contract、runner、current-lineage verifier 与恢复 operator 始终读取
完整已提交 journal。

常规迁移顺序固定为：生成并审查 SQL、执行 Preview migration、验证 Preview、再由操作者显式执行 Production migration。Production 命令不得因 Git push 或 deployment 自动触发。迁移 runner 必须先核对目标 major、schema 与 journal lineage，持有 session advisory mutex，设置 lock/statement/idle-in-transaction timeout，并按单条 migration 事务提交。Workshop 已上线，后续变更采用 forward-only 的 expand/backfill/validate/contract 方式。发布前 direct rebaseline 的原子 lineage/证据与独立远端授权要求只保留为历史操作记录，不再与普通 migrate 混用，也不再授权新的 Production 重基线或自动 down migration。

四个 phase 的 statement ownership 固定为：

- `expand` 只增加旧 writer 可忽略的 nullable column、新 table/index、兼容旧值的 `NOT VALID` constraint，以及尚未接管既有行为的新 function/trigger；
- `backfill` 只补缺失值，必须保留并发或较新 writer 已写入的合法值；临时 disable/enable immutable trigger 只允许在同一事务和已冻结 writer 的维护窗口中成对出现；
- `validate` 在旧 writer 已退出或保持冻结后增加严格 `NOT VALID` constraint、执行显式数据 precondition 和 `VALIDATE CONSTRAINT`，不得同时收紧 column nullability 或替换旧 constraint/trigger；
- `contract` 才执行 `SET NOT NULL`、旧 constraint/trigger drop、validated replacement rename 与最终行为切换。

Drizzle snapshot 只记录其格式能够表达的 table、column nullability、constraint
名称/表达式和 index；当前 snapshot 格式没有 PostgreSQL `convalidated` 位，不能
伪装成能够表达 `NOT VALID -> VALIDATE` 的过渡事实。该状态由版本控制 SQL、
逐 phase PostgreSQL/PGlite upgrade tests 与最终 current-lineage catalog gate
共同拥有；最终 lineage 必须保持 0 个未 validated constraint、0 个 disabled
trigger 和 0 个 invalid/unready index。

Trusted catalog 的性能身份由 `workshop_trusted_catalog_identity` 拥有，使用非回滚
sequence 的事务性 revision 与目录依赖表的 statement triggers。完整目录只在身份变化时
重建，权限和审核状态不缓存，现有 catalog hash/stale 判定不变。其 expand/backfill/contract
全部完成后新应用才能通过末端 compatibility gate；不能在空 singleton 上提前启用 trigger。
完整依赖闭包、rollback/不同数据库隔离与验证见
[`workshop-hot-path-performance`](../compose/spec/workshop-hot-path-performance.md#trusted-catalog-identity)。

本次首次公开发布前已经授权的 drop/rebuild 仍可在同一 writer freeze 窗口连续
执行全部 phase，但不能把它们重新合并为一个伪 `expand`。runner 在每个 phase
后独立提交；后续 phase 失败时必须保持入口冻结，修正后从已验证 journal prefix
继续，不能把中间状态开放给旧应用。session advisory mutex 只串行 migration
runner，不代替应用、Cron、Workflow、maintenance 与 deployment freeze。

Production 数据库使用 Neon Free 提供的时间点恢复，恢复窗口在 Neon 控制台中保持为免费方案允许的最大值。该能力的真实上限是“最多 6 小时或累计 1 GB 数据变更量，先达到者为准”，因此它只是 V1 的有限事故恢复手段，不是固定 6 小时的备份 SLA。V1 不增加付费定时快照、定期 `pg_dump` 或站外备份系统。

Production 恢复只能由操作者在 Neon 控制台显式执行。误删数据或错误 migration 发生后，应先用 Neon 的恢复预览检查目标时间点和受影响数据，再决定恢复；Workshop 应用、构建、部署和 migration 命令均不得自动触发恢复。执行 Production migration 前，操作者必须确认时间点恢复仍已开启并理解当前有效窗口可能因 1 GB 变更上限而短于 6 小时。Preview 数据库只做尽力恢复，不承担 Production 恢复目标；即使灾难恢复最终选择重建，也必须先完成 fresh per-environment preflight、明确现有数据处置，并对该次破坏性操作取得单独授权。

### 12.3 Blob 对象存储

Workshop 对象存储 provider 固定为 Cloudflare R2（历史 Vercel 线仍以 Blob adapter 构建）。Production 与 Preview 各使用一个 public bucket 和一个 private bucket，共四个彼此独立的 bucket：

| 环境 | public bucket | private bucket | 只挂载到该环境的 binding |
| --- | --- | --- | --- |
| Production | `daoyuan-workshop-public` | `daoyuan-workshop-private` | `WORKSHOP_PUBLIC_OBJECTS`、`WORKSHOP_PRIVATE_OBJECTS` |
| Preview | `daoyuan-workshop-preview-public` | `daoyuan-workshop-preview-private` | `WORKSHOP_PUBLIC_OBJECTS`、`WORKSHOP_PRIVATE_OBJECTS` |

两个环境都以同名 `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` 注入当前环境 public bucket 的 canonical origin，但值必须分别指向各自 bucket；本地 development 只使用 Preview 值。它是用于构建计划冻结、公开 URL 编译与 artifact 闭包复验的运行时信任配置，必须是没有 path、query、fragment 或尾部 `/` 的 canonical HTTPS origin。应用不得从 bucket/binding identity 或某个对象返回的 URL 推导该值，也不得在变量缺失或无效时跨环境回退。

四个 bucket 分别挂载到对应环境的 Workshop Worker R2 binding（`WORKSHOP_PUBLIC_OBJECTS`/`WORKSHOP_PRIVATE_OBJECTS`）；public bucket 使用 R2 custom domain（Production 为 `workshop-objects.daoyuan.mayuworld.com`），不使用 `r2.dev`。它们与现有角色卡图片和 Scripts 使用的 R2/CDN 显式发布管线相互独立；Workshop 运行时上传不得写入或复用现有 release bucket。R2 访问凭据值只存在于 Cloudflare Workers 环境配置，不写入仓库或架构文档；运行时不支持 private bucket alias、fallback 或第二 binding。

private Store 保存：

- 草稿中新上传或替换后生成的规范 private 图片，以及 submission 对这些对象的不可变引用。
- 必要的审核快照或派生预览资源。
- Patch 1 目标中的正式签名 `.dymod`；当前 V1 public artifact 只保留到逐环境
  迁移和 cleanup 完成。

public Store 保存：

- ReleasePublication 按内部 package/release 命名空间规划的正式目标图片，以及最终确认后永久保留的正式图片。

数据库保存 Store identity、对象键、稳定 provider object identity、正式图片
公开 URL、哈希、大小、媒体元数据和引用关系，不把图片或 `.dymod` 二进制写入
PostgreSQL，也不持久化 private artifact 的短期签名 URL。

正式图片与 `.dymod` 以不可变 release 为对象归属边界，但分属不同 Store：

```text
public Store
└─ packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp

private Store
└─ packages/{packageRecordId}/releases/{version}/artifact.dymod
```

部署环境通过各自唯一的 bucket binding 选择物理 bucket，pathname 不再重复包含 `production/` 或 `preview/`，bucket identity 仍是对象身份的一部分。`packageRecordId` 来自 WorkshopPackage 的内部 UUIDv7 主键，`version` 来自已验证的 release；两者均由服务端提供，不能借展示标题或任意输入逃逸前缀。公开 package ID 不作为存储路径段，因此首发失败后删除并重新使用相同 slug 也不会复用旧命名空间。同一 release 内相同哈希只写一个图片对象，不跨 release 复用对象。发布后不原地覆盖任何 pathname。

private bucket 的写凭据只存在于 Worker binding。浏览器只把有界 source body 发送给当前环境的 Workshop Route Handler，不能取得 R2 PUT capability、bucket identity 或 pathname；private exact-object presigned capability 仅用于已经授权的读取。业务代码只提供 package、release、draft、submission 或对象 ID，由统一路径策略生成 pathname，不能从请求或用户输入选择 Store、环境或完整 pathname。

Production 构建器只接受 Production Neon 中已验证的 source binding，并只能从 Production public Store 的 `baseReleaseId` 对象或 Production private Store 对象读取；正式图片发布到 Production public Store，Patch 1 正式 `.dymod` 发布到 Production private Store，Preview 同理。由于 Preview 与 Production Worker 只挂载各自环境的 bucket binding，Preview 运行时在凭证层无法读取或改写 Production 对象。

Preview 使用独立签名密钥和 `keyId`，不得持有 Production 发布私钥；bucket 隔离不能代替发布签名密钥隔离。

按 package/release 前缀遍历适合运维核对和定位对象，但用量、配额和引用统计仍以 Neon 保存的 `byteLength` 与引用关系为事实源，不能仅靠对象存储 `list()` 结果计费或判断可删除性。作者上传通过 Workshop intent/normalize endpoints 完成，所有权、短期配额预留、大小、类型和最终引用均由 Neon 记录与校验。

草稿区与正式发布区使用不同访问边界：

- source upload 只在 Workshop invocation 内存中存在，intent 从创建起最多接收 3 分钟；完整 body admission 后立即释放 declared source reservation。plan 前取消或失败立即释放未转换的 8 MiB headroom；plan 后失败统一标记 `pending_delete` 并交给 Asset GC Queue，exact object bytes 持续计量到 R2 `DELETE + HEAD` 确认不存在后再释放。
- 作者草稿与冻结 submission 可以引用经服务端验证的两种来源：本 package `baseReleaseId` 已有的 public 正式 WebP，或本草稿新增/替换的 private 规范 WebP。浏览器不能把任意 public URL 声明为继承资源。
- 作者和管理员只能通过 Workshop 会话鉴权后的接口预览 private bucket 对象；继承图片本身已经是对应历史 release 的公开资源，但编辑器仍以资源身份展示，不暴露可编辑 URL 字段。
- 审核批准后，发布构建器按冻结来源从当前环境 public/private Store 读取并重新验证对象，把每个实际使用图片的相同字节写入 public Store 的新 release `packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp`，把 `.dymod` 写入 private Store 的同一逻辑前缀 `artifact.dymod`，再生成只引用这些新 public 图片 URL 的签名 manifest。
- private 规范草稿对象失去最后引用和短期 ready owner 后立即进入 Neon 两阶段 GC；Queue consumer 在 provider I/O 前重新验证零引用与 identity。仍被草稿或 submission 引用的对象不回收，正式 public 图片和 private `.dymod` 都永不进入草稿回收流程。
- private pathname 或临时访问地址不得进入 `.dymod`、公开 API、HTML 缓存或审核日志正文。

### 12.4 Redis

Redis 不是 Workshop 权威数据库。将来只用于：

- 限流。
- 短期上传授权。
- 缓存。
- 幂等键或任务锁。
- 有 TTL 的临时处理状态。

Redis 丢失不能导致 package、release、审核、Workshop 角色或 Blob 所有权丢失。

## 13. 审核与管理员功能

每个 MOD 与 DLC 的每个版本都必须走完对应审批。管理员界面至少提供：

- 待审版本队列、过滤和 submission 状态。
- 与上一已发布版本的结构化 diff。
- Worldbook、Regex、Character、README 和设置的静态查看。
- Blob 图片元数据和安全预览。
- 依赖版本范围、`daoyuan.core` 根可达性、冲突链和循环检查。
- 与 submission 同源快照对应的完整 ValidationRun、逐规则报告、定位和过期状态；审核页面不得另跑一套不同规则冒充作者看到的结果。
- 批准、驳回、withdraw/restore 整个 MOD/DLC、yank/restore 精确 PackageRelease，以及审计备注。
- 已批准发布任务的运行/失败状态、每次尝试的人话错误摘要，以及按既有 MOD/DLC 审核权限执行的幂等重试。
- 发布者状态、历史处罚和 release 历史。
- DLC 创建，以及官方 CardComponent/binding 的查看、校验和变更评审入口。

审核详情首屏是有界 overview，不携带完整 frozen content、全部 findings、diff bodies、Blob ID 或内部 hash。relations、entries、README、styles、assets、validation findings 和 rejection feedback 按独立 section/页读取；finding page 最多 100 条。单个 README/entry/style 的 React 页面只显示有界预览，完整原文使用绑定 exact submission 且重新执行 reviewer 权限检查的 no-store raw 响应。审核图片必须在任何字节发送前完成冻结 SHA-256 和长度验证，再从同一已验证 buffer 流式输出。

新页面可显式请求 `include=initial-sections`，首屏复用一次已验证 submission 附带上述既有
分区的有界第一页，并预填原 actor-scoped 客户端缓存；普通 GET 和后续 metadata refresh
仍是原小响应。V2 的 optional 字段与旧服务器回退只解决混合部署，不新增分区语义或跨用户缓存。
完整 diff 按需生成，同请求图片存储读取复用已经验证和检查权限的 submission。

批准操作必须再次验证当前管理员权限和提交快照哈希，避免审核期间内容被替换。

批准成功只创建不可变 ApprovalDecision 与待执行 ReleasePublication，不提前创建公开 PackageRelease。发布失败保留批准和完整尝试历史；重试前再次验证当前操作者权限，但不重跑人工审核或替换 submission。原始异常、凭证和内部 pathname 只进入受限日志，作者界面只显示可理解的技术状态与是否正在等待管理员处理。

审核权限不要求职责分离：拥有当前有效 `moderator` 或 `admin` 角色的作者可以审核自己拥有的 MOD；当前有效 admin 也可以审批自己创建的官方 DLC。审核记录仍必须保存 reviewer profile、角色、submission hash 与操作时间，不能因为自审省略审计。moderator 不能因为可以审核 MOD 而获得 DLC 审批权限。

### 13.1 未发布 package 硬删除

- 是否允许硬删除只取决于 package 是否曾产生正式 release，不取决于它是否已经提交、进入待审或被驳回。
- 从未发布的 MOD 可以由 owner 永久删除。删除以 package 根记录为边界，在同一个数据库事务中通过外键级联删除 draft、submission、人工审核和其它仅属于该 package 的关系记录。
- 删除整个未发布 package 不新增 withdrawn 状态，也不保留审核墓碑或空 package shell；删除完成后释放该 owner 名下的 `slug`。
- 数据库级联只删除 Neon 记录和 Blob 引用。private Blob 二进制仍由既有零引用标记与延迟垃圾回收处理，HTTP 删除请求不得同步遍历和删除对象存储。
- 若首发 ReleasePublication 已经规划或写入 public 对象，硬删除事务必须先把其完整 ReleasePublicationObject 清单复制为独立 BlobCleanupBatch/BlobCleanupItem；cleanup 记录不以 package 为级联父记录，并保存环境/Store、pathname、已知哈希/长度及关联 `workflowRunId`，随后才能级联删除 package 领域记录并释放 slug。
- 硬删除会原子使未完成首发失效。后续发布步骤必须把“package/publication 已删除”视为不可重试终止；cleanup 等待关联 Workflow 结束后再按完整清单删除并确认对象不存在。Publication Queue 的正常 continuation 发送同一 current payload 后确认当前消息，active Workflow 每 60 秒检查一次；两小时 Cron 只补发已提交但尚未交接的 Outbox 并观测逾期，不决定正常清理时延。内部 `packageRecordId` 永不复用，因此清理延迟不会阻塞同一 owner 重新使用 slug，也不会误删新 package 对象。
- 硬删除与最终 PackageRelease 事务使用同一数据库互斥条件：正式 release 先创建则删除失败；删除先提交则旧 Workflow 永远不能再创建 release。已正式发布 public 对象不进入 cleanup，管理员软删除也不会触发 Blob 清理。

### 13.2 已发布 MOD/DLC 软删除

- 只要 package 已产生过至少一个正式 release，V1 就禁止硬删除或释放 `slug`。管理员可以软删除整个 package identity，但不能物理删除单个 release；精确坏版本使用 13.3 节的 yank。
- package 保存 `deletedAt` 与 `deletedBy`；公开 availability 由此投影为 `available | withdrawn`。
- 新 RegistrySnapshot 把 withdrawn package 从公开列表、搜索、作者主页、详情和新 resolver 候选中排除，只保留无展示文案、无 locator、不可选择的最小 solver tombstone。
- package、草稿、提交、审核、release、`.dymod` artifact、Blob 和引用全部保留。
- 管理员后台仍可查看已删除内容，并可通过清空删除标记恢复。
- 删除与恢复都写入最小审计日志，不复制被删内容快照。
- 公开页面、API 与既有下载端点都将 withdrawn package 视为不存在并返回 `404`；管理员授权视图除外。已知 public 图片 URL/cache 和 withdrawal 前已经签发且尚未过期的 private artifact URL 仍可能访问；withdrawal 不充当追溯物理删除或即时撤销。
- 已公开的 release 图片 Blob URL 继续可访问，以保留不可变历史 artifact 并尊重客户端缓存；Workshop 不再主动展示软删除 package 的 Blob 链接。
- 软删除不级联隐藏、删除或改写依赖该 package 的其它 DLC/MOD。依赖者继续拥有公开页面和历史下载，但新的 resolver 求解返回结构化“前置不可用”错误，不能生成有效结果。
- 恢复被删除 package 后，只有仍为 `available` 的正式 releases 恢复候选资格；既有 yanked releases 保持不可选择。只要其它版本约束仍满足，依赖者无需重发版本，并在客户端加载新 generation 后恢复可解。

### 13.3 PackageRelease yank

- PackageRelease 保存 `yankedAt` 与 `yankedBy`，公开投影为 `available | yanked`；管理员可以恢复，操作写入最小审计并生成新 RegistrySnapshot generation。
- yank 不删除、不修改或重新签名 release、ReleaseDocument、`.dymod`、图片或其它 Blob，也不改变 SemVer。
- yanked release 保留在 package 版本历史和精确详情中，明确显示“已撤回，禁止新安装”。Index 保留其展示摘要、完整历史求解事实、artifact identity 和只读 ReleaseDocument locator，以便检查本地历史安装。
- yanked release 不进入版本候选、不允许新 exact pin，并且不公开发现 artifact 安装 locator；既有可见性受控下载入口不得继续为它签发能力。已知 public 图片 URL/cache 和 yank 前已经签发且尚未过期的 private artifact URL 仍可能访问；yank 不撤销已交付 bytes 或现有 300 秒 capability。
- 名称协议识别出的本地 yanked release 继续参与真实历史依赖与冲突分析，但不能成为新的有效 closure；有效方案必须升级或降级到同 package 的其它 available release。
- yank 不影响同 package 的其它 available release，也不级联隐藏依赖者。若没有其它可用版本满足约束，resolver 返回可解释失败。

`CardManifest` 与 bindings 的权威变更仍必须进入版本控制和官方构建流程；管理员页面不得绕过 Git 直接制造只存在于生产数据库中的角色卡映射。

## 14. 不可信内容安全边界

所有作者内容都视为不可信数据，包括已通过人工审核的内容。

Workshop 页面：

- Worldbook 和 Regex 以转义文本或结构化字段显示。
- Regex 不在浏览器或服务端运行。
- CSS 不注入 Workshop DOM。
- README 使用禁用原始 HTML 的安全 Markdown 渲染。
- MVU、HTML、JavaScript 和 replacement 内容不执行。
- 管理员页面与普通页面遵循同一安全边界。

上传与发布：

- 限制字段长度、文件数量、单文件大小、总展开大小和压缩比。
- 验证 MIME 与真实解码结果，不信任扩展名和客户端 Content-Type。
- 图片处理必须使用 `sharp` 作为 owning workspace 的显式直接依赖；不得依赖 Next.js 的传递依赖，也不得手写图片格式、EXIF 或编解码逻辑。
- 草稿上传只接受 JPEG、PNG 与静态 WebP。Workshop 对有界内存中的 source bytes 用 owning normalizer 完整解码、拒绝动画或无法解码的输入、执行尺寸与像素上限，并先调用 `.autoOrient()` 将 EXIF 方向应用到像素，再缩放和编码为保留透明通道的静态 WebP；source bytes 不写入对象存储。
- 输出依赖 `sharp` 默认的 sRGB 转换与全元数据剥离；流水线禁止调用 `keepMetadata()`、`withMetadata()` 或其它保留/写回 EXIF、ICC、XMP、IPTC 的 API。
- `blobId`、SHA-256、尺寸、媒体类型和字节数全部针对规范化后的 private WebP 计算；审核批准时只重新验证并复制相同字节，不再次转码。原始上传文件不进入 public Blob，也不提供公开下载。
- 正式发布只允许 Workshop Blob 图片引用。
- manifest 自报的 `publisherId`、owner 或签名字段不可信，均由服务端生成或核验。
- 权限判断只依赖会话 principal 和数据库当前状态。
- 平台签名私钥与 publisher HMAC/session secret 分离。

## 15. Schema 演进

以下版本相互独立：

- package SemVer：内容版本。
- `manifest.schemaVersion`：`.dymod` manifest 格式。
- `CardManifest.schemaVersion`：官方角色卡组件格式。
- API/browser envelope schemaVersion：网络与持久化 DTO 格式。

升级 schema 不等于升级内容 SemVer。只有已上线或由 owning contract 明确登记为仍需读取的历史
schema 才通过显式 codec/migration 读取；不得通过可选字段堆叠形成无法判断来源的“万能对象”。
Workshop 上线前原子 rebaseline 的图片、Dymod、ReleaseDocument 与 Tavern 契约，其发布时当前版本
现在是 shipped baseline。未发布旧形状继续失败关闭；后续破坏性版本必须读取或显式迁移仍可到达的
已发布 bytes。

Workshop schema 使用 Zod 的具体组合结构和显式 `schemaVersion` envelope，延续仓库现有
`@daoyuan/schema/versioned-envelope` 模式。对已登记历史版本，先通过其原 schema 验证，再迁移并
重新通过当前 schema；未知未来版本失败。不可变发布物永不原地重写；可变 PostgreSQL 数据的已登记
迁移只在读取时生成内存视图，下一次成功写操作才在同一事务中保存当前 schema，GET 不产生迁移回写。
没有登记的未发布开发形状继续拒绝；已经发布的 baseline 只有在可达性、迁移、保留期与部署证据
证明不再需要后才能从 reader 中删除。

RegistrySnapshot descriptor、Registry Index 与 ReleaseDocument 是三个独立的 strict v1 shipped
lineage；当前 writer/reader 接受各自 v1，先验证 canonical bytes、hash、签名与身份，不补回
rebaseline 前未发布形状。CardManifest 当前同样接受 v1；任何 v2 必须在原始 v1 验证完成后归一化，
并保留仍被 Registry/history 引用的 v1 reader。
V1 角色卡文件是第三方 SillyTavern JSON，从 `unknown` 本地解码并建立有界投影；Local Preview
Provider 消息的已发布 Envelope v1 是当前 reader floor，同一 build 本身不授权原地重基线。
LocalSnapshot 和临时方案均不得因 schema migration 写入任何持久介质。

## 16. 实现边界

目标物理边界：

- `apps/wiki`：Discord OAuth delivery routes、callback、Cookie lifecycle、Wiki 点赞消费。
- `apps/workshop`：创作器、包领域组合、审核、RegistrySnapshot publication/公开读取、本地文件适配器、消费者会话级 Worker 与统一依赖预览/差异视图、PostgreSQL/Blob adapters、`/workshop/api/**`。
- `packages/auth`：Wiki 与 Workshop 共用的 session contracts、codec 和 server-only principal verifier；不依赖 Workshop PostgreSQL。
- `packages/catalog-data`：官方角色卡输入、`CardManifest`、bindings 与生成验证。
- `packages/ui`：仅在确有两个 app 消费时共享通用 UI，不承载 Workshop 业务语义。

禁止：

- Workshop 导入 Wiki app 源码。
- Wiki 或 Workshop 通过 filesystem deep import 跨 workspace。
- 把 Workshop 领域提前塞进通用 Catalog domain。
- 通过直接 Workshop origin 调试而降低主会话 Cookie 属性。
- 用 Redis 代替账户、发布或审核数据库。
- 把角色卡正文、匹配状态或临时方案提交给 Workshop API。
- 以“未来 SillyTavern 插件会复用”为理由提前创建没有第二个真实消费者的共享 package；V2 出现第二个交付单元后再把稳定的 LocalSnapshot contracts 和纯 resolver 提取到 `packages/*`。

## 17. 确认状态

平台领域、`.dymod`、CardComponent、MOD/DLC 创作器与本地配置预览架构均已确认。创作器的详细事实源是 [`workshop-authoring-editor.md`](./workshop-authoring-editor.md)，本地快照、RegistrySnapshot/Index/ReleaseDocument、Worker、本地求解和统一差异视图的详细事实源是 [`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)，嵌入 Cookie、DPoP consumer 与 surface policy 只维护在统一 [`discord-auth-spec.md`](./discord-auth-spec.md)。浏览器本地快照、物化 Registry、ReleaseDocument、统一预览、旧配置运行时退出、发布治理，以及 Accepted Route A 的候选版本搜索、两阶段 hydration、原子提交、repair 与整次撤销均已实施；能力驱动认证编排仍是待实施目标。`resolution-incomplete` 只保留为取消、超时、资源耗尽、网络或验证失败时的无结论运行状态，不再表示后端尚未实现。文档与代码进度仍不授权部署、发布或删除旧配置数据。
