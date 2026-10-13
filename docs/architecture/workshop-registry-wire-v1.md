# Workshop Registry wire v1

> 本文保留历史 v1 wire 事实。后续开局预设 v2、Discord 头像 v3、内联精简 v4 的演进分别见 schema-evolution.md、[Discord 外链头像规范](./workshop-registry-discord-avatars.md) 与 [Index v4 规范](./workshop-registry-index-v4.md)；v1 的 null 头像约束保持不变。

> 发布状态修订（2026-08-30）：Workshop 已发布。v1 是 shipped baseline；后续版本必须遵循 [`schema-evolution.md`](./schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Registry Index、CardManifest 与 ReleaseDocument 当前 v1 精确 wire 事实源；发布与 build trust-root acceptance 已实施
>
> 决策日期：2026-07-20
>
> 语义依据：[`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)、[`workshop-content-platform.md`](./workshop-content-platform.md)、[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)

本文只固定 `RegistrySnapshot descriptor`、`Registry Index` 与 `ReleaseDocument` 的当前 JSON、密码学身份、确定性顺序和资源预算，不增加新的产品能力。三者是独立的 strict v1 shipped schema lineage；当前 writer/reader 接受 v1，不补回从未发布的更早开发形状。后续破坏性版本必须先按原 v1 schema 验证 canonical bytes、hash、签名与身份，再归一化到当前模型，并在历史 Registry/reference 仍可达期间保留 v1 reader。private pathname、Store identity 和短期 URL 永远不进入 public Registry wire。

实现事实源位于 `apps/workshop/src/modules/registry/domain/snapshot-*.ts` 与 `release-document.ts`。下文引用的 CardManifest、entry 和内容 primitive 均使用其 owning module 的当前公开 Zod schema，不复制第二套正文格式。

## 1. 共同 primitive

- `trustDomain`：`"production" | "preview"`。
- `generation`：无前导零的正十进制字符串；不转换为 JavaScript number。
- SHA-256：64 个小写 hexadecimal 字符，不带 `sha256:` 前缀。
- byte length：正的 JavaScript safe integer，表示 RFC 8785 canonical UTF-8 未压缩 bytes，除非字段明确写为 Brotli representation length。
- locator 不是任意相对路径。V1 只接受下列三种全小写 ASCII 语法，其中 `packageRecordId` 是 lowercase UUIDv7，`version` 是 canonical stable SemVer：
  - Index：`workshop-static/registry/v1/indexes/{indexSha256}.json`；
  - ReleaseDocument：`packages/{packageRecordId}/releases/{version}/release-document.json`；
  - image：`packages/{packageRecordId}/releases/{version}/assets/{assetSha256}.webp`。
  每个 locator 最多 512 字符；绝对路径、scheme、credentials、query、fragment、反斜杠、空段、`.`、`..`、错误大小写或其它文件名全部拒绝。
- `contentBaseUrl`：最多 2,048 字符的 canonical HTTPS directory URL，必须以 `/` 结尾且不得包含 credentials、query 或 fragment；locator 只能相对它解析。
- Ed25519 signature：canonical 无 padding Base64URL 64-byte signature；`keyId` 使用 Workshop 平台 key ID 语法。
- artifact media type：`application/vnd.daoyuan.dymod+zip`。
- ReleaseDocument media type：`application/json`。
- image media type：`image/webp`。

Index 与 ReleaseDocument 不携带完整资源 URL。V1 尚无 Workshop-hosted avatar object，因此 `currentAvatarUrl` 严格只能为 `null`，UI 使用占位头像。

## 2. RegistrySnapshot descriptor v1

`/workshop-static/registry/v1/current.json` 的根结构固定为：

```ts
type RegistrySnapshotDescriptorWireV1 = {
  schemaVersion: 1;
  trustDomain: "production" | "preview";
  generation: PositiveDecimalString;
  createdAt: IsoUtcDateTime;
  expiresAt: IsoUtcDateTime;
  contentBaseUrl: CanonicalHttpsDirectoryUrl;
  indexPath: RelativePathname;
  indexSha256: Sha256Hex;
  indexByteLength: PositiveSafeInteger;
  signature: {
    algorithm: "Ed25519";
    keyId: WorkshopKeyId;
    value: CanonicalUnpaddedBase64UrlEd25519Signature;
  };
};
```

V1 强制 `expiresAt - createdAt = 7 days`。descriptor canonical UTF-8 bytes 最多 64 KiB；`indexByteLength <= 16 MiB`，且 `indexPath` 必须精确使用 `workshop-static/registry/v1/indexes/{indexSha256}.json`。descriptor 不包含 public key、JWK、key registry URL 或其它可扩张信任根的字段。

签名输入不是 descriptor 根对象，而是以下独立 protected message 的 RFC 8785 canonical UTF-8 bytes：

```ts
type RegistrySnapshotProtectedMessageV1 = {
  context: "daoyuan.workshop.registry-snapshot";
  schemaVersion: 1;
  algorithm: "Ed25519";
  keyId: WorkshopKeyId;
  payload: {
    trustDomain: "production" | "preview";
    generation: PositiveDecimalString;
    createdAt: IsoUtcDateTime;
    expiresAt: IsoUtcDateTime;
    contentBaseUrl: CanonicalHttpsDirectoryUrl;
    indexPath: RelativePathname;
    indexSha256: Sha256Hex;
    indexByteLength: PositiveSafeInteger;
  };
};
```

`signature.value` 不签署自身；`algorithm` 与 `keyId` 被 protected message 覆盖。协议 domain 模块只提供 caller-selected raw key 的低层 Ed25519 primitive，以及显式注入观察时间的纯 freshness boundary；它本身不代表完整 snapshot acceptance。浏览器 acceptance path 已从随 Workshop build 内联、按 trust domain 隔离的 allowlist 中用 `trustDomain + keyId` 选出 raw 32-byte Ed25519 公钥，再依次执行签名、`createdAt <= now < expiresAt`、generation pin 与内容链验证。调用方不能注入 trust root；descriptor 或 CDN 响应也不能提供、替换或新增公钥。

## 3. Registry Index v1

根结构固定为：

```ts
type RegistryIndexWireV1 = {
  schemaVersion: 1;
  cardManifests: RegistryCardManifestV1[];
  packages: RegistryPackageV1[];
};
```

### 3.1 CardManifest

`RegistryCardManifestV1` 直接使用当前 CardManifest v1 data，不再增加 `recognizedNames` 或另一份 alias 真相：

```ts
type RegistryCardManifestV1 = {
  coreVersion: StableSemVer;
  source: {
    catalogVersion: RegisteredCatalogVersion;
    formalName: NormalizedCardName;
    aliases: NormalizedCardName[];
    contentHash: `sha256:${Sha256Hex}`;
  };
  components: CardComponentV1[];
  entries: ManagedEntryDefinitionV1[];
};
```

`components` 与 `entries` 的精确嵌套字段和语义由 `@daoyuan/catalog-data/workshop-card-manifests` 当前公开 schema 固定，包括 SourceBinding、稳定 entry ID、默认开关、成员、依赖与冲突。一个 Index 内所有 `formalName + aliases` 必须全局唯一。

CardManifest 更新维护对不可变历史 release 区分依赖与冲突：依赖目标仍须存在并有版本满足范围；
冲突目标退役或范围不再命中时，该历史冲突自然失效，不阻断新 Registry generation。
available、yanked、withdrawn 历史遵循同一规则；新作者输入的目标合法性验证和实际依赖／冲突重算保持。

### 3.2 Available package 与 release

```ts
type AvailableRegistryPackageV1 = {
  packageId: DlcOrModPackageId;
  type: "dlc" | "mod";
  availability: "available";
  publisher: null | {
    publisherId: PublisherId;
    currentDisplayName: NormalizedDisplayName;
    currentAvatarUrl: null;
  };
  releases: AvailableOrYankedReleaseV1[];
};

type ReleasePresentationAndSolverFactsV1 = {
  version: StableSemVer;
  displayName: NormalizedPackageTitle;
  summary: NormalizedPackageSummary;
  publishedAt: IsoDateTime;
  counts: {
    dependencies: PositiveSafeInteger;
    conflicts: NonNegativeSafeInteger;
    worldbookEntries: NonNegativeSafeInteger;
    characterEntries: NonNegativeSafeInteger;
    regexEntries: NonNegativeSafeInteger;
    styles: NonNegativeSafeInteger;
    assets: NonNegativeSafeInteger;
  };
  dependencies: Record<ResolverNodeId, SemVerRange>;
  conflicts: Record<ResolverNodeId, SemVerRange>;
  releaseDocument: {
    pathname: RelativePathname;
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/json";
  };
  thumbnail: null | {
    pathname: RelativePathname;
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "image/webp";
  };
};

type AvailableReleaseV1 = ReleasePresentationAndSolverFactsV1 & {
  availability: "available";
  artifact: {
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/vnd.daoyuan.dymod+zip";
  };
};

type YankedReleaseV1 = ReleasePresentationAndSolverFactsV1 & {
  availability: "yanked";
  artifact: {
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/vnd.daoyuan.dymod+zip";
  };
};
```

DLC 的 `publisher` 必须为 `null`；MOD publisher 必须匹配 package ID。同一 Index 内相同 `publisherId` 的 publisher summary 必须完全一致。`counts.dependencies/conflicts` 必须与完整关系 map 一致。yanked release 继续携带 artifact identity 与只读 ReleaseDocument locator，但 artifact 对象严格没有 `pathname`。

### 3.3 Withdrawn tombstone

```ts
type WithdrawnRegistryPackageV1 = {
  packageId: DlcOrModPackageId;
  availability: "withdrawn";
  releases: Array<{
    version: StableSemVer;
    artifact: { sha256: Sha256Hex };
    dependencies: Record<ResolverNodeId, SemVerRange>;
    conflicts: Record<ResolverNodeId, SemVerRange>;
  }>;
};
```

Tombstone 不携带 `type`、标题、摘要、publisher、counts、ReleaseDocument identity/locator、artifact locator/length/media type 或其它展示字段。package ID 自身仍提供 DLC/MOD namespace；关系 map 保存历史 package/core 诊断事实。

## 4. ReleaseDocument v1

```ts
type ImageV2 = {
  url: CanonicalHttpsUrl;
  theme: ImageName;
  tags: ImageName[];
  comment?: ImageComment;
};

type WorldbookEntityV1 = {
  displayName: ImageEntityName;
  worldbook: WorldbookEntryV1;
  images: ImageV2[];
};

type ReleaseDocumentWireV1 = {
  schemaVersion: 1;
  package: PackageIdentityV1;
  summary: NormalizedPackageSummary;
  artifact: {
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/vnd.daoyuan.dymod+zip";
  };
  dependencies: Record<ResolverNodeId, SemVerRange>;
  conflicts: Record<ResolverNodeId, SemVerRange>;
  entries: Record<EntryId,
    | { type: "worldbook"; defaultEnabled: boolean; content: WorldbookEntityV1 }
    | { type: "character"; defaultEnabled: boolean; content: WorldbookEntityV1 }
    | { type: "regex"; defaultEnabled: boolean; content: RegexEntryV1 }
  >;
  ordering: {
    worldbookOrder: EntryId[];
    regexOrder: EntryId[];
    styleOrder: CssAssetPath[];
  };
  readme: NormalizedText | null;
  styles: Record<CssAssetPath, NormalizedCssText>;
  assets: Record<AssetId, {
    label: NormalizedDisplayName;
    path: AssetVirtualPath;
    pathname: RelativePathname;
    normalizerVersion: "static-lossless-webp-v3";
    blobId: `sha256:${Sha256Hex}`;
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "image/webp";
    width: PositiveBoundedInteger;
    height: PositiveBoundedInteger;
    blurDataURL: CanonicalWebpDataUrl;
  }>;
};
```

`PackageIdentityV1` 使用现有 content domain 的 DLC/MOD strict schema，并同时携带精确 package ID、version 与 displayName；MOD 另含 publisher ID。普通 Worldbook 与 Character 共用 `displayName + worldbook + ordered images` 正文；Image 与上游 `images.schema.json` 的 `{ url, theme, tags, comment? }` 完全同形，且 URL 必须精确闭合到本 ReleaseDocument 的 asset。两种实体的 `displayName` 共用上游 100 字 key 约束与 Dymod NFC/LF 约束的交集；只有 Character discriminant 进入随机角色池。Regex 使用 content domain 的完整规范化 strict schema。Worldbook/Character 的 `defaultEnabled` 必须等于内层 `worldbook.enabled`，Regex 的 `defaultEnabled` 必须等于 `!disabled`。

三个 ordering array 必须分别是其 Worldbook+Character entries、Regex entries 与 styles 的无重复精确排列。asset virtual path 与物理 pathname 在单文档内都必须唯一；`blobId` 必须由 `sha256` 派生。ReleaseDocument 不自报自身 hash/length，由 Index locator 绑定。

## 5. Canonical bytes、hash 与确定性顺序

- descriptor、Index 与 ReleaseDocument writer 都只发送当前 strict v1，并使用 RFC 8785 canonical UTF-8 bytes。
- `@daoyuan/catalog/embed/protocol/workshop-registry-authority` 以单一
  Registry-specific lossless canonical Zod wrapper 执行 strict JSON preflight、领域 parse、
  issue path 传递、member-loss 检查与可选 UTF-8 byte cap；Index、ReleaseDocument 与
  signed descriptor 不得各自复制该 wrapper。
- `indexSha256/indexByteLength` 计算 canonical 未压缩完整 Index；HTTP Brotli bytes 不参与内容身份。
- Index 中 ReleaseDocument `sha256/byteLength` 计算该文档 canonical 未压缩 bytes。
- JCS 决定所有 object/record key 顺序；publisher 不另写手工 key sorter。
- `cardManifests` 按 `coreVersion` SemVer 升序；每个 `source.aliases` 使用 CardManifest owning module 公开的 unsigned UTF-16 code-unit binary comparator 升序（例如 `U+10000 < U+E000`）；完整 Index 内名称全局唯一。
- CardManifest `components/entries` 保留经过评审并由 CardManifest v1 schema 验证的原始确定性顺序。
- `packages` 按完整 `packageId` binary text 升序。
- 每个 package 的 `releases` 按 SemVer 降序且 version 唯一。
- ReleaseDocument 的正文和资源使用 record；JCS 排序 record keys。三个 ordering array 是内容语义，严格保留并验证精确排列。
- Brotli 参数不属于内容身份；publisher 只需以实际发布 representation 执行 4 MiB hard cap。

## 6. 验证与迁移顺序

所有输入先视为 `unknown`。strict 不只作用于根：任何嵌套未知 member、exotic object、accessor、symbol、自定义 array property、own `__proto__`、lone surrogate 或会被 Zod 丢弃的成员都失败关闭。

读取顺序固定为：

1. 读取 descriptor 原始 bytes；先执行 64 KiB cap、fatal UTF-8、唯一 object keys 与 exact RFC 8785 bytes
   检查，再按当前 strict v1 wire schema 无损解析。从 build 内置信任根选择精确 `trustDomain + keyId`
   公钥，以低层 primitive 验证 protected message 并独立检查 freshness。build trust-root composition 已
   固定在客户端 acceptance path，不能由运行时响应或调用方扩张。
2. 读取 descriptor 指向的 Index 未压缩 bytes；先执行 16 MiB cap，并核对 byte length、唯一 object
   keys、RFC 8785 canonical bytes 与原始 bytes SHA-256；再按 owning Registry 当前 strict v1 schema 解析。
3. 读取精确 closure 所需 ReleaseDocument 未压缩 bytes；先执行 12 MiB cap，并核对 Index 声明的
   byte length、唯一 object keys、canonical bytes 与原始 bytes SHA-256；再按当前 strict v1 schema
   解析；最后交叉核对 package/version/displayName/summary/artifact、relations、全部 counts 与 asset
   locator release identity。

descriptor、Index、CardManifest 与 ReleaseDocument 都只有当前 v1；reader 不执行历史 migration。无版本、旧形状、损坏版本与未知未来版本都拒绝，不能 fallback 成 legacy/unversioned JSON。未来若上线后增加新的历史版本，必须先用原 wire 完成签名/hash/身份验证，再迁移，不能先迁移后验证。

## 7. V1 hard caps

| 维度 | hard cap |
| :--- | ---: |
| descriptor canonical UTF-8 bytes | 64 KiB |
| Index canonical 未压缩 bytes | 16 MiB |
| Index 发布 Brotli bytes | 4 MiB |
| packages | 10,000 |
| PackageReleases 总数 | 10,000 |
| 单 package releases | 256 |
| dependency + conflict 声明边 | 100,000 |
| CardManifests | 64 |
| 单 ReleaseDocument canonical 未压缩 bytes | 12 MiB |
| 单次 proposed exact closure | 768 releases（= Tavern Host `packages`） |
| closure 已验证 ReleaseDocument 累计 bytes | 64 MiB |
| closure Worldbook+Character+Regex entries | 10,240（= Tavern Host `entries`） |

yanked 与 withdrawn 历史 release 都计入 package/release/edge Index budgets；每条声明关系计一条边。`releasesPerPackage` usage 取所有 package 的最大 release 数（空 Index 为 `0`），同样进入 hard-cap 与 75% warning 计算。closure 的累计 bytes 使用 canonical 未压缩 ReleaseDocument bytes，图片不计入；单个 ReleaseDocument 自身的 12 MiB 与 entries 上限不变，它保护的是单文档，不是整机闭包。发布端与客户端超过任一 hard cap 都拒绝整代/整次检查，不截断；closure profile 超限使用 `CLIENT_PROFILE_LIMIT_EXCEEDED` 并携带预算维度与实测/上限。Index 任一维度达到 75% 时返回 warning budget 集合，供 publisher 告警和触发下一版 ADR；客户端闭包在 75% 时记录水位埋点；视图模型预算由该闭包与本地快照条目上限推导，展示类维度只截断。
