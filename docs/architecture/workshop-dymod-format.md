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
- 从现有 `.dymod` 或其它 package 导入、fork 或复制为新草稿；V1 独立创作从空白草稿开始。
- 允许作者手写或上传最终发布 manifest。

同一 package 的版本创作与审核在 V1 串行：最多一个未完成 draft/submission；当前版本发布或驳回前不能创建或提交下一版本。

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
  "id": "mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack",
  "type": "mod",
  "name": "pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack",
  "displayName": "雪景增强"
}
```

manifest package 身份按 `type` 区分：

- MOD 必须保存公开 `publisherId`，并校验它与 `mod:<publisherId>.<mod_name>` 中的发布者段完全一致。
- DLC 是官方内容，不保存或伪造 Discord `publisherId`。

- 技术名称段使用小写 ASCII `snake_case`，匹配 `[a-z][a-z0-9]*(?:_[a-z0-9]+)*`。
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

原始图片通过受限客户端令牌直传 private quarantine，不能被草稿直接引用。Workshop 使用 `sharp` 规范化为 private 静态 WebP 并删除原始对象，作者草稿与待审 submission 只引用该规范字节。管理员批准后，发布构建器重新验证冻结对象，将完全相同的字节写入 `public/packages/{packageId}/releases/{version}/assets/{sha256}.webp`，并把归档写入同一 release 前缀的 `artifact.dymod`；正式 `.dymod` 不得包含 private pathname 或临时访问地址。

图片流水线使用 owning workspace 显式依赖的 `sharp`，不手写图片格式、EXIF 或编解码逻辑。上传只接受最大 10 MiB 的 JPEG、PNG 与静态 WebP；完整解码后拒绝动画、损坏、超过 4000 万像素或任一边超过 8192 的输入，先用 `.autoOrient()` 应用 EXIF 方向，再以最长边 4096、禁止放大规范化为静态 WebP。规范结果不得超过 8 MiB。禁止调用 `keepMetadata()`、`withMetadata()` 或其它元数据保留 API。`blobId` 与全部正式元数据以规范 WebP 的最终字节为准，原始上传文件不公开。

内部 `releaseId` 只作为 PostgreSQL 主键，不进入公开 manifest。公开 release 由不可变 `packageId + version` 唯一标识，例如 `mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.snowpack@1.2.0`。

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

每个 Worldbook、Character 和 Regex 条目各占一个 JSON 文件。manifest `payload.entries` 使用 `entryId` 作为对象 key，只保存类型、路径和派生默认开关，不重复保存条目正文。对象 key 顺序不表示加载顺序。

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

### 6.1 SillyTavern 字段事实源与 decoder 边界

V1 条目正文以 DaoYuan v52 `source.json` 的当前 Character Book/Regex 形状为基线，并与设计时固定的 SillyTavern `release` commit `8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8` 对照：

- SillyTavern 的 [Character Book 导出转换](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/src/endpoints/characters.js#L663-L721) 定义 Worldbook 顶层字段和 `extensions` 投影。
- [World Info 新条目定义](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/world-info.js#L3995-L4050) 与 [位置枚举](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/world-info.js#L855-L866) 定义编辑器当前支持的设置。
- [Regex 编辑器保存结构](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/extensions/regex/index.js#L848-L870) 与 [Regex 枚举](https://github.com/SillyTavern/SillyTavern/blob/8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8/public/scripts/extensions/regex/engine.js#L277-L322) 定义 Regex 字段、placement 与宏替换模式。

仓库现有 [`source-json.ts`](../../packages/catalog-data/src/source/source-json.ts) 只为 Catalog 构建提取少量已知字段，并有意剥离其它字段；它不是 Workshop 发布 Schema，不能复用为 `.dymod` 的完整校验器。内置 `CardManifest` 的源读取器与 `.dymod` 发布 codec 也必须分开：前者可以显式识别 v49-v51 的顶层 `name: null`、`priority: null`、`case_sensitive: null` legacy 字段，后者只写当前规范字段，绝不把 legacy 字段带进新 release。

`.dymod` 是平台拥有并签名的格式。为避免未知字段绕过表单、审核或签名语义，manifest、Worldbook、Regex 与 Character 的当前版本对象都使用 `z.strictObject()`；这是 [`schema-evolution.md`](./schema-evolution.md) 中“密码学不变量可以收紧”的明确例外，不改变其它 HTTP/缓存 Envelope 默认剥离未知字段的规则。

### 6.2 V1 条目正文 Schema

以下代码是实现时的组合形状，不另建平行 DTO。文本长度、条目数量和媒体配额由发布策略常量追加 `.max()`，不改变 wire shape：

```ts
import { z } from 'zod';

