# ADR：分离 Workshop 公共 API 全局发现与图片 generation readiness

> 状态：Implemented
>
> 日期：2026-08-27
>
> 设计规格：
> [`../compose/spec/workshop-public-api-readiness.md`](../compose/spec/workshop-public-api-readiness.md)
>
> 演进自：
> [`../compose/spec/workshop-runtime-public-images-api.md`](../compose/spec/workshop-runtime-public-images-api.md)

## Context

Workshop controller 在 SillyTavern 父窗口安装冻结的 `window.DaoyuanWorkshopAPI`，当前 facade 包含
`open()` 与同步 `images` Getter。安装或角色变化会先清空图片快照，再异步扫描当前角色的
ownership、Worldbook、Regex 与 durable ledger；因此 facade 可以已经存在而图片尚未就绪。同步
Getter 在这段窗口立即抛出 `WORKSHOP_IMAGES_UNAVAILABLE`，一次性初始化的第三方脚本如果没有可靠
重试就会丢失本次图片。

JS-Slash-Runner 4.8.14 已提供 `initializeGlobal` 和 `waitGlobalInitialized`。publisher 把值写入
Tavern 主窗口后发出一次 `global_<name>_initialized`；consumer 先检查主窗口属性，不存在时等待该
事件，并在自己的 iframe 定义动态 Getter。当前 Workshop 直接写父窗口全局但不发事件，所以后加载
consumer 可以立即发现，先开始等待的 consumer 却没有完成信号。

这个 helper 只表示全局名称出现。它不校验 Workshop owner，不传播初始化失败，不处理
uninitialize，也不了解图片 refresh generation。图片 readiness 是可重复的动态内容状态，不能由
一次性全局初始化事件拥有。

## Decision drivers

- 第三方脚本无论早于还是晚于 Workshop bootstrap，都能通过 JS-Slash-Runner 的标准机制发现 API；
- facade discovery、Host lifecycle 与图片 generation 各有唯一 owner，不创建第二状态机；
- refresh 继续失败关闭，不暴露陈旧、部分或非法空图片索引；
- Workshop first-release 公共闭包使用一个 current-only 契约，不承担 alias 或双入口兼容成本；
- `open()` 不依赖图片存在，内容失败不能让整个公共 API 永久不可发现；
- 复用已声明兼容的 JS-Slash-Runner 能力，不修改第三方实现或耦合其私有事件命名。

## Decision

### D-001：全局发现与图片 readiness 分层

Accepted。

1. `waitGlobalInitialized('DaoyuanWorkshopAPI')` 完成只表示通过 Workshop Host ownership 校验的冻结
   facade 已安装。它不表示当前角色有图片，也不表示当前 generation scan 成功。
2. 图片 readiness 只由 `DaoyuanWorkshopAPI.getImages(): Promise<ImageIndexV2>` 表达。
   `getImages()` 加入 Host 当前 generation 的 scan，返回完成时有效的冻结快照，或在无图、非法、
   失败等 terminal 状态 reject `WORKSHOP_IMAGES_UNAVAILABLE`。
3. `initializeGlobal` 在 facade 可安全发现时使用；不得推迟到第一轮图片成功，也不得在每次角色切换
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
3. 已保留的 `open` 永久 inert；旧 facade 上 pending 和未来的 `getImages()` 都必须 reject 而不是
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

1. Host 为当前内容 generation 持有一个共享 completion。同 generation 的并发 `getImages()` 等待
   同一 completion，不会由公共调用发起额外 scan、轮询或 retry state machine。
2. generation A 被 B 替换时，Host 立即 settle A 的内部 completion。恢复的调用通过 attempt identity
   发现 A 已非 current，便在一个内部 loop 中继续等待 B。公共 API 不暴露
   `GENERATION_SUPERSEDED` 或要求第三方重试。
3. stale generation 即使稍后读取完成也不得发布或返回结果。一次成功的 `getImages()` 只在
   确认所等 completion 仍是 current 后返回递归冻结快照。
4. 当前 scan 成功时先原子发布快照，再 settle completion。无图、歧义、非法内容或读取失败则
   记录该 generation 的 terminal unavailable 并 settle；当前及之后同 generation 的调用都 reject
   `WORKSHOP_IMAGES_UNAVAILABLE`，不由 `getImages()` 自行重扫。
5. `uninstall()` 通过 disposed terminal settle 当前 completion，使 pending 和未来的 retained-facade 调用都
   有限结束。

### D-006：bootstrap failure 不扩展成第二公共协议

Accepted。

1. 不新增 bootstrap status global、failure event、伪 `DaoyuanWorkshopAPI`、`ready` Promise 或对
   JS-Slash-Runner 私有 event name 的调用。唯一发现契约仍是 `waitGlobalInitialized`，唯一内容
   readiness 契约仍是 `getImages()`。
2. bootstrap 在 bridge、Host 和 public-global 副作用前验证 required `initializeGlobal` capability 和 public name
   ownership。注入、Host install、publisher call 或 exact-identity readback 失败时，现有
   `runWorkshopTavernBootstrap` diagnostic owner 报告原始错误。
