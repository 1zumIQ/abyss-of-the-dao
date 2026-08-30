---
feature: workshop-worldbook-images
status: delivered
updated: 2026-08-19
branch: dev-cf
commits: d0ff906699d4e4792a43f5bbce64521b02a7b195..1eef36bd6d89ee6ddbc724d67a2fbad17904d3e6
---

# Workshop Worldbook Images

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### Built

- Worldbook 与 Character 现在共用 `{ displayName, worldbook, images }` 实体模型和同一套图片编辑器；
  Draft 使用带 `assetId` 的 source image，发布编译器一次解析为上游 exact
  `{ url, theme, tags, comment? }` Image，theme/tag/comment 的 100/100/500 边界、trim、唯一性和实体
  名称 100 字约束均在 authoring、submission、`.dymod`、ReleaseDocument 与 runtime 同源校验。
- `.dymod`、ReleaseDocument V2、Tavern plan/ledger 与 Scripts runtime 直接传递 exact Image；旧
  portrait/variant、`imageAssets`、projector、ReleaseDocument V1、ledger V1 以及 begin/normalize/attach
  上传 command/成功响应 V1 谱系均已删除，旧值失败关闭。Registry Index 自己已登记的 V1/V2 → V3
  历史 reader 保持独立，没有被误用为图片兼容通道。
- `DaoyuanWorkshopAPI.images` 将 Character 注册为 `character`、普通 Worldbook 注册为 `sect`；随机角色池
  只从 enabled Character 取名。跨类型同名在过滤无图实体前整批失败关闭，同名同类型稳定合并，刷新失败
  不会留下部分图片索引或随机角色池。
- Worldbook 与 Character 均可添加、选择/快速上传、编辑 theme/tags/comment、上移、下移和删除图片，并走
  既有 Draft autosave/undo。快速上传期间 picker 明确锁定关闭和改选；真实卸载后的延迟 completion 被丢弃，
  React Strict Mode effect replay 后的成功与失败路径均可正常结算。

### Verification

- 最终代码提交 `1eef36bd6d89ee6ddbc724d67a2fbad17904d3e6` 的 pre-commit 门禁 42/42 通过：
  Workshop unit 477 files / 3686 tests、Workflow 8/8、Cloudflare Workers 6 files / 15 tests；Scripts
  45 files / 407 tests；Catalog 28 files / 169 tests；相关 workspace typecheck、lint 与 3401 个 production
  source 的 module-boundary 验证全部通过。
- 定向回归覆盖 exact Image schema/current-only 上传协议、Worldbook/Character 编译与 hostile URL closure、
  Tavern inventory/rand 隔离、同名跨类型冲突、编辑器元数据/排序/删除/快速上传，以及 Strict Mode 下成功、
  失败和真实卸载三类异步结算；最终 UI focused run 为 2 files / 19 tests。
- `pnpm build:cloudflare` 5/5 通过；`pnpm build:script --channel preview` 通过；构建产生的 20 个纯
  `generatedAt` 时间戳已恢复，`git diff --check d0ff90669..1eef36bd6` 通过且最终工作树干净。无 channel 的
  Production Scripts build 在本地 Preview trust registry 下按设计失败关闭，因此最终使用显式 Preview
  channel 验证，没有绕过 trust gate。
- 独立审查先后发现元数据/名称边界、跨类型无图冲突、上传 V1 残留、异步 picker currentness 与 Strict
  Mode replay 问题；全部完成根因修复并重新验证。基于精确最终 HEAD 的最后只读复审结论为 Critical 0、
  Noncritical 0。
- 本次仅完成本地代码交付；未启动真实 Tavern/Prompt Inspector 手工验收，未部署 Workshop、发布 Scripts、
  push、写 Registry/R2/数据库或执行任何远端 rebaseline。

### Journey log

- 将 Worldbook/Character 的差异收敛为一个 `type` discriminant，先统一实体和 source image，再让编译器成为
  `assetId → url` 的唯一边界，避免在 Tavern/controller 继续拼接平行图片字典。
