# Workshop 创意工坊内容平台架构

> 状态：设计草案，等待评审
>
> 日期：2026-07-17
>
> 适用范围：Workshop、共享登录会话、DaoYuan 角色卡组件、DLC/MOD 创作、版本与依赖解析、审核、Blob 资源、`.dymod` 发布物
>
> 仓库与 Multi-Zone 的现行事实源：[`project-structure.md`](./project-structure.md)

本文记录 Workshop 第一阶段的目标架构。它先锁定领域、数据与安全边界，不代表功能已经实现。凡本文尚未确认的细节均列在“待决问题”中，不得在实现时静默补全。

## 1. 产品目标

Workshop 是 DaoYuan 角色卡生态的创意工坊平台，而不是通用 SillyTavern 本地管理器。

第一阶段目标：

1. 把 DaoYuan 角色卡内置的 Worldbook、Regex、Character、MVU 等内容投影为可识别、可关闭、可参与依赖解析的受控组件。
2. 为官方 DLC 与社区 MOD 建立统一、可版本化、可审核、可签名的内容模型。
3. 提供人性化的 Web 创作器。作者通过表单填写 Worldbook 字段、词条、Regex 设置、注入深度、角色资料与文本资源，并直接上传图片二进制；作者不手写最终 manifest。
4. 使用 SemVer 解析对 `daoyuan.core` 和其它节点的依赖范围、冲突与确定性加载顺序。
5. 复用 Wiki 签发的 Discord 登录 Cookie；Wiki 点赞继续独立使用会话身份，Workshop 单独维护只影响 Workshop 的发布、审核和管理权限。
6. 为管理员提供逐版本审核、可恢复软删除 MOD/DLC、Workshop 发布者限制与审计能力。

## 2. 第一阶段非目标

第一阶段明确不包含：

- 真实 SillyTavern 插件。
- 在用户本地安装、卸载或升级 `.dymod`。
- 自动读取或导入用户现有的 SillyTavern 状态。
- 从 SillyTavern 本地安装向 Workshop 传输角色卡数据的真实客户端集成；V1 只定义版本解析器与 resolver 输入契约。
- 按本地 SillyTavern 安装实例维护多套配置方案、命名预设、当前方案切换或同步；这些属于未来客户端集成。
- 修改 DaoYuan 原始角色卡中既有条目的名称。
- 在 Workshop 页面或服务端执行 MOD 的 Regex、HTML、JavaScript、CSS 或 MVU 内容。
- 允许发布物引用任意第三方图片 URL。
- 可选依赖、peer dependency、recommend、provide 或 replace 等扩展依赖语义。
- MOD 共同维护者、所有权转移、组织发布者或 Workshop fork 功能。

第一阶段保存一次受控配置与解析所需的数据模型并生成结构化 resolver 结果，但不规定一个用户拥有几套本地配置，也不负责把结果应用到 SillyTavern，或定义、生成客户端 lockfile。

## 3. 核心术语

### 3.1 共享 DaoYuan 登录会话

Wiki 与 Workshop 共用 Wiki 签发的 Discord 登录 Cookie，但不共用 PostgreSQL 权限状态：

- Wiki 从加密会话取得 Discord subject，用现有 HMAC 与 Redis 处理点赞身份和额度。
- Wiki 点赞不查询 Workshop PostgreSQL，也不受 Workshop 用户、角色或处罚状态影响。
- Workshop 从同一 Cookie 验证 Discord principal，再在自己的 PostgreSQL 中查找发布者资料、包所有权和 RBAC。
- Discord OAuth、callback 和 Cookie lifecycle 仍由 Wiki 路由拥有；OAuth 成功不依赖 Workshop PostgreSQL。

### 3.2 `CardManifest`

某个 `daoyuan.core` 版本随角色卡实际交付的内置组件清单。它来自官方、版本控制的数据，不是 Workshop 下载或安装的包。

### 3.3 `CardComponent`

角色卡内置的可解析节点：

```text
daoyuan.core                 # 必选、不可关闭
daoyuan.<官方组件名称>       # 门派等内置扩展，可关闭
daoyuan.regex.<namespace...> # 正则注入与 MVU 状态栏等，可关闭
```

所有 `CardComponent` 合在一起才是角色卡本身。除 `daoyuan.core` 外，组件可以关闭，也可以与第三方 MOD 形成依赖或冲突。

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

`ManagedEntry` 是 Workshop 条目的稳定身份概念；具体 schema 使用 `WorldbookEntry`、`CharacterEntry` 与 `RegexEntry`。`WorldbookEntry` 与 `RegexEntry` 直接采用 DaoYuan `source.json` 当前使用的 SillyTavern 字段结构，不建立平行的 Workshop 正文 DTO。`SourceBinding` 把内置条目映射到某个 `daoyuan.core` 版本中的真实 SillyTavern 条目。内置条目直接列在 `CardComponent` 的具体数组中，DLC/MOD 条目直接列在 `WorkshopPackage` 的具体数组中，不建立通用 `contentOwner`。`CharacterEntry` 包含完整 `WorldbookEntry` 并增加图片等角色专属能力。

Workshop `entryId` 与 SillyTavern 条目自身的 `id` 是不同层次：DLC/MOD Worldbook 数字 `id` 只在当前 release 内唯一，Regex UUID 由 Workshop 生成并跨 release 稳定；升级、配置与资源关联始终使用 `entryId`。未来客户端合并多个包时重新分配 Worldbook 本地数字 `id`，V1 不实现该应用流程。

## 4. 系统上下文

