---
feature: workshop-public-api-readiness
status: delivered
updated: 2026-08-27
branch: dev-cf
commits: e49af9bd778e6a9a9aebaec8eaef67a070e5a758..211327b78c8dd6f5394993ae9fda1fa9bf88488a
---

# Workshop 公共 API 发现与图片就绪

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 本规格演进已经交付的
> [`workshop-runtime-public-images-api.md`](./workshop-runtime-public-images-api.md)。原规格保留同步
> `images` Getter 的历史交付证据；本文拥有 JS-Slash-Runner 跨脚本发现与动态图片 readiness 的
> current-only 后续契约。公开错误的后续 current-only 细化由
> [`workshop-public-api-error-codes.md`](./workshop-public-api-error-codes.md) 拥有；本文中的错误语义已同步
> 到该最终契约。设计已冻结；全部决定与受拒方案分别记录在本规格与配套 ADR。

## Report

### Delivered

- 以冻结的 `open + getImages` facade 原子替换同步 `images` Getter；同 generation 共享 Host-owned
  completion，refresh supersession 在 Host 内透明跟随最新 generation，失败、空结果与 disposed 都有限
  结束；后续 current-only 细化将这些终态分别映射为 empty、invalid、read-failed 与 api-stale 四个公开码。
- Host 只挂载冻结的内部 Runtime，并通过 `runtime.api` 把唯一 facade exact handoff 给 bootstrap；bootstrap
  在副作用前验证 required `initializeGlobal` 与 public-name ownership，再以
  `initializeGlobal('DaoyuanWorkshopAPI', runtime.api)` 唯一发布并 exact read back。
- controller entrypoint 改为显式幂等 install function，使同一 canonical controller URL 命中 ESM cache 后仍可
  重跑安装决定；未加入 cache bust、alias、双入口或兼容 reader。
- `uninstall()` 立即终结旧 Runtime/API identity 和 retained facade 调用。真实 mutation 已进入不可取消区时，
  只保留完成 terminal ACK 所需的旧 Host transport；Host module 的 exact owner 在 ACK 前阻止第二 Host，ACK
  后释放资源与 owner，再允许新 identity 安装。
- current-only contract、Host/bootstrap 单测、JS-Slash-Runner-compatible 浏览器 fixture、公共指南与架构说明
  已一起切换；历史 delivered spec 保持为历史证据，不成为兼容契约。

### Verification

- TDD 先观察到旧 facade keys、Host readiness/bootstrap ownership 和 mutation uninstall/reinstall 的预期失败，
  再在最终实现上通过 Host 27/27 与 Scripts 49 files / 515 tests。
- `pnpm --filter @daoyuan/scripts typecheck`、`pnpm --filter @daoyuan/scripts lint`、E2E typecheck/lint、
  `pnpm build:script` 均通过。
- `pnpm validate:module-boundaries` 通过 3479 个 production sources；`pnpm check` 50/50 tasks，
  `pnpm build:cloudflare` 5/5 tasks。
- Chromium mobile 相关回归：
  `playwright test e2e/cross-zone/workshop-tavern.spec.ts --project=chromium-mobile --grep 'JS-Slash-Runner fixture'`
  通过 1/1，覆盖 consumer 早/晚发现、exact frozen facade、重复 bootstrap、uninstall/reinstall 与相同 controller
  URL cache hit。
- 同文件未修改的 `real browser binds the cross-origin parent and transfers artifact ownership` 用例另行运行时仍以
  既有 `WorkshopTavernBridgeTransportError` 失败；其路径不在本交付 diff，也不被声明为本项通过证据。
- Cloudflare build 产生的 20 个纯 `generatedAt` Catalog side effects 经精确 diff 后撤回；最终 reviewed worktree
  无生成物副作用。

### Independent review

- 第一轮独立审查发现活动 mutation 中 `uninstall()` 静默 no-op；`857df3515` 将旧 API 立即 terminalize，
  同时把不可中断 transport 安全保留至 terminal ACK，并消除 bridge 激活的重复 completion attempt。
- 第二轮审查发现 ACK 前可能安装第二 Host；`211327b78` 以一个 module-local exact owner 在任何新建、挂载、
  订阅、scan 或 modal 副作用前失败关闭，ACK 后再允许 replacement。
- 第三轮对完整 reviewed range 复审为 **PASS**，无 actionable findings；审查明确确认 completion、
  publication checks、explicit install 与 exact owner 都是满足既定竞态/所有权所需的有限复杂度，没有形成第二
  lifecycle state machine、public status、tombstone 或过度设计。

