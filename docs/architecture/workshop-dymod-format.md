# Workshop `.dymod` 格式与发布设计

> 状态：专项设计访谈草案
>
> 日期：2026-07-17
>
> 上位架构：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> CardComponent：[`workshop-card-components.md`](./workshop-card-components.md)

本文专门定义 DaoYuan Workshop 的 DLC/MOD 包、PackageRelease 与 `.dymod` 归档格式。主架构只保留跨领域边界；本文件是 `.dymod` 精确 Schema 与发布行为的后续事实源。

## 1. V1 范围

V1 负责：

- 用 Web 表单创建和编辑 DLC/MOD 草稿。
- 校验 Worldbook、Character、Regex、文本资源、依赖、冲突和 Blob 引用。
- 冻结不可变提交快照，并对 MOD 每个新版本重新人工审核。
- 生成确定性的 `.dymod`、带签名 manifest 和 PackageRelease。
- 通过 SemVer 选择兼容 release，并返回结构化 resolver 结果。

V1 不负责：

- 真实 SillyTavern 插件。
- 在用户本地安装、卸载或应用 `.dymod`。
- 处理服务端软删除后，SillyTavern 或其它客户端已有内容。
- 为同一用户的不同 SillyTavern 安装维护多套配置方案或切换当前方案。
- 定义或生成客户端 lockfile。
- 允许作者手写或上传最终发布 manifest。

## 2. 已确认边界

- 整个 DLC/MOD 包是唯一原子版本单位；包内条目没有独立 SemVer。
- 依赖、冲突、启用、升级、回滚和审核都以完整包为单位。
- DLC 由官方管理员创建；MOD 归属已验证 Workshop `profileId`。
- MOD 在创建时绑定单一、不可变的 `ownerProfileId`；V1 不支持共同维护、所有权转移或 fork。
- MOD 的每个新版本都必须重新人工审核。
- 作者通过 Web 编辑器填写友好字段；package ID、`publisherId`、永久 Blob key、哈希、签名和审核字段由服务端生成。
- 每个正式 release 都必须通过 `dependencies` 的传递路径最终连接到 `daoyuan.core`；没有其它前置承接该路径时，才直接依赖 `daoyuan.core`。
- 正式 `.dymod` 不包含图片二进制，只保存平台 Blob 引用；README、CSS 和受支持的小型文本文件可以进入归档。
- Character 本质是 Worldbook 条目，但拥有展示名、主肖像和命名肖像变体。
- PackageRelease 显式保存 `worldbookOrder` 与 `regexOrder`，不依赖文件名、目录枚举或 ZIP 顺序。
- package 总开关与 CardComponent 使用相同重置语义：关闭时全部条目关闭，重新开启时按当前 release 的默认值重置。
- 新 release 发布不会自动升级用户已选版本；升级必须由用户明确触发。
- 管理员删除是 package 级可恢复软删除，不删除 release、artifact 或 Blob。

## 3. 包身份

规范 ID：

```text
dlc:daoyuan.<dlc_name>
mod:<publisherId>.<mod_name>
```

示例：

```json
{
  "id": "mod:pub_v1_7km4x9.snowpack",
  "type": "mod",
  "name": "pub_v1_7km4x9.snowpack",
  "displayName": "雪景增强"
}
```

manifest package 身份按 `type` 区分：

- MOD 必须保存公开 `publisherId`，并校验它与 `mod:<publisherId>.<mod_name>` 中的发布者段完全一致。
- DLC 是官方内容，不保存或伪造 Discord `publisherId`。

- 技术名称段使用小写 ASCII `snake_case`，匹配 `[a-z][a-z0-9]*(?:_[a-z0-9]+)*`。
- `publisherId`、package ID 和已发布版本号不可修改。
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

## 4. PackageRelease 版本

作者在提交新版本时选择 SemVer：

- UI 提供修订、功能和重大更新快捷选择。
- 作者也可以直接填写合法的 `x.y.z` 版本号。
- 服务端禁止版本号重复，也禁止新版本低于该 package 已发布的最高版本。
- 管理员审核内容，但不替作者改写版本号。
- 整个 release 共享一个版本号；包内条目不得单独发版。
- V1 不允许 prerelease 或 build metadata；测试内容只存在于草稿、提交和审核流程，不进入公开 resolver。

