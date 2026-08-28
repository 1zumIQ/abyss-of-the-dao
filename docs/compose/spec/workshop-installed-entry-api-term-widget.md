---
feature: workshop-installed-entry-api-term-widget
status: delivered
updated: 2026-08-28
branch: preview-cf
commits: 14591e295, 37db795a9
---

# Workshop Installed Entry API And Term Widget Integration

## Report

### What built

`DaoyuanWorkshopAPI` 已原子切换为冻结的精确三方法 facade：`open()`、异步 `getEntry()` 与异步
`getImages()`。Catalog 的 current-only v1 protocol leaf 统一拥有 entry identity、规范 Workshop origin、
稳定排序、deep-freeze Envelope 以及 exact release / exact entry embed URL；Workshop route adapter 与
Scripts projection 直接消费该 leaf，没有 app source 互相导入、重复 URL template、旧两键 reader、alias、
dual write 或第二 public global。

Scripts 的原 `characters` runtime 已收敛为唯一 content owner。一次 authoritative Tavern entity scan 同代
生成 entry index、ImageIndex 和随机 Character candidates；`getEntry()` / `getImages()` 只等待同一个
current attempt 并读取冻结的缓存 snapshot，不在公开调用时重新扫描 Ledger、重建 index、clone 或
freeze。entry 与 image projection 保持独立失败语义；相同规范化输入复用 entry identity / revision，
supersession、stale、uninstall、mutation、partial failure、terminal ACK 与 deferred bridge 仍由既有 Host
attempt/latch 负责。mutation 内角色变化只增加一个 `contentRefreshPending` 位来合并最终 fresh scan，
没有第二 generation、队列、轮询器或缓存服务。

term-widget 继续 Wiki-first 安装，并把 accepted Workshop revision 作为动态 records overlay 合并到既有
instance 的同一 registry、matcher、streaming controller、MutationObserver、popover 与 modal lifecycle。
Workshop entry 只使用 `displayName` 作为 literal term；同名时以 `priority: 0` 成为当前安装来源 primary，
Wiki 候选仍保留为 alternative。缺少 Wiki 简介和细类时使用紧凑的真实通用说明与
`Workshop · 角色` / `Workshop · 世界书` badge，并复用现有大类视觉和 exact embed modal。相同 API
identity + revision 是完全 no-op；合法空 index 在已经 Wiki-only 时不会替换 registry / matcher、关闭
popover 或 reconcile DOM。late API publication、迟到 Promise、invalid/stale/uninstall 回退与
alternative-only candidate 更新均由现有单一 lifecycle 闭合。

### Performance and verification

同一 minified esbuild entrypoint / metafile 的功能前基线为 `452,811 B`，最终为 `458,287 B`，增加
`5,476 B / 1.21%`。审计曾捕获误引宽 Dymod contract 后的 `522,922 B` 中间态；最终通过精确
`identity-contracts` 与 `images/limits` owner 删除该根因，metafile 中宽 Dymod contract、SemVer、
Workshop Host/content/artifact verifier retained closure 均为 `0`。长期架构文档只保留可复现门禁和
forbidden closure，具体字节证据仅记录在本交付报告。

新鲜验证结果：

- Catalog focused protocol：`2 files / 8 tests`；Scripts content/API/term-widget：
  `8 files / 190 tests`；Workshop route/modal：`2 files / 7 tests`；全部通过。
- Catalog、Scripts、Workshop、E2E 的 typecheck 与 lint 全部通过；
  `pnpm validate:module-boundaries` 检查 `3,498` 个 production sources 通过。
- `pnpm check --force`：`50/50` tasks 通过；`pnpm build:script`、
  `pnpm build:cloudflare --force` 与 `pnpm build:vercel --force` 全部通过。
- streaming performance browser suite：`2/2` 通过；代表性 Playwright 分别证明
  Tavern text → Workshop candidate → exact Workshop iframe，以及 JS-Slash-Runner reload / role switch /
  uninstall 仍只有一个 modal owner，均为 `1/1` 通过。
- `git diff --check` 通过；build 产生的 Catalog `generatedAt` side effects 已精确恢复，临时浏览器验证
  assets 已移出 worktree，未纳入 feature diff。

### Review and delivery boundary

完整验证结束后才启动独立 reviewer。最终审查相对设计基线 `14591e295` 回读全部 feature diff、spec、
contract/route owner、Host concurrency/lifecycle、origin trust chain、term overlay、tests、bundle closure 与
文档，未发现仍需整改的 P0-P3 correctness、security、authorization、data-integrity、compatibility、
performance 或过度设计问题。审查曾指出的临时验证产物与易失 bundle 数字归属两项 P3 交付卫生问题
均已关闭。交付仅包含 `preview-cf` 的本地提交；没有 deploy、Scripts publish、R2/Registry/DB 写入、
push 或其他远端变更。

## [S1] Problem

