---
feature: workshop-installed-entry-api-term-widget
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: 45b9260d5885fd7abc0734f877812f764e904bee..dddbda01fb4eff4d13d800a10c559b0b2f135fd8
---

# Workshop Installed Entry API And Term Widget Integration

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Amendment: identity/metadata-only entry index

2026-08-29 的 current-only 收窄移除公开 entry 中可由现有字段无损推导的 `href` 与 `embedHref`。
`getEntry()` 只返回同 generation 的 identity / metadata：`revision + workshopOrigin + entries`，其中
entry 保留 `packageId + packageDisplayName + version + entryId + kind + displayName + primaryKeys`。
Workshop 尚未上线，producer、codec、consumer、fixture 与文档原子切换到唯一 v1，不增加 v2、历史
reader、optional 旧字段、alias 或 dual projection。

Canonical exact-release / exact-entry path builder 继续由现有
`@daoyuan/catalog/embed/protocol/workshop-entry-index` leaf 唯一拥有。term-widget 在成功解码并通过
`workshopOrigin` admission 后，用同一 builder 将 origin 与 entry identity 直接投影为现有
`TermRecord.href/embedHref`，然后继续经过既有 instance registry sanitizer 与 sealed origin allowlist。
不新增 URL resolver、template contract、links object、第二 DTO 或其它抽象层。

## Amendment: primary keys and embedded access gate

2026-08-28 的现场回归确认了两个 current-only 缺口：`getEntry()` 的受控安装快照只投影了
`displayName`，没有保留物理 Worldbook entry 的主 keys；同时，Workshop access Proxy 在跨站 iframe
分区尚无会话时会把 exact entry URL 重写为普通 Workshop 门禁页。后者的 HTML、脚本和图片都可以正常
返回，但替代文档不挂载共享 `EmbedModalBridge`，term-widget 宿主因而收不到 `ready`，最终在 12 秒后
显示 `load-timeout`。

本修订不新增另一套 modal protocol、Widget lifecycle 或索引缓存。Workshop entry index v1 在尚未上线的
first-release closure 内原子重基线为必需的 `primaryKeys` 数组；term-widget 在接受新 revision 时把规范化、
去空和去重后的 `displayName + primaryKeys` 编入现有唯一 matcher。Access Proxy 仅把被拒绝的 exact
Workshop embed 文档重写到专用 embedded gate；该 gate 复用 Catalog 的 `EmbedModalBridge`、Workshop
现有 BrowserAuth facade 与刷新 bridge，先完成宿主握手，再精确区分未登录、未获准与 provider 暂不可用，
分别展示登录、切换账户或同 URL 重试；认证成功后原 exact URL 原地刷新。普通 Workshop 页面门禁、
鉴权判定、cookie、CSP、sandbox 与正常 Wiki/Workshop modal 均不变。

## Report

**What was built** — `getEntry()` 的 current-only v1 entry 已原子收窄为
`packageId + packageDisplayName + version + entryId + kind + displayName + primaryKeys`，不再生成、编码或
暴露 `href/embedHref`。普通 Envelope、data 与 entry object 继续遵守仓库统一的同版本未知字段剥离规则，
没有为旧 URL 增加历史 reader、alias、migration、双写、v2 或 compatibility branch。

term-widget 只在 public result 通过共享 codec 且 `workshopOrigin` 通过 first-party/local admission 后，
直接调用同一 protocol leaf 的既有 canonical builders 生成 exact release/embed links；结果继续进入既有
registry sanitizer、sealed origin allowlist、单一 matcher、popover 与 modal lifecycle。producer 的
revision/cache identity 仍包含 origin 和全部剩余 entry metadata，图片单独变化仍复用 entry snapshot。

**Verification**

- Catalog contract Vitest 1 file / 6 tests 通过；Scripts term/runtime/content/host/public API Vitest 5 files /
  128 tests 通过；首个实现提交的 affected gate 为 38/38 tasks，Workshop 516 files / 3932 tests 等通过。