首次启用 package 时，resolver 选择全部依赖约束都满足的最高正式版本，并验证所选依赖图最终连接到当前用户角色卡的 `daoyuan.core` 根节点。用户配置固定精确版本和 artifact hash；后续新版本不会静默改变已有选择。

升级时：

- 新旧版本都有同一 `entryId`：保留用户当前开关。
- 新增条目：使用新 release 的默认开关。
- 删除条目：从新配置移除。
- 语义上完全替换的条目：必须使用新 `entryId`。
- 依赖与冲突求解成功后，release 选择与条目配置才能原子保存。

## 5. 作者输入与服务端生成字段

作者填写：

- package slug、展示标题、版本和说明。
- dependencies 与 conflicts；每个包必须通过 dependencies 的传递路径最终连接到 `daoyuan.core`。
- Worldbook、Character 和 Regex 的结构化表单字段及默认开关。
- `worldbookOrder` 与 `regexOrder` 对应的拖拽顺序。
- README、CSS 和允许的小型文本资源。
- 直接上传的图片二进制。

服务端生成：

- `profileId` 对应的所有权关系。
- 公开 `publisherId` 与最终 package ID。
- release ID、规范管理名称和归档路径。
- Blob 永久对象 key、公开 URL、SHA-256、媒体类型、尺寸和字节数。
- manifest 文件哈希表、artifact hash、平台签名和审核字段。

作者不能为正式 release 填写任意第三方图片 URL，也不能覆盖服务端生成字段。

作者上传与待审 submission 只引用 private Vercel Blob。管理员批准后，发布构建器重新验证冻结对象，将最终字节写入 public Vercel Blob 的内容寻址路径，再生成 manifest Blob 记录；正式 `.dymod` 不得包含 private pathname 或临时访问地址。

图片发布流水线使用 owning workspace 显式依赖的 `sharp`，不手写图片格式、EXIF 或编解码逻辑。上传只接受 JPEG、PNG 与静态 WebP；正式发布时完整解码、拒绝动画、限制尺寸、移除元数据并重新编码为静态 WebP。`blobId` 与全部正式元数据以输出 WebP 的最终字节为准，原始上传文件不公开。

内部 `releaseId` 只作为 PostgreSQL 主键，不进入公开 manifest。公开 release 由不可变 `packageId + version` 唯一标识，例如 `mod:pub_v1_7km4x9.snowpack@1.2.0`。