`window.DaoyuanWorkshopAPI` 目前只提供 `open()` 与异步 `getImages()`。Scripts Host 已经会在首次
加载、当前角色变化和成功 Apply 后，对当前角色执行一次 Workshop ownership / Installation Ledger /
物理 inventory 闭包校验，并从同一份已安装且启用的 Character、Worldbook 实体生成随机角色候选和
ImageIndex；但是完整的 `packageId + version + entryId + kind + displayName` 在投影结束后被丢弃，
第三方无法枚举当前可用的精确 Workshop entry，也无法构造已交付的 exact entry embed URL。

term-widget 当前只消费静态 Wiki TermIndex。它有一个 matcher、一个 MutationObserver、一条 streaming
controller 管线和一套共享 popover / embed frame。若为 Workshop 另装一套 Widget、逐词异步查询，或在
每次 DOM 扫描时重新读取 Ledger / 重建索引，就会产生重复高亮、跨 generation 撕裂和明显的性能回归。
另一方面，直接把本地 Worldbook keys、正文或 Regex 当作 Wiki alias / summary，会扩大数据含义并把
未验证的 Tavern 内容误当成签名发布详情。

本功能原子扩展唯一公共 API，并让 term-widget 把当前角色中受控、已安装且启用的 Workshop entry
作为一个动态 overlay 合并进现有 Wiki matcher。Workshop 缺少 Wiki 的简介、详细分类和缩略图时，
继续使用同一个 popover 与 Modal shell，只提供诚实、紧凑的来源回退信息，不复制第二套展示组件。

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
      version: string;
      entryId: string;
      kind: 'character' | 'worldbook';
      displayName: string;
      href: string;
      embedHref: string;
    }>[];
  }>;
}>;
```

契约由 `packages/catalog` 的一个精确 protocol leaf 使用 Zod 和 current-version Envelope codec 拥有，
因为 Scripts 生产/消费它，而 Workshop app 也消费其中的 canonical exact-release / exact-entry path
builder。不得让 Scripts 导入 Workshop app source，不得在两边复制 URL 模板，也不得新增 root barrel。
该浏览器 protocol 只从精确的 `workshop-dymod/identity-contracts` 与 `images/limits` leaf 读取 identity
grammar 和 display-name 长度；完整 Dymod contract 继续消费这个唯一 owner，但不得反向成为 entry index
的静态依赖，从而避免把 ReleaseDocument、media、asset-path 和 SemVer closure 带进 term runtime。

`workshopOrigin` 必须是规范 HTTP(S) origin。`href` 必须是同 origin 的 exact release page，
`embedHref` 必须是同 origin 的
`/workshop/embed/packages/:packageId/releases/:version/entries/:entryId`；codec 会重建并核对 canonical
path、origin、身份、稳定排序和重复 identity。所有对象与嵌套数组在一次投影时递归冻结。`revision`
是同一个 API identity 内只用于相等比较的不透明正整数；调用方不得跨 reload 持久化、比较大小或把它
当时间戳。

entry 来源继续且只继续使用现有 `readWorkshopTavernRuntimeEntities()`：当前角色关联、Binding、Ledger、
marker 和完整物理 inventory 必须闭合；只保留物理 `enabled === true` 的受控 Character / Worldbook；
Regex、控制词条、普通 Tavern Worldbook、disabled entry 和缺失静态元数据的 entry 都不进入结果。
term 契约不发布 Worldbook keys、Regex rules、本地正文、图片字节、ReleaseDocument、Registry locator、
安装控制或 session 信息。点击后的完整正文仍由 Workshop exact embed route 从固定 Registry snapshot
重新验证签名 ReleaseDocument；route 的 404、访问控制、noindex、iframe 安全和共享消息协议不变。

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

- exact Workshop entry index；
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
2. 从 `unknown` 用共享 v1 codec 解码返回值，并独立校验 `workshopOrigin` 满足既有 first-party / local
   origin admission policy；API 返回 URL 本身不能扩大 iframe trust；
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
| `displayName` | `title` 与唯一 v1 literal term；不使用 keys / body / Regex alias |
| 当前安装来源 | `priority: 0`，同名时优先当前 Workshop，Wiki 候选仍保留为 alternative |
| 缺少简介/细类 | 简短通用说明，并显示 `Workshop · 角色` / `Workshop · 世界书` 来源 badge |
| `href` / `embedHref` | 继续经过 instance registry 的 URL sanitizer 与 sealed origin allowlist |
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
primary / alternatives、焦点、Escape、主题和“窥探天道”动作；Workshop 的通用简介只是明确说明
“当前角色已安装并启用的 Workshop 角色/世界书词条”，不伪造 Wiki 人物简介、realm、详细分类或
Worldbook 内容摘要。同名 Wiki / Workshop records 通过来源 badge 可辨认，仍使用现有 character/lore
大类色彩和布局。

exact Workshop iframe 继续使用已交付的共享 Frame / Media / EmbedModalBridge 与 Workshop
`WorkshopModalContent`。无图片使用既有 displayName 文本 fallback；没有 Wiki 点赞、分享、收藏、
realm、版本选择或相邻人物导航。有限重构只包括 shared route protocol、content runtime 更名/收敛、
matcher replacement 和 instance registry replacement；不引入通用 source framework、provider
registry、事件总线、缓存服务、React 状态层或新的依赖。

### [S2.5] 验证边界

- Catalog protocol：current v1 encode/decode、future/旧版本拒绝、规范 origin/path、排序、重复 identity、
  deep-freeze projection；Workshop route helper 继续生成同一 exact release / entry path。
- Scripts content/API：三方法 frozen facade 与 exact owner keys；同一 scan 同时服务 getEntry/getImages；
  空 entry、无图 entry、image-only invalid、ownership invalid、read failure、supersession、并发、mutation、
  partial failure、uninstall/reinstall 和旧 API stale 都有稳定 settlement；相同输入复用 entry revision/
  snapshot，不在公开调用时扫描或重建。
- term-widget：Wiki 首屏不等待 Workshop；late API、首个 revision、相同 revision no-op、替换、清空、
  迟到 Promise、uninstall cleanup；同名 Wiki/Workshop primary + alternatives、来源 badge、通用简介、
  alternative-only DOM 更新、unsafe origin fallback、exact embed open / ready / close / focus；继续只有一个
  Widget、observer、controller 和 Tavern subscription owner。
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
- 不公开 Worldbook keys / body、Regex、普通 Tavern lore、disabled/unmanaged/private entry、完整
  ReleaseDocument、Registry snapshot、安装状态机、mutation/session、图片字节或任意写能力。
- 不把 Workshop 动态 records 写入静态 Wiki TermIndex / Catalog Data，不升级已上线的 Wiki TermIndex
  schema，不轮询 CDN、Ledger 或 Registry。
- 不为 Workshop 建第二 matcher、MutationObserver、stream controller、Widget、popover、Modal、CSS
  主题或 iframe protocol；不削减 Wiki 现有简介、分类、图片和交互。
- 不改变 exact Workshop route、Access / auth、cookie、CSP、noindex、frame sandbox、postMessage origin
  校验或完整性失败 404 语义；不为消失/withdrawn release 伪造本地正文 fallback。
- 不以 wall-clock 单测作为性能证明；使用 deterministic rebuild / reconciliation 次数与 DOM no-op
  行为证明相同 revision 不做重复工作。
- 不部署、不发布 Scripts/CDN、不写 Preview/Production 数据、不 push。

## Tasks

- [x] T1: 建立 shared Workshop entry index / route protocol — acceptance: current-only v1 Envelope 从 `unknown` 严格解码，规范 origin、identity、排序与 exact URLs；Workshop routes 与 Scripts 共用一个精确 public leaf，现有 URL 不变（covers: S2.1, S2.4, S2.5）
- [x] T2: 将 Scripts 内容投影收敛为一个缓存的同代 snapshot — acceptance: 一次 verified scan 原子生成 entries、random candidates 与独立 image result；相同输入复用 projection，mutation/partial failure 不再保留写前快照（covers: S2.2, S2.5; depends: T1）
- [x] T3: 原子扩展 `DaoyuanWorkshopAPI.getEntry()` — acceptance: frozen facade 只含 `open/getEntry/getImages`；两个 async 方法共用 current attempt，空/invalid/read-failed/superseded/stale 行为与文档一致且公开调用不触发 scan/rebuild（covers: S2.1, S2.2, S2.5; depends: T2）
- [x] T4: 将 Workshop overlay 接入现有 term-widget — acceptance: Wiki 先可用；accepted revision 只编译一个 merged matcher 并由原 controller reconcile 一次；同 revision no-op，失败/卸载回到 Wiki-only，candidate alternatives 与来源 badge 正确且无第二 lifecycle owner（covers: S2.3, S2.4, S2.5; depends: T1, T3）
- [x] T5: 更新架构、第三方 API 与模块边界文档 — acceptance: public shape、Envelope、eligibility、errors、cache/lifecycle、exact route 和 unsupported surfaces 在唯一 owners 中准确记录，不留下旧两键契约或重复设计文档（covers: S2.1, S2.3, S2.4, S2.5; depends: T3, T4）
- [x] T6: 完成 fresh gate 与独立复杂度审查 — acceptance: focused/full relevant tests、typecheck/lint、module boundaries、根 check、双平台 build、Scripts asset/browser flow 有新鲜证据；独立 reviewer 在验证后检查 spec、correctness、安全/data integrity、codebase consistency 与新增复杂度，所有 critical findings 关闭后才交付（covers: S2.5; depends: T1, T2, T3, T4, T5）