- `pnpm validate:module-boundaries` 对 3499 个 production sources 通过；最终 `pnpm check` 为 50/50 tasks
  通过；Catalog、Scripts、E2E 的相关 typecheck/lint 与 `pnpm build:script` 均通过。
- `pnpm build:cloudflare` 与 `pnpm build:vercel` 均为 5/5 zones 通过。Catalog build 产生的 20 个纯
  `generatedAt` side effect 已逐文件恢复到提交值，最终工作树无 generated diff。
- 隔离当前 worktree 的 Scripts dev server 后，Chromium mobile 的 Workshop overlay → canonical exact
  embed → `ready`/close → failure/recovery/uninstall 旅程 1/1 通过；未复用其它 worktree 的 3001/3002
  listener。
- Fresh reviewer 审查并复审范围
  `45b9260d5885fd7abc0734f877812f764e904bee..dddbda01fb4eff4d13d800a10c559b0b2f135fd8`：
  spec compliance、correctness/security/data integrity、codebase consistency 与 complexity 全部通过，
  最终无 P0–P3 finding。
- 未部署、未发布 Scripts/CDN、未写 Preview/Production 数据、未 push。浏览器 fixture 证明首方消费与
  modal 协议，但没有替代真实 Preview Discord session、access policy 与 Registry 全链验收；本范围未修改
  这些 owner。

**Journey log**

- `href/embedHref` 完全等于 `workshopOrigin + canonical path(identity)`，不是独立事实或授权信息；把它们
  留在公共 Envelope 只会扩大契约和重复校验。
- 安全顺序必须保持 `unknown → codec → origin admission → URL derivation → sanitizer/allowlist`；保留
  `workshopOrigin` 是为了可信部署上下文，不等于让 API 自己扩大 iframe trust。
- Zod 对普通同版本 object 剥离未知字段是全仓统一 Envelope 规则，不是 URL 历史兼容 reader；encoder 和
  decoded data 都不再暴露已移除字段。
- 首次浏览器验证揭露的不是链接回归，而是旧 E2E 仍期待已被作品来源署名替换的通用文案；最终对齐到
  既有 `——「packageDisplayName」` presentation owner 后，完整旅程通过。
- 独立审查发现 feature spec 的类型示例漏写 `packageDisplayName`、映射表仍保留旧文案；只修正规范并
  复审关闭，没有用运行时分支或新抽象掩盖文档矛盾。

## [S1] Problem

`window.DaoyuanWorkshopAPI` 目前只提供 `open()` 与异步 `getImages()`。Scripts Host 已经会在首次
加载、当前角色变化和成功 Apply 后，对当前角色执行一次 Workshop ownership / Installation Ledger /
物理 inventory 闭包校验，并从同一份已安装且启用的 Character、Worldbook 实体生成随机角色候选和
ImageIndex；但是完整的 `packageId + version + entryId + kind + displayName` 在投影结束后被丢弃，
第三方无法枚举当前可用的精确 Workshop entry，也无法构造已交付的 exact entry embed URL。

term-widget 当前只消费静态 Wiki TermIndex。它有一个 matcher、一个 MutationObserver、一条 streaming
controller 管线和一套共享 popover / embed frame。若为 Workshop 另装一套 Widget、逐词异步查询，或在
每次 DOM 扫描时重新读取 Ledger / 重建索引，就会产生重复高亮、跨 generation 撕裂和明显的性能回归。
另一方面，只有当前受控物理 entry 的主 keys 具备高亮语义；secondary keys、正文或 Regex 仍不能被
当作 Wiki alias / summary，否则会扩大数据含义并把未验证的 Tavern 内容误当成签名发布详情。