3. 首次 publisher 调用未完成时，bootstrap 只回收该次调用刚写入且仍 exact-equal 于
   `runtime.api` 的 public property；Host-owned 内部 Runtime 留作后续 bootstrap 的幂等重试点。已有
   exact publication 与 foreign replacement 都不被删除。
4. JS-Slash-Runner 的 wait 没有 failure/cancellation channel。需要 bounded discovery 的调用方在外层施加
   自己的 deadline；Workshop 不声称该 deadline 会取消 helper 内部 waiter。`getImages()` 同样不
   内建通用 timeout。
5. 公共图片失败保持一个 `WORKSHOP_IMAGES_UNAVAILABLE` 代码；无图、扫描失败与已 disposed 的
   retained facade 都以该终态结束。supersession 按 D-005 在内部跟随，不新增公共错误分支。

## Rejected alternatives

- **图片首次成功后才初始化全局**：无图片或扫描失败会永久阻塞 API discovery，`open()` 也被错误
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
- **generation A 被替换后仍返回 A 的结果**：可能把前一角色的图片交给当前会话，违反现有
  generation guard 和失败关闭契约。
- **发布一个失败 facade 来唤醒 global waiter**：把不可用的值声明为“已初始化”，会破坏
  discovery 的含义，还要求所有调用者识别第二种 facade shape。
- **新增 Workshop bootstrap status global 或 failure event**：建立第二公共名字与状态机，但仍无法取消
  JS-Slash-Runner 已创建的 waiter；对 pre-launch 需求属于过度设计。
- **在 `getImages()` 内嵌固定 timeout**：Host 无法为所有第三方决定一个正确 deadline，并会把持续
  generation 变更与真实内容失败混为同一错误。

## Consequences

### Positive

- JS-Slash-Runner global helper 只负责它能可靠证明的 facade discoverability；
- 每个第三方调用以一次 `await getImages()` 原子表达当前内容等待和读取；
- `open()` 在无图或图片失败时仍可使用；
- Host 可以让并发调用共享既有 scan，并在角色切换时统一处理 stale generation；
- 公共示例不再依赖固定 100ms 延时或一次性同步读取时机。

### Costs

- 第三方调用者必须经过两次不同语义的 await：先发现 facade，再读取当前图片；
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
- 若角色或 bridge 连续变更，单次 `getImages()` 会跟随最新 generation，直到某个当前 generation
  进入成功、unavailable 或 disposed 终态；它不自带 deadline。

## Decision log

| ID | 问题 | 状态 | 结果/推荐 |
| --- | --- | --- | --- |
| D-001 | global initialization 是否同时表示图片 readiness | Accepted | 否；它只表示 frozen facade 已安装，图片唯一由 `getImages()` 等待 |
| D-002 | facade mount、ownership check 与 `initializeGlobal` 的调用 owner | Accepted | Host 以 frozen `runtime.api` 拥有唯一 facade；bootstrap 是公共名字的唯一 publisher |
| D-003 | 缺少 `initializeGlobal` 时 fail closed 还是保留直接挂载 fallback | Accepted | 4.8.14 已提供；缺 capability 失败关闭，不提供 direct-assignment 降级 |
| D-004 | 重复 bootstrap、uninstall、重装的 publish/unpublish 语义 | Accepted | 存活期内 same-facade publish 幂等；uninstall 终结旧 identity，mutation drain 阶段阻止第二 Host，ACK 后创建并发布新 Runtime/API |
| D-005 | 当前 generation 的共享 completion 与 supersession | Accepted | 同 generation 共享 Host completion；等待在内部透明跟随最新 attempt，不向外暴露 retry 协议 |
| D-006 | bootstrap failure、无限 wait 与 consumer deadline | Accepted | 不增加公共 failure/status 协议；owner 报告失败，bounded wait 由 consumer 外层 deadline 表达 |

## What we give up

- 第三方不能把“全局变量存在”解释为“当前图片一定存在”；必须调用异步方法取得内容终态。
- `getImages()` 不提供持续订阅；一次 resolve 的快照只代表该调用的线性化时点。
- `window.__DaoyuanWorkshopRuntime__.api` 作为内部 handoff 在同源父页面中技术上可见，但不是受支持的
  第三方入口；内部 Runtime 可以随 Workshop current-only 实现演进。
- 不为同步 `images` 调用方保留兼容入口；Workshop 尚未上线，所有 first-release producer、文档、fixture
  与 consumer 必须一次切换。

## Acceptance criteria

- consumer 早于或晚于 Workshop publisher 时，`waitGlobalInitialized` 都能发现 exact frozen facade；
- facade 只有 `open` 与 `getImages`，且 `open` 继续复用 Host 同一 closure；
- 冷启动、角色 refresh、mutation-deferred rebootstrap、并发调用、失败、uninstall 与重装均有明确
  settlement，不出现陈旧返回或永久悬挂；
- JS-Slash-Runner-compatible 浏览器 fixture 验证真实父窗口属性、初始化事件和 iframe Getter，而不是
  预先注入假的 public global；
- Scripts focused/full tests、typecheck/lint、asset build、module boundaries 与相关浏览器验证通过；远端
  release、部署和真实 Tavern 验收仍需独立授权与证据。
