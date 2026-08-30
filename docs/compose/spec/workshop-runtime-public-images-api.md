---
feature: workshop-runtime-public-images-api
status: delivered
updated: 2026-08-24
branch: dev-cf
commits: 2e01fbcbfc40a76c50ab94e3bd97c1c8c595b22d..d18f7202ec9a55ad6e328c79b0b921462dd13b3c
---

# Workshop Runtime And Public Images API

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 后续演进（2026-08-24）：`window.DaoyuanWorkshopAPI` 已增加直接复用内部 host 打开能力的
> `open(): void`，当前接口以
> [`daoyuan-workshop-api.md`](../../guides/daoyuan-workshop-api.md) 和
> [`workshop-tavern-integration-v2.md`](../../architecture/workshop-tavern-integration-v2.md) 为准。
> 本文以下“只暴露 `images`”及“不暴露 host lifecycle”记录的是原始图片 API 的交付边界；仅其中
> 对 `open()` 的排除已被后续需求取代，其他内部能力仍不公开。

## Report

**What was built** — Workshop 的内容链现在以显式收窄契约贯通 `.dymod`、Registry
`ReleaseDocument`、Tavern plan 与 SillyTavern：Worldbook、Character 和 Regex 继续进入
Tavern writer；Character 仍写成 Worldbook 并只把展示名和图片引用写入 inventory/ledger；CSS
与外部图片 Blob 留在 artifact/ReleaseDocument 验证边界，JavaScript payload 继续被拒绝。共享
协议新增与上游 `images.schema.json`/SDK 一致的 ImageIndex v2、ReleaseDocument v2 当前 reader
及 Character 图片投影；Worker plan 只携带 Character 实际引用的 asset map，Scripts verifier 将
它与 ReleaseDocument 和签名 manifest Blob URL 精确闭合。durable ledger 当前 writer 升至 v2，
v1 图片未知状态显式迁移为 `null` 并在下一次成功 apply 后惰性写新。

原有 `window.DaoYuanWorkshop` 与 `window.workshop.characters` 已原子收敛为冻结 singleton
`window.__DaoyuanWorkshopRuntime__`，其中同时拥有 host 生命周期与 `characters`；不保留 alias。
新增面向第三方的冻结 `window.DaoyuanWorkshopAPI`，其只读 `images` getter 直接返回递归冻结的
schema-v2 index。host 通过一次 enabled/ownership/ledger verified scan 同步替换随机候选和图片；
刷新开始、空结果、旧 ledger、歧义或读取失败均立即清空并抛
`WORKSHOP_IMAGES_UNAVAILABLE`。首次安装、热重载、mutation recovery、卸载/重装和双全局碰撞
共用同一所有权边界；卸载后的 retained Runtime 遇到第三方占用会在任何 DOM/listener 副作用前
失败关闭。

v5.2/v5.3 Character Regex builder 与已生成 CardManifest 已统一改用新 Runtime 路径，架构文档
同步记录内容矩阵、公共图片格式与 ledger v1 → v2 迁移。没有读取或复制上游 `images.json`，没有
新增 CSS/图片安装器、远程图片加载或 JavaScript 执行通道，也没有进行部署、Scripts 发布、
Registry/R2/数据库写入或 push。

**Verification** — 新鲜验证结果如下：

- Catalog `typecheck`、`lint` 与完整 Vitest 通过：28 个文件、168 个测试。
- Scripts `typecheck`、`lint` 与完整 Vitest 通过：45 个文件、406 个测试；其中 host 边界测试
  17/17，覆盖 install、chat-change、空/失败 refresh、mutation-deferred reload、collision 与
  uninstall/reinstall。
- Workshop `typecheck`、`lint` 与完整测试通过：unit 477 个文件/3,668 个测试，workflow 8/8，
  Workers 6 个文件/15 个测试。
- Catalog Data `typecheck`、`lint` 与完整测试通过：31 个文件通过、1 个 provider 文件跳过；
  300 个测试通过、1 个跳过；CardManifest generation check 同步通过。
- `pnpm build:script --channel preview` 通过并在实际 bundle 中确认只有新双全局；无 channel 参数的
  Production 默认调用按设计拒绝本机 Preview trust registry，没有放宽信任域来绕过门禁。
- `pnpm check:affected` 与最终 pre-commit affected suite 均为 42/42 tasks；模块边界验证通过
  3,402 个 production sources；`pnpm build:cloudflare` 5/5 tasks 通过，且没有执行 deploy。
