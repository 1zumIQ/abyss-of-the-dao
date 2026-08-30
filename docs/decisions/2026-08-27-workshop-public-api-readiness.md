# ADR：分离 Workshop 公共 API 全局发现与内容 generation readiness

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中 first-release/current-only 的一次性切换只记录当时实施；公开 API 与持久 artifact 的后续兼容遵循 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented
>
> 日期：2026-08-27
>
> 更新：2026-08-28（批量 entry snapshot 与 term-widget consumer）
>
> 设计规格：
> [`../compose/spec/workshop-public-api-readiness.md`](../compose/spec/workshop-public-api-readiness.md)
> [`../compose/spec/workshop-public-api-error-codes.md`](../compose/spec/workshop-public-api-error-codes.md)
> [`../compose/spec/workshop-installed-entry-api-term-widget.md`](../compose/spec/workshop-installed-entry-api-term-widget.md)
>
> 演进自：
> [`../compose/spec/workshop-runtime-public-images-api.md`](../compose/spec/workshop-runtime-public-images-api.md)

## Context

本 ADR 最初处理的基线中，Workshop controller 在 SillyTavern 父窗口安装冻结的
`window.DaoyuanWorkshopAPI`，facade 包含 `open()` 与同步 `images` Getter。安装或角色变化会先清空
图片快照，再异步扫描当前角色的
ownership、Worldbook、Regex 与 durable ledger；因此 facade 可以已经存在而图片尚未就绪。同步
Getter 在这段窗口立即抛出 `WORKSHOP_IMAGES_UNAVAILABLE`，一次性初始化的第三方脚本如果没有可靠
重试就会丢失本次图片。

JS-Slash-Runner 4.8.14 已提供 `initializeGlobal` 和 `waitGlobalInitialized`。publisher 把值写入
Tavern 主窗口后发出一次 `global_<name>_initialized`；consumer 先检查主窗口属性，不存在时等待该
事件，并在自己的 iframe 定义动态 Getter。当前 Workshop 直接写父窗口全局但不发事件，所以后加载
consumer 可以立即发现，先开始等待的 consumer 却没有完成信号。

这个 helper 只表示全局名称出现。它不校验 Workshop owner，不传播初始化失败，不处理
uninitialize，也不了解可重复的内容 refresh generation。当前实现把图片与已安装 entry 收敛到同一
Host content attempt，因此二者的 readiness 都不能由一次性全局初始化事件拥有。

## Decision drivers

- 第三方脚本无论早于还是晚于 Workshop bootstrap，都能通过 JS-Slash-Runner 的标准机制发现 API；
- facade discovery、Host lifecycle 与内容 generation 各有唯一 owner，不创建第二状态机；
- refresh 继续失败关闭，不暴露陈旧、部分或非法空图片索引；
- Workshop first-release 公共闭包使用一个 current-only 契约，不承担 alias 或双入口兼容成本；
- `open()` 不依赖 entry 或图片存在，内容失败不能让整个公共 API 永久不可发现；
- 复用已声明兼容的 JS-Slash-Runner 能力，不修改第三方实现或耦合其私有事件命名。

## Decision

### D-001：全局发现与内容 readiness 分层

Accepted。

1. `waitGlobalInitialized('DaoyuanWorkshopAPI')` 完成只表示通过 Workshop Host ownership 校验的冻结
   facade 已安装。它不表示当前角色有 entry 或图片，也不表示当前 generation scan 成功。
2. Entry 与图片 readiness 分别由
   `DaoyuanWorkshopAPI.getEntry(): Promise<WorkshopEntryIndexEnvelopeV1>` 和
   `DaoyuanWorkshopAPI.getImages(): Promise<ImageIndexV2>` 表达。两者加入 Host 同一个当前
   generation attempt，返回完成时有效的冻结快照；不能返回索引时，按 D-007 与 D-008 拒绝可指导
   第三方恢复动作的公开错误码。