- 审查发现 Draft 的宽松字符串上限与上游 Image 不一致后，建立唯一的 image metadata/entity-name schema，
  让编辑器、提交、发布和 runtime 同时拒绝相同的坏数据。
- 公共图片索引与随机角色池拆成同一 verified snapshot 的两个投影；跨 kind 占名预检前移到无图过滤之前，
  消除了“无图 Character + 同名有图 Worldbook”的部分状态。
- 按 Workshop pre-launch 原则删除 ReleaseDocument、ledger 和图片上传 command/成功响应的旧 reader 与测试，
  同步修正文档；保留 Registry Index 已上线式登记的独立历史 lineage，避免扩大破坏范围。
- 快速上传最终由 picker 拥有 currentness：上传中阻止关闭/改选、卸载后丢弃 completion，并通过 Strict Mode
  setup/cleanup replay 的成功与失败测试证明本地开发路径可用。

## [S1] Problem

Workshop 当前只允许 Character 管理主肖像与命名肖像变体。普通 Worldbook 没有图片入口，
因此它的图片既不能进入发布内容，也不能出现在 `window.DaoyuanWorkshopAPI.images`。Character
使用的 `portrait + portraitVariants + assetId` 又与上游 `images.schema.json` 的
`{ url, theme, tags, comment? }` 不同，Worker plan 需要额外携带 `assetId -> URL` 字典，Scripts
controller 再把两份数据拼成公共 Image。这个转换链缺少 `tags`，让编辑器、`.dymod`、ledger 与
公共 API 分别维护相近但不相同的图片格式。

Workshop 尚未上线。本功能直接 rebaseline Workshop authoring、submission、`.dymod`、
ReleaseDocument 及 Workshop Tavern 图片字段，所有 producer/consumer 同步切到最终契约；不新增
历史 reader、迁移、双写、deprecated wrapper 或兼容字段。

## [S2] Design

### [S2.1] Worldbook 与 Character 共享一个图片实体模型

Worldbook 和 Character 的内容统一为同一个实体主体：

```ts
interface WorldbookEntity<Image> {
  displayName: string;
  worldbook: WorldbookEntry;
  images: Image[];
}

type Entry =
  | { type: "worldbook"; content: WorldbookEntity<Image> }
  | { type: "character"; content: WorldbookEntity<Image> }
  | { type: "regex"; content: RegexEntry };
```

两种 Worldbook 实体只有一项产品差异：enabled Character 的 `displayName` 进入
`window.__DaoyuanWorkshopRuntime__.characters.rand/randLegacy` 候选；普通 Worldbook 永不进入
随机角色池。类型转换只改变 `type` discriminant，原样保留 `displayName`、Worldbook 正文、开关、
图片和顺序，不再清空或重建肖像字段。

Authoring Draft 与 Submission 尚未拥有公开 URL，因此使用唯一的 source image 引用：

```ts
interface SourceImage {
  assetId: AssetId; // Draft 编辑中的未完成行允许 null，Submission 不允许
  theme: string;
  tags: string[];
  comment?: string;
}
```

`assetId` 是当前 package 内稳定资源身份，不伪装成 URL。实体 `displayName` 全链复用唯一的 Image
entity name schema，取上游 key 的 100 字、非空、无首尾空白约束与 `.dymod` NFC/LF canonical
text 约束的交集；`theme` 与每个 tag 直接共用上游 Image name 约束，可选 `comment` 共用 500 字
约束，tags 在单张图片内唯一。Draft 只额外允许空 displayName/theme/tag/comment 输入和未选择资源
的中间态，提交投影统一拒绝或归一化：空 comment 省略，空 tag 拒绝，Submission 的每张图片必须
引用现存 asset。图片数组可以为空；顺序就是发布和公共 API 顺序，同一 asset 可以以不同
theme/tags/comment 出现多次。

### [S2.2] `.dymod` 直接保存上游 Image

内容编译器是 source image 到发布图片的唯一解析边界。它使用已经验证的 public Blob closure，把
每个 `assetId` 一次解析为该 release 的 canonical HTTPS URL，并在 Worldbook/Character entry JSON
中直接写入 `workshopImageSchemaV2` 所描述的上游 Image：