本功能原子扩展唯一公共 API，并让 term-widget 把当前角色中受控、已安装且启用的 Workshop entry
作为一个动态 overlay 合并进现有 Wiki matcher。Workshop 缺少 Wiki 的简介、详细分类和缩略图时，
继续使用同一个 popover 与 Modal shell，只提供诚实、紧凑的来源回退信息，不复制第二套展示组件。

首版公开 Envelope 同时携带 identity / metadata 与 `href/embedHref`，但两个链接严格等于
`workshopOrigin + canonical path(identity)`，没有独立事实或授权语义。继续把派生链接放在公共快照中会
重复 origin / identity、扩大 codec 和第三方契约；共享 route builder 已经可以让首方 consumer 在不复制
模板的前提下完成唯一投影。本次在 Workshop 上线前将 v1 原子收窄为纯 identity/metadata API。

## [S2] Design

### [S2.1] 一个 current-only `getEntry()` 批量快照契约

按需求保留公开方法名 `getEntry()`。该方法不接收单条 identity；它一次返回 term discovery 所需的
完整、同 generation entry index，避免调用方按词或按 entry 发起 N 次异步 lookup：

```ts
interface DaoyuanWorkshopAPI {
  open(): void;
  getEntry(): Promise<WorkshopEntryIndexV1>;
  getImages(): Promise<ImageIndexV2>;
}

type WorkshopEntryIndexV1 = Readonly<{
  schemaVersion: 1;
  data: Readonly<{
    revision: number;
    workshopOrigin: string;
    entries: readonly Readonly<{
      packageId: string;
      packageDisplayName: string;
      version: string;
      entryId: string;
      kind: 'character' | 'worldbook';
      displayName: string;
      primaryKeys: readonly string[];
    }>[];
  }>;
}>;
```

契约由 `packages/catalog` 的一个精确 protocol leaf 使用 Zod 和 current-version Envelope codec 拥有，
因为 Scripts 生产/消费 identity/metadata Envelope，而 Workshop app 与 term-widget consumer 共同消费其中的
canonical exact-release / exact-entry path builder。不得让 Scripts 导入 Workshop app source，不得在两边
复制 URL 模板，也不得新增 root barrel、resolver 或第二 protocol leaf。
该浏览器 protocol 只从精确的 `workshop-dymod/identity-contracts` 与 `images/limits` leaf 读取 identity
grammar 和 display-name 长度；完整 Dymod contract 继续消费这个唯一 owner，但不得反向成为 entry index
的静态依赖，从而避免把 ReleaseDocument、media、asset-path 和 SemVer closure 带进 term runtime。

`workshopOrigin` 必须是规范 HTTP(S) origin；codec 只校验 identity/metadata、稳定排序和重复 identity。
Encoder 永远不输出已移除的 URL；decoder 对同版本未知字段只使用普通 Envelope 的统一剥离策略，不为
旧 URL 增加 strict 特例、历史 reader 或 alias。所有对象与嵌套数组在一次投影时递归冻结。`revision`
是同一个 API identity 内只用于相等比较的不透明正整数；调用方不得跨 reload 持久化、比较大小或把它
当时间戳。origin 继续参与 entry projection signature，因为它变化时 term-widget 派生出的导航目标也会
变化。

entry 来源继续且只继续使用现有 `readWorkshopTavernRuntimeEntities()`：当前角色关联、Binding、Ledger、
marker 和完整物理 inventory 必须闭合；只保留物理 `enabled === true` 的受控 Character / Worldbook；
Regex、控制词条、普通 Tavern Worldbook、disabled entry 和缺失静态元数据的 entry 都不进入结果。
term 契约只额外发布通过现有 Tavern schema 校验、来自当前受控物理 entry 的主 keys；每个 entry 最多
256 个、每个最长 4096 UTF-16 code units，并保持安装快照中的原始字符串。secondary keys、Regex rules、
本地正文、图片字节、ReleaseDocument、Registry locator、安装控制或 session 信息均不公开。点击后的
完整正文仍由 Workshop exact embed route 从固定 Registry snapshot 重新验证签名 ReleaseDocument；
route 的 404、访问判定、noindex、iframe 安全和共享消息协议不变。