- `pnpm check:root`、`git diff --check` 通过。使用已运行且 cwd 匹配的 Workshop 3001 / Scripts
  3002 进程执行目标 Chromium mobile 跨区 Playwright，真实安装、reload、角色切换、双全局
  uninstall/rebootstrap 流程 1/1 通过。另一次组合入口 3000 尝试在本地 Vinext RSC plugin 读取
  `exportNames` 时失败，未计为通过结果；它发生在 controller/host 已加载后，最终以直接 delivery
  unit 路径完成同一浏览器行为验证。
- 首轮独立审查发现 4 个 critical：旧 E2E 全局、mutation reload 陈旧快照、remount collision
  zombie side effects 与 host 集成覆盖缺口。修复并重新验证后，独立复核完整范围
  `2e01fbcbf..d18f7202e`，四项全部关闭，Spec compliance、Correctness 与 Codebase consistency
  均无新增 finding。真实 Tavern/Prompt Inspector 与远端发布仍保留为独立 release evidence。

**Journey log**

1. 公共 API 最终复用上游 ImageIndex v2 的数据形状而不复制查询 SDK；开放实体名/theme 与递归
   冻结让第三方可以直接遍历或交给上游 query 包，同时避免 Workshop 维护第二套索引协议。
2. 当前 Workshop writer 已产生 ReleaseDocument v2，而共享 transport 只认识 v1；引入显式
   v1/v2 current reader 和稳定事实投影，既闭合新图片元数据，也保持未知未来版本失败关闭。
3. 图片不需要新的 Tavern writer：把紧凑 asset map 与 Character 引用带过 plan，只用于 manifest
   精确复核和 ledger 事实记录，即可从当前本地安装重建 public index，并保持 CSS/Blob 安装边界。
4. 首轮审查证明生命周期必须与数据 freshness 一起看：mutation-deferred reload 不仅要保留 apply
   latch，还必须同步取消旧 subscription、推进 generation 并清空随机池和图片；remount 所有权检查
   则必须先于 UI/listener 恢复。
5. 浏览器复跑暴露了 E2E fixture 对现行 durable Worldbook bridge 和 theme query 的契约漂移；补齐
   `SillyTavern.getContext`、`worldinfo_updated`、持久化 readback 与 URL 语义后，目标跨区流程重新
   成为可执行证据，而不是只做源码引用检查。

## [S1] Problem

Scripts 当前把 Tavern host 生命周期挂在 `window.DaoYuanWorkshop`，把角色池挂在
`window.workshop.characters`。两者都是 Workshop/Scripts 自用能力，却分别占用一个看似公开的
全局名字；其中通用的 `workshop` 尤其容易与 Tavern 或第三方脚本发生所有权冲突。与此同时，
第三方没有一个明确、稳定的 Workshop 公共入口来读取当前 SillyTavern 角色中已安装并启用的
Workshop Character 图片。

`.dymod`、Registry `ReleaseDocument` 与 Tavern apply plan 已经分别保存和投影不同内容，但这些
边界分散在 ZIP 白名单、ReleaseDocument schema、artifact verifier 与 apply-plan producer 中。
需要把最终内容流明确为一个闭合契约，避免未来把 CSS、图片或 JavaScript 错送进 Tavern writer。

## [S2] Design

### [S2.1] 内容流保持单向收窄

以下矩阵是最终契约；本功能不为 CSS、图片或 JavaScript 新建 Tavern 安装通道：

| 内容 | `.dymod` | Registry `ReleaseDocument` | Tavern apply plan | SillyTavern |
| --- | --- | --- | --- | --- |
| Worldbook | entry JSON | 完整 entry | `worldbookEntries` | 写入 Workshop 管理的 Worldbook |
| Character | Character entry | 完整 entry | Worldbook 投影 + package inventory/ledger 的 `displayName` | 写入 Worldbook，不导入独立角色卡 |
| Regex | entry JSON | 完整 entry | `regexes` 或受评审的 built-in replacement | 写入角色 Regex |
| CSS | archive CSS | `styles` | 不进入 | 不写入 |
| 图片 | 外部 Blob + manifest asset 映射 | `assets` 元数据 | 只参与 artifact 闭包验证及 Character 元数据验证 | 不作为 CSS 资源安装 |
| JavaScript 文件 | 禁止 | 不存在 | 不存在 | 不写入 |

`.dymod` ZIP profile 继续只接受 Worldbook、Character、Regex、README 与 CSS payload path；图片仍由
manifest 的 content-addressed Blob 映射承载。ReleaseDocument 保留 CSS 和图片的验签事实，plan
只从 `entries` 投影 Worldbook/Character/Regex。Controller 只执行 plan 声明的 Tavern 资源；不得
从 `styles`、`assets`、README 或未声明文件派生写入。

### [S2.2] 一个内部 Runtime 全局

Workshop 尚未上线，因此原子 rebaseline 两个内部全局，不保留 alias：