3. `initializeGlobal` 在 facade 可安全发现时使用；不得推迟到第一轮内容成功，也不得在每次角色切换
   时把 global initialization event 当作内容 generation event。
4. 同步 `images` Getter 被 current-only 替换，不保留 Promise Getter、`ready() + images`、alias、
   dual surface 或固定延时兼容示例。
5. JS-Slash-Runner 的 wait runtime 完成值按 `void` 使用；consumer 等待后读取 iframe 中代理到
   Tavern 主窗口的全局对象，不依赖声明中的泛型 Promise 返回值。

### D-002：Host 以 `runtime.api` 拥有 facade，bootstrap 唯一发布公共名字

Accepted。

1. Host 创建并冻结唯一 `DaoyuanWorkshopAPI`，将它作为显式只读 `api` 属性装入冻结的
   `DaoyuanWorkshopRuntime`。`runtime.api.open` 与 `runtime.open` 是同一个 closure。
2. Host 只直接挂载内部 `window.__DaoyuanWorkshopRuntime__`；不再直接写
   `window.DaoyuanWorkshopAPI`。
3. bootstrap 取得通过 owner contract 验证的 Runtime 后，调用
   `initializeGlobal('DaoyuanWorkshopAPI', runtime.api)`。这是公共名字的唯一安装路径。
4. `runtime.api` 取代现有非枚举 public-API-owner symbol，不同时保留 symbol、第二 facade 或另一条
   public-global writer。它是 controller/bootstrap 的 internal identity handoff；受支持的第三方入口仍
   只有 `window.DaoyuanWorkshopAPI`。
5. bootstrap 在 publisher 调用前拒绝 foreign public value，调用后 read back exact
   `runtime.api`。不能依赖 `initializeGlobal` 的无条件 set 覆盖 collision。
6. 为闭合 term source 早于 public API 的加载顺序，bootstrap 只在第一次 successful exact publication
   后发送一次既有的无 payload internal entry-state invalidation。same-value 重复 publish 与任何失败
   publication 都不发送；这不是新的 public discovery / subscription protocol。

### D-003：`initializeGlobal` 是必需宿主能力

Accepted。

仓库声明兼容的 JS-Slash-Runner 4.8.14 已提供 `initializeGlobal`。bootstrap 把它作为 required
capability，在 Host 安装副作用前验证；缺失、形状不符或同步执行失败均由 bootstrap owner 失败关闭。
不保留直接赋值 `window.DaoyuanWorkshopAPI` 的 fallback，因为该降级会让晚 consumer 偶然成功、早期
`waitGlobalInitialized` consumer 永久 pending，形成两种无法声明为同一契约的行为。

### D-004：`uninstall()` 终结当前 Runtime/API identity

Accepted。

1. 同一存活期内的重复 bootstrap 复用 exact live Runtime，调用 `registerBridge()` 后以同一
   `runtime.api` 再次调用 `initializeGlobal`。这个 same-value publish 是幂等的，不创建第二
   facade 或 Host。
2. `runtime.uninstall()` 先不可逆地标记当前实例 disposed，再只删除仍 exact-equal 于自己的
   `window.__DaoyuanWorkshopRuntime__` 和 `window.DaoyuanWorkshopAPI`；如果属性已被 foreign value
   替换，不删除 foreign owner。
3. 已保留的 `open` 永久 inert；旧 facade 上 pending 和未来的 `getEntry()` / `getImages()` 都必须
   reject 而不是
   永久 pending；旧 Runtime 上的 `registerBridge()` 必须拒绝 disposed 实例。任何保留引用都不能
   重新挂载或复活旧 identity。
4. 若 uninstall 时已有真实 mutation，Host module 继续以 exact owner 持有完成 terminal ACK 所需的旧
   Controller/session/port；ACK 前的新 install 在创建、挂载、订阅、scan 或 modal 副作用前失败关闭。匹配
   ACK 完成旧资源清理后才释放 owner。这个 owner 不是公共 global、可复活 tombstone 或第二状态机。