合法但没有 entry 的当前角色 resolve `{ entries: [] }`，不发明 `ENTRIES_EMPTY` 错误。共享读取失败只
新增两个行动级公开错误码：

- `WORKSHOP_ENTRIES_INVALID`：当前 ownership / Ledger / inventory 或 entry index 无法安全校验；
- `WORKSHOP_ENTRIES_READ_FAILED`：当前宿主读取无法完成；
- retained 旧 facade 继续使用既有 `WORKSHOP_API_STALE`。

错误对象仍只承诺 `code`，不公开内部阶段、identifier、原始错误或 `cause`。Workshop first-release
闭包一次切换为冻结的 `open + getEntry + getImages` 三方法 facade；owner reader、bootstrap fixture、
浏览器 fixture、文档与 consumer 同步更新，不保留两键 reader、alias、兼容 wrapper 或第二 facade。

### [S2.2] 一次扫描、一个同代内容快照

现有 Host `ContentRuntimeAttempt` 继续是唯一 generation / supersession / stale owner。把当前
`characters.ts` 收敛为职责准确的 content runtime leaf；一次 fresh authoritative entity scan 在
`replaceInstalledEntities()` 处同时生成：

- Workshop entry identity/metadata index；
- Character random display-name candidates；
- ImageIndex v2 的 available / empty / invalid 投影。

Host completion 直接保存一个冻结的 `WorkshopContentSnapshot`，而不是结束后读取第二个可变字段。
`getEntry()` 与 `getImages()` 共用一个私有的 await-current-attempt 循环：同代并发调用等待同一 scan，
generation 被替换时透明跟随最新 attempt，旧结果不能发布，uninstall 后有限结束为 stale。公开方法
本身只读取 completion 中的内存快照，不扫描 Ledger / Worldbook / Registry，不发网络请求，不 clone、
freeze 或重建 index。

entry projection 和 image projection 在同一次原子 materialization 中拥有独立结果语义：

- enabled entry 即使没有图片，`getEntry()` 仍成功，`getImages()` 仍为 `WORKSHOP_IMAGES_EMPTY`；
- image display-name 跨 kind 冲突只让 `getImages()` 为 `WORKSHOP_IMAGES_INVALID`，不抹掉已通过自身
  契约校验的 exact entry index；
- ownership / Ledger / inventory invalid 和宿主 read failure 同时阻断两种 projection；
- random candidates 与合法 entry snapshot 同代替换，不发布半代内容。

content runtime 保留至多一个上一份规范化 projection cache。完整 entity + origin 签名未变化时复用
现有冻结 content snapshot；仅图片变化时可以重建图片投影，但 entry metadata 签名未变化就复用原
entry index 与 `revision`。该 cache 只能在 fresh scan 精确命中后重新发布，失败或 pending attempt
不能从 cache 读取，因此不会把陈旧快照变成公开 fallback。

现有 mutation 生命周期一并闭合到同一个 attempt：一旦 Host 收到真正进入 `mutating` 的状态，旧内容
attempt 立即 supersede；成功 Apply 继续 fresh refresh，进入 mutating 后的任何 failure（包括 partial
apply）也必须 fresh scan 并落入 available / invalid / read-failed，而不能保留写入前的 entry / image
快照。preflight 阶段、确认零写入且从未进入 mutating 的失败不额外清空。不得为 entries 新增第二个
generation counter、轮询器、Ledger reader 或 retry 状态机。