### Boundaries

未修改第三方 JS-Slash-Runner checkout，未执行真实 SillyTavern 宿主验收、Scripts release、部署、push 或任何
远端写入。

## [S1] Problem

`daoyuan-workshop` bootstrap 运行在 JS-Slash-Runner 的脚本 iframe 中，controller 则被注入可访问的
SillyTavern 父窗口。controller 安装冻结的 `window.DaoyuanWorkshopAPI` 后立即启动异步
ownership/ledger scan；scan 开始时主动清空旧图片快照，只有仍属于当前 generation 的有效结果才会
发布。

当前第三方入口使用同步 `images` Getter。第三方脚本与 Workshop 同时初始化时存在两个不同竞态：

1. controller 尚未安装 facade，调用方看到 `DaoyuanWorkshopAPI` 不存在；
2. facade 已安装但当前 generation 仍在扫描，Getter 立即抛出
   `WORKSHOP_IMAGES_UNAVAILABLE`。

JS-Slash-Runner 已提供 `initializeGlobal(name, value)` 与 `waitGlobalInitialized(name)`。publisher 会把
值写入 Tavern 主窗口并发出一次初始化事件；consumer 若在值出现前等待，会在事件后于自己的 iframe
获得指向主窗口值的动态 Getter。当前 Workshop 直接挂载父窗口全局但不发送该事件，因此晚加载
consumer 可以从既有属性立即返回，早加载 consumer 却可能永久等待。

`initializeGlobal` 只表达名称存在：它不校验 API 所有权，不携带初始化失败，不支持 uninitialize，也
不知道 Workshop 图片 generation。把 facade 发现和内容 readiness 合并到这个一次性信号，会让无图、
扫描失败和角色切换无法形成一致契约。

## [S2] Settled design

### [S2.1] 全局发现与内容 readiness 是两层契约

`waitGlobalInitialized('DaoyuanWorkshopAPI')` 完成只表示：经过 Workshop Host 所有权校验的冻结公共
facade 已安装，并已通过 JS-Slash-Runner 的标准跨脚本发现机制发布。它不表示当前角色存在 Workshop
图片，也不表示当前图片 scan 已经成功。

图片 readiness 只由同一个 facade 上的异步方法表达：

```ts
interface DaoyuanWorkshopAPI {
  open(): void;
  getImages(): Promise<ImageIndexV2>;
}

interface DaoyuanWorkshopRuntime extends WorkshopTavernHostApi {
  readonly api: DaoyuanWorkshopAPI;
  readonly characters: WorkshopCharacters;
}
```

标准第三方调用顺序为：

```ts
await waitGlobalInitialized('DaoyuanWorkshopAPI');
const images = await DaoyuanWorkshopAPI.getImages();
```

JS-Slash-Runner 的 runtime `waitGlobalInitialized` 实际完成值为 `void`；调用方不得把其 Promise 的
resolve value 当作 API，而应在等待后读取当前 iframe 中代理到 Tavern 主窗口的
`DaoyuanWorkshopAPI`。

Workshop 尚未上线，公共图片入口属于显式 Workshop first-release current-only 闭包。实现时以
`getImages()` 原子取代同步 `images` Getter，不保留 alias、Promise Getter、双入口或兼容 wrapper。

### [S2.2] `initializeGlobal` 不承担图片状态

facade 一旦通过 ownership 校验即可被发现；不得等待第一轮图片成功后才调用
`initializeGlobal`，也不得在每次角色切换时把重复初始化事件当作 generation 事件。

具体图片语义仍失败关闭：有效快照 resolve 为递归冻结的 `ImageIndexV2`；可信结果没有图片时 reject
`WORKSHOP_IMAGES_EMPTY`，ownership/ledger 歧义或非法索引投影时 reject
`WORKSHOP_IMAGES_INVALID`，宿主读取不能完成时 reject `WORKSHOP_IMAGES_READ_FAILED`。刷新中的暂时
不可用不立即 reject，而由 `getImages()` 等待 Host 拥有的当前 generation completion。

已确认拒绝以下组合：

- `await api.ready(); api.images`：等待与读取之间可被新 generation 插入；
- `get images(): Promise<ImageIndexV2>`：属性语义隐藏等待，并可能被序列化或调试读取意外触发；
- `async getImages() { return readImages(); }`：只把同步异常转换为 rejected Promise，没有等待 scan；
- 固定延时、轮询 Getter或让调用方监听角色事件猜测 readiness；
- 在首轮图片成功后才发布 facade：无图片或扫描失败会使全局发现永久 pending，并无谓阻塞
  `open()`。