5. 之后的 bootstrap 创建全新的 frozen Runtime/API，再通过 `initializeGlobal` 发布新的公共
   identity。
6. controller entrypoint 改为导出显式的幂等 install function，bootstrap 每次注入的模块都 import 并
   调用它。因此即使 controller URL 已被 ESM cache 命中，也会重新执行 install decision；不依赖
   顶层一次性副作用、cache-busting URL 或可复活 tombstone。

### D-005：等待透明跟随最新 generation

Accepted。

1. Host 为当前内容 generation 持有一个共享 completion。同 generation 的并发 `getEntry()` 与
   `getImages()` 等待同一 completion，不会由公共调用发起额外 scan、轮询或 retry state machine。
2. generation A 被 B 替换时，Host 立即 settle A 的内部 completion。恢复的调用通过 attempt identity
   发现 A 已非 current，便在一个内部 loop 中继续等待 B。公共 API 不暴露
   `GENERATION_SUPERSEDED` 或要求第三方重试。
3. stale generation 即使稍后读取完成也不得发布或返回结果。一次成功的内容读取只在
   确认所等 completion 仍是 current 后返回递归冻结快照。
4. 当前 attempt 的 completion 直接保存 terminal 分类或成功的冻结 content snapshot，不再在
   completion 结束后从第二个 nullable 快照读取。Entry 与图片投影具有 D-008 规定的独立结果语义；
   当前及之后同 attempt 的调用得到稳定分类，不由任一公共方法自行重扫。
5. `uninstall()` 通过 disposed terminal settle 当前 completion，使 pending 和未来的 retained-facade 调用都
   有限结束。

### D-006：bootstrap failure 不扩展成第二公共协议

Accepted。

1. 不新增 bootstrap status global、failure event、伪 `DaoyuanWorkshopAPI`、`ready` Promise 或对
   JS-Slash-Runner 私有 event name 的调用。唯一发现契约仍是 `waitGlobalInitialized`，内容读取只由
   `getEntry()` 与 `getImages()` 表达。
2. bootstrap 在 bridge、Host 和 public-global 副作用前验证 required `initializeGlobal` capability 和 public name
   ownership。注入、Host install、publisher call 或 exact-identity readback 失败时，现有
   `runWorkshopTavernBootstrap` diagnostic owner 报告原始错误。
3. 首次 publisher 调用未完成时，bootstrap 只回收该次调用刚写入且仍 exact-equal 于
   `runtime.api` 的 public property；Host-owned 内部 Runtime 留作后续 bootstrap 的幂等重试点。已有
   exact publication 与 foreign replacement 都不被删除。
4. JS-Slash-Runner 的 wait 没有 failure/cancellation channel。需要 bounded discovery 的调用方在外层施加
   自己的 deadline；Workshop 不声称该 deadline 会取消 helper 内部 waiter。两个内容读取方法同样不
   内建通用 timeout。

### D-007：公共图片失败按第三方恢复动作分类

Accepted。

1. `getImages()` 只公开四个 current-only 错误码：可信结果没有图片为
   `WORKSHOP_IMAGES_EMPTY`，Workshop 数据不能安全生成完整 ImageIndex v2 为
   `WORKSHOP_IMAGES_INVALID`，宿主读取无法完成为 `WORKSHOP_IMAGES_READ_FAILED`，调用已终止旧
   facade 为 `WORKSHOP_API_STALE`。
2. 删除 `WORKSHOP_IMAGES_UNAVAILABLE`，不保留 umbrella code、alias、历史 reader 或双重错误面。
   Workshop 尚未上线，所有 producer、fixture、文档与 consumer 一次切换。
3. 公开错误只承诺 `code`。不公开内部 reason、stage、field、identifier、原始异常、`cause`、
   `retryable` 或可变 metadata；现有 console diagnostic owner 继续持有排查所需的内部错误。
4. Host 在读取信息仍完整的最窄边界完成一次分类。可信空结果不得和非法数据混合，分类失败不得降级为
   `empty`，任何失败都不得发布陈旧、部分或伪造的空索引。
