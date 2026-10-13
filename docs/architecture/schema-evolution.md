# 版本化 Schema、Envelope 与惰性归一化规范

> 状态：当前稳定架构
>
> 决策日期：2026-07-16
>
> 最近更新：2026-10-10
>
> 决策依据：[`2026-07-16-versioned-schema-envelopes.md`](../decisions/2026-07-16-versioned-schema-envelopes.md)、[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)、[`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)

本文是仓库中不稳定 JSON 边界的事实源。所有新边界与后续 schema 演进都必须遵守本规范。

2026-10-12 的 Workshop review detail V2 首屏扩展仅在新客户端显式 query 时输出
optional `initialSections`，沿用既有分页 section contracts，不写入持久存储。旧默认 GET
保持原响应；新 reader 接受历史 V1/V2 中缺省的字段，旧 server 不识别 query 时只针对
`400 INVALID_REQUEST` 回退原 GET。完整 producer/HTTP/旧页面/cache 生命周期证明见
[`Review HTTP lifecycle`](../compose/spec/workshop-hot-path-performance.md#review-http-lifecycle-and-compatibility)。

版本化与历史兼容是两个不同决策。`schemaVersion` 始终用于严格识别当前形状、诊断陈旧或
错配 bytes；只有旧 bytes 能通过独立生命周期合法到达新 reader 时，才保留历史 schema 与
migration。不得因为某个 JSON 有版本号，就默认增加历史 reader。

## 1. 适用边界

以下数据一律视为 `unknown`，必须经过 Zod decoder 后才能进入领域或应用层：

- Route Handler 请求体与客户端消费的 HTTP 响应。
- Redis、Runtime Cache（历史 Vercel 线为 Vercel Runtime Cache）与其它跨请求持久化值。
- JWE/JWT 的自定义 claims；标准 `iss`、`aud`、`iat`、`exp` 仍由 JOSE 校验。
- `localStorage`、`sessionStorage`、BroadcastChannel、`postMessage` 数据。
- Widget、CDN、公开 registry、term index、manifest 与第三方 API JSON。

只在同一同步调用栈内创建并消费、不会跨越信任边界的普通 TypeScript 对象不需要 Envelope。

仓库内静态 authoring config（例如 extraction settings、character overlay）也不属于远程或持久化 wire format：它们可以保留专用 `$schema` 或配置语法，但必须在 build 边界完成运行时校验。一旦配置被公开、缓存或跨进程传输，就必须切换到本规范的 Envelope。

## 2. 当前 JSON 形状

除下文登记的密码学协议专用容器外，所有新写入和新发送的版本化 JSON 使用统一 Envelope：

```json
{
  "schemaVersion": 2,
  "data": {
    "field": "value"
  }
}
```

约束：

1. 顶层只表达传输元数据；业务字段全部放在 `data`。
2. `schemaVersion` 是正整数。格式或语义发生破坏性变化时递增。
3. 新 encoder 只输出当前版本，不允许业务代码手写 Envelope。
4. decoder 必须接受当前版本；只有第 2.1 节证明存在受支持的混合生命周期时，才接受并归一化
   已登记的历史版本。current-only lineage 对旧版与未知未来版本一律失败关闭。
5. Zod object 默认剥离未知字段。Envelope 根与 `data` 不使用 `.strict()`，不使用精确 key 数量判断；只有动态 record 的 key/value 约束和密码学不变量可以收紧。
6. 同版本增加可选字段必须有默认值或归一化规则；改变已有字段语义必须升级版本。

### 2.1 先分类生命周期，再设计兼容性

当 producer、storage 或 consumer 可以独立演进，使旧 bytes 合法到达新 reader 时，历史
reader 才是兼容性要求。典型边界包括：

- 浏览器 `localStorage` / `sessionStorage` 与不会随部署清除的用户、操作者状态；
- 数据库、Redis、Runtime Cache、mutable stable remote key 与滚动/混合版本部署；
- Auth/session、跨版本消息，以及独立发布、签名或由外部消费者读取的公开协议；
- 当前索引仍会引用的历史不可变 artifact。

若 writer、完整 byte set、所有 reference/index closure 与 reader 都从同一 checkout 全量
生成，并作为一个 release 原子切换，且不存在把旧 artifact 送给新 reader 的受支持路径，
该 lineage 是 **current-only**。它仍从 `unknown` 严格解码当前 `schemaVersion`，但不保留旧
schema、migration、alias 或双写；陈旧 bytes 的恢复方式是重新生成，或由 reader 失败关闭。
新增历史 reader 的提案必须先记录具体的混合生命周期路径与保留窗口。

任何改变已登记 lineage 形状的改动，在动 schema 之前先回答三问；三问都答“是”时，兼容性由
本次改动的写法承担，而不是由 `schemaVersion` 号或 schema 命名承担：

1. **这份 schema 的字节会不会跨部署存活？** 按本节与第 2.2 节的边界判断：browser/Tavern
   durable 值、Worker 或 iframe `postMessage`、HTTP 响应与 RSC payload、`localStorage` /
   `sessionStorage` / BroadcastChannel、签名 artifact、公开 API 与历史不可变 artifact 都会。
   只有同一 checkout 全量原子重建、且不存在把旧 bytes 送给新 reader 的受支持路径的 lineage
   才是 current-only。
2. **本次改动是不是加必填键、删 `.optional()` 或 `.default()`、收紧枚举、加 `.strict()`、
   降低上界？** 这些都会让旧 bytes 在新 reader 失败关闭。`.nullable()` 仍是必填键：字段可为
   null 不等于历史 bytes 可以缺该 key。
3. **读这些字节的历史分支绑的是冻结副本还是活对象？** 历史分支直接引用当前 schema、由当前
   schema `.extend()` / `createUnversionedLegacySchema()` 派生、或经恒等 `migrate` 后再用
   当前 schema 复核，都是活对象。`schemaVersion` 号、`...SchemaV1` 命名与“保留 v1 reader”
   的注释都不构成冻结证据；嵌套结构同理——顶层看似冻结而内嵌 live schema 时，冻结只在名义上
   成立。

历史分支绑的是活对象时，本次改动只能选一条：给新增字段默认值或归一化规则（见第 2 节约束 6）、
把该分支改为冻结副本、或为真正的破坏性变化递增 `schemaVersion` 并让旧版本分支指向冻结副本。
冻结只能由**固定在旧字节上的 fixture** 证明：用当前 schema 或当前 encoder 现场生成的“历史”
夹具会随形状一起变，证明不了任何冻结（见第 7 节）。

### 2.2 Workshop 发布后的兼容边界

Workshop 已于 2026-08-30 进入发布后生命周期。发布基线固定为源码 revision
`b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2` 与 Production Scripts release
`20260829181215-e693288`，见
[发布后兼容 ADR](../decisions/2026-08-30-workshop-post-launch-compatibility.md)；兼容判断以这个
不可变身份为准，分支名、`main..HEAD` 范围或 rebaseline 前的开发形状都不能代替它。
发布时已经进入 Production 的当前 schema 是各自 lineage 的首个 shipped baseline；从未发布的
更早开发形状无需补回 reader，但后续不能复用同一版本号改变 shipped 格式或语义。此前文档中的
`pre-launch`、`first-release closure` 与“原子 rebaseline”只记录发布前已经完成的收敛，不再
构成新变更的授权。

Workshop、Scripts 与 Tavern 之间存在独立发布、CDN cache、旧页面和 durable state；Neon、R2、
Registry、ReleaseDocument、CardManifest、签名 `.dymod` 与公开 API 也会让旧 bytes 跨部署存活。
破坏性演进必须先 expand reader，再切换 writer 并 migrate/backfill，最后在库存、TTL/保留期、
reference closure 与部署版本共同证明旧 bytes 不再可达后 contract。数据库中已发布的 SQL、journal、
snapshot lineage 与 migration identity 只允许追加 forward migration，不得改写、删除、重排或 squash。

Workshop 的 current-only 登记现在必须逐 lineage 证明完整 byte set 与 reference closure 原子替换，
或证明 bytes 可安全重建且不会跨 release 到达新 reader。仅有“Workshop owned”“session-scoped”
“同仓库”或“同一 build”不足以证明 current-only；内容哈希 asset 也不能排除旧 host、iframe、
controller、storage 或 Scripts CDN bundle 参与混合版本。兼容 reader 可以在明确迁移、清理、TTL、
撤下和部署窗口结束后删除，不要求永久支持所有历史版本。

`.dymod` 是明确登记的密码学不变量例外，不伪装成 `{ schemaVersion, data }`：其根固定为 `{ schemaVersion, payload, signature }`，当前版本 root、payload、signature 与内容正文全部使用严格 Zod object。Ed25519 输入是 RFC 8785 编码的 `{ context: "daoyuan.workshop.dymod", schemaVersion, algorithm, keyId, payload }` protected message；这五项必须在历史 Schema 下原样验签后才能迁移。decoder 在 Zod 克隆前先要求原始树满足严格 JSON data model，并显式拒绝 own `__proto__` key，不能把 accessor、symbol/custom property 或被 object/record parser 丢弃的字段静默排除在签名语义之外。该专用 wire shape 只适用于 Workshop 拥有并签名的 `.dymod`，不能扩张为普通 HTTP、缓存或浏览器 storage 的新 Envelope 变体。

Workshop Tavern 父页面 runtime 是可跨脚本 iframe 重启存活的 live capability。旧启用脚本、immutable
CDN URL 与缓存模块仍可创建历史对象，因此不属于随当前 build 原子重建的 current-only 数据。
当前 `.lifecycle` 是 frozen live ABI：`owner: 'daoyuan-workshop'`、`version: 1`、不可变的
`registration` 与 `getState(): 'active' | 'disposing' | 'disposed'`。registration 的
`releaseId + channel + canonical workshopOrigin` 从 `unknown` 经 Zod 验证；方法、对象精确引用和
父页面 load completion Promise 不是可序列化 JSON，不添加 Envelope，不写入 durable storage。

Workshop runtime live registration 的本地构建补充：可选 `buildId` 区分同名 `local` 的不同构建，经过与 release ID 相同的有界 Zod 校验；两侧均省略时保持正式不可变 release 的原匹配规则。指纹由已有 Scripts 构建器根据四份 Workshop bundle 的替换前字节确定，不进入 manifest 或任何 durable/JSON lineage。该字段与 lifecycle v1 同批首次交付。

按 [`workshop-tavern-runtime-upgrade.md`](../compose/spec/workshop-tavern-runtime-upgrade.md)
与 [Tavern 集成规格的 D-009b](./workshop-tavern-integration-v2.md)，
reader 保留 `ff1eb015a` 的 Symbol-linked images getter、`18f1cc61c` 的两方法 API 和 `37db795a9`
的三方法 API 的 ownership 识别，且不执行旧 getter、卸载或迁移旧 runtime。这是历史识别后拒绝复用，
不是将旧实例归一化为当前能力；当前 ownership 也不按最新 API 的精确 key 数量判断。只有匹配且
active 的当前 runtime 可以重注册，跨 release/channel/origin 或未知 ABI 需完整 Tavern 页面恢复。
pending disposal 的 parent globals/bridge 保留到既有 mutation settlement；孤立 bridge 与 rejected
load record 保持阻断，不因脚本 iframe 重启而当作空白页面。上述 live ABI 演进不修改 session 消息、
Installation Ledger、entry index 或 ImageIndex 的 shipped JSON lineage，也不提供移除其历史 reader
的依据；此前未限定 release 的重载叙述由本次决策收紧，历史 Report 不改写。

当前公开 artifact lineage：Script Release Manifest reader 支持 flat v1 与 Envelope
v2-v5，writer 只输出 Envelope v6；v3 将 mutable latest 的浏览器策略收紧为每次重新验证，
v5 在保留该浏览器策略的同时把共享 Edge TTL 从 5 分钟提高到 1 天。v6 为 Workshop
可选错误报告增加一个仅在用户同意后加载的 Sentry 脚本资产；历史 v1-v5 manifest 不含此文件，
新 reader 不推测它存在。发布、latest 提升及逐字节验证必须按 manifest 声明处理该资产。
历史 reader 统一归一化到当前缓存策略。本地 build、publish 重写和远端 promotion 都必须
通过同一个 decoder/encoder，禁止直接转发未经验证的 manifest bytes。

Modal route history 保持既有 `sessionStorage` key；session reader 支持 legacy raw path、无版本 flat 对象、flat v1 与 Envelope v2，并在读取 legacy 时惰性重写为 v2。depth、pending timestamp、pending path、close path 与 share handoff reader 支持旧 scalar，读取后统一归一化并惰性重写为 Envelope v1；不能使用 `parseInt` 宽松截断、字符串真值判断或路径类型断言。

Domain migration code reader 支持 flat v1 与 Envelope v2，encoder 只产生 v2；浏览器 preferences 与 migration marker 保持既有 key。人物立绘偏好 reader 支持 legacy scalar 与 Envelope v1-v2，归一化后惰性重写为 Envelope v3 的 `{ female, special }` 独立布尔偏好；历史 `male`、`female`、`special` 分别迁移为全关、仅 female、仅 special。两个偏好同时开启且角色同时支持两种立绘时，解析优先级固定为 `special > female > default`；其余 preferences 与 marker 读取 legacy scalar/array 后仍惰性重写为 Envelope v1。尚未发布的图片显示偏好使用 key `daoyuan_character_gallery_image`，首版 Envelope v1 直接保存 `{ nai, real }`；NAI 与真人图片开关均默认关闭且独立控制对应 theme。无历史 reader，垃圾字节、丢失字段与未知未来版本失败关闭回默认全关。

Catalog Changelog writer/reader 只使用 Envelope v3。v3 的人物图片字段统一为 canonical
`portrait`，图片变更统一为 `oldPortrait` / `newPortrait`；每个对象写入 `url`、`width`、
`height` 与 `blurDataURL`。它与 Dataset index、Character、Lore、Fortune 同属从当前 checkout
全量重建的 generated tree，旧版与未知未来版本失败关闭，不在运行时迁移旧生成物。

Catalog Character artifact writer/reader 只使用 Envelope v5。v5 人物记录只保留一个有序
`images` 集合；每项同时保存上游开放 `theme`、`tags`、可选 `comment` 与受管
主图/LQIP/OG metadata，不再保留平行 `portraits` 图片事实。v1-v4 与未知未来版本失败关闭。源数据
抽取阶段的临时图片定位字段只存在于 Catalog Data build 内存，不会进入 artifact 或
应用领域模型。

Catalog Lore 抽取数据只使用 current-only `LoreData` v2；每条记录拥有一个有序 `images`
集合并复用 Character 的完整受管图片 schema。Lore detail artifact 只使用 Envelope v3，写入
完整主图/LQIP/OG 与上游 theme/tag/comment metadata；Lore index 继续使用 Envelope v2 且不复制
图片数据。旧 LoreData、detail Envelope 与未知未来版本失败关闭，恢复方式是全量重建 generated tree。

共享 ModalAsset writer/reader 只使用 Envelope v4；`data.type` 是 `wiki | workshop` 的
discriminated union。Wiki branch 内嵌完整 Character v5 ordered `images`、source version 与
availability，静态同步先删除并全量重建 body、content-hash pathname 与 manifest reference
closure，因此 v3、未知未来版本和 Workshop branch 在 Wiki reader 失败关闭，不保留 migration、
alias 或双写。Workshop branch 只包含从一代已验签 Index 与 exact hash-bound ReleaseDocument
选出的单个 character/worldbook entity，不写 R2、数据库或 Registry。受保护的词条预览 HTTP
GET 从 2026-10-04 起复用 Workshop branch 的 Envelope v4，客户端从 unknown 解码并核对
请求的 package/version/entry；HEAD 无正文。这个独立 HTTP 消费路径使 v4 成为需要保留
reader 的发布契约，不能再用 Wiki 生成物的原子重建理由删除 Workshop v4 reader。
ReleaseDocument 是独立的 shipped strict lineage；新 build 写 v2，reader
支持 v1/v2，历史 v1 在验证原始 identity 后补为空预设集合，Modal v4 不改变或包装其持久化身份。
Modal Links writer/reader 继续只使用独立 Envelope v2。

Catalog Image Manifest writer/reader 只使用 schema v6，usage 身份为
`version + canonical owner name + ordered image index`，wire 不增加实体类型；同步与构建在内存中
保留 `character | sect` owner，并在 flatten 前拒绝跨领域 tuple 冲突。character 名称经 canonical
name/alias 解析，sect 名称必须精确且唯一匹配 Lore title。R2 物理 namespace 继续保持
`characters/images/v1`。该 Git-tracked manifest 是显式图片同步与
构建维护的当前状态；旧分支保留匹配自身的 reader/manifest，schema 切换通过显式重建或同步
完成，v1-v5 与未知未来版本失败关闭。第三方 ImageIndex v2 不是项目 Envelope：它从 `unknown` 经过
`@daoyuan/catalog/images` 严格解码，完整验证 `character | sect` 与开放 theme/tag；Catalog build
把 character 投影到 Character artifact、sect 投影到 Lore detail artifact。

Workshop Tavern 跨 window / MessagePort 的 session-scoped 协议在首发前原子 rebaseline 为
Envelope v1；该 v1 已随 Workshop 发布，现为独立部署的 Workshop 与 Scripts 之间的历史兼容边界。
首发 writer/reader 的 v1 事实保持不变，不得再原地重基线。2026-09-01 的 expand 演进把方向拆开：
frame→Scripts 的 command/apply-plan 继续只写/读 Envelope v1；host v2 的 message data 表面不变，
破坏性变化仅是其中 `snapshotBytes` 从 shipped raw snapshot v1 升级为显式 snapshot Envelope v2。
2026-09-05 的可读安装名称演进把当前 host 和 snapshot writer 升为 Envelope v3：data 保持各自
原形状，但消费者必须通过已有 `managed` 身份识别受管世界书/人物，不再依赖名称中的 ID。
host reader 接受 v1/v2/v3；snapshot reader 先按原始 canonical bytes 严格接受 raw v1 或 Envelope
v2/v3，再把 v1 Worldbook 归一化为 Worldbook v2 的真实历史默认值。旧 Workshop 在 host v3 offer
处拒绝连接，旧 Worker 在 snapshot v3 decode 处失败关闭；不增加第二套能力协商。
未知未来 host/snapshot 版本失败关闭。部署必须先扩展 Workshop reader，再切换 Scripts writer；
恢复或回滚必须保留能够读取已迁移 Tavern ledger v2 的 Scripts，不能让旧 writer 重写新安装。
首发前从未发布的 Envelope/message shape 仍不保留 migration、
adapter 或 reader。2026-09-11 的读取容量演进把 host 与 snapshot writer 升为 Envelope v5，data 仍为
snapshot v3 的相同字段语义，观察容量扩大到 64 MiB / 16384 条及更大的文本/关键词。
reader 保留 host v1-v4、snapshot raw v1 和 Envelope v2-v4；历史观察按原值归一化，
不改写持久记录或历史 artifact。新 host v5 阻止旧页面在旧16 MiB限制下进入动作；
新 Workshop 可读旧 Scripts 的快照，但其能力仍由旧脚本实际实现决定。上线先部署
Workshop reader 再发布 Scripts，回滚必须保留已发版本 reader，不增加能力协商或双写。
Tavern 已验证快照直接进入 Worker 领域投影，不适用上传文件 JSON 的节点统计配额；
原始文件仍使用其独立资源与严格解析规则。frame command/apply-plan、ledger、控制
记录和发布物的写入配额不随观察容量改变。当前 snapshot
显式携带 captured component selection 或 `null`、SillyTavern 本地版本、本地扩展安装状态，以及
Regex 扩展、角色授权和真实当前 preset 的执行门禁；每项可选 facet 都携带对应 coverage，读取失败时
`regexExecution` 为 `null`，不得伪造成已禁用或已授权。

`apply-state` 只携带 `preflight | mutating | verifying` phase；关闭权限由共享 phase 谓词唯一推导，
不再在 wire 中维护可与 phase 矛盾的第二个 boolean。`modal-state.dismissible` 仍独立表达 recovery、
terminal settlement 与 host mutation 权限。

apply wire 只接受 strict `source-target` plan。`source` 与 `target` 完整描述本次 Workshop 可控范围内的
package/entry 库存、component selection、Card Regex 与主世界书开关；release 使用稳定逻辑身份，target
entry 只声明 `preserve-current | restore-signed` 正文意图，不携带宿主正文、展示元数据、marker、Regex ID
或世界书 UID。根级 `evidence` 是唯一的签名 release 证据集合，只覆盖需要签名正文或首次纳管所有权证明的
source/target release；每次 `prepare-apply` 仍旁路携带同一次 preview bootstrap 固定的 signed
RegistrySnapshot descriptor canonical bytes 与完整 canonical Index bytes，Scripts 必须独立验证签名、
有效期、Index hash/length、release membership、ReleaseDocument 与 artifact。带合法 Workshop marker
但尚未进入 ledger 的 Regex 只有在与签名材料和完整 observable 唯一相等时才能进入 source；它从 target
缺席即自然删除，不存在独立 removal plan、物理 locator 或未纳管删除字段。

Controller 在 prepare 中只验证并物化一次 source/target，固定 Regex ID、世界书 UID、plan hash 与回读
scope；用户确认后以 fresh capture 的同一规范化结果和完整 source 做 CAS。通过后按角色 Regex、主世界书
开关、managed Worldbook（正文、binding、ledger、component selection）、首次角色绑定分阶段持久化；
首个成功 mutation 后的失败仍为 partial apply。最终只进行一次权威 capture，并要求规范化回读结果与完整
target canonical equality；成功响应同时携带原 source snapshot identity 与 final snapshot canonical bytes，
后者是下一次 apply 的唯一真实基线。角色池 implementation replacement 仍显式携带相反 reviewed peer 的
source/target carrier，matching terminal 仍由 host 保留到页面发回精确 `terminal-ack`。

Tavern durable ownership 中，package Installation Ledger 的 exact-image Envelope v1 是
shipped baseline；当前 writer 输出 Envelope v2，reader 接受 shipped v1/v2。v2 保持精确库存
data 形状，声明安装可使用条目 extra 身份，并让旧 Scripts 在控制条目 decoder 处拒绝管理，
而不依赖可读名称一定无法解析为旧 marker。不补回从未发布的 rebaseline 前开发版本。
读取 v1 不写宿主；下一次 source-target apply 在同一本世界书内提交当前条目与 ledger v2。
普通 CardComponent membership
不是该 ledger 的新版本，而是同一个禁用
`DaoYuan Workshop · Installation Ledger` 世界书条目内独立键
`daoyuanWorkshopComponentSelection` 的 strict Envelope v1。它与 package ledger 共享
`installationId + revision + planHash` 原子写入；v1 同样是 shipped baseline，当前未知未来版本
失败关闭，后续破坏性版本必须保留 v1 归一化。键完全缺失代表尚未建立 selection，由当前 Manifest 的可寻址且至少一个
成员启用的普通组件 bootstrap；空 `selectedComponentIds` 是有效当前状态。v1 中记录的 core/hash 与当前
Manifest 不同不是旧 schema 读取，也不触发组件状态迁移：consumer 丢弃全部旧可选组件 ID，以当前必选
组件为空基线，并复用普通 resolver 从当前 Manifest 与 Registry 重新协调；下一次 apply 只写 current v1。

受管世界书/人物条目名称当前为 `[MOD|DLC][包名][版本][displayName]`；独立
`extra.daoyuanWorkshopEntry` Envelope v1 保存 package/version/full artifact hash/entry/kind。
Scripts 在同一本受管世界书的 ledger 下验证完整身份，Workshop 消费已有 snapshot `managed`
投影。新 metadata 缺键时可读取 shipped 五段名称；metadata 无效、未知版本或与 ledger
矛盾时不可降级为名称识别。迁移仅在下一次显式 apply 内原位进行，保留 UID 和当前正文，
并随 ledger v2 一起 exact readback。五段 reader 与 ledger v1、host v1/v2、snapshot v1/v2
reader 保留到后续记录证明 Tavern 库存、旧页面/Worker/CDN 与回滚路径全部不可达。

该 session snapshot 明确区分第三方宿主观察值与 Workshop 写入目标：观察 schema 有界接受
Tavern 运行时实际使用的有限数值、历史本地 Regex 身份及 substitution mode；Scripts 在宿主
owner 边界把非有限的空深度 sentinel 归一为 `null`。package、生成目标、managed inventory 与
完整 managed Worldbook 写入继续使用 UUID/整数等严格 write schema，不能借 observation reader
放宽 Workshop 自己产生的数据。已发布 Worldbook v1 保持严格不含隐藏字段；未发布的 Worldbook v2
显式携带 JS-Slash-Runner 实际 reader/writer 已支持的 outlet name、group 四字段、whole-word/case、
automation、六个匹配上下文字段、triggers 与 ignore-budget。历史 v1 source 只在 source CAS 中按该
writer 的完整默认值归一化；所有新写入与最终 readback 使用完整 v2 exact comparison。三态 strategy
由同一 projector owner 负责：constant 按 Tavern 运行时优先，失活 secondary keys 行为等价归一化，
vectorized 与非空选择性过滤无法同时写入时返回结构化 incompatibility finding 并在发布前失败关闭。
冻结的 Regex write v1 不含 substitution mode，未发布的 Regex write v2 补齐宿主已支持的
`substituteRegex`，当前 Controller 只物化 v2 target。当前内存 observable v2 同样保留上述行为字段；
只有计算已发布 CardManifest v1 hash 时显式降投影为历史 observable v1，PackageRelease 当前内容比较
直接使用 v2，并区分 group scoring 的 `same_as_global` 与显式布尔值；有损 DYM 兼容体只用于恢复/编辑。

首发 v1 没有增加第二套连接协商协议；该连接身份结构在 host v2 中保持不变。host 在 window 上发送的 `ready` 是连接 offer，其
`actionId` 就是 attempt identity；frame `handshake` 与 Controller 在 port 上返回的
`ready` 必须原样回显同一个 `actionId + channelId + sessionNonce`，且 ready/handshake
都必须声明 `pageOwnedChrome: true`；新 Tavern-specific source discriminant 让每一类
旧消息在 codec 层直接失配。frame 的 modal dismiss 与 host 的 dismissibility
状态使用相同 identity 走已验证 parent/frame window 通道。宿主主题在 iframe 首绘前经
白名单 `theme=light|dark` 查询参数传入，连接闭环后再以相同 attempt identity 的 `theme`
消息通过 `MessagePort` 同步运行时变化；capture、prepare、apply 与 transferable bytes
也只走该 attempt 的 `MessagePort`。每次安全重试创建新的 attempt、
channel/session 与 `MessageChannel`；rebaseline 前 shape、flat 输入、未知未来 Envelope、缺少
capability、解码失败、`messageerror` 或连接/接纳 deadline 未闭环均失败关闭，只暴露固定的
`controller-incompatible` 结果或 host 恢复卡，不携带消息 payload 或 decoder/宿主异常文本。

Workshop authoring、submission、`.dymod`、ReleaseDocument 与 Tavern apply plan 在发布前曾
原子收敛为一个当前契约；这些发布时形状现在是 shipped baseline。普通 Worldbook 与 Character
共享实体结构；source image 只在编译
边界把 package `assetId` 解析为 canonical URL，此后的当前边界直接传递上游
`images.schema.json` 的 `{ url, theme, tags, comment? }`。当前 reader 不补回从未发布的
portrait/variant、图片 `assetId`、`imageAssets` 或旧 ReleaseDocument；未来破坏性变化必须为
已发布的当前形状提供兼容 reader 或显式迁移。

Tavern session、Installation Ledger、Registry/CardManifest/ReleaseDocument、
publication/moderation/authoring 与 consumer projection 的发布时 v1 均已冻结为各自 shipped
baseline。它们不再共享一个可任意重基线的 first-release closure；后续必须分别按实际 storage、
reference、consumer 与 Workshop/Scripts 部署生命周期确定兼容窗口。Local Preview/Resolver 页面内
Worker 协议同样以已发布 v1 为 reader floor；内容哈希或同一 build 本身不能排除旧页面、缓存与 Worker
混用。只有 deployment artifact 在第 3 节登记的完整本地生成、引用和 reader 闭包成立时继续
current-only，且不能由这项例外反推其它 Workshop v1。Scripts release manifest、第三方格式、业务
SemVer、密钥/签名/normalizer revision 与 Wiki/Auth 继续保持各自独立 lineage。

当前 Catalog Search Index 由
[`catalog-search-provider-spec.md`](./catalog-search-provider-spec.md) 与
[`2026-07-29-shared-catalog-search-provider.md`](../decisions/2026-07-29-shared-catalog-search-provider.md)
定义。Gallery、Lore 与 Fortune 搜索统一使用 `@daoyuan/catalog/search` 拥有的版本化
文档/索引 contract，以
带领域前缀的 canonical key 形成跨 scope identity，并让预构建 Orama 与 substring fallback
消费同一份已验证投影。每个 Catalog 版本使用一份统一 manifest，并按
`characters | lore | fortunes` 生成三份同格式 scope 索引；三者拥有独立内容
identity、缓存与闭包验证，不生成第四份聚合 snapshot。每个 scope 使用
`xxx.orama.json` 主 snapshot 与按需 `xxx.legacy.json` substring fallback 文档，
manifest 以共同的文档集合 identity 和各自的 hash 将两者原子绑定；`legacy`
不表示接受历史 schema。七个公开 URL 使用同一个 deployment-local
`searchRevision`，各 payload 仍验证自身 hash。manifest、artifact、route
与消费者同部署原子切换；Gallery/Lore 旧搜索 lineage 可在该部署删除，不跨
Production deployment 兼容。Fortune descriptions lineage 因详情展示继续保留，
只退出搜索职责。`CatalogSearchManifest` 使用 current-only Envelope v1，三个 scope 共用的
`CatalogSearchDocuments` 使用 current-only Envelope v2；两者不读取历史版本。Orama
artifact 保持第三方原生 persistence JSON，不外套项目 Envelope，其
engine/persistence version、fingerprint、hash、decoded-body 硬上限与恢复后 key
闭包由 manifest 共同约束。六份 payload 不保存由自身 hash 参与计算的
`searchRevision`；reader
从 manifest 重建 descriptor 验证 revision，再从 legacy Envelope 或 Orama 公开
hits 复验文档闭包。Catalog Data 另生成 client-safe 的
`sourceVersion → searchRevision` deployment metadata，由 Wiki 客户端随页面与
route 原子发布，不加入 RSC wire，也不提供 latest discovery。未知未来项目 schema
或不匹配的第三方 persistence 均失败关闭。

Workshop Registry Search 只复用 `@daoyuan/search` 的泛型 provider runtime，不
依赖 `@daoyuan/catalog`，也不加入 Catalog Search Index schema 或 manifest。
Workshop 只用 `SubstringSearchProvider` 包装现有 pinned Registry Index 查询，不
生成 Orama、搜索 artifact、`searchRevision` 或新的 schema lineage，也不修改
RegistrySnapshot wire/publication。命中仍须属于同一 pinned Index 的当前可发现
集合，并继续执行 withdrawn/yanked 与 locator 资格规则。

Wiki Agent 知识查询保留 `/api/v1/catalog/agent/search` 的 Envelope v1 与截取响应，
供已发布的 Wiki / Workshop 客户端继续使用。分页通过 V2 路径与 Envelope v2 独立交付，
两个入口复用同一搜索 owner。V2 reader 不将 V1 结果迁移为完整分页，因为旧响应没有总数或
后续页信息；连接到不支持 V2 的服务时失败，不将其视为检索完成。
分页 continuation 使用 URL-safe Base64 包装的 Envelope v1，从 unknown 解码并绑定
查询、scope、version、limit、offset、既有资料身份与实际 provider，不作为权限凭据，
不写入持久化存储。损坏、未知版本或跨查询 continuation 拒绝；资料或 provider 变化返回
`STALE_RESOURCE`，调用者重新开始查询。后续格式演进须保留 V1 HTTP 的已发布读取路径，
分页与 continuation 各自登记新版本，不能改写同一版本的既有语义。

Auth 普通 OAuth-start 与 popup result 存在混合生命周期：已打开或缓存的 Wiki/Workshop 页面、在途
OAuth callback、结果通知及 sessionStorage redirect 记录可以跨部署到达新 reader；Wiki、Workshop
和 Scripts 也独立交付。2026-09-09 的原生 POST 修复只为现有 v1 request 增加表单 HTTP 表示，
保留旧 JSON POST 的 `201` response，不升级或重用 schema 语义。服务端先支持表单，再更新浏览器
writer；旧服务端不能处理表单时失败关闭，客户端不退回公开 GET 或另起授权协议。

Popup result 的同版本可选 requestId 从已验证 state 复制；旧 v2 reader 会安全剥离它，新 reader
允许字段缺失并保留原历史 decoder。窗口尚未绑定时必须同时匹配精确 origin、surface、当前随机
requestId 与真实其他 Window source；无 ID 的 legacy popup 结果仍要求已绑定的精确 source。
BroadcastChannel 保留原外层 ID，关联成功不替代 grant 和最终 session 验证。现有 redirect storage
reader 不改变。这次没有旧页面、callback 或存储记录已不可达的清理证明，因此不删除其 reader；
后续删除必须先按第 2.2 节登记保留期、清理/迁移与部署顺序证据。

Auth host/frame bridge 另有独立发布生命周期：Scripts CDN host、已打开或缓存的 Wiki/Workshop
iframe 可跨版本互通，不能借外部登录 attempt 的五分钟 TTL 将 bridge 消息归类为 current-only。
已发布 `external-auth-capability`、`open-external-auth` Envelope v2 与恢复导航 Envelope v1
保持原形状、writer 和 reader；当前固定旧字节继续可解码，未取得清理/退出窗口证据前不得删除。

2026-09-26 新增独立消息类型 `request-external-auth-capability`，沿用 Envelope v2，data 只有
`source: 'daoyuan-auth-frame'` 与该 type，不携带 bridgeId、凭据或 URL。frame 安装 listener
后向真实 parent 请求一次，host 从 `unknown` 解码并验证精确 frame window 与 app origin，重发同一
bridge 的既有 capability；不更改旧 schema、不增加 ACK、retry 或持久状态。原 ready 公告保留，
旧 host 忽略新消息，旧 frame 仍消费原公告；新 frame 错过旧 host 全部公告时不保证恢复，延迟
订阅恢复需要更新 host。未知 request 版本失败关闭，不把其它消息解释为该请求。

统一设置入口与普通 iframe consumer 选路只改变共享 client 编排。短期 external/DPoP attempt
沿用既有过期和重新创建规则；其 HTTP/Redis/OAuth 绑定、Cookie grant、DPoP grant/token、
IndexedDB state 和所有现有 reader/encoder 版本均不改变，也不以 consumer 成功构造 Cookie
session 或 Workshop actor。协议与存储迁移窗口仍按各自 lineage 判断，不能由本次 UI 统一推导。

## 3. 当前边界登记

Workshop 行直接登记当前 writer 版本与 reader 版本集合。“当前无 pre-v1”只表示没有义务补读从未
发布的开发形状，不表示已发布 v1 是 current-only，也不授权原地改变 v1。下一次破坏性演进必须把
这里登记的 shipped v1 纳入 reader/migration，除非先按第 2.2 节证明该具体 lineage 的旧 bytes
已经不可达。只有某行同时记录完整 byte/reference closure、原子切换与安全再生成证明时，才使用
`current-only`；对应 codec 与测试完成演进后，应同步更新准确的 writer 与 reader 版本集合。

| 边界 | 当前写入 | Reader 兼容范围 | 格式事实源 |
| :--- | :--- | :--- | :--- |
| Wiki Agent 知识查询 | V1 路径 Envelope v1；V2 分页路径 Envelope v2 | V1 路径及 decoder 保留；V2 只接受 v2，不将截取的 v1 响应当作完整分页 | `packages/catalog/src/agent-knowledge/contracts.ts` |
| Wiki Agent 分页 continuation | Envelope v1 的 URL-safe Base64 | 当前 v1；损坏、未知版本、查询不匹配时拒绝，资源或 provider 变化时重新查询 | `packages/catalog/src/agent-knowledge/search-cursor.ts` |
| Applause HTTP、Runtime Cache | Envelope v3 | flat v1、Envelope v2 | `@daoyuan/catalog/applause/protocol` |
| Auth browser session response、`session-changed` 消息 | Envelope v2 | v1 / 无版本 legacy | `@daoyuan/auth/contracts` |
| Auth session JWE claims | current-only Envelope v3，包含精确当前 `legalVersion` | v1/v2 与未知未来版本失败关闭；旧会话无当前协议与声明确认记录，必须重新登录 | `@daoyuan/auth/session/server` |
| Auth OAuth state | current-only Envelope v5，包含精确当前 `legalVersion` | v1-v4、无版本 legacy 与未知未来版本失败关闭；旧 state 必须重新发起登录 | `apps/wiki/src/modules/auth/discord-oauth/server` |
| Auth 普通 Discord start request/response | Envelope v1；原生 urlencoded 表单的唯一 `request` 值沿用当前 codec，popup 表单要求 requestId；有效表单写 state Cookie 并返回 `303` | 保留 shipped JSON POST 的 v1 request / `201` response；没有已发布 pre-v1 reader。普通 GET、flat、缺失/旧版 consent 和未知版本拒绝 | `@daoyuan/auth/contracts` / `apps/wiki/src/app/api/auth/discord/start` |
| Auth popup result / result channel | Envelope v2；result 新增可选 requestId，来自已验证 OAuth state；channel 既有外层 requestId 保持不变 | 保留无 requestId 的 shipped v2、既有无版本 popup legacy 和 v1 channel；旧 v2 reader 剥离新增字段，新 reader 按来源绑定规则使用可选 ID，未知未来版本拒绝 | `@daoyuan/auth/contracts` / `apps/wiki/src/modules/auth/discord-oauth/server/callback-response.ts` |
| Auth HTTP error 与其余浏览器消息 | Envelope v2 | v1 / 无版本 legacy | `@daoyuan/auth/contracts` / `apps/wiki/src/modules/auth` |
| Auth embed Cookie 往返 probe | Envelope v1 | 首版无历史版本 | `@daoyuan/auth/contracts` / `discord-auth-spec.md` |
| Auth external embed bridge capability/open | 已发布 Envelope v2 形状保持不变 | 保留 shipped v2 reader；无已发布 pre-v2，flat/未知版本拒绝。独立 Scripts host、缓存 frame 与旧页面仍可提供 v2，attempt TTL 不构成删除依据 | `@daoyuan/auth/contracts` / `apps/scripts/src/platform/embedded` |
| Auth external embed capability request | 新增独立消息 `request-external-auth-capability`，首次使用 Envelope v2 | 只读该消息 v2，未知版本拒绝；旧 host 安全忽略，保留原 unsolicited capability 公告；延迟发现须更新 host | `@daoyuan/auth/contracts` / `@daoyuan/auth/browser` / `apps/scripts/src/platform/embedded` |
| Auth external embed attempt/result 与 Redis attempt | current-only Envelope v2，attempt 创建与 Redis state 包含精确当前 `legalVersion`；本次格式不变 | 维持原 v2 reader，v1、flat 与未知未来版本失败关闭；5 分钟 attempt 重新创建；此范围不包含 host/frame bridge 消息 | `@daoyuan/auth/contracts` / `apps/wiki/src/modules/auth/external-embed` |
| Auth DPoP consumer attempt/result（HTTP、Redis、OAuth state 绑定） | current-only Envelope v2，绑定精确当前 `legalVersion` | v1、flat 与未知未来版本失败关闭；旧 attempt 重新创建 | `@daoyuan/auth/contracts` / `apps/wiki/src/modules/auth/dpop-consumer` |
| Auth DPoP grant / access-token JWT claims | current-only payload `schemaVersion: 2`、v2 HKDF key lineage，包含精确当前 `legalVersion` | v1、缺失/旧版协议与声明版本与未知未来版本失败关闭；客户端走 `reauth-required` | `@daoyuan/auth/server/dpop-consumer` |
| Auth DPoP IndexedDB active state | current-only schema v2；credential grant metadata 包含精确当前 `legalVersion` | v1、损坏与未知未来值改写为新的匿名 v2 generation；不读取旧 credential | `@daoyuan/auth/browser` |
| Redis account/source/global limiter | Envelope v2 | tuple / positional v1、legacy fields | `apps/wiki/src/modules/catalog/applause/server/redis` |
| Redis Lua command/result ABI | Envelope v1 | positional legacy result | `redis/scripts/script-protocol.ts` |
| 浏览器 quota / preferences / modal history 与 marker | Envelope v4 / portrait v3、image v1、其余 v1 / v2、scalar Envelope v1 | v2-v3 / portrait v1-v2 与 raw scalar、image 无历史版本、其余 raw scalar-array / raw-flat-v1 | 各模块共置 codec |
| Share payload / migration code | Envelope v2 | flat v1 | `sharing/server` / `preferences/migration` |
| Applause iframe / modal iframe `postMessage` | Envelope v3 / v2 | flat v2 / flat v1 | `@daoyuan/catalog/applause/protocol` / `@daoyuan/catalog/embed/protocol/messages` |
| Workshop Tavern iframe / controller session `postMessage` | frame command/apply-plan 写 Envelope v1；host 与 snapshot 写 Envelope v5，沿用 data v3 字段并提高观察容量至64 MiB/16384条；v3 受管世界书 `managed` 身份、行为投影、source CAS、target readback 与 terminal ACK 保持 | host 读 v1/v2/v3/v4/v5；snapshot 读 raw v1 和 Envelope v2/v3/v4/v5，历史值不伪造缺失诊断证据；未知版本失败关闭。先部署 Workshop reader，再发布 Scripts；旧页面/Worker 需刷新，回滚必须保留已发新版本及 ledger v2 reader | `@daoyuan/catalog/embed/protocol/workshop-tavern` |
| Workshop Tavern parent runtime live capability | frozen lifecycle ABI v1；owner、不可变 registration 与 getState；含方法/引用，不是 JSON Envelope | 识别三种 historical API shape 并要求整页恢复；仅复用同 release/channel/origin 及可选本地 buildId 的 active 当前 runtime；disposing、孤立 bridge 与不确定 load 阻断新 writer | `apps/scripts/src/modules/workshop/tavern/runtime/contracts.ts` / `runtime/host.ts` / `entrypoint/bootstrap.ts` |
| Workshop Tavern package Installation Ledger / CardComponent selection sidecar | package ledger 写 Envelope v2，data 精确库存不变；独立 component selection 仍写 v1 | ledger 读 v1/v2，下一次 apply 原位迁移；selection 读 v1，缺键 bootstrap、空值有效；同版本分类更新按组件 ID／coreVersion 与实际开关归一化旧选择，不比较 manifest hash，成功 apply 才写回；已知 v1 仅 hash 损坏时在持久边界恢复为全零 hash 的旧格式占位，合法历史字段与 wire 不变；其它身份／事务损坏与未知版本失败关闭，旧 Scripts 拒绝 ledger v2 | `apps/scripts/src/modules/workshop/tavern/domain/durable-state.ts` |
| Workshop Tavern 世界书/人物条目身份 extra | `daoyuanWorkshopEntry` Envelope v1，名称只展示包名、版本和真实条目名 | 新 lineage 只读 v1；缺键读取 shipped 五段名称，已存在的坏 metadata 不可 fallback；校验 ledger、完整 hash、kind 和唯一库存 | `apps/scripts/src/modules/workshop/tavern/domain/managed-worldbook-entry.ts` |
| Dataset index | Envelope v3 | current-only；旧版与未知未来版本失败关闭 | `@daoyuan/catalog-data/artifacts` |
| Character artifact | Envelope v5，仅 canonical ordered `images` | current-only；v1-v4 与未知未来版本失败关闭 | `@daoyuan/catalog-data/artifacts` |
| Catalog Image Manifest | schema v6，usage 为 `version + name + index`，实体类型仅在同步/构建内存中保留 | current-only；v1-v5 与未知未来版本失败关闭 | `packages/catalog-data/src/images/sync-r2-images.ts` |
| 第三方 ImageIndex | strict schema v2（非 Envelope） | 仅当前上游格式；未知版本失败关闭 | `@daoyuan/catalog/images` |
| Lore detail / index artifact | Envelope v3 / v2；detail 包含完整受管 `images`，index 不含图片 | current-only；旧版与未知未来版本失败关闭 | `@daoyuan/catalog-data/artifacts` |
| Fortune artifact | Envelope v2 | current-only；旧版与未知未来版本失败关闭 | `@daoyuan/catalog-data/artifacts` |
| Changelog artifact | Envelope v3 | current-only；旧版与未知未来版本失败关闭 | `@daoyuan/catalog-data/artifacts` |
| Wiki vinext patch capability manifest | Envelope v2 | 首版无历史版本；未知未来版本或缺失能力失败关闭 | `apps/wiki/tooling/platform/verify-vinext-patches.ts` / `patches/vinext@1.0.0-beta.5.patch` |
| Wiki Fortune 描述 HTTP | Envelope v1 | 首版无历史版本；未知未来版本失败关闭 | `apps/wiki/src/modules/catalog/client-data/domain` |
| Unified Catalog Search manifest / documents | Envelope v1 / Envelope v2 | deployment-local current-only；旧版与未知未来版本失败关闭 | `@daoyuan/catalog/search` |
| Shared ModalAsset / Wiki Modal Links asset | ModalAsset Envelope v4，`wiki \| workshop` branch（workshop branch 图片携带可选成对宽高，由已验签 ReleaseDocument asset 回填）；Links Envelope v2 | Wiki v4 bytes 是 content-addressed current-only 完整重建，v3/future/cross-branch 失败关闭；Workshop v4 另用于受保护的词条预览 HTTP，独立客户端生命周期要求保留 v4 reader | `@daoyuan/catalog/modal/asset` / `apps/wiki/src/modules/catalog/client-data/domain` |
| Term index / term summaries | Envelope v3 / v2 | flat v1-v2 / flat v1 | `@daoyuan/catalog/terms/index` / `@daoyuan/catalog-data/term-summaries` |
| Script release manifest / public applause registry | Envelope v5 / Envelope v2 | flat v1、Envelope v2-v4 / flat v1 | 各自公开 codec |
| Workshop `.dymod` manifest | 新批准计划的编译／签名只写 strict signed root v2；历史冻结执行遵循下述重放规则。payload 内联 `openingPresets` 与精确 `openingPresetOrder`；运行条目与预设合计至少一项，纯预设可无依赖／运行文件 | Workshop 与共享安装 verifier 读 v1/v2；先按原 strict schema、canonical bytes、protected message 验签及验文件闭包。已验证 Manifest 保留原 v1/v2 wire，不改写历史签名；未知未来版本失败关闭 | `workshop-dymod-format.md` / `dymod/domain/codec.ts` / `@daoyuan/catalog/embed/protocol/workshop-dymod/contracts` |
| Workshop Authoring Draft persistence | Draft Envelope v2，新增独立预设集合与顺序；新写入及物化输出只发 v2 | 完整物化读 v1/v2，先验证原始 base canonical hash／长度，再把 v1 归一化为空集合／顺序。旧 Neon rows 与旧 immutable base 仍可达，未知未来版本失败关闭；只读 UI 投影遵循下列独立读取边界 | `content/domain/draft.ts` / `content/server/draft-storage.ts` |
| Workshop Authoring Draft owning slices | 新 slice 写 Envelope v2；`opening_presets` owning slice 同时保存集合与顺序，原 `ordering` slice 仍只拥有运行顺序 | 读 v1/v2，先验各 slice hash／长度；v1 不允许 `opening_presets` 地址。全 v1 base/slices 按历史 v1 aggregate bytes 核对物化 identity，任何 v2 slice 切换 aggregate identity 到 v2；完整 Draft 最后再校验 | `content/domain/draft-slices.ts` / `content/server/draft-slice-storage.ts` |
| Workshop authoring 只读 UI 投影 | 不写新的持久格式或 HTTP shape；在只读事务中直接投影 Dashboard、shell 和目标分区 | 显式识别 base/slice v1/v2，历史 v1 预设归一化为空，未知版本拒绝；目标字段经 Zod、相关完整 slice 验 hash/bytes/revision、tombstone 不回落 base。列表只读身份/名称/顺序/长度，不验证未读取正文的 hash；不重算完整 base/aggregate hash。依赖已验证 writer 与 base/frozen 不可变约束；完整物化、验证、提交、diff、审核正文和 artifact 执行保留全量校验 | `content/server/draft-read-projection.ts` / [性能边界与测量](../compose/spec/workshop-hot-path-performance.md#dashboard-and-section-selective-reads) |
| Workshop ValidationExecutionReport UI metadata | producer/storage 仍是已验证 writer 写入的终态不可变 ValidationRun V1；SQL 只生成请求内 identity/summary/failure 投影，不存储另一份 Report、不改变 HTTP shape | 从 unknown 复用 V1 owning field schemas，识别原 source schemaVersion，未知版本拒绝；核对 run/snapshot/Submission lineage、relational counts、gate 与 failure。普通 shell/release 不读 findings、不重算完整 reportHash，也不声称验证 findings↔summary 全文；hash 仅作为 lineage。canSubmit 是界面状态，findings、提交/重放、审核、发布、execution 继续 full raw hash 与全文 Schema | `validation/server/canonical.ts` / `authoring/server/editor-query.ts` / [读取边界](../compose/spec/workshop-hot-path-performance.md#dashboard-and-section-selective-reads) |
| Workshop ValidationSnapshot | 写 Envelope v2，冻结 Draft Envelope v2；trusted catalog 等未变化内层仍为各自 v1 | 读 v1/v2，验证原始 snapshot identity 后由 Draft codec 将内嵌 v1 归一化为 v2；数据库中的验证快照和恢复任务继续保留历史 hash／lineage | `validation/domain/contracts.ts` / `validation/server/canonical.ts` |
| Workshop SubmissionContent | 写 Envelope v2，冻结独立预设集合／顺序，支持纯预设 submission | 读 v1/v2；v1 经原 schema 验证后补空预设。Submission、Validation candidate、审核和已发布快照可独立保留 v1，读取不覆盖 immutable content/hash | `validation/domain/submission-content.ts` / `validation/server/canonical.ts` |
| Workshop PackageReleaseAuthoringSnapshot | 写 Envelope v2，内嵌 SubmissionContent Envelope v2 | 读 v1/v2；v1 content 通过 SubmissionContent codec 归一化到 v2。Publication、后续验证和 release diff 读取历史冻结快照，原存储 identity 保留 | `validation/domain/published-authoring-snapshot.ts` / `publication/domain/release-authoring-snapshot.ts` |
| Workshop PublicationBuildPlan / content compiler profile | 新计划写 Envelope v2，批准时选择 `workshop-dymod-content-v2` profile v2；ZIP profile 仍为 v1 | 读 Plan v1/v2，保留原 profile 与 hash-verified envelope；历史 profile v1 曾产生 Manifest v1/v2，执行时按下述冻结证据确定版本，禁止原地改变 selector 或猜测重试 | `publication/domain/build-plan.ts` / `dymod/domain/content-compiler-profile.ts` |
| Workshop PublicationBuild | 新外层写 Envelope v3，允许嵌入原 Plan v1/v2；新计划签 Manifest v2，已封存重建保留原签名 | 读 Build v1/v2/v3；原 build、内嵌 plan 与 signed Manifest hash／长度先验证。当前内存模型保留原 Manifest v1/v2，不改写已封存 identity；inventory 保持原版本 | `publication/domain/build.ts` / `publication/server/canonical.ts` |
| Workshop PackageRelease | 新外层写 Envelope v3，记录冻结 build、authoring snapshot、relations 与 runtime entries | 读 v1/v2/v3；外层归一化不重写内嵌 Build v1/v2/v3 或 AuthoringSnapshot v1/v2。比较 Manifest 与内容时显式把历史预设视为空，保留历史 artifact／source lineage | `publication/domain/release.ts` / `publication/server/release-projector.ts` |
| Workshop Submission 审核队列摘要 | Envelope v1；新 submission 与当前 writer 只写当前版本 | projection 引入前的 submission 只在显式数据库 backfill 中执行一次 `NULL -> deterministic v1` 初始物化，来源 content/hash/lineage 不改写；后续历史版本必须由 codec 读取，未知未来版本失败关闭 | `apps/workshop/src/modules/validation/domain/submission-content.ts` |
| Workshop CardManifest 管理响应 | shipped Envelope v1（data 为 view v1）；当前 writer 只发 v1 | reader 支持 v1；当前无已发布 pre-v1，未知未来版本失败关闭 | `apps/workshop/src/modules/administration/domain/contracts.ts` |
| Workshop signed RegistrySnapshot descriptor | shipped strict signed v1；当前 writer 只发 v1；raw canonical decoder、低层签名 primitive 与 freshness boundary 保持不变，descriptor/protected-message shape 由共享 protocol 唯一拥有，Workshop 只组合 build trust root 与 publication/acceptance | reader 支持 v1；当前无已发布 pre-v1；未来版本先按 v1 验签和验证 identity 再归一化 | `workshop-registry-wire-v1.md` / `@daoyuan/catalog/embed/protocol/workshop-registry-authority` / `registry/domain/snapshot-descriptor.ts` |
| Workshop Registry Index | 新 composition 写 strict canonical v4，内联 CardManifest 与 package/release 字段采用无损紧凑投影；descriptor-only renewal 原样复用已验证历史 Index | 读 v1–v4；先验证原始 canonical identity，再恢复既有完整领域模型；v1 的 openingDirectory 仍为 null。冻结计划按原 hash/length 恢复，descriptor/history、旧页面及独立 Scripts release 可达期间保留历史 reader；先发布 Scripts reader 再切换 Workshop writer | [Index v4 规范](./workshop-registry-index-v4.md) / `registry/domain/snapshot-index.ts` / `registry/server/publication/index-composer.ts` |
| Workshop OpeningDirectory / 受保护目录 HTTP | 新 Envelope v1，canonical UTF-8 最多 8 MiB；Registry publication 写 hash 路径 `workshop-static/registry/v1/opening-directories/<sha256>.json`，Index v2 绑定 pathname/hash/length；GET API 返回同一 canonical bytes | 只读首版 v1，未知版本拒绝；不可变对象、Index history、Workshop 与创建器独立发布使它不是 current-only。服务端每次读取重新验 descriptor 有效期并验目录 identity／来源闭包；v1 Index 的 `null` locator 返回 `incompatible` | `@daoyuan/catalog/opening/directory` / `registry/domain/opening-directory.ts` / `registry/server/materialized-opening-directory.ts` |
| Workshop OpeningDirectory 桥／HTTP error | 两条新 lineage 均写 Envelope v1；桥仅 `ready / load / result / error`，load/result/error 带 nonce/requestId；HTTP error 只携带有限 code | 当前只读 v1，未知版本／无效响应不进入草稿；桥检查精确 origin/source 和请求关联，错误或超时失败关闭。旧创建器 Regex、已缓存 iframe 与 Workshop 可混用，未来升级须保留仍可达 v1 reader | `@daoyuan/catalog/opening/bridge` / `registry/ui/client/opening-directory-bridge.ts` / `apps/scripts/src/modules/character-creator/directory/client.ts` |
| Workshop Registry metadata Queue wake-up | shipped Envelope v1；当前 writer 只发 v1；消息只携带 request correlation 或 reconciliation/continuation kind，持久 FIFO 与失败状态仍由 Registry ledger 拥有 | reader 支持 v1；当前无已发布 pre-v1，未知未来版本失败关闭；后续版本须覆盖 Queue 中仍可投递的 v1 | `apps/workshop/src/modules/registry/domain/metadata-queue-message.ts` |
| Workshop ReleaseDocument | 新签 v2 build 投影 strict canonical v2，新增内联预设与顺序；重放已签 v1 build 时按原 v1 投影保留不可变 document identity | Workshop 与共享安装 reader 读 v1/v2；先验 raw length/hash，v1 补空预设／顺序后再做 Index release cross-check。Index/history、下载材料与独立安装客户端仍可引用 v1，未知未来版本失败关闭 | `registry/domain/release-document.ts` / `registry/server/publication/release-document-projector.ts` / `@daoyuan/catalog/embed/protocol/workshop-dymod/contracts` |
| Workshop CardManifest | shipped strict v1；当前 writer 只发 v1；精确 coreVersion 独立于 Wiki 系列最新输入，source.catalogVersion 仍是系列注记 | reader 支持 v1；保留各历史精确版本与哈希；5.4.0/5.4.2 同属 v54，归属由 Manifest 登记校验；旧 reader 可拒绝其未知的新精确版本 | `@daoyuan/catalog-data/workshop-card-manifests` / `registry/domain/snapshot-index.ts` |
| Workshop RegistrySnapshotPublicationSource | 新冻结 mutation 写 Envelope v2，release/package 分支携带 Index v2 计数；仅 ID 的 mutation 仍保留原 data 形状 | 读 v1/v2；先验数据库原 source hash，再给历史 release／restored package 计数补 `openingPresets: 0`。发布重试与封存前复核比较归一化后的冻结事实；FIFO ledger、失败重放和 reconciliation 保留原 `sourceEnvelope`／`sourceHash`，不覆盖其 frozen bytes | `registry/domain/snapshot-publication.ts` / `registry/server/publication/drizzle-persistence-requests.ts` / `registry/server/publication/service.ts` |
| Workshop Registry exact release / package detail / release entries HTTP | 三条响应 lineage 写 Envelope v2；detail 提供预设计数与零依赖合法性，entries 允许纯预设包的空运行库存 | 读 v1/v2；v1 仍按原非空运行内容／正依赖约束验证，detail 读后补 `openingPresets: 0`，entries 保留历史成员。旧响应、缓存页面、外部消费者与滚动部署仍可到达新 reader；未知未来版本失败关闭 | `registry/domain/contracts.ts` |
| Workshop 其余 Registry HTTP / consumer page projections | package list、release history、release relations、README/assets、directory page、publisher page 等继续写各自 shipped Envelope v1 | reader 支持各自 v1；本次演进不改变未受影响的外层版本，后续须覆盖缓存页面、滚动部署与外部消费者 | `registry/domain/contracts.ts` / `registry/domain/public-index-query.ts` |
| Workshop 浏览器内 ReleaseDocument 展示投影 | 现有 v1 codec 保留；overview 可附带有序预设摘要，entry-detail 可返回 opening-preset 展示分支 | `consumer-release-content-session` 在页面内校验并缓存当前精确版本的 RD，再调用同一构建内的 presentation/UI；这些结果不写 HTTP、Worker 消息、RSC、持久缓存或 storage。旧页面保留自己的动态模块引用，不读取新版内存对象。RD 本身仍按已发布 v1/v2 reader 验证并归一化；旧无预设文档展示空集合，既有展示分支继续可读。两类条目 ID 可重合，预设详情通过显式 collection 区分 | `registry/client/consumer-release-content-session.ts` / `registry/domain/release-document-presentation.ts` |
| Workshop authoring / moderation transports | authoring dashboard、package availability command、moderation HTTP、moderation audit、package governance 均为 shipped Envelope v1；当前 writer 只发 v1 | reader 支持 v1；当前无已发布 pre-v1；后续版本须覆盖 HTTP、持久 audit/数据库与滚动部署 | `app/workshop/api/_lib/authoring-http.ts` / `moderation/domain` |
| Workshop authoring opening-presets HTTP | 新 GET 和保存结果沿 authoring Envelope v1；独立 PUT body/command 只写／读 Envelope v2，携带完整预设集合／顺序与 `expectedRevision` | 既有 section v1 mutation 在服务端 current Draft 上合并并保留预设；新 PUT 拒绝 v1，不借未知字段剥离覆盖完整 Draft；并发通过 revision/CAS 报 `DRAFT_REVISION_CONFLICT`。新端点与旧编辑页有混合生命周期 | `authoring/domain/section-mutations.ts` / `authoring/domain/editor-read-model.ts` / `app/workshop/api/_lib/authoring-section-read-handlers.ts` |
| Workshop Review detail / section HTTP | 两条响应 lineage 写 Envelope v2；detail summary 新增 `openingPresetCount`，section 新增预设列表／单项 | 读 v1/v2；detail v1 补预设计数 0，section v1 保留原分支。旧审核页、HTTP 响应与滚动部署仍可带来 v1；未知未来版本失败关闭 | `review/domain/transport.ts` / `review/ui/data/client.ts` |
| Workshop 其余 review / validation / publication contracts | 未嵌入本次新增内容的合同保持 shipped v1：WorkItem 仍为 `draft \| awaiting_review \| rejected \| approved \| published`，review mutation 仍是 `approve \| reject`，ValidationExecutionReport 仍为 v1，以 `rulesetVersion` 标识规则集 | 读各自 shipped v1；上列已单独登记的内容／快照／build／release／transport 不适用此行。后续演进仍须覆盖 HTTP、Workflow、PostgreSQL 和旧 UI，不补回未发布 pre-v1 | `review/domain` / `validation/domain` / `publication/domain` |
| Workshop assets / 其余 publication persistence | image protocol 为 shipped v1：3 分钟 same-origin bounded source admission、无 Raw/grant/callback、plan-owned exact canonical allocation 与短期 ready owner；Dymod archive verification context、Workflow failure input、cleanup batch/item 仍写 v1；publication build plan 按上列独立版本读取；Registry publish step output 与 failure-record result 写 v2 | Registry publish/failure-record 读 shipped v1 并归一化为 v2 以恢复旧 Workflow；其余读各自 shipped v1。PublicationBuild／PackageRelease 按上列独立版本读取；不补回未发布的旧 5h/24h/2h shape | `assets/domain/contracts.ts` / `dymod/server/archive-closure.ts` / `publication/domain` |
| 开局单项／集合导出文件与旧预设输入 | `OpeningPreset`、`OpeningPresetCollection` 两条新 Envelope v1；导出只含可共享配置，不含聊天身份、抽取证明、pending 或宿主状态 | 当前 Envelope 只读 v1；独立 importer 只读原版无版本单项／数组／保存集合及 `daoyuanCharacterPresets` 键，未知或损坏 Envelope 不 fallback。旧键不改写；用户文件与旧 Regex 长期独立存活，未来需保留仍可达 reader | `@daoyuan/catalog/opening/contracts` / `apps/scripts/src/modules/character-creator/persistence/legacy-presets.ts` |
| Tavern 开局聊天草稿／pending | 当前开发 writer 输出 Envelope v3，同一 localStorage 键 `daoyuan.opening.draft.v1:<encoded avatar>:<encoded chatId>`。pending 冻结 settingEntries 和已验证的 mvu 结果，baseline 保留原消息与源书名 | 读 v1/v2/v3；历史 pending 的 mvu 归一化为 null，保留原版初始化语义；新 pending 冻结增量结果。读取不主动写回，新保存只写 v3。历史浏览器草稿无过期证明，保留 reader | `apps/scripts/src/modules/character-creator/persistence/contracts.ts` / `chat-draft.ts` |
| Tavern 历史开局条目所有权 | shipped entry.extra.daoyuanOpening Envelope v1 含 attemptId、avatar、chatId、retainedHash、settingHash；不再生成 | 保留只读识别以恢复旧 pending，不按 hash 锁定用户正文或删除条目。历史世界书仍可到达新 reader，无清理证明 | `apps/scripts/src/modules/character-creator/persistence/contracts.ts` / `host/character-creator-host.ts` |
| Tavern 开局世界书写入凭据 | 新独立 lineage：book.extra.daoyuanOpening Envelope v1，仅含 attemptId、avatar、chatId，随新条目一起保存 | 根凭据只证明已完成首次写入，与可编辑条目和旧 entry ownership 分离。当前读 v1；用户世界书与旧 Regex 独立存活，未来需保留可达 reader | `apps/scripts/src/modules/character-creator/persistence/contracts.ts` / `host/character-creator-host.ts` |
| Tavern 开局完成标记 | 初始消息 `extra.daoyuanOpening` 写另一条 Envelope v1：attemptId、worldbookName；与首轮文本及 MVU 一同保存 | 当前 v1；新提交通过服务端完整读回确认，恢复时读取同 attempt／worldbook 完成标记以避免再次初始化；未知／损坏标记不当作本次成功或空白聊天。消息、pending 和旧 Regex 版本窗口均需纳入未来迁移 | `apps/scripts/src/modules/character-creator/persistence/contracts.ts` / `host/character-creator-host.ts` |
| Workshop deployment artifact manifest | current-only Envelope v1，携带 provider、target 与 build configuration SHA-256 | build 在隔离 `dist`/`.vercel` 目录生成完整文件，deploy 只读取同次 provider/target/fingerprint，失配即拒绝；文件不发布、不进入 runtime/reference closure，下一次 build 安全重建，因此旧无指纹 shape 与未知未来版本失败关闭 | `apps/workshop/tooling/deployment/contracts.ts` |
| Workshop private artifact 下载能力响应 | 目标 Envelope v1（Cloudflare 线已实施） | 首版无历史版本；未知未来版本失败关闭 | `workshop-v2-patch-1-private-artifact-delivery.md` / 目标 `registry/domain` capability response codec |
| Workshop V1 本地角色卡输入 | 不写入；已实现本地有界 JSON 解码、Zod 投影、严格 marker/Index 身份识别与 descriptor-bound ReleaseDocument 闭包（非 Envelope） | 当前第三方 SillyTavern 结构 | `workshop-local-configuration-preview.md` / `local-preview/domain/*` |
| Workshop dependency Resolver request / response | shipped baseline Envelope v1；请求直接携带精确 canonical `coreVersion`，以及 Package 安装根、组件激活/替换偏好、package candidate/pin/exclusion，响应只含选中闭包与 load order | 当前不读取未发布的 pre-v1；后续版本须按页面/Worker mixed lifecycle 保留 v1 reader，不通过卡名解析版本，未知未来版本失败关闭 | `apps/workshop/src/modules/resolution/domain/contracts.ts` |
| Workshop Local Preview / Tavern apply / detail / resolver Worker `postMessage` | Local Preview 写 Envelope v2，保留输入原因/资源限制及已有本地报告编号；apply/detail/resolver 三条 lineage 仍写 v1。Preview Projection 仍拥有 graph/diff/overlay、repair/Tavern apply capabilities 与 selections；历史缺失的 availableUpdateVersion 与 closure 归一为 null | Local Preview 读 v1/v2，历史失败不伪造具体原因；其余各读 v1。旧页面、iframe、缓存/CDN asset 与 Worker 仍可能混用，未知/损坏/未来版本失败关闭；部署与回滚必须保留已发版本 reader | `local-preview/worker/protocol.ts` / `tavern-apply-protocol.ts` / `local-preview-detail-protocol.ts` / `resolver-worker-protocol.ts` |
| Workshop V2 `LocalSnapshotProvider` | 目标 Envelope v1（V2 尚未实施） | 首版无历史版本 | `workshop-local-configuration-preview.md` / 插件消息 contract |
| 第三方 Catalog source JSON | Zod 归一化视图（非 Envelope） | 当前第三方结构 | `packages/catalog-data/src/source/source-json.ts` |

Publication 的冻结执行跨部署存活。新批准使用 Plan v2/profile v2，输出 Manifest v2；历史
profile v1 曾签发 Manifest v1 和 v2，不能单凭 profile 或空预设集合判断重放版本。已封存
Build 以其原 signed Manifest 作为唯一版本／签名依据，复用同一编译和 ZIP 组装 owner，
重建后验证原 Manifest／artifact hash 与长度，再继续原对象的写入确认；不重新签名、不替换
build envelope，也不为复用签名解析历史私钥。尚未封存的历史 profile v1 按经原 hash 验证的
SubmissionContent Envelope v1/v2 选择历史输出版本，未知版本或与非空预设冲突时失败关闭。
这些 reader／执行分支保留到 Neon 中未完成发布、人工重试、封存 build、Registry 历史引用及
回滚窗口共同证明旧证据不再可达；当前没有该清理证明。JSON 版本 CHECK 通过追加迁移扩展，
数据库 reader／约束先就绪，再部署新 writer。详见
[封存产物重放规格](../compose/spec/workshop-sealed-artifact-replay.md)。

登记表记录的是 wire lineage，不替代 schema 本身；版本、兼容集合与字段约束仍以对应 codec
和 fixtures 为事实源。`current-only` 表示仍有严格当前 schema reader，不表示取消版本校验；
对 Workshop 而言也不表示可以忽略已经发布的 baseline 或独立部署偏斜。
已登记 codec/primitive 不等于完整 publisher、build trust root、浏览器会话 acceptance 或
页面读路径已经装配；仍标记为“目标”或“尚未实施”的行只锁定架构边界。

CardComponent 选择集合的归一化属于共享 `selectedComponentIds` 字段 schema：先验证原数组数量预算和每个 ID，再去重、排序。state、captured、持久 codec、snapshot、apply source/target 通过同一字段组合，因此读取和写入不会因 `.shape` 丢失对象级规则而漂移。V1 输出形状不变，旧规范数据结果不变；历史乱序／重复合法 ID 表达同一集合，读入后归一化，读取不回写。非法 ID、超预算数组和未知协议版本仍拒绝。旧客户端只收到既有 canonical 数组，不增加存储版本或迁移任务。

CardComponent selection 的 hash 降级不修改已发布的 V1 schema 或 codec：规范的合法字节保持原形状和含义；仅持久 sidecar 中原本不符合 V1 的 hash 缺失／损坏值，由专用恢复 reader 验证剩余身份与事务字段后，在内存归一化为 `sha256:` 加 64 个 `0` 的保留值。该值只表示内容基准未知，不是实际 CardManifest 摘要，禁止用于组件身份、选择或许可判断。新 snapshot／plan 仍满足旧严格 shape，旧记录不因读取被回写；成功 apply 才由现有 writer 写 target 元数据；有精确当前 Manifest 的 proposal apply 使用当前摘要，只卸载模式保留来源占位值，不伪造缺失的内容基准。未知未来版本、非法组件 ID、错误事务字段不进入恢复路径。包签名、Registry 完整性、事务 planHash 和实际写入前的物理状态 CAS 保持原语义。

部署顺序：先更新 Scripts 的归一化、UUID 定位／执行与 hash 损坏恢复，再更新 Workshop 的相关操作能力。两边仍收发原 V1 shape，旧合法命令与旧规范记录继续可读；新的同名不同 UUID 多目标操作需要新版 Scripts，旧执行端会在写入前拒绝该新增能力，不产生部分写入。已经损坏的 hash 必须由新版 Scripts 本地 reader 恢复，单独更新 Workshop 无法修复旧 Scripts 的拒绝；不得通过清空用户记录解决。没有历史数据过期证明，V1 reader 继续保留。

### 3.1 开局预设的生命周期与发布顺序

开局内容本体由 `@daoyuan/catalog/opening/contracts` 拥有。Manifest／Draft／Submission／
ReleaseDocument 内联的是以 entry ID 为键的 content map，value 不重复 ID；共享文件与目录数组
使用带 entry ID 的正文。目录坐标仅服务于本次目录实例，选用后复制配置，不将坐标、目录正文、
安装状态或来源版本当成聊天草稿的 durable identity。源码内的原版池和卡身份 JSON 由
`packages/catalog-data/src/opening/build` 生成：原版池读取完整卡源，卡身份仅读取与 CardManifest 共用的
统一版本登记（coreVersion、formalName、aliases），不包含或计算 manifest／组件／条目 hash。
经 contracts 在模块边界校验并嵌入同一 Regex 产物，不形成独立远端
JSON 或目录缓存 lineage。预设不成为 Tavern inventory、apply plan、snapshot 或 Installation Ledger
的成员；这些运行安装协议不因预设集合新增版本。

目录由 Registry publication owner 随 frozen mutation 生成并先写不可变对象，核对 hash／长度后
写含 locator 的 Index，再签 descriptor 并沿现有 fence/CAS 推进 current；无预设时仍发布合法空目录。
只有 descriptor 续期时复用原 Index／目录对象，不把历史 v1 Index 悄悄改为 v2。
`/workshop/api/registry/opening-directory` 通过既有受保护访问读取，返回 `private, no-store`
的原目录 bytes；服务端每次检查 descriptor 完整有效期，包括缓存命中。创建器只校验来源绑定、
Envelope 与字段引用，真实性来自 Workshop HTTPS API 和精确桥绑定，不声称它独立验过完整签名。
不可变对象与已安装 Regex 的生命周期独立，未来目录／桥升级不能据此删除历史 reader。

数据库以 `20260906091537_expand_opening_presets`、`20260906091837_validate_opening_presets`、
`20260906091838_contract_opening_presets` 前向追加目录 object kind／引用与 JSON CHECK。
这里的 contract 是移除旧 v1-only CHECK 并接替为已经验证的 v1/v2 CHECK，未删除 v1 rows、reader
或 immutable artifacts；不是旧字节已退出的证据。上线仍需先交付 v1/v2 readers 和对应数据库能力，
再启用新 writer。旧 Index reader 会拒绝整个 v2 current，旧审核／Registry HTTP reader 同样不能
读取 v2 响应；旧页面需要刷新，独立 Scripts 需要兼容更新。回滚必须保留已写 v2 的读取能力。
表中当前版本是本地实现事实，不证明这些迁移、reader 或 writer 已部署。

跨部署恢复发布时，若 v1 请求已经冻结了尚未 ready 的 v1 Index plan，release publication 与
metadata drainer 复用同一 mutation 规则重建历史 Index，并要求 canonical hash／byte length
与持久 plan 完全一致；不能丢弃预设内容来匹配旧格式。原 request、snapshot、Index object
身份及 source hash 保留，新建计划仍只写 v2，不能用删除或重规划旧 plan 绕过身份校验。

此前游戏版本登记集中时未改变开局三条 durable v1 lineage。私有构建输入从 base/差异补丁改为按
精确版本的完整快照，数据与读取代码仍同一 Regex bundle 交付，不单独发布这些 JSON；
当前两版开局池、精确名称、Manifest hash、初始化和 pending 内容语义保持等价，
不增加历史 JSON 输入 reader。未来删除支持版本仍需先证明其 durable pending 已不可达。

Tavern localStorage 草稿、旧条目所有权、新书根写入凭据和消息完成标记是独立 durable lineage，不能因同用 `extra.daoyuanOpening` 就共用语义。pending 用于重试同一次提交，不是内容管理 ledger；共享文件只恢复配置，不恢复抽取资格或提交事实。历史 reader 的移除仍需库存、引用、保留期、清理和部署证据，本次未建立存储过期或清空机制。

2026-09-13 草稿 v2 以 settingEntries 冻结待写条目，target 不含分类 hash，baseline 不保存完整源书快照。线上 v1 先按历史 schema 验证，再移除失效的身份字段并恢复原 JSON 条目，以便继续同一次旧开局。分类 hash 是构建时 CardManifest 分类结果，不是用户当前卡内容的证明。存储 key 保持不变，当时 writer 只输出 v2；当前 v3 增量规则见本文“开局 MVU 增量写入”。读取时不主动写回，坏值保留原文，旧 reader 遇到未来版本须升级。

新书普通条目不写 ownership；根级独立 v1 凭据证明本 attempt 的首次条目保存，用户增删改正文无需更新任何 hash。恢复旧书仍识别历史 entry ownership，已绑定目标书也可证明旧流程已写入。新建说明书不读取或复制源书；不覆盖原源书。首次写入未确认的空书保留并允许换书重试。

2026-09-13 开局说明书迁移：旧 Scripts 写入的带 entry ownership v1 和固定前缀的 JSON 正文，可长期存在于 Tavern 世界书或旧 pending 中。新 writer 将可识别的旧人物／功法／气运／道侣数据归一化为现有中文分条正文；旧 pending reader 继续保留，不改变草稿 v2、书凭据 v1 和完成标记 v1 的 wire shape。迁移只读取当前聊天完成标记／pending 指向的确切目标书；不遍历书库，也不读取源书或其它绑定书正文。保留无关条目、用户元数据及启停／注入设置，不可完整解码的正文保持原样。转换幂等，写后独立读回；失败不作为开局或完成恢复门禁。只移除同名目标书的当前聊天／角色／全局绑定，不恢复旧源书绑定，不修改其它书。历史 reader 的移除仍须证明旧 pending 与旧书已不可达。

开局提交仍将当前 swipe 的正文、初始 MVU 和完成标记一起保存，保留其他 swipe 和原生元数据；保存后核对服务端消息。完成标记仍为原独立 v1；即使聊天已有后续消息，首楼命中同 attempt/worldbookName 也直接清 pending，不自动刷新覆盖尚未保存的用户编辑，说明书迁移与解绑是非阻断维护，缺失、损坏或无法识别的书不导致恢复失败，也不触发 MVU 重置。


Workshop 错误反馈沿现有 HTTP 响应附加可选 `X-Workshop-Failure-Id`，编号取自已生成的安全日志事件；
不更改 HTTP JSON envelope、status、缓存或 HEAD 语义。旧客户端忽略该头，新客户端允许历史响应
没有编号。浏览器本地日志与安全远端事件复用同一编号，预期输入错误仅保留本地原因与操作证据；
不把原始异常、正文或凭据加入响应。参见 [可处理错误反馈规格](../compose/spec/actionable-error-feedback.md)。

## 4. Decoder 与 Encoder

通用能力由 `@daoyuan/schema/versioned-envelope` 提供。业务模块负责声明：

- 当前版本，以及生命周期证明要求保留的每个历史版本的 Zod schema。
- 优先使用 `z.discriminatedUnion('schemaVersion', ...)` 版本联合；当 legacy flat 与 Envelope 的同一 discriminator 对应不同结构，或存在无版本 legacy 输入时使用普通 `z.union`。
- 对兼容 lineage，从历史版本到当前 `data` 的纯迁移函数；current-only lineage 不设置历史
  schema 或 migration。
- 当前数据 schema 与唯一 encoder。

需要稳定 hash、签名输入或逻辑 UTF-8 配额时，先由所属领域 codec 产生当前 Envelope，再使用 `@daoyuan/schema/canonical-json` 进行 RFC 8785 编码；禁止以 `JSON.stringify()`、数据库物理大小或手写 key 排序替代。该入口同时拒绝输入树和 serializer 实际输出中的 lone surrogate。

签名格式的 decoder 必须把“历史 wire 验证”和“迁移到当前内存类型”分成两个明确阶段。以 `.dymod` 为例，reader 先要求 manifest 原始 bytes 等于该历史 strict Schema 的 RFC 8785 输出，再以历史原值重建 protected message、完成签名与文件闭包验证，最后才调用纯 migration 并再次验证当前 Schema。RegistrySnapshot descriptor 同样先对原始 bytes 执行 defensive cap、fatal UTF-8、duplicate-key 与 RFC 8785 equality 检查，再按历史 strict schema 和独立 domain context 验签、独立验证 freshness，然后核对 canonical uncompressed Index hash/length；Index 再按 hash 绑定 ReleaseDocument。浏览器只能接受 Workshop 构建产物内置的当前 trust domain 公钥，运行时 key registry 不能扩张信任根；低层 caller-selected-key signature primitive 本身不构成 trust-root acceptance。禁止先迁移再拿迁移结果验证历史签名；migration 也不得持久化回不可变 artifact。

RegistrySnapshot、Registry Index 与 ReleaseDocument 是三个独立 schema lineage。`generation` 只表示 trust domain 内发布顺序，`indexSha256` 只表示 canonical uncompressed Index 内容，均不得借用 `schemaVersion` 或 ETag 表达。Registry Index 的公开 wire 不能直接序列化内部 `TrustedCatalogSnapshot`；package availability 只接受 `available | withdrawn`，PackageRelease availability 只接受 `available | yanked`，不得把两层状态压成一个布尔值。ReleaseDocument 先核对 hash/length，再从 `unknown` strict decode，并交叉验证其 package/version/artifact/relations 与 Index 完全一致。未知未来 schema、availability、key 或 trust domain 全部失败关闭。

Workshop V1 本地角色卡虽然不是 Envelope，仍必须从 `unknown` 做有界 Zod 投影。进入领域匹配前先执行统一 hard caps：UTF-8 文件 16 MiB、JSON 深度 32、Worldbook 与 Regex 条目合计 4,096、JSON 总节点 200,000、任一字符串 4 MiB；超过任一项拒绝整份输入，不截断、不做部分投影。Worldbook/Character `comment` 与 Regex `scriptName` 中的 PackageRelease 名称使用专项规格定义的严格五段语法；解析器只能用 `packageId + exact version +` Index 中的完整 artifact SHA-256 建立 release 身份，再用可用 ReleaseDocument 的 `entryId` 验证完整条目闭包。合法 marker 的 package/version 不在当前固定 Index 是 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 无 verdict，不得把它迁移或猜成当前候选；已知 package/version 的 artifact hash prefix 不匹配则是身份校验失败。withdrawn tombstone 没有 ReleaseDocument locator，只能产出显式 `unverified-withdrawn` 条目状态与包级历史诊断，不能产生有效结果。`title` 不参与身份，宽松名称或正文相似度不得作为 schema fallback。原始输入和归一化投影都只留在当前 Workshop 消费者标签页内存。

浏览器 storage 的历史 raw scalar 使用 `safeDecodeJsonOrLegacyScalar`：只有输入不是合法 JSON 时才回退到显式 legacy scalar schema；合法但版本未知的 Envelope 必须直接拒绝，禁止将其重新解释成旧字符串。

存在已登记历史兼容要求时，推荐结构：

```ts
const v1Schema = z.object({ schemaVersion: z.literal(1), name: z.string() });
const v2DataSchema = z.object({ name: z.string(), enabled: z.boolean() });
const v2Schema = createEnvelopeSchema(2, v2DataSchema);

export const codec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: v2DataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [v1Schema, v2Schema]),
  migrate: (value) => value.schemaVersion === 1
    ? { name: value.name, enabled: true }
    : value.data,
});
```

禁止：

- `response.json() as SomeType`。
- `JSON.parse(raw) as SomeType`。
- 在边界处用 `Partial<T>`、类型断言或精确 key 手写替代 schema。
- 只在 TypeScript 类型中声明 `schemaVersion`，却没有运行时 decoder。
- reader 与 writer 分别维护互不验证的重复格式定义。
- 在持久化或跨语言协议中新增依赖 offset 的 positional array。

## 5. Redis 与原子 Lua

Redis reader 先解码所有受支持版本，再归一化为当前模型；writer 只写当前 Envelope。默认采用读取时惰性迁移，不要求全量离线迁移。

Lua 原子事务不能运行 Zod，因此必须：

1. TypeScript Zod schema 是格式事实源。
2. Lua decoder 接受与 TypeScript 相同的版本集合。
3. Lua 成功提交时只写当前 Envelope。
4. 使用共享 fixtures 验证 TypeScript/Lua 对合法、历史、损坏与未来版本的判断一致。
5. key 名中的版本表示 keyspace 代际，Envelope 的 `schemaVersion` 表示值格式；两者不得混用。
6. `ARGV` 使用单个具名 command Envelope，返回值使用具名 result Envelope；Redis `KEYS` 顺序可以作为脚本 ABI 保留。

Envelope 只用于结构化 JSON。永久 scalar 计数、旧 writer 的退役 poison 和 Redis `KEYS` ABI 不伪装成 JSON Envelope，但读取仍必须经过 Zod scalar/literal decoder；格式变更通过 field/key lineage 隔离。

本规范不承诺旧部署读取新 writer 的结果。需要可回滚发布时，必须额外采用 reader-first、双写或新 keyspace；这属于发布策略，不得误称为 decoder 向后兼容。

## 6. 失败策略

- 公共写请求：无效或未知版本返回稳定的 4xx 错误，不进入 Redis。
- 外部读取、Runtime Cache：无效缓存按 miss 处理，不污染业务状态。
- Redis 计数与限流状态：损坏或未来版本 fail closed，并保留可诊断错误。
- 浏览器存储：无效记录删除或忽略，然后从服务端重建。
- Widget/公开 artifact：拒绝安装或加载，并抛出包含资源与 schema 版本的明确错误。
- Workshop Tavern `postMessage`：连接期协议不兼容、解码失败、`messageerror` 或
  deadline 未确认统一进入固定的本地失败状态，释放 iframe、ports、Controller 与
  宿主订阅；不得记录或回显原始 payload、decoder 明细或宿主异常文本。
- 第三方 API：拒绝不符合 schema 的响应，不把未验证字段传入认证或业务逻辑。

需要无损保留第三方配置未知字段的同步工具，可以在验证已知不变量后使用 Zod loose object；该例外只允许转发第三方拥有的扩展字段，不得用于本项目拥有的 Envelope。

## 7. 测试与边界门禁

每个 codec 至少覆盖：

1. 当前 encoder → 当前 decoder。
2. 兼容 lineage：每个已登记历史 fixture → 当前归一化结果，且该 fixture 必须是**固定在旧字节
   上的冻结字节**，不得由当前 schema 或当前 encoder 现场生成；current-only lineage：代表性
   旧版本被拒绝。
3. 当前版本中的未知可选字段被安全剥离。
4. 未知未来版本被拒绝。
5. 缺失字段、错误类型、越界值和损坏 JSON 被拒绝。
6. Redis/Lua 边界的等价 fixtures。

密码学 strict 例外把第 3 项替换为“当前版本任意层级未知字段都拒绝”，并额外覆盖 protected 字段篡改、非 canonical JSON/Base64URL、unknown key/trust domain、历史验签后迁移和未知未来版本 fail closed。

架构测试扫描所有 app/package 生产源码，禁止重新引入未经验证的 JSON/storage 类型断言、直接写未编码的结构化 JSON response 或在内联脚本复制 decoder，并检查共享 schema package 只能通过公开子路径消费。门禁必须跟踪 JSON/storage 来源的别名与赋值，且只认可实际 Zod schema 或版本化 codec；函数名包含 `parse`/`decode` 本身不构成豁免。跨 storage 的内部 route 值必须使用共享 Zod schema 与 Envelope codec，拒绝 scheme-relative、反斜杠和控制字符路径。版本化 codec 登记门禁实现于 `tooling/verification/tests/schema-frozen-fixtures.test.ts`；实际历史兼容由 owning codec 测试解码固定字节证明，不以测试源码中的 import 或变量名作为合规证据。JSON/storage 别名与赋值扫描仍待实现。

## Registry Discord 公开头像（2026-09-13）

Index 与 PublicationSource 新 writer 升级为 v3，保留原 v1/v2 reader。descriptor v1、ReleaseDocument v2 和 HTTP DTO envelope 不变。原始签名/hash 校验先于归一化；building 历史计划按原 identity 恢复，续期保留原 bytes。可达性、迁移顺序、独立 Scripts 发布与回滚限制见 [Discord 外链头像规范](./workshop-registry-discord-avatars.md)。本节是上述开局预设 v2 基线之后的增量演进，不重定义 v2。

## Registry Index 无损精简（2026-10-10）

新 Index composition 写 strict canonical v4，保持 CardManifest 与 packages 内联。
省略可派生字段、固定 MIME、空默认值及重复路径；先验证原始 bytes，再恢复既有完整
v3 领域模型和完全相同的 CardManifest v1 hash。v1/v2/v3 reader、冻结计划的精确身份恢复、
descriptor-only renewal 原字节复用均保留。PublicationSource、数据库、HTTP DTO 与
CardManifest 自身不变。先发布支持 v4 的 Scripts，再部署 Workshop writer；尚未部署。
完整字段、生命周期、容量门禁精简及等价内容测量见
[Index v4 规范](./workshop-registry-index-v4.md)。

## 下载失败诊断耗时（2026-09-13）

Workshop 安全日志 `workshop.failure` v1 的 `error` 新增可选 `durationMs`，表示失败阶段的
耗时（非负整数毫秒）；历史日志缺失时保持缺失，表示未采集，不归零。生产端为同一次
下载调用创建诊断投影，由同一部署的日志/Sentry sanitizer 验证后发送；外部日志平台保留
新旧事件，仓库不将这些事件回灌为下载状态。新 reader 继续接受无耗时的历史 v1，HTTP
响应、浏览器错误协议、Redis 和 artifact 格式不变。阶段与分类复用现有 `phase` 和
`classification` 字段；原始异常、签名 URL、对象路径和凭据不进入安全投影。

## 开局 MVU 增量写入（2026-09-14）

Tavern 开局草稿新 writer 写 Envelope v3，保留 v1/v2/v3 reader 和原 localStorage key。
浏览器草稿、未完成的首轮及独立发布的 Regex 会跨部署存活，因此旧 pending 不可按新规则
重新计算。v3 pending 新增 `mvu: { statData, skipped } | null`：新尝试冻结在实际 MVU Zod
命令校验阶段通过的增量结果及跳过字段提示；历史 v1/v2 归一化为 null，继续用历史原版
初始化算法和资格校验重建消息，写回 v3 后也保留此语义。新尝试只产生非 null 的 mvu。
完成标记、世界书凭据及 Workshop 预设协议版本不变。

新尝试保留当前 stat_data，仅写原版同路径且类型适配的显式设定，新增集合记录由实际
Schema 提供默认结构；不支持的字段提示跳过，不推断扩展路径。现有首楼数量、原始文本、
当前 swipe、完成凭据及提交基线检查继续生效；原版全量默认值比较仅用于历史 pending。
验证与准备在消息副本上完成，冻结后恢复同一份结果；切换变量脚本不会重算已有 pending。

部署前先验证 reader 与新 writer 的历史恢复用例，再按显式授权发布新创建器。旧 Regex
拒绝 v3，用户需升级；回滚产物必须保留 v3 reader，不能靠清空草稿恢复。v1/v2 reader
与原版初始化实现的移除，仍需证明浏览器历史 pending 已全部清理或迁移且旧 writer 已
退出支持窗口；本次无此证据，不移除。

## Local Preview 导入失败诊断（2026-09-15）

Worker response Envelope v2 的 failure 增加可选 `diagnostic: { stage, code? }`，stage 和 code
均由本模块固定枚举验证。原 category/code/stage 语义不变；缺失 diagnostic 的历史 v1/v2 保持
缺失，不推测失败阶段。当前 writer 仍仅输出 v2，历史 reader 不删除。Worker 资产和页面可能
跨部署存活：旧 v2 reader 的 Zod object 会剥离新增字段，仍按原分类处理；新 reader 接受旧字节。
元数据仅描述失败，不改变命令、快照、安装记录、签名 artifact 或应用状态。Session 的 Error.cause
只存在本地 JavaScript 内存，原始异常不序列化；Sentry 使用现有已过滤的 code/phase 字段。


## Tavern 动作失败诊断 v2（2026-09-15）

Scripts host 消息 writer 从 Envelope v5 升为 v6。新 data schema 仅将 failure.diagnostic
升级为 v2：保留原 stage/field，新增 snapshot-encoding、plan-validation、target-materialization
阶段，以及读取、持久化、数据校验、绑定、容量与安全校验的固定 reason；可选 providerStatus
仅保存宿主 HTTP 状态。当前诊断禁止自由文本、角色/世界书名、URL、正文与原始异常。
frame command、snapshot v5、durable ledger、artifact 与实际失败/写入策略均不改变。

生命周期是独立交付的 Scripts → MessagePort/window → Workshop 页面；旧 CDN 脚本和已打开
页面可以跨发布存活。host reader 继续按原严格 schema 读取 v1-v5，缺失 reason/status 保持
缺失，不编造历史原因。writer 只写 v6，未知未来版本拒绝。旧 v5 reader 的严格 reason/stage
枚举不能接受新值，因此不允许原地扩展 v5 或降级双写。上线必须先部署含 v6 reader 的 Workshop，
再显式发布 Scripts v6；旧页面需刷新才能连接 v6 host。Workshop 回滚须保留 v6 reader；
旧 reader 未退出支持/缓存窗口前不能删除历史 schema。本次只提交实现，不执行部署或 CDN 发布。

Workshop 的安全日志 workshop.failure v1 新增可选 actionId，error 新增可选 field；
phase 复用为诊断 stage。生产投影与 Sentry sanitizer 随同一个 Workshop 部署发布，外部日志
可以保留旧事件；当前解析接受无新增字段的历史事件，旧日志不回灌业务状态。Sentry 的阶段、
字段、原因参与分组；随机 failureId/actionId 仅用于关联和检索，不进入 fingerprint。
Scripts 的 owner bridge 与 Controller 分别打包，内部宿主错误使用固定 code/owner 标识，
从 unknown 经同一诊断枚举验证后读取 reason/status，不依赖跨 bundle 的 instanceof；
历史无标识错误保留未分类结果，不解析异常文本猜测原因。该 live 错误不持久化。
复制详情与默认远程投影共用 Tavern 的单一诊断描述函数；Console 保留本地原始异常，默认
Sentry 仍经过既有白名单隐私过滤。上报故障不替换原错误，不改变业务成功/失败或 mutation 权限。

## Schema 兼容冻结字节夹具与门禁（2026-09-17）

Local Preview Worker 协议的 `projection.closure` 曾被改为必填，发布版 Worker 写出的
v1/v2 投影消息因此被新 reader 拒绝；已恢复 `closure` 的 `null` 默认：读侧缺键归一为
null，`z.infer` 输出类型不变，投影构造方仍必须携带计数器。多版本 codec 的历史分支
复用/派生当前 schema 时，兼容责任在于新键是否带默认值或 `migrate` 是否显式补齐——
本仓库 codec 的 `decode` 会把历史分支的解析结果再用当前 `dataSchema` 复验一次，
"冻结历史分支"本身不足以保住兼容。

据此落实 §7 的冻结字节要求与门禁：

- `@daoyuan/schema/versioned-envelope-testing` 提供测试专用冻结字节解码 helper；
  兼容夹具必须是测试内固定的 JSON/对象字面量，不得由当前 schema 或当前 encoder
  现场生成。快照等带 canonical 校验的字节使用 RFC 8785 canonical 字面量。
- 本次已覆盖：Local Preview Worker 协议（v1/v2 请求/响应含 state 投影）、Tavern
  ledger v1/v2 与 component selection v1、Tavern 快照 raw v1 与 envelope v2/v3/v4、
  Tavern host 消息 v1 failure diagnostic、applause wire 的 flat legacy 与 v2、auth
  popup/result channel 的无版本 legacy、shipped opening ownership v1、authoring
  draft slice v1 envelope 与 basic/ordering slice value。
- 登记门禁实现于 `tooling/verification/tests/schema-frozen-fixtures.test.ts`，约束生产
  源码中的 versioned codec 都有已登记 owner，并清除已经消失的登记项。2026-10-10
  删除同目录任意 helper import / `frozen` 变量名即可通过的存在性断言：它不能证明
  对应 codec 的旧版本、消息分支或固定字节确实被读取。历史兼容要求仍由 owning
  测试实际解码固定 JSON/对象并验证归一化结果，禁止用当前 writer 回造旧输入。
- 同日完成 conformance 补全：74 个登记文件中，72 个多版本 codec 文件已逐 codec
  钉住已登记历史版本的冻结字节（历史分支形状以发布 revision `e693288` 或引入提交
  的 writer 为准）；仅剩 2 个同进程/同 build 的本地 harness（image-normalizer 测量、
  浏览器导航 e2e fixture）按理由保持 grandfathered；无需历史 reader 的 current-only lineage 不增加历史兼容矩阵；
  登记本身不把其分类改变为兼容 lineage。扫描同时修正为兼容
  `createVersionedEnvelopeCodec<...>(` 泛型声明形式。

## Reader 冻结判定（2026-09-17）

第 2.1 节新增变更前的三问：字节是否跨部署存活、改动是否属于加必填键／删 `.optional()` 或
`.default()`／收紧枚举／加 `.strict()`／降低上界、读这些字节的历史分支绑的是冻结副本还是
活对象。第三问来自一次未发布改动的评审发现：`schemaVersion` 号与 `...SchemaV1` 命名会让
审阅者以为形状已冻结，而历史分支实际引用 live schema，或在恒等 `migrate` 之后再用当前
schema 复核一遍——于是“读 v1/v2”这样的声明在数据结构上是空的，形状一变即失效，信封号
变不变都不影响。历史分支绑活对象时，改动必须在三种写法里选一条：给新增字段默认值或归一化
规则、把该分支改为冻结副本、或递增 `schemaVersion` 并让旧版本分支指向冻结副本。同一节的
冻结判定还覆盖嵌套结构：顶层 schema 引用 live 嵌套 schema 时冻结只在名义上成立。

第 7 节的兼容 fixture 同时收紧：历史 fixture 必须是固定在旧字节上的冻结字节，禁止由当前
schema 或当前 encoder 现场生成——这类“历史”夹具会随活 schema 一起变，形状被改也照样通过。
本条只强化判定与测试要求，不改变任何已登记 lineage 的形状、读写方向、部署顺序或既有 reader
的存留；第 3 节登记表的兼容窗口与删除条件仍按各自 lineage 的证据决定。发布 floor 在本节
写作时固定为 revision `b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2` 与 Scripts release
`20260829181215-e693288`，见第 2.2 节与
[发布后兼容 ADR](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## 用户可控错误报告（2026-09-29）

Workshop 浏览器设置新增独立的本地 Envelope v1，记录用户是否主动开启错误报告。
缺失、非法、未知未来版本或存储读取失败均归一化为关闭；writer 只写 v1。它属于跨部署
存活的 browser durable lineage，后续改变语义或形状时须保留仍可达的 v1 reader。
不同浏览器存储上下文不推断同意状态。

Workshop iframe 向 Scripts 宿主传递同意状态使用另一个独立 Envelope v1，只携带布尔值与
当前连接身份；双方从 `unknown` 解码，并验证窗口、origin、连接 identity。该消息不通过
已有 frame v1 / host v6 的业务 MessagePort，旧版本忽略它，已有业务协议与兼容 reader 保持。
同意仅属于当前连接，失效后撤销；宿主没有可以跨会话误用的同意持久记录。没有有效同意时，
Tavern 原始异常仍只在本地 Console。开启后，Tavern 在本 realm 直接向错误报告服务发送原始
Error；Workshop 浏览器仅允许异常名称、文字、堆栈和 Error cause 链通过最终发送门，仍排除
任意对象属性、请求/身份数据、附件和面包屑。异常文字本身可能含用户私有内容，产品设置负责
明确告知。设计与交付证据见[用户可控错误报告](../compose/spec/workshop-consented-error-reporting.md)。