### [S2.3] Host 拥有 facade，bootstrap 唯一发布公共名字

Host 创建唯一 `DaoyuanWorkshopAPI` facade，把它作为显式只读 `api` 属性装入同一个冻结
`DaoyuanWorkshopRuntime`，并只直接挂载内部
`window.__DaoyuanWorkshopRuntime__`。`runtime.api` 取代现有非枚举
`WORKSHOP_TAVERN_RUNTIME_PUBLIC_API_OWNER` symbol ownership link；两者不得并存。

`runtime.api` 是 controller/bootstrap 之间的内部 exact-identity handoff，不是第二个受支持的第三方
入口。公共文档和第三方 contract 只承诺 `window.DaoyuanWorkshopAPI`；Runtime 继续使用带双下划线的
内部名字。Host 保证 Runtime 与 `runtime.api` 都被冻结，且
`runtime.api.open === runtime.open`。

bootstrap 在取得并验证 owned Runtime 后执行：

```ts
initializeGlobal('DaoyuanWorkshopAPI', runtime.api);
```

这是 `window.DaoyuanWorkshopAPI` 唯一的安装路径。Host 不再先直接写公共名字，也不保留缺少
`initializeGlobal` 时的 direct-assignment fallback。bootstrap 调用前必须确认公共名字尚未被 foreign
value 占用，调用后必须 read back exact `runtime.api`；任何不一致都失败关闭，绝不依赖
`initializeGlobal` 自身无条件 `_.set` 的覆盖行为。

`initializeGlobal` 是 bootstrap owner 的必需 JS-Slash-Runner capability。仓库声明支持的最低基线
4.8.14 已提供它；缺失、非函数或执行失败表示宿主 contract 不成立，必须在安装副作用前失败并由
bootstrap failure owner 报告，不提供“能直接访问但早期 waiter 永久 pending”的降级模式。

### [S2.4] `uninstall()` 终结当前 Runtime/API 实例

同一次安装存活期内的重复 bootstrap 是幂等的：bootstrap 复用已挂载的 exact Runtime，注册新
bridge，再以同一个 `runtime.api` 调用 `initializeGlobal`。这不创建第二个 Host、facade 或 UI；
重复发布只重写 exact same value 并发出 JS-Slash-Runner 已有的全局初始化信号。

`runtime.uninstall()` 是该 Runtime 与 `runtime.api` 实例的不可逆 terminal transition：

- 先将实例标记为 disposed，再只删除仍分别 exact-equal 于自己的内部 Runtime 和公共 API
  挂载；不删除 foreign replacement；
- 已保留的 `open` reference 永久 inert，已等待及之后调用的 `getImages()` 都必须有限时间内
  reject，不能留下 pending Promise；
- 已保留 Runtime 的 `registerBridge()` 必须拒绝 disposed 实例，不得重新挂载或复活旧
  facade；
- uninstall 时若已有真实 mutation，Host module 保留唯一 exact owner 和 terminal ACK 所需 transport；ACK
  前的 install 在任何 Host/publication 副作用前失败关闭，匹配 ACK 完成清理后才释放 owner；
- 之后的 bootstrap 创建新的 frozen Runtime 与 API，再经 `initializeGlobal` 发布新 identity。

为保证同一 controller URL 已被 ESM cache 命中时仍能重装，controller entrypoint 不再依赖模块顶层的
一次性 install 副作用。它导出显式的幂等 install function；bootstrap 每次注入的小模块都 import 并调用
该函数。函数只在 exact live Runtime 存在时复用它，内部挂载缺失时创建新实例；不使用 cache-busting
URL、时间戳或可复活 tombstone。

### [S2.5] `getImages()` 透明跟随最新 generation

Host 为当前内容 generation 持有一个共享 completion。同一 generation 的所有 `getImages()` 调用
只等待这个 completion，不发起新 scan、轮询或调用方级重试。有已完成的有效当前快照时，
method 直接返回同一个递归冻结值。

当 generation A 在调用等待中被 B 替换，Host 立即 settle A 的内部 completion。调用恢复后发现
A 已不是 current，便在 Host 内部继续等待 B；不向公共 API 暴露专用 superseded 错误，也不返回
过期 A 结果。若 B 再被 C 替换，重复同一个 identity-check loop。因此每次成功返回都在内部
current check 的线性化点属于当时的最新 generation。