```mermaid
flowchart LR
  User["用户 / 作者 / 管理员"] --> WikiAuth["Wiki Discord OAuth"]
  WikiAuth --> Session["共享加密 Cookie"]
  Session --> WikiLikes["Wiki 点赞 / Redis"]
  User --> Workshop["/workshop/**"]
  Workshop --> SharedAuth["共享会话验证"]
  Session --> SharedAuth
  Workshop --> Postgres["PostgreSQL"]
  Workshop --> Blob["Blob 对象存储"]
  Workshop --> CardData["官方 CardManifest 与 bindings"]
  Workshop --> Resolver["SemVer + 依赖图解析"]
  Postgres --> Publisher["规范发布构建器"]
  Blob --> Publisher
  Publisher --> Dymod["签名的公开 .dymod"]
```

Multi-Zone 划分路由、构建和部署；登录 Cookie 共享，但业务状态保持独立：

- Wiki 继续拥有 `/api/auth/**`、OAuth callback 和 Cookie lifecycle。
- Workshop 拥有 `/workshop/**` 与 `/workshop/api/**`。
- 用户必须通过 Wiki 主域名访问 `/workshop/**`；直接 Workshop upstream origin 不降低 Cookie 安全属性。
- Workshop 不通过 HTTP 调用 Wiki 获取当前用户，而是通过共享 server-only verifier 本地验证同一会话。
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
- session encryption、Discord subject lookup HMAC 与 publisher HMAC 使用相互独立的服务端密钥，并通过用途前缀进行域隔离。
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
- 默认发布能力只允许修改当前用户单独拥有的 MOD；V1 不授予协作者写权限、不转移所有权、也不提供 fork。管理员可以审核和软删除，但不能把 package 重新挂到另一发布者。
- `banned` 是所有 Workshop mutation 的总门禁：除默认发布能力外，现有 moderator/admin 角色也停止生效，不能审核、发布 DLC、软删除、恢复或修改角色。
- 角色关联不因 banned 被删除；profile 恢复为 `active` 后原角色重新生效。
- 角色不进入固定 30 天会话，管理操作每次读取当前数据库权限。
- `moderator` 或 `admin` 可以审核自己拥有的 MOD；V1 不要求 reviewer 与 `ownerProfileId` 不同，也不设置双人复核。
- 第一阶段不依赖 Discord guild 或 Discord role，不扩大 OAuth/bot 权限。
- 首位管理员通过受保护的部署配置或一次性迁移引导。
- 角色变更和管理操作全部进入审计日志。

### 5.3 处罚边界

Workshop 只有 Workshop 范围内的发布限制：

```text
WorkshopPublisherStatus
├── active
└── banned                    # 仅限制 Workshop 发布与管理
```

`active` 才能使用默认发布能力或任何显式管理角色；`banned` 禁止全部 Workshop 写操作与管理操作，但仍可登录和浏览公开内容。不存在由 Workshop PostgreSQL 控制的“全站封禁”，`banned` 不能阻止 Wiki 读取共享 Cookie、计算点赞身份或使用点赞额度。作者被禁不会自动删除其历史发布物；管理员需要隐藏内容时软删除整个 MOD/DLC。

## 6. DaoYuan 角色卡组件模型

`CardComponent` 的详细划分原则、源条目归属、默认状态合成与跨版本迁移单独记录在 [`workshop-card-components.md`](./workshop-card-components.md)。本节只保留 Workshop 总体架构需要依赖的边界。

### 6.1 角色卡不是 Workshop 包

`daoyuan.core`、门派扩展、正则注入和 MVU 状态栏等共同组成角色卡。Workshop 不安装或卸载它们，只读取官方 `CardManifest`，为可控部分建立启用状态、依赖和冲突模型。

`daoyuan.core` 具体代表 Worldbook、Regex 之外的基础角色卡本体，包括角色卡元数据、description、system prompt 与 first message 等源字段。Workshop 只记录目标版本、源定位和规范内容哈希，不复制或编辑这些基础字段。

### 6.2 版本语义

- `daoyuan.core` 是解析根节点，必选且不可关闭。
- 同一角色卡版本中的所有内置组件继承 `daoyuan.core` 版本，不单独维护 SemVer。
- 每个组件在解析时的有效版本就是所继承的精确 core 版本；依赖或冲突组件仍必须携带 SemVer 约束，并以该有效版本进行匹配。
- resolver 的 core 版本来自用户在 SillyTavern 中实际安装的角色卡。Workshop 解析该精确版本并选择对应 `CardManifest`，再据此选择兼容的 DLC/MOD release。
- Workshop 不安装或升级角色卡，也不把 5.1 的 CardComponent 或用户配置迁移成 5.2；安装 5.1 与安装 5.2 是两套独立解析上下文。
- V1 不负责把本地角色卡传给 Workshop；它只实现服务端版本解析与 resolver 契约。未来客户端只提交已安装角色卡的 `data.name`，不上传完整角色卡 JSON；服务端要求名称包含“道渊”并从其后正则提取版本号，不接受客户端另行自报的 `coreVersion`。
- 角色卡本身不为 Workshop 增加版本字段或 metadata。用户对其它角色卡内容的修改不影响识别；提取出的候选版本必须精确命中已发布 `CardManifest`，未知版本直接失败。
- 名称中的版本只接受 `x.y` 或 `x.y.z`；两段版本规范化为补丁号为零的 SemVer，不接受 prerelease 或 build metadata。
- 当前 Wiki 版本键 `v49`、`v50`、`v51`、`v52` 在 Workshop 边界对应 `4.9.0`、`5.0.0`、`5.1.0`、`5.2.0`；Wiki 现有 URL 和版本键不改变。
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

### 6.3 源角色卡默认状态

用户配置的初始状态必须从目标版本角色卡的 `source.json` 推导，不在 Workshop 另建一套手工默认值：

