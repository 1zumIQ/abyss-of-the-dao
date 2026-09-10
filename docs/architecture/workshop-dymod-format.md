# Workshop `.dymod` 格式与发布设计

> 发布状态修订（2026-08-30）：Workshop 已发布。已发布 migration、签名 artifact 与 wire shape 现在受 [`schema-evolution.md`](./schema-evolution.md) 和 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md) 约束。

> 状态：V1 发布格式、发布链路与本地验真已实施；候选版本搜索已按 Accepted Route A 实施（WASM resolver）
>
> 日期：2026-07-20
>
> 最近更新：2026-08-14
>
> 上位架构：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> CardComponent：[`workshop-card-components.md`](./workshop-card-components.md)
>
> MOD 创作器：[`workshop-authoring-editor.md`](./workshop-authoring-editor.md)
>
> 本地配置预览：[`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)
>
> 本地预览 ADR：[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)

本文专门定义 DaoYuan Workshop 的 DLC/MOD 包、PackageRelease 与 `.dymod` 归档格式。主架构只保留跨领域边界；本文件是 `.dymod` 精确 Schema 与发布行为的后续事实源。

## 1. V1 范围

V1 负责：

- 用 Web 表单创建和编辑 DLC/MOD 草稿。
- 校验 Worldbook、Character、Regex、文本资源、依赖、冲突和 Blob 引用。
- 冻结不可变提交快照，并对 MOD 每个新版本重新人工审核。
- 生成确定性的 `.dymod`、带签名 manifest 和 PackageRelease。
- 为每个公开 PackageRelease 生成完整非二进制 ReleaseDocument，把轻量求解元数据投影进完整 Registry Index，并通过 signed RegistrySnapshot generation 原子发布；浏览器先在固定 Index 上选择精确 closure，再按需验证内容。

V1 不负责：

- 真实 SillyTavern 插件。
- 在用户本地安装、卸载或应用 `.dymod`。
- 处理服务端软删除后，SillyTavern 或其它客户端已有内容。
- 为同一用户的不同 SillyTavern 安装维护多套持久配置方案或切换当前方案。
- 定义、导出或持久化客户端 lockfile；V1 只有当前 Workshop 消费者标签页内存中的临时 exact closure。
- 从现有 `.dymod` 或其它 package 导入、fork 或复制为新草稿；V1 独立创作从空白草稿开始。
- 允许作者手写或上传最终发布 manifest。

同一 package 的版本创作与审核在 V1 串行：最多一个未完成 draft/submission；当前版本发布或驳回前不能创建或提交下一版本。

## 2. 已确认边界

- 整个 DLC/MOD 包是唯一原子版本单位；包内条目没有独立 SemVer。
- 依赖、冲突、启用、升级、回滚和审核都以完整包为单位。
- DLC 由当前有效 admin 代表 DaoYuan 官方创建和管理，不保存个人 `ownerProfileId`；创建人与修改人只进入数据库审计。MOD 归属已验证 Workshop `profileId`。
- MOD 在创建时绑定单一、不可变的 `ownerProfileId`；V1 不支持共同维护、所有权转移或 fork。
- MOD 的每个新版本都必须重新人工审核。
- DLC 与 MOD 共用 draft、完整校验、immutable submission、审批和发布构建流水线；DLC 每个新版本由当前有效 admin 审批。admin 可以自审自己创建的 DLC，但不能跳过校验或审批记录直接发布。
- 作者通过 Web 编辑器填写友好字段；package ID、`publisherId`、永久 Blob key、哈希、签名和审核字段由服务端生成。
- 每个正式 release 都必须通过 `dependencies` 的传递路径最终连接到 `daoyuan.core`；没有其它前置承接该路径时，才直接依赖 `daoyuan.core`。
- 正式 `.dymod` 不包含图片二进制；manifest 保存平台 Blob 闭包，Worldbook/Character 正文直接保存 canonical public URL 与 exact Image 元数据。README、CSS 和受支持的小型文本文件可以进入归档。
- 普通 Worldbook 与 Character 共享展示名、完整 Worldbook 正文和有序图片；Character discriminant 只额外决定是否参与随机角色池。
- PackageRelease 显式保存 `worldbookOrder` 与 `regexOrder`，不依赖文件名、目录枚举或 ZIP 顺序。
- package owner 的运行开关不改变安装 membership：在内存 `proposed` 中停用时全部条目停用，重新启用时按当前 release 的默认值重置。普通 CardComponent owner 使用激活/停用 membership；激活时按当前 Manifest 默认初始化成员。
- 浏览器首次进入 Workshop 消费者界面时自行验签并固定 `trustDomain + RegistrySnapshot generation + indexSha256`；目录卡片、package/release 详情、预览和配置详情共享该版本与同一临时安装状态，新 release 不会在会话内静默进入候选。公开 SSR 可以独立使用另一代首屏事实，但水合后必须按浏览器版本统一投影。切换 release 必须由用户在临时方案中明确触发。
- 从未产生正式 release 的 MOD 可以由 owner 整体硬删除，即使已经进入审核；数据库记录按 package 外键级联删除并释放 `slug`。
- package 一旦产生正式 release，V1 就只允许管理员对 package identity 执行可恢复软删除；单个坏版本使用可恢复 PackageRelease yank。两者都不删除 release、artifact 或 Blob，也不释放 `slug`。

## 3. 包身份

规范 ID：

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
  "displayName": "雪景增强"
}
```

manifest package 身份按 `type` 区分：

- MOD 必须保存公开 `publisherId`，并校验它与 `mod:<publisherId>.<mod_name>` 中的发布者段完全一致。
- DLC 是官方内容，不保存或伪造 Discord `publisherId`。

- ID段使用小写 ASCII `snake_case`，匹配 `[a-z][a-z0-9]*(?:_[a-z0-9]+)*`。
- `publisherId` 格式固定为 `pub_v<正整数 keyVersion>_<32位小写十六进制>`；digest 是独立 publisher HMAC-SHA-256 输出的前 16 字节。
- `publisherId`、package ID 和已发布版本号不可修改。publisher HMAC 换代只影响尚未创建 profile 的新用户；已有 profile 始终复用数据库已保存的 `publisherId`。
- MOD 创建时绑定单一且不可变的 `ownerProfileId`，并与 package ID 中的 `publisherId` 终身一致；管理员审核、软删除与恢复不会改变 owner。
- `displayName` 与说明只能随新 PackageRelease 变化，Discord 昵称可以随账户资料变化；三者都不参与依赖、所有权或鉴权。
- 下载文件名不承担 package 身份语义。
- 公开 `.dymod` 只保存稳定 `publisherId`，不保存 Discord 昵称或头像快照；Workshop 页面通过账户映射显示当前昵称与头像。
- manifest 保存该 release 发布时的 `displayName` 快照，供离线展示；后续 release 改名不重写历史 artifact。详细说明仍由 README 承担，不在 manifest 重复长文本。
- Workshop 公开页面的标题、简介与 README 都来自具体 PackageRelease，不存在绕过 release 的原地文案修改；任何变更都必须使用更高 SemVer 发布新版本，历史 release 保留原文。

DLC/MOD 条目使用服务端生成的全局稳定 ID，例如 `entry_019c...`：

- 创建草稿条目时生成 UUIDv7；作者不能填写或修改。
- ID 不从标题、规范管理名称、类型或文件路径推导。
- 条目改名、换路径或在普通 Worldbook 与 Character 表达之间调整时，ID 保持不变。
- 发布路径由当前类型与 ID 生成，例如 `characters/entry_019c....json`。
- 后续 PackageRelease 必须沿用同一 `entryId`，才能按稳定身份迁移用户开关。

新创作条目的规范管理名称由服务端生成：

```text
DLC-{{name}}-{{worldbook item}}
DLC-{{name}}-{{character name}}
DLC-{{name}}-{{regex}}
MOD-{{name}}-{{worldbook item}}
MOD-{{name}}-{{character name}}
MOD-{{name}}-{{regex}}
```

以上名称只服务 Workshop 创作管理，不承担 SillyTavern 本地安装身份。V1 测试角色卡与未来 V2 插件安装的 Worldbook/Character `comment`、Regex `scriptName` 使用独立且严格的 PackageRelease 定位名称：

```text
[DLC][title][x.y.z][packageId#0123456789abcdef][entryId]
[MOD][title][x.y.z][packageId#0123456789abcdef][entryId]
```

- 第一段必须与 `packageId` 的 `dlc:` / `mod:` namespace 一致；`title` 只是发布时展示快照，不参与查找，且不得包含 `[` 或 `]`，V1 不定义转义形式。
- 版本必须是精确正式 SemVer。hash 前缀固定为该 release 完整 `artifactSha256` 的前 16 位小写十六进制；浏览器仍须用固定 Registry Index 核对完整 hash。
- Index 先用 `packageId + version +` 完整 artifact hash 识别既有 PackageRelease；available package 下再要求 `entryId` 存在于该 release 的 ReleaseDocument 且类型一致。合法标记不能现场创造组件语义、依赖或冲突。
- 合法 marker 的 `packageId + version` 不存在于当前固定 Index 时返回 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 无 verdict，当前会话不换代；已知 package+version 的 hash prefix 不匹配时返回 blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`。`title` 差异不影响身份。
- V1 测试 JSON 中，available package 下被识别 available/yanked release 的全部条目必须按正确类型各出现一次。缺失、重复、未知 `entryId`、错误类型或同一 package 的多 release 标记是闭包矛盾；非开关正文差异只产生 warning。内存“还原原版”只恢复 ReleaseDocument 控制的正文、scope、injection 与 Regex 设置，并保留当前 `proposed.enabled`；开关默认值另行重置。withdrawn tombstone 没有 ReleaseDocument locator，只支持 PackageRelease 身份与包级历史诊断；条目/正文能力为 `unverified-withdrawn`，且该 package 不能进入有效方案。

## 4. PackageRelease 版本

作者在提交新版本时选择 SemVer：

- UI 提供修订、功能和重大更新快捷选择。
- 作者也可以直接填写合法的 `x.y.z` 版本号。
- 服务端禁止版本号重复，也禁止新版本低于该 package 已发布的最高版本。
- 管理员审核内容，但不替作者改写版本号。
- 整个 release 共享一个版本号；包内条目不得单独发版。
- V1 不允许 prerelease 或 build metadata；测试内容只存在于草稿、提交和审核流程，不进入公开 Registry Index 的可用候选。
- PackageRelease 内容一经发布保持不可变；独立的公开候选状态为 `available | yanked`。yank/restore 只生成新的 RegistrySnapshot generation，不改写版本、ReleaseDocument 或 `.dymod`。

首次启用 package 时，浏览器本地 resolver 在当前会话固定的 Registry Index 上排除不可用候选；没有当前版本或用户 pin 时按 SemVer 降序尝试，并返回稳定顺序找到的第一个完整兼容方案，而不是执行全局“最小改动”或“最高版本组合”优化。结果必须验证依赖图最终连接到本地匹配角色卡的 `daoyuan.core` 根节点。临时闭包固定精确版本、artifact hash 和 ReleaseDocument hash；会话内不得因目录发布变化静默改变选择。随后必须下载并验证 closure 的 ReleaseDocument、生成内容差异和完成检查，版本求解成功本身不是最终有效结论。

用户在临时方案中切换 release 时：

- 新旧版本都有同一 `entryId`：保留当前 `proposed` 开关。
- 新增条目：使用新 release 的默认开关。
- 删除条目：从拟议闭包移除，并在统一差异视图中显示。
- 语义上完全替换的条目：必须使用新 `entryId`。
- 依赖与冲突求解成功后，release 选择与拟议条目状态才在一次内存状态变更中共同替换。V1 不保存或应用结果。
- 版本选择动作本身授权这次本地求解，成功后原子更新共享临时 `proposed` 并提供整次动作撤销；从 package/release 详情或“预览”面板选择版本都只改变同一标签页安装状态，不跳转配置页、不安装、不保存。无解时保留直接选择并且不提交部分求解结果。

### 4.1 Registry Index 中的 PackageRelease 投影

每一份正式、公开的 `PackageRelease` 都以精确不可变版本进入同一逻辑 RegistrySnapshot；CardManifest 与 PackageRelease 仍是两类独立记录，不合并成一个可编辑 package manifest：

- Registry Index 按 `packageId -> releases -> exact version` 组织公开历史。available package 的每个正式 release 都携带自己的 `available | yanked` 状态、artifact identity、依赖、冲突、core 事实与轻量展示；available release 同时携带 ReleaseDocument/artifact locator，yanked release 只保留只读 ReleaseDocument locator。withdrawn package 则退化为无展示和 locator 的最小 solver tombstone。条目默认、顺序和正文不进入 Index。
- 每个精确 release 另有一份由 Index hash 绑定的完整非二进制 ReleaseDocument，原子保存 entries、`defaultEnabled`、ordering、README/CSS、Worldbook/Character/Regex 正文和资源元数据；图片 bytes 与 `.dymod` ZIP 仍独立。
- PackageRelease 只有在 artifact、ReleaseDocument、Index generation 与 signed `current` 全部写入并验证成功后才公开可见；RegistrySnapshot 不是第三套发布事实源。
- 浏览器一次获取并固定完整索引，先本地求解；只有最终拟议 closure 的 ReleaseDocument 按需下载并核对身份，V1 预览不自动下载 `.dymod`。
- 索引 wire、缓存、资源预算与完整性契约由 [`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md#6-registry-index) 统一定义，不改变本文件的 `.dymod` 签名格式。

## 5. 作者输入与服务端生成字段

作者填写：

- package slug、展示标题、版本和说明。
- dependencies 与 conflicts；每个包必须通过 dependencies 的传递路径最终连接到 `daoyuan.core`。
- Worldbook、Character 和 Regex 的结构化表单字段及默认开关。
- `worldbookOrder` 与 `regexOrder` 对应的拖拽顺序。
- README、CSS 和允许的小型文本资源。
- 直接上传的图片二进制。
- 图片显示名称与 package 内唯一的虚拟路径；编辑器负责生成安全默认值并以资源选择器插入相对引用。

服务端生成：

- `profileId` 对应的所有权关系。
- 永不复用的内部 UUIDv7 `packageRecordId` 存储命名空间。
- 公开 `publisherId` 与最终 package ID。
- release ID、规范管理名称和归档路径。
- 图片的稳定 `assetId` 与规范化后的 `blobId`。
- Blob 永久对象 key、公开 URL、SHA-256、媒体类型、尺寸和字节数。
- manifest 文件哈希表、artifact hash、平台签名和审核字段。

作者不能为正式 release 填写任意第三方图片 URL，也不能覆盖服务端生成字段。

原始图片以 3 分钟 current upload intent 的同源 binary body 进入 Workshop；服务端完成 exact length/type/deadline 校验与有界读取后直接从内存规范化，只把 canonical private 静态 WebP 写入对象存储（Cloudflare provider 经 Images binding，历史 Vercel provider 使用 sharp）。首版、新增或替换图片使用 `draft_private` source binding；从最新正式 release 创建续版时，未修改图片使用 `inherited_release` binding，严格指向本 package `baseReleaseId` 中匹配的 `assetId + blobId`，不复制回 private Store。submission 冻结 `virtualPath -> assetId -> blobId` 映射及已验证来源。管理员批准后，发布构建器从当前环境 public/private Store 重新验证冻结对象，将完全相同的图片字节写入 public Store 的新 release `packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp`，并把归档写入 private Store 的同一逻辑 release 前缀 `artifact.dymod`；正式 `.dymod` 不得包含 source binding、base release、private pathname 或临时访问地址。

资源版本关系只按 `assetId` 跨 PackageRelease 匹配，不为单个资源分配 SemVer。后续 release 可以保留同一 `assetId` 并改变 `assets[assetId].path`、`blobId` 或两者；这分别表示改名和内容替换。每个历史 release 已冻结的路径、内容、public URL 与 Blob 都保持不可变，所谓“覆盖新版本”只覆盖当前可变草稿中的资源映射。

图片流水线复用成熟实现，不手写图片格式、EXIF 或编解码逻辑：Cloudflare provider 经 Images binding，历史 Vercel provider 显式依赖 owning workspace 的 `sharp`。上传只接受最大 10 MiB 的 JPEG、PNG 与静态 WebP；完整解码后拒绝动画、损坏、超过 4000 万像素或任一边超过 8192 的输入，应用 EXIF 方向后以最长边 4096、禁止放大规范化为静态 WebP。规范结果不得超过 8 MiB。`blobId` 与全部正式元数据以规范 WebP 的最终字节为准，原始上传文件不公开。

V1 作者界面不提供裁剪、手动旋转、滤镜或其它图片编辑，也不保存裁剪参数或可恢复原图。作者只能预览服务端规范化后的 private WebP 并替换整个资源内容；需要改变构图时重新上传外部处理后的图片。

删除草稿图片不因存在引用而被阻止。删除 mutation 必须携带当前 `expectedRevision`，并在同一次原子保存中移除资源映射、把所有 Worldbook/Character Image 对该资源的 `assetId` 置为 `null`（保留 theme/tags/comment），以及通过同一 Markdown/CSS AST 解析器清空当前 README/CSS 中命中该资源的 destination/`url(...)`；周围作者文本与 CSS declaration 保留。清空后的不完整草稿仍可保存，但完整校验必须返回精确位置并阻止提交。待审 submission 与历史 release 永不随草稿删除改变。

内部 `releaseId` 只作为 PostgreSQL 主键，不进入公开 manifest。公开 release 由不可变 `packageId + version` 唯一标识，例如 `mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack@1.2.0`。

服务端持久化使用 Neon PostgreSQL 混合模型：package/release/依赖/审核等稳定关系进入规范化表，条目正文与草稿、提交、release 快照进入带 `schemaVersion` 且经 Zod 验证的 JSONB；图片和 `.dymod` 二进制只进入独立的 Workshop 对象存储（Cloudflare 线为独立 R2 buckets，历史 Vercel 线为 Vercel Blob），不复用现有角色卡图片或 Scripts 的 R2/CDN 发布管线。

manifest 不保存 `createdAt`、`updatedAt`、`approvedAt` 或 `publishedAt`。这些时间只存在于 PostgreSQL 与 Workshop API，不属于签名内容；相同提交快照可以确定性地重新构建为相同 artifact。

## 6. 概念归档结构

`.dymod` 是 ZIP 兼容、由服务端确定性构建的单文件归档：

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

图片不进入归档。图片的完整信息集中保存在 manifest：

```json
{
  "assets": {
    "asset_018f2f3e-7c8d-7abc-8def-0123456789ab": {
      "label": "晓光立绘",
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

Worldbook/Character 内容文件直接保存上游 exact Image：

```json
{
  "displayName": "晓光",
  "worldbook": { "enabled": true },
  "images": [{
    "url": "https://.../packages/019f6f23-b56f-77e1-9ff0-3e65a3b0d84c/releases/1.2.0/assets/abc123....webp",
    "theme": "default",
    "tags": ["立绘"],
    "comment": "默认形象"
  }]
}
```

Authoring/Submission 的 source Image 使用稳定 `assetId`；内容编译器把它解析为上述 URL 后，`.dymod`、ReleaseDocument 和 Tavern runtime 不再携带图片 `assetId` 或第二套转换字典。`assets` 保存 package 内规范虚拟路径、跨版本稳定的逻辑身份和当前 release 内容身份的映射，`blobs` 保存当前 release 自己的不可变公开内容元数据。草稿的 `inherited_release | draft_private` 来源只服务于审核和构建，不进入 manifest。虚拟图片路径不是 ZIP entry，图片仍不进入归档。manifest Blob 清单不得重复 `blobId` 或 SHA-256；entry/README/CSS 编译后的 Blob URL 都必须在该清单中存在。

`manifest.json` 是唯一的归档控制文件：

```json
{
  "schemaVersion": 1,
  "payload": {
    "package": {
      "type": "mod",
      "id": "mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack",
      "name": "pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack",
      "version": "1.0.0",
      "displayName": "雪景增强",
      "publisherId": "pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1"
    },
    "dependencies": {
      "daoyuan.core": ">=5.2.0 <6.0.0"
    },
    "conflicts": {},
    "entries": {},
    "ordering": {
      "worldbookOrder": [],
      "regexOrder": [],
      "styleOrder": []
    },
    "files": [
      {
        "path": "worldbooks/winter.json",
        "sha256": "...",
        "byteLength": 1234
      }
    ],
    "assets": {},
    "blobs": []
  },
  "signature": {
    "algorithm": "Ed25519",
    "keyId": "...",
    "value": "..."
  }
}
```

manifest 的 wire shape 保持简洁，但平台签名不只覆盖裸 `payload`。签名输入是独立的 protected message：固定协议域、根 `schemaVersion`、`signature.algorithm`、`signature.keyId` 与完整 `payload` 全部进入同一个 RFC 8785 JCS 对象；只有 `signature.value` 不进入被签内容，避免自引用。这样不能通过篡改 schema 版本、算法或 key ID 改变 reader 的解释路径。

`payload` 固定分为 package 身份、dependencies、conflicts、entries、ordering、files、assets 与 blobs；`assets` 只表达逻辑资源到内容身份的映射，`blobs` 只表达内容与公开对象元数据。目标角色卡约束来自最终连接到 `daoyuan.core` 的依赖路径，不设置独立兼容字段。

`payload.files` 必须完整覆盖除 `manifest.json` 自身外的所有归档文件：

- 每个条目 JSON、可选 README 和每个 CSS 文件都恰好出现一次。
- 归档存在未登记文件、清单存在缺失文件、路径重复、大小或哈希不符时验证失败。
- 文件项按 `path` 字典序保存，只包含 `path`、`sha256` 和 `byteLength`。
- `manifest.json` 不记录自身哈希，避免自引用；其 JCS wire bytes、protected message 与 Ed25519 验签共同保证完整性。

签名输入和编码固定为：

```json
{
  "context": "daoyuan.workshop.dymod",
  "schemaVersion": 1,
  "algorithm": "Ed25519",
  "keyId": "workshop-production-2026-01",
  "payload": {}
}
```

- protected message 必须是严格对象，字段固定为 `context + schemaVersion + algorithm + keyId + payload`；`context` 精确为 `daoyuan.workshop.dymod`，不允许由请求、作者或部署配置改变。
- `schemaVersion`、`algorithm`、`keyId` 必须逐值复制自同一 manifest；`payload` 必须是同一对象的完整 payload，禁止只签 payload hash、挑选字段或另建可漂移 DTO。
- 使用 RFC 8785 JSON Canonicalization Scheme 将 protected message 规范化为唯一 UTF-8 字节序列，再使用 RFC 8032 Ed25519 对该字节序列签名。
- `signature.algorithm` 固定为 `Ed25519`，作者不能选择算法。
- `signature.value` 使用不带 `=` padding 的规范 Base64URL，解码后必须恰好 64 字节，重新编码必须与原字符串逐字一致。

每个 Worldbook、Character 和 Regex 条目各占一个 JSON 文件。manifest `payload.entries` 使用 `entryId` 作为对象 key，只保存类型、路径和派生默认开关，不重复保存条目正文。对象 key 顺序不表示加载顺序。

`EntryIndex.defaultEnabled` 不是独立作者输入，而由正式内容文件的 SillyTavern 开关派生：Worldbook 与 Character 使用底层 Worldbook 的 `enabled`，Regex 使用 `!disabled`。发布校验必须重新计算并要求完全一致；作者不能分别编辑两处默认值。

内容文件直接保存单个完整条目：

- `worldbooks/*.json` 是 `displayName + 完整 SillyTavern Worldbook + exact images` 实体。
- `regex/*.json` 是一个完整的 SillyTavern Regex 条目，直接使用角色卡 `source.json` 中已有的字段名与字段语义。
- `characters/*.json` 与 Worldbook 使用完全相同的实体结构，只由 manifest entry `type` 区分。
- Workshop 不再发明一套与 SillyTavern 平行的正文 DTO；Web 编辑器只把友好表单映射到这套受控、严格验证的发布结构。
- `entryId`、`defaultEnabled`、package 归属和归档路径属于 manifest 索引；共享 Image 属于实体外层，均不得混入底层 SillyTavern 条目字段。
- Worldbook 与 Character 底层 Worldbook 的数字 `id` 只要求在当前 package release 内唯一，不是 Workshop 身份，也不参与跨 release 稳定关联或本地快照中的内置条目匹配。
- Regex 的 SillyTavern UUID `id` 由 Workshop 生成并跨该条目的后续 release 保持稳定，但 Workshop 领域身份仍以 `entryId` 为准。
- package ID、版本、依赖、路径和哈希只存在于 manifest，不复制到条目文件。
- 内容文件不各自携带 `schemaVersion`；根 manifest 的 `schemaVersion` 统一决定整份归档的读取 Schema。

### 6.1 SillyTavern 字段事实源与 decoder 边界

V1 条目正文以 DaoYuan v52 `source.json` 的当前 Character Book/Regex 形状为基线，并与设计时固定的 SillyTavern `release` commit `8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8` 对照：

- SillyTavern 的 [Character Book 导出转换](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/src/endpoints/characters.js#L663-L721) 定义 Worldbook 顶层字段和 `extensions` 投影。
- [World Info 新条目定义](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/world-info.js#L3995-L4050) 与 [位置枚举](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/world-info.js#L855-L866) 定义编辑器当前支持的设置。
- [Regex 编辑器保存结构](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/extensions/regex/index.js#L848-L870) 与 [Regex 枚举](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/extensions/regex/engine.js#L277-L322) 定义 Regex 字段、placement 与宏替换模式。

仓库现有 [`source-json.ts`](../../packages/catalog-data/src/source/source-json.ts) 只为 Catalog 构建提取少量已知字段，并有意剥离其它字段；它不是 Workshop 发布 Schema，不能复用为 `.dymod` 的完整校验器。内置 `CardManifest` 的源读取器与 `.dymod` 发布 codec 也必须分开：前者可以显式识别 v49-v51 的顶层 `name: null`、`priority: null`、`case_sensitive: null` legacy 字段，后者只写当前规范字段，绝不把 legacy 字段带进新 release。

`.dymod` 是平台拥有并签名的格式。为避免未知字段绕过表单、审核或签名语义，manifest、Worldbook、Regex 与 Character 的当前版本对象都使用 `z.strictObject()`；这是 [`schema-evolution.md`](./schema-evolution.md) 中“密码学不变量可以收紧”的明确例外，不改变其它 HTTP/缓存 Envelope 默认剥离未知字段的规则。decoder 还必须在 Zod object/record 克隆前按严格 JSON data model 检查原始树，拒绝 accessor、symbol/non-enumerable property、custom/sparse array、class/exotic object、非有限 number 与 cycle，并额外拒绝 own `__proto__` key；不能让 parser 无法无损保留的输入被静默排除在 JCS 或签名之外。

### 6.2 V1 条目正文 Schema

以下代码是实现时的组合形状，不另建平行 DTO。文本长度、条目数量和媒体配额由发布策略常量追加 `.max()`，不改变 wire shape：

```ts
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

const normalizedTextSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'));

const labelSchema = normalizedTextSchema.min(1)
  .refine((value) => value === value.trim());

const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const assetIdSchema = z.string().regex(
  /^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);
const entryIdSchema = z.string().regex(
  /^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);
const timedEffectSchema = z.number().int().min(0).max(999_999).nullable();
const worldbookExtensionsSchemaV1 = z.strictObject({
  position: z.number().int().min(0).max(7),
  exclude_recursion: z.boolean(),
  display_index: z.number().int().nonnegative(),
  probability: z.number().int().min(0).max(100),
  useProbability: z.boolean(),
  depth: z.number().int().min(0).max(9_999),
  selectiveLogic: z.number().int().min(0).max(3),
  outlet_name: normalizedTextSchema,
  group: normalizedTextSchema,
  group_override: z.boolean(),
  group_weight: z.number().int().min(1).max(999_999),
  prevent_recursion: z.boolean(),
  delay_until_recursion: z.union([
    z.boolean(),
    z.number().int().min(2),
  ]),
  scan_depth: z.number().int().min(0).max(1_000).nullable(),
  match_whole_words: z.boolean().nullable(),
  use_group_scoring: z.boolean(),
  case_sensitive: z.boolean().nullable(),
  automation_id: normalizedTextSchema,
  role: z.number().int().min(0).max(2),
  vectorized: z.boolean(),
  sticky: timedEffectSchema,
  cooldown: timedEffectSchema,
  delay: timedEffectSchema,
  match_persona_description: z.boolean(),
  match_character_description: z.boolean(),
  match_character_personality: z.boolean(),
  match_character_depth_prompt: z.boolean(),
  match_scenario: z.boolean(),
  match_creator_notes: z.boolean(),
  triggers: z.array(z.enum([
    'normal',
    'continue',
    'impersonate',
    'swipe',
    'regenerate',
    'quiet',
  ])),
  ignore_budget: z.boolean(),
});

const worldbookEntrySchemaV1 = z.strictObject({
  id: z.number().int().nonnegative(),
  keys: z.array(normalizedTextSchema),
  secondary_keys: z.array(normalizedTextSchema),
  comment: normalizedTextSchema,
  content: normalizedTextSchema,
  constant: z.boolean(),
  selective: z.boolean(),
  insertion_order: z.number().int().min(0).max(9_999),
  enabled: z.boolean(),
  position: z.enum(['before_char', 'after_char']),
  use_regex: z.literal(true),
  extensions: worldbookExtensionsSchemaV1,
});

const regexPlacementSchema = z.union([
  z.literal(1), // USER_INPUT
  z.literal(2), // AI_OUTPUT
  z.literal(3), // SLASH_COMMAND
  z.literal(5), // WORLD_INFO
  z.literal(6), // REASONING
]);

const regexEntrySchemaV1 = z.strictObject({
  id: z.uuidv4(),
  scriptName: labelSchema,
  disabled: z.boolean(),
  runOnEdit: z.boolean(),
  findRegex: normalizedTextSchema.min(1),
  trimStrings: z.array(normalizedTextSchema),
  replaceString: normalizedTextSchema,
  placement: z.array(regexPlacementSchema),
  substituteRegex: z.number().int().min(0).max(2),
  minDepth: z.number().int().min(-1).max(9_999).nullable(),
  maxDepth: z.number().int().min(0).max(9_999).nullable(),
  markdownOnly: z.boolean(),
  promptOnly: z.boolean(),
});

// 与 third-party/Daoyuan/images.schema.json 的 Image 完全同形。
const imageSchemaV1 = z.strictObject({
  url: z.string().regex(/^https:\/\/[^\s|]+$/u),
  theme: labelSchema.max(100),
  tags: z.array(labelSchema.max(100)).refine(
    (tags) => new Set(tags).size === tags.length,
  ),
  comment: labelSchema.max(500).optional(),
});

const worldbookEntitySchemaV1 = z.strictObject({
  displayName: labelSchema.max(100),
  worldbook: worldbookEntrySchemaV1,
  images: z.array(imageSchemaV1),
});

const worldbookEntryDocumentSchemaV1 = z.strictObject({
  type: z.literal('worldbook'),
  defaultEnabled: z.boolean(),
  content: worldbookEntitySchemaV1,
});

const characterEntryDocumentSchemaV1 = z.strictObject({
  type: z.literal('character'),
  defaultEnabled: z.boolean(),
  content: worldbookEntitySchemaV1,
});
```

正文 Schema 之外还必须执行这些同版本语义校验：

- Worldbook 顶层 `position` 必须等于 `extensions.position === 0 ? "before_char" : "after_char"`；它是 SillyTavern 导出的兼容投影，不是第二个可编辑位置。
- `delay_until_recursion` 规范编码只使用 `false`、`true` 或大于等于 `2` 的整数；数字 `0/1` 在冻结 submission 前分别归一化为 `false/true`。
- `triggers`、Regex `placement` 和同一 Image 的 tag 不得重复；`placement` 按数值升序规范输出。deprecated placement `0` 和 legacy placement `4` 不进入新 release。
- Regex 同时设置 `minDepth` 与 `maxDepth` 时，`maxDepth` 必须严格大于 `minDepth`。
- 同一 release 内，普通 Worldbook 与 Character 内层 Worldbook 共用数字 `id` 唯一域；所有 Regex UUID 也必须唯一。Regex UUID 固定使用小写 UUIDv4，由 Workshop 创建条目时生成，后续 release 沿用。
- 普通 Worldbook 与 Character 共享 `displayName + worldbook + images` 实体结构，正文不保存 `entryId`；稳定身份来自 manifest `entries` 的 key。`displayName` 全链复用同一个 Image entity name schema：上游 key 的 100 字、非空、无首尾空白约束与 `.dymod` NFC/LF canonical text 约束的交集。两者只通过 document 的 `type` 区分，类型转换不改写正文或图片。
- Authoring/Submission 的 source image 使用 package 内 `assetId`；内容编译器是唯一解析边界，发布正文直接写入与上游 `images.schema.json` 完全同形的 `{ url, theme, tags, comment? }`。Image URL 必须精确闭合到同一 ReleaseDocument、manifest asset 与 blob；`.dymod` 不保存图片 `assetId`、variant 或第二套 URL 字典。

### 6.3 V1 manifest 结构 Schema

```ts
import semver from 'semver';
import { z } from 'zod';

const publisherIdSchema = z.string().regex(/^pub_v[1-9]\d*_[0-9a-f]{32}$/);
const packageVersionSchema = z.string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  .refine((value) => semver.valid(value) === value);
const semverRangeSchema = z.string().min(1)
  .refine((value) => semver.validRange(value) !== null);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

const dlcPackageSchemaV1 = z.strictObject({
  type: z.literal('dlc'),
  id: z.string().regex(/^dlc:daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  name: z.string().regex(/^daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  version: packageVersionSchema,
  displayName: labelSchema,
});

const modPackageSchemaV1 = z.strictObject({
  type: z.literal('mod'),
  id: z.string().regex(/^mod:pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  name: z.string().regex(/^pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  version: packageVersionSchema,
  displayName: labelSchema,
  publisherId: publisherIdSchema,
});

const entryIndexSchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    path: z.string().regex(
      /^worldbooks\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
    ),
    defaultEnabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('character'),
    path: z.string().regex(
      /^characters\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
    ),
    defaultEnabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('regex'),
    path: z.string().regex(
      /^regex\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
    ),
    defaultEnabled: z.boolean(),
  }),
]);

const fileIndexSchemaV1 = z.strictObject({
  path: z.string().min(1),
  sha256: sha256Schema,
  byteLength: z.number().int().nonnegative(),
});

const assetPathSchemaV1 = z.string()
  .max(240)
  .regex(/^assets\/(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}\.webp$/);

const assetIndexSchemaV1 = z.strictObject({
  label: labelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
});

const blobIndexSchemaV1 = z.strictObject({
  blobId: blobIdSchema,
  url: z.string().url().startsWith('https://'),
  sha256: sha256Schema,
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byteLength: z.number().int().positive(),
});

const manifestPayloadSchemaV1 = z.strictObject({
  package: z.discriminatedUnion('type', [
    dlcPackageSchemaV1,
    modPackageSchemaV1,
  ]),
  dependencies: z.record(z.string().min(1), semverRangeSchema)
    .refine((value) => Object.keys(value).length > 0),
  conflicts: z.record(z.string().min(1), semverRangeSchema),
  entries: z.record(entryIdSchema, entryIndexSchemaV1)
    .refine((value) => Object.keys(value).length > 0),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
    styleOrder: z.array(z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/)),
  }),
  files: z.array(fileIndexSchemaV1),
  assets: z.record(assetIdSchema, assetIndexSchemaV1),
  blobs: z.array(blobIndexSchemaV1),
});

const dymodManifestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  payload: manifestPayloadSchemaV1,
  signature: z.strictObject({
    algorithm: z.literal('Ed25519'),
    keyId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
    value: z.string().regex(/^[A-Za-z0-9_-]{85}[AQgw]$/),
  }),
});
```

`publisherIdSchema` 接受正整数 key version，因此 publisher HMAC 换代不要求升级 `.dymod` schemaVersion。一个已有 profile 的 `publisherId` 永不换代；只有新 profile 会使用新的 `pub_vN_`。`dependency`/`conflict` target 的结构层只要求非空字符串，因为合法集合同时包含 ASCII package ID 和人工维护、可含中文的 `CardComponent.id`；发布语义校验必须在目标 registry 中确认 ID 存在，不能用一条 ASCII 正则误拒绝 CardComponent。

### 6.4 manifest 与归档闭包校验

Zod 负责局部结构，发布构建器在签名前对完整归档执行一次闭包校验：

- DLC 的 `id` 必须严格等于 `dlc:${name}`；MOD 的 `name` 必须严格等于 `${publisherId}.${slug}`，`id` 必须严格等于 `mod:${name}`，并与数据库 package identity 完全一致。
- `entries` 的对象 key 必须与其 `path` 文件名中的 `entryId` 一致；目标文件必须通过对应 Worldbook、Regex 或 Character Schema，不能按路径类型错误解析。
- `defaultEnabled` 必须从内容文件派生；`worldbookOrder` 必须是所有 Worldbook/Character key 的无重复全排列，`regexOrder` 必须是所有 Regex key 的无重复全排列。
- `files` 必须是除 `manifest.json` 外所有归档路径的无重复、字典序清单；只允许 entry JSON、可选 `README.md` 和 `assets/*.css`。路径先按 POSIX 相对路径规范化，再拒绝绝对路径、空段、`.`、`..`、反斜杠、控制字符和符号链接。
- 每个 `assetId` 必须属于当前 package，且在该 package 后续 release 中表示同一逻辑资源；跨版本匹配只使用 `assetId`，不使用路径或 `blobId`。`assets[assetId].path` 必须是 package-root、NFC、无开头 `./` 的规范 POSIX 虚拟路径，并在当前 release 唯一；它只允许位于 `assets/`、以 `.webp` 结尾，不能与归档路径混作 ZIP entry。同一 `assetId` 的路径和 `blobId` 可以在更高 PackageRelease 中改变，但不能改写旧 release。每个 `assets[assetId].blobId` 必须命中当前 `blobs` 清单。V1 要求同一 release 的 asset 到 blob 一一对应，重复图片应复用同一 `assetId`，不能建立两个指向相同 `blobId` 的逻辑资源。
- 每个 `blobId` 必须等于 `sha256:${sha256}`；Blob URL 必须属于当前发布环境唯一配置的 Workshop public Blob Store origin，且 pathname 严格匹配当前 release 数据库记录绑定的 `packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp`。同一 manifest 的全部 URL 必须使用同一 UUIDv7 package 存储段和版本；`blobs` 的 ID、SHA-256 和 URL 分别唯一。`packageRecordId` 不是公开 package identity 或权限凭证，只作为签名 URL 中可见的不可复用存储地址。
- Worldbook/Character source Image 中引用的每个 `assetId` 必须存在于 `assets`。submission 校验必须用引用文件所在目录的 POSIX 语义解析 README link/image destination 与 CSS `url(...)` 中的相对图片路径；规范结果必须命中唯一的 `assets[assetId].path`，并拒绝绝对路径、反斜杠、越出 package 根、scheme、query、fragment 和悬空引用。
- 发布构建后的 README/CSS 不得留下虚拟图片路径；其中的图片 URL 必须命中由同一 asset 映射出的 `blobs`。每个 asset 也必须至少被同一 release 的 Worldbook/Character Image、README 或 CSS 使用，禁止把未使用资源塞入签名清单。
- dependency/conflict 范围由 `semver` 解析，拒绝引用 prerelease 的 comparator；完整图由确定性回溯 resolver 与 `@dagrejs/graphlib` 验证冲突、循环、加载顺序和到 `daoyuan.core` 的可达性。
- 所有条目 JSON 和 `manifest.json` 都先拒绝 lone surrogate，再用 RFC 8785 JCS UTF-8 字节写入；submission 的 README/CSS 作者源先验证 well-formed Unicode 并统一为 NFC 与 LF 后冻结，发布构建器完成 AST URL 改写和确定性序列化后再次执行相同文本边界。`files` 哈希只针对归档中的最终字节计算。
- 根 Schema 通过后，验证端必须在当前 trust domain 的公钥 registry 中解析 `keyId`，按该历史 manifest 原样重建 protected message 并验证 `signature.value`；“字段长得像签名”不等于签名有效。

### 6.5 V1 确定性 ZIP profile 与 reader 限制

V1 writer 与 reader 共用一个版本化 build profile，不能分别复制 ZIP 默认值。正式 artifact 的 exact profile 为：

- 容器是单盘 ZIP，所有文件只使用 method `0`（STORE），不允许 DEFLATE 或其它压缩方法；CRC32 仍必须由 reader 校验，但不能替代 manifest SHA-256。
- 物理 entry 顺序固定为 `manifest.json` 第一，其后恰好是 `payload.files`，按 UTF-8 bytes 字典序排列；不生成显式目录 entry。
- 每个 entry 的时间都由 `new Date(1980, 0, 1, 0, 0, 0, 0)` 构造并按 DOS local fields 写为 `1980-01-01 00:00:00`。禁止 extended/NTFS timestamp，不能使用构建时间、UTC epoch 转换或文件系统 mtime。
- `version needed to extract = 10`，`version made by = 0x0314`（Unix 2.0），Unix mode 固定为普通文件 `0100644`，external attributes 固定为 `0100644 << 16`，internal attributes 为 `0`。
- filename 必须是规范 UTF-8 且设置 UTF-8 flag；archive comment 与 entry comment 都为空。禁止 extra field、data descriptor、ZIP64、加密、split/multi-disk、符号链接及其它非普通文件。
- ZIP 开头不能有 prepended bytes，EOCD 后不能有 appended bytes；local header、central directory 与实际数据的 path、method、flag、CRC、大小和 offset 必须完全一致，entry 数据范围不得重叠。

V1 数值上限同时约束 metadata 预检与实际有界读取：

| 项目 | 上限 |
| :--- | ---: |
| 原始 `.dymod` artifact | 16 MiB |
| ZIP entries（包含 `manifest.json`） | 512 |
| raw UTF-8 entry path | 240 bytes |
| `manifest.json` | 2 MiB |
| 单个 Worldbook / Character / Regex JSON | 1 MiB |
| `README.md` | 2 MiB |
| 单个 CSS | 512 KiB |
| `payload.files` 实际字节合计 | 8 MiB |
| 全部 entry 解压字节合计（包含 manifest） | 10 MiB |

因为 V1 只允许 STORE，声明的 compressed size 与 uncompressed size 必须相等；任一 entry 或总量既要在解码前按 header 预检，也要在实际读取时独立计数，不能只信 ZIP metadata。

reader 固定执行以下信任顺序：

1. 先把来源固定为同一份 immutable bytes，拒绝空 artifact 或超过 16 MiB，并在调用方提供预期 artifact SHA-256 时先核对它；禁止对可变远端对象执行多次未绑定的 range read。
2. 用 strict ZIP 模式枚举全部 central/local metadata，先完成 entry 数量、raw filename fatal UTF-8 decode/round-trip、NFC、规范 POSIX path、唯一性、重叠、类型和上述 exact profile 检查，再读取任何正文。
3. 有界读取唯一根 `manifest.json`，要求原始 bytes 恰好等于严格 V1/historical Schema 解码结果的 RFC 8785 JCS 输出；BOM、空白、不同 key 顺序或等价但非 JCS JSON 都失败。
4. 按原始 `schemaVersion` 选择历史 Schema，以该历史 manifest 原样重建 protected message；在对应 `trustDomain` registry 中解析公钥，检查 signature/public-key Base64URL 的 canonical decode/re-encode，然后完成 Ed25519 验签。
5. 验签成功后才按已认证的 `payload.files` 有界读取其它 entry，逐项验证 CRC32、实际长度和 SHA-256，并完成文件清单、路径、正文、ordering、asset/blob/URL、引用与依赖图闭包。任何失败都不返回部分可信结果。
6. 只有历史 artifact 的签名和闭包都通过后，才执行纯内存 migration 到当前类型，并再次通过当前严格 Zod Schema；不得先迁移后拿迁移结果验证历史签名，也不得重写历史 artifact。

## 7. 条目顺序

```ts
type EntryOrdering = {
  worldbookOrder: string[];
  regexOrder: string[];
  styleOrder: string[];
};
```

- `worldbookOrder` 同时排列普通 Worldbook 与 Character `entryId`。
- `regexOrder` 只排列 Regex `entryId`。
- 每个相关 `entryId` 必须在正确顺序表中恰好出现一次。
- `styleOrder` 按路径排列全部 CSS；每个 CSS 路径恰好出现一次，没有 CSS 时为 `[]`。
- Workshop 编辑器以稳定 `entryId` 使用 `@dnd-kit` 的 pointer、touch 与 keyboard 输入，在 `worldbookOrder`（Worldbook + Character）和 `regexOrder` 两个独立域内排序；每次 mutation 服从整份 draft 的全局 revision CAS，并保留上移/下移控件。
- `.dymod` 文件名、目录顺序和 ZIP 文件顺序没有加载语义。

不同 package/component 的加载顺序先遵守依赖边；同时就绪的节点按 `CardComponent -> DLC -> MOD -> 完整 ID 升序` 排列。需要语义顺序时必须声明 dependency。

## 8. 依赖与冲突

正式 release 必须声明：

```json
{
  "dependencies": {
    "daoyuan.core": ">=5.1.0 <6.0.0",
    "dlc:daoyuan.winter": "^1.0.0"
  },
  "conflicts": {
    "mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.old_snow": "<2.0.0"
  }
}
```

- dependency 是必须前置，并决定加载先后。
- 每个正式 release 必须通过 dependency 的传递路径最终到达 `daoyuan.core`；独立包可以直接依赖 core，依赖其它 DLC/MOD/CardComponent 的包则可以沿前置链间接到达。
- `daoyuan.core` 是本地快照匹配到的 CardManifest 对应的 CardComponent 根节点，不是可下载包。resolver 必须用其精确版本检查路径末端的 SemVer 约束。
- conflict 任意一方声明即按无向关系处理。
- 关系只能指向完整 package 或 CardComponent，不能指向单个 `entryId`。
- V1 不支持 optional、peer、recommend、provide 或 replace。
- 同一解析结果中每个 package 只能有一个活跃版本。
- `semver` 处理版本范围，`@dagrejs/graphlib` 处理最终已选图、循环诊断与拓扑排序；两者都不是版本求解器。浏览器在固定 Index 上通过经审计的成熟 PubGrub/约束求解依赖选择版本，Workshop 不手写新的通用 SAT/CDCL/PubGrub 内核。
- 求解语义必须使用约束传播、incompatibility learning 与 backjumping：最高候选造成冲突但较低候选存在完整可行解时选择较低候选并返回原因，不能用贪心最高版本造成假失败。发布校验复用同一语义，但运行时服务端不接收用户状态。
- hard pin、hard exclusion 和未经用户移除的既有 package presence 作为硬约束；重新读取的所有已安装 package 使用同一种节点语义，不保存主动/传递安装来源。其余候选先尝试当前精确版本，再按稳定 MRV/packageId/SemVer 顺序返回第一个兼容方案。UI 只展示“需要处理”“将更换版本”“建议调整”等面向用户的结果，不得暴露求解器术语或宣称全局最优。
- `dependencies` 与 `conflicts` 使用目标 ID 到 SemVer 范围的 JSON 对象；同一目标只能出现一次，不使用数组表达。没有冲突时 `conflicts` 编码为 `{}`；正式包的 `dependencies` 至少包含一条边，并且完整依赖链必须到达 `daoyuan.core`。

## 9. 构建与签名

审核批准后，服务端先在 Neon 中保存不可变 ApprovalDecision，并为同一 `submissionId + snapshotHash + packageId + version` 创建唯一 ReleasePublication。事务提交后以 `releasePublicationId` 启动 Cloudflare Workflow（历史 Vercel build 经 Workflow SDK 对等实现）；审核请求不等待构建完成。Workflow 将一次发布运行拆为以下持久化、幂等步骤：

1. 读取不可变提交快照，以及每项资源经过服务端验证的 `inherited_release | draft_private` source binding。
2. 从当前环境的基线 release public 对象或 private submission 对象读取并重新验证规范字节，把全部实际使用图片复制到新 release 自己的确定 pathname，并冻结 public URL。
3. 使用 `remark`、`remark-gfm`、`postcss` 与 `postcss-value-parser` 解析 README/CSS，把命中冻结映射的 package 相对图片路径改写为对应 public URL。
4. 对最终 JSON、Markdown、CSS、Unicode、换行和文件顺序执行确定性规范化，并使用 6.5 的唯一 ZIP build profile；不得继承 ZIP library 或运行环境默认 metadata。
5. 生成 manifest `payload.files` 哈希表，使用 Workshop Ed25519 私钥签署规范化后的 protected message，把结果写入同一文件的 `signature.value`。
6. 组装归档，先用同一个 hostile reader 对内存中的完整 artifact 自检，再计算 artifact SHA-256；正式归档只写入当前环境 private Store 的 `packages/{packageRecordId}/releases/{version}/artifact.dymod`；builder 专用校验不能代替 reader 自检。
7. 从同一冻结输入生成一份 canonical ReleaseDocument，验证 12 MiB/client profile、hash、identity 与 artifact/relations 交叉约束，写入并重新读取精确不可变对象；图片 bytes 不进入该文档。
8. 在 Neon 事务中冻结 PackageRelease 与 authoring snapshot 事实，但保持只对 publication/admin 可见；取得 RegistrySnapshot 单写者/CAS，基于当前 generation 加入这次唯一目录 mutation，构建并验证完整 Index，签名下一代 descriptor，写入所有不可变对象后原子切换 `current`。
9. 重新读取 `current` 并确认 `trustDomain + generation + indexSha256` 后，把 PackageRelease 记录为公开、保存 generation，并将 ReleasePublication 标记为 `succeeded`。公开页面只读 Index，因此第 8 步切换前不会提前发现该 release。

ReleasePublication 使用 `pending | running | failed | succeeded`，每次尝试单独保存开始/结束时间、安全错误分类和操作者。Blob、签名或数据库最终事务发生技术失败时，只把本次尝试与 ReleasePublication 标记为 `failed`，ApprovalDecision 和 submission 保持不变。具备当前对应审核权限的操作者可以重试；重试必须复用同一版本、输入快照、资源映射、目标 pathname、parser/serializer 配置、ZIP build profile、已冻结 `keyId` 与签名输入。密钥轮换不能改变同一 ReleasePublication 的重试 artifact。

当前新计划采用 content compiler profile v2；历史 profile v1 下已封存的 Manifest v1/v2
按原签名和文件闭包重建同一 ZIP，不重新签名。未封存的历史执行根据原 SubmissionContent
Envelope 版本选择输出；具体兼容矩阵、版本化计划和保留窗口见
[封存产物重放规格](../compose/spec/workshop-sealed-artifact-replay.md)与
[Schema 演进登记](./schema-evolution.md)。ZIP profile 保持 v1。

Cloudflare Workflows（历史 Vercel 线为 Vercel Workflows）是发布执行引擎，不是领域事实源。审核请求在启动后保存该次 `workflowRunId`；启动失败则保留 `pending` 状态供同一入口重试。Workflow 首步必须在 Neon 中原子取得执行权，保证重复启动和自动步骤重试不会重复创建正式 release。Workflow 运行日志用于运维诊断，ApprovalDecision、ReleasePublication、每次发布尝试、PackageRelease 与审计仍以 Neon 记录为准。

任何正式 public/private 对象写入前，Workflow 必须为 ReleasePublication 持久化完整 ReleasePublicationObject 清单，冻结内部 `packageRecordId` 前缀、环境/Store、pathname、对象类型及已知哈希/长度，并让每项按 `planned -> written -> verified` 推进。artifact 必须先完成确定性构建及 hostile-reader 校验，再把完整哈希／长度、private Store/pathname 与 build 原子封存；不得事后补写或改变对象身份。这样写入前后崩溃都可以按相同目标继续验证，也能在未形成首个 PackageRelease 的 package 被硬删除后完整清理。

步骤输入输出只传 `releasePublicationId`、数据库主键、哈希和其它小型元数据。图片、README、CSS 与 artifact 字节由步骤按冻结 binding 直接读取当前环境 Neon/Blob，不能放入 Workflow payload；人工审核也不建模为 Workflow hook。Production 与 Preview 运行只能访问各自绑定的数据库与 Blob Store/前缀。

所有持久化步骤输入、步骤输出、失败记录和最终结果使用当前版本化 Zod envelope。writer 与 reader 只接受当前版本；同版本 envelope/data 或 step-outcome 根的 additive 字段由当前 Schema 剥离，步骤身份和值绑定、failure 等嵌套结构保持严格，历史、损坏和未知未来版本都失败关闭。

前次失败留下的 public 对象只有在 SHA-256、字节数和预期对象身份完全一致时才能复用；任何不一致都必须停止发布，禁止覆盖。PackageRelease 在 signed `current` 成功切到包含它的 generation 前不能进入公开目录；已有 package 继续公开上一代内容，首次发布则继续不可见。指针切换后的重试只允许核对相同 generation/hash 并完成第 9 步，不得再生成不同 bytes。ReleasePublication 与尝试记录以 Neon 为事实源，不能只依赖 Redis 锁、进程内任务或日志。

正式归档拒绝绝对路径、`..`、重复路径、符号链接、非法文件类型和超限解压大小。签名证明 release 由 DaoYuan Workshop 发布，不代表作者持有平台私钥，也不用于作者鉴权。

V1 签名密钥管理：

- 同一时间只有一个 active Ed25519 私钥用于新 release。
- ReleasePublication 冻结创建时的 `keyId`；active key 后续轮换不改变已存在 publication 的重试。
- manifest 必须保存 `keyId`；Workshop 公开严格版本化 registry：`{ schemaVersion: 1, data: { trustDomain, keys: { [keyId]: { algorithm, format, encoding, value } } } }`。V1 `algorithm/format/encoding` 固定为 `Ed25519/raw/base64url`，raw public key 解码后恰好 32 字节且必须 canonical decode/re-encode。
- Production reader 只信任 Production registry，Preview/本地 reader 只信任 Preview registry；未知 `keyId`、空 registry、重复 public key material 或跨 trust domain key 都 fail closed。V1 registry 最多登记 32 个 public key；未来需要扩大只增加兼容 schema，不得删除仍用于历史 artifact 的 key。
- active/retained Ed25519 private seed 必须与 Auth session、Discord lookup active/retained 和 publisher HMAC 的全部 32-byte key material 跨类别不复用；M12 发布 runtime 在创建 signer 前调用 server composition helper 执行 constant-time fail-closed 检查。
- V1 private keyring 固定为恰好一个 active seed，外加最多 7 个 retry-only retained seeds。准备发生会超过该上限的轮换前，必须先确认最旧 `keyId` 对应的全部 frozen ReleasePublication 已成功或被明确终止，才可移除该 private seed；对应 public key 仍永久留在公开 registry。
- 轮换时新增 key ID，新 ReleasePublication 改用新 active 私钥；旧 key 不再分配给新的 publication。
- 已冻结旧 `keyId` 的可重试 ReleasePublication 继续只用对应旧私钥产生确定性重试。所有引用它的 publication 都已成功或被明确终止后，旧私钥才可以移除；旧公钥永久保留以验证历史 `.dymod`。
- V1 不实现自动 key revocation；密钥泄露按人工安全事故处理。

V1 归档中的额外文件只允许：

```text
README.md          # 可选，最多一个
assets/*.css       # 可选，可以多个
```

JavaScript、HTML、SVG、字体、嵌套压缩包和其它任意文件都不允许进入 `.dymod`；图片只能作为 manifest 声明的 Workshop Blob 引用。

Tavern 安装边界继续从发布内容单向收窄：

| 内容 | `.dymod` | Registry ReleaseDocument | Tavern apply plan | SillyTavern |
| --- | --- | --- | --- | --- |
| Worldbook | entry JSON（含 exact Image） | 完整 entry | Worldbook 投影 + ledger 实体 inventory | 写入 managed Worldbook |
| Character | entry JSON（含 exact Image） | 完整 entry | Worldbook 投影 + ledger 实体 inventory | 写入 Worldbook，不导入独立角色卡 |
| Regex | entry JSON | 完整 entry | Regex 投影 | 写入角色 Regex |
| CSS | archive CSS | `styles` | 不进入 | 不写入 |
| 图片 | 外部 Blob 闭包 + entry exact Image | `assets` 元数据 + entry exact Image | 已验签的 Worldbook/Character entity inventory | 不作为 CSS 资源安装 |
| JavaScript | 禁止 | 不存在 | 不存在 | 不写入 |

apply plan 与 durable ledger 为每个 Worldbook/Character 保存
`kind + entryId + displayName + ordered images` inventory，其中每张图片已经是上游 exact
`{ url, theme, tags, comment? }`；
不存在并行 `assetId -> URL` 字典或图片 source 引用。artifact verifier 必须把 Image URL 与
ReleaseDocument、签名 manifest asset/blob 精确闭合；CSS/README-only asset 不得混入 entity
inventory，Controller 的 Tavern writer 也不得从图片元数据、`styles`、README 或其它文件派生写入。

README 与 CSS 图片引用规则：

- 禁止 `@import`。
- 草稿与 submission 的 README link/image destination 与 CSS `url(...)` 使用普通文件相对路径引用当前 package 的虚拟图片。根目录 README 可写 `![](./assets/snow.webp)`；`assets/theme.css` 可写 `url("./snow.webp")`，两者都解析为 `assets/snow.webp`。
- 作者通过资源选择器插入相对于当前 README/CSS 文件的路径，不直接填写 `assetId`、private URL 或 public URL。
- 发布构建器使用 `remark` 与 `remark-gfm` 解析 Markdown/GFM AST，使用 `postcss` 与 `postcss-value-parser` 解析 CSS AST，再把命中 `assets[assetId].path` 的引用替换为当前 release manifest 已声明的 Workshop 图片 Blob URL；禁止手写 Markdown/CSS tokenizer、正则扫描或字符串替换。
- README 普通外部超链接可以保留，但外部图片禁止；CSS 禁止任意第三方 `http/https`、`data:` 与 `javascript:`。两者都拒绝悬空相对图片引用、绝对路径、反斜杠、query、fragment 和逃出 package 根的路径。
- 编译后的正式 README/CSS 不能再包含虚拟图片路径；其中的图片 URL 只能引用当前 release manifest 已声明的 Workshop 图片 Blob。
- 同一次发布重试必须复用已冻结的 asset mapping、public URL、解析器版本和 serializer 配置，再对最终 README/CSS 规范化、哈希和签名。

## 10. Schema 演进

- package SemVer 与 `manifest.schemaVersion` 相互独立。
- 历史 manifest 使用按 `schemaVersion` 判别的严格 Zod Schema 读取；root、payload、signature 与内容文件未知字段都拒绝。
- reader 必须先针对历史原始 manifest 重建该版本的 protected message 并完成验签与归档闭包，再执行纯内存 migration；禁止先迁移后验证历史签名。
- 迁移结果再次通过当前 Zod Schema；migration 不能改变或持久化回原 artifact。
- 未知未来 schemaVersion 直接失败。
- 已发布 `.dymod` 与 PackageRelease 永不原地重写；编码器只生成当前 schemaVersion。

## 11. package withdrawal 与 PackageRelease yank

### 11.1 package withdrawal

从未产生正式 release 的 MOD 由 owner 整体硬删除；相关 Neon 记录以 package 为根通过外键级联清理，private Blob 只移除引用并进入延迟回收。该 package 一旦产生过 release，就永远不能硬删除或释放 `slug`，以下规则只描述已发布 package 的管理员软删除。

package 保存 `deletedAt` 与 `deletedBy`；RegistrySnapshot 把它投影成 package 级 `available | withdrawn`。软删除后：

- 公开页面、package API 和既有 `.dymod` 下载端点都返回 `404`；Registry Index 只保留无 locator、不可选择的最小 solver tombstone，V1 不提供接收用户状态的 resolver API。
- package、草稿、提交、审核、release、artifact 和 Blob 引用全部保留。
- 管理员后台可以查看和恢复。
- 已知不可变 ReleaseDocument/artifact URL、公开图片和客户端 cache 仍可能访问；withdrawal 不作为物理删除或访问控制，但 Workshop 不再主动展示 locator。
- 软删除不级联修改或隐藏依赖该 package 的其它 DLC/MOD；这些依赖者仍有公开页面和历史 artifact，但浏览器使用新索引求解时以“前置不可用”失败。
- 恢复被删除 package 后，只有其中仍为 `available` 的正式 release 恢复候选资格；既有 `yanked` release 保持不可选择。只要其它版本约束仍满足，依赖者无需重发版本，客户端加载新 RegistrySnapshot generation 后即可进入有效解析结果，已固定旧索引的会话不静默变化。

### 11.2 PackageRelease yank

PackageRelease 保存 `yankedAt` 与 `yankedBy`，RegistrySnapshot 投影为 release 级 `available | yanked`：

- 管理员可以 yank 或 restore 一个精确 release；操作写最小审计并生成新 generation，但不改写或重新签名该 release、ReleaseDocument、`.dymod`、图片或其它 Blob。
- yanked release 保留在版本历史和精确详情中，并明确标记为禁止新安装。Index 保留历史展示摘要、完整 solver 事实、artifact identity 与只读 ReleaseDocument locator，用于识别和检查本地历史安装。
- yanked release 不进入新版本搜索、用户 exact pin 或新的有效闭包，也不再公开发现 artifact 安装 locator；既有可见性受控下载入口不得继续为它签发能力。当前 V1 历史 public URL/cache 无法追溯撤回；Patch 1 下 yank 前已签发且尚未过期的 300 秒 URL 仍可能访问，因此 yank 不撤销已经交付的 bytes 或 capability。
- 本地严格名称识别出的 yanked release 继续按真实精确版本参与历史依赖、冲突和 core 诊断。导入检查不得偷偷换版本；只有用户明确升级、降级或点击“修复依赖”后，resolver 才能提出同 package 的其它 `available` release，且全部变化必须进入统一差异视图。
- yank 不影响同 package 的其它 available release，也不级联隐藏依赖者。没有其它可用版本满足约束时返回可解释失败，yanked release 不能为了凑出结果重新成为候选。

## 12. 待决问题

当前没有阻塞 V1 `.dymod` 格式的待决项。V1 同时建立可扩展校验框架，但规则覆盖可以逐步增加；最终 `.dymod` 的归档闭包、哈希和签名仍由发布构建器针对实际输出重新验证，不能仅凭编辑器校验报告生成 artifact。

## 13. 决策记录

### DYM1：作者选择 PackageRelease SemVer

- 状态：已确认
- 作者在提交新 release 时通过 UI 选择或填写合法 SemVer。
- 服务端拒绝重复版本和低于该 package 已发布最高版本的版本。
- 管理员审核 release 内容，但不替作者修改版本号。
- 版本作用于整个原子 DLC/MOD 包，包内条目没有独立版本。

### DYM2：V1 只发布正式 x.y.z 版本

- 状态：已确认
- 正式 release 版本必须是三段数字 SemVer `x.y.z`。
- V1 拒绝 prerelease 和 build metadata。
- 测试内容保留在草稿、提交和审核流程，不进入公开 Registry Index 的可用候选。

### DYM3：归档只使用一个带签名 manifest

- 状态：已确认
- V1 取消独立 `integrity.json` 与 `signature.json`。
- `manifest.json.payload` 保存 package、entries、文件路径与哈希、Blob 引用等全部被签数据。
- `manifest.json.signature` 保存 Ed25519 algorithm、key ID 和签名值。
- 签名覆盖 RFC 8785 规范化后的严格 protected message：固定 `context`、根 `schemaVersion`、`signature.algorithm`、`signature.keyId` 与完整 `payload`；只有 `signature.value` 不签自身。
- artifact ZIP 的整体 SHA-256 在归档构建完成后计算并存入 PackageRelease 与 Registry Index，不写回归档形成循环。现有公开下载端点的 `GET` 与 `HEAD` 可以在 Patch 1 切换前完成 package/release 可见性校验后返回空 body `307`，并用稳定响应头 `X-Daoyuan-Artifact-SHA256: <64 位小写十六进制>` 与 `X-Daoyuan-Artifact-Byte-Length: <十进制字节数>` 描述目标；这些值不描述空重定向响应自身，因此不得用 `Digest`、`Content-Digest` 或 `ETag` 冒充目标表示元数据。Patch 1 的目标 private artifact route 只允许 `GET` 签发和计数，并返回 `200` 专用下载能力 Envelope；浏览器再以 `credentials: "omit"`、无 Cookie/Auth/DPoP headers 的独立 GET 读取 Blob。`HEAD` 改为不含 `Location` 的已鉴权 `200` 空预检，并继续使用上述两个公开 identity headers。新客户端 locator 的权威只来自 signed RegistrySnapshot/Index，运行时响应不得成为第二套目录或可见性事实源。

### DYM4：每个内容条目使用独立 JSON 文件

- 状态：已确认
- 每个 Worldbook、Character 和 Regex 条目各自生成一个 JSON 文件。
- 文件分别位于 `worldbooks/`、`characters/` 和 `regex/`。
- manifest 只保存条目索引、路径、默认开关、顺序和文件哈希，不重复正文。
- V1 不允许一个内容 JSON 同时承载多个 ManagedEntry。

### DYM5：DLC/MOD entryId 由服务端生成

- 状态：已确认
- 创建草稿条目时，由服务端生成带 `entry_` 前缀的 UUIDv7；作者不能填写或修改。
- `entryId` 不编码 package、条目类型、标题、管理名称或文件路径。
- 改名、换路径或在 Worldbook 与 Character 表达之间调整时，`entryId` 保持不变。
- 发布路径由当前类型和 `entryId` 确定；后续 release 沿用同一 ID，以便在临时版本差异和未来插件安装状态中稳定关联条目开关。

### DYM6：dymod 不保存 Discord 昵称

- 状态：已确认
- 公开 manifest 只保存稳定 `publisherId`，不保存 Discord 昵称或头像快照。
- Workshop 页面通过 `publisherId` 对应的发布者资料显示当前昵称与头像。
- PostgreSQL 可以保存昵称快照供页面和审核使用，但昵称不进入不可变 release，也不参与身份、所有权或鉴权。

### DYM7：内容文件只保存单个完整条目

- 状态：已确认
- `worldbooks/*.json` 每个文件保存一个 Worldbook 实体（展示名、完整 Worldbook、exact images）。
- `regex/*.json` 每个文件保存一个完整 Regex 条目。
- `characters/*.json` 保存与普通 Worldbook 完全同形的实体；类型差异只来自 manifest 索引。
- package ID、版本、依赖、路径与哈希只保存在 manifest，不复制进内容文件。
- 内容文件不单独保存 `schemaVersion`；根 manifest 的版本统一控制整份归档 Schema。

### DYM8：额外归档文件只允许 README 和 CSS

- 状态：已确认
- 根目录最多包含一个可选 `README.md`。
- `assets/` 下可以包含多个 `.css` 文本文件。
- V1 禁止 JavaScript、HTML、SVG、字体、嵌套压缩包和其它任意文件。
- 图片不进入归档，只能作为 manifest 声明的 Workshop Blob 引用。

### DYM9：README/CSS 使用 package 虚拟路径并编译为正式 Blob URL

- 状态：已确认
- V1 禁止 CSS `@import`。
- 草稿与 submission 的 README link/image destination 和 CSS `url(...)` 使用相对于当前文件的普通 POSIX 路径，解析后必须命中当前 package 唯一的 `assets[assetId].path`。
- 发布构建器把这些虚拟路径替换为当前 release manifest 已声明的 Workshop 图片 Blob URL；正式 README/CSS 不得残留虚拟图片路径。
- README 普通外部超链接可以保留，但外部图片禁止；CSS 禁止第三方网络 URL、`data:`、`javascript:`，两者都拒绝越界、绝对或悬空图片路径。
- 公开 Registry 渲染 README 时，图片白名单是当前所选 PackageRelease 冻结的 release assets exact HTTPS URL 集合；域名或 pathname 前缀匹配不构成授权，其它 release 的 URL 也不能复用到当前 README。
- Registry 与审核页只把 README 的 UTF-8 安全、有界 Markdown block 预览放进 React/RSC，并明确标记截断；合法 2 MiB 全文由绑定 exact release/submission 的独立 `text/markdown` 原文响应提供。原文响应不放宽图片白名单或审核鉴权，也不能把全文先放进 client props 再在浏览器截断。
- 作者通过资源选择器插入正确相对路径，不接触 `assetId`、private URL 或 public URL。
- 发布构建与校验必须使用 `remark`、`remark-gfm`、`postcss` 和 `postcss-value-parser` 解析 AST，不使用手写 tokenizer、正则扫描或字符串替换。

### DYM10：公开 release 使用 packageId + version 标识

- 状态：已确认
- 公开 `.dymod` 不保存 PostgreSQL 内部 `releaseId`。
- package ID 与版本号的组合在 Workshop 全局唯一，并作为公开 release 身份。
- PostgreSQL 仍可使用内部 `releaseId` 主键，但该值不属于公开格式。

### DYM11：manifest 保存发布时的展示标题

- 状态：已确认
- manifest 保存 PackageRelease 发布时的 `displayName` 快照，供离线查看。
- `displayName` 不参与 package 身份、依赖、所有权、签名权限或鉴权。
- 作者修改 Workshop 页面标题不会重写历史 `.dymod`。
- 详细说明保存在 README；manifest 不重复保存长描述。

### DYM12：依赖与冲突使用 ID 到 SemVer 的对象映射

- 状态：已确认
- `dependencies` 和 `conflicts` 都使用 `{ [targetId]: semverRange }`。
- 同一目标在同一关系中只能出现一次。
- 没有冲突时 `conflicts` 编码为空对象 `{}`，不省略字段，也不使用数组；正式 DLC/MOD 的 `dependencies` 不得为空，因为必须存在通往 `daoyuan.core` 的路径。
- 目标只能是完整 DLC/MOD package ID 或 CardComponent ID，不能是 `entryId`。

### DYM13：只有 MOD 保存 publisherId

- 状态：已确认
- MOD manifest 必须保存公开 `publisherId`，并与 package ID 中的发布者段完全一致。
- DLC 是 DaoYuan 官方内容，不保存个人 `ownerProfileId`，也不保存或伪造 Discord `publisherId`；创建/修改 profile 只存在于数据库审计，DLC 管理权限始终取决于当前有效 admin 角色。
- Zod Schema 使用 `type: "dlc" | "mod"` 判别两种 package 身份结构。

### DYM14：域分离 protected message 使用 RFC 8785 后由 Ed25519 签名

- 状态：已确认
- protected message 固定为 `{ context: "daoyuan.workshop.dymod", schemaVersion, algorithm, keyId, payload }`，使用 RFC 8785 JCS 规范化为 UTF-8 字节。
- `schemaVersion`、`algorithm`、`keyId` 与 `payload` 都从同一 manifest 逐值复制并受签名保护，不能用未签 header 改变 decoder 或 key selection。
- 使用 RFC 8032 Ed25519 对规范化字节签名。
- `signature.algorithm` 固定为 `Ed25519`，不允许作者或 manifest 选择其它算法。
- `signature.value` 使用无 padding、decode/re-encode canonical 的 64-byte Base64URL。

### DYM15：V1 使用单 active key 与永久历史公钥

- 状态：已确认
- 同一时间只有一个 active Ed25519 私钥为新 release 签名。
- 新 ReleasePublication 冻结 active `keyId`，同一 publication 重试不随轮换变化。
- manifest 必须保存 `keyId`；Workshop 提供 trust-domain 隔离、严格版本化的公开 `keyId -> raw Ed25519 public key` registry。
- V1 private keyring 只允许 `1 active + 最多 7 retained`；retained key 只能为已冻结 publication 重试，不能签署新 publication。
- 轮换时新增 key ID；旧私钥退出 active 后只服务于已冻结该 keyId 的 publication 重试，直到这些 publication 成功或被明确终止才可移除。旧公钥永久保留，历史 `.dymod` 继续可验证。
- 公开 key registry 是密码学 JCS 文档：服务端完成严格版本化 Zod decode/current re-encode 后只生成一次 RFC 8785 canonical bytes，ETag、Content-Length 与 HTTP body 都绑定这组 exact bytes。它不能改走普通 `JSON.stringify` browser encoder；但仍必须使用 Workshop 统一的 `3,500,000` bytes ceiling 对 canonical UTF-8 长度 fail closed。
- V1 不实现自动吊销系统；密钥泄露按人工安全事故处理。

### DYM16：files 完整覆盖 manifest 之外的归档文件

- 状态：已确认
- `payload.files` 必须完整、无重复地列出除 `manifest.json` 自身外的所有文件。
- 每项只包含 `path`、`sha256` 与 `byteLength`，并按路径字典序保存。
- 未登记文件、缺失文件、重复路径、大小不符或哈希不符都使验证失败。
- manifest 不记录自身哈希；其完整性由 payload 签名保证。

### DYM17：Blob 元数据集中保存在 manifest

- 状态：已确认
- manifest `payload.assets` 使用稳定 `assetId` 保存逻辑资源标签、package 内规范虚拟路径与当前 release 的 `blobId`；`payload.blobs` 集中保存每个不可变外部图片的 URL、SHA-256、媒体类型、尺寸和字节数。
- Worldbook/Character 发布正文直接保存与上游 `images.schema.json` 同形的 URL/theme/tags/comment；Image URL 必须精确命中同一 manifest asset/blob 闭包，不重复 blobId 与媒体元数据，也不保留图片 `assetId`。
- manifest 不允许重复 `blobId` 或 SHA-256。
- submission README/CSS 的相对图片路径必须命中 `assets[assetId].path`；发布构建后的 Blob URL 必须能经同一 asset 映射到 `payload.blobs`。
- 虚拟图片路径只属于 package 资源命名空间，不是 ZIP entry；图片二进制仍不进入 `.dymod`。

### DYM18：blobId 直接使用最终内容 SHA-256

- 状态：已确认
- `assetId` 是 package 内跨版本稳定的逻辑资源身份，使用平台生成的 UUIDv7；它与内容哈希承担不同职责。
- `blobId` 格式固定为 `sha256:<64位小写十六进制>`。
- 哈希针对正式发布所引用的最终图片字节计算，不使用原始上传文件名或草稿 ID。
- `blobId` 必须与 Blob 记录中的 `sha256` 完全一致。
- 同一 asset 被多个 Worldbook/Character Image 行、README 节点或 CSS 位置引用时共享同一 `blobId`；V1 不允许两个不同 `assetId` 在同一 release 中重复映射到相同 `blobId`。

### DYM19：manifest 不保存时间字段

- 状态：已确认
- manifest 不包含创建、更新、审核或发布时间。
- 时间只存在于 PostgreSQL 与 Workshop API，不参与 package 身份或签名。
- 相同提交快照重新构建时不因构建或审核时间产生不同 artifact。

### DYM20：entries 使用 entryId 对象索引

- 状态：已确认
- manifest `payload.entries` 使用 `{ [entryId]: EntryIndex }`，不使用条目数组。
- `EntryIndex` 保存类型、内容文件路径与默认开关，不重复 `entryId` 或条目正文。
- 条目对象的 key 顺序不具有加载语义；`worldbookOrder` 与 `regexOrder` 是唯一顺序来源。
- Worldbook 正文中的 `extensions.display_index` 只保留 SillyTavern 源端界面展示顺序；它不参与
  Workshop 身份、加载顺序或 Tavern target behavior projection，目标端按 `worldbookOrder` 写入。

### DYM21：多个 CSS 使用显式 styleOrder

- 状态：已确认
- manifest 保存 `styleOrder: string[]`，按作者设定顺序列出全部 CSS 路径。
- 每个 CSS 必须恰好出现一次；没有 CSS 时编码为 `[]`。
- 编辑器以稳定身份通过 `@dnd-kit` 的 pointer、touch 与 keyboard 输入生成顺序，并保留上移/下移控件；排序 mutation 服从整份 draft 的全局 revision CAS。文件名、目录枚举与 ZIP 顺序不决定样式先后。
- 不同 package 的 CSS 先后仍由依赖图中的 package 加载顺序决定。

### DYM22：manifest 使用固定顶层骨架

- 状态：已确认
- 根对象只包含 `schemaVersion`、`payload` 与 `signature`。
- `payload` 固定包含 `package`、`dependencies`、`conflicts`、`entries`、`ordering`、`files`、`assets` 与 `blobs`。
- `signature` 固定包含 `algorithm`、`keyId` 与 `value`。
- 同一语义只允许在一个位置表达，禁止通过重复字段形成多套事实源。

### DYM23：所有包必须通过依赖路径连接 core 根节点

- 状态：已确认
- manifest 不设置独立 `compatibility` 字段。
- 除 `daoyuan.core` 自身外，每个正式 DLC/MOD 与每个 CardComponent 都必须通过一个或多个硬依赖最终到达 `daoyuan.core`。
- 包可以直接依赖 `daoyuan.core`，也可以依赖另一个最终连接到 core 的 DLC、MOD 或 CardComponent；不要求每个 release 都直接包含 core dependency。
- `daoyuan.core` 是本地快照匹配到的精确 CardManifest 根节点，不是下载项；resolver 使用用户确认的精确 core 版本检查路径末端指向 core 的 SemVer 约束。
- 发布校验与浏览器本地 resolver 都拒绝无法到达当前 `daoyuan.core` 根节点的孤立包或组件。
- 正式发布前，新 release 必须至少针对当前受支持的一个 `CardManifest.coreVersion` 完成一次全依赖求解；不存在任何可解 core 版本时不得进入人工审核或发布。
- 用户在临时方案中启用或切换版本时，浏览器 resolver 仍须针对本地快照识别并确认的精确 core 版本重新求解，不能用发布时的成功结果代替。

### DYM24：条目正文直接使用 SillyTavern 现有结构

- 状态：已确认
- `worldbooks/*.json` 与 `regex/*.json` 直接保存当前 DaoYuan `source.json` 使用的完整 SillyTavern 条目字段，不建立第二套 Workshop 正文字段模型。
- Workshop Web 编辑器提供友好表单，但提交、审核与正式 `.dymod` 都由同一套严格 Zod Schema 约束并规范输出。
- Workshop 自身的 `entryId`、默认开关、package 归属、路径和哈希只存在于 manifest 索引；普通 Worldbook 与 Character 都在共享实体外层保存 exact Image。
- 后续 SillyTavern 客户端不需要把 Workshop 自定义正文字段再次翻译成另一套条目结构。

### DYM25：entryId 与 SillyTavern 本地 id 分离

- 状态：已确认
- `entryId` 是 Workshop 中跨 PackageRelease 版本差异、未来插件安装状态和资源关联使用的唯一稳定身份。
- Worldbook 与 Character 底层 Worldbook 的数字 `id` 只保证在当前 package release 内唯一；它不跨 package 唯一，也不参与依赖或跨 release 稳定关联。
- Regex 正文中的 UUID `id` 由 Workshop 生成并随同一 `entryId` 跨 release 保持稳定，但不能替代 Workshop `entryId`。
- 多个包真正合并到用户角色卡时，未来客户端必须为 Worldbook 分配不冲突的本地数字 `id`；V1 只定义该边界，不实现 SillyTavern 应用流程。

### DYM26：manifest 默认开关由条目正文派生

- 状态：已确认
- 作者只通过 Web 表单维护 SillyTavern 条目自身的开关，不单独填写 manifest `defaultEnabled`。
- Worldbook 与 Character 的 `defaultEnabled` 等于底层 Worldbook `enabled`；Regex 的 `defaultEnabled` 等于 `!disabled`。
- 发布构建器从规范条目正文生成 `EntryIndex.defaultEnabled`；发布校验重新计算并拒绝任何不一致。
- `EntryIndex.defaultEnabled` 与 ordering 的规范化投影进入该精确 PackageRelease 的 ReleaseDocument，不进入全量 Registry Index；浏览器只在版本求解得到 exact closure 后加载。它仍由正文单向派生，不能成为第二套可编辑事实源。

### DYM27：软删除不向依赖者级联

- 状态：已确认
- 管理员软删除只改变明确选中的 package，不自动删除、隐藏或改写依赖它的其它 DLC/MOD。
- 被依赖 package 在新 Registry Index 中只留下 withdrawn tombstone，不再是可用候选，因此浏览器返回结构化“前置不可用”错误，不能进入有效解析结果。
- 依赖者的公开页面、release 和 `.dymod` 下载保持可用；页面可以展示当前不可解析状态，但不伪装成被管理员删除。
- 被依赖 package 恢复后，只有仍为 `available` 的正式 releases 重新成为候选；既有 `yanked` releases 保持不可选择。只要 SemVer、冲突和根可达性仍满足，依赖者在客户端加载新 generation 后恢复可解，不需要重发版本，当前固定旧索引的会话不自动改变。

### DYM28：公开文案随 PackageRelease 版本化

- 状态：已确认
- MOD/DLC 的公开标题、简介和 README 不允许绕过 release 原地修改。
- 修改任一公开文案都必须创建更高 SemVer 的新 PackageRelease；历史 release、manifest 与 README 保持不可变。
- 包主页按明确的 release 展示对应文案；最新页面可以默认展示最新已发布 release，但不得把新文案回写到历史版本。
- MOD 的文案变更与其它新版本相同，必须重新经过管理员审核，不设置文案免审路径。

### DYM29：Neon 使用关系表与 JSONB 混合持久化

- 状态：已确认
- Workshop PostgreSQL provider 固定为 Neon。
- package 身份、所有权、release、依赖、冲突、审核、权限、软删除、Blob 引用与审计使用规范化关系表和数据库约束。
- Worldbook、Regex、Character 正文以及草稿、submission 和 release 内容快照使用带显式 `schemaVersion` 的 JSONB，并通过版本对应的 Zod Schema 验证。
- 已发布 release 与提交快照不可变；只有可变草稿在下一次成功写操作中执行 lazy migration 持久化。
- 图片和 `.dymod` 二进制不写入 Neon，只保存对象引用、哈希、元数据和引用关系。

### DYM30：Workshop 对象存储使用 Vercel Blob（历史决策；Cloudflare 线已改用每环境独立 R2 buckets，见 [`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md)）

- 状态：已确认；平台已修订为 Cloudflare R2（Patch 1 private 交付已实施）
- Workshop 作者的 canonical 图片、正式图片、ReleaseDocument 和 `.dymod` artifact 使用当前环境受控的对象存储/CDN；Production 与 Preview 各自拥有隔离的 public/private Store。source upload bytes 只存在于有界 Workshop invocation 内存；private Store 保存草稿、submission、审核对象，以及正式 `.dymod`；public Store 保存 ReleasePublication 的正式目标图片与 ReleaseDocument。当前 V1 的 public `.dymod` 只保留到逐环境迁移和 cleanup 完成。目标 bytes 可以在 publication 中预先写入，但只有 signed RegistrySnapshot `current` 切换后才成为公开可发现 release；首发未完成便硬删除时按独立 cleanup 记录回收。
- Workshop 对象存储与现有角色卡图片、Scripts artifact 的 R2/CDN 显式发布管线相互独立；Workshop 运行时不得写入或复用现有 release bucket。
- 正式图片写入当前环境 public Store 的 `packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp`，`.dymod` 写入当前环境 private Store 的同一逻辑前缀 `artifact.dymod`；发布后不得原地覆盖。
- Neon 保存对象存储 identity、pathname、稳定 provider object identity、哈希、大小、媒体元数据与引用关系；不得持久化 private artifact 的短期签名 URL。对象存储只拥有二进制对象。

### DYM31：新草稿资源私有，继承资源复用基线正式对象

- 状态：已确认
- 原始图片由 3 分钟 upload intent 的同源 endpoint 有界接收，不写 Raw/quarantine object。完整 body admission 后立即释放 declared source reservation；plan 前失败或取消立即释放未转换的 8 MiB headroom。plan 后失败统一把 exact object 标记为 `pending_delete` 并立即交给 Asset GC Queue；Queue consumer 幂等执行 `DELETE + HEAD`，确认对象不存在后才释放 exact allocation，provider 失败则重试当前消息。
- 首版、新增或替换图片引用规范化后的 private WebP；续版未修改图片引用同 package `baseReleaseId` 已有的 public 正式 WebP，不复制回 private Store。
- 两种来源都由服务端绑定并进入不可变 submission；作者不能提交任意 Store、pathname 或 URL。private 对象通过 Workshop 鉴权接口预览，继承对象保持其既有公开属性。
- 审核批准后，发布构建器按冻结来源读取并重新验证对象，把相同字节写入新 release 自己的 `packageRecordId/version` 前缀，不再次转码，也不让新 manifest 继续引用旧 release URL。
- manifest `payload.blobs` 只保存正式 public URL；private pathname、临时访问地址或上传令牌不得进入 `.dymod`。
- private 规范对象失去最后 draft/submission 引用和短期 ready intent owner 后，事务立即写 `asset_gc` Outbox 并进入两阶段孤儿资源回收。Queue consumer 在删除前重新验证引用、owner、identity 与 lease；已发布 public Blob 永不受草稿回收影响。

### DYM32：MOD 使用单一不可变所有者

- 状态：已确认
- MOD 创建时绑定唯一 `ownerProfileId`，并由该 profile 的公开 `publisherId` 生成不可变 package ID。
- V1 不支持共同维护者、协作者写权限、组织发布者或所有权转移。
- 管理员可以审核、withdraw/restore MOD package，并 yank/restore 精确 release，但不能把 package 重新分配给另一账户。
- V1 不提供 fork 功能，也不提供从现有 package 一键复制内容创建新 MOD 的路径。

### DYM33：正式图片规范化为静态 WebP（历史 Vercel 线使用 sharp；Cloudflare 线经 Images binding，输出契约不变）

- 状态：已确认
- 平台修订：Cloudflare provider 经 Images binding 实现同一规范化契约，不加载 native `sharp`；下列 `sharp` 要求为历史 Vercel provider 的实现细节。
- 实现必须在拥有图片流水线的 workspace 中显式声明图片处理依赖（历史 Vercel 线为 `sharp`），不依赖框架的传递依赖，也不手写图片格式、EXIF、尺寸解析或编解码器。
- 原始上传只接受最大 10 MiB 的 JPEG、PNG 与静态 WebP；规范化处理完整解码并拒绝动画、损坏、超过 4000 万像素或任一边超过 8192 的输入。
- 规范输出先把 EXIF 方向应用到像素，再以最长边 4096、`fit: "inside"`、禁止放大编码为保留透明通道的静态 WebP；输出超过 8 MiB 时拒绝。
- 不调用元数据保留 API（历史 Vercel 线为 `keepMetadata()`/`withMetadata()`），依靠默认输出移除 EXIF、ICC、XMP、IPTC 等元数据并转换到 sRGB。
- manifest `blobId`、SHA-256、MIME、宽高和字节数全部从规范 WebP 字节生成；审核与正式发布不再次转码。原始上传文件不进入 public Blob，也不提供原文件下载。

### DYM34：同一 package 的版本审核串行

- 状态：已确认
- 每个 package 任一时刻最多存在一个未完成的 draft、submission 或 ReleasePublication 工作流。
- draft 提交并冻结后，作者不能创建或编辑下一版本；当前 submission 发布或驳回后才能开始下一份草稿。首发前整体硬删除 package 会终止并删除这份 aggregate，不是开启下一版本或撤回 submission。
- Neon 使用覆盖 `draft | awaiting_review | approved` 三个真实未完成 WorkItem 状态的部分唯一约束，阻止并发请求创建第二条工作流。提交事务直接创建 immutable submission 并进入 `awaiting_review`；publication 的 `pending | running | failed` 由自身 aggregate/attempt 拥有，`publishing | publish_failed` 只作为 UI 派生 stage。`ValidationRun` 是绑定当前 draft revision 的独立对象，不作为 submission 状态塞进该唯一约束。
- V1 不处理多个待审版本的审核顺序、rebase 或过期 diff 基线。

### DYM35：MOD 与 DLC 都允许具备权限的创建者自审

- 状态：已确认
- 当前拥有有效 `moderator` 或 `admin` 角色的作者可以审核并批准自己拥有的 MOD release。
- 当前拥有有效 `admin` 角色的创建者可以审批自己创建的官方 DLC release；moderator 没有 DLC 审批权限。
- V1 不要求 reviewer profile 与 `ownerProfileId` 不同，也不设置双人复核或职责分离工作流。
- DLC/MOD 自审与其它审核使用完全相同的不可变 submission、权限复查、发布验证和审计记录；必须保存 reviewer profile、角色与 submission hash。任何 package 都不能因自审跳过完整校验、submission 或审批记录。

### DYM36：banned 停用全部 Workshop 写权限

- 状态：已确认
- Workshop mutation 先要求 profile `status === "active"`，再判断默认发布能力或 moderator/admin 角色。
- `banned` profile 不能创建、编辑、上传、提交、硬删除未发布 package、审核、发布 DLC、withdraw/restore package、yank/restore release 或管理角色。
- banned 不删除角色关联；恢复为 `active` 后原角色重新生效。
- 该状态只作用于 Workshop，不影响共享 Discord 会话、Wiki 登录或点赞额度。

### DYM37：V1 不导入或复制现有 package

- 状态：已确认
- V1 不支持把本地 `.dymod`、现有 Workshop release 或其它作者的 package 导入、fork 或一键复制为新草稿。
- 新 package 从 Web 编辑器的空白草稿开始；已拥有 package 的新 release 只在原 package identity 内创建，不能把内容复制成另一 package identity。
- 该边界同时避免为导入来源、所有权继承、签名去信任和复制后的 Blob 归属建立额外工作流。

### DYM38：profileId 是内部 UID，publisherId 是永久公开假名

- 状态：已确认
- `profileId` 使用服务端生成的 UUIDv7 和 PostgreSQL `uuid` 主键，是 owner、RBAC、审核与审计使用的唯一内部用户 UID；它不进入公开 `.dymod`。
- `publisherId` 固定为 `pub_v<正整数 keyVersion>_<32位小写十六进制>`，digest 取独立 publisher HMAC-SHA-256 输出的前 16 字节，并由数据库唯一约束防止重复。
- `publisherId` 只在 profile 首次创建时生成并永久保存。publisher HMAC 密钥换代后，已有 profile 继续使用原 ID；新 profile 使用新的 `pub_vN_`，无需升级 `.dymod` schemaVersion。
- Discord subject 通过独立、可换代的 server-only `discordSubjectKey` 查找稳定 `profileId`；旧 lookup key 命中后惰性更新 lookup key，不改变 `profileId`、`publisherId` 或任何 package ownership。
- 公开 `publisherId` 从来不是认证凭证；所有权限仍要求有效会话映射出的 `profileId` 和当前数据库状态。

### DYM39：图片配额、规范化时机与孤儿回收

- 状态：已确认
- source upload 每张最多 10 MiB、4000 万像素、单边 8192；只接受 JPEG、PNG 与静态 WebP，并必须在 intent 创建后 3 分钟内完成同源 body admission，不写 Raw 对象。
- Workshop 在进入草稿前从有界内存把上传规范化为最长边 4096、禁止放大、最多 8 MiB 的静态 WebP（Cloudflare provider 经 Images binding，历史 Vercel provider 使用 sharp）；只有 canonical 对象写入 private Store。
- 单个 release 最多 100 个图片引用；按不同 `blobId` 去重后的规范图片总量最多 100 MiB。每个 profile 的 upload reservation 与仍物理存在的不同 private canonical 对象配额为 128 MiB；从 `baseReleaseId` 继承的 public 正式图片不计入该 private 配额。
- 每个 profile 的 PostgreSQL 可变 MOD 草稿逻辑配额为 8 MiB，按全部自有 mutable draft 的版本化 payload、条目、README、CSS 和文本资源的规范 UTF-8 字节合计；图片不重复计入。ValidationSnapshot、submission、release、审核和数据库物理开销不计入个人配额，官方 DLC 也不归属某个 admin 的个人配额。
- 草稿 mutation 必须在 revision CAS 的同一事务中原子检查并更新 PostgreSQL 逻辑用量；超额写入失败且不得部分保存。private Blob 配额继续根据 Neon 中的对象归属、引用和 `byteLength` 原子预留，不能依赖 Blob 列表推算。
- submission 冻结、审核预览与正式发布使用同一规范字节；批准时按已验证的 public 基线或 private 草稿来源读取，只重新验证并复制到当前 `packageRecordId/version` 前缀的哈希 pathname，不再次编码。
- private 规范对象最后一个 draft/submission 引用和短期 ready owner 移除后即成为可回收孤儿；同一事务写 immediate GC handoff。仍被任何草稿、审核快照或 ready intent 引用的对象不清理。
- Neon owner/引用关系和 `planned -> active | pending_delete -> deleted` 状态是 GC 事实源；删除前再次验证零 owner/引用，只有 `DELETE + HEAD` 确认不存在后才释放 exact allocation，失败保留 `pending_delete` 并重试。public/private 的正式已发布对象永久保留，只在同一 release 内按内容哈希去重，不跨 release 复用物理对象。

### DYM40：正式 Blob 按 package/release 分区

- 状态：已确认（Patch 1 存储修订尚未实施）
- 正式对象在 public/private Store 中共享逻辑前缀 `packages/{packageRecordId}/releases/{version}/`；public 图片位于 `assets/{sha256}.webp`，private 归档固定为 `artifact.dymod`。Store 是对象身份的一部分，不能仅凭相同 pathname 混用。
- Production 与 Preview 通过不同 Store 和不同令牌隔离，pathname 不重复编码环境。Store 只能由部署配置选择，不能来自请求或用户输入。
- `packageRecordId` 只能来自 package 创建时生成且永不复用的内部 UUIDv7，`version` 只能来自服务端验证后的 release identity；不能使用展示名、公开 package ID 或作者输入的任意路径，正式版本固定为 `x.y.z`。
- 同一 release 的相同图片哈希只保存一次；不同 release 即使内容相同也分别保存对象，保证目录能够完整表达该 release 的实际存储用量和归属。
- 前缀遍历只用于运维核对和定位；配额、用量与引用关系仍以 Neon 为事实源，不能依赖 Blob 列表完成授权、计费或垃圾回收判断。

### DYM41：V1 建立可扩展校验系统框架

- 状态：已确认
- V1 实现统一 `ValidationRule` registry、版本化 ruleset、不可变 ValidationSnapshot、持久化 ValidationRun 与结构化报告；第一版允许规则数量和覆盖面不完整，但新增规则不能要求改写编辑器、提交或审核协议。
- 完整 ruleset 只在作者明确点击“完整校验”或“提交审核”时运行；自动保存和普通字段输入不创建 ValidationRun。编辑器即时字段提示使用共享 Schema/locator，但不具有提交门禁效力。
- 每次 run 固定绑定 `draftId + revision + snapshotHash + rulesetVersion`。草稿或 active ruleset 改变只让旧结果变为过期，不改写历史 run；过期结果不能用于提交。
- V1 可以同步运行规则，但 run 状态、输入和报告模型支持未来异步 worker。系统异常与内容 finding 分开，重试不能产生不同身份的输入快照。
- 报告项包含稳定 `ruleId`、规则版本、`error | warning | info`、人话说明，以及 package、文件、`entryId`、`assetId`、JSON Pointer 或文本位置 locator。
- 校验器只读快照并输出报告，不修改草稿或创建 submission。只有当前 revision 在当前 ruleset 下完成校验且没有 `error` 时，服务端才把同一快照原子提升为 submission。
- 任何 `error` 都阻止提交，作者和审核员都不能单次忽略或强制放行；`warning` 与 `info` 不阻止提交但必须随报告进入审核。严重级别只能通过新 `rulesetVersion` 改变，不能在 UI 或单个 submission 上临时覆盖。
- submission 永久绑定来源 ValidationRun、`rulesetVersion` 和报告。active ruleset 后续更新不自动重跑或使待审 submission 失效；新规则只作用于之后的 submission，审核员需要时通过人工驳回要求重提。
- `ValidationRule` 与 ruleset 只由 Workshop 仓库中的显式代码 registry 定义并随审查、测试和部署启用。Neon 只保存规则身份/版本、快照、运行与报告，不保存可执行源码；V1 不提供管理员规则编辑器、表达式 DSL、单次规则开关或任何数据库动态代码执行路径。
- 首批规则把 Schema、标识、SemVer、依赖图、冲突、资源/README/CSS 引用与归档闭包接入统一 registry，并复用 Zod、`semver`、`@dagrejs/graphlib`、`remark`、`remark-gfm`、`postcss` 与 `postcss-value-parser` 等成熟依赖；最终 artifact 仍由发布构建器重新验证哈希、Blob 和签名。
- 当前作者政策（`2026-09-05.v2`）：只要草稿含任一启用的 `character` 条目，
  `character.injection-dependency` 就要求 dependencies 直接声明
  `daoyuan.regex.workshop_character_injection`。仅禁用角色或普通条目不触发；核心组件、
  传统角色池、传递依赖与 conflicts 声明不能替代。缺失时整份草稿产生一条 `error`，
  定位到依赖列表并阻止提交；已有 `relations.graph` 继续校验稳定 SemVer 固定版本或范围、
  目标存在与完整依赖图可解析性。此规则只用于后续完整作者校验，不改变 V1 报告格式、
  历史报告、已绑定 submission 或存量包安装语义；旧校验结果按 ruleset 过期机制处理。

### DYM42：两个 Neon 数据库与四个对象存储 bucket/Store

- 状态：已确认；平台已修订为 Cloudflare R2（Patch 1 private 交付已实施）
- Production 与 Preview 使用两个独立 Neon 数据库和独立连接配置；运行时只持有当前环境连接，不支持动态选择数据库或跨环境查询。两库使用同一套 schema 定义，但分别迁移和记录版本。
- Cloudflare 线：Production 使用 `daoyuan-workshop-public` 与 `daoyuan-workshop-private`；Preview 使用 `daoyuan-workshop-preview-public` 与 `daoyuan-workshop-preview-private`，分别挂载到对应环境的 Worker R2 binding（历史 Vercel 线为 `workshop-blob-*` Store）。运行时不支持 private bucket alias、fallback 或第二 binding。
- 每个部署环境只挂载自己的 public/private 对象存储凭据；Preview 凭证不能访问 Production bucket/Store。bucket/Store identity 和令牌值不写入仓库或 `.dymod`。
- private Store 保存草稿新增/替换后的 canonical 图片、submission private 引用、审核资源与正式 `.dymod`；source upload 不落对象存储。public Store 保存正式图片，并作为同 package 下一版本未修改图片的只读继承来源。跨 Store 发布只能发生在同一 environment 内。
- 全部 Blob 操作经过统一路径策略，业务用例不得接收或拼接完整 pathname；Store 选择只能来自部署配置。
- Production 与 Preview 使用不同的 Ed25519 发布密钥和 `keyId`；Preview 不得持有 Production 私钥。
- 数据库和 Blob 用量、引用及环境归属仍以当前环境 Neon 数据库中的关系记录为事实源，前缀遍历只用于运维核对。

### DYM43：Neon 使用 Drizzle 和显式迁移命令

- 状态：已确认
- Workshop 使用 `drizzle-orm` 与 `@neondatabase/serverless` 访问 Neon，使用 `drizzle-kit` 生成、检查和执行版本化 SQL migration；依赖由 `apps/workshop` 自己拥有。
- Runtime 只使用当前环境 pooled 连接：Production 为 `STORAGE_PROD_DATABASE_URL`，Preview 为 `STORAGE_PREVIEW_DATABASE_URL`；migration 只使用对应的 `STORAGE_PROD_DATABASE_URL_UNPOOLED` 或 `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED`。数据库 client 通过普通 lazy 工厂创建，不在模块顶层初始化，也不用 `Proxy` 包装。
- `VERCEL_ENV=development` 或未设置时固定使用 Preview 连接且不得回退 Production，避免本地误连正式数据。
- Production 与 Preview 共用一份已提交 Git 的 migration history，各自在自己的数据库 migration journal 中记录进度，不维护两套 schema 分支。
- Workspace 提供 `db:generate`、`db:check`、`db:migrate:preview` 与 `db:migrate:production`；migration 和外部数据库写入都不进入 Turbo cache。
- `next build`、Vercel Build Command、应用启动、请求处理和普通 deploy 都不能自动迁移。先显式迁移并验证 Preview，再由操作者显式迁移 Production。
- Production 禁止 `drizzle-kit push` 和自动 down migration。Workshop 上线后，破坏性结构变化
  使用 forward-only expand/contract migration，保证迁移期间旧代码仍可工作。
- Workshop 发布前曾允许把只服务未发布形状的 schema、producer、consumer、migration 和固定
  catalog 证据原子 rebaseline 为最终基线；该策略现已终止。已应用到 Production 的 migration、
  journal 与 snapshot lineage 不可改写，后续使用 forward-only expand/migrate/contract。远端
  destructive rebaseline 只属于另行明确授权的灾难恢复或确认可丢弃环境重建，不能替代正常演进。
  历史 final-state 收敛见
  [`workshop-prelaunch-historical-compat-sweep`](../decisions/2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
  与 [`workshop-integrity-orphan-functions`](../decisions/2026-08-19-workshop-integrity-orphan-functions.md)。

### DYM44：Production 使用 Neon Free 时间点恢复

- 状态：已确认
- Production 的 Neon restore window 保持为 Free 方案允许的最大值；实际可恢复范围最多为 6 小时或累计 1 GB 数据变更量，先达到者为准，不能把它表述为固定 6 小时 SLA。
- V1 只依赖该免费时间点恢复能力，不增加付费定时快照、周期性 `pg_dump` 或站外备份系统。Preview 数据库只做尽力恢复；即使灾难恢复最终选择重建，也必须先完成 fresh per-environment preflight、明确现有数据处置，并对该次破坏性操作取得单独授权。
- 事故恢复由操作者先预览目标时间点的数据，再在 Neon 控制台显式执行。Workshop 应用、build、deploy 和 migration 命令都不能自动恢复数据库。
- 执行 Production migration 前必须确认时间点恢复仍已开启，并接受高写入量可能让有效窗口短于 6 小时的限制。

### DYM45：首发前可以硬删除，首发后历史对象只撤下不删除

- 状态：已确认
- 是否允许硬删除只取决于 package 是否已经产生正式 release。未发布 MOD 即使已经提交、待审或被驳回，owner 仍可删除整个 package。
- 未发布 package 以根记录为边界在一个事务中硬删除，draft、submission、人工审核和其它专属关系由数据库外键级联清理；删除后不保留空 package shell，并释放该 owner 名下的 `slug`。
- Blob 引用随数据库记录移除，private Blob 二进制继续通过既有零引用延迟回收流程清理，不由删除请求同步遍历对象存储。
- 首发 ReleasePublication 若规划或写入过 public 对象，删除事务必须先把完整 ReleasePublicationObject 清单复制为不随 package 级联的 BlobCleanupBatch/BlobCleanupItem，再使发布失效并删除领域记录。cleanup 保存环境/Store、pathname、已知哈希/长度与 `workflowRunId`，等待该运行终止后删除并确认对象不存在。
- `packageRecordId` 永不复用；重新使用相同 slug 会获得新存储命名空间，因此清理延迟不会造成新旧对象冲突。硬删除与最终 PackageRelease 事务使用同一数据库互斥条件：正式 release 先创建则删除失败，删除先提交则旧 Workflow 不能再完成。
- package 产生过正式 release 后，V1 禁止硬删除和释放 `slug`。管理员只能使用 package 级可恢复 withdrawal 或 release 级可恢复 yank；所有 release、submission、审核、artifact 和 Blob 保持不变。

### DYM46：删除草稿图片时原子清空当前引用

- 状态：已确认
- 当前草稿中的图片即使已被引用也允许删除；删除请求必须携带当前 `expectedRevision`，不能按请求到达顺序覆盖较新的草稿。
- 同一次原子保存删除资源映射、把所有 Worldbook/Character Image 对该资源的 `assetId` 置为 `null` 并保留 metadata，同时通过 `remark`/`remark-gfm` 与 `postcss`/`postcss-value-parser` AST 清空 README/CSS 中命中该资源的 destination/`url(...)`。
- 清空操作保留周围 Markdown 文本与 CSS declaration，不使用字符串扫描，也不删除作者的其它内容。
- 不完整草稿仍可保存，但空引用必须产生可定位的校验错误并阻止提交；待审 submission 和历史 release 保持不可变。

### DYM47：assetId 是资源跨版本身份

- 状态：已确认
- `assetId` 是同一 package 各个 PackageRelease 之间识别同一逻辑资源的唯一身份；虚拟路径、`blobId`、标签和 URL 都不承担版本身份。
- 单个资源不维护独立 SemVer。每个 PackageRelease 只冻结该版本的 `assetId -> path + blobId` 快照，资源差异按 `assetId` 计算。
- 新版本可以保留 `assetId` 并修改虚拟路径、替换为新的 `blobId`，或同时修改两者；当前草稿的新保存覆盖旧草稿映射，不建立资源内部修订历史。
- 路径改名通过 revision CAS 原子更新当前 README/CSS 相对引用，Worldbook/Character Image 行继续引用同一 `assetId`；内容替换不需要改变任何引用。
- 历史 release 的映射、public Blob 和 `.dymod` 永不原地覆盖。删除资源后重新创建，即使复用旧路径，也生成新的 `assetId`。

### DYM48：下一版本只从最新正式 release 派生

- 状态：已确认
- 已发布 package 创建下一版本时，只能以当前最高 SemVer 的最新正式 PackageRelease 为基线；服务端在确认没有其它未完成工作流的同一事务中创建 Draft 并保存内部 `baseReleaseId`。
- 新草稿完整继承最新 release 的可编辑内容、dependencies、conflicts、条目、README、CSS、顺序和资源映射，并保留全部 `entryId` 与 `assetId`。新 release 版本号仍须由作者选择并严格高于当前最高版本。
- 每个 PackageRelease 在 Neon 中另存不可变 authoring snapshot，保留 README/CSS 相对虚拟路径和全部可编辑结构。续版克隆与版本差异读取该快照，不从已编译 public URL 的 `.dymod` 反向解析；发布 artifact 仍只包含编译后的最终文本。
- `baseReleaseId` 只属于 PostgreSQL 中的草稿血缘、差异和审核基线，不进入 manifest 或 `.dymod`。
- V1 不允许从历史 release 或空白内容创建续版，不实现版本分支、rebase 或历史 release 恢复编辑。驳回修订继续从被驳回 submission 派生，并沿用原 `baseReleaseId`。

### DYM49：续版未修改图片零复制继承

- 状态：已确认
- 草稿资源来源是服务端受控的严格判别联合：`inherited_release` 只能指向本 package `baseReleaseId` 中完全匹配的 `assetId + blobId`，`draft_private` 只能指向当前环境、当前 profile/package 有权使用的规范 private 对象。作者不能填写 Store、pathname 或 URL。
- 创建下一版本时，未修改图片保留 `inherited_release` binding，不复制回 private Store，也不计入作者 128 MiB private Blob 配额。路径改名继续沿用该来源；新增或替换图片才切换为 `draft_private` 并计入配额。
- submission 冻结每项资源的已验证来源。批准时构建器从当前环境的基线 public 对象或 private 对象读取并校验相同规范字节，再把每个实际使用图片复制到新 release 自己的哈希 pathname；不同 release 不共享最终物理对象或 URL。
- `baseReleaseId`、source binding、private pathname 和旧 release URL 都不进入新 `.dymod`；manifest 只保存新 release 自己的 `assetId -> path + blobId` 和 public Blob 元数据。

### DYM50：审批决定与发布任务分离

- 状态：已确认
- 审核批准保存不可变 ApprovalDecision，并创建唯一绑定 `submissionId + snapshotHash + packageId + version` 的 ReleasePublication；两者不能压缩成一个容易被技术失败回滚的状态。
- ReleasePublication 使用 `pending | running | failed | succeeded`，每次尝试单独审计。Blob、归档、签名或 Neon 最终事务失败只标记技术失败，不撤销批准、不改写 submission，也不要求作者重新提交或重新审核。
- 具备当前审核权限的操作者可以对同一冻结输入幂等重试。重试复用版本、资源映射、目标 pathname 和构建配置；已有 public 对象仅在内容身份完全匹配时复用，不一致时停止且禁止覆盖。
- PackageRelease 只在全部正式对象验证、ReleaseDocument/Index 生成、signed RegistrySnapshot `current` 切换并回读确认后对外成立。此前旧 generation 继续公开，首次发布继续不可见；发布任务、generation 与尝试记录以 Neon 为事实源，不能只存在于 Redis、进程内存或日志。

### DYM51：ReleasePublication 使用 Vercel Workflows 执行（历史 Vercel 线；Cloudflare 线使用 Cloudflare Workflows binding，见 [`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md)）

- 状态：已确认；平台已修订为 Cloudflare Workflows
- 审核请求先在 Neon 中提交 ApprovalDecision 与 `pending` ReleasePublication，再以唯一 `releasePublicationId` 启动 Cloudflare Workflow（历史 Vercel 线经 Workflow SDK 对等实现）并立即返回；启动失败保留 `pending` 供幂等重试。
- Workflow 负责资源复制、内容编译、归档签名、对象验证和最终事务的持久化步骤、自动重试与运行追踪。V1 不把长任务绑在审核请求中，也不手写 worker、任务队列或通用重试器。
- 首步以 Neon 条件更新取得执行权；重复启动、自动重试和人工重试都必须复用冻结输入，不能创建重复 PackageRelease 或覆盖不同字节的 public 对象。Neon 仍是审批、发布状态、尝试历史与审计的事实源。
- Workflow 输入输出只携带 ID、哈希和小型元数据；所有文件字节由步骤直接读取当前环境 Neon/Blob，禁止通过 Workflow payload 传递。人工审核发生在启动前，不使用 Workflow hook。
- 持久化 step input/output、failure record 与 final result 统一使用当前版本化 Zod envelope；同版本 envelope/data 或 step-outcome 根的 additive 字段剥离，身份和值绑定、failure 嵌套结构保持严格，历史、损坏和未来版本失败关闭。

### DYM52：Blob 使用不可复用内部 package 命名空间

- 状态：已确认
- 每个 WorkshopPackage 创建时生成内部 UUIDv7 `packageRecordId`，正式 Blob 固定写入 `packages/{packageRecordId}/releases/{version}/`。公开 `packageId` 与 `.dymod` 身份规则不变；内部 UUID 只作为签名 Blob URL 中可见的存储地址，不参与鉴权。
- Workflow 在任何 public 写入前建立完整 ReleasePublicationObject 账本，记录所有规划 pathname、环境/Store、对象类型、状态及已知内容身份；写入前后中断都能按同一账本重试或清理。
- 未产生正式 release 的 package 硬删除时，事务先将规划对象转入独立 Blob cleanup 记录，再级联删除领域数据并立即释放 slug。cleanup 等待关联 Workflow 终止后可靠删除；Publication Queue 的正常 continuation 发送同一 current payload 后确认当前消息，active Workflow 每 60 秒检查一次。两小时 Cron 只负责 committed Outbox reconciliation 与逾期观测，不决定正常清理时延。这些记录不能随 package 外键级联丢失。
- 重新使用相同 publisher/slug 会获得新的 `packageRecordId`，不会与旧残留对象冲突。已经进入 PackageRelease 的 public 对象永久保留，管理员软删除也不触发该清理流程。

### DYM53：V1 ZIP 使用唯一 STORE profile

- 状态：已确认
- writer 只生成 6.5 定义的 STORE-only、manifest-first、固定 local DOS date、固定 Unix metadata 的 ZIP；不使用 ZIP library 默认压缩、时间或 extra field。
- reader 对相同 metadata exact fail closed，拒绝 ZIP64、data descriptor、extra field、comment、目录、非普通文件、加密、split、prepend/append、重复或重叠 entry。
- artifact、entry 数量、path、manifest、正文文件、payload 合计与总解压量都使用 6.5 的固定 V1 上限，并同时检查声明值与实际读取值。
- builder 的最终 bytes 必须通过同一个 reader 自检；单独的 builder assertions 不构成公开 artifact 验证。

### DYM54：历史 artifact 先验签和闭包，再迁移

- 状态：已确认
- reader 先按 artifact 原始 `schemaVersion` 选择历史严格 Schema，并以历史原值重建该版本的 protected message。
- historical signature、文件哈希和完整归档闭包全部通过后，才允许运行纯内存 migration 并再次验证当前 Schema。
- 未知未来版本、unknown key、错误 trust domain、非 canonical manifest/signature/public key 或任何闭包错误都 fail closed，不返回部分结果。
- migration 不重写已发布 `.dymod`，writer 始终只生成当前 schemaVersion。

### DYM55：本地安装名称严格绑定 PackageRelease 与 entryId

- 状态：已确认
- Workshop 创作管理名称与 SillyTavern 本地安装名称是两种不同用途的字段；不得从 `DLC-...` / `MOD-...` 管理名称或正文相似度推断安装身份。
- Worldbook/Character `comment` 与 Regex `scriptName` 只接受 `[DLC][title][x.y.z][packageId#artifactHashPrefix][entryId]` 或对应 `[MOD]` 形式。`title` 只展示；精确身份由 `packageId + version +` Index 中的完整 `artifactSha256` 组成，条目关联只用 `entryId`。
- 当前固定 Index 中不存在合法 marker 的 `packageId + version` 时返回 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 无 verdict；已知 package+version 的 16 位 artifact hash prefix 不匹配时返回 blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`。title 差异不影响身份。
- V1 测试 JSON 中，available package 的 available/yanked ReleaseDocument 条目必须按正确类型完整且各出现一次；闭包矛盾阻断该结果。开关差异是配置状态，其它正文差异只警告。内存还原只恢复 ReleaseDocument 控制的非开关字段并保留 `proposed.enabled`；重置开关默认值是单独动作。withdrawn tombstone 无 locator，只支持 release 身份与包级历史诊断，条目能力明确降级且不能产生有效方案。
- 名称识别出的 release 作为普通已选依赖节点参与历史分析；它不授予 V1 写入能力，也不现场创建 CardComponent、依赖或冲突。

### DYM56：package withdrawal 与 release yank 分层

- 状态：已确认
- package 级 `available | withdrawn` 控制整个 package identity 的公开发现与候选资格；release 级 `available | yanked` 只控制一个精确版本。
- yanked release 保留历史展示、完整 solver 事实、artifact identity 与只读 ReleaseDocument locator，但移除公开 artifact 安装 locator，既有可见性受控下载入口也不再跳转，且不得进入新搜索、pin 或有效闭包。已安装 yanked release 仍可按真实版本诊断；有效方案必须改用同 package 的其它 available release。
- withdrawn package 只保留无展示文案和 locator 的最小 solver tombstone，全部 releases 退出候选。恢复 package 时只恢复其中未被 yanked release 的候选资格。
- 两种状态变化都生成新 RegistrySnapshot generation，但不物理删除、覆盖或重新签名不可变历史对象，也不作为访问控制。