mutation 内的角色变化只使用一个 `contentRefreshPending` boolean 与既有 attempt 协同：terminal 前的变化
折叠进 mandatory terminal scan；terminal scan 已开始后的首个变化立即 supersede 该 attempt，后续变化
继续合并；ACK 后恰好启动一次最新 scan。若 controller reload 已留下 deferred bridge，则 bridge activation
的 mandatory scan 消费该 pending 状态；没有 deferred bridge 的 recovery 才显式补一次 refresh。该规则
不增加队列、计数器或第二套 mutation 状态机。

### [S2.3] term-widget 使用一个动态 overlay 和一个 matcher

静态 Wiki TermIndex 仍按现有流程 fetch / decode / register，并立即安装现有 Widget；Workshop API
尚未出现、首次 scan pending 或读取失败不得阻塞 Wiki 高亮。现有实例随后附加一个轻量 Workshop
source adapter：

1. 先注册一个 Scripts-internal entry-index-state event listener，再异步 capability-check
   `window.DaoyuanWorkshopAPI.getEntry`；首次成功把 exact public API identity 发布到 window 后恰好发送
   一次同一无 payload event，保证 source 早于 API 加载时也能闭合；重复 bootstrap 或 publication 失败
   不发送；
2. 从 `unknown` 用共享 v1 codec 解码 identity/metadata，并独立校验 `workshopOrigin` 满足既有
   first-party / local origin admission policy；只有通过 admission 后，adapter 才使用共享 canonical
   builders 派生 absolute exact-release / exact-entry URL；
3. 只在 API identity、success/failure 状态或 `revision` 真正变化时更新 overlay；相同 revision 不
   注册 records、不编译 matcher、不扫描 DOM；合法空 revision 仍更新 source identity/revision，但当前
   已是 Wiki-only 时在 registry、matcher、popover 和 reconcile 之前结束；只有从非空 overlay 变空才
   执行一次必要清除；
4. Host 只在 entry 状态键从上一终态发生变化时发出内部 event。该 event 不携带数据、不是新增公开
   subscription API；第三方持续刷新策略仍不属于 `getEntry()` 契约；
5. 缺 API、非法/future envelope、origin 拒绝、entries invalid/read-failed、stale 或 Workshop uninstall
   都原子清掉 Workshop records 并回到 Wiki-only；递增 request epoch 丢弃迟到的旧异步结果；
6. Widget uninstall / loader `pagehide` 通过现有 `eventStops` 清理该 listener 和 pending source owner。

每个 Workshop entry 只投影一个 runtime `TermRecord`：

| Workshop 字段 | term-widget 投影 |
| --- | --- |
| `packageId + version + entryId` | `id = workshop:${packageId}:${version}:${entryId}` |
| `character` | 现有 `character` kind / 角色大类样式 |
| `worldbook` | 现有 `lore` kind / 设定大类样式 |
| `displayName` | `title` 与首个 literal term |
| `primaryKeys` | trim 后去空、按首次出现去重并追加为 literal terms；不使用 secondary keys / body / Regex |
| 当前安装来源 | `priority: 0`，同名时优先当前 Workshop，Wiki 候选仍保留为 alternative |
| `packageDisplayName` / 来源 | `summary = ——「packageDisplayName」`，并显示 `Workshop · 角色` / `Workshop · 世界书` 来源 badge |
| `workshopOrigin + packageId + version` | 使用共享 builder 派生 exact release `href` |
| `workshopOrigin + packageId + version + entryId` | 使用共享 builder 派生 exact entry `embedHref` |
| 图片 | 不进入 popover；exact modal 继续拥有共享 Media 与文本 fallback |

Workshop overlay 与 Wiki records 合并后只编译一个新的同步 matcher。现有 streaming controller 增加
一个窄 `replaceMatcher(next)` 能力，原子替换 matcher 及 streaming-tail capabilities，然后由同一
controller 执行一次 `refreshAll()`；不得重建 controller、MutationObserver、custom elements、Tavern
event bridge 或 Widget instance。registry replacement 同步更新同 ID metadata、加入新 records、删除
旧 records；替换前关闭已打开的 popover / warmed frame，避免旧可见 metadata 指向新绑定。