const normalizedTextSchema = z.string()
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'));

const labelSchema = z.string().min(1)
  .refine((value) => value === value.trim())
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'));

const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const entryIdSchema = z.string().regex(
  /^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);
const variantIdSchema = z.string().regex(
  /^variant_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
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

const portraitVariantSchemaV1 = z.strictObject({
  id: variantIdSchema,
  label: labelSchema,
  image: blobIdSchema,
});

const characterEntrySchemaV1 = z.strictObject({
  displayName: labelSchema,
  worldbook: worldbookEntrySchemaV1,
  portrait: blobIdSchema.optional(),
  portraitVariants: z.array(portraitVariantSchemaV1),
});
```

正文 Schema 之外还必须执行这些同版本语义校验：

- Worldbook 顶层 `position` 必须等于 `extensions.position === 0 ? "before_char" : "after_char"`；它是 SillyTavern 导出的兼容投影，不是第二个可编辑位置。
- `delay_until_recursion` 规范编码只使用 `false`、`true` 或大于等于 `2` 的整数；数字 `0/1` 在冻结 submission 前分别归一化为 `false/true`。
- `triggers`、Regex `placement` 和同一 Character 的 portrait variant ID 不得重复；`placement` 按数值升序规范输出。deprecated placement `0` 和 legacy placement `4` 不进入新 release。
- Regex 同时设置 `minDepth` 与 `maxDepth` 时，`maxDepth` 必须严格大于 `minDepth`。
- 同一 release 内，普通 Worldbook 与 Character 内层 Worldbook 共用数字 `id` 唯一域；所有 Regex UUID 也必须唯一。Regex UUID 固定使用小写 UUIDv4，由 Workshop 创建条目时生成，后续 release 沿用。
- Character 正文不保存 `entryId`；稳定身份来自 manifest `entries` 的 key。`portrait` 缺失表示没有主肖像，`portraitVariants: []` 表示没有变体。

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
  blobs: z.array(blobIndexSchemaV1),
});

const dymodManifestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  payload: manifestPayloadSchemaV1,
  signature: z.strictObject({
    algorithm: z.literal('Ed25519'),
    keyId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
    value: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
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
- 每个 `blobId` 必须等于 `sha256:${sha256}`；Blob URL 必须属于当前发布环境配置的 Workshop public Blob origin，且 pathname 严格匹配当前 release 的 `public/packages/{packageId}/releases/{version}/assets/{sha256}.webp`。`blobs` 的 ID、SHA-256 和 URL 分别唯一。
- Character 与 CSS 中引用的每个 Blob 必须存在于 `blobs`；`blobs` 中每个对象也必须至少被同一 release 的 Character 或 CSS 引用，禁止把未使用资源塞入签名清单。
- dependency/conflict 范围由 `semver` 解析，拒绝引用 prerelease 的 comparator；完整图由确定性回溯 resolver 与 `@dagrejs/graphlib` 验证冲突、循环、加载顺序和到 `daoyuan.core` 的可达性。
- 所有条目 JSON 和 `manifest.json` 都用 RFC 8785 JCS UTF-8 字节写入；README/CSS 在冻结 submission 前统一为 NFC 与 LF。文件哈希只针对这些最终字节计算。
- 根 Schema 通过后，验证端仍必须用 `keyId` 对应的公钥验证 `signature.value`；“字段长得像签名”不等于签名有效。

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
    "mod:pub_v1_7f3a9c2e6b814d05a47f198c0e32b6d1.old_snow": "<2.0.0"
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
6. 把不可变 PackageRelease artifact 写入 `public/packages/{packageId}/releases/{version}/artifact.dymod`，并更新发布记录。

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
- 作者在编辑器中选择已上传图片，由服务端写入当前 package/release 前缀下的最终哈希 Blob URL。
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

当前没有阻塞 V1 `.dymod` 格式的待决项。完整发布校验系统属于后续阶段；V1 只实现冻结 submission 和构建安全、可签名 artifact 不可省略的格式与领域检查。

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
- 正式图片写入 `public/packages/{packageId}/releases/{version}/assets/{sha256}.webp`，`.dymod` 写入同一前缀的 `artifact.dymod`；发布后不得原地覆盖。
- Neon 保存 Blob pathname、URL、哈希、大小、媒体元数据与引用关系，Vercel Blob 只拥有二进制对象。

### DYM31：草稿 Blob 私有，审核通过后发布公开副本

- 状态：已确认
- 原始图片先进入不可引用的 private quarantine；规范化成功后立即删除，失败或未完成对象在 24 小时后回收。
- 草稿与冻结 submission 只引用规范化后的 private WebP，没有匿名公开 URL；作者与管理员通过 Workshop 鉴权接口预览。
- 审核批准后，发布构建器读取并重新验证冻结对象，把相同字节写入当前 `packageId/version` 前缀的哈希 pathname，不再次转码。
- manifest `payload.blobs` 只保存正式 public URL；private pathname、临时访问地址或上传令牌不得进入 `.dymod`。
- 零引用 private 规范对象连续 7 天后进入两阶段孤儿资源回收；仍被 draft/submission 引用的对象不属于孤儿，已发布 public Blob 永不受草稿回收影响。

### DYM32：MOD 使用单一不可变所有者

- 状态：已确认
- MOD 创建时绑定唯一 `ownerProfileId`，并由该 profile 的公开 `publisherId` 生成不可变 package ID。
- V1 不支持共同维护者、协作者写权限、组织发布者或所有权转移。
- 管理员可以审核、软删除和恢复 MOD，但不能把 package 重新分配给另一账户。
- V1 不提供 fork 功能，也不提供从现有 package 一键复制内容创建新 MOD 的路径。

### DYM33：正式图片由 sharp 规范化为静态 WebP

- 状态：已确认
- 实现必须在拥有图片流水线的 workspace 中把 `sharp` 声明为直接依赖，不依赖框架的传递依赖，也不手写图片格式、EXIF、尺寸解析或编解码器。
- 原始上传只接受最大 10 MiB 的 JPEG、PNG 与静态 WebP；规范化处理使用 `sharp` 完整解码并拒绝动画、损坏、超过 4000 万像素或任一边超过 8192 的输入。
- 规范输出先使用 `.autoOrient()` 将 EXIF 方向应用到像素，再以最长边 4096、`fit: "inside"`、`withoutEnlargement: true` 编码为保留透明通道的静态 WebP；输出超过 8 MiB 时拒绝。
- 不调用 `keepMetadata()`、`withMetadata()` 或其它保留 API，依靠 `sharp` 默认输出移除 EXIF、ICC、XMP、IPTC 等元数据并转换到 sRGB。
- manifest `blobId`、SHA-256、MIME、宽高和字节数全部从规范 WebP 字节生成；审核与正式发布不再次转码。原始上传文件不进入 public Blob，也不提供原文件下载。

### DYM34：同一 package 的版本审核串行

- 状态：已确认
- 每个 package 任一时刻最多存在一个未完成的可变 draft 或 submission。
- draft 提交并冻结后，作者不能创建或编辑下一版本；当前 submission 发布或驳回后才能开始下一份草稿。
- Neon 使用覆盖 draft、submitted、awaiting_review 与 approved/publishing 等 V1 未完成状态的部分唯一约束，阻止并发请求创建第二条工作流；`validating` 作为未来完整校验系统的状态插入点预留。
- V1 不处理多个待审版本的审核顺序、rebase 或过期 diff 基线。

### DYM35：moderator 与 admin 可以自审 MOD

- 状态：已确认
- 当前拥有有效 `moderator` 或 `admin` 角色的作者可以审核并批准自己拥有的 MOD release。
- V1 不要求 reviewer profile 与 `ownerProfileId` 不同，也不设置双人复核或职责分离工作流。
- 自审与其它审核使用完全相同的不可变 submission、权限复查、发布验证和审计记录；必须保存 reviewer profile、角色与 submission hash。

### DYM36：banned 停用全部 Workshop 写权限

- 状态：已确认
- Workshop mutation 先要求 profile `status === "active"`，再判断默认发布能力或 moderator/admin 角色。
- `banned` profile 不能创建、编辑、上传、提交、审核、发布 DLC、软删除、恢复或管理角色。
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
- 原始客户端上传每张最多 10 MiB、4000 万像素、单边 8192；只接受 JPEG、PNG 与静态 WebP，并先进入不可引用的 private quarantine。
- Workshop 在进入草稿前用 `sharp` 规范化为最长边 4096、禁止放大、最多 8 MiB 的静态 WebP；成功后立即删除原始对象，失败或未完成 quarantine 最多保留 24 小时。
- 单个 release 最多 100 个图片引用；按不同 `blobId` 去重后的规范图片总量最多 100 MiB。每个 profile 的 quarantine 与可变 draft 私有对象配额为 256 MiB。
- submission 冻结、审核预览与正式发布使用同一规范字节；批准时只重新验证并复制到当前 `packageId/version` 前缀的哈希 pathname，不再次编码。
- private 规范对象最后一个 draft/submission 引用移除 7 天后才算可回收孤儿；仍被任何草稿或审核快照引用的对象不清理。
- Neon 引用关系和 `active -> pending_delete -> deleted` 状态是 GC 事实源；删除前再次验证零引用，失败可重试。public 已发布对象永久保留，只在同一 release 内按内容哈希去重，不跨 release 复用物理对象。

### DYM40：正式 Blob 按 package/release 分区

- 状态：已确认
- 正式对象统一位于 `public/packages/{packageId}/releases/{version}/`；图片位于 `assets/{sha256}.webp`，归档固定为 `artifact.dymod`。
- `packageId` 与 `version` 只能来自服务端验证后的 PackageRelease identity，不能使用展示名或作者输入的任意路径；package ID 不允许 `/`，正式版本固定为 `x.y.z`。
- 同一 release 的相同图片哈希只保存一次；不同 release 即使内容相同也分别保存对象，保证目录能够完整表达该 release 的实际存储用量和归属。
- 前缀遍历只用于运维核对和定位；配额、用量与引用关系仍以 Neon 为事实源，不能依赖 Blob 列表完成授权、计费或垃圾回收判断。

### DYM41：完整发布校验系统在 V1 只预留接入点

- 状态：已确认
- V1 不实现可扩展规则集、异步校验任务、逐规则报告后台或 Regex 内容校验，只执行冻结 submission 与构建有效签名 artifact 不可省略的基础检查。
- V1 工作流保留 `validating` 状态插入点，但实际由 `submitted` 直接进入 `awaiting_review`，不创建没有消费者的校验运行记录。
- 未来校验器固定读取不可变 `submissionId + snapshotHash + rulesetVersion`，只输出版本化报告，不得修改 submission。
- 报告项必须能以稳定规则 ID 和 package、文件、`entryId` 或 JSON Pointer 精确指出问题；严重级别为 `error | warning | info`。
- 具体规则、阻断策略和人工审核清单在完整系统实现时另行设计，不构成 V1 `.dymod` 格式的发布阻塞项。
