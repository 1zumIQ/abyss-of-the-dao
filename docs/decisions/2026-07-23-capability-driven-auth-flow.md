# ADR：能力驱动的认证计划与统一流程协调器

> 状态：Accepted（两个里程碑及首个 Wiki applause DPoP consumer 已实施）
>
> 日期：2026-07-23
>
> 权威规格：[`../architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md)
>
> 影响范围：Wiki、Workshop、Scripts/TauriTavern host adapter、`@daoyuan/auth`

## Context

当前认证实现已经分别支持顶层页面、普通 iframe、Storage Access、popup、Tauri 系统浏览器、external attempt 和 Partitioned Cookie，但这些路径把几组正交概念交织在同一个客户端状态机里：

| 维度 | 选项 |
| --- | --- |
| 使用场景 | 顶层页面、普通 iframe、Tavern iframe |
| 授权导航 | 同页跳转、popup、系统浏览器 |
| 凭据传输 | primary Cookie、当前嵌入上下文可回传的 embed Cookie、受限 DPoP consumer token |
| 流程生命周期 | 探测、授权、等待结果、建立凭据、验证、取消 |

结果是同一种生命周期被 popup、Storage Access 和 external flow 分别实现；网络错误、Cookie 不可用、OAuth 错误与 session 无效又容易被折叠成同一个“登录失败”。继续增加 Workshop/Tavern 分支，会让取消、超时、后台恢复和 stale async result 更难证明正确。

同时存在四项产品边界：

- Workshop 创作、私有资源、提交、审核、发布、角色和管理员能力允许使用当前 Tavern iframe 中完成实际往返的 Wiki embed Cookie，再由 Workshop profile/RBAC 判断权限；不得引入用户 Bearer/DPoP 分支。管理页面本身例外：`/workshop/admin/**` document 只允许顶层打开，但这不改变底层 Cookie principal、RBAC 或接口来源检查。
- Cookie 无法在当前嵌入上下文回传时，明确登记的低至中风险消费者接口可以
  保留 DPoP 兼容路径；公开 Registry 继续匿名。Workshop 当前运行时 consumer
  allowlist 为空；Patch 1 已确认的目标 allowlist 只增加
  `workshop.artifact-download.v1`，用于请求 Workshop 服务端为 current Registry
  中可安装的已发布 `.dymod` 签发短期 private Blob URL。canonical Workshop
  首跳以 `200` 专用能力 Envelope 返回；浏览器再以无 Cookie/Auth/DPoP headers
  的独立请求读取 Blob，不允许带 credential 的跨源自动 redirect。
- Embed Cookie 往返 probe 只证明 Cookie 能在当前上下文返回，不证明浏览器执行 CHIPS 分区隔离，也不证明顶层父页面身份或可信度。产品接受旧实现可能把它作为普通第三方 Cookie 保存，以及任意父页面对创作、审核和发布界面的点击劫持、视觉覆盖、输入诱导与宿主控制风险；不增加父页面 allowlist 或 frame attestation。管理页面通过浏览器原生反嵌入响应头单独收紧，不把该限制伪装成父页面身份认证。
- 主站退出不枚举其它 CHIPS 分区，也不增加服务端撤销状态；不可见 primary Cookie 的 Tavern 分区可以继续拥有完整 Workshop 管理权限直到固定 30 天会话到期。这是为避免引入撤销存储、跨分区同步与每请求撤销检查复杂度而接受的产品权衡。

操作系统、浏览器和版本信息可以帮助诊断，但不能可靠证明某个 WebView 实例的 Cookie、Storage Access、popup 或 native bridge 能力。把版本表直接写进业务状态机会让兼容分支持续膨胀。

## Considered options

### 1. 继续在现有 `AuthProvider` 中追加条件分支

拒绝。它能快速处理单个症状，却继续复制流程生命周期，并让一个 transport 的失败意外触发另一个 transport。

### 2. 完全推倒重写认证

拒绝。现有 OAuth state、PKCE、Cookie、popup、external attempt、Storage Access 和错误语义已经有生产行为与安全边界；big bang 会同时改变协议、状态机和 UI，难以建立等价证据。

### 3. 建立按操作系统、浏览器和版本枚举的全知 `AuthStrategy`

拒绝。UA/WebView 版本不是运行时能力证明，同一版本还会受宿主配置、浏览器策略和 feature flag 影响。版本矩阵只能用于测试和诊断，不能决定核心鉴权路径。

### 4. 能力驱动的计划选择器、单一协调器与可替换 adapters

接受。先用无权限能力探测选择会话传输，再由同一个流程协调器执行；各平台差异被限制在小型 adapter 中。

## Decision

### 1. 只拆三个责任

认证客户端逐步收敛为：

1. `AuthPlanPolicy`：无 I/O 的纯函数，只根据 surface、权限等级和实际 capability 选择导航与会话传输。
2. `AuthFlowCoordinator`：唯一的通用流程，只管理阶段、取消、截止时间和 stale result。
3. 小型 adapters：负责能力探测、浏览器/外部导航和会话建立，不拥有全局 UI 状态。

这不是新建一个通用认证框架。可执行类型、错误语义和精确 surface/route 矩阵只维护在权威认证规格中；ADR 不复制第二份协议。

Wiki 与 Workshop 已经是同一浏览器 origin 下的两个真实认证客户端，因此稳定的非 React 客户端内核提取到显式子路径 `@daoyuan/auth/browser`。模块依赖方向固定为：

```text
Wiki / Workshop app-local wrapper
        ↓
@daoyuan/auth/browser public facade
        ↓
coordinator → pure policy
        ↓
narrow ports → browser / same-origin Wiki HTTP / host adapters
        ↓
@daoyuan/auth/contracts
```

`browser` 只公开单一流程 facade、不可变状态/结果类型和最小 ports；policy、coordinator、穷尽 failure presenter、默认 adapters 与状态转换保持包内高内聚模块，不通过深路径分别暴露成可任意拼装的框架。core 不读取 React、Next、全局 UA、Cookie、Redis 或 Workshop 数据库；浏览器与网络副作用只能存在于对应 adapter。Wiki 与 Workshop wrapper 不重新实现状态机、错误分类/文案/恢复动作、popup/grant/bootstrap 或 session confirmation。

`AuthPlan` 使用必要的判别分支：Cookie plan 不携带 consumer policy；DPoP plan 必须携带从服务端登记表派生的 `ConsumerPolicyId`，不能使用任意 `string`。纯 policy 选择 DPoP 时密钥尚未生成，因此 plan 不携带 `jkt`；运行时绑定属于 adapter 和版本化 attempt。

结果通知属于导航 adapter：redirect 使用当前上下文，popup 可以 best-effort 同时通知 opener 与同源 BroadcastChannel，external browser 使用现有 attempt 轮询。它们只是同一结果的交付方式，不是 policy capability，也不产生另一套 fallback 状态机。

### 2. 会话传输在授权前选定

协调器先运行短期、无身份、无权限的 embed Cookie 往返 probe，再调用 policy。往返成功的唯一安全含义是“服务端发出的 Cookie 能在当前嵌入上下文后续请求中返回”；即使响应带有 `Partitioned` 属性，也不据此声称浏览器真正执行跨站分区隔离。旧实现忽略该属性并按普通第三方 Cookie 保存时同样属于“可回传”。操作系统、浏览器、WebView 版本和 native 配置只用于诊断或提前识别明确不可用，不能替代实际往返。

协调器总是先验证现有 credential；已有合法 session 时不运行 probe。只有用户明确发起新的登录且当前 credential 不可用时才探测。Probe 结果不跨 attempt 缓存、不写 Web Storage/IndexedDB/额外 Cookie、module/global cache 或服务端 capability 状态；同一 active generation 只合并一个 in-flight 请求，终止后丢弃，下一次明确登录重新探测。

只有合法当前 probe Envelope 明确确认 Cookie 未回传，或经精确 bridge/source/config 校验的官方宿主明确报告不支持，才能产生 `capability-unavailable` 并在 OAuth 前选择另一种允许的会话传输。`unknown` 不是可见错误码；断网、deadline、`5xx`、非 JSON、非法/未来 schema、`400/401/403` 与其它状态必须保留各自的 `stage + reason`，显示对应文案并停在认证前，不能折叠成笼统“无法确认”，也不能选择 DPoP。网络错误只重试当前阶段，OAuth、权限、来源和 schema 错误直接失败。开始 OAuth 后 Cookie/DPoP 不再互换，Cookie 建立或最终验证失败也不能兑换 DPoP。

选中 DPoP plan 后，adapter 才生成不可导出 key，并以 `attemptId + consumerPolicyId + jkt` 创建一次性绑定 attempt。该 attempt 在 HTTP、Redis 与 OAuth state 中统一使用 `{ schemaVersion: 1, data: ... }` Envelope 和同一个 Zod codec，未知未来版本失败关闭。callback 必须消费同一个 attempt；服务端按 `consumerPolicyId` 登记表决定精确 method/path、audience、scope、TTL、配额和限流，客户端不能提交这些策略值。Token 写入登记值和 `cnf.jkt`，资源服务器同时验证 policy、token 与 proof。DaoYuan 是 consumer token 签发者，Discord 只是上游身份提供方，因此绑定保存在 DaoYuan 自己的 OAuth state/attempt，不要求 Discord 支持 `dpop_jkt`。

同页 redirect 会销毁当前页面中的不可导出 DPoP key，因此 DPoP plan 禁止使用 redirect，也不为此把 key 持久化到 IndexedDB 或其它客户端存储。浏览器 DPoP 只能使用保留原页面执行上下文的 popup；popup 被拦截时返回类型化导航错误，提示用户允许弹窗或改用顶层登录，不自动切换导航或 credential。Tauri external flow 只有在原 WebView 保持存活并继续持有 key、轮询同一个绑定 attempt 时才允许使用系统浏览器。

### 3. 风险边界保持简单

精确 surface policy 只见权威认证规格。原则是：

- Cookie 能回传时，使用共享 Wiki Cookie 登录并生成 Workshop Discord principal，再由 Workshop profile/RBAC 判断实际权限。
- 同一请求同时带有两个有效但账户不同的 primary/embed Cookie 时，primary 固定代表当前浏览器账户并胜出；不增加冲突状态或双 profile 查询。显式 adoption 把 primary 同步到当前可见 embed 分区，普通读取不写 Cookie，也不触碰其它顶层分区。
- Cookie 不能回传时，公开内容继续匿名；显式登记的低至中风险 consumer
  endpoint 可以选择 DPoP，但 DPoP 不能转换为 `WorkshopActor`。当前运行时
  Workshop allowlist 为空，唯一 consumer 是 Wiki applause；Patch 1 目标增加
  `workshop.artifact-download.v1`，且只授权 canonical Workshop 服务端签发
  endpoint，不直接授权 Blob provider、未发布内容或其它 Workshop route。
  应用按稳定 Cookie/DPoP subject 对 `GET + HEAD` 合计执行独立 `120/60s`；
  Workshop Project 的 `IP+JA4 50/10s` edge limit 与环境 emergency stop 只是
  前置成本/运维边界，不进入 Auth policy 或 grant。
- Cookie 不能回传时，Workshop 创作、私有资源、提交、审核、发布、角色和管理员能力禁止 DPoP，必须显示明确错误并要求用户打开精确顶层 Workshop 页面。
- Embed Cookie 往返 probe 和同源 iframe 请求都不证明 CHIPS 隔离或父页面可信；产品接受普通第三方 Cookie、任意父页面控制和点击劫持创作、审核与发布界面的风险，不增加新的父页面信任状态。
- `/workshop/admin/**` 的所有 document 响应必须同时包含 `Content-Security-Policy: frame-ancestors 'none'` 与 `X-Frame-Options: DENY`；已有 CSP 合并 `frame-ancestors` 指令，不能用第二个 CSP header 覆盖其它指令。嵌入界面的管理入口使用受约束相对 URL、`target="_blank"` 与 `rel="noopener noreferrer"` 打开新的顶层 Workshop 页面，不替换 Tavern 宿主页面。两个响应头和新顶层链接只负责阻止管理 UI 被嵌入，不能替代 Cookie 验证、每请求 RBAC、同源 mutation guard 或精确接口来源检查。
- 新顶层 Workshop 只使用其可见的 primary Cookie；原 Tavern 分区的 embed Cookie 不经 opener、message、URL grant、Cookie 复制或新 relay 提升为 primary。缺少 primary 时由新页面调用 Wiki 顶层登录并返回精确管理路径，然后重新执行 RBAC。

### 4. 所有权与提取时机

Coordinator 只依赖 adapter ports，不读取 UA、不直接调用 React、不拼 OAuth URL、不写 Cookie、不访问 Redis，也不实现 Workshop RBAC。`AuthPlanPolicy`、`AuthFlowCoordinator`、统一失败类型和 browser-safe adapter contracts 归 `@daoyuan/auth/browser`；Wiki 与 Workshop 通过同一个 facade 消费，不能分别维护 fork。Wiki 继续独占 Discord provider、OAuth start/callback、PKCE、attempt/grant 存储、same-origin Auth HTTP route、Cookie writer 和 consumer token routes；共享浏览器客户端只是这些 Wiki 路由的调用方，不成为认证 authority。Scripts 只拥有受约束的 host navigation port；Workshop 拥有自己的 Cookie reader、profile/RBAC 和 route policy。

只有纯呈现进入 `@daoyuan/ui/account-settings-dialog`：该组件只接收展示 DTO、文案和动作，不读取 session、不发起 OAuth、不写 Cookie，也不执行 policy。非 React 认证内核进入 `@daoyuan/auth/browser`，两者不能互相依赖。Wiki 与 Workshop 各自保留轻量 wrapper；登录按钮调用共享 facade，facade 再调用 Wiki 拥有的认证入口。主域名 `/workshop/**` 与 Wiki 是同一浏览器 origin 下的两个 Multi-Zone delivery unit，因此调用入口不得硬导航或重新加载当前 Workshop document；原 iframe、页内内存状态与顶层 Cookie 分区必须保持不变，embed Cookie 的最终 bootstrap/确认落在该原分区。认证完成后，Workshop 必须重新权威读取共享会话，再按自己的 profile/RBAC 生成 actor 和判断权限；直接 Workshop upstream origin 不属于此用户入口契约。

共享包不拥有任何 app shell、Dialog 开关、toast、Workshop return route 选择、profile 或 RBAC。纯 presenter 根据类型化 failure 与已选 surface/transport 统一返回 severity、精确中文文案和语义恢复动作；wrapper 只能选择 toast、Dialog 或页内位置并渲染 actions，需要执行的重试、重新登录或顶层打开必须回到 facade 的受限 command，不得覆盖文案、合并分类或自行导航任意 URL。app wrapper 只把 surface、受约束 `returnTo`、host navigation port 和类型化状态交给 facade/UI；不得传入任意 OAuth URL、scope、Cookie 值或自定义状态转换。没有第二个实现、服务定位器、插件注册表或通用依赖注入容器。

### 5. 接受跨分区退出限制

退出只清除当前上下文可见的 primary 与 embed Cookie。浏览器无法枚举、且当前不支持或不可见 primary Cookie 的其它 Tavern CHIPS 分区，可能继续拥有创作、审核、发布、角色和管理员权限，直到固定 30 天 Cookie 到期或在该分区再次登录/退出时被覆盖。产品再次确认接受这一限制，以保持认证服务无额外撤销状态，并避免撤销存储、跨分区同步与每请求查询的复杂度；不增加服务端撤销表、`sessionKey` 撤销标记、每请求撤销检查或跨分区同步协议。

“操作系统 × 浏览器 × 版本”只用于测试和诊断。确有必要的临时处理留在对应 adapter，并有明确删除条件；核心 policy 不读取兼容版本表。

## Consequences

- redirect、popup、external browser、Cookie 和 DPoP 共用同一个生命周期、取消与超时语义，不再各自复制状态机；共享生命周期不表示任意 credential 都能使用任意导航，DPoP 明确排除同页 redirect。
- 导航结果通知留在 adapter 内，不再形成单独的策略维度或 adapter 链。
- 探测会增加一次无权限往返；它换来在授权前确定 transport，避免用户完成 OAuth 后才试探性降级。
- Probe 不在页面、浏览器或服务端保留 capability cache；每次新的显式登录使用当前事实，同一 active generation 内仅合并重复请求。
- 网络抖动不会把 Cookie 流程偷偷切换为 token；可恢复重试与安全降级具有不同语义。
- Probe 的网络、deadline、服务端、HTTP 与解码故障保留稳定低基数错误码和阶段，UI 按分类给出不同原因与下一步；主动取消不伪装成任何故障。
- DPoP 的 key/proof/token 复杂度只在首个真实低至中风险 endpoint 出现时实现，不进入 Workshop 高风险业务服务。
- DPoP plan 保留服务端登记的 consumer policy，运行时 key 只与该 plan 的同一个 attempt 绑定；客户端不成为 audience/scope 的策略事实源。
- Wiki 与 Workshop 使用同一个 `@daoyuan/auth/browser` facade；共享的是认证生命周期和协议客户端，不是 React UI、Discord provider、Cookie authority 或 Workshop 权限逻辑。
- 所有认证失败由同一个纯 presenter 穷尽映射为稳定分类、精确文案和受限恢复动作；各 app 只决定呈现位置，不能产生语义漂移。
- primary 与 embed 账户不一致时不建立新的冲突模型；primary 优先，当前 embed 分区只在显式 adoption 时向 primary 收敛。
- 从嵌入页面打开的新顶层 Workshop 不继承或兑换 Tavern embed Cookie；缺少 primary 时重新执行 Wiki 顶层登录，保持 `noopener` 且不增加接力状态。
- 不提供跨 CHIPS 分区的即时退出，即使剩余分区持有 Workshop 管理权限，也是有意接受的兼容取舍。
- 不证明或限制 Workshop iframe 父页面身份；创作、审核和发布界面的点击劫持与宿主控制风险由产品显式接受，管理 document 则通过 `frame-ancestors 'none'` 与 `DENY` 禁止嵌入。
- external Cookie result v1 保持 Cookie-only；DPoP 使用独立版本化
  attempt/result。当前运行时只为 Wiki applause consumer 签发受限凭据；
  DPoP v2 + Patch 1 的目标批次可以额外为
  `workshop.artifact-download.v1` 签发 policy-scoped token。Workshop principal
  已按 primary 优先、embed fallback 执行，管理 document 额外要求 primary；
  Workshop 除已发布 artifact 服务端签发 endpoint 外不接受 DPoP。

## Migration

迁移分成两个独立里程碑，不能在同一“重构”变更中混合验收：

1. **结构等价里程碑**：用 characterization tests 锁住当前 redirect、popup、Storage Access 和 external attempt 的成功、取消、网络错误、超时、后台恢复与来源拒绝行为；在 `@daoyuan/auth/browser` 内建立纯 policy、唯一 coordinator、窄 ports 与单一 facade，先让 Wiki wrapper 迁入并证明等价，再删除 Wiki 旧分支。此里程碑不得加入 probe、改变 Cookie source policy、让 Workshop 接受 embed principal 或实现 DPoP。
2. **策略变更里程碑**：在结构等价基线稳定后让 Workshop wrapper 使用同一个 facade，加入 embed Cookie 往返 probe，并按“可回传 Cookie / 匿名公开内容 / allowlisted DPoP consumer / 高风险顶层 Workshop”决策树改变 source/risk policy。Workshop embed principal、原 document/内存状态保留、管理 document 的双重反嵌入响应头与顶层链接、对应 route drift/RBAC/来源检查回归及已接受限制在此里程碑单独验收。

本地实施已依次完成结构等价里程碑，以及策略里程碑的共享 Workshop wrapper、Cookie probe、Cookie source policy、管理 document 边界和首个 `wiki.applause.v1` DPoP consumer。该 policy 的精确资源、audience、scope、TTL、proof/replay、配额与限流只在权威认证规格和服务端登记表维护；DPoP 继续通过相同 facade 和窄 adapter port 接入，没有第二套 token coordinator。

DPoP 最小测试锁定五个不变量：Cookie plan 没有 `consumerPolicyId`；没有已登记 policy 时无法构造 DPoP plan；DPoP plan 不能选择同页 redirect，popup 被拦截时也不能持久化 key 或自动降级；callback 的 policy 或 `jkt` 与 attempt 不一致时失败关闭；token 的 method/path、audience、scope、TTL、配额和限流只能来自服务端登记表。