当前 attempt 的 completion 直接保存成功的冻结快照或 empty、invalid、read-failed 终态，不再先等待
completion、再读取另一个可能丢失分类的 nullable 快照。当前及之后同一 attempt 的调用取得相同结果；
只有 Host 已有事件创建新 attempt，`getImages()` 不会因失败自行重扫。`uninstall()` 则通过 [S2.4] 的
api-stale terminal 立即结束当前 completion 与所有保留调用，旧 facade 拒绝
`WORKSHOP_API_STALE`。

### [S2.6] 不为 bootstrap failure 增加第二公共协议

Workshop 不新增 bootstrap status global、failure event、伪 facade、`ready` Promise 或私有 JS-Slash-Runner
event 调用。公共契约仍只有两层：`waitGlobalInitialized('DaoyuanWorkshopAPI')` 发现 facade，
`getImages()` 取得内容终态。

bootstrap 在创建 bridge、Host 或 public-global 副作用前验证 `initializeGlobal` capability 与已有 public
name ownership。注入、Host 安装、publisher 调用或 exact-identity readback 失败时，
`runWorkshopTavernBootstrap` 通过现有 console diagnostic owner 报告原始错误，不通过公开一个不可用的 API
来“解决” wait。若首次 `initializeGlobal` 调用未完成，bootstrap 只删除该次调用刚写入且仍
exact-equal 于 `runtime.api` 的 public property，保留 Host-owned 内部 Runtime 供后续 bootstrap 重试；既有
exact publication 和 foreign value 都不被误删。

JS-Slash-Runner 的 wait primitive 没有 failure/cancellation channel，所以需要有界加载的第三方调用方可在
`waitGlobalInitialized` 外层施加自己的 deadline；Workshop 不声称该 deadline 会取消 helper 内部的
waiter。`getImages()` 也不内建任意超时：已知终态必须 reject，业务层对持续 generation churn 的等待
上限由调用方决定。公开错误只按第三方恢复动作区分 empty、invalid、read-failed 与 api-stale；不公开
内部原因，也不为 superseded 增加错误分支。

## [S3] Preserved boundaries

- `DaoyuanWorkshopAPI` 继续是冻结、最小权限的第三方 facade；不公开 `close`、`uninstall`、
  `registerBridge`、内部 Runtime、Tavern mutation、Registry 或 ledger。
- `getImages()` 只加入 Host 已经拥有的 verified entity scan；不调用 `open()`、不自行读取 ledger、
  不发起第二次 scan、不过滤或查询远端 Registry，也不建立调用方级重试状态机。
- 图片索引继续只投影当前角色中 ownership/ledger 验证通过且实际 enabled 的 Workshop
  Worldbook/Character inventory；API 不下载图片字节，也不改变 URL、ImageIndex v2 或
  `daoyuan-images` 查询语义。
- refresh 继续先清空旧随机候选和图片快照，只发布仍属于当前 generation 的完整结果；不得为了同步
  Getter 或全局发现返回陈旧、部分或违反 schema 的空 index。
- `window.__DaoyuanWorkshopRuntime__` 继续是内部 Host 生命周期 owner。公共 discovery 不创建第二个
  facade、第二个 Runtime 或第二套 generation 状态。
- 不修改第三方 JS-Slash-Runner checkout，不增加远端写入、Scripts 发布、部署或 push。

## [S4] Decision record

| ID | 决策轴 | 状态 | 当前推荐 |
| --- | --- | --- | --- |
| D-001 | `waitGlobalInitialized` 表示 facade 发现还是图片就绪 | Accepted | 只表示通过 Host ownership 的冻结 facade 已安装；`getImages()` 唯一表达图片 readiness |
| D-002 | Host 与 bootstrap 谁拥有全局挂载和 `initializeGlobal` 调用 | Accepted | Host 以 frozen `runtime.api` 拥有唯一 facade；bootstrap 通过 `initializeGlobal` 唯一安装公共名字 |
| D-003 | `initializeGlobal` 是必需 JS-Slash-Runner capability 还是保留无信号 fallback | Accepted | 4.8.14 支持基线已提供该能力；缺 capability 时 bootstrap 失败关闭，不直接赋值降级 |
| D-004 | 重复 bootstrap、uninstall、重装如何发布或撤销 discovery | Accepted | 存活期内 same-facade publish 幂等；uninstall 终结旧 identity，mutation drain 阶段阻止第二 Host，ACK 后新 bootstrap 创建并发布新 Runtime/API |
| D-005 | generation completion 的替换、失败和并发等待语义 | Accepted | 同 generation 共享一个 Host completion；被替换的等待在内部跟随最新 generation，不暴露 retry 协议 |
| D-006 | consumer 超时、bootstrap terminal failure 与诊断边界 | Accepted | 不增加公共 failure/status 协议；bootstrap owner 报告失败，有界等待由调用方外层 deadline 表达 |
| D-007 | 图片失败按总码还是第三方恢复动作分类 | Accepted | 只公开 empty、invalid、read-failed、api-stale 四码；内部原因与 supersession 不外泄 |

