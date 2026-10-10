# Discord 账户认证规格

状态：2026-09-26 单一权威规格。共享 browser facade、统一协议与声明确认、能力驱动 Cookie/DPoP policy、Workshop Cookie source policy 与管理 document 边界已在当前源码实施。普通浏览器 Cookie 登录保留 [`applause-popup-login-flow.md`](../compose/spec/applause-popup-login-flow.md) 的原生 POST 与会话续接；统一设置入口、普通 iframe consumer 选路和延迟宿主能力发现按 [`unified-capability-login.md`](../compose/spec/unified-capability-login.md) 修订。某个运行环境是否已生效，仍必须同时核对对应 Wiki/Workshop 部署和匹配的 Scripts 资产发布记录，不能仅从仓库源码推断。标记“未来”或“迁移验收”的条款仍不是已上线能力。人物点赞额度的计数语义见 [`applause-counter-spec.md`](./applause-counter-spec.md)，架构决策与迁移理由见 [`2026-07-23-capability-driven-auth-flow.md`](../decisions/2026-07-23-capability-driven-auth-flow.md)。

## 1. 目标与边界

- Discord 账户替代浏览器指纹，成为人物点赞自然日额度的唯一用户身份。
- 未登录用户仍可浏览 Gallery、人物、Lore 与公开榜单；只有人物点赞写入和额度读取要求登录。
- OAuth2 固定且仅申请 `identify`，只使用账户标识、昵称和头像。Discord 可能按独立持久化的历史授权返回 `guilds`、`email` capability 或 email 字段；服务不使用、不保存 email，不调用服务器列表 API，也不做服务器成员限制。
- 不以邮箱、账号年龄、MFA 或其他 Discord 账户属性设置门槛。
- 不保存单次点赞事件、时间戳或长期个人点赞历史，不公开点赞者身份，不新增用户事件表或行为日志。额度系统只临时保存到北京时间零点失效的账户总量与按角色聚合量。
- 退出只清除 DaoYuan 会话，不撤销 Discord 授权。

## 2. 用户界面

### 2.1 Gallery 设置入口

Gallery 右上角 Action Drawer 增加“设置”按钮。它打开不改变 URL、history 或路由状态的设置 Dialog。

设置 Dialog 是未来站点设置的容器，当前只有“账户”一个分区：

- 桌面端使用左侧分区导航；移动端使用顶部选择器。
- 不渲染尚未实现的占位分区。
- 真实 Cookie 会话显示 Discord 头像与展示名；只有当前有效的 applause consumer 授权时显示通用“Discord 已连接”，不虚构头像、用户名或 Cookie session。两者共用一个连接状态、`赞数`、剩余额度说明和退出按钮，不再同时显示另一套登录入口。
- 未连接时显示权限说明与“使用 Discord 登录”。
- Wiki 与 Workshop 的所有登录入口都展示同一当前版本的唯一《协议与声明》。该文件集中承载风险与责任边界、投稿所需的有限内容许可，以及个人信息处理的必要告知，不再提供独立用户协议或隐私政策。原生 checkbox 默认未选中，未确认时登录动作禁用；确认后才可在同一次用户激活中启动现有认证流程。checkbox 不持久化，每次新登录都重新确认。
- 公开协议与声明按法律告知需要列明运营主体、联系渠道、信息类别、用途、保存期限，以及协助处理信息的第三方类别；用户主动选择的登录服务可以直接列名。不得公开内部存储引擎、鉴权协议、供应商连接关系、环境变量、密钥名称或安全参数。
- Wiki、Workshop 及其登录入口不向中国大陆地区提供服务；Production 与 Preview 的 Wiki 用户入口均由站点地理访问规则限制识别为 CN 的请求。协议与声明不以中国大陆法律、法院或特定未成年人年龄作为默认适用口径。
- 权限说明必须明确：当前只申请 `identify` 并使用 Discord 基础资料确认账户；历史授权附带的邮箱与服务器列表 capability 不会使用或保存；不记录单次点赞事件或长期个人点赞历史。
- 打开设置时由共享 credential owner 恢复 Cookie 会话或当前有效的 applause consumer 授权；只有已连接时才懒加载当日额度。同一 page session 的额度读取继续去重。
- 从设置发起的登录、取消、失败和退出都留在同一 Dialog；错误复用共享 presenter，不自动重试。持久凭据退出失败必须保持可见并提供重试，过期或被替换的授权不能继续显示为已连接。

### 2.2 点赞触发的轻量登录 Dialog

Gallery 人物卡片、站内人物 Modal、独立人物页和人物 embed 共用轻量登录 Dialog：

- 只在未确认会话的用户实际点击点赞后出现，不在首屏或页面挂载时主动索要登录。
- 第一次点击先进行会话检查，按钮进入忙碌状态；检查期间不乐观增加计数。
- 未登录时丢弃这次点赞意图并显示说明、关闭按钮和“使用 Discord 登录”。
- OAuth 必须由用户第二次明确点击启动。登录成功后不重放原点赞。
- 成功时自动关闭轻量 Dialog，并显示 toast“Discord 已连接”。
- 会话过期导致写入返回 `401` 时，撤回未确认增量、清空待写批次并显示“登录已过期”；不自动重试。
- OAuth 取消或失败后回到来源页面，在原 Dialog 内显示错误；不自动重试、不显示失败 toast。

设置 Dialog 与轻量登录 Dialog 是两个独立组件。人物 embed 不提供设置或退出入口；Lore embed 没有点赞入口。

## 3. 认证编排与 OAuth2 流程

### 3.1 能力驱动的统一认证编排

#### 3.1.1 正交维度与计划

认证计划只表达 surface、授权导航和会话传输；结果通知是导航 adapter 的内部实现，不进入策略。浏览器名称或 WebView 版本不能成为策略分支：

```ts
type AuthSurface =
  | "wiki-top-level"
  | "wiki-iframe"
  | "tauri-wiki-iframe"
  | "workshop-top-level"
  | "workshop-tavern-iframe";

type AuthAccessClass = "full-session" | "consumer";

type AuthCapabilityState = "available" | "unavailable" | "unknown";

type AuthCapabilities = {
  embedCookieRoundTrip: AuthCapabilityState;
  dpopKey: AuthCapabilityState;
  storageAccess: "granted" | "requestable" | "unavailable" | "unknown";
  externalBrowser: AuthCapabilityState;
};

type AuthNavigation = "redirect" | "popup" | "external-browser";

const consumerPolicies = {
  "wiki.applause.v1": {
    audience: "urn:daoyuan:wiki:applause:v1",
    scope: "applause:quota:read applause:write",
  },
  "workshop.artifact-download.v1": {
    audience: "urn:daoyuan:workshop:artifact-download:v1",
    scope: "workshop:artifact:read",
  },
} as const;

type ConsumerPolicyId = keyof typeof consumerPolicies;

type AuthPlan =
  | {
      kind: "cookie-session";
      navigation: AuthNavigation;
      session: "primary-cookie" | "embed-cookie";
    }
  | {
      kind: "dpop-consumer";
      navigation: AuthNavigation;
      session: "dpop";
      consumerPolicyId: ConsumerPolicyId;
    };

type AuthPlanInput = {
  surface: AuthSurface;
  accessClass: AuthAccessClass;
  capabilities: AuthCapabilities;
  consumerPolicyId: ConsumerPolicyId | null;
};

type AuthPlanDecision =
  | { kind: "selected"; plan: AuthPlan }
  | { kind: "unavailable"; reason: "capability-unavailable" }
  | { kind: "indeterminate"; reason: "capability-unknown" };
```

`ConsumerPolicyId` 必须由服务端登记表的 key 派生，不能退化为任意 `string`，也不能由 URL、宿主消息或任意客户端 scope 输入产生。Cookie plan 永远不携带 `consumerPolicyId`；只有 `kind: "dpop-consumer"` 的 plan 保留已登记 ID。`session: "dpop"` 只有在 `accessClass: "consumer"`、policy 已登记且实现了对应 endpoint 时才是合法输出；它不代表完整浏览器会话。当前源码登记 `wiki.applause.v1` 与 `workshop.artifact-download.v1`，不能借任一 policy 构造通用 token framework。Wiki iframe 支持已登记 consumer，Workshop Tavern iframe 仅允许下载 policy；普通浏览器与已验证 external 宿主都按第 3.1.4 节在授权前选路。

`capability-unknown` 只是纯 policy 对“尚无权威能力证据”的内部结果，不是可直接显示给用户的错误码。实际 probe 失败必须保留下面定义的 `stage + reason`，Coordinator 不得把它重新折叠为一个无原因的 `unknown`。

`AuthPlanPolicy` 是 `@daoyuan/auth/browser` 内部的无 I/O 纯模块。它不读取 UA、操作系统、WebView major version、React state 或全局 Tauri 对象，也不发请求。供包内 coordinator 调用并单独测试的决策函数是：

```ts
function selectAuthPlan(input: AuthPlanInput): AuthPlanDecision;
```

#### 3.1.2 唯一流程协调器

`AuthFlowCoordinator` 是 `@daoyuan/auth/browser` 内部唯一的状态机，只管理共同生命周期：

```text
idle
  → probing
      ├─ existing verified context → authenticated
      └─ authorizing
          → waiting-result
          → establishing-session
          → verifying-session
          → authenticated | failed | cancelled
```

`establishing-session` 表示建立计划选中的 credential context，不保证一定是 Cookie。最终成功值必须保留权限等级：

```ts
type AuthenticatedContext =
  | {
      kind: "cookie-session";
      transport: "primary-cookie" | "embed-cookie";
      authorizationClass: "full-session";
    }
  | {
      kind: "dpop-consumer";
      transport: "dpop";
      consumerPolicyId: ConsumerPolicyId;
      authorizationClass: "consumer";
    };
```

`authorizationClass: "full-session"` 只表示该 credential 可以继续进入 Workshop profile/RBAC 检查，不表示已经拥有任何 Workshop 权限。

任一 active stage 都可以因用户取消进入 `cancelled`，或因类型化错误进入 `failed`；terminal state 只能产生一次。绝对 deadline 到达时必须先把当前 attempt 转为 `failed` 并清除 active generation，再显示超时文案；只更新文案不算完成流程。此后晚到的 opener、BroadcastChannel、poll 或 callback 结果必须被忽略。Coordinator 负责单一 active generation、绝对 deadline、取消、AbortSignal、状态转换、adapter 结果归一化和 stale async result 丢弃。它不直接读取 React、不拼 OAuth URL、不调用 Redis、不写 Cookie、不实现 DPoP proof，也不查询 Workshop RBAC。UI 只能消费 coordinator 的类型化状态，不能绕过它维护第二套 pending/authenticated boolean。

Adapter 失败也必须是判别联合，而不是 `false | undefined | Error` 混用：

```ts
type AuthFailureStage =
  | "capability-probe"
  | "navigation"
  | "attempt-create"
  | "oauth-callback"
  | "result-poll"
  | "credential-establishment"
  | "session-confirmation";

type AuthAdapterFailure =
  | {
      kind: "capability-unavailable";
      reason: "cookie-roundtrip-missed" | "verified-host-unsupported";
    }
  | {
      kind: "retryable";
      stage: AuthFailureStage;
      reason: "network" | "deadline-exceeded" | "server-unavailable";
    }
  | {
      kind: "terminal";
      stage: AuthFailureStage;
      reason:
        | "invalid-request"
        | "unauthorized"
        | "forbidden"
        | "invalid-oauth-state"
        | "invalid-credential"
        | "response-not-json"
        | "invalid-schema"
        | "unsupported-schema"
        | "navigation-unavailable";
    }
  | {
      kind: "terminal";
      stage: AuthFailureStage;
      reason: "unexpected-http-status";
      status: number;
    };
```

`retryable` 表示可以有界重试当前阶段或由用户重新开始，不允许借重试切换 credential。`status` 只保存实际 HTTP 状态码并按低基数记录，不保存响应正文。主动取消、组件卸载和新 generation 取代旧 generation 使用独立 control-flow 结果，不构造 `AuthAdapterFailure`。

`@daoyuan/auth/browser` 还拥有无 I/O 的穷尽 presenter。它只接收类型化 failure 或明确的用户取消，以及由 coordinator 给出的 surface、已选 navigation/session transport；不接收异常对象、响应正文、任意 URL 或 app UI state，并返回：

```ts
type AuthRecoveryAction =
  | "retry-current-stage"
  | "restart-login"
  | "allow-popup"
  | "open-top-level-workshop"
  | "refresh-page"
  | "update-host"
  | "adjust-cookie-settings"
  | "none";

type AuthPresentableTerminal =
  | { kind: "failure"; failure: AuthAdapterFailure }
  | { kind: "user-cancelled" };

type AuthPresentationContext = {
  surface: AuthSurface;
  navigation: AuthNavigation | null;
  session: AuthPlan["session"] | null;
};

type AuthTerminalPresentation = {
  severity: "info" | "error";
  message: string;
  actions: readonly AuthRecoveryAction[];
};

function presentAuthTerminal(
  terminal: AuthPresentableTerminal,
  context: AuthPresentationContext,
): AuthTerminalPresentation;
```

第 8 节是该 presenter 的唯一文案与动作事实源；实现必须使用穷尽分支，使新增 `stage/reason` 无法在未补映射时通过类型检查。presenter 不显示 UI、不执行重试或导航。Wiki 与 Workshop wrapper 只能选择 toast、Dialog 或页内呈现位置并渲染语义 actions；需要执行的重试、重新登录或顶层打开必须回到 facade 的受限 command。wrapper 不得改写文案、把多个分类折叠成笼统错误，或把 `open-top-level-workshop` 解析为父页面提供的任意 URL。主动关闭、卸载和 generation replacement 不进入 `AuthPresentableTerminal`，因此没有 presentation；只有用户明确取消才产生 `user-cancelled` info 文案。

#### 3.1.3 Adapter ports

平台差异限制在 `@daoyuan/auth/browser` 的窄 adapter ports：

| adapter | 职责 |
| --- | --- |
| `EmbedCookieRoundTripProbe` | 在实际目标嵌入上下文设置并往返确认短期、无身份、无权限 probe Cookie；只报告能否回传 |
| `StorageAccessAdapter` | 查询/请求 Storage Access，并报告能力或用户拒绝 |
| `BrowserNavigationAdapter` | Cookie 的同源原生表单 POST、popup 来源绑定与结果通知，以及已验证绑定 attempt start URL 的原生新窗口链接；提交成功只表示已派发，不证明窗口打开 |
| `ExternalBrowserAdapter` | 验证宿主 capability，并使用受约束 Tauri ABI 打开已验证的 start URL；attempt 轮询仍由共享 facade 管理 |
| `CookieSessionAdapter` | 建立 primary/embed Cookie，并执行最终 session probe |
| `DpopConsumerAdapter` | 为已登记 consumer 生成当前流程独占的不可导出 key、短期 token proof 与精确资源请求；不得生成完整 Workshop actor |

Adapter 返回结构化结果，不显示 toast、不改变策略、不自动调用其它 adapter。所有 Auth HTTP 调用都必须使用同一套 success/failure 语义，包括返回 JSON 的 attempt/session，以及无响应体的 bootstrap、fallback、logout 等 `204` 路由：`204` 明确返回结构化 success，断网、`401/403`、`5xx` 和无效响应返回对应 `AuthAdapterFailure`；不得保留 `boolean` 旁路。same-origin Wiki HTTP adapter 只消费 `@daoyuan/auth/contracts` 的版本化协议和固定 route contract，不包含 provider secret 或服务端状态。Scripts 只实现 host navigation port；OAuth、attempt、Cookie 与 DPoP mint/verification 仍由 Wiki server 拥有。