- Worldbook 条目直接读取 `enabled`。
- Regex 条目读取 `disabled`，并以 `enabled = !disabled` 归一化到 Workshop 配置模型。
- 其它条目类型只能使用其源格式中有明确语义的开关字段；缺失或无法识别时构建失败，不猜测默认值。
- 名称、目录、关键词或管理员数据库状态不得覆盖 `source.json` 的默认开关。
- `CardManifest` 保存从源数据生成的默认状态与来源哈希，以便验证默认配置确实对应目标角色卡版本。
- 用户配置保存所有组件与条目的完整当前开关快照，并引用精确 `coreVersion + cardManifestHash`；默认状态只存在于对应不可变 CardManifest，不在每份用户配置中重复。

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
        "contentHash": "sha256:..."
      }
    }
  ]
}
```

规则：

- 原始 SillyTavern 条目名称始终保持不变。
- Workshop 的分类、展示名或路径变化不得回写源名称。
- binding 由官方构建流程或管理员显式维护，不在运行时做模糊名称匹配。
- 某个 core 版本没有 binding，表示该条目在该版本不存在。
- 5.1 与 5.2 使用两份独立 `CardManifest`；相同 `entryId` 表示同一稳定条目，但每份清单只携带本版本的定位信息。
- Character 的底层类型仍是 Worldbook；V1 `CharacterEntry` 包含完整 `WorldbookEntry`、Workshop 展示名、可选主肖像和命名肖像变体，不复制或改写源 Worldbook 条目。
- 内置 `entryId` 不编码所属 CardComponent 或 core 版本；组件成员调整只修改对应 `CardManifest`，条目身份和源 SillyTavern 名称均保持不变。
- 用户运行时映射不比较正文内容：Worldbook 同时匹配源数字 ID 与原始 comment，Regex 匹配 UUID 并校验 scriptName。内容哈希只用于官方构建期漂移校验；定位字段不符时失败，不做模糊回退。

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
- MOD 所有权绑定已验证的 Workshop `profileId`。
- 一个 MOD 在创建时绑定唯一、不可变的 `ownerProfileId`；package ID 中的 `publisherId` 永久对应该所有者。
- MOD 的公开 manifest 必须保存并校验 `publisherId`；DLC 不保存或伪造 Discord 发布者 ID。
- `dlc_name`、`mod_name` 等技术名称段统一使用小写 ASCII `snake_case`：点号分隔命名空间，下划线分隔名称中的单词。
- 技术名称段必须匹配 `[a-z][a-z0-9]*(?:_[a-z0-9]+)*`；不允许大写字母、空格、中文、连字符或其它 Unicode 字符。
- `publisherId`、规范包 ID、技术名称段和已发布版本不可修改。
- V1 不支持共同维护、所有权转移、组织发布者或 fork；独立创作只能从空白草稿创建新的 package。
- `displayName` 与说明只能随新 PackageRelease 变化，当前 Discord 昵称可以随账户资料变化；三者都不参与依赖或鉴权。
- `.dymod` manifest 只保存稳定 `publisherId`，不保存 Discord 昵称或头像；页面通过 Workshop 发布者资料显示当前值。
- manifest 保存 release 发布时的 `displayName` 快照供离线展示；后续 release 改名不重写历史 `.dymod`，详细说明仍由 README 提供。
- 公开标题、简介与 README 都随 PackageRelease 版本化，不能脱离 release 原地修改；任何文案变化都必须使用更高 SemVer 创建新版本，历史版本保留原文，MOD 新版本仍须重新审核。
- manifest 不保存创建、更新、审核或发布时间；这些字段只存在于 PostgreSQL/API，不参与签名或确定性归档构建。
- 下载文件名不承担包身份语义。
- 上述小写 ASCII 技术名称规则只约束 DLC/MOD 包 ID，不约束官方 `CardComponent.id`；后者可以使用 `daoyuan.桃花灼灼` 这类稳定中文 ID。

### 7.2 原子版本边界

一个 DLC/MOD 可以包含多个 Worldbook、Regex、Character 和文本资源，但整个包是唯一发布单位：

- 所有条目原子发布和回滚。
- 包内条目不独立维护 SemVer。
- 依赖只能指向完整 DLC/MOD 包，不能指向包内文件或单个条目。
- 依赖图中的冲突开关也以完整 DLC/MOD 为单位，不使用包内条目解决包冲突。
- 如果某个条目必须被独立升级或依赖，应拆成独立包。

### 7.3 规范管理名称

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

- 目录中每个未软删除且至少有一个正式 release 的 package 只出现一次，内容投影自其最新正式 release。草稿、待审 submission、驳回内容和没有正式 release 的 package 永不进入公开目录。
- `displayName`、`summary` 与 README 都属于具体 PackageRelease；其中 `summary` 是用于卡片和 metadata 的短简介，保存在 release 快照与 Neon，不重复写入 manifest。README 继续作为 `.dymod` 内的完整说明。
- DLC 的 `publisher` 为 `null` 并由 UI 展示官方标识；MOD 展示 profile 当前 Discord 昵称和头像。昵称变化不修改历史 release 或 `.dymod`。
- 关键词搜索只覆盖最新 release 的展示标题、短简介、完整 package ID 和发布者当前昵称；V1 不索引 README 正文、历史 release 或条目正文。
- 结构化筛选只有 `type = dlc | mod`。V1 不增加标签、评分、热度或推测出的兼容分类；依赖可解性仍由 resolver 针对明确 core 版本计算。
- 默认顺序固定为 `latestPublishedAt DESC, packageId ASC`。分页使用这两个字段形成的 opaque keyset cursor，不使用会随新增内容漂移的 offset pagination。
- package 详情默认展示最新正式 release，并提供按 SemVer 降序排列的全部正式版本历史；选择历史版本时，标题、简介、README、依赖、条目与 artifact 必须全部来自同一 release，不能混用最新文案。
- 软删除立即把 package 从目录、搜索、作者页和详情中排除；恢复后沿用原 `publishedAt`，不会伪装成一次新发布。

V1 不建立 Workshop 点赞、评论、排行榜或下载计数：

- Wiki 点赞额度和数据路径继续独立，不映射为 Workshop 热度。
- `.dymod` 与图片可以经过公开 Blob/CDN 缓存，服务端请求数不能代表真实安装或使用量，因此不保存误导性的 download count。
- 目录排序只有最新发布顺序，不预留隐藏的 popularity score。

公开目录和详情可以使用 Next.js/HTTP 缓存，但缓存不是事实源：cache key 必须包含规范化 query、type 与 cursor；正式发布、package 软删除/恢复分别使对应 package、作者和目录 tag 失效，发布者昵称或头像刷新使该发布者相关公开投影失效。草稿、审核和管理员查询一律不复用公开缓存。

## 8. Web 创作器

### 8.1 创作方式

Workshop 编辑器是 `.dymod` 的权威创作入口。作者操作领域字段，不操作发布实现字段。

编辑器至少包含：

- 包类型、slug、展示标题、版本与说明。
- 必需依赖和冲突；每个正式 release 必须沿依赖路径最终连接到 `daoyuan.core`。
- Worldbook 条目表单：关键词、内容、启用默认值、位置、注入深度、顺序等受支持字段。
- Regex 条目表单：匹配、替换、作用范围、深度、placement、启用默认值等受支持字段。
- Character 表单：底层 Worldbook 内容、人物资料、图片引用和其它角色专属资源。
- README 与允许的文本资源编辑。
- 图片二进制上传、裁剪/预览和已上传资源选择。
- 提交前的结构检查、依赖预解析和发布内容摘要。

作者不会填写：

- `profileId`
- `publisherId`
- 最终 package ID
- `releaseId`
- Blob 永久对象键
- 文件哈希清单
- 平台签名
- 发布审核字段

PostgreSQL 内部 `releaseId` 不进入公开 `.dymod`；公开 release 由不可变 `packageId + version` 唯一标识。

### 8.2 草稿与提交

草稿可变，提交快照不可变。V1 的实际流程是：

```text
draft
  -> submitted
  -> awaiting_review
  -> approved
  -> published