5. supersession 仍按 D-005 在内部透明跟随，不增加公共错误。相同 attempt 的终态保持稳定；只有既有
   Host 生命周期事件能创建下一 attempt，公开 API 不新增 retry 方法或第二状态机。

### D-008：`getEntry()` 是批量 current-only entry snapshot

Accepted。

1. Workshop first-release facade 一次切换为精确冻结的 `open + getEntry + getImages` 三方法对象。
   `getEntry()` 不接收 identity，而是返回一个包含 `revision + workshopOrigin + entries` 的 current-only
   v1 Envelope；不保留旧两方法 owner reader、别名、兼容 wrapper 或第二 facade。
2. 每个 entry 只公开 `packageId + packageDisplayName + version + entryId + kind + displayName + primaryKeys`。
   `packageDisplayName` 来自同一受信 Installation Ledger package 的签名 mod / DLC 作品名；
   `primaryKeys` 只来自当前受控物理 Worldbook entry 的主 keys；其余字段来源只能是当前角色关联、
   Binding、Ledger、marker 与完整物理 inventory 闭合，且物理
   `enabled === true` 的受控 Character / Worldbook。Regex、控制词条、普通 Worldbook、disabled 或
   unmanaged entry 均不进入结果。
3. 不公开导航 URL、secondary keys、正文、Regex rule、本地图片字节、ReleaseDocument、Registry locator、
   mutation、安装控制或 session 信息。`workshopOrigin` 必须是规范 HTTP(S) origin；同 bundle 的 term
   source 只有在 codec 与 origin admission 成功后，才使用共享 route builders 从 origin 与 exact identity
   派生 canonical release / entry embed URL。完整内容继续由 exact embed route 固定 Registry snapshot 并
   重新验证签名 ReleaseDocument。
4. 合法空集合 resolve `entries: []`，不新增 `ENTRIES_EMPTY`。非法 ownership / Ledger / inventory 或
   entry index 拒绝 `WORKSHOP_ENTRIES_INVALID`，宿主读取失败拒绝
   `WORKSHOP_ENTRIES_READ_FAILED`，retained facade 仍拒绝 `WORKSHOP_API_STALE`。错误对象继续只承诺
   `code`。
5. `revision` 只是同一个 API identity 内的 entry metadata equality token。调用方不得跨 reload 持久化、
   比较大小或解释成时间；Envelope 及其嵌套对象、数组均递归冻结。
6. term source 接受合法 `entries: []` 时仍更新所见 API identity 与 revision。若当前 presentation 已经是
   Wiki-only，这次转换必须在 registry replacement、matcher compilation、popover cleanup 与 page
   reconciliation 之前结束，成为真正的 UI no-op；若它替换的是既有非空 Workshop overlay，则只执行
   一次必要的 overlay removal 后回到 Wiki-only。

### D-009：一个 scan 生成一个缓存的 content snapshot

Accepted。

1. `readWorkshopTavernRuntimeEntities()` 继续是唯一权威数据源。Host 每个 attempt 只执行一次 fresh
   scan，并在一次原子 materialization 中生成 entry index、Character random candidates 与图片结果；
   两个公共读取方法只等待 completion 中的内存快照，不扫描、不发网络请求、不 clone 或重建 index。
2. Entry 与 image 投影独立分类：无图 entry 仍由 `getEntry()` 返回，图片侧可为 empty；图片同名跨 kind
   冲突只使图片侧 invalid，不抹掉合法 entry identity；ownership / Ledger / inventory invalid 或宿主
   read failure 则阻断整个 content snapshot。
3. content runtime 至多保留一个规范化 projection cache。完整 entity + origin 签名精确相同时复用冻结
   snapshot；图片单独变化时，未变化的 entry metadata 仍复用原 entry index 与 `revision`。缓存只有在
   fresh scan 精确命中后才能重新发布，不能成为 pending / failure 的陈旧 fallback。

### D-010：mutation 终态必须重新闭合当前内容