结果通知不需要单独的 capability、policy 或 fallback 链。Cookie redirect 在当前上下文接收 callback；Cookie popup callback best-effort 通知精确 opener，opener 不可用时尝试同源 BroadcastChannel，接收方按当前 flow generation 去重并最终验证会话；external Cookie 使用现有 attempt 轮询。原生 popup 表单不返回 WindowProxy，缺少句柄不能判为弹窗拦截或用户取消，也不触发 redirect 降级。顶层仍按既有偏好选择 Cookie popup 或 redirect；嵌入页面始终保留原 document。

DPoP plan 在普通 iframe 与原生宿主中复用同一个绑定 attempt、结果轮询、deadline、generation 和持久凭据 CAS。普通 iframe 异步准备完成后使用现有 `authorize` continuation；新的明确点击直接打开已校验同源 origin、精确 path 和 attemptId 的 start URL，原生链接固定 `_blank`、`rel="noopener noreferrer"`，不预留空白窗口、不取得 WindowProxy，也不依赖 opener 或 BroadcastChannel 完成授权。原生宿主继续使用 external navigation port。不可导出 key 留在原 iframe；两种路径都禁止同页 redirect，原上下文必须存活到结果验证和凭据安装完成。

DPoP plan 只有在真实 endpoint 已登记且 `dpopKey: "available"` 时可选。纯 policy 只返回带 `consumerPolicyId` 的 `dpop-consumer` plan，此时密钥尚未生成，`jkt` 不进入 `AuthPlan`。选中后由 `DpopConsumerAdapter` 生成当前 flow 独占的不可导出 key，再创建绑定 attempt：

```ts
type BoundDpopAttemptEnvelope = {
  schemaVersion: 2;
  data: {
    attemptId: string;
    consumerPolicyId: ConsumerPolicyId;
    jkt: string;
    legalVersion: "2026-08-28";
  };
};
```

服务端保存或签入一次性 OAuth attempt 的绑定事实只有 `attemptId + consumerPolicyId + jkt + legalVersion`。HTTP、Redis 与 OAuth state 中出现的每一份 attempt 都从 `unknown` 经同一个 Zod Envelope codec 解码；writer 只产生 current-only Envelope v2，v1、flat 与未知未来版本失败关闭，不允许手写 flat JSON 或用类型断言跳过 decoder。创建、认领、callback 消费与 grant mint 必须引用同一个 attempt；callback 提交的 policy、`jkt` 或法律版本与 attempt 不一致时失败关闭。DaoYuan 是 consumer token 的签发者，Discord 只是上游身份提供方，因此不要求 Discord 支持 `dpop_jkt`；等价的授权流程绑定由 DaoYuan 自己的版本化 OAuth state/attempt 完成。

#### 3.1.4 用户手势与授权前能力探测

普通浏览器 Wiki/Workshop iframe 的已登记 consumer 登录先在确认协议与声明后的真实点击内请求 Storage Access。Wiki 成功时在该原生 fulfillment callback 内同步提交 Cookie 表单；两者之间不等待 session、probe 或其它网络请求。Workshop 不因 Storage Access 获准直接提交表单，仍执行下述 fresh session/probe 与第 3.4 节的绑定 GET relay。Cookie 能力未知、初次读取不可用或异步计划未准备好，都不能阻止这次登录点击与 Storage Access 请求。

Storage Access 被拒绝或 API 不受支持时，consumer 流程在当前 generation 内读取新的权威 Cookie session；已有合法 session 则直接完成，否则执行当前 iframe 的 Cookie 往返 probe。probe 成功选择 Cookie，只有明确的 capability miss 才可为已登记 consumer 选择 DPoP；异步准备后两者都使用现有 `authorize` continuation，由新点击执行导航。已验证 external/native 宿主跳过 Storage Access，保留 fresh session → probe → Cookie/DPoP 的原有选择顺序。未传 consumer policy 的普通 Wiki iframe 仍走第 5 节既有 Cookie 路径，不能升级为 DPoP；Workshop iframe 保留上述 fresh session/probe，未传 policy 时 Cookie miss 失败关闭；顶层始终保留 Cookie popup/redirect。

probe 在实际 iframe 与当前顶层分区中使用独立短期随机值、`Secure; HttpOnly; SameSite=None; Partitioned; Path=/`、`private, no-store`，不包含身份、session、scope 或业务数据；服务端只返回是否在后续 probe 请求中收到匹配值，并立即清理当前可见 probe Cookie。

往返成功只证明“服务端发出的 Cookie 能在当前嵌入上下文回送”。它不证明浏览器在所有站点都支持 CHIPS，也不额外证明 Cookie 确实按顶层站点隔离。部分旧实现可能忽略未知 `Partitioned` 属性并按普通第三方 Cookie 处理；只要 Cookie 能回传，policy 仍选择 Cookie 登录。这是明确接受的兼容与安全限制，不再为此增加跨站隔离证明或宿主配置证明。Tauri native capability/config、操作系统、浏览器和版本只用于诊断、测试或在已知不可用时提前结束探测，不能替代实际往返。

该 probe 也不证明外层父页面是可信 Tavern，服务端不能从 embed Cookie 或同源 iframe 请求还原顶层 origin。产品明确接受任意父页面对 Workshop 创作、审核和发布 iframe 的点击劫持、视觉覆盖、输入诱导与宿主控制风险；本决策不增加父页面 allowlist、frame attestation 或额外宿主信任协议。管理 document 是独立例外，按第 4.4.3 节通过浏览器响应头禁止嵌入。既有精确消息 origin/source、同源 mutation guard 与 Cookie/DPoP 权限边界仍必须保留，但不得把它们或管理页面反嵌入头表述成父页面可信证明。

需要上述预检时，session 读取失败保留其类型化 failure 并结束当前流程，不能当作匿名或 Cookie miss。只有以下两种已验证结果可以产生 `capability-unavailable`：服务端成功设置 probe Cookie 后，以合法当前 Envelope 明确确认下一次请求缺少/不匹配该随机值；或经过精确 bridge/source/config 校验的官方宿主明确报告对应 Cookie 能力不受支持。普通浏览器使用实际往返结果，不伪造 native 能力证据；Storage Access 拒绝本身也不是 Cookie miss。

probe 只在 fresh session 确认未登录、且用户明确发起本次登录流程后执行。结果不跨 auth attempt 缓存：不写 module/global cache、Cookie、Web Storage、IndexedDB 或服务端 capability 状态；流程终止、取消或被新 generation 取代后立即丢弃。一个 active generation 内的重复调用只共享同一个 in-flight promise，不重复发请求。下一次需要预检的明确登录重新往返探测。

上述 probe 的断网、deadline、`5xx`、非 JSON、当前 schema 非法、未知未来 schema、`400/401/403` 与其它 HTTP 状态都保持各自的 `stage: "capability-probe"` failure，能力状态仍为 `unknown`。Coordinator 直接显示该具体分类并终止当前认证前流程，不调用 policy 选择 DPoP，也不启动 OAuth；不得先折叠成“嵌入能力无法确认”再丢失原因。只有 adapter 在 OAuth 开始前明确返回 `capability-unavailable` 时，policy 才能重新选择允许的 session transport；开始 OAuth 后 session transport 冻结：

- 网络错误只允许有界重试当前计划，不能切换 Cookie/DPoP；
- `401/403`、OAuth state/PKCE 错误、凭据无效、来源校验失败和未知 schema 都失败关闭；
- OAuth 完成后 Cookie 建立或最终 session probe 失败，不得再兑换 DPoP；
- DPoP 必须在 attempt/OAuth 开始前选定，并使用独立版本化 contract；external result v2 保持 Cookie-only。

#### 3.1.5 Surface policy

| surface | full-session / 高风险 | 低至中风险 consumer |
| --- | --- | --- |
| Wiki 顶层 | primary Cookie | primary Cookie |
| 普通浏览器 Wiki iframe | Cookie 能力未知仍可从 Storage Access 手势开始；授权后采用 primary 或兑换 grant，并在原上下文确认真实会话 | 先请求 Storage Access，成功立即 Cookie；拒绝/不支持后 fresh session/probe，明确 Cookie miss 才选择已登记 DPoP |
| Tauri Wiki iframe | 可回传的 embed Cookie | 可回传的 embed Cookie；不能回传时可选择已登记 DPoP plan |
| Workshop 顶层 | primary Cookie only | primary Cookie；顶层不主动选择 DPoP |
| Workshop Tavern iframe | fresh session 与 Cookie probe；Cookie 可用时复用绑定 GET attempt 与结果轮询；明确不可用时显示错误，管理入口仍打开新的顶层页面 | 优先 Cookie 绑定 GET relay；确认 miss 后仅允许 `workshop.artifact-download.v1` 选择 DPoP |

公开数据不需要 AuthPlan。Workshop Registry、ReleaseDocument、公开图片、本地
Registry 验签、LocalSnapshot、本地预览和求解继续匿名。需要登录的词条嵌入预览与
开局目录通过下述已登记 consumer 读取，不因登录 fallback 改为匿名内容接口。
当前源码的正式 `.dymod` 下载通过本节登记的 consumer 获取短期能力；Blob 第二跳仍使用
`credentials: "omit"`，不携带 Cookie、Authorization 或 DPoP。远端部署与历史
public artifact 的清理状态仍须按环境核验，不能由本地源码推断。