## [S5] Verification boundary

- JS-Slash-Runner 4.8.14-compatible fixture 必须真实实现 `initializeGlobal`/
  `waitGlobalInitialized` 的父窗口属性与一次性事件语义，不能通过提前手写父窗口全局绕过 discovery。
- 浏览器回归覆盖 consumer 先等待、publisher 后初始化，以及 publisher 先初始化、consumer 后等待；
  两种顺序都取得 exact frozen facade。
- Host 测试覆盖冷启动等待、已完成快照立即 resolve、并发调用共享 scan、A → B generation 替换、
  empty/invalid/read-failed/api-stale 精确分类、mutation-deferred rebootstrap、uninstall settlement、ACK 前
  replacement 拒绝与 ACK 后重装；同一 attempt 的分类稳定，superseded 透明跟随。
- contract 测试证明公共 facade 只有 `open` 与 `getImages`，`open` identity 继续等于 Runtime 的同一
  closure，旧 `images` own Getter 不存在，第三方所有权碰撞在副作用前失败关闭。
- 指南与架构文档使用 `await waitGlobalInitialized(...)` 后再读取全局、随后
  `await getImages()`；删除固定 `setTimeout`、同步 try/catch 和同时保留两套 API 的示例。

## [S6] Out of scope

- 不把 JS-Slash-Runner 的一次性 global event 扩展成通用 lifecycle bus、订阅 API 或事件协议。
- 不修改 JS-Slash-Runner 的 `Promise<T>` 类型声明与 runtime `Promise<void>` 差异；Workshop 文档只
  按实测 runtime 语义使用它。
- 不新增图片变更订阅、Observable、callback API、缓存层、AbortSignal 或通用 async resource
  framework；如未来存在持续跟踪的独立消费者，再单独设计。
- 不用 readiness 改变 `open()` modal/session 生命周期，也不把图片 scan 与 controller iframe
  connection 合并为一个状态。

## Tasks

- [x] T1: 冻结剩余 discovery、lifecycle 与 generation 决策 — acceptance: [S4] 不再含 Open，ADR 对每项决定、成本与拒绝方案给出唯一结论（covers: S2, S3, S4, S6）
- [x] T2: 以 Host-owned completion 实现 `getImages()` current-only 公共契约 — acceptance: 刷新中等待当前 generation，完成时原子返回冻结快照；空/非法/失败/卸载明确结束，并发调用不重复 scan，旧同步 Getter 完全删除（covers: S2, S3, S5; depends: T1）
- [x] T3: 通过 JS-Slash-Runner 标准 global mechanism 发布 `runtime.api` — acceptance: Host 只创建并冻结一个 facade，bootstrap 以 `initializeGlobal` 唯一安装公共名字；consumer 早于或晚于 publisher 都发现 exact `runtime.api`，foreign collision 不被覆盖，缺 capability 失败关闭，重复 bootstrap/uninstall/reinstall 符合冻结 lifecycle 决定（covers: S2.1, S2.2, S2.3, S3, S5; depends: T1）
- [x] T4: 更新 contract、fixture、公共指南和架构说明 — acceptance: 当前类型、owner validation、浏览器 fixture 与示例只使用 `open + getImages` 及两层等待，不保留 fixed-delay/同步 Getter/兼容入口（covers: S2, S5, S6; depends: T2, T3）
- [x] T5: 完成相关 Scripts test/typecheck/lint、asset build、module boundaries、Cloudflare build 与 JS-Slash-Runner 浏览器验证 — acceptance: 所有命令在最终实现上完成且结果有精确记录；真实宿主与远端发布仍按未执行边界报告（covers: S5; depends: T4）