服务端持久化使用 Neon PostgreSQL 混合模型：package/release/依赖/审核等稳定关系进入规范化表，条目正文与草稿、提交、release 快照进入带 `schemaVersion` 且经 Zod 验证的 JSONB；图片和 `.dymod` 二进制只进入独立的 Vercel Blob，不复用现有 R2/CDN 发布管线。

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
  "blobs": [
    {
      "blobId": "sha256:abc123...",
      "url": "https://.../workshop/assets/sha256/abc123.webp",
      "sha256": "abc123...",
      "mimeType": "image/webp",
      "width": 1024,
      "height": 1536,
      "byteLength": 284193
    }
  ]
}
```

Character 文件只引用 `blobId`：

```json
{
  "portrait": "sha256:abc123..."
}
```

主肖像和肖像变体都使用同一引用方式。manifest Blob 清单不得重复 `blobId` 或 SHA-256；CSS 中出现的 Blob URL 也必须在该清单中存在。

`manifest.json` 是唯一的归档控制文件：

```json
{
  "schemaVersion": 1,
  "payload": {
    "package": {
      "type": "mod",
      "id": "mod:pub_v1_x.snowpack",
      "name": "pub_v1_x.snowpack",
      "version": "1.0.0",
      "displayName": "雪景增强",
      "publisherId": "pub_v1_x"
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
    "blobs": []
  },
  "signature": {
    "algorithm": "Ed25519",
    "keyId": "...",
    "value": "..."
  }
}
```

平台签名只覆盖规范化后的 `payload`。文件哈希表和 Blob 引用都位于 `payload` 内，因此同时受到签名保护；签名字段本身不进入被签内容，避免自引用。

`payload` 固定分为 package 身份、dependencies、conflicts、entries、ordering、files 与 blobs；同一信息不得在多个位置重复表达。目标角色卡约束来自最终连接到 `daoyuan.core` 的依赖路径，不设置独立兼容字段。

`payload.files` 必须完整覆盖除 `manifest.json` 自身外的所有归档文件：

- 每个条目 JSON、可选 README 和每个 CSS 文件都恰好出现一次。
- 归档存在未登记文件、清单存在缺失文件、路径重复、大小或哈希不符时验证失败。
- 文件项按 `path` 字典序保存，只包含 `path`、`sha256` 和 `byteLength`。
- `manifest.json` 不记录自身哈希，避免自引用；其完整性由 Ed25519 签名保证。

签名输入和编码固定为：

- 使用 RFC 8785 JSON Canonicalization Scheme 将 `payload` 规范化为唯一 UTF-8 字节序列。
- 使用 RFC 8032 Ed25519 对该字节序列签名。
- `signature.algorithm` 固定为 `Ed25519`，作者不能选择算法。
- `signature.value` 使用不带 `=` padding 的 Base64URL。

每个 Worldbook、Character 和 Regex 条目各占一个 JSON 文件。manifest `payload.entries` 使用 `entryId` 作为对象 key，只保存类型、路径、默认开关和其它索引信息，不重复保存条目正文。对象 key 顺序不表示加载顺序。

`EntryIndex.defaultEnabled` 不是独立作者输入，而由正式内容文件的 SillyTavern 开关派生：Worldbook 与 Character 使用底层 Worldbook 的 `enabled`，Regex 使用 `!disabled`。发布校验必须重新计算并要求完全一致；作者不能分别编辑两处默认值。

内容文件直接保存单个完整条目：

- `worldbooks/*.json` 是一个完整的 SillyTavern Worldbook 条目，直接使用角色卡 `source.json` 中已有的字段名与字段语义。
- `regex/*.json` 是一个完整的 SillyTavern Regex 条目，直接使用角色卡 `source.json` 中已有的字段名与字段语义。
- `characters/*.json` 是一个完整 Worldbook 条目，加 Workshop 主肖像与命名肖像变体。
- Workshop 不再发明一套与 SillyTavern 平行的正文 DTO；Web 编辑器只把友好表单映射到这套受控、严格验证的发布结构。
- `entryId`、`defaultEnabled`、package 归属和归档路径属于 manifest 索引；Character 图片属于其 Workshop 外层，均不得混入底层 SillyTavern 条目字段。
- Worldbook 与 Character 底层 Worldbook 的数字 `id` 只要求在当前 package release 内唯一，不是 Workshop 身份，也不参与升级或用户配置匹配。
- Regex 的 SillyTavern UUID `id` 由 Workshop 生成并跨该条目的后续 release 保持稳定，但 Workshop 领域身份仍以 `entryId` 为准。
- package ID、版本、依赖、路径和哈希只存在于 manifest，不复制到条目文件。
- 内容文件不各自携带 `schemaVersion`；根 manifest 的 `schemaVersion` 统一决定整份归档的读取 Schema。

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
    "mod:pub_v1_x.old_snow": "<2.0.0"
  }
}
```

- dependency 是必须前置，并决定加载先后。
- 每个正式 release 必须通过 dependency 的传递路径最终到达 `daoyuan.core`；独立包可以直接依赖 core，依赖其它 DLC/MOD/CardComponent 的包则可以沿前置链间接到达。
- `daoyuan.core` 是当前用户角色卡对应的 CardComponent 根节点，不是可下载包。resolver 必须用其精确版本检查路径末端的 SemVer 约束。
- conflict 任意一方声明即按无向关系处理。
- 关系只能指向完整 package 或 CardComponent，不能指向单个 `entryId`。
- V1 不支持 optional、peer、recommend、provide 或 replace。
- 同一解析结果中每个 package 只能有一个活跃版本。
- `semver` 处理版本范围；Workshop resolver 选择版本；`@dagrejs/graphlib` 处理最终图、循环诊断与拓扑排序。
- Resolver 必须在候选版本间确定性回溯：最高候选造成冲突但较低候选存在完整可行解时，选择较低候选并返回降级原因，不能用贪心最高版本造成假失败。
- `dependencies` 与 `conflicts` 使用目标 ID 到 SemVer 范围的 JSON 对象；同一目标只能出现一次，不使用数组表达。没有冲突时 `conflicts` 编码为 `{}`；正式包的 `dependencies` 至少包含一条边，并且完整依赖链必须到达 `daoyuan.core`。

## 9. 构建与签名

管理员批准后，服务端：

1. 读取不可变提交快照与已确认 Blob。
2. 生成平台控制字段与规范路径。
3. 规范化 JSON、Unicode、换行、文件顺序和 ZIP metadata。
4. 生成 manifest `payload.files` 哈希表，并计算 artifact SHA-256。
5. 使用 Workshop Ed25519 私钥签署规范化后的 manifest `payload`，把结果写入同一文件的 `signature`。
6. 写入不可变 PackageRelease artifact，并更新发布记录。

正式归档拒绝绝对路径、`..`、重复路径、符号链接、非法文件类型和超限解压大小。签名证明 release 由 DaoYuan Workshop 发布，不代表作者持有平台私钥，也不用于作者鉴权。

V1 签名密钥管理：

- 同一时间只有一个 active Ed25519 私钥用于新 release。
- manifest 必须保存 `keyId`；Workshop 公开 `keyId -> public key` 列表。
- 轮换时新增 key ID，新 release 改用新私钥。
- 旧私钥停止使用，旧公钥永久保留以验证历史 `.dymod`。
- V1 不实现自动 key revocation；密钥泄露按人工安全事故处理。

V1 归档中的额外文件只允许：

```text
README.md          # 可选，最多一个
assets/*.css       # 可选，可以多个
```

JavaScript、HTML、SVG、字体、嵌套压缩包和其它任意文件都不允许进入 `.dymod`；图片只能作为 manifest 声明的 Workshop Blob 引用。

CSS 网络引用规则：

- 禁止 `@import`。
- `url(...)` 只能引用当前 release manifest 已声明的 Workshop 图片 Blob。
- 禁止任意第三方 `http/https`、`data:`、`javascript:` 和归档内相对资源路径。
- 作者在编辑器中选择已上传图片，由服务端写入最终内容寻址 Blob URL。
- 服务端必须使用 CSS parser 校验语法和 URL，不使用正则扫描代替解析。

## 10. Schema 演进

- package SemVer 与 `manifest.schemaVersion` 相互独立。
- 历史 manifest 使用按 `schemaVersion` 判别的 Zod Schema 读取。
- 读取旧 schema 后迁移到内存中的当前类型，并再次通过当前 Zod Schema。
- 未知未来 schemaVersion 直接失败。
- 已发布 `.dymod` 与 PackageRelease 永不原地重写；编码器只生成当前 schemaVersion。

## 11. 软删除

package 保存 `deletedAt` 与 `deletedBy`。软删除后：

- 公开页面、API、resolver 和 `.dymod` 下载端点都返回 `404`。
- package、草稿、提交、审核、release、artifact 和 Blob 引用全部保留。
- 管理员后台可以查看和恢复。
- 已公开的内容寻址图片 Blob URL 继续可访问，但 Workshop 不再主动展示。
- 软删除不级联修改或隐藏依赖该 package 的其它 DLC/MOD；这些依赖者仍有公开页面和历史 artifact，但新的 resolver 求解以“前置不可用”失败。
- 恢复被删除 package 后，只要其它版本约束仍满足，依赖者无需重发版本即可重新进入有效解析结果。

## 12. 待决问题

1. 单一带签名 `manifest.json` 的精确字段与 Zod Schema。
2. manifest 文件清单、Blob 清单和内容索引的精确字段。
3. 是否允许从现有 `.dymod` 导入为新草稿。
4. Blob 配额、孤儿草稿资源回收和媒体限制。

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
- 测试内容保留在草稿、提交和审核流程，不进入公开 resolver。

### DYM3：归档只使用一个带签名 manifest

- 状态：已确认
- V1 取消独立 `integrity.json` 与 `signature.json`。
- `manifest.json.payload` 保存 package、entries、文件路径与哈希、Blob 引用等全部被签数据。
- `manifest.json.signature` 保存 Ed25519 algorithm、key ID 和签名值。
- 签名只覆盖规范化后的 `payload`；`signature` 不签自身。
- artifact ZIP 的整体 SHA-256 在归档构建完成后计算并存入 PackageRelease 数据库与下载响应，不写回归档形成循环。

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
- 发布路径由当前类型和 `entryId` 确定；后续 release 沿用同一 ID，以迁移用户条目开关。

### DYM6：dymod 不保存 Discord 昵称

- 状态：已确认
- 公开 manifest 只保存稳定 `publisherId`，不保存 Discord 昵称或头像快照。
- Workshop 页面通过 `publisherId` 对应的发布者资料显示当前昵称与头像。
- PostgreSQL 可以保存昵称快照供页面和审核使用，但昵称不进入不可变 release，也不参与身份、所有权或鉴权。

### DYM7：内容文件只保存单个完整条目

- 状态：已确认
- `worldbooks/*.json` 每个文件保存一个完整 Worldbook 条目。
- `regex/*.json` 每个文件保存一个完整 Regex 条目。
- `characters/*.json` 每个文件保存一个完整 Worldbook 条目，以及主肖像和命名肖像变体。
- package ID、版本、依赖、路径与哈希只保存在 manifest，不复制进内容文件。
- 内容文件不单独保存 `schemaVersion`；根 manifest 的版本统一控制整份归档 Schema。

### DYM8：额外归档文件只允许 README 和 CSS

- 状态：已确认
- 根目录最多包含一个可选 `README.md`。
- `assets/` 下可以包含多个 `.css` 文本文件。
- V1 禁止 JavaScript、HTML、SVG、字体、嵌套压缩包和其它任意文件。
- 图片不进入归档，只能作为 manifest 声明的 Workshop Blob 引用。

### DYM9：CSS 只能引用当前 release 的 Workshop 图片 Blob

- 状态：已确认
- V1 禁止 CSS `@import`。
- CSS `url(...)` 只能指向当前 release manifest 已声明的 Workshop 图片 Blob。
- 禁止第三方网络 URL、`data:`、`javascript:` 和归档内相对资源路径。
- 作者通过编辑器选择已上传图片，服务端写入最终 Blob URL。
- 发布校验必须使用 CSS parser，不使用正则扫描替代语法解析。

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
- DLC 是 DaoYuan 官方内容，不保存或伪造 Discord `publisherId`。
- Zod Schema 使用 `type: "dlc" | "mod"` 判别两种 package 身份结构。

### DYM14：payload 使用 RFC 8785 后由 Ed25519 签名

- 状态：已确认
- `payload` 使用 RFC 8785 JCS 规范化为 UTF-8 字节。
- 使用 RFC 8032 Ed25519 对规范化字节签名。
- `signature.algorithm` 固定为 `Ed25519`，不允许作者或 manifest 选择其它算法。
- `signature.value` 使用无 padding Base64URL。

### DYM15：V1 使用单 active key 与永久历史公钥

- 状态：已确认
- 同一时间只有一个 active Ed25519 私钥为新 release 签名。
- manifest 必须保存 `keyId`；Workshop 提供公开 `keyId -> public key` 列表。
- 轮换时新增 key ID 并停止使用旧私钥；旧公钥永久保留，历史 `.dymod` 继续可验证。
- V1 不实现自动吊销系统；密钥泄露按人工安全事故处理。

### DYM16：files 完整覆盖 manifest 之外的归档文件

- 状态：已确认
- `payload.files` 必须完整、无重复地列出除 `manifest.json` 自身外的所有文件。
- 每项只包含 `path`、`sha256` 与 `byteLength`，并按路径字典序保存。
- 未登记文件、缺失文件、重复路径、大小不符或哈希不符都使验证失败。
- manifest 不记录自身哈希；其完整性由 payload 签名保证。

### DYM17：Blob 元数据集中保存在 manifest

- 状态：已确认
- manifest `payload.blobs` 集中保存每个外部图片的 `blobId`、URL、SHA-256、媒体类型、尺寸和字节数。
- Character 主肖像与命名肖像变体只保存 `blobId`，不重复 URL 与媒体元数据。
- manifest 不允许重复 `blobId` 或 SHA-256。
- CSS 中出现的 Blob URL 必须能在同一 `payload.blobs` 中找到。

### DYM18：blobId 直接使用最终内容 SHA-256

- 状态：已确认
- `blobId` 格式固定为 `sha256:<64位小写十六进制>`。
- 哈希针对正式发布所引用的最终图片字节计算，不使用原始上传文件名或草稿 ID。
- `blobId` 必须与 Blob 记录中的 `sha256` 完全一致。
- 相同最终图片内容天然共享同一 `blobId`，不再生成额外 Blob UUID。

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

### DYM21：多个 CSS 使用显式 styleOrder

- 状态：已确认
- manifest 保存 `styleOrder: string[]`，按作者设定顺序列出全部 CSS 路径。
- 每个 CSS 必须恰好出现一次；没有 CSS 时编码为 `[]`。
- 编辑器通过拖拽生成顺序；文件名、目录枚举与 ZIP 顺序不决定样式先后。
- 不同 package 的 CSS 先后仍由依赖图中的 package 加载顺序决定。

### DYM22：manifest 使用固定顶层骨架

- 状态：已确认
- 根对象只包含 `schemaVersion`、`payload` 与 `signature`。
- `payload` 固定包含 `package`、`dependencies`、`conflicts`、`entries`、`ordering`、`files` 与 `blobs`。
- `signature` 固定包含 `algorithm`、`keyId` 与 `value`。
- 同一语义只允许在一个位置表达，禁止通过重复字段形成多套事实源。

### DYM23：所有包必须通过依赖路径连接 core 根节点

- 状态：已确认
- manifest 不设置独立 `compatibility` 字段。
- 除 `daoyuan.core` 自身外，每个正式 DLC/MOD 与每个 CardComponent 都必须通过一个或多个硬依赖最终到达 `daoyuan.core`。
- 包可以直接依赖 `daoyuan.core`，也可以依赖另一个最终连接到 core 的 DLC、MOD 或 CardComponent；不要求每个 release 都直接包含 core dependency。
- `daoyuan.core` 是当前用户角色卡中的根节点，不是下载项；resolver 使用识别出的精确 core 版本检查路径末端指向 core 的 SemVer 约束。
- 发布校验与 resolver 都拒绝无法到达当前 `daoyuan.core` 根节点的孤立包或组件。
- 正式发布前，新 release 必须至少针对当前受支持的一个 `CardManifest.coreVersion` 完成一次全依赖求解；不存在任何可解 core 版本时不得进入人工审核或发布。
- 用户启用或升级时，resolver 仍须针对该用户角色卡识别出的精确 core 版本重新求解，不能用发布时的成功结果代替。

### DYM24：条目正文直接使用 SillyTavern 现有结构

- 状态：已确认
- `worldbooks/*.json` 与 `regex/*.json` 直接保存当前 DaoYuan `source.json` 使用的完整 SillyTavern 条目字段，不建立第二套 Workshop 正文字段模型。
- Workshop Web 编辑器提供友好表单，但提交、审核与正式 `.dymod` 都由同一套严格 Zod Schema 约束并规范输出。
- Workshop 自身的 `entryId`、默认开关、package 归属、路径和哈希只存在于 manifest 索引；Character 图片只存在于 Character 外层。
- 后续 SillyTavern 客户端不需要把 Workshop 自定义正文字段再次翻译成另一套条目结构。

### DYM25：entryId 与 SillyTavern 本地 id 分离

- 状态：已确认
- `entryId` 是 Workshop 中条目升级、配置和资源关联使用的唯一稳定身份。
- Worldbook 与 Character 底层 Worldbook 的数字 `id` 只保证在当前 package release 内唯一；它不跨 package 唯一，也不参与依赖、升级或配置匹配。
- Regex 正文中的 UUID `id` 由 Workshop 生成并随同一 `entryId` 跨 release 保持稳定，但不能替代 Workshop `entryId`。
- 多个包真正合并到用户角色卡时，未来客户端必须为 Worldbook 分配不冲突的本地数字 `id`；V1 只定义该边界，不实现 SillyTavern 应用流程。

### DYM26：manifest 默认开关由条目正文派生

- 状态：已确认
- 作者只通过 Web 表单维护 SillyTavern 条目自身的开关，不单独填写 manifest `defaultEnabled`。
- Worldbook 与 Character 的 `defaultEnabled` 等于底层 Worldbook `enabled`；Regex 的 `defaultEnabled` 等于 `!disabled`。
- 发布构建器从规范条目正文生成 `EntryIndex.defaultEnabled`；发布校验重新计算并拒绝任何不一致。
- manifest 索引供 resolver 和目录视图直接读取，条目正文供内容审核与发布使用；两处表示遵守单向派生关系，不形成两套可编辑事实源。

### DYM27：软删除不向依赖者级联

- 状态：已确认
- 管理员软删除只改变明确选中的 package，不自动删除、隐藏或改写依赖它的其它 DLC/MOD。
- 被依赖 package 从新候选集合中消失，因此依赖者的新求解返回结构化“前置不可用”错误，不能进入有效解析结果。
- 依赖者的公开页面、release 和 `.dymod` 下载保持可用；页面可以展示当前不可解析状态，但不伪装成被管理员删除。
- 被依赖 package 恢复后，只要 SemVer、冲突和根可达性仍满足，依赖者自动恢复可解，不需要重发版本。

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

### DYM30：Workshop 对象存储使用 Vercel Blob

- 状态：已确认
- Workshop 作者上传图片、正式图片和 `.dymod` artifact 使用 Vercel Blob。
- Workshop Vercel Blob 与现有角色卡图片、Scripts artifact 的 R2/CDN 显式发布管线相互独立；Workshop 运行时不得写入或复用现有 R2 release bucket。
- 正式图片与 `.dymod` 使用内容寻址或不可覆盖的唯一 pathname，发布后不得原地覆盖。
- Neon 保存 Blob pathname、URL、哈希、大小、媒体元数据与引用关系，Vercel Blob 只拥有二进制对象。

### DYM31：草稿 Blob 私有，审核通过后发布公开副本

- 状态：已确认
- 草稿与冻结 submission 图片保存在 private Vercel Blob，没有匿名公开 URL；作者与管理员通过 Workshop 鉴权接口预览。
- 审核批准后，发布构建器读取并重新验证冻结对象，把最终图片写入 public Vercel Blob 的内容寻址 pathname。
- manifest `payload.blobs` 只保存正式 public URL；private pathname、临时访问地址或上传令牌不得进入 `.dymod`。
- 驳回、放弃和未引用的 private Blob 进入孤儿资源回收；已发布 public Blob 不受草稿回收影响。

### DYM32：MOD 使用单一不可变所有者

- 状态：已确认
- MOD 创建时绑定唯一 `ownerProfileId`，并由该 profile 的公开 `publisherId` 生成不可变 package ID。
- V1 不支持共同维护者、协作者写权限、组织发布者或所有权转移。
- 管理员可以审核、软删除和恢复 MOD，但不能把 package 重新分配给另一账户。
- V1 不提供 fork 功能，也不提供从现有 package 一键复制内容创建新 MOD 的路径。

### DYM33：正式图片由 sharp 规范化为静态 WebP

- 状态：已确认
- 实现必须在拥有图片流水线的 workspace 中把 `sharp` 声明为直接依赖，不依赖框架的传递依赖，也不手写图片格式、EXIF、尺寸解析或编解码器。
- 草稿上传只接受 JPEG、PNG 与静态 WebP；发布构建器使用 `sharp` 完整解码并拒绝动画、损坏文件和超限尺寸。
- 正式输出统一为移除元数据、保留透明通道的静态 WebP。
- manifest `blobId`、SHA-256、MIME、宽高和字节数全部从最终 WebP 字节生成；原始上传文件不进入 public Blob，也不提供原文件下载。