现有 DOM 等价判断同时比较有序 `candidateIds`。这样只有 alternatives 增删/重排而 primary ID 未变时，
同一 `dao-term` 也会由既有 differential apply 正确更新，不保留陈旧候选列表；测试断言可观察的候选
与 DOM node identity / 次数边界，不依赖私有 matcher 名称或 brittle source-text 检查。

### [S2.4] 一致展示与有限重构

Workshop 不新增 popover、Modal renderer 或 CSS skin。共享 popover 继续拥有标题、来源/类别 badge、
primary / alternatives、焦点、Escape、主题和“窥探天道”动作；Workshop 使用已交付的
`——「packageDisplayName」` 来源署名，不伪造 Wiki 人物简介、realm、详细分类或 Worldbook 内容摘要。
同名 Wiki / Workshop records 通过来源 badge 可辨认，仍使用现有 character/lore 大类色彩和布局。

exact Workshop iframe 继续使用已交付的共享 Frame / Media / EmbedModalBridge 与 Workshop
`WorkshopModalContent`。无图片使用既有 displayName 文本 fallback；没有 Wiki 点赞、分享、收藏、
realm、版本选择或相邻人物导航。若 access Proxy 因 iframe 分区没有有效 Workshop 会话而拒绝 exact
embed 文档，只对该 embed path 改写到专用门禁 surface：它必须复用同一个 `EmbedModalBridge` 发出
`ready` / route-change，精确区分 unauthenticated、denied 与 provider unavailable；前两者复用现有
Workshop BrowserAuth facade 完成 popup 或 Tavern external-auth relay，并在 session 改变后刷新原 URL，
unavailable 只提供诚实说明与安全 returnTo 的同 URL 重试；不得把普通 Workshop shell 当成已就绪
modal，也不得放宽访问策略。
有限重构只包括 shared route protocol 内去除派生 URL 字段、term source adapter 直接复用既有 route
builder，以及已交付的 content runtime、matcher replacement、instance registry replacement 和 embedded
gate composition；不引入通用 source framework、URL resolver/template、provider registry、事件总线、
缓存服务、第二握手协议、React 状态层或新的依赖。

### [S2.5] 验证边界

- Catalog protocol：current v1 encode/decode、future/旧版本拒绝、同版本未知字段统一剥离、规范 origin、
  排序、重复 identity、主 keys 边界与 deep-freeze projection；输出与 decoded data 均不包含 URL，Workshop
  route helper 继续独立证明同一 exact release / entry path。
- Scripts content/API：三方法 frozen facade 与 exact owner keys；同一 scan 同时服务 getEntry/getImages；
  空 entry、无图 entry、image-only invalid、ownership invalid、read failure、supersession、并发、mutation、
  partial failure、uninstall/reinstall 和旧 API stale 都有稳定 settlement；相同输入复用 entry revision/
  snapshot，不在公开调用时扫描或重建。
- term-widget：Wiki 首屏不等待 Workshop；late API、首个 revision、相同 revision no-op、替换、清空、
  迟到 Promise、uninstall cleanup；同名 Wiki/Workshop primary + alternatives、来源 badge、通用简介、
  primary-key-only 命中、alternative-only DOM 更新、unsafe origin 在派生链接前失败关闭、canonical exact
  link projection、exact embed open / ready / close / focus；继续只有一个
  Widget、observer、controller 和 Tavern subscription owner。
- Workshop access：普通页面继续改写到普通门禁；被拒绝的 exact embed 改写到 shared-Bridge 门禁并保留
  安全 returnTo，能够先 ready、再按 policy rejection 显示登录、切换账户或暂不可用重试，session 更新后
  刷新；门禁 route 自身不得递归进入 access policy，也不改变 allowed entry route、cookie 或授权判定。