```ts
interface Image {
  url: string;
  theme: string;
  tags: string[];
  comment?: string;
}
```

`.dymod`、当前 ReleaseDocument、Tavern plan、durable ledger 和 Scripts runtime 从此传递同一
Image 值，不再保存 `portrait`、`portraitVariants`、variant ID、图片 `assetId` 引用或并行
`imageAssets` 字典，也不再维护 Dymod Image 到 Daoyuan Image 的 projector。manifest 的 asset/blob
清单继续承担 package 资源闭包、内容哈希与签名验证；transport verifier 要求每个 entry Image URL
精确属于同一签名 manifest 与 ReleaseDocument 的公开 asset 集，未引用或跨 release URL 失败关闭。

README/CSS 仍由编译器把相对资源引用改写为相同 public Blob URL。图片 bytes 不进入 ZIP，Image
也不成为新的 SillyTavern writer；Worldbook、Character 和 Regex 的既有 Tavern 正文投影保持不变。

所有本功能拥有的 Workshop-only/current-build contract 只保留一个当前 schema。旧 Authoring Draft、
Submission、`.dymod`、ReleaseDocument、Tavern session plan 与 ledger 图片形状，以及共享编辑器使用的
begin/normalize/attach 图片上传 V1 command 与成功响应均不再读取；未知或旧值失败关闭。Registry Index 自身已
登记的历史 wire lineage 不由本功能改写，也不作为 Worldbook Image 的兼容通道。
本地代码交付不执行 Preview/Production 数据清理，远端数据库、Registry、R2 与既有 Tavern 安装的
实际 rebaseline 属于后续独立的显式破坏性操作。

### [S2.3] 公共索引与随机角色池职责分离

Scripts 从同一次 ownership/ledger verified scan 读取所有 enabled Worldbook/Character 实体。公共
图片索引收录其中 `images.length > 0` 的实体：

- Character 写为 `{ type: "character", images }`；
- 普通 Worldbook 写为 `{ type: "sect", images }`；
- key 使用 `displayName`；同名同类型实体按稳定 package/release/entry 顺序合并并按完整 Image 去重；
- 同名却同时出现 `character` 与 `sect` 时无法形成上游单一 Entity；类型占名检查发生在过滤无图实体
  之前，因此即使一方没有图片也整次刷新失败关闭，不覆盖陈旧索引或随机角色池；
- 没有任何图片时，`DaoyuanWorkshopAPI.images` 继续抛 `WORKSHOP_IMAGES_UNAVAILABLE`。

随机角色池独立从同一 verified entities 快照筛选 `type === "character"` 的 enabled displayName；
Character 没有图片时仍可进入随机池，普通 Worldbook 即使有图片也永不进入。刷新开始、ownership
歧义、ledger 不完整、读取失败、角色切换和卸载继续原子清空随机候选与图片索引，禁止部分更新。

### [S2.4] 一个复用的图片编辑器

Entry 编辑区为 Worldbook 与 Character 渲染同一个 `EntryImagesEditor`，替代 Character 专用的主肖像
与备用肖像 UI。每一行提供：

- 当前草稿图片库选择与现有快速上传；
- 必填 theme 文本编辑；
- tags 的添加、删除、去重与键盘操作；
- 可选 comment 文本编辑；
- 上移、下移与删除，顺序变化立即进入现有 Draft autosave/undo 流程。

“添加图片”创建一行 `theme: "default"`、`tags: []` 的未完成 Draft source image，并立即使用当前
Entry controller 更新完整 entry；不增加图片专用本地状态、第二套保存 API 或逐字段 server action。
已有资源 picker/quick upload 与 tags chip 交互提取为语义通用的小组件，Worldbook/Character 共同消费。
组件保持现有 Client Component 边界、role/name/label/focus 语义与响应式设计语言；移动布局使用
viewport/rem 相对单位，不引入设备或 UA 分支。