```ts
interface DaoyuanWorkshopRuntime extends WorkshopTavernHostApi {
  readonly characters: WorkshopCharacters;
}

window.__DaoyuanWorkshopRuntime__: DaoyuanWorkshopRuntime;
```

`registerBridge`、`open`、`close`、`uninstall` 与 `characters` 使用同一个冻结 singleton。bootstrap
只探测这个 Runtime；生成的 v5.2/v5.3 Character Regex 只调用
`window.parent.__DaoyuanWorkshopRuntime__.characters.randLegacy(...)`。删除
`window.DaoYuanWorkshop` 与 `window.workshop`，不提供迁移期别名或双写。

安装、热重载和卸载仍由同一个 host owner 管理。首次安装前同时检查 Runtime 与公共 API 的全局
所有权；任一名字已被其它值占用就失败关闭，不覆盖第三方对象。重复 bootstrap 复用同一实例；
`uninstall()` 只删除仍由该实例拥有的两个挂载，之后该实例收到合法 `registerBridge` 时恢复挂载。

### [S2.3] 一个第三方公共 API 全局

新增冻结的公共入口：

```ts
interface DaoyuanWorkshopAPI {
  readonly images: ImageIndex;
}

window.DaoyuanWorkshopAPI: DaoyuanWorkshopAPI;
```

`images` 直接返回与 `third-party/Daoyuan/images.schema.json` 一致的 schema v2 `ImageIndex`，不是
Promise，也不复制 `query`、`getEntity`、`imagesForTheme` 等 SDK 门面。第三方可直接遍历
`images.data.entities`，或把它原样交给 `daoyuan-images/query`；实体名和 theme 继续是开放字符串，
顺序、可选 `comment`、唯一 `tags` 与每个实体至少一张图片的约束和上游 SDK 一致。

这里只复用上游 index/API 格式，不读取、复制、同步或依赖上游 `images.json` 的任何内容。唯一数据
事实源是当前 SillyTavern 角色中经过 Workshop ownership/ledger 验证、当前 Worldbook entry 为
`enabled` 的已安装 Character。每个 Character 的主肖像投影为 `theme: "default"`；命名变体以稳定
variant ID 作为 `theme`、作者展示名作为 `comment`，`tags` 为空。URL 来自当前固定 Registry
generation 的 ReleaseDocument asset pathname，并且必须由传入 Controller 的签名 `.dymod` manifest
Blob URL 精确复核；CSS 或未被 Character 引用的 asset 不进入索引。

session apply plan 按 package 只携带被 Character 引用的 `assetId → URL` 字典，并在 Character
inventory 中携带有序的 `assetId + theme + comment` 引用；不复制 CSS-only asset，Tavern writer 也
不消费这些字段。它继续受现有 package/entry、ReleaseDocument closure 与单 release asset 上限约束。
artifact verifier 将 plan、ReleaseDocument Character 引用和 manifest Blob 精确闭合后，Controller
才把同一份紧凑元数据写入 durable ledger。ledger writer 升级到 schema v2；reader 显式迁移 v1，
把历史缺失图片标为未知而不是伪造空数组。若目标 release 的现有 ledger 没有完整且一致的图片
元数据，same-release 优化不得跳过 artifact transfer；下一次成功 apply 才惰性写成 v2。

公共 API 是冻结对象，其中 `images` 是只读 getter。host 每次 bootstrap、当前角色切换和成功 apply
后，使用同一次 ownership scan 原子刷新角色随机候选与图片索引：只收录实际仍存在且 enabled 的
Character entry；同名实体按稳定 package/release/entry 顺序合并并按完整图片记录去重。索引及全部
嵌套值递归冻结。刷新开始、ownership 歧义、旧 ledger 图片未知、无已启用图片或读取失败时立即
清空当前快照；此时 getter 抛出 `WORKSHOP_IMAGES_UNAVAILABLE`，绝不返回陈旧或违反上游 schema
`minProperties` 的空索引。

### [S2.4] 生命周期、生成物与文档

Runtime 与公共 API 随 `daoyuan-workshop-controller` 一起交付；普通 bootstrap 不携带第二份数据。
已有 host modal、bridge、确定性随机语义、Registry/ReleaseDocument 信任链和 Tavern mutation 顺序
保持不变。角色刷新 reader 扩展为一次返回已验证的 active Character 名称与图片，避免随机池和公共
索引分别扫描后产生竞态。CardManifest builder 是 EJS Runtime 路径的唯一 writer，更新后重新生成
v5.2/v5.3 published manifests；手写生成物和兼容 fallback 都禁止。

架构文档同步记录内部 Runtime、公共 API、ledger v1 → v2 惰性迁移与 [S2.1] 内容矩阵。公共图片
索引只反映当前本地安装事实；它不触发 Registry 批量加载、后台刷新、额外网络请求或远端写入。

