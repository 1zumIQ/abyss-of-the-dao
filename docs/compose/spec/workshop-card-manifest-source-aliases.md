---
feature: workshop-card-manifest-source-aliases
status: delivered
updated: 2026-08-28
branch: preview-cf
commits: 8f3bc08554dc1e67088158fdd0347642214c04b4..b9b6891b3c588ed3b6e1629c6c48d9bac641599c
---

# Workshop Card Manifest Source Aliases

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

- Delivered: v53 现在通过唯一受评审 alias `《道渊》v5.31` 识别同一 canonical `5.3.0` source；正式名保持 `《道渊》v5.3`，`《道渊》v5.3.0` 与任意改名继续失败关闭。
- Contract: Resolver 请求直接携带 canonical `coreVersion`，旧名称 parser、`cardDataName`、不可达 issue/UI 分支及其测试已删除，没有兼容 reader、双字段或 schema bump。
- Performance: pinned Registry 在每个 Worker/session 只准备一次 exact-name/core lookup；每个 core 的 Manifest hash 懒缓存同一 Promise，snapshot 内容与启用状态仍逐次重算。
- Verification: 定向测试、Catalog/Workshop typecheck 与 lint、3497 个 production source 的 module boundaries、根 `pnpm check`（50/50；Workshop 515 files / 3916 tests）以及 Cloudflare/Vercel build（各 5/5）全部通过。
- Review: fresh reviewer 对冻结范围逐项审查后 PASS，无任何等级 finding，并确认复杂度必要且接近最小；未部署、未发布新 Registry generation，也未做真实 Tavern/Preview 浏览器验收。

## [S1] Problem

`CardManifest.source.aliases` 已经存在于 schema、builder、Registry 投影和 Local Preview 的精确
名称匹配中，但受评审的 source plan 仍对所有版本发出空数组。因此，当前实际存在且内容闭包与
v5.3 一致的内部角色名 `《道渊》v5.31` 无法进入生成 Manifest，也无法通过固定 Registry 的
名称准入；Workshop 会把它判为 `CARD_MANIFEST_NAME_MISMATCH`。

同一条版本识别链还保留了一段不必要的反向解析：pre-publication 已经持有权威
`manifest.coreVersion`，却先把它拼成 `cardDataName`，Resolver 再从名称解析回版本。这使
Workshop 的两个入口形成不一致语义：Local Preview 只接受 Manifest 中的正式名/别名，而通用
Resolver 会接受未登记的近似名称，例如 `《道渊》v5.3.0`。名称不应成为版本协议，也不应让用户
通过任意改名绕过 Manifest 身份边界。

此外，Local Preview Worker 在一个固定 Registry 的会话中每次导入角色卡都会重新解析全部
Manifest 并构建名称索引；支持卡每次导入还会重新规范化并计算同一 Manifest 的 SHA-256。
Registry 在 Worker bootstrap 后不可变，这些 Registry 派生数据应复用；角色卡自身的候选索引、
启用状态和内容哈希仍必须逐次计算。

## [S2] Design

### [S2.1] Reviewed source identity

- `reviewed-source-plan` 是正式名和有限别名的唯一人工事实 owner。增加按 Catalog 版本声明的窄
  alias 表，目前只为 v53 登记精确字符串 `《道渊》v5.31`；v53 正式名仍是
  `《道渊》v5.3`，v49–v52 继续没有别名。
- 别名只表示同一 canonical source/core version 的已审核身份，不创建新版本、不改变展示名称，
  也不从版本号、avatar 文件名、文件名或内容特征自动推导。
- 名称匹配继续严格区分大小写并按原字符串精确比较，不 trim、不做 Unicode 重归一、不做模糊
  匹配。未登记的 `《道渊》v5.3.0` 以及任何用户自定义名称仍按 unsupported card 失败关闭。
- 继续由现有 builder 排序和验证 aliases，由现有生成器更新 checked-in published Manifest。新增
  alias 进入完整 CardManifest hash 和 Registry drift 集合，但不改变 canonical source JSON 的
  `source.contentHash`；不新增第二份 recognized-name 数据或消费者专用别名表。

### [S2.2] Canonical core version request

- 将 Workshop 当前唯一的 `ResolverRequestV1` 生产/消费闭包原子重基线：请求直接携带 canonical
  三段式 `coreVersion`，pre-publication 从已选 Manifest 原样传入，solver 以版本 Map 精确查找。
- 删除 `cardDataName` 请求字段、Workshop-only 名称版本 parser、`CARD_NAME_UNRECOGNIZED` issue
  及其不可达 UI 文案。格式合法但无对应 Manifest 的版本继续返回
  `CORE_VERSION_UNSUPPORTED`，并回显请求中的精确版本。
- 复用现有 canonical core-version schema，不添加 schema 版本、migration、双字段、旧 reader
  或兼容 facade。该 Resolver 合同完全属于尚未上线的 Workshop 当前闭包，并且结果按请求即时
  计算，不存在需要独立升级的历史字节。
- Local Preview 的角色卡身份准入仍只由 `source.formalName + source.aliases` 决定；直接传
  `coreVersion` 只用于已有 Manifest 驱动的内部 Resolver，不为外部卡名提供版本 fallback。