Accepted。

1. Host 一旦收到真正进入 `mutating` 的状态，立即 supersede 写入前 content attempt；preflight 或确认
   零写入且从未进入 mutating 的失败不额外清空。
2. 成功 apply 与进入 mutating 后的任何 failure（包括 partial apply）都发起 fresh scan，并落入
   available / invalid / read-failed 当前终态。不能继续公开写入前的 entry、图片或随机候选。
3. Host 只用一个 `contentRefreshPending` boolean 合并 mutation 中的 chat changes，不建立队列或计数器。
   terminal 前的变化折叠进 mandatory terminal scan；terminal 后、该 scan 在途时的新变化先
   supersede 旧 attempt；terminal ACK 或 deferred bridge activation 最终只为最新 bridge / chat 状态发起
   一次 scan。
4. Scripts 可为同 bundle 的 term-widget 发出不携带数据的 internal entry-state event，但它只在 entry
   终态键变化时通知 consumer 重新调用公开 `getEntry()`；该事件不是第三方 subscription API，也不建立
   第二 generation owner、轮询器或 retry state machine。

## Rejected alternatives

- **内容首次成功后才初始化全局**：空 entry、无图片或扫描失败会永久阻塞 API discovery，`open()` 也被错误
  绑定到内容状态；角色切换后的新 generation 又无法由一次性信号表达。
- **保留同步 Getter，让第三方捕获异常后重试**：没有可靠完成信号，调用方只能固定 sleep、轮询或
  复制角色事件状态机。
- **异步 Promise Getter**：属性访问隐藏等待语义，可能被序列化/调试意外触发，也不能自然扩展调用
  生命周期。
- **`ready()` 后再读取同步 Getter**：两个操作之间可能开始新 generation，等待和读取不是原子操作。
- **仅用 `Promise.resolve(readImages())` 包装现有实现**：只改变错误载体，不等待后台 scan。
- **Host 先挂公共名字，再由 bootstrap 同值调用 `initializeGlobal`**：虽然仍是同一对象，但公共属性
  存在两个 writer；显式 `runtime.api` handoff 可以让标准 publisher 成为唯一安装路径。
- **保留 owner symbol 并让 bootstrap读取它**：可以维持 exact identity，却把新的正式 bootstrap
  handoff 隐藏在非枚举 marker 中；当前直接用 typed `runtime.api` 表达同一个内部关系。
- **Controller 直接依赖 `window.TavernHelper.initializeGlobal`**：把 JS-Slash-Runner host adapter
  反向带进 parent Runtime；publisher capability 应留在脚本 iframe bootstrap owner。
- **缺少 helper 时直接赋值降级**：无法唤醒已经等待的 consumer，产生加载顺序相关的双重契约。
- **`uninstall()` 后让 retained Runtime 经 `registerBridge()` 复活**：旧 Runtime 必须跨越 bootstrap owner
  重新发布 public global，否则会形成“内部 Runtime 已复活、公共 discovery 仍缺失”的半挂载状态。
  terminal identity 与显式 install function 更直接。
- **用时间戳或 query cache busting 强制重执行 controller 模块**：制造无界 module identity 和重复
  evaluation；一个可重复调用的 install export 已能直接表达需求。
- **generation 替换时向公共调用 reject 专用 superseded 错误**：Host 内部可用一个简单的
  identity-check loop 跟随新 attempt；向外暴露该状态反而要求每个第三方实现同样的 retry loop 和新错误
  分支。
- **generation A 被替换后仍返回 A 的结果**：可能把前一角色的 entry 或图片交给当前会话，违反现有
  generation guard 和失败关闭契约。
- **发布一个失败 facade 来唤醒 global waiter**：把不可用的值声明为“已初始化”，会破坏
  discovery 的含义，还要求所有调用者识别第二种 facade shape。
- **新增 Workshop bootstrap status global 或 failure event**：建立第二公共名字与状态机，但仍无法取消
  JS-Slash-Runner 已创建的 waiter；对 pre-launch 需求属于过度设计。