### [S2.5] 验证边界

- shared protocol 测试验证 Workshop 图片投影满足上游 schema v2 的字段、URL、theme、tags、comment
  和非空实体约束；测试只复用格式 fixture，不读取上游图片内容。
- Worker/transport/controller 测试闭合 ReleaseDocument Character 引用、plan 图片元数据、manifest
  Blob URL 与 ledger v2；旧 ledger 缺图片时强制 transfer，迁移后在下一次成功 apply 惰性改写。
- Scripts host 测试从真实安装入口观察：只出现新 Runtime 与公共 API，两个旧全局不存在；重复安装、
  ownership collision、uninstall/reinstall 均保持实例与清理语义；active Character 切换会原子更新随机
  候选与公共图片，disabled/无图/歧义/失败状态抛 `WORKSHOP_IMAGES_UNAVAILABLE`，不泄漏旧索引。
- CardManifest generator 测试执行生成的 EJS，证明它只读取新 Runtime 路径且原有同种子八 slot 唯一、
  缺 Runtime 失败关闭等行为不变。
- 使用现有 DYM compiler/verifier/plan 测试证明 [S2.1]：CSS/外部 Blob 映射留在 artifact 和
  ReleaseDocument，plan 只含 Worldbook/Character/Regex，JavaScript payload path 被拒绝。
- 运行相关 workspace test/typecheck/lint、CardManifest generation check、Scripts asset build、模块
  边界检查和 Cloudflare build。真实 Tavern/Prompt Inspector 与远端发布仍是独立 release evidence。

## [S3] Out of Scope

- 不保留 `window.workshop` 或 `window.DaoYuanWorkshop` alias，不新增 deprecation wrapper。
- 不在 `DaoyuanWorkshopAPI` 暴露 host 生命周期、角色随机 Runtime、Tavern bridge、Registry、ledger、
  mutation 或任意代码执行能力。
- 不读取或同步上游 `images.json` 内容，不从 Catalog、Wiki、全量 Registry 或未安装 package 补图。
- 不提供远程异步图片加载、自动刷新、Service Worker/cache、SDK 查询方法副本或第二种图片 schema。
- 不把 CSS 或图片安装到 SillyTavern，不把 Character 作为独立角色卡导入，不允许 JavaScript 文件
  进入 `.dymod`。
- 不改变 `.dymod`、ReleaseDocument 或 session-scoped Tavern Envelope 的 schemaVersion；durable
  ledger 只做本功能要求的 v1 → v2 显式迁移。URL、auth/session、package ownership、apply 顺序与
  失败恢复语义保持不变。
- 不部署 Workshop、不发布 Scripts、不写 Registry/R2/数据库、不 push。

## Tasks

- [x] T1: 固化 DYM → ReleaseDocument → Tavern plan 内容收窄契约 — acceptance: 规格与最窄回归共同证明 Worldbook/Character/Regex 的既有投影，CSS/图片只停留在已验签 artifact metadata，JavaScript payload 被拒绝且没有新 writer（covers: S2.1, S2.5）
- [x] T2: 扩展 Character 图片的 plan/verifier/ledger 信任链 — acceptance: plan 只从固定 ReleaseDocument 投影 Character 主肖像/变体，artifact verifier 与 manifest Blob URL 精确闭合；ledger v2 保存完整元数据、显式迁移 v1 未知状态并在成功 apply 惰性改写，旧/漂移元数据不能绕过 transfer（covers: S2.1, S2.3, S2.5）
- [x] T3: 将 host 与角色池原子收拢到 `window.__DaoyuanWorkshopRuntime__` 并安装 `window.DaoyuanWorkshopAPI` — acceptance: bootstrap/hot reload/uninstall/reinstall 只拥有一个内部 Runtime 和一个公共 API；碰撞失败关闭，旧两个全局不存在；同一次 verified active-Character refresh 驱动随机候选与递归冻结的 schema v2 图片索引，disabled/空/失败状态抛明确 unavailable error（covers: S2.2, S2.3, S2.4; depends: T2）
- [x] T4: 更新 Character Regex writer、published manifests 与架构文档 — acceptance: v5.2/v5.3 八条生成 Regex 全部调用新 Runtime，生成检查稳定，确定性/唯一性/缺 Runtime 行为不变，文档准确记录内容矩阵和接口边界（covers: S2.1, S2.2, S2.4; depends: T3）
- [x] T5: 完成相关门禁与独立审查 — acceptance: focused tests、相关 workspace test/typecheck/lint、Scripts asset build、CardManifest check、模块边界与 Cloudflare build 均有新鲜结果；审查分别确认规格符合性、正确性与代码库一致性且无未解决 critical finding（covers: S2.5; depends: T1, T2, T3, T4）