### [S2.3] Registry-scoped prepared catalog

- 在现有 Local Preview Manifest binding domain 中增加一个窄的 prepared catalog。Worker 接受并
  验证 pinned Registry 时构建一次 exact-name index 和 `coreVersion -> Manifest` Map，并把该对象
  与现有 Resolver 一起保存在同一个 Registry state 中。
- 绑定函数只接受 prepared catalog，不再接受原始 Registry Index，也不保留旧 overload。每次导入
  仍重新构建当前 snapshot 的 Worldbook/Regex 候选、启用投影、diagnostics 和本地内容哈希。
- Manifest hash 按 core version 懒计算并缓存 `Promise`；在等待 WebCrypto 前记录 pending Promise，
  使并发导入复用同一计算。失败 Promise 保持失败，符合不可变 pinned Registry 的 fail-closed
  语义。
- 缓存生命周期精确等于 Worker 接受的 Registry/session：不使用模块全局状态、`WeakMap`、通用
  cache 框架或 published loader，不跨 Registry generation 复用，也不向签名 Registry wire
  增加派生字段。

### [S2.4] Observable behavior and verification

- 正式名 `《道渊》v5.3` 与别名 `《道渊》v5.31` 都绑定到 core `5.3.0`，但分别保留
  `matchedNameKind: formal | alias`；未登记名称继续产生原有 name-mismatch/unsupported-card
  结果。
- 生成事实测试显式锁定每个版本的正式名/别名集合，并锁定 v53 alias lookup、更新后的 v53
  CardManifest hash，以及其它版本 Manifest hash和所有 source content hash 不变。
- Resolver tests 直接覆盖 canonical `coreVersion`、非法版本输入和合法但不支持的版本，不再测试
  名称解析。
- Prepared catalog tests 证明同一 Registry preparation 中 name match 与 per-core hash Promise 被
  复用；连续导入不同 snapshots 仍产生各自独立的内容状态。Worker 测试证明一次 bootstrap 可处理
  多次导入，且新 Worker/session 建立新的 preparation。测试不使用耗时阈值、源码文本断言或
  test-only runtime hooks。
- 验证覆盖 catalog-data 生成一致性和测试、Workshop 定向/完整单测、typecheck、lint、module
  boundaries、根检查与跨 workspace/build boundary 的 Cloudflare/Vercel build。实现完成后由 fresh
  reviewer 独立审查规格符合性、正确性/安全性/数据完整性、代码库一致性，以及新增复杂度是否必要。

## [S3] Out of Scope

- 支持用户任意修改角色显示名称，或把任意可解析版本字符串自动当作已审核来源。
- 登记 `《道渊》v5.3.0`、avatar/PNG 文件名、大小写/空白/Unicode 变体；未来新别名必须作为新的
  reviewed source fact 单独加入。
- 从 Worldbook/Regex 内容、条目 ID、安装 ledger、avatar 或其它启发式信息推断 core version。
- 修改 Registry schema/version、signed wire、Tavern snapshot、CardManifest schema version或
  Catalog/Wiki 已上线合同。
- 为 Workshop-only 旧请求或旧 generated artifact 增加历史 reader、migration、alias、双写或
  兼容入口。
- 发布或部署 Scripts/Workshop/Registry，写入 Preview/Production、R2 或数据库，或者 push/merge。
- 引入通用缓存服务、service/runtime facade、第二套 matcher 或与该身份闭包无关的架构重写。

## Tasks

- [x] T1: 建立受评审 alias 事实并重生成 Manifest — acceptance: v53 的唯一 alias 是精确的 `《道渊》v5.31`，正式名仍为 `《道渊》v5.3`；只有 v53 CardManifest hash 随生成闭包变化，所有 source content hash 与 v49–v52 Manifest hash 不变 (covers: S2.1, S2.4)
- [x] T2: 将 Resolver 请求原子重基线为 canonical coreVersion — acceptance: 唯一生产者直接传 Manifest coreVersion，solver 精确按版本解析；名称 parser、`cardDataName` 与 `CARD_NAME_UNRECOGNIZED` 完整删除，未登记卡名不获得版本 fallback (covers: S2.2, S2.4)
- [x] T3: 将 Registry 派生查找准备绑定到 Worker 生命周期 — acceptance: 一个 Registry bootstrap 只构建一个 exact-name index，同一 core 的 Manifest hash 只创建一个 lazy Promise；每个 snapshot 的候选和内容状态仍独立计算，不引入全局或跨 generation 缓存 (covers: S2.3, S2.4)
- [x] T4: 完成当前合同文档和全量验证 — acceptance: schema-evolution 文档记录直接 coreVersion 当前闭包；定向测试、workspace typecheck/lint、module boundaries、根检查及双平台 build 全部通过，或精确记录非代码阻塞 (covers: S2.2, S2.4; depends: T1, T2, T3)
- [x] T5: 完成独立审查并收敛 findings — acceptance: fresh reviewer 对冻结实现 diff 的规格符合性、正确性/安全性/数据完整性、代码库一致性和复杂度合理性均无 critical finding (covers: S2.4; depends: T4)