- graph / docs：Catalog explicit export、Scripts Widget/Workshop exact leaves、Workshop exact embed page
  transitive closure和公共 API guide / readiness ADR / project structure 同步；以同一 minified esbuild
  entrypoint/metafile 对 HEAD baseline 与工作区做可复现体积对比，确认 term runtime 不含宽 Dymod
  contracts、SemVer、Workshop Host/content/artifact-verifier closure；不依赖源码字符串冒充行为证明。
- fresh verification 从 focused Vitest 开始，再运行相关 workspace typecheck/lint、
  `pnpm validate:module-boundaries`、根 `pnpm check`、Scripts asset build、Cloudflare / Vercel build，以及
  current listener 或由 Playwright 启动的跨区 Tavern text → Workshop candidate → exact Workshop iframe
  代表性浏览器流程。不得执行 deploy、Scripts publish、R2 / Registry / DB 写入或 push。

## [S3] Out of Scope

- 不新增 `getEntries()`、`getEntry(id)`、`subscribe()`、同步 getter、第二 public global、compat alias 或
  旧两键 reader；需求指定的 `getEntry()` 是唯一批量 snapshot 方法。
- 不在公开 v1 中保留 `href` / `embedHref`、optional compatibility 字段、历史 reader、migration 或 URL
  template/resolver API；canonical links 只在现有 term-widget adapter 的展示投影边界生成。
- 不公开 secondary keys / body、Regex、普通 Tavern lore、disabled/unmanaged/private entry、完整
  ReleaseDocument、Registry snapshot、安装状态机、mutation/session、图片字节或任意写能力。
- 不把 Workshop 动态 records 写入静态 Wiki TermIndex / Catalog Data，不升级已上线的 Wiki TermIndex
  schema，不轮询 CDN、Ledger 或 Registry。
- 不为 Workshop 建第二 matcher、MutationObserver、stream controller、Widget、popover、Modal、CSS
  主题或 iframe protocol；不削减 Wiki 现有简介、分类、图片和交互。
- 不放宽 exact Workshop route 的 Access / auth 判定，不改变 cookie、CSP、noindex、frame sandbox、
  postMessage origin 校验或完整性失败 404 语义；embedded gate 只修复被拒绝文档的握手与恢复体验，
  不为消失/withdrawn release 伪造本地正文 fallback。
- 不以 wall-clock 单测作为性能证明；使用 deterministic rebuild / reconciliation 次数与 DOM no-op
  行为证明相同 revision 不做重复工作。
- 不部署、不发布 Scripts/CDN、不写 Preview/Production 数据、不 push。

## Tasks

- [x] T11: 原子收窄 current-only entry index v1 — acceptance: `getEntry()` 的 entry 只含 identity/metadata，
  `href/embedHref` 不再生成或出现在 decoded data；同版本未知字段按统一 object 策略剥离，不增加旧字段
  reader；排序、边界、deep-freeze、revision/cache 与现有 route builders 保持唯一 owner
  （covers: S2.1, S2.2, S2.5）
- [x] T12: 在 term-widget 展示边界派生 canonical links — acceptance: adapter 只在 codec 与 origin admission
  成功后复用现有 builders 生成 exact release/embed URL，随后继续经过既有 sanitizer/allowlist；可观察
  popover/modal 行为、same-revision no-op 与 unsafe-origin fail-closed 不变，且不新增 resolver 或第二投影层
  （covers: S2.3, S2.4, S2.5; depends: T11）
- [x] T13: 同步公开契约并完成验证与独立复杂度审查 — acceptance: guide、readiness ADR、架构与 feature
  document 只描述 identity/metadata API；focused tests、相关 typecheck/lint、module boundaries、根 check 与
  两个平台 build 有新鲜证据；fresh reviewer 分别确认 spec compliance、correctness/security/data integrity、
  codebase consistency 与新增复杂度合理，critical findings 全部关闭（covers: S2.1, S2.3, S2.5; depends: T11, T12）