- **在内容读取方法内嵌固定 timeout**：Host 无法为所有第三方决定一个正确 deadline，并会把持续
  generation 变更与真实内容失败混为同一错误。
- **继续只使用一个 `WORKSHOP_IMAGES_UNAVAILABLE`**：把无图片、配置无效、宿主失败和旧 API 混成
  同一个恢复动作，迫使第三方依赖 message 或盲目重试。
- **按内部扫描模块和失败阶段继续细分错误码**：会把 ownership、ledger、Worldbook、bridge、session
  等实现结构变成公共契约；四个行动级分类已足以让第三方选择 fallback、用户修复、宿主恢复或重新发现。
- **为 entry 提供逐条异步 lookup 或每次调用重建 index**：会把同一 scan 拆成 N 次读取，使第三方看到
  混合 generation，并把 term discovery 的成本带进每次 DOM 扫描。
- **把内部 entry-state event 公开成 subscription API**：需要额外定义数据载荷、重放、顺序、uninstall
  和版本协议；当前第三方 snapshot 契约不需要第二个长期 lifecycle owner。
- **mutation failure 继续返回写入前缓存**：partial apply 已可能改变实际物理 inventory；旧缓存不再是
  当前事实，必须 fresh scan 后才能发布。

## Consequences

### Positive

- JS-Slash-Runner global helper 只负责它能可靠证明的 facade discoverability；
- 每个第三方调用以一次 `await getEntry()` 或 `await getImages()` 原子表达当前内容等待和读取；
- `open()` 在空 entry、无图或内容失败时仍可使用；
- Host 可以让并发调用共享既有 scan，并在角色切换时统一处理 stale generation；
- term-widget 可以从一个批量 entry snapshot 生成 Workshop overlay，同 revision 不重建 matcher 或重扫 DOM；
- 第三方可以仅凭稳定 `code` 区分无需重试、用户修复、宿主恢复和重新发现 API；
- 公共示例不再依赖固定 100ms 延时或一次性同步读取时机。

### Costs

- 第三方调用者必须经过两层不同语义的 await：先发现 facade，再按需读取当前 entry 或图片；
- 公共 API 从同步 Getter 改为 Promise method，现有调用代码必须原子更新；
- 内部 Runtime 新增显式 `api` ownership edge；虽然 parent 页面中的代码技术上可以访问它，但它不成为
  受支持的第三方入口；
- bootstrap 成为公共名字的唯一 publisher，并必须在调用前后执行 exact-identity/collision 检查；
- `uninstall()` 后的保留 Runtime/API 不再可复活；重装会分配新 identity，调用方必须经全局发现
  取得它；
- controller entrypoint 从顶层一次性安装改为 bootstrap 每次显式调用的 install function；
- JS-Slash-Runner 的 global helper 没有失败或取消通道；有界 discovery 是 consumer policy，不由
  Workshop 伪造第二契约；
- Host 需要显式 completion/supersession settlement，不能只用 generation number 丢弃旧返回值。
- 若角色或 bridge 连续变更，单次内容读取会跟随最新 generation，直到某个当前 generation 进入其
  success / failure / api-stale 终态；它不自带 deadline。
- 第三方需要处理所调用 projection 的行动级错误码；作为交换，不必理解内部读取阶段或解析错误。

## Decision log