删除草稿 asset 时，所有 Worldbook/Character image 引用该 asset 的行保留其 theme/tags/comment，
但 `assetId` 变为 `null`，让作者可以重新选择资源；完整 validation 以精确 image 行 locator 阻止提交。
从已发布版本建立下一版时，Worldbook/Character 图片 source metadata 与 asset identity 原样恢复。

### [S2.5] 验证与文档边界

- Domain/schema 测试证明两种 Worldbook 实体共用 source shape、转换无损、旧 portrait shape 被拒绝，
  Draft 中间态与 Submission 完整态边界明确。
- 编译器与 hostile transport 测试证明 source asset 一次解析为 exact upstream Image，tags/comment/theme
  保真，Worldbook 与 Character URL 都与签名 blob/release asset 精确闭合，旧 projector/map 已删除。
- Tavern plan/controller/runtime 测试证明 Worldbook 图片进入 `DaoyuanWorkshopAPI.images` 的 `sect`
  entity，Character 图片进入 `character` entity；只有 Character displayName 参与 rand，类型冲突与
  旧 ledger 失败关闭。
- 编辑器测试通过用户可观察的 label/button/list semantics 覆盖两种 entry 的添加、选择、元数据编辑、
  排序、删除与快速上传；不断言私有 DOM、BEM class 或精确 CSS 值。
- 更新 `.dymod`、CardComponent、Tavern 与 schema-evolution 文档，删除 portrait/variant、图片 projector
  和历史兼容描述。运行相关 workspace test/typecheck/lint、生成检查、Scripts build、模块边界与
  Cloudflare build；真实 Tavern/Prompt Inspector 和任何远端 rebaseline 仍是独立证据。

## [S3] Out of Scope

- 不修改 `third-party/Daoyuan/images.schema.json`、SDK、实体类型或上游图片内容；普通 Worldbook 固定
  映射为现有 `sect`，不新增 `worldbook` Entity kind。
- 不把普通 Worldbook 加入角色随机池，不自动推断实体类型，不从正文、comment 或标签扫描角色。
- 不把图片 bytes 或 CSS 安装进 SillyTavern，不导入独立角色卡，不新增 JavaScript 执行通道。
- 不保留 portrait/portraitVariants、imageAssets、旧 schema reader、迁移、alias、fallback 或双写。
- 不新增裁剪、滤镜、旋转、远程 URL 输入、tag 业务词表、批量图片导入或额外图片查询 SDK。
- 不部署 Workshop、不发布 Scripts、不写 Registry/R2/数据库、不清理既有 Tavern ledger、不 push。

## Tasks

- [x] T1: rebaseline Worldbook/Character source contract 与内容编译器 — acceptance: 两种 entry 共享 `displayName + worldbook + source images`；旧 portrait shape 被拒绝；编译后 entry images 直接通过上游 Image schema 并与 public Blob closure 精确一致 (covers: S2.1, S2.2, S2.5)
- [x] T2: rebaseline ReleaseDocument、Tavern plan/verifier/ledger 与 runtime — acceptance: 下游只传 exact Image，不再出现 image projector/asset map；Worldbook 以 `sect`、Character 以 `character` 注册公共索引，且 rand 只消费 enabled Character (covers: S2.2, S2.3, S2.5; depends: T1)
- [x] T3: 以共享 Entry 图片编辑器替换 Character portrait UI — acceptance: Worldbook 与 Character 均可通过同一 UI 添加/选择/上传、编辑 theme/tags/comment、排序和删除图片，变更进入现有保存/撤销流程并具有可访问语义 (covers: S2.1, S2.4, S2.5; depends: T1)
- [x] T4: 更新架构文档并删除旧 lineage — acceptance: 文档只描述当前 Worldbook Image 模型和公共/随机职责；portrait/variant/projector/兼容路径不再作为现行契约或代码存在 (covers: S2.2, S2.3, S2.5; depends: T1, T2, T3)
- [x] T5: 完成相关门禁与独立审查 — acceptance: focused tests、相关 workspace test/typecheck/lint、生成检查、Scripts build、模块边界与 Cloudflare build 均有新鲜结果；审查分别确认规格符合性、正确性与代码库一致性且无未解决 critical finding (covers: S2.5; depends: T1, T2, T3, T4)