设置、行内登录与消费动作共用 `startLogin(intent, { consumerPolicyId })`：Wiki 设置传
`wiki.applause.v1`，Workshop 设置和行内登录传 `workshop.artifact-download.v1`；保留的
`startConsumerLogin` 只委托给这一入口。需要完整会话的服务端操作始终保持
Cookie-only；登录成功不代表操作已经授权。设置从真实 Cookie session 或当前有效的对应 `consumerAuthorizations`
呈现一个已连接/退出状态；consumer 没有 profile，不虚构用户名、头像、Cookie session、
`WorkshopActor` 或 RBAC。行内入口恢复同一 consumer 状态，不再要求另一套登录；
敏感操作显示权限限制与原有顶层浏览器恢复链接，在该页面重新验证 Cookie/RBAC。
退出复用 facade logout 与持久凭据 generation CAS，失败留在原 Dialog 并可重试。
HTTP `204` 仅表示服务端已发出 Cookie 删除响应；facade 必须随后独立读取真实
session，仅在权威结果为匿名时确认退出。若 Cookie 仍可读，保留服务端确认的
会话；读取失败则不宣称退出成功。确认与退出共用取消生命周期，旧确认与正在
清理持久凭据的旧会话读取，均不得覆盖后续登录或退出。
Linux WebKit 可读取首方 Cookie 却拒绝第三方响应写入，不能用
`hasStorageAccess()` 或 `204` 替代这项确认。该平台差异见
[Playwright v1.61.1 的官方第三方 Cookie 测试](https://github.com/microsoft/playwright/blob/v1.61.1/tests/library/browsercontext-cookies-third-party.spec.ts#L125-L154)。

已登记 artifact 及其预览投影 GET/HEAD 在 Proxy 的 zone 开关检查后交给资源 handler。
预览 document 只提供不含投影内容的 client shell，iframe 不通过 URL 传递凭据。
此 consumer class 不代表匿名访问；Cookie/DPoP、proof replay、限流与 Registry 校验
由资源 owner 执行；预览的 Cookie 请求继续执行原访问 flag，DPoP 不产生 raw Discord
principal 或 WorkshopActor。其它用户 API 的 Cookie/flag 门禁不变，
不因携带 Authorization header 获准。DPoP callback 的成功/失败文案描述通用授权，
不能把所有 consumer 都称为点赞。

IndexedDB 写入成功只证明当前存储上下文接受了凭据，不保证跨原生进程保留。
WebKit 的第三方 LocalStorage/IndexedDB 可采用临时存储，应用退出后可能消失
（[WebKit tracking prevention](https://webkit.org/tracking-prevention/)）。记录缺失
继续按既有匿名状态处理，由下一次显式 consumer 操作重新授权；不得导出私钥、
使用 Tavern 父页面保存凭据或把临时 IDB 成功宣传为已验证的跨重启恢复。
模拟器/宿主若缺少 WebCrypto master key 所需 Keychain entitlement，CryptoKey
克隆也可能失败；这是原生构建环境约束，保持 typed storage failure，不降级密钥存储。

普通浏览器保留第 5 节的 Storage Access 手势顺序；其 consumer 在拒绝/不支持后的预检，以及已验证 external/native 宿主的预检，共用以下授权前决策：

```text
Cookie 能回传
└─ 使用 Cookie 登录
   └─ 可进入 Workshop，再由 profile/RBAC 判断权限

Cookie 不能回传
├─ 公开内容 → 继续匿名访问
├─ 已登记的普通 consumer API → 改走 DPoP
└─ 创作、审核、发布、管理员 → 登录成功仍不授予该操作，要求顶层 Cookie/RBAC 验证
```

`Cookie 能回传` 是 operational capability，不是 CHIPS 安全证明。无论浏览器实际保存的是 Partitioned Cookie 还是忽略该属性后的普通第三方 Cookie，同一 Wiki session JWE 都可以生成完整 Workshop Discord principal；它本身不授予 Workshop 角色，实际权限仍由每次请求的 profile/RBAC 检查决定。

#### 3.1.6 所有权与渐进迁移

Wiki 与 Workshop 是 `@daoyuan/auth/browser` 的两个真实消费者。该显式 browser-safe 子路径内部按 `policy`、`coordinator`、`failure-presenter`、`ports/adapters` 和 public facade 分责，但只公开一个高层流程入口、不可变状态/结果与最小 port types；禁止 filesystem deep import，也不提供可以任意拼装状态转换的根 barrel、插件注册表或 service locator。core 不依赖 React、Next、Discord、Redis、Cookie API 或 Workshop 数据库；所有 I/O 只能通过窄 port 进入。

Wiki 独占 Discord provider、OAuth start/callback、PKCE、attempt/grant 存储、same-origin Auth HTTP route、Cookie writer 和 consumer token route。共享 browser client 只调用这些协议，不成为认证 authority。Wiki 和 Workshop 复用 `@daoyuan/ui/account-settings-dialog` 与 `@daoyuan/ui/legal-consent` 的纯呈现组件；共享 UI 不读取 session、不调用认证 API、不拥有 pending/authenticated 状态机，也不依赖 `@daoyuan/auth/browser`。当前法律版本和唯一协议与声明 metadata 由 `@daoyuan/auth/contracts` 唯一导出，页面正文由 Wiki 认证 owner 在 `/legal/disclaimer` 公开；Workshop 不复制第二套文件或同意状态。两端各自用 app-local wrapper 提供 DTO 和动作，并调用同一个 browser facade；wrapper 只能选择 presenter 结果的显示位置，不能覆盖认证文案或恢复动作。Workshop wrapper 只提供 surface、受约束的 Workshop `returnTo`、可选已登记 consumer policy 与 host navigation port，不传 OAuth URL、scope、Cookie、RBAC 或自定义 fallback。

Wiki 与通过主域名 `/workshop/**` 进入的 Workshop 是同一浏览器 origin 下的两个 Multi-Zone delivery unit，不是跨 origin 应用。目标入口不得为了跨 zone 调用而硬导航或重新加载当前 Workshop document；Workshop iframe、其中的内存状态和当前顶层 Cookie 分区保持不变。若流程需要建立 embed Cookie，最终 bootstrap/确认请求必须落在原 Workshop iframe 所在的顶层分区中。Cookie 认证完成后，Workshop 重新权威读取共享会话，然后使用自己的 profile/RBAC 生成 actor；登录成功本身不授予任何 Workshop 角色。DPoP 结果仅用于其登记的 consumer。直接 Workshop upstream origin 不属于这条同源用户入口契约，也不共享主域名 `__Host-` Cookie。

Workshop 不复制或导入 Wiki app source，也不维护第二套 pending/authenticated 状态机。完整会话入口在共享 facade 完成 Cookie 认证后重新读取 `/api/auth/session`，再调用 Workshop identity/profile/RBAC；consumer 结果不触发 actor 构造，browser client 不读取或缓存 `WorkshopActor`。

以下两个里程碑只记录最初的共享 facade 迁移。2026-09-09 的修复确立 Storage Access 成功回调中的直接 Cookie 导航；2026-09-26 的统一 consumer 入口在其拒绝/不支持后增加 fresh session/probe 选路。当前执行顺序以第 3.1.4 节与第 5 节为准：

1. **结构等价里程碑**：characterization tests 锁定当前 redirect、popup、Storage Access 和 external flow 的成功、取消、超时、后台恢复、网络错误与安全拒绝；在 `@daoyuan/auth/browser` 内抽出纯 `selectAuthPlan()`、唯一 coordinator、窄 ports 与 facade，先迁移 Wiki wrapper。此里程碑不得加入 embed probe、改变 Cookie source policy、让 Workshop 接受 embed principal 或实现 DPoP；等价验收通过后才删除 Wiki 对应旧分支。
2. **策略变更里程碑**：在结构等价基线稳定后让 Workshop wrapper 消费同一个 facade，加入授权前 embed Cookie 往返 probe，并执行本节固定决策树；Workshop embed principal、原 document/内存状态保留、route drift、RBAC 与已接受的父页面/退出限制在此里程碑单独验收。

首个 allowlisted consumer 已按下文 `wiki.applause.v1` 登记并接入现有 facade 的窄 port；后续 consumer 仍必须先有真实、精确、低至中风险资源，不能另建 token coordinator 或提前抽象通用框架。

核心 policy 不读取“操作系统 × 浏览器 × 版本”表。确有必要的临时兼容处理只放在对应 adapter 内，并记录删除条件；不建立独立兼容策略框架。

### 3.2 授权请求

授权端点使用 Discord Authorization Code Grant，固定参数：

```text
response_type=code
scope=identify
state=<一次性随机值>
code_challenge=<PKCE S256 challenge>
code_challenge_method=S256
```

- `state` 必须使用密码学安全随机值，并与最多 10 分钟有效的一次性、加密、HttpOnly OAuth 状态 Cookie 严格绑定。
- 状态保存 PKCE verifier、发起界面、相对 `returnTo` 和创建时间；不得接受绝对外部回跳 URL。
- callback 必须先校验 `state` 和状态 Cookie，再交换 code。状态 Cookie 无论成功或失败都立即删除。
- token 交换成功后必须把 Discord 返回的 scope 解码为有界、使用单个 ASCII 空格分隔且无重复项的 capability 集合。集合必须包含 `identify`，并且只允许当前 `identify` 与历史授权可能保留的 `guilds`、`email`；顺序不影响语义，缺少 `identify`、未知项、重复项或非规范分隔全部失败关闭。出站授权仍只请求 `identify`；返回的 `guilds`、`email` 只作为历史 grant metadata 被兼容，不触发对应能力使用。验证通过后只调用一次 Discord `/users/@me`，立即丢弃响应中未使用的 email 字段，不调用服务器列表 API，不保存 access token、refresh token、email 或服务器数据。
- Discord token 与原始响应不得进入应用日志。

普通 Wiki/Workshop 登录只接受同源 `POST /api/auth/discord/start`，共享 Discord start Envelope v1：`data` 包含受约束的 `surface`、`popup | redirect`、相对 `returnTo`、按导航模式可选的 `requestId` 与精确当前 `legalVersion`。同一 operation 接受两种 HTTP 表示：

- 当前浏览器 facade 原生提交 `application/x-www-form-urlencoded`，只能有一个 `request` 字段，值为现有 codec 编码的 JSON Envelope；所有 popup 表单都必须有随机 `requestId`。服务端在这次顶层导航响应中写入现有未分区、`SameSite=Lax` OAuth state Cookie，以 HTTP `303` 导航 Discord。
- 已发布 JSON 客户端继续提交 `application/json` 并接收原 HTTP `201` 与 `authorizeUrl` Envelope；保留既有 JSON request 的校验与 requestId 规则，不要求缓存客户端同步升级。

两种表示共用同源写入来源校验、current codec、法律版本、return path、PKCE 和 state 创建。编码后表单最多 12,296 字节，解码后的 JSON 和直接 JSON body 最多 4,096 字节；重复或额外表单字段、非法编码、损坏 JSON、缺失/旧版正文和未知版本均拒绝。表单失败使用服务端可读的浏览器错误页面。普通 `GET`、query 中自报 `legalVersion` 与跨源 POST 均不能创建普通登录 state。该 POST 证明当前同源客户端执行了当前版本的登录确认动作；checkbox 的实际阅读与点击仍是 UI/产品证据，不能被表述为人的密码学证明。

Wiki 与 Workshop 的根文档 metadata 必须声明 `referrer: 'same-origin'`，生成同名 HTML meta。
WebKit 会把宿主 iframe 的 `referrerpolicy="no-referrer"` 继承到原生表单导航，造成
`Origin: null`，即使 `Sec-Fetch-Site` 仍为 `same-origin`；显式文档策略修正这个浏览器请求，
不放宽服务端对 null／缺失／跨源 Origin 的拒绝。宿主 iframe 继续隐藏传入页面的 Referer，
文档策略继续隐藏跨源请求的 Referer，OAuth start 与 callback Route Handler 响应继续使用
独立的 `Referrer-Policy: no-referrer`。不要用全站响应头覆盖敏感回调页的策略。


Discord 官方 OAuth2 文档：<https://docs.discord.com/developers/topics/oauth2>

### 3.3 主站窗口策略

用户点击“使用 Discord 登录”后：

1. 桌面浏览器在该次用户激活内原生提交同源表单，`target="_blank"`、`rel="opener"`；不预留空白窗口，不等待 fetch 或再导航保存的 WindowProxy。
2. 顶层选择 redirect 时，先保存现有 pending-redirect 记录，再原生提交 `target="_self"` 的同一 POST 表单；不会退回公开 GET start。
3. 移动端、WebView 与内置浏览器保留既有当前标签页偏好，使用上述 `_self` POST + `303`。
4. 非 embed 的 popup callback 成功向有效 opener 派发结果后可延迟关闭；无 opener 时即使 BroadcastChannel 已发送也保持页面与显式返回/关闭动作。原页面仍须验证真实会话才能显示登录成功。
5. 当前标签页 callback 把一次性结果写入同源 `sessionStorage`，再用 `location.replace()` 回到原相对页面；OAuth 参数不得留在业务 URL。

从设置发起的登录成功、取消或失败后都保持设置 Dialog 打开；取消和失败在其中显示共享 presenter 的对应文案。从轻量 Dialog 发起时，成功后自动关闭并显示成功 toast，取消或失败则返回原 Dialog 内联显示错误。

### 3.4 嵌入窗口策略

Workshop Tavern iframe 的 Cookie 登录使用既有 external attempt/result v2：无 native bridge 时，
准备完成后由新的用户点击打开精确同源、绑定 attemptId/returnTo 的 GET start 链接。
Storage Access 获准或 iframe Cookie probe 成功不证明宿主转交的系统浏览器共享 Cookie；
state/PKCE Cookie 必须由处理 GET start 的浏览器建立。结果仍经一次性 poll 安装 embed Cookie，
并独立 fresh session 确认。保留原 popup plan 和 Wiki 表单路径，不新增宿主 ABI、wire schema 或权限。

人物 embed 运行在 SillyTavern 等任意 HTTP(S) 顶层站点时：

- OAuth 由确认协议与声明后的明确点击开始；普通浏览器先按第 5 节处理 Storage Access。选中 Cookie 后原生提交 `_blank`、`rel="opener"` 的表单；选中 DPoP 后按第 3.1.3 节的新手势链接与绑定 attempt 轮询完成。已验证 external 宿主使用原 attempt relay，不导航 SillyTavern 顶层页面。
- 原生提交不需要取得 WindowProxy；没有窗口句柄不能视为 popup-blocked 或用户取消。实际派发失败保留可再次点击的登录动作；嵌入 surface 不降级为顶层 redirect。
- Cookie callback 优先通过同源 `postMessage` 回传，opener 丢失时尝试同源 `BroadcastChannel`。BroadcastChannel 受存储分区影响，发送不等于送达。embed callback 派发后保持打开，只有原页面最终确认真实会话成功才关闭已绑定的 callback 窗口；确认失败保留 callback 的第一方交互/返回按钮，以及原登录界面的“已完成授权，继续”动作。用户显式取消和 deadline 仍终止当前 attempt。
- 无 opener 时 Cookie callback 保持页面和显式返回/关闭动作；原 iframe 不依赖窗口关闭检测，保留有界 session 轮询和手动会话确认。手动动作取得新的 Storage Access 手势，复用同一 attempt 的 adoption/确认，不重新开始 OAuth，也不跳转独立 Workshop 设置页面。DPoP 完成只依赖其绑定 result 轮询，不经过 Cookie grant/adoption。
- OAuth state 缺失、损坏或过期时，无法提供可信的当前 requestId/surface。未关联的 legacy 失败消息不能使新尝试失败，也不能因已发送而自动关闭错误页。错误页保留明确返回动作和既有 best-effort 消息/redirect storage；用户点击返回后关闭 callback，仍存活的顶层页面才回到同源首页。原登录界面可取消当前尝试并重新确认协议后重试；表单 start 错误复用同一返回呈现。
- `postMessage` 必须校验 `event.origin === location.origin`、surface 和 source。尚未绑定窗口时只接受匹配当前随机 `requestId` 且来源为真实其他 Window 的结果；self、parent、null、MessagePort 和普通对象拒绝。已绑定后始终要求精确 `event.source`；没有 requestId 的历史结果也只可走已绑定来源。发送使用精确 DaoYuan origin，禁止 `*`。
- 当前结果 Envelope v2 增加可选 `requestId`，仅从已验证 OAuth state 复制。旧 v2 reader 剥离未知字段，新 reader 保留已发布 legacy 形状；BroadcastChannel 的既有外层 requestId 继续必需。关联标识不替代 grant 校验、generation 去重或最终会话确认。
- `file:`、opaque/null origin 等无法满足来源契约的环境保持 best-effort，不放宽消息校验。Cookie popup 的同源通知不可达时保留上述会话确认；DPoP result 轮询不依赖 BroadcastChannel。

官方 Scripts runtime 只有在当前窗口或可访问祖先提供稳定的 TauriTavern host ABI 时，才向已验证的 DaoYuan iframe 宣告 external capability。完整的 external 运行路径见第 3.5 节；未收到 capability 的 iframe 使用普通浏览器路径，已登记 consumer 仍可按实际 Cookie 往返结果选择 DPoP。

### 3.5 TauriTavern external browser 完整运行路径

#### 3.5.1 触发与 capability/bridge

1. 人物 embed 只在用户真正点赞且当前没有已确认会话时打开轻量登录 Dialog；这次点赞意图已丢弃。OAuth 只能由 Dialog 内“使用 Discord 登录”的第二次明确点击启动，成功后也不补发原点赞。
2. applause runtime、term-widget 的 `dao-modal-frame`、Workshop Tavern controller 与 creator opening-directory 共用 Scripts external-auth host adapter。adapter 只在当前窗口或可访问祖先检测到稳定 `__TAURITAVERN__` ABI（合法 `abiVersion` 与 `invoke.safeInvoke`）时创建 bridge；普通浏览器和不完整 ABI 不宣告能力。祖先查找遇到不可访问窗口即停止，只有导航使用找到的宿主窗口，消息 listener 仍绑定 iframe 的直接父窗口并验证精确 source/origin。Workshop 主 frame 保留 controller handshake；词条和目录分别等待自己的可信 ready。creator 在卸载、刷新或销毁目录 iframe 时撤销 bridge，不增加消息协议或凭据传输。
3. adapter 为已知 DaoYuan iframe window 生成随机 `bridgeId`，向精确 DaoYuan app origin 发送 `external-auth-capability`，保留 ready 时及下一 task 的原有公告。隐藏预热 frame 只能完成能力发现，不得创建 attempt、打开浏览器或开始轮询。
4. capability 与后续 `open-external-auth` 保留已发布的严格 **Envelope v2** 形状，即 `{ schemaVersion: 2, data: ... }`。iframe 只接受 `event.source === window.parent` 且可解码的 capability；父 runtime 只接受精确 frame window、DaoYuan origin、当前 `bridgeId` 与 URL policy 全部匹配的打开请求。它们可来自独立发布的 Scripts、缓存页面和旧 iframe，不因 attempt 只有五分钟就视为 current-only。
5. WebKit 如果把父 origin 序列化为 `null`，iframe 可仅对该已验证父 window 使用 `targetOrigin='*'`；父侧仍要求来自 DaoYuan iframe 的精确、非 `null` origin，并执行全部 bridge 与 URL 校验。
6. 新 iframe 在实际安装 capability listener 后，只向真实 `window.parent` 发送一次新增的 Envelope v2 请求：`{ source: 'daoyuan-auth-frame', type: 'request-external-auth-capability' }`。尚不知道父 origin 时使用 `targetOrigin='*'`；消息不含 secret、URL 或 bridgeId。新 host 从 `unknown` 解码并验证精确 frame window 与 app origin 后，立即重发同一 bridge 的既有 capability，不新增 ACK、retry 或 timer；dispose 后不响应。原 ready 公告与旧 reader 均保留。旧 host 安全忽略该新消息，因此错过其全部公告的新 frame 不保证恢复；延迟订阅恢复需要匹配的新 host。

2026-09-09 起，Workshop 的设置弹窗和页面登录入口移除“在浏览器中继续使用 Workshop”
按钮及复制地址区域。嵌入登录失败时保留原因提示和原登录入口，不再引导用户离开 Tavern。
这取代此前将顶层 Workshop 作为嵌入 Cookie 不可用时的 UI 降级出口。已验证 external/native 宿主的 Cookie 探测仍保留；普通浏览器按第 5 节先取得 Storage Access 手势，consumer 在需要时执行第 3.1.4 节的授权前选路。需要完整会话的操作仍保留其原入口与受约束的顶层恢复。

已经发布的旧页面可能继续使用恢复导航，因此本次仅删除当前 UI，不删除其宿主协议处理。
历史恢复入口复用同一个宿主 bridge 的注册、来源校验和撤销生命周期，使用独立的
`workshopAuthRecoveryCodec` Envelope v1：宿主发送
`workshop-recovery-capability`（同一 `bridgeId`），iframe 只在明确点击后发送
`open-workshop`（`bridgeId` 与 canonical relative `returnTo`）。宿主从已登记的 DaoYuan
origin 构造绝对地址，仅接纳 `/workshop` 与 `/workshop/**` 页面，拒绝 `/workshop/api/**`、
外部地址与路径逃逸，然后在宿主调用两参数 `window.open(href, '_blank')`，让 TauriTavern
移动端 opener 接管。跨域 iframe 内普通 `_blank` 链接不能替代此导航。

这一独立 capability 不改变已发布 external Auth v2 的 writer、reader 或 start URL allowlist。
Scripts 与 Workshop 独立发布：旧 frame 忽略恢复协议，新 frame 只有收到恢复 capability 才发送
请求；旧 host 的 OAuth capability 不能被当作支持恢复导航。普通浏览器和旧 host 保留普通链接。
恢复能力只附着于当前 OAuth bridge：`bridgeId`、parent window 与 origin 都匹配时才启用；
收到不同身份的 OAuth capability 时立即撤销恢复标记，同一身份的重复公告不清除标记。
客户端不另存一份恢复 bridge 身份，过期或降级 host 的恢复消息也不能重新启用旧能力。
恢复界面始终提供可选中复制的页面地址。v1 消息只存在于活动 frame/host 内存；旧 CDN host 和
缓存 frame 仍可互通其原有 OAuth 协议，未来改变恢复协议时须保留可达的 v1 reader。
宿主关闭、替换或撤销时同时撤销恢复请求处理。此桥接不提供 native opener 成功 ACK，成功投递
不等于浏览器已打开，因此保留地址复制出口。

恢复导航不会创建 OAuth attempt、绕过 Cookie probe 或同步 Safari 与 WebView 登录状态；用户
在新浏览器页面继续登录和使用 Workshop。已验证 external/native 宿主的 Cookie 往返失败时，完整账户登录仍停止
在授权前。iOS major version 不作为能力证据；Safari 26.2 重新启用 CHIPS 也不能代替目标
WKWebView 的实际往返检测（[WebKit Safari 26.2 发布说明](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/#web-compatibility)）。

#### 3.5.2 attempt 创建与 OAuth start

1. 用户点击后，iframe 使用同源 `POST /api/auth/embed/external/attempt` 发送 current-only external Auth Envelope v2，`data` 只包含规范化的内部 `returnTo` 与精确当前 `legalVersion`。唯一共享 allowlist 为 `/embed/**`、`/workshop` 与 `/workshop/**`；绝对 URL、scheme-relative URL、dot-segment 逃逸、相邻前缀和非规范表示全部拒绝。该请求必须通过浏览器来源证明与严格 JSON/schema 解码。
2. 服务端在环境隔离的 Redis 中创建固定 5 分钟 TTL 的 current-only Envelope v2 `created` attempt，把法律版本与 secret digest 一起保存，并返回 `201` Envelope v2：公开 `attemptId`、只能留在 iframe 内存的 `pollSecret`、绝对 `expiresAt` 和服务端构造的 `startUrl`。`pollSecret` 不得进入 URL、bridge、Web Storage、Analytics 或日志。
3. iframe 通过 bridge 只把 `startUrl` 交给父 runtime。runtime 重新校验其 origin、固定 pathname、唯一参数集、`surface=embed`、`mode=external`、`attemptId` 和内部 `returnTo`，然后才调用两参数 `window.open(startUrl, '_blank')`。URL 不公开或承担 `legalVersion` 权威；版本只来自已创建的一次性 attempt。bridge 不返回任何 secret，也不成为通用外链 opener。当前 bridge 没有宿主 opener ACK，iframe 只能确认打开请求已发给父 runtime，不得向用户声称系统浏览器已经成功打开。
4. 系统浏览器请求 `GET /api/auth/discord/start?surface=embed&mode=external&...`。start 在生成 PKCE/OAuth state 前原子认领对应 attempt，并只从认领结果取得当前法律版本；只有 `created`、未过期且版本精确当前的 attempt 才能变为 `started`、以 `302` 导航 Discord 并写入 state Cookie。对应的加密 HttpOnly、`SameSite=Lax` state Cookie 最多有效 10 分钟，所有 state 都签入 `legalVersion`；external state 记录 `attemptId` 但不记录 `pollSecret`，DPoP state 则记录完整绑定 Envelope，同样不记录 poll secret。URL 中额外/重复的 `legalVersion`、旧 external/DPoP attempt 以及 v1-v4/flat 旧 state 全部失败关闭并要求重新发起登录。
5. Discord 授权请求只使用 `identify`、PKCE S256 和一次性 state；重复、过期或状态错误的 attempt 不得再进入 Discord。

#### 3.5.3 callback 与两个 Cookie jar

1. Discord 回到 `/api/auth/discord/callback` 后，Wiki 同时验证 query `state`、对应 state Cookie、JWE issuer/audience/时效、PKCE verifier 与内部 `returnTo`。state Cookie 在可恢复的 callback 成功或失败响应中都立即清除。
2. 用户取消会向 attempt 写入 `cancelled`；Discord 错误、code 交换失败、User DTO 非法或接力存储失败写入 `failed`。成功时 callback 用 code + PKCE 交换 token，只调用一次 `/users/@me`，并只从已验证 state 取得当前 `legalVersion`，创建 30 天固定到期的 current-only Envelope v3 会话 JWE，再以“第一份结果获胜”写入 `started` attempt。
3. callback 同时在**系统默认浏览器的 Cookie jar** 写入主会话 Cookie。external callback 页只显示“返回原页面”的静态结果，不依赖 opener、`postMessage`、BroadcastChannel、Web Storage 或 `window.close()`。
4. 原 TauriTavern iframe 位于 **WebView 的 Cookie jar 及当前顶层分区**，不能假设看到系统浏览器在 callback 中写入的主 Cookie。两个 Cookie jar 之间不复制 Cookie；服务端 attempt 只以不暴露 JWE 的方式把同一会话结果接回原 iframe。

#### 3.5.4 结果一次性消费、Partitioned Cookie 与最终确认

1. 原 iframe 按 500 ms 起步、最长 2 s 的有界指数退避，向 `POST /api/auth/embed/external/attempt/result` 发送含 `attemptId` 和 `pollSecret` 的同源 Envelope v2。`pending` 只表示 callback 尚未完成，不消费 attempt。
2. 完成结果必须通过 secret digest 常量时间比较，再以原子 `GETDEL` 只消费一次。取消或失败返回对应状态；成功结果还必须重新解密并验证 session JWE。错误 secret、过期、重复消费、未知未来 schema 或 Redis 故障全部 fail closed。
3. 验证成功时，result 响应在**发出轮询请求的原 WebView 顶层分区**写入现有 `__Host-daoyuan-embed-session` HttpOnly、Secure、`SameSite=None`、`Partitioned` Cookie；响应体只返回 `succeeded`，不返回 token 或 profile。
4. `succeeded` 只表示 result route 尝试写 Cookie，不能单独作为 UI 登录成功的证据。iframe 必须随后重新请求 `GET /api/auth/session`，解码 browser Envelope v2，并且只有得到 `authenticated: true` 才能关闭 Dialog、广播 session change 和显示“Discord 已连接”。
5. 最终确认得到 `authenticated: false` 时必须保留可重试 Dialog，并按 `cookie-missing`、`session-invalid` 或兼容 reader 的 `unknown` 告诉用户真正发生了什么；不得把它们再折叠成“Discord 已连接，但 WIKI 暂时没能完成登录”。

#### 3.5.5 后台、断网与超时

- external attempt 的过期时间由服务端创建时固定，不因页面转入后台、轮询暂停或重试而延长。OAuth state Cookie 最多 10 分钟，external attempt 只有 5 分钟；external 路径以较短的 attempt 时限为准。
- 仅仅切换到系统浏览器或让 TauriTavern 进入后台，不等于登录失败。WebView 可能暂停 JavaScript timer 和网络；只要原页面与 JavaScript context 仍存活，在 5 分钟截止前返回时，客户端可继续轮询并消费已完成结果。
- 创建、轮询或最终 session 确认时真正断网，属于 network failure，应显示检查网络的提示；后台超过绝对截止时间、或计时器恢复时 attempt 已过期，属于等待超时/接力失效。两者必须使用不同用户文案。
- 关闭 Dialog、iframe 卸载或开始新登录会终止本地 fetch/timer 并停止旧轮询；不会远程删除 attempt，旧记录按原 TTL 自然过期。页面不在无用户 attempt 时常驻轮询，也不跨标签页恢复 `pollSecret`。

## 4. 会话模型

### 4.1 会话内容

会话是服务端加密且认证的固定 30 天 JWE。当前 JWE claims 的实际 wire 是 **current-only Envelope v3**，不是顶层 `{ version: 1, ... }`：

```ts
type DiscordSessionClaimsEnvelopeV3 = {
  schemaVersion: 3;
  data: {
    discordUserId: string;
    username: string;
    displayName: string;
    avatarHash: string | null;
    sessionKey: string;
    legalVersion: "2026-08-28";
  };
};

// 解密、验证并合并 JWE iat/exp 后的服务端视图，不是 wire shape。
type DiscordSession = {
  version: 3;
  id: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
  sessionKey: string;
  legalVersion: "2026-08-28";
  issuedAt: number;
  expiresAt: number;
};
```

- JWE 受保护头固定约束 `alg=dir`、`enc=A256GCM`、`typ=daoyuan-session+jwe`；`iss`按环境隔离，`aud`、`iat` 和 `exp` 都必须通过验证。
- writer 和 reader 都只接受当前 Envelope v3 与精确当前 `legalVersion`。v1/v2、flat legacy、缺少/旧版法律版本及未知未来版本均无当前同意证据，按无效会话处理并要求重新登录；不保留迁移、别名或双写。
- `discordUserId` 只允许存在于加密会话内部和当前服务端请求内。
- `sessionKey` 是每次登录生成的随机、非账户标识值，用于把当前标签页额度缓存绑定到当前会话；不得从 Discord ID 派生。
- 会话不滚动续期。访问、点赞、Storage Access 与跨标签页同步都不得延长 30 天到期时间。
- Discord 资料快照只在新登录时更新。本版本不后台调用 Discord API；Discord 侧撤销授权也不即时终止已经签发的 DaoYuan 会话。
- 同一浏览器允许退出后切换 Discord 账户；每个账户拥有独立额度。

### 4.2 Cookie

Production 与 Preview 的主会话 Cookie：

```text
__Host-daoyuan-session
HttpOnly; Secure; SameSite=None; Path=/; Max-Age=2592000
```

嵌入回退会话 Cookie：

```text
__Host-daoyuan-embed-session
HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=2592000
```

- `Partitioned` Cookie 按顶层站点隔离，同一个 Discord 账户在不同 SillyTavern origin 中需要各自建立嵌入会话上下文。
- 本地 `http://127.0.0.1:3000` 与 `http://localhost:3000` 使用非 `__Host-`、非 Secure 的 development Cookie 名称；不得把该降级带到 Preview 或 Production。
- 客户端 JavaScript不能读取任何会话 Cookie。
- Workshop principal reader 接受主 Cookie 或在实际 Tavern 嵌入上下文完成往返的 embed Cookie；高风险能力仍拒绝用户 Bearer/DPoP，管理 document 额外要求顶层可见的 primary Cookie。
- 系统浏览器 Cookie、Wiki 顶层建立的分区和 Android `CookieManager` 面向 Wiki URL 注入的 Cookie 都不是 Tavern 嵌入分区。外部授权返回后仍必须由实际 iframe 请求写 Cookie 并通过 session probe 确认。
- 不得只按 WebView 版本推断 Cookie 能否回传；必须以实际嵌入上下文的 probe 往返为准。该探测不额外证明浏览器是否真正执行 CHIPS 分区隔离。

### 4.3 对外会话 Envelope

`GET /api/auth/session` 固定 `private, no-store`，当前 writer 返回 **browser Envelope v2**，只包含 UI 所需字段：

```ts
type AuthSessionWriterUnauthenticatedReason =
  | "cookie-missing"
  | "session-invalid";

type AuthSessionAuthenticatedData =
  {
    authenticated: true;
    profile: {
      username: string;
      displayName: string;
      avatarUrl: "/api/auth/discord/avatar" | null;
    };
    sessionKey: string;
    expiresAt: string;
  };

type AuthSessionWriterData =
  | {
      authenticated: false;
      reason: AuthSessionWriterUnauthenticatedReason;
    }
  | AuthSessionAuthenticatedData;

type AuthSessionReaderData =
  | AuthSessionWriterData
  | {
      authenticated: false;
      reason: "unknown";
    };

type AuthSessionResponseWire = {
  schemaVersion: 2;
  data: AuthSessionWriterData;
};
```

服务端检查允许的 Cookie 来源，并以下列规则生成未认证原因：

- 请求中所有允许的会话 Cookie 都缺失：`cookie-missing`。
- 至少存在一个候选 Cookie，但所有候选都无法通过 JWE/schema/环境/时效验证：`session-invalid`。如果调用方显式允许 embed fallback，损坏的主 Cookie 不会阻止继续检查合法 embed Cookie。
- canonical `GET /api/auth/session` 在聚合检查后负责收敛无效状态：`session-invalid` 时按原 writer 属性过期 primary 与当前分区 embed Cookie；损坏 primary 后仍有合法 embed 时继续返回已认证，并只过期 primary。`cookie-missing` 与合法 primary 都不产生清理 `Set-Cookie`。不得在单个 JWE decrypt catch 中提前删除 Cookie，否则会误删后续仍可验证的 fallback。
- `unknown` 只存在于 `AuthSessionReaderData`，作为浏览器兼容 reader 对旧响应的安全降级：旧版裸 DTO 或旧 Envelope v2 如果只有 `{ authenticated: false }`，会规范化为 `unknown`。服务端 writer 类型和 encoder 不接受 `unknown`。
- 浏览器 reader 在迁移期仍可以解码旧的裸 DTO，但未知未来 Envelope 版本不得回退到 legacy reader。

本节的 Cookie session 响应、BroadcastChannel 与浏览器存储都不得包含 Discord ID、guild、HMAC identifier、Discord access token、session JWE 或消费者 access token。头像通过需要有效会话的同源代理路由返回，浏览器不直接获得包含 Discord ID 的 CDN URL。未来受限 consumer token 只能由独立的 no-store exchange 返回并留在原 iframe/native broker 内存，不能由 `/api/auth/session`、BroadcastChannel 或 storage 传递。

### 4.4 资源服务器凭据与 Workshop 风险边界

本节是第 3.1 节计划选择器在服务端的强制边界，不能只依赖客户端隐藏入口。

#### 4.4.1 Cookie principal

Workshop Cookie reader 沿用共享 verifier 的简单来源优先级：

1. primary Cookie 有效时使用 primary。
2. primary 缺失或无效时检查 embed Cookie；embed 有效时使用 embed。
3. 两者都无效时保持现有 `cookie-missing | session-invalid` 语义。

reader 只验证当前请求携带的 Cookie，不增加双来源账户比对或其它跨请求状态。损坏的 primary 不阻止合法 embed；两个来源同时有效时按固定优先级使用 primary。

即使两个有效 Cookie 解密为不同 Discord subject，也不产生 `account-conflict`、不同时查询两个 Workshop profile，并且不增加服务端冲突记录：primary 仍代表当前浏览器账户并立即胜出。其可见性因 Storage Access 等能力恢复时，当前 iframe 身份可以从旧 embed 账户切换为 primary 账户。只有显式 primary-session adoption/login synchronization 才把 primary 会话写入当前可见的 embed Cookie，使该分区收敛；普通 session/profile/RBAC 读取不得顺带写 Cookie，也不能枚举或同步其它顶层分区。

Cookie 只产生已验证 Discord principal。Workshop 仍在每次请求中读取 PostgreSQL 当前 profile status、owner 和 RBAC；Cookie source 不授予角色，也不绕过 `banned`、CAS、幂等、审计和领域门禁。

#### 4.4.2 能力矩阵

风险按资源与后果分类，不按 HTTP method 分类：

| 能力 | 匿名 | primary Cookie | 可回传的 embed Cookie | 用户 DPoP |
| --- | :---: | :---: | :---: | :---: |
| Wiki 公开页面与榜单 | 是 | 忽略 | 忽略 | 禁止 |
| Wiki 点赞、额度与显式低敏感账户投影 | 否 | 是 | 是 | 可按 endpoint 登记 |
| Workshop 公开 Registry、ReleaseDocument、公开图片 | 是 | 忽略 | 忽略 | 禁止 |
| Workshop 已发布 `.dymod` | 否 | 是 | 是 | 仅 `workshop.artifact-download.v1` |
| Workshop 本地 Registry 验签、LocalSnapshot、预览与求解 | 是 | 不需要 | 不需要 | 禁止 |
| Workshop 显式登记的低至中风险 embed consumer API | 否 | 是 | 是 | 可选兜底 |
| Workshop 作者 dashboard、草稿、版本、private asset、上传与规范化 | 否 | 是 | 是 | 禁止 |
| Workshop 校验、submission、审核、发布与治理 | 否 | 是 | 是 | 禁止 |
| Workshop 发布者状态、角色、处罚和管理员能力 | 否 | 是 | 是 | 禁止 |
| Workshop internal maintenance/publish relay | 否 | 禁止 | 禁止 | 用户凭据禁止 |

Workshop Cookie-only 高风险闭包至少包括 `/workshop/api/authoring/**`、`drafts/**`、`assets/**`、`validation-runs/**`、`submissions/**`、`review/**`、`admin/**`，以及对应 Server Component、raw text、JSON、私有图片和下载入口。所有这些入口必须在进入业务 service 前拒绝用户 Bearer/DPoP，不能因为 GET、HEAD、图片标签或“只读”而降级。

上表的 `.dymod` 行是当前源码的能力边界，不证明任一远端环境已完成历史
public artifact 清理。不得在同一环境中把“public artifact 仍可匿名读取”与
“登录保护已经生效”同时表述为完成。

旧浏览器 presigned upload grant 与 provider callback 已退役。当前
`POST /workshop/api/assets/upload-intents` 和
`POST /workshop/api/assets/upload-intents/[uploadIntentId]/normalize` 都是 Cookie-only
作者能力；源字节经 same-origin normalize 请求进入 server-owned provider PUT，不存在可由浏览器或 provider 调用的
上传授权/callback route。provider credential 不是 consumer token，也不能成为其它 Workshop route 的认证先例。

#### 4.4.3 管理页面顶层与反嵌入边界

所有 `/workshop/admin` 与 `/workshop/admin/**` document 响应，包括登录提示、无权限、未找到和错误页面，都必须由 Workshop route/header 边界加入：

```http
Content-Security-Policy: frame-ancestors 'none'
X-Frame-Options: DENY
```

如果响应已经有 CSP，只在同一个策略中合并 `frame-ancestors 'none'`，不得发送第二个 CSP header 覆盖或意外收紧/放宽其它指令；`frame-ancestors` 必须通过 HTTP 响应头发送，不能改成 `<meta http-equiv>`。两个头必须在页面鉴权结果之前统一应用，避免 `401/403/404/5xx` 或登录提示页成为可嵌入的差异分支。`X-Frame-Options: DENY` 是对仍依赖旧头实现的兼容防线，现代浏览器以 CSP `frame-ancestors` 为主。

Workshop 的嵌入 shell、审核页和其它非管理页面中，所有进入 `/workshop/admin/**` 的管理链接都使用服务端生成或既有 route helper 生成的受约束站内相对 URL，并以普通用户激活 anchor 的 `target="_blank"` 打开新的顶层页面；链接同时显式设置 `rel="noopener noreferrer"`，新管理页面不得保留对原 iframe 的 `window.opener`。不得接受父页面传入任意管理 URL，也不得通过 `postMessage` 委托父页面代为选择目标。进入新顶层管理区后的内部导航保持普通站内导航，不要求每个链接继续写 `_blank`。如果宿主 sandbox 或浏览器策略阻止创建新顶层 browsing context，页面保留可由用户显式打开的精确顶层 URL，不替换 Tavern 宿主页面、不移除响应头，也不在 iframe 内降级渲染管理页。

新顶层 Workshop 只接受该顶层上下文可见的 primary Cookie。原 Tavern 分区只有 embed Cookie 时，不通过 `window.opener`、`postMessage`、URL/query grant、Cookie 复制或新增服务端 relay 把它提升为 primary；`noopener` 边界不能为会话转移而放宽。若新页面没有合法 primary，会显示精确登录提示并调用 Wiki 拥有的顶层认证流程，成功后回到原管理路径再执行 RBAC。普通浏览器可能已经因先前 OAuth callback 拥有 primary，但实现不能依赖这一偶然前置条件。

该边界只阻止管理 document 被 frame，不改变 session source policy。页面和 `/workshop/api/admin/**` 仍分别执行现有 Cookie principal 验证、Workshop profile/RBAC、`banned`/角色状态、同源 mutation guard、精确接口来源检查、CAS、审计及领域门禁；不得因为已有 `frame-ancestors`/`DENY` 而删除其中任何一层，也不得为管理 API 开启宽泛 CORS。

#### 4.4.4 DPoP consumer principal

Workshop consumer allowlist 初始为空。公开 Registry 不增加鉴权，退役 `/workshop/api/configurations/**` 不复活。只有同时满足以下条件的 endpoint 才能在本文件登记：

- 只代表当前普通消费者，不代表作者、审核员或管理员；
- 不读取草稿、submission、审核材料、未发布 artifact、authoring private
  asset、quarantine、角色/处罚历史或他人状态；
- 不改变 package、release、Registry、发布者状态、角色、处罚或上传授权；
- mutation 后果可恢复或最大损失有界，并有幂等、配额和限流；
- 使用独立 audience、最小 scope 和精确 route allowlist，禁止路径/方法通配。

物理位于 private Store 的对象不自动属于上述高风险闭包。Patch 1 中已经发布、
公开列入 current Registry 的正式 `.dymod`，可以由
`workshop.artifact-download.v1` 请求 Workshop 服务端签发短期读取能力；
DPoP principal 不使用 DPoP credential 直接读取 Blob、不能选择 pathname，也
不接收独立 private object fact/Store credential；最终短期 URL 可能包含
provider pathname，但该路径本身不是授权。该例外不得扩张到任何未发布或
authoring private object。

服务端 `consumerPolicies` 登记表是 method/path、audience、scope、TTL、配额和限流的唯一事实源。客户端只提交 plan 中已经登记的 `consumerPolicyId` 与 adapter 生成的 `jkt`，不得提交 audience、scope、TTL 或 route pattern。callback 消费绑定 attempt 后，服务端只按登记表生成 token claims 并写入 `cnf.jkt`；资源服务器同时验证 policy、token claims、精确 method/path 与 DPoP proof 的 key binding。

点赞 consumer policy 是 `wiki.applause.v1`；下载 policy 见下方登记：

| 固定项 | 登记值 |
| --- | --- |
| method + path | `POST /api/v1/characters/applause`；`GET` 或 `HEAD /api/v1/characters/applause/quota` |
| audience | `urn:daoyuan:wiki:applause:v1` |
| scope | `applause:quota:read applause:write` |
| attempt / access token TTL | 各 300 秒；不滚动 |
| proof freshness / clock skew | 最长 60 秒，允许 5 秒时钟偏差；`jti` replay key 保留 71 秒 |
| 业务配额 | 账户每日 200、单角色每日 80、单批最多 100 |
| consumer request limit | 每个 consumer subject 每 60 秒最多 120 次 |

这些值只由 Wiki server 登记表写入或执行。attempt create/result 请求只携带版本化绑定和内存 poll secret；任何客户端 `audience`、`scope`、TTL、method/path、配额或限流字段都会被拒绝。资源 query 继续由既有 applause request schema 验证，不能扩大登记 path。

已实施的第二个 policy 是
`workshop.artifact-download.v1`：

| 固定项 | 目标登记值 |
| --- | --- |
| method + path | `GET` / `HEAD` 精确登记 artifact、同一 release 的 `entries/:entryId/preview` 与 `/workshop/api/registry/opening-directory`；无 query，动态段使用 canonical schema |
| audience | `urn:daoyuan:workshop:artifact-download:v1` |
| scope | `workshop:artifact:read` |
| grant / access token TTL | DPoP v2 共享 grant 固定 30 天；access token 固定 300 秒 |
| proof freshness / clock skew | 最长 60 秒，允许 5 秒时钟偏差；`jti` replay key 保留 71 秒 |
| consumer request limit | 每个 policy-scoped subject 每 60 秒最多 120 次；Cookie/DPoP 共用 |
| method 语义 | `GET` 是唯一 Blob URL 签发和下载计数路径；`HEAD` 只做已鉴权预检 |
| `GET` 成功响应 | `200` 专用版本化 JSON Envelope；不返回 `Location`，Blob 由浏览器以无 Cookie/Auth/DPoP headers 的独立请求读取 |
| 最大损失 | 可取得并再分发全部 current Registry 中可安装的已发布 `.dymod`；不含未发布内容、写操作或 RBAC |

该 policy 只授权同源 Workshop 服务端的已发布 artifact 读取。下载在服务端重新验证
current Registry、limiter 与计数 authority 后，使用本环境 credential 签发
exact-path、`GET`-only、300 秒 private Blob URL。token 不直接授权 provider，
也不允许客户端提交 pathname、operation、TTL 或可安装结论。Wiki token mint
与 Workshop resource verifier 必须消费
`@daoyuan/auth/server/dpop-consumer` 的同一规范 policy definition；Wiki 拥有
OAuth/grant/token 签发，Workshop 拥有 Registry/Blob/计数业务组合。

2026-10-04 的统一登录修复扩展该 policy 的 HTTP resource allowlist，保持既有
ID、audience、scope、grant 与持久 state 格式。新预览接口只返回当前可下载 artifact
的内容投影：发布编译器从同一份 `publishedContent` 生成 artifact 与 ReleaseDocument
entries，开局预设同样来自 artifact manifest。词条预览在同一 snapshot 上验证
descriptor freshness 与 artifact admission，拒绝 yanked/不可下载 release；目录保留
available source set、hash、长度与时效校验。预览复用 consumer 认证与请求限流，
不签发 Blob URL、不增加下载计数、不返回草稿或管理字段；HEAD 同样鉴权和查验存在性，
但不返回内容。它增加读取表示，不增加上述最大损失或持久敏感操作权限。
因此不引入另一 policy ID，也不让旧 browser 的封闭 grant-policy reader 因新 ID
清理共享 IndexedDB 凭据。旧客户端仍可使用原下载接口；新版资源服务器支持新路径后，
预览客户端才能使用这些路径。两端未协调更新时失败关闭，不回退到匿名内容。

成功 `GET` 使用 Workshop Registry domain 的独立下载能力 Envelope lineage，
包含 package/exact version/artifact identity、signing key、absolute HTTPS
`download.url` 与 `validUntil`。当前 artifact response 中表示 canonical
同源 API path 的 `artifact.downloadUrl` 不得改解释为 presigned URL。浏览器
从 `unknown` 解码并核对当前固定 artifact identity 后，以
`credentials: "omit"`、`referrerPolicy: "no-referrer"` 且无 Cookie、
`Authorization`、`DPoP` headers 的独立 GET 请求 Blob。DPoP access token/proof
只存在 canonical Workshop 首跳，不进入 provider 或后续 redirect。

`HEAD` 仍验证 Cookie 或 access token、method-bound DPoP proof、canonical
resource、共享 consumer limiter 与 current Registry 可安装性，但成功只返回
`200` 空响应和现有公开 artifact identity headers。它不调用 Blob signer 或
下载计数 authority，不返回 `Location`、presigned URL、`validUntil`、private
pathname 或 Store metadata，也不产生 `artifact_url_issued`。只有 `GET`
执行上述 signer 与计数组合。

应用层 subject limiter 固定为该 policy 独立 keyspace 的 `GET + HEAD 120/60s`；
Cookie 与 DPoP 归一为同一稳定 subject，不能通过切换 transport 获取新额度。
Workshop 的 Cloudflare WAF（历史 Vercel 线为 Workshop Project Firewall）另在认证前为精确 artifact path 配置 `GET/HEAD` method
allow、以 `cf.colo.id + ip.src` 为 characteristics 的 `50/10s` fixed-window edge limit，以及 Preview/Production 两条
默认关闭、环境隔离的 emergency stop。边缘层不是认证或 consumer policy
authority；其 deny/`429` 不得被 Auth facade 解读为 `reauth-required`，也不
删除 Cookie、grant 或 access-token generation。emergency stop 只阻断新的
Workshop 入口，不能撤销已经签发且尚未过期的 Blob URL。

Fallback 使用 [RFC 9449](https://www.rfc-editor.org/rfc/rfc9449.html) 定义的 sender-constrained DPoP consumer token；裸用户 Bearer 不作为 fallback。资源请求必须同时携带 `Authorization: DPoP <access-token>` 与当前请求的 `DPoP` proof。资源服务器验证 token、proof、public-key binding、`htm`、`htu`、`iat`、`jti`、`ath`、audience、scope、精确当前 `legalVersion`、有效期与重放后，只把 token 内的伪名化 subject 交给登记的资源 service；重试也生成新 proof。有效 proof 本身不是身份或授权。该 principal 不能转换为浏览器 session 或 `WorkshopActor`，也不能调用 authoring、review、publication、governance 或 administration service。

当前 DPoP 凭据分为两层：绑定不可导出 P-256 key 的 grant 固定 30 天，并以 current-only IndexedDB state v2 持久化；按 policy 交换的 access token 固定 5 分钟且只存在内存。grant JWT、access-token JWT、attempt/HTTP/Redis 绑定和持久 state 都携带精确当前 `legalVersion`。writer/verifier 只接受各自 current-only v2 与 v2 HKDF key lineage；旧 v1 grant、access token、attempt、持久记录以及缺失/旧版法律版本都立即进入 `reauth-required` 或匿名恢复，不保留 key ring、双 reader 或 30 天兼容窗口。退出原子推进匿名 generation 并移除本地 key/grant；已经签发的短期 access token 不做服务端单枚撤销。`sessionKey` 即使继续作为会话代际标识出现在 session DTO 中，也不是 credential，不能作为 token、grant 或 DPoP key。

持久化设计的原始决策与发布边界见 [`auth-dpop-v2.md`](./auth-dpop-v2.md) 和对应 ADR；当前运行时版本与兼容范围以本文和 [`schema-evolution.md`](./schema-evolution.md) 为权威。Scripts 产物仍只能通过显式 release command 发布，源码存在不能证明任一目标环境已完成协调发布。

不可导出 key 能降低“只泄漏 access token”后的跨环境重放，但不能阻止同一 WebView 执行上下文中的 XSS 调用签名 key。该剩余风险是 DPoP 仍被限制在低至中风险 consumer endpoint、而不进入 Workshop 高风险能力的原因之一。

后续 consumer 的 endpoint、audience、scope、TTL、proof/replay 策略、配额和
最大损失必须继续直接补充到本文与 route matrix，不再创建第二份认证 spec。
`workshop.artifact-download.v1` 的冻结 grant allowlist、旧 grant 一次明确重
登录和资源 `401` 有界恢复见 `auth-dpop-v2.md`；当前源码已在 Wiki registry、
Workshop route 与 browser policy 同时登记，目标环境仍须核对对应部署与 Scripts 发布。机器
`/workshop/api/internal/maintenance/**` 的 Bearer secret 使用独立配置、reader、
route composition 和日志分类，不进入用户 DPoP 分支。

## 5. Storage Access API 与 CHIPS

普通 Wiki/applause 与 Workshop 浏览器 embed 按以下顺序复用登录并发起新授权：

1. 如果已有 partitioned embed Cookie，直接确认会话。
2. 如果浏览器报告当前页面已有 Storage Access，通过同源服务端操作验证主会话，并把同一个加密 token 同步到当前顶层站点的 partitioned embed Cookie；读取时主会话仍优先。
3. 尚未确认会话时保留登录入口；Cookie probe 不可用不能禁用 Storage Access 动作。每次新 OAuth attempt 都须重新确认当前协议与声明，checkbox 不持久化，也不从现有 Discord 会话推定同意。
4. 确认后的 iframe 登录按钮在真实点击内直接调用 `document.requestStorageAccess()`；宿主通过 `postMessage` 转发的点赞手势不能传递浏览器 user activation。请求成功时在原生 Promise 的 fulfillment handler 内直接回调 facade 提交 Cookie OAuth 表单；不得用 async 包装后再在外层 Promise continuation 导航，也不在两者之间等待 session、Cookie probe 或其它网络请求。已确认授权时也直接续接 Cookie 表单，不增加成功后的第二次点击。
5. consumer 的 Storage Access 被拒绝或 API 不受支持后，在本次 generation 内按第 3.1.4 节 fresh session/probe，再选择 Cookie 或已登记 DPoP；准备好后保留本次 consent，通过 `authorize` continuation 的新点击直接导航，不重复刚失败的 Storage Access 请求。未传 policy 的完整会话入口保留原 Cookie 行为：API 不存在时直接提交表单，拒绝时用新点击续接。取消或新 attempt 替换立即丢弃 continuation 与 consent；拒绝不被永久缓存。
6. 选中 Cookie 时，OAuth callback 生成短期、一次性 opaque grant。已有 Storage Access 时 iframe 验证 callback 写入的主会话并同步 fallback；未获得 Storage Access 时才通过同源接口原子兑换 grant，在当前顶层分区设置 embed Cookie。grant 不写 URL、日志或长期存储。只有最终真实 session 读取成功才完成 Cookie 登录；callback 或表单成功均不算会话成功。选中 DPoP 时复用绑定 attempt 的 result 轮询和 credential CAS，不兑换 Cookie grant，也不在 OAuth 后切换 transport。
7. 会话 adoption 只有在 primary 验证成功时才把同一 token 写入 embed，绝不把 embed fallback 提升为主会话；primary 损坏但现有 embed 有效时保留 embed 并只过期 primary。只有两种来源都无法验证时才一起过期。无 opener、结果未送达或最终确认失败时，在原界面点击“已完成授权，继续”，用新 Storage Access 手势复用本次 adoption/确认；不重新授权，不离开原 Workshop 页面。失败保持可重试状态，原 generation 的取消、去重和绝对 deadline 继续生效。
8. WebKit 的 Storage Access 是 per-page 状态，顶层页面刷新后活动访问权会重置，即使授权决定仍被浏览器记住。partitioned fallback 在授权生效期间完成同步，以便刷新后的第三方页面仍可被动恢复同一会话。新 OAuth 完成后不重放已丢弃的点赞。

收到已验证 Tauri external capability 时，保留第 3.1.4 节的 fresh session/probe 选路并使用 external navigation，不申请 Storage Access，也不生成或传递 popup grant。选中 Cookie 时，普通 popup 与 external 都在原 embed 的顶层分区建立同一种 embed Cookie；external callback 另外在系统浏览器 Cookie jar 写入主 Cookie，如第 3.5.3 节所述。选中 DPoP 时使用同一 consumer 绑定与轮询。任何路径登录成功都不重放已丢弃的点赞。

官方 widget 创建 iframe 时必须包含：

```text
allow-scripts
allow-same-origin
allow-forms
allow-popups
allow-popups-to-escape-sandbox
allow-storage-access-by-user-activation
```

同时，iframe 的 `allow` 属性必须显式包含 `storage-access`。前者解除 sandbox 对 Storage Access API 的限制，后者向嵌入文档授予对应的 Permissions Policy；两者缺一时，SillyTavern 等第三方宿主可能无法在用户点击时读取主站会话。

Storage Access API 需要用户激活且受浏览器策略约束；CHIPS 是隔离的兼容回退，不保证旧 WebView 可用。相关平台契约：

- <https://developer.mozilla.org/en-US/docs/Web/API/Storage_Access_API>
- <https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Third-party_cookies/Partitioned_cookies>
- <https://privacysandbox.google.com/cookies/chips>
- <https://developer.android.com/reference/androidx/webkit/ProcessGlobalConfig#setPartitionedCookiesEnabled(android.content.Context,boolean)>

当前 policy 按以下事实执行：旧实现可能忽略未知 `Partitioned` 属性并按普通第三方 Cookie 处理；宿主也可以关闭相关能力。单独看到 `Set-Cookie` 或 OAuth callback 成功不能证明会话可用。普通 iframe 的 consumer 与已验证 external/native 宿主按第 3.1.4 节各自顺序取得能力证据；明确 miss 才允许登记的 DPoP 分支，未知与 probe 错误不会降级。OAuth 后得到 `cookie-missing` 只表示已选 Cookie 计划尚未成功，不能触发 token exchange。Workshop 仅允许 `workshop.artifact-download.v1` consumer；创作、审核、发布、管理员与其它完整会话操作始终 Cookie-only。DPoP key 的 available/unknown/unavailable 使用同一 eligibility 判断，不按浏览器或系统版本分支。

AndroidX 的 `setPartitionedCookiesEnabled` 与对应 startup feature 检查可以用于宿主诊断，或在明确不支持时提前返回 unavailable；它们不进入核心 policy，也不能替代目标 iframe 的实际往返。

本次浏览器登录修复不修改独立 TauriTavern 仓库中的原生 CHIPS/WebsiteDataStore 初始化。自动化 WebKit、普通 iOS Safari 与原生 TauriTavern 分别记录验证；mock Storage Access 或临时修改 native Cookie 配置不构成设备验证。

## 6. 路由契约

| 方法与路径 | 身份 | 作用 |
| --- | --- | --- |
| `GET /api/auth/session` | 可选 | 懒加载当前会话快照；聚合验证失败时对无效 Cookie 执行对称过期，合法 embed fallback 不被损坏 primary 误删 |
| `POST /api/auth/discord/start` | 同源浏览器 + 当前 consent Envelope | 原生 urlencoded 表单写 state Cookie 并 `303` 导航 Discord；旧 JSON 客户端保留 `201 authorizeUrl` Envelope；普通登录的唯一 start |
| `GET /api/auth/discord/start` | 已创建且可原子认领的 external/DPoP attempt | 只接受受约束的 attempt locator，从服务端 attempt 取得法律版本并跳转 Discord；普通 GET 与公开 `legalVersion` query 拒绝 |
| `GET /api/auth/discord/callback` | OAuth state | 交换 code、签发会话、返回来源界面 |
| `GET /api/auth/discord/avatar` | 必须 | 代理当前会话头像 |
| `POST /api/auth/embed/cookie-probe` | 无身份、同源浏览器 | 以 Envelope v1 发出 60 秒无权限随机 challenge Cookie，再确认当前嵌入上下文是否精确回传并立即清除 |
| `POST /api/auth/embed/external/attempt` | 同源浏览器 + 当前法律版本 | 以 current-only Envelope v2 创建最长 5 分钟的 external attempt，返回公开 ID、内存 poll secret 与服务端 start URL |
| `POST /api/auth/embed/external/attempt/result` | attempt secret | 查询并原子消费结果；成功时在当前顶层分区写入 embed Cookie |
| `POST /api/auth/dpop/attempt` | 无身份、同源浏览器 | 使用 current-only Envelope v2 `attemptId + consumerPolicyId + jkt + legalVersion` 绑定并创建最长 5 分钟的一次性 attempt |
| `POST /api/auth/dpop/attempt/result` | 绑定 attempt + 内存 poll secret | 查询并原子消费 DPoP callback 结果；成功时签发 30 天、`cnf.jkt` 与当前法律版本绑定的 grant，不写 session Cookie |
| `POST /api/auth/dpop/token` | current-only grant + DPoP proof | 为 grant 冻结且当前仍启用的一个 policy 签发 5 分钟、同 key/法律版本绑定的 access token |
| `POST /api/auth/embed/bootstrap` | 一次性 grant | 原子兑换 grant，并在当前顶层分区写入 embed Cookie |
| `PUT /api/auth/embed/fallback` | 可选会话 | primary 有效时把同一 token 同步到当前顶层分区的 embed Cookie；embed 已有效时保持原值且不提升为 primary；仅两种来源均无效时清理两者 |
| `DELETE /api/auth/embed/fallback` | 可选 | 显式清退当前顶层分区的 embed Cookie |
| `POST /api/auth/logout` | 可选 | 清除主会话与当前分区 embed 会话 |
| `POST /api/v1/characters/applause` | Cookie session 或 `wiki.applause.v1` DPoP | 执行既有点赞 request schema、账户/角色配额和 consumer 限流 |
| `GET\|HEAD /api/v1/characters/applause/quota` | Cookie session 或 `wiki.applause.v1` DPoP | 返回既有账户/角色额度 headers；query 仍由既有严格 schema 约束 |
| `GET /workshop/api/registry/packages/:packageId/releases/:version/artifact` | primary/embed Cookie 或 `workshop.artifact-download.v1` DPoP | Workshop 验证 current Registry 后签发 exact-path、GET-only、300 秒 private Blob URL 并执行下载计数，再返回 `200` 专用能力 Envelope；浏览器以无 Cookie/Auth/DPoP headers 的独立请求读取 Blob，远端是否生效须核验部署与历史公开对象清理 |
| `HEAD /workshop/api/registry/packages/:packageId/releases/:version/artifact` | primary/embed Cookie 或 `workshop.artifact-download.v1` DPoP | 只做鉴权、limiter 与 current Registry 预检；返回 `200` 空响应和公开 identity headers，不调用 signer/计数且不返回 `Location` |
| `GET/HEAD /workshop/api/registry/packages/:packageId/releases/:version/entries/:entryId/preview` | primary/embed Cookie + 既有访问 flag，或同一 artifact DPoP policy | 同一 current snapshot 的可下载性与时效确认后返回已发布词条投影；匿名 401，private/no-store，HEAD 无正文，不签发下载或计数 |
| `GET/HEAD /workshop/api/registry/opening-directory` | primary/embed Cookie + 既有访问 flag，或同一 artifact DPoP policy | 验证当前 available releases 的开局目录与 source set；匿名 401，private/no-store，HEAD 无正文 |

所有认证响应使用 `Cache-Control: private, no-store` 和 `Cloudflare-CDN-Cache-Control: no-store`（历史 Vercel 线为 `Vercel-CDN-Cache-Control`）。会话变更用的 POST/PUT/DELETE 路由必须执行同源浏览器来源校验；embed grant 兑换、fallback 同步与清退只接受 DaoYuan iframe 发出的同源请求。认证路由不得启用宽泛 CORS。

DPoP consumer fallback 不把 access token 字段追加进 external result v2；它在授权前由第 3.1 节的 policy 选定，并使用独立版本化 attempt/result contract，只签发第 4.4 节登记的低至中风险消费者凭据。OAuth callback 的 DPoP 分支只完成绑定 attempt，不创建会话 JWE、不写 primary/embed Cookie；Scripts 只校验并打开精确 `mode=dpop&attemptId=...` start URL，不接收 token、proof 或 poll secret。

## 7. Embed 短期接力

### 7.1 Popup grant

- grant 使用至少 128 bit 随机值，Redis key 按部署环境隔离，TTL 最多 5 分钟。
- Redis value 只保存已经加密的会话 token，不保存明文 Discord ID、guild 或 OAuth token。
- 兑换使用原子 `GETDEL`；任何 grant 最多成功一次。
- grant 缺失、过期、重复兑换或存储故障都 fail closed，不自动重试。
- grant 优先通过同源 popup `postMessage`，opener 不可用时尝试同源 `BroadcastChannel` 交付 iframe；发送本身不证明交付，embed callback 保留第一方交互/返回动作，原 iframe 保留有界 session 轮询与手动 Storage Access 会话确认，不依赖 WindowProxy 或窗口关闭检测。未交付的 grant 自然过期，不写 `localStorage`，不通过 URL query 返回 grant。

### 7.2 Tauri external attempt

- `attemptId` 与 `pollSecret` 分别由服务端生成至少 192 bit 和 256 bit 随机值；Redis 只保存 secret 的 SHA-256 digest，TTL 从创建起固定为 5 分钟。
- 状态只能按 `created -> started -> completed -> delete` 转换。OAuth start 原子认领，callback 只完成 started attempt 且第一份结果获胜，所有转换保留原 TTL。
- 成功结果只保存现有加密 session JWE，不保存 Discord ID、profile、guild 或 OAuth token；result route 验证 secret、原子 `GETDEL`、验证 JWE 后才写 embed Cookie，响应体不返回 token 或资料。
- `pollSecret` 只存在于创建响应、原 iframe 内存和 result POST body，不进入 URL、postMessage、BroadcastChannel、Web Storage、Analytics 或日志。错误 secret、过期、重复消费、未来 schema 与 Redis 故障全部 fail closed。
- 本节 HTTP/Redis attempt 保持 current-only external Auth Envelope v2；旧 v1 与未知未来版本失败关闭。独立发布的 Auth bridge 按第 3.5.1 节保留既有 v2 消息，并新增可被旧 host 忽略的发现请求，不能以 attempt TTL 删除旧 bridge reader。`@daoyuan/auth/contracts` 只提供 browser-safe codec 和单方法宿主导航端口；OAuth、Redis 与 Cookie 签发仍由 Wiki 独占。
- current result 被消费后不能因为目标 WebView 丢弃 Cookie 而重新取回 session JWE，也不能再切换到 DPoP。DPoP plan 必须在授权前选定并使用独立版本化 contract；不得改变本节 current reader 的含义。

## 8. 用户可见的故障分类

认证客户端必须先保留传输、HTTP、数据格式、Cookie 落盘和会话验证这五层的原始结果，再映射为用户能采取行动的文案。不得再用 `undefined`、单一 boolean 或同一句“暂时没能完成登录”抹平这些结果。用户文案不显示 Envelope、JSON、CHIPS、JWE、Redis 等实现术语，也不暴露内部错误正文。

| 客户端分类 | 判定依据 | 用户文案 | 用户可采取的行动 |
| --- | --- | --- | --- |
| `cookie-roundtrip-missed` | probe 的 set/check 都成功解码，服务端明确确认随机 Cookie 缺失或不匹配，且 policy 没有其它允许计划 | “当前酒馆环境无法保存 Workshop 登录状态，暂时无法完成登录。” | Workshop 仅显示错误，保留原登录入口 |
| `verified-host-unsupported` | 经过精确 bridge/source/config 校验的官方宿主明确报告不支持对应 Cookie 能力，且 policy 没有其它允许计划 | “当前宿主不支持嵌入登录。” | 更新宿主后重试 |
| `capability-probe/network` | probe `fetch` 在非主动 abort、非 deadline 情况下 reject | “无法连接登录能力检测服务。请检查网络后重试。” | 恢复网络后重试 probe |
| `capability-probe/deadline-exceeded` | probe 自身的有界 deadline 到达 | “登录能力检测超时。请重试。” | 重新运行 probe |
| `capability-probe/server-unavailable` | probe 返回 `5xx` | “登录能力检测服务暂时不可用。请稍后重试。” | 稍后重试 probe |
| `capability-probe/response-not-json` | probe `2xx` body 不是合法 JSON | “登录能力检测返回了无法读取的内容。请刷新页面后重试。” | 刷新后重试；持续发生则报告故障 |
| `capability-probe/invalid-schema` | probe JSON 不符合当前或受支持历史 schema | “登录能力检测结果已损坏。请刷新页面后重试。” | 刷新后重试；持续发生则报告故障 |
| `capability-probe/unsupported-schema` | probe 返回未知未来 Envelope 版本 | “当前页面版本过旧，无法识别登录能力检测结果。请刷新或更新后重试。” | 刷新页面或更新宿主/widget |
| `capability-probe/invalid-request` | probe 返回 `400` | “这次登录能力检测请求无效。请刷新页面后重试。” | 刷新官方页面后重试 |
| `capability-probe/unauthorized` | 无身份 probe 意外返回 `401` | “登录能力检测请求未被服务接受。请刷新页面后重试。” | 刷新官方页面；持续发生则报告故障 |
| `capability-probe/forbidden` | probe 返回 `403` | “当前页面不允许执行登录能力检测。请从官方页面重新打开。” | 从官方 Wiki/Workshop 页面重新进入 |
| `capability-probe/unexpected-http-status` | probe 返回其它非 `2xx`，内部保留实际 status | “登录能力检测请求失败。请稍后重试。” | 稍后重试；持续发生则报告故障 |
| `navigation/navigation-unavailable` | DPoP popup 在 OAuth 请求打开前被浏览器阻止 | “登录弹窗被阻止。请允许此网站打开弹窗，或改用顶层登录。” | 允许弹窗后重试，或打开顶层页面 |
| 后续网络无法连接 | attempt 创建、result 轮询或最终 session 确认的 `fetch` 在没有主动 abort 时 reject | “暂时无法连接登录服务。请检查网络后再试。” | 恢复网络后重试当前流程 |
| 后续服务器暂时不可用 | attempt、result 或 session 返回 `5xx` | “登录服务暂时不可用，请稍后再试。” | 稍后重试当前流程 |
| 后续响应不是 JSON | attempt、result 或 session 的 `2xx` body 不是合法 JSON | “登录服务返回了无法读取的内容。请刷新页面后再试。” | 刷新页面后重试 |
| 后续 schema 非法 | JSON 不符合当前或受支持历史 schema | “登录结果格式已损坏。请刷新页面后再试。” | 刷新页面后重试；持续发生则报告故障 |
| 后续 schema 版本过新 | 未知未来 Envelope 版本 | “当前页面版本过旧，无法识别登录结果。请刷新或更新后重试。” | 刷新页面或更新宿主/widget |
| 请求已失效 | attempt 等认证请求返回 `400` | “这次登录请求已经失效，请重新登录。” | 从 Dialog 重新登录 |
| 接力已失效 | result 返回 `401`，包括 secret 错误、attempt 过期或已消费 | “这次登录已经失效，请重新登录。” | 从 Dialog 重新登录 |
| 当前页面不被允许 | attempt、result 或 session 返回 `403` | “当前页面无法继续登录。请从官方页面重新打开。” | 从官方页面/widget 重新进入 |
| 后续其它非 `2xx` | 不属于上述已知语义的 HTTP 状态，内部保留实际 status | “登录请求没有成功。请刷新页面后再试。” | 刷新页面后重试 |
| external Cookie 缺失 | external result 已返回 `succeeded`，但最终 session Envelope 为 `authenticated: false, reason: 'cookie-missing'` | “Discord 授权已完成，但 TauriTavern 没能保存登录状态。请更新 TauriTavern 或系统 WebView 后再试。” | 更新宿主/WebView 后重试 |
| 普通浏览器 Cookie 缺失 | 非 external OAuth 完成后最终 session 为 `cookie-missing` | “Discord 授权已完成，但浏览器没能保存登录状态。请允许网站保存登录信息后再试。” | 调整浏览器 Cookie/隐私设置后重试 |
| 会话未通过验证 | OAuth 完成后最终 session 为 `session-invalid`、兼容 `unknown`，或本地确认请求已被更新会话取代 | “Discord 授权已完成，但登录状态没有生效。请重新登录。” | 重新登录 |
| 等待超时 | external 到达服务端 `expiresAt`，或普通 embed 达到有界等待截止仍没有结果 | “等待授权结果超时。请确认已完成 Discord 授权，然后重新登录。” | 确认系统浏览器流程后重新登录 |
| 用户取消 | Discord `access_denied` 或已验证的 callback/result `cancelled` | “已取消 Discord 登录” | 无需处理，可自行再次点击 |
| Discord/callback 失败 | 已建立 callback 上下文后的 Discord 错误、token/User DTO 失败或 result `failed` | “没能连接 Discord，请再试一次” | 重新登录 |

主动关闭 Dialog、卸载 frame 或新 attempt 取代旧 attempt 导致的 `AbortError` 不是用户可见故障，不得冒充断网。同样，external Cookie result 的 `succeeded` 不得提前显示成功；必须等待第 3.5.4 节的最终 session 确认。DPoP result 必须完成原绑定校验与 credential 安装后才显示 consumer 已连接。

只有 `capability-unavailable` 可以在 `authorizing` 前触发 policy 重新选择。`capability-unknown` 与表中其它故障只能补充证据、重试当前阶段或结束流程；尤其不得因为网络错误、`401/403`、`cookie-missing` 或 `session-invalid` 切换到 DPoP。

## 9. 跨标签页同步

- 使用版本化、同源 `BroadcastChannel` 发送“认证状态已变化”和非识别性额度快照；额度消息可以包含账户总剩余量，以及已触达角色的 `characterId`、剩余量和 reset，但不包含点击事件或完整角色清单。跨标签页不轮询。Cookie popup 的无句柄兜底在 active attempt 内对 `/api/auth/session` 做有界指数退避，并保留显式会话确认；有 Storage Access 时先采用主会话并同步 fallback。external Cookie 与普通/原生 DPoP attempt 只在当前 iframe 的用户发起流程内轮询各自 result route，并以服务端过期时间为绝对截止。
- 登录或退出消息不得包含 profile、Discord ID 或 session token。接收标签页重新请求 `/api/auth/session`。
- 切换账户时，客户端以新的随机 `sessionKey` 绑定额度缓存；不匹配的 `sessionStorage` 快照与 pending 写入立即丢弃。
- 通道不可用时静默退化为各标签页独立懒检查。

## 10. 安全与隐私

- 会话 JWE、OAuth state、PKCE verifier 和 HMAC 密钥均只存在于服务端或 HttpOnly Cookie。
- 额度 Redis key 使用共享 `APPLAUSE_IP_HMAC_SECRET` 对 Discord ID 做版本化 HMAC；来源限流也使用该密钥，但只对归一化 IP 计算。
- 原始 Discord ID 不进入 quota key、quota 响应、日志、Analytics、客户端存储或 BroadcastChannel。`characterId` 只作为当日角色子额度的非身份维度进入 Redis 临时聚合、当前会话的已触达角色缓存和同源 quota hint。
- 唯一例外是 [`workshop-production-access-gate.md`](./workshop-production-access-gate.md) 定义的临时 Preview/Production 准入：原始 Discord ID 只允许进入 Vercel Flags 或 Cloudflare Flagship 的 server-side targeting 配置与单次 evaluation context；仍不得进入客户端、应用日志、Analytics、数据库、Redis/KV、URL、测试 fixture 或仓库 target 配置。
- `APPLAUSE_IP_HMAC_SECRET` 同时保护账户额度 identifier 与 HMAC IP 来源滑动限流。JA4 仅在边缘 provider 支持并经评审启用时参与 WAF（Cloudflare 需要 Bot Management/JA4 entitlement；历史 Vercel 线默认使用），不再构成应用账户额度身份。
- OAuth `state`、相对 return URL、消息 origin/source、session schema 与 Discord User DTO 必须严格校验；异常 fail closed。
- 不记录成功登录、退出、点赞人物或 OAuth 事件。服务错误日志只使用固定分类，不附带 token、code、state、Cookie、Discord ID、profile、characterId、grant 或完整 URL。

## 11. 环境配置

三个运行环境的 Redis 命名空间、共享 HMAC 和会话加密必须隔离；Discord OAuth Application 按 Production 与非生产两组隔离。

```text
DAOYUAN_AUTH_ORIGIN=<当前环境唯一公开 origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client id>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
DAOYUAN_AUTH_SESSION_SECRET=<标准 Base64，解码后恰好 32 字节>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 字节；账户额度与来源限流共用>
KV_REST_API_URL=<Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
```

- Production 使用独立 Discord Application，callback 自动由 `DAOYUAN_AUTH_ORIGIN` 补全为 `https://daoyuan.mayuworld.com/api/auth/discord/callback`。
- Preview 与 Development 共用另一个非生产 Discord Application。两者的 callback 都由各自的 `DAOYUAN_AUTH_ORIGIN` 补全且不带查询参数；Cloudflare 线 Preview 不配置 Vercel Deployment Protection，任何自动化 bypass token 不得进入浏览器可见的 OAuth URL。
- 认证运行时不读取 `VERCEL_AUTOMATION_BYPASS_SECRET`；Preview 环境不得保留该历史配置。
- `DAOYUAN_AUTH_ORIGIN` 是 callback、消息 target origin 与 DPoP 资源证明 `htu` 的唯一公开 origin 权威值。不得从不可信 Host、forwarded header 或代理后的内部请求 URL 拼接这些安全边界 URL。
- 环境缺失或密钥非法时，仅认证、额度与点赞写入 fail closed；公开页面与榜单继续可读。

## 12. 调试与验收

### 12.1 不泄密的调试方法

开发者可以在原 TauriTavern/WebView 的 Network 面板核对以下可见顺序，但不应复制、截图或上报 Cookie、`pollSecret`、OAuth `code/state`、完整 start URL 或响应 `Set-Cookie` 值：

1. `POST /api/auth/embed/external/attempt` 返回 `201` 且是 current-only external Auth Envelope v2；请求与 Redis attempt 都绑定精确当前法律版本。
2. Auth bridge 将服务端 start URL 交给顶层 opener；系统浏览器完成 start -> Discord -> callback。此步不在原 WebView Network 面板中完整可见，不得因此认定 callback 未发生。
3. `POST /api/auth/embed/external/attempt/result` 先可返回多次 `pending`，最后只有一次 `succeeded | cancelled | failed`。成功响应应有在当前分区写 embed Cookie 的 `Set-Cookie` 属性，但调试记录只记“有/无及属性是否合法”，不记值。
4. 紧接着的 `GET /api/auth/session` 应返回 `200` browser Envelope v2。只有 `data.authenticated === true` 才是完整成功；`cookie-missing` 表示这个最终请求没有携带任何允许的会话 Cookie，在紧接 external `succeeded` 的路径中应优先检查目标 WebView 分区是否保存并回送了 result 响应的 Cookie；`session-invalid` 则表示候选 Cookie 已到达，但未通过验证。

客户端与服务端只可以记录固定、低基数的 `stage + reason`；`unexpected-http-status` 可以附带实际数字状态码。`network` 只能由客户端观测，服务端则可区分 invalid request、forbidden、attempt invalid/expired、provider unavailable 与 callback failed。不得记录响应正文，也不得为了调试新增 ID、secret、profile、Cookie 值或完整 URL。

### 12.2 迁移验收：最小复现矩阵

以下是当前认证编排的实施门禁。共享 browser facade、Cookie probe、首个 DPoP consumer、Workshop Cookie source policy 与管理 document 边界均已在本地源码实施；每个故障分支都要断言“内部分类 + 用户文案 + 可重试状态”，不只断言有错误文字：

- `@daoyuan/auth/browser` 的导出与依赖边界测试必须证明只有显式 `./browser` 子路径可达 public facade、不可变状态/结果和最小 port types；内部 policy/coordinator/adapters 不可通过 deep import 访问，browser import graph 不得到达 React、Next、`server-only`、Cookie/JWE writer、Redis、任一 app source 或 `@daoyuan/ui`。
- Wiki 与 Workshop wrapper 必须通过同一个 browser facade conformance suite；wrapper 只能提供 surface、受约束 `returnTo`、已登记 policy、host navigation port、展示回调和 Cookie 完成后的权威 session/RBAC 动作，不能各自实现 popup/grant/bootstrap/session confirmation、错误归类或 fallback 状态机。
- facade 的 fake-port contract tests 分别替换 capability、navigation、same-origin Wiki HTTP、credential/session 与 clock；每个 port 只观察自己的输入输出，测试中不需要 React、Next runtime、真实 Cookie、Discord、Redis 或 Workshop 数据库。
- presenter table test 必须穷尽每个 `stage + reason + 必要 surface/transport`，逐项锁定第 8 节的 severity、精确文案和语义恢复动作；新增 failure variant 而没有映射时必须在类型检查或测试中失败。Wiki 与 Workshop wrapper contract test 只允许改变 toast/Dialog/页内位置，不得覆盖文案、降级 action、执行任意 URL 或把主动 abort 显示成故障。
- 对每个 surface/access class 组合做 `selectAuthPlan()` table test；输入不包含 OS、浏览器或版本，Workshop 高风险永远不能产生 DPoP plan，未登记 consumer policy 或 `dpopKey !== "available"` 也不能产生 DPoP plan。
- Cookie plan 永远没有 `consumerPolicyId`；DPoP consumer 的共享 contract、Wiki
  registry、资源 verifier 与 browser policy 必须同时就绪。测试必须覆盖实际
  `workshop-tavern-iframe + workshop.artifact-download.v1`，不能以 Wiki surface
  的下载 policy 用例替代；未知 policy 和 Workshop 完整会话始终失败关闭。
- DPoP attempt 的 HTTP、Redis 与 OAuth state 表示都使用同一个 current-only Envelope v2 codec；覆盖当前 encoder/decoder、未知字段剥离、v1/损坏输入与未知未来版本失败关闭，不接受 flat `{ schemaVersion, attemptId, consumerPolicyId, jkt, legalVersion }`。
- DPoP callback 的 `consumerPolicyId`、`jkt` 或 `legalVersion` 与绑定 attempt 不一致时失败关闭；attempt 不得被换绑、重复消费或降级成未绑定 grant mint。
- Token 的精确 method/path、audience、scope、TTL、配额和限流只能来自服务端 `consumerPolicies` 登记表；客户端传入同名字段、额外 scope 或不同 audience 时必须被拒绝，而不是覆盖登记值。
- 普通浏览器 Cookie 能力未知或初次不可用时，登录入口与 Storage Access 均可达；成功的原生 fulfillment handler 内立即 POST，无外层 Promise 跳转或 session/probe/其它网络等待。consumer 拒绝/不支持后验证 fresh session/probe 与 Cookie/DPoP 选择，后续新点击不重复 SAA；取消或替换后旧 continuation 不能启动导航。当前 consent 每次新 attempt 重新确认，未传 policy 的完整会话入口保持 Cookie-only。
- 普通 iframe 与已验证 external/native 宿主分别覆盖 probe Cookie 能回传、合法往返确认未回传；官方宿主另覆盖经验证的明确不支持。只有后两类 evidence 产生带精确 reason 的 `capability-unavailable`，Storage Access 拒绝本身不是 evidence。版本或 native capability 只能辅助诊断，不能替代实际往返结果。
- fresh session 已合法时断言不执行 probe；同一 active generation 的并发 probe 调用只产生一次往返，流程结束不保留结果，下一次需要预检的明确登录重新往返。测试同时断言不读写 Web Storage、IndexedDB、额外 Cookie、module/global capability cache 或服务端 capability 状态。
- 普通 iframe 与已验证宿主的 probe 分别注入非主动网络 reject、deadline、`5xx`、非 JSON、当前 schema 非法、未知未来 Envelope、`400/401/403` 与其它 HTTP status；逐项断言表中不同的 `capability-probe/*` 分类、用户文案、行动和可重试状态，并断言全部保持 capability `unknown`、终止当前流程、不启动 OAuth、不切换到 DPoP。
- 设置入口分别验证真实 Cookie 与对应有效 consumer 的单一已连接/退出呈现、无 profile 虚构、持久 logout 失败可重试，以及行内登录成功不授予创作等完整会话权限。普通浏览器 DPoP 用本地 OAuth fixture、真实 WebCrypto/IndexedDB 与资源请求验证新手势 `_blank`/`noopener` 导航、绑定轮询、CAS 和取消/deadline；Chromium、WebKit/iPad 上下文与物理设备证据分别记录。
- 宿主已完成原公告后再安装 frame listener，验证新增 capability 请求可恢复同一 bridge；伪造 source/origin、未知版本和 dispose 后请求均无效。固定旧 capability/open bytes 继续可读，旧 host 忽略新增请求；不得把后一组合声称为已保证的延迟发现。
- Policy 的内部 `capability-unknown` 不得直接成为用户文案；Coordinator 必须保留产生它之前的具体 adapter failure。主动取消、卸载与 generation replacement 不产生错误或 toast，也不能被分类成 `network`。
- 只有带 `cookie-roundtrip-missed | verified-host-unsupported` 的 `capability-unavailable` 可以在授权前选择 policy 允许的 DPoP consumer plan；OAuth state 错误和授权后 `cookie-missing` 同样不得改变已选 session transport。
- Coordinator 覆盖完整状态转换、重复开始、主动取消、绝对超时、页面后台恢复、AbortSignal 和旧 generation 晚到结果；任何流程最多产生一个 terminal result。
- 普通 popup 达到绝对 deadline 时必须进入 `failed` 并清除 active attempt；随后分别注入 opener 与 BroadcastChannel 晚到成功结果，都必须被忽略，且不能影响下一次登录。
- popup callback best-effort 发送 opener 或 BroadcastChannel 通知；覆盖正确与错误 origin/surface/requestId/source、无 ID 的已绑定 legacy 结果以及晚到/重复结果。无 WindowProxy 仍能收到关联结果或轮询；发送或 bootstrap 成功不能代替最终 session。embed callback 在确认失败时保持第一方交互/返回按钮，无 opener 或分区 channel 未送达时保留手动 Storage Access 会话确认，不能自动关闭页面或再启动 OAuth。
- 原生表单用真实浏览器与本地 provider fixture 验证同源 POST、唯一 current request envelope、顶层 state Cookie、`303` 及临时 form 清理后导航仍有效；旧 JSON `201`、普通 GET 拒绝、表单编码/解码字节上限与非法/重复字段保持覆盖。宿主 fixture 必须包含实际 no-referrer iframe 策略，验证文档 meta、真实 Origin 和跨源 provider 的 Referer 缺失；顶层 popup 与 redirect 均需验证到真实 session。自动化 WebKit 与真实 iOS Safari、原生 TauriTavern 的结果分别记录，不能以 mock SAA 或 native Cookie 配置替换设备证据。
- bootstrap、fallback 等无 body `204` 路由分别覆盖成功、断网、`401/403` 与 `5xx`，断言它们使用与 attempt/session 相同的类型化分类和文案，不得退化为 `false` 或 Cookie 保存失败。
- 在 attempt 创建前断网，以及 callback 完成、返回 TauriTavern 后在 result/session 阶段断网：都保留对应 stage 并显示网络文案，不显示 Cookie 或数据格式文案。
- 分别让 attempt、result 与 session 返回 `5xx`：都显示服务暂时不可用文案。
- 分别返回不是 JSON、当前 schema 不接受的 JSON 和未知未来 Envelope：产生 `response-not-json`、`invalid-schema` 与 `unsupported-schema` 三个不同分类和表中对应文案；未知未来版本不得降级为 legacy。
- 让 result 返回 `succeeded` 但在目标 WebView 丢弃/拒绝 `Partitioned` `Set-Cookie`：最终 session 返回 `cookie-missing`，并显示 TauriTavern/WebView 更新文案。
- 向最终 session 请求注入损坏、过期、错误环境或未知 schema 的 JWE：返回 `session-invalid`、按原属性过期无效 Cookie，并显示重新登录文案；损坏 primary 与合法 embed 并存时仍以 embed 认证且只清 primary。
- 向 DPoP IndexedDB active key 注入精确旧 v1、损坏 grant 或 key/JWK 不匹配记录：首次读取必须原子替换为新的匿名 v2 generation；随后当前授权可以通过同一 CAS owner 安装并恢复新的 v2 credential，不能恢复 v1 reader 或 retained key。
- browser session contract 必须证明 writer/encoder 拒绝 `unknown`，同时兼容 reader 仍把缺少 reason 的历史响应规范化为 `unknown`。
- Workshop Cookie reader 同时收到两个有效但 Discord subject 不同的 primary/embed Cookie 时必须选择 primary，不产生冲突 DTO、第二个 actor 或服务端状态；primary 缺失或损坏时仍可选择合法 embed。显式 adoption 覆盖当前可见 embed Cookie 后再次读取必须收敛到 primary，普通 session/profile/RBAC GET 则不得写 Cookie 或触碰其它分区。
- 将 TauriTavern 切到后台后在 5 分钟以内返回：已完成 callback 时应继续成功；超过服务端 `expiresAt` 再返回：显示等待超时或接力失效，不显示断网。
- 覆盖 Discord 取消、callback exchange/User DTO 失败、错误 `pollSecret`、attempt 重复 start/完成/消费，并确认只有第一份完成结果和第一次有效消费生效。
- Workshop route drift test 必须把新增 route 分类为 anonymous、Cookie-only high-risk、allowlisted consumer 或 isolated machine；高风险 GET/HEAD/raw/image、公共 Registry/Blob 和 maintenance Bearer 都不能继承用户 DPoP verifier。
- artifact `HEAD` 必须使用 `HEAD` 绑定的新 DPoP proof 并消耗与 `GET` 相同的
  policy limiter，但不能调用 Blob signer/下载计数、不能继承 `GET` 的
  `Location`，也不能产生 `artifact_url_issued`；signer 或计数 authority 故障
  不得使合法预检失败。
- artifact `GET` 必须返回 `200` 专用能力 Envelope，不允许 canonical
  Cookie/DPoP 请求跨源 `3xx`；Blob 第二跳固定
  `credentials: "omit" + no-referrer` 且无 Cookie/Auth/DPoP headers，未知或
  未来 Envelope、identity 不匹配、已过期能力都失败关闭。
- Cookie/DPoP transport 混用和 `GET`/`HEAD` 切换不能绕过同一 Workshop policy
  subject `120/60s`；独立 edge `50/10s` 使用 provider-specific network
  characteristics，不改变 subject、grant 或业务
  计数。两条默认关闭的 environment-specific emergency stop 只覆盖精确
  artifact path，启停和 readback 不得联动另一环境或改动其它 Firewall 规则。
- Workshop 管理页面 header test 覆盖 `/workshop/admin` 与嵌套路径的成功、登录提示、无权限、未找到和错误 document，断言单一有效 CSP 含 `frame-ancestors 'none'` 且 `X-Frame-Options` 精确为 `DENY`；管理 API 仍覆盖 Cookie、RBAC 与来源拒绝，不能把页面响应头当作 API 鉴权。
- 浏览器验收从允许嵌入的 Workshop 页面点击管理入口，断言链接使用受约束 href、`target="_blank"` 与 `rel="noopener noreferrer"`，在新的顶层 browsing context 落到精确管理路径且 `window.opener === null`，原 Tavern 页面保持不变；直接把管理 document 放入任意 iframe 必须被浏览器拒绝渲染。宿主 sandbox 或浏览器策略阻止新页面时只显示可显式打开的精确顶层链接，不在 frame 内移除或绕过响应头。
- 新顶层管理页只有 Tavern embed Cookie、没有 primary 时必须保持未认证并进入 Wiki 顶层登录；不得读取或兑换原分区 Cookie，不得在 URL、opener/message 或新增 relay 中传递 session/grant。顶层登录成功后回到精确管理 `returnTo` 并重新执行 profile/RBAC。

### 12.3 全面验收

以下是当前流程回归与目标迁移完成后的联合验收要求，不表示某个远程环境已经完成真机验证。至少覆盖：

- OAuth state 错配、过期、重复 callback、PKCE、Discord error 和 token/User DTO 损坏；缺失、重复、旧版 `legalVersion` 与旧 state 全部失败关闭。
- Wiki 轻量登录 Dialog、Wiki/Workshop 账户设置和 Workshop 页内登录动作的 checkbox 默认未选中，确认前不能启动 OAuth；唯一协议与声明使用当前版本和固定产品名称，已移除的用户协议与隐私政策不得继续出现在入口、导航或 sitemap。
- 30 天固定到期、不滚动续期、退出与账户切换。
- 主站桌面 `_blank` 原生 POST、移动端 `_self` POST、导航派发失败、缺少窗口句柄仍可确认、设置内取消/错误/退出重试、轻量登录 Dialog 恢复和错误内联。
- embed 已有 partitioned Cookie、已有 Storage Access、用户手势授权、拒绝、无主会话、popup 无 opener、`window.open()` 空引用、grant 单次兑换和旧 WebView 退化。
- 官方 Tauri host capability 的精确 source/origin/bridge/URL 校验、applause 与 term-widget 共用 adapter、external attempt 单次认领/完成/消费，以及 external 失败不退回 WebView popup。
- external Auth HTTP/bridge Envelope v2、current-only session JWE claims Envelope v3 与 browser session Envelope v2 的 round-trip；旧 session 无当前同意证据，和未知未来版本一样 fail closed。
- external Cookie 授权成功后必须再次确认 `/api/auth/session`；断网、非 `2xx`、无效 JSON/schema、Cookie 缺失、session 无效/未知和绝对超时显示第 8 节对应的不同文案。DPoP 成功验证绑定 grant 并安装 consumer credential，不伪造该 session。
- Safari 第三方页面无 embed 会话但主站已登录时，可以在 Storage Access 授权后同步并使用主会话完成 applause；顶层页面刷新、活动 Storage Access 重置后，仍能通过同一顶层分区的 fallback 恢复会话。
- popup 消息的精确 origin/surface/requestId/source 校验，拒绝 `*`、null origin、错误 ID、self/parent/非 Window source；无 ID 历史结果仅接受已绑定来源。
- 未登录 POST/quota 为 `401`，公开榜单保持匿名可读。
- 首次会话检查前不乐观点赞；Storage Access 找到既有登录时只自动执行一次原点击；OAuth 成功后不重放。
- 会话过期 `401` 回滚 pending、打开轻量 Dialog、不重试。
- profile、quota、BroadcastChannel、日志与 Redis key 均不泄露 Discord ID、guild、token 或事件级/跨日个人点赞历史；角色子额度只保留当日聚合。
- Production 与非生产不复用 OAuth Application；Production、Preview、Development 的会话密钥、Cookie 上下文、Redis key 与 HMAC 结果互不复用。
- “操作系统 × 浏览器 × 版本”只作为自动化/真机维度和诊断标签；至少覆盖目标 Android WebView、Chrome、Safari/WKWebView、普通 iframe 和 Tauri host。临时 workaround 只留在对应 adapter，具有明确删除条件，且不能改变第 4.4 节权限矩阵。

## 13. 明确接受的限制

- 旧 Vercel Deployment URL 如果仍运行匿名写入代码且仍持有 Redis 凭证，可以绕过新账户认证和额度；本版本不新增 deployment protection、Redis 写入栅栏或旧部署清理。
- Storage Access、第三方 Cookie、弹窗与外部浏览器行为由宿主和浏览器策略控制。官方 widget 在现代浏览器尽可能兼容，旧 WebView 只 best-effort。
- Tauri external relay 已在当前源码实现，但每个运行环境只有在 Wiki 路由已部署、且 applause 与 term-widget 都显式发布了匹配资产后才能声称对该环境生效。仓库文档不代替远程部署/发布回读；安装版 macOS TauriTavern、真实 iOS 设备与目标 WebView/WKWebView 的 opener、后台恢复和 CHIPS 分区行为仍需在对应发布候选上独立验收。
- 当前不即时感知 Discord 授权撤销、封禁、退出其他设备或 guild 成员关系变化；固定会话可持续到 30 天到期或用户在本浏览器退出。
- Workshop 退出只能清除当前浏览器上下文可见的主 Cookie 和当前 CHIPS 分区；不支持或当前不可见 primary Cookie 的其它 Tavern 分区可能继续持有完整 Workshop Cookie principal，并保留创作、审核、发布、角色和管理员权限直到固定 30 天 Cookie 到期，或在该分区再次登录/退出时被覆盖。产品再次确认接受这一结果，以保持认证服务无额外撤销状态，并避免撤销存储、跨分区同步与每请求查询的复杂度；不新增服务端撤销表、`sessionKey` 撤销标记、每请求撤销查询或跨分区同步。
- Workshop 创作、审核和发布 iframe 仍可以运行在任意父页面中，产品明确接受其点击劫持、视觉覆盖、输入诱导和宿主控制风险；本版本不增加父页面 allowlist、frame attestation 或额外宿主信任状态。`/workshop/admin/**` document 不在此接受范围内，必须由 `frame-ancestors 'none'` 与 `X-Frame-Options: DENY` 禁止嵌入，并通过隔离 opener 的新顶层页面链接进入。