| ID | 问题 | 状态 | 结果/推荐 |
| --- | --- | --- | --- |
| D-001 | global initialization 是否同时表示内容 readiness | Accepted | 否；它只表示 frozen facade 已安装，entry / 图片分别由两个 async snapshot 方法等待 |
| D-002 | facade mount、ownership check 与 `initializeGlobal` 的调用 owner | Accepted | Host 拥有 frozen facade；bootstrap 是唯一 publisher，并仅在首次成功 publication 后发送一次 internal source invalidation |
| D-003 | 缺少 `initializeGlobal` 时 fail closed 还是保留直接挂载 fallback | Accepted | 4.8.14 已提供；缺 capability 失败关闭，不提供 direct-assignment 降级 |
| D-004 | 重复 bootstrap、uninstall、重装的 publish/unpublish 语义 | Accepted | 存活期内 same-facade publish 幂等；uninstall 终结旧 identity，mutation drain 阶段阻止第二 Host，ACK 后创建并发布新 Runtime/API |
| D-005 | 当前 generation 的共享 completion 与 supersession | Accepted | 同 generation 共享 Host completion；等待在内部透明跟随最新 attempt，不向外暴露 retry 协议 |
| D-006 | bootstrap failure、无限 wait 与 consumer deadline | Accepted | 不增加公共 failure/status 协议；owner 报告失败，bounded wait 由 consumer 外层 deadline 表达 |
| D-007 | 图片失败按一个总码还是按第三方动作分类 | Accepted | 只公开 empty、invalid、read-failed、api-stale 四码；内部原因与 supersession 不外泄 |
| D-008 | `getEntry()` 是单条 lookup 还是批量 snapshot | Accepted | 唯一 batch current-only v1 identity/metadata Envelope；精确 eligibility、redaction 与三类错误，canonical links 由首方 term source 派生 |
| D-009 | entry、random 与图片是否各自扫描 / 缓存 | Accepted | 一次权威 scan 原子生成一个 content snapshot；projection 独立分类，entry revision 按 metadata 复用 |
| D-010 | mutating 后失败和 chat changes 如何闭合 | Accepted | 进入 mutating 即 supersede；一个 pending boolean 把变化合并进 terminal / ACK / deferred-bridge 后唯一最新 scan |

## What we give up

- 第三方不能把“全局变量存在”解释为“当前 entry 或图片一定存在”；必须调用对应异步方法取得内容终态。
- `getEntry()` / `getImages()` 不提供持续订阅；一次 resolve 的快照只代表该调用的线性化时点。
- `window.__DaoyuanWorkshopRuntime__.api` 作为内部 handoff 在同源父页面中技术上可见，但不是受支持的
  第三方入口；内部 Runtime 可以随 Workshop current-only 实现演进。
- 不为同步 `images` 调用方保留兼容入口；Workshop 尚未上线，所有 first-release producer、文档、fixture
  与 consumer 必须一次切换。

## Acceptance criteria

- consumer 早于或晚于 Workshop publisher 时，`waitGlobalInitialized` 都能发现 exact frozen facade；
- facade 只有 `open`、`getEntry` 与 `getImages`，且 `open` 继续复用 Host 同一 closure；
- 冷启动、角色 refresh、mutation-deferred rebootstrap、并发调用、失败、uninstall 与重装均有明确
  settlement，不出现陈旧返回或永久悬挂；
- entry 合法空集合 resolve 空数组；entry invalid/read-failed、图片 empty/invalid/read-failed 与 retained
  stale API 精确映射到各自公开错误码；同一 attempt 分类稳定，supersession 继续透明跟随，错误对象不
  携带内部原因或原始异常；
- 同一权威 scan 同时服务两个公共方法与随机候选；相同输入复用缓存，图片单独变化不推进 entry
  revision，公共调用不触发 scan 或 index rebuild；
- 进入 mutating 后的成功及失败都以 fresh scan 闭合；mutation 内 chat changes 合并后最多只保留一次
  最新 follow-up scan，partial apply 不泄漏写前 content snapshot；
- 首次成功 public API publication 唤醒先安装的 term source；重复/失败 publish 不发 internal event；
- 合法 empty revision 在 Wiki-only presentation 上不替换 registry、matcher，不关闭 popover 或 reconcile；
- JS-Slash-Runner-compatible 浏览器 fixture 验证真实父窗口属性、初始化事件和 iframe Getter，而不是
  预先注入假的 public global；
- Scripts focused/full tests、typecheck/lint、asset build、module boundaries 与相关浏览器验证通过；远端
  release、部署和真实 Tavern 验收仍需独立授权与证据。