```

未来接入完整校验系统时，在不改变 submission 身份的前提下插入预留状态：

```text
submitted -> validating -> awaiting_review
```

补充状态：

```text
rejected      # 作者基于结果继续创建新草稿
```

V1 不设计 withdrawn、yanked、quarantined 或 release 级下架状态。管理员内容移除只有“软删除整个 MOD/DLC”一个操作，由 package 上的 `deletedAt` 与 `deletedBy` 表示；恢复时清空这两个字段。

提交时服务端：

1. 验证共享 Cookie，并以 Discord subject 解析 Workshop `profileId` 和 `publisherId`。
2. 冻结结构化字段、文本内容和 Blob 引用。
3. 执行冻结提交和构建有效 `.dymod` 不可省略的基础检查：Schema、标识、SemVer、依赖、冲突和资源引用。
4. 生成作者不需要处理的规范 package ID、管理名称、哈希与审核快照。
5. 直接进入人工审核；V1 不运行完整发布校验系统。

每个 MOD 的每个新版本都必须重新人工审核。提交后不能原地修改；驳回后作者基于原内容创建下一份草稿。

同一个 MOD 的版本工作流在 V1 串行执行：任一时刻最多存在一个未完成的 draft/submission。submission 进入 `submitted` 后，作者不能再创建或编辑下一版本；当前 submission 发布或驳回后才能创建下一份草稿。Neon 使用覆盖未完成状态的部分唯一约束阻止并发请求绕过该规则。

### 8.3 完整发布校验系统预留

V1 不实现完整发布校验系统。Schema、所有权、版本唯一性、Blob 是否存在、依赖图能否成立、归档路径、哈希和签名等检查是创建有效 release 所必需的领域不变量，仍由 V1 的提交与发布用例直接执行；它们不等同于可扩展的校验系统。

未来的完整系统作为独立的 submission 校验阶段接入，不修改草稿或提交内容：

- 输入固定为不可变 `submissionId`、`snapshotHash` 和版本化 `rulesetVersion`，同一输入可以安全重跑。
- 每条结果至少包含稳定 `ruleId`、规则版本、`error | warning | info` 严重级别、简短说明，以及能够指向 package、文件、`entryId` 或 JSON Pointer 的位置。
- 结果与 submission hash 一起保存，审核页面可以展示；旧报告不能套用到修改后的提交。
- 校验器只能返回报告，不能替作者修复内容、改变依赖或重写 Blob。
- `error` 是否阻止进入人工审核由未来启用时的规则集统一决定，审核员不能把技术失败改成通过；`warning` 和 `info` 供人工判断。
- Regex 静态语法、运行时占位符、内容风险等具体规则留到该系统实现阶段定义，V1 不做一半规则冒充完整校验。

V1 只在工作流状态和领域边界中保留 `validating` 插入点，不建立空的规则后台、结果表或任务队列；未来通过正常数据库迁移增加校验运行与报告存储。

## 9. 图片与 Blob 资源

### 9.1 图片不进入 `.dymod`

所有图片上传到 Workshop 管理的 Blob。正式 `.dymod` 在 manifest 中集中保存平台生成的资源记录：

```json
{
  "blobs": [
    {
      "blobId": "sha256:abc123...",
      "url": "https://.../public/packages/mod:pub_v1_...snowpack/releases/1.2.0/assets/abc123....webp",
      "sha256": "abc123...",
      "mimeType": "image/webp",
      "width": 1024,
      "height": 1536,
      "byteLength": 284193
    }
  ]
}
```

Character 主肖像和肖像变体只引用 `blobId`，不重复 URL 与媒体元数据；CSS 中的 Blob URL 也必须命中 manifest 清单。

`blobId` 固定为最终图片字节的 `sha256:<64位小写十六进制>`，不生成额外 UUID。同一 release 内多个条目引用相同 `blobId` 时只保存一个对象；不同 release 各自拥有自己的对象副本。

### 9.2 资源约束

- 作者只能上传图片二进制，不能为正式 release 填写任意第三方图片 URL。
- 浏览器通过 Workshop 授权端点取得短期、单用途的 private Blob 客户端直传令牌；令牌只允许 JPEG、PNG、静态 WebP，且 `maximumSizeInBytes` 固定为 10 MiB。图片二进制不经过 Next.js Function request body。
- 原始上传先进入 private quarantine，不得直接被 draft、submission、审核页面或 release 引用。服务端使用 `sharp` 完整解码，并拒绝动画、超过 10 MiB、超过 4000 万像素、任一边超过 8192 像素、损坏或类型不符的输入。
- 合法输入先 `.autoOrient()`，再以 `fit: "inside"`、最长边 4096、`withoutEnlargement: true` 规范化为剥离全部元数据且保留透明通道的静态 WebP。规范结果超过 8 MiB 时拒绝，不发布不确定的自动降质循环。
- draft 和 submission 只引用规范化后的 private WebP。规范化成功后立即删除原始 quarantine 对象；未完成或处理失败的 quarantine 对象最多保留 24 小时。
- 服务端针对规范 WebP 计算 SHA-256、宽高、媒体类型和字节数；审核看到的必须是这些最终字节。
- 正式图片固定写入 `public/packages/{packageId}/releases/{version}/assets/{sha256}.webp`，正式归档固定写入 `public/packages/{packageId}/releases/{version}/artifact.dymod`；`packageId` 与 `version` 必须来自已验证的 release identity，不能使用展示标题或作者提供的任意路径片段。
- 同一 release 最多包含 100 个图片引用；按不同 `blobId` 去重后的规范图片总字节数不得超过 100 MiB。
- 每个 profile 的 private 创作配额为 256 MiB，按其 quarantine 与可变 draft 当前引用的不同私有对象计费；已冻结 submission 的审计保留对象不因作者后续编辑重复计费，但仍受平台风控和 `banned` 管理。
- 正式对象只在同一 release 内按内容哈希去重，不跨 release 或 package 复用物理对象；private 对象也不跨作者进行可观察的存在性去重。
- private 规范图片在最后一个 draft/submission 引用移除后记录 `unreferencedAt`，连续 7 天保持零引用才进入垃圾回收。仍被任何可变草稿或不可变审核快照引用的对象不是孤儿。
- 垃圾回收以 Neon 引用关系为事实源，使用 `active -> pending_delete -> deleted` 两阶段状态；标记后禁止建立新引用，删除前再次确认零引用，Blob 删除失败则保留 `pending_delete` 并重试。不得只根据 Blob `list()` 结果推断孤儿。
- release 发布后，发布构建器重新读取、解码并校验冻结的规范 WebP，然后把完全相同的字节复制到该 `packageId/version` 前缀下的哈希 pathname；批准阶段不得再次转码，避免审核内容与公开内容不同。
- 已发布 public 图片永久保留，不进入 orphan GC；同一 release 内按最终内容哈希去重，不同 release 即使内容相同也保存独立对象，且任何已发布对象都不得原地覆盖。
- 管理员软删除整个 MOD/DLC 时，相关 release artifact、Blob 与引用全部保留，不进入清理流程。
- Blob URL、哈希和元数据进入签名覆盖范围。

除条目 JSON 外，V1 `.dymod` 只允许一个可选 `README.md` 和多个 `assets/*.css`；JavaScript、HTML、SVG、字体、嵌套压缩包及其它文件都禁止。图片不进入归档。

CSS 禁止 `@import`，其 `url(...)` 只能引用当前 release manifest 已声明的 Workshop 图片 Blob；第三方网络 URL、data URL 和归档内相对资源路径全部拒绝。发布校验使用 CSS parser。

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

manifest 根对象固定为 `schemaVersion + payload + signature`；payload 固定分为 package、dependencies、conflicts、entries、ordering、files 与 blobs。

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
5. 使用 Workshop Ed25519 私钥签署规范化后的 `payload`，并把签名写入同一 manifest。
6. 写入不可变 release 对象并更新数据库发布状态。

相同规范输入应产生相同内容哈希。归档拒绝绝对路径、`..`、重复路径、符号链接、非法文件类型和超限解压大小。

### 10.3 签名语义

- 所有正式 `.dymod` 必须带 Workshop 平台签名。
- 签名输入固定为 RFC 8785 JCS 规范化后的 manifest `payload` UTF-8 字节；算法固定为 RFC 8032 Ed25519，签名值使用无 padding Base64URL。
- 签名证明“该 release 经过 DaoYuan Workshop 发布”，不代表作者持有签名私钥。
- 私钥只存在于发布环境；`.dymod`、Blob、前端和仓库只暴露 public key/key ID。
- 同一时间只有一个 active 私钥；轮换新增 key ID，旧私钥停用但旧公钥永久保留。V1 不实现自动 key revocation。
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

新 PackageRelease 在进入人工审核或发布前，必须至少针对当前受支持的一个 `CardManifest.coreVersion` 完成全依赖求解；若不存在任何可解 core 版本则验证失败。用户启用或升级时仍针对其角色卡识别出的精确 core 版本重新求解。

### 11.2 两类图节点

解析图包含：

- `CardComponent`：来自目标角色卡，不下载。图中只包含 `daoyuan.core`、用户配置中总开关为开的组件及其依赖闭包；总开关为关的组件不会作为 inactive 节点保留在图中。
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

- 同一套解析结果中，每个包只能选择一个活跃版本。
- 所有约束必须共同收敛；不能通过并排加载两个版本解决冲突。
- Resolver 在全部正式、已发布候选中搜索满足依赖范围、冲突、循环和 core 根可达性的可行组合，并优先选择更高版本。
- 不能使用“各节点先贪心选择最高版本，最终冲突就失败”的算法；最高候选导致冲突而较低候选可解时，必须回溯并选择可行的较低版本。
- 候选版本按 SemVer 降序、待决 package 按完整 ID 升序探索，返回第一个完整可行解，保证相同输入得到相同选择；结果应说明因何约束选择了非最高候选。
- V1 PackageRelease 只允许正式 `x.y.z` 版本，不发布 prerelease 或 build metadata。
- 无公共版本、缺失前置、命中冲突或出现依赖循环时解析失败，并返回完整原因链。
- `semver` 负责范围解析、满足判断和候选版本比较。
- `@dagrejs/graphlib` 负责最终已选版本图、完整循环诊断和拓扑排序；V1 不使用 `dependency-graph`。
- Workshop resolver 自己实现“收集约束、确定性候选排序、回溯搜索、验证最终图”的版本求解流程；`semver` 与 graphlib 提供范围和图能力，但不代替跨候选版本求解。
- 图节点只包含已经选定精确版本的 PackageRelease 和当前有效 CardComponent；版本求解完成前的候选不得混入最终加载图。
- 依赖边决定的先后关系永远优先。当前同时可加载的无依赖节点按 `CardComponent -> DLC -> MOD -> 完整节点 ID 升序` 稳定排序。
- tie-breaker 只保证确定性，不表达语义依赖；作者需要某节点先加载时必须声明 dependency，不能依赖类别或字典序巧合。

服务端返回结构化解析结果，至少包含：

- `daoyuan.core` 精确版本。
- 每个 CardComponent 的启用状态，以及继承自 core 的精确有效版本。
- 每个 DLC/MOD 的精确版本。
- release/artifact SHA-256。
- Blob 资源哈希。
- 确定性加载顺序。
- 解析器与响应 schema 版本。

V1 不定义、生成或持久化客户端 lockfile；未来客户端是否把结构化解析结果转换为本地 lockfile，属于 SillyTavern 集成范围。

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
- Workshop 编辑器提供拖拽排序并生成顺序表；`.dymod` 文件名、目录枚举和 ZIP 文件顺序不具有加载语义。
- 内置 CardComponent 的顺序从目标版本 `source.json` 原数组投影，Workshop 不重排用户已有角色卡条目。

第一阶段只生成结果，不把它应用到 SillyTavern。

### 11.5 用户配置与冲突处理

用户在 Workshop 中保存的配置代表其实际 SillyTavern 配置，而不是管理员全局默认或临时预览。新配置以目标 `daoyuan.core` 对应 `source.json` 的开关为基线，再叠加用户已经确认的选择。

配置分为两个阶段：

1. **依赖图阶段**：开关粒度是完整 `WorkshopPackage` 或 `CardComponent`。
2. **条目配置阶段**：依赖图有效后，用户可以预览并分别开关已选节点中的所有 `ManagedEntry`。

CardComponent 与 DLC/MOD 包总开关使用相同的权威重置语义：

- 关闭节点时，该 component/package 退出依赖图，其全部 Worldbook、Character 和 Regex 条目都在同一次配置变更中设为关闭。
- 开启 CardComponent 时，成员条目按目标 core `CardManifest.defaultEnabled` 重置；这些默认值由 `source.json` 推导。
- 开启 DLC/MOD 时，包内条目按当前不可变 `PackageRelease` 声明的 `defaultEnabled` 重置。
- 重新开启不恢复关闭前的逐条配置，也不把全部条目粗暴设为开启。
- component/package 因依赖闭包被启用时采用同一规则。
- 总开关开启后，用户可以再次逐条调整；条目开关本身仍不增删依赖图节点。
- PackageRelease 升级是独立的配置迁移事件，不复用总开关的重置逻辑。

依赖与冲突声明只能指向 package ID 或 `CardComponent.id`，不能指向 `entryId`。例如第三方 MVU 状态栏包与原版状态栏冲突时，关系是：

```text
mod:<publisherId>.third_party_mvu
  conflicts
daoyuan.regex.core.mvu.statusbar
```

冲突页面提供“第三方 MVU 包”和“原版状态栏组件”两个节点级开关，不提供某个 Regex 条目的冲突开关。

解析器不得为了得到可行结果而静默关闭内容：

1. 用户选择新的 DLC/MOD 或修改开关。
2. 解析器检查全部依赖版本范围、根节点可达性、冲突与循环。
3. 没有冲突时生成新的有效配置和结构化解析结果。
4. 发生可通过开关解决的冲突时，保留当前有效配置，并返回结构化待解决冲突。
5. UI 展示冲突双方的 package/component 开关，由用户明确选择关闭其中一方。
6. 用户选择产生有效图后，才保存新配置并返回解析结果。

例如第三方 MVU 状态栏与角色卡原版状态栏冲突时，Workshop 必须让用户选择关闭第三方状态栏或原版状态栏，不能替用户决定。冲突未解决前，不返回声称可用的解析结果。

依赖图有效后，条目配置页面：

- 按 package/component 分组展示所有 Worldbook、Regex 和 Character。
- 提供内容预览、源名称、规范管理路径、默认状态和用户开关。
- 条目开关只改变实际 SillyTavern 配置，不移除所属 package/component，也不参与依赖或冲突求解。
- 结构化解析结果同时返回节点级结果和每个 `ManagedEntry` 的最终开关状态。
- 对角色卡内置条目，持久化配置只拥有归一化开关；未来应用时仅修改 Worldbook `enabled` 或 Regex `disabled`，不得覆盖用户修改的名称、正文、注入深度、触发词、排序或其它字段。

PackageRelease 升级时按稳定 `entryId` 迁移条目配置：

- 新旧版本都有同一 `entryId` 时，保留用户已有开关。
- 名称、内容或归档路径变化不能自动产生新 `entryId`。
- 新增条目使用新版本 manifest 声明的默认状态。
- 删除条目从新配置中移除。
- 语义上完全替换旧条目的新内容必须使用新 `entryId`，不能继承旧条目开关。
- 升级必须先对新候选图完成依赖、冲突和循环检查，再原子保存新 release 选择与迁移后的条目配置；任一步失败都保留旧 release 和旧有效配置。

首次启用与后续升级使用不同的版本选择边界：

- 首次启用某个 DLC/MOD 时，resolver 选择全部依赖约束都满足且已正式发布的最高版本，并验证完整依赖路径最终连接到当前角色卡的 `daoyuan.core` 根节点。
- 用户配置固定每个已选 PackageRelease 的精确版本和 artifact hash；同一组输入必须产生确定结果。
- 新 release 发布后，已有用户配置不得静默升级或重新求解。
- 只有用户明确执行升级操作时，resolver 才考虑更高版本并应用上述 entryId 迁移规则。
- 已被管理员软删除的 MOD/DLC 不得成为新的解析结果。V1 不定义 SillyTavern、本地安装或客户端既有状态的后续处理。

## 12. 数据与存储边界

### 12.1 Git 与 Catalog Data

版本控制保存官方事实：

- `CardManifest`
- `CardComponent` 定义
- 稳定 `entryId`
- 每个 core 版本的 `SourceBinding`
- 源定位与内容哈希验证输入

这些数据跟随 DaoYuan 角色卡源数据构建，并通过显式 workspace export 提供给 Workshop。不得把官方映射改成只能在生产数据库中手工维护的隐藏状态。

V1 的官方组件清单固定为 `daoyuan.core`、两个基础兜底组件、两个 MVU 专项组件，以及 `daoyuan.聚宝乾坤`、`daoyuan.桃花灼灼`；其它内置内容不得在运行时自动拆分新组件。

### 12.2 Neon PostgreSQL

Workshop 的 PostgreSQL provider 固定为 Neon。Neon PostgreSQL 是以下数据的事实源：

- Workshop 发布者资料及其最新 Discord 展示快照。
- Workshop RBAC 与发布限制。
- package 身份与所有权。
- authoring draft、结构化 entry 和文本字段。
- submission 与逐版本审核记录。
- release、依赖、冲突、签名元数据和发布审核状态。
- 管理员备注、处罚和审计日志。
- 用户配置、已确认开关与精确 PackageRelease 选择。

需要唯一性或原子发布的数据必须使用数据库约束与事务，不以 Redis key 约定代替。

持久化采用混合模型：

- package 身份、所有权、PackageRelease、依赖、冲突、审核、权限、软删除、Blob 引用和审计使用规范化关系表、外键、唯一约束与事务。
- Worldbook、Regex、Character 正文、可变草稿和不可变 submission/release 内容快照使用带显式 `schemaVersion` 的 JSONB，并在进入领域层时通过对应 Zod Schema 严格验证。
- 不把 SillyTavern 条目的大量可演进字段拆成数据库列；需要检索或约束的稳定业务字段才投影为关系列。
- 已发布 release 与审核提交快照不可变，不在数据库中原地迁移；可变草稿按既定 lazy migration 规则在下一次成功写操作中事务性保存为当前 schema。
- 图片和 `.dymod` 二进制不进入 Neon；数据库只保存对象引用、内容哈希、媒体元数据和引用关系。

### 12.3 Blob 对象存储

Workshop 对象存储 provider 固定为 Vercel Blob。它与现有角色卡图片和 Scripts 使用的 R2/CDN 显式发布管线相互独立；Workshop 运行时上传不得写入或复用现有 R2 release bucket。

Vercel Blob 保存：

- 短期 private quarantine 原始上传。
- 规范化后的 private 草稿与 submission 图片。
- 已确认、按 package/release 分区且使用内容哈希文件名的正式图片。
- 已签名、不可变的正式 `.dymod`。
- 必要的审核快照或派生预览资源。

数据库保存对象键、公开 URL、哈希、大小、媒体元数据和引用关系，不把图片二进制写入 PostgreSQL。

正式图片与 `.dymod` 以不可变 release 为对象归属边界：

```text
public/packages/{packageId}/releases/{version}/
├─ artifact.dymod
└─ assets/
   └─ {sha256}.webp
```

`packageId` 和 `version` 都由服务端从已验证的 PackageRelease 生成；DLC/MOD package ID 不允许 `/`，正式版本固定为 `x.y.z`，因此不能借展示标题或任意输入逃逸前缀。同一 release 内相同哈希只写一个图片对象，不跨 release 复用对象。发布后不原地覆盖任何 pathname。

按 package/release 前缀遍历适合运维核对和定位对象，但用量、配额和引用统计仍以 Neon 保存的 `byteLength` 与引用关系为事实源，不能仅靠 Blob `list()` 结果计费或判断可删除性。作者上传通过 Workshop 授权端点取得受限客户端上传令牌，所有权、配额预留、大小、类型和最终引用仍由 Neon 记录与校验。

草稿区与正式发布区使用不同访问边界：

- 原始上传先进入不可引用的 private quarantine；规范化成功后立即删除，失败或未完成对象在 24 小时后回收。
- 作者草稿与冻结 submission 只引用规范化后的 private WebP；它们没有匿名公开 URL。
- 作者和管理员只能通过 Workshop 会话鉴权后的接口预览 private Blob。
- 审核批准后，发布构建器读取并重新验证冻结的私有对象，把相同字节写入当前 `packageId/version` 的 `assets/{sha256}.webp`，把 `.dymod` 写入同一前缀的 `artifact.dymod`，再生成只引用这些 public URL 的签名 manifest。
- 零引用 private 规范对象连续保留 7 天后按 Neon 两阶段状态回收；仍被草稿或 submission 引用的对象不回收，正式 public Blob 永不进入草稿回收流程。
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

每个 MOD 的每个版本都必须重新审核。管理员界面至少提供：

- 待审版本队列、过滤和领取状态。
- 与上一已发布版本的结构化 diff。
- Worldbook、Regex、Character、README 和设置的静态查看。
- Blob 图片元数据和安全预览。
- 依赖版本范围、`daoyuan.core` 根可达性、冲突链和循环检查。
- V1 的基础发布检查结果和文件清单；未来完整校验系统接入后再展示逐规则报告与风险提示。
- 批准、驳回、软删除或恢复整个 MOD/DLC，以及审计备注。
- 发布者状态、历史处罚和 release 历史。
- DLC 创建，以及官方 CardComponent/binding 的查看、校验和变更评审入口。

批准操作必须再次验证当前管理员权限和提交快照哈希，避免审核期间内容被替换。

审核权限不要求职责分离：拥有当前有效 `moderator` 或 `admin` 角色的作者可以审核自己拥有的 MOD。审核记录仍必须保存 reviewer profile、角色、submission hash 与操作时间，不能因为自审省略审计。

### 13.1 MOD/DLC 软删除

- 软删除作用于整个 package identity，不单独删除某个 release。
- package 保存 `deletedAt` 与 `deletedBy`；V1 不创建独立隔离、下架或永久删除状态。
- 所有公开列表、搜索、作者主页和新 resolver 候选都必须默认排除已删除 package。
- package、草稿、提交、审核、release、`.dymod` artifact、Blob 和引用全部保留。
- 管理员后台仍可查看已删除内容，并可通过清空删除标记恢复。
- 删除与恢复都写入最小审计日志，不复制被删内容快照。
- 公开页面、API、resolver 与 `.dymod` 下载端点都将已删除 package 视为不存在并返回 `404`；管理员授权视图除外。
- 已公开的 release 图片 Blob URL 继续可访问，以保留不可变历史 artifact 并尊重客户端缓存；Workshop 不再主动展示软删除 package 的 Blob 链接。
- 软删除不级联隐藏、删除或改写依赖该 package 的其它 DLC/MOD。依赖者继续拥有公开页面和历史下载，但新的 resolver 求解返回结构化“前置不可用”错误，不能生成有效结果。
- 恢复被删除 package 后，只要其它版本约束仍满足，依赖者无需重发版本即可自动恢复可解。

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
- 草稿上传只接受 JPEG、PNG 与静态 WebP。原始上传在 private quarantine 中用 `sharp` 完整解码、拒绝动画或无法解码的输入、执行尺寸与像素上限，并先调用 `.autoOrient()` 将 EXIF 方向应用到像素，再缩放和编码为保留透明通道的静态 WebP。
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

升级 schema 不等于升级内容 SemVer。历史 schema 必须通过显式 codec/migration 读取；不得通过可选字段堆叠形成无法判断来源的“万能对象”。

Workshop schema 使用 Zod 的具体组合结构和显式 `schemaVersion` envelope，延续仓库现有 `@daoyuan/schema/versioned-envelope` 模式。历史版本先通过其对应 schema 验证，再迁移并重新通过当前 schema；未知未来版本失败。不可变 `.dymod` 与 release 只生成迁移后的内存视图，永不原地重写。PostgreSQL 中的可变草稿和用户配置在读取时只迁移到内存，下一次成功写操作才在同一事务中保存为当前 schema；GET 请求不得产生迁移回写。

## 16. 实现边界

目标物理边界：

- `apps/wiki`：Discord OAuth delivery routes、callback、Cookie lifecycle、Wiki 点赞消费。
- `apps/workshop`：创作器、包领域组合、审核、依赖解析入口、PostgreSQL/Blob adapters、`/workshop/api/**`。
- `packages/auth`：Wiki 与 Workshop 共用的 session contracts、codec 和 server-only principal verifier；不依赖 Workshop PostgreSQL。
- `packages/catalog-data`：官方角色卡输入、`CardManifest`、bindings 与生成验证。
- `packages/ui`：仅在确有两个 app 消费时共享通用 UI，不承载 Workshop 业务语义。

禁止：

- Workshop 导入 Wiki app 源码。
- Wiki 或 Workshop 通过 filesystem deep import 跨 workspace。
- 把 Workshop 领域提前塞进通用 Catalog domain。
- 通过直接 Workshop origin 调试而降低主会话 Cookie 属性。
- 用 Redis 代替账户、发布或审核数据库。

## 17. 待决问题

以下问题尚未在设计访谈中锁定，实现前必须继续逐项确认：

1. Neon 的备份、Preview 隔离、连接池和数据库迁移方案，以及 Vercel Blob 的 Preview/Production 环境隔离方案。

在这些问题确认前，本文应保持“设计草案”状态，不开始完整业务实现。
