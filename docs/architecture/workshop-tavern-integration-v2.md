# Workshop V2 Tavern 集成与本地安装规格

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中 pre-launch session rebaseline 是历史决策；现行 v1 已成为 shipped baseline，后续跨 Workshop/Scripts/Tavern 的协议演进遵循 [`schema-evolution.md`](./schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：已实施；Workshop 已于 2026-08-30 发布
>
> 日期：2026-07-23
>
> 最近更新：2026-09-11
>
> 配套 ADR：[`2026-07-23-workshop-tavern-integration-v2.md`](../decisions/2026-07-23-workshop-tavern-integration-v2.md)
>
> Patch 1：[`workshop-v2-patch-1-private-artifact-delivery.md`](./workshop-v2-patch-1-private-artifact-delivery.md)
>
> 《道渊》角色卡运行时增量设计：[`workshop-daoyuan-card-integration.md`](./workshop-daoyuan-card-integration.md)
>
> 上位规格：[`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)、[`workshop-dymod-format.md`](./workshop-dymod-format.md)
>
> 认证事实源：[`discord-auth-spec.md`](./discord-auth-spec.md)

本文定义 Workshop V2 如何通过运行在 SillyTavern / JS-Slash-Runner 中的
Scripts 交付物，打开 Workshop iframe modal，并把浏览器内的配置预览扩展为
对当前 Tavern 角色的真实 DLC/MOD 管理能力。

本文与配套 ADR 已完成 P0/P1 决策确认，并记录当前实现边界。Workshop 已于
2026-08-30 发布；本文描述的浏览器与 Tavern 集成契约是已发布兼容面，Scripts
release 与部署状态仍按每次交付证据另行核验。

## 1. 核心目标

以下目标由本轮需求明确给出，状态为**已确认**：

1. `apps/scripts` 增加一个供 JS-Slash-Runner 使用的脚本交付物。脚本运行后，
   注册唯一的 `/dymod` slash command；用户执行命令时，在 Tavern 页面中打开
   Workshop iframe modal。若宿主已配置「道渊工坊」script button，脚本被动响应
   其 click event 打开同一 modal，但不创建或修改按钮配置。
2. 用户可以在 Workshop 配置界面安装、卸载 DLC/MOD，并启用或停用 package
   中的条目。
3. Workshop iframe 中的登录和除 `/workshop/admin/**` 外的全部 Workshop
   功能必须正常工作；嵌入模式不能破坏这些网站能力。管理 document 继续按
   既有反嵌入契约在新的顶层页面中打开。
4. 脚本为当前角色管理独立的关联世界书（副世界书）。DLC/MOD 正文写入该
   副世界书；角色卡主世界书不新增、不删除、不改写正文，只对现有且已安全
   匹配的条目执行开关投影。

## 2. 当前事实与 V2 增量

### 2.1 当前已实施能力

- V1 在 Workshop 消费者标签页内读取角色卡文件，建立只读 `LocalSnapshot`，
  维护 `actual` 与 `proposed`，在固定且已验签的 Registry generation 上完成
  ReleaseDocument 验证、依赖求解、内容差异和统一预览。
- V1 不连接 SillyTavern，不安装、卸载或修改 Tavern 内容，也不持久化本地
  配置。
- 现有 Workshop preview provider 只覆盖消费者路由；authoring、review 和
  admin 不持有 `LocalSnapshot`。
- 现有 Scripts term-widget loader 已证明 JS-Slash-Runner 脚本 iframe 可以
  捕获 Tavern API，并把可见 runtime 安装到 Tavern 父页面 realm。
- 当前检入的 JS-Slash-Runner 为 `4.9.3`，兼容基线最低宿主版本为 `4.8.14`。它通过 iframe
  `sourceWindow.SillyTavern` context 暴露 slash-command parser、当前角色世界书
  绑定、世界书读取/创建/替换/删除，
  以及角色级、全局级和预设级 Tavern Regex 读写 API。
- 浏览器引擎基线（Chrome/Edge 111+、Firefox 111+、Safari 16.4+）、共享能力探测落点与
  “需求集/策略各脚本自持”的约定见
  [`project-structure.md`](./project-structure.md) 的 Scripts 章节。

### 2.2 V2 新增能力

V2 在不改变 V1 Registry、ReleaseDocument、resolver 与 `actual` /
`proposed` 语义的前提下新增：

- Tavern 本地 `LocalSnapshotProvider`；
- 从 Workshop iframe 到 Tavern controller 的版本化消息协议；
- 对 `.dymod` 安装内容的本地受控应用；
- 插件受控副世界书、角色级 Regex 与安装来源登记；
- 应用前漂移检查、原子提交或可证明的失败恢复；
- 对角色切换、脚本重载、iframe 关闭和 Tavern 重启的生命周期处理。

这些新增项的 P0/P1 边界已经在第 8 节逐项确认；字段表、hard cap、deadline
和 adapter 映射等实现细节继续从 V1 codec 与现有宿主能力推导。

## 3. 继承的稳定约束

### 3.1 交付与所有权

- Workshop 页面、Registry、resolver、登录后业务能力和配置 UI 仍属于
  `apps/workshop`。
- 运行在 JS-Slash-Runner/Tavern 中的脚本、modal host 和 Tavern adapter
  属于 `apps/scripts`。
- 两个 app 不得互相 import 源码。只有形成至少两个真实交付单元共同消费的
  稳定 runtime contract，才提取到 `packages/*`，并通过显式
  `@daoyuan/*` export 使用。
- Vercel build/deploy 不发布 Scripts CDN 资产；公开脚本只能由显式
  `release:script:*` 流程发布。

### 3.2 本地隐私

- 角色卡、主世界书、副世界书、Regex、实际名称与 comment、正文、本地内容
  hash、`SourceBinding` 实际定位值和本地安装登记均是用户私有数据。
- 上述数据不得进入 Workshop/Wiki HTTP 请求、Neon、Redis、Blob、Runtime
  Cache、日志、分析或遥测。
- 唯一由用户主动控制的例外是工坊设置中的错误报告：默认关闭；用户开启后，异常自身的
  名称、错误文字、堆栈和原因链可以发送至错误报告服务。这些异常文字可能含有本地角色、
  世界书或 Regex 内容，因此设置必须直白告知，关闭后不得发送新的报告。报告不主动附加
  快照、安装计划、协议消息或完整宿主数据；Tavern 与 Workshop 的业务消息仍只传安全诊断。
- Workshop 可以匿名获取相同的 RegistrySnapshot、Index、ReleaseDocument
  和正式图片；`.dymod` 按 Patch 1 只允许登录后从 private Blob 的短期签名
  URL 获取。不得把本地快照作为获取公开资源或 artifact 授权的请求参数。
- Workshop 不执行角色卡、本地内容或 package 中的 Regex、MVU、HTML、
  JavaScript 或 CSS；预览继续使用纯文本或既有受限渲染边界。

### 3.3 本地内容写入边界

- Package 世界书条目只写入由 DaoYuan 脚本为当前角色管理的副世界书。
- 主世界书正文是只读边界。只有先命中精确 CardManifest，再通过
  `SourceBinding` 唯一、安全定位的既有条目，才可能修改 `enabled`。
- 主世界书定位缺失、重复、歧义、漂移或内容身份不一致时，对应写入失败
  关闭；不得用名称相似、正文相似、数组位置或用户输入的任意 ID 猜测目标。
- Package 自带 Regex 只写入当前角色级作用域并由脚本管理。其它角色级、
  全局级和预设级 Regex 可以进入冲突检查，原则上不得由 V2 修改或删除。唯一例外
  是精确 CardManifest 构建的原版/Workshop 随机人物 inject components：controller
  只可在已确认方案中将同八条稳定角色 Regex 切换到目标组件实现，必须保留 UUID、
  名称、行为字段和当前 `disabled`；不使用字段级 override。
- 应用动作必须绑定生成预览的同一次本地快照与同一个规范计划；应用前重新
  读取并验证完整 read set。发现角色切换、ownership/revision 变化或任何目标
  漂移时，首次写入前整次应用中止并要求重新预览，不自动 rebase。

### 3.4 Schema 与失败策略

- 脚本、Tavern、iframe、Worker、Cache Storage 和其它跨进程/跨 realm
  边界的数据一律从 `unknown` 开始，经 Zod 和版本化 Envelope 解码。
- writer 只产生当前版本；reader 只迁移明确支持的历史版本；未知未来版本
  失败关闭。
- 消息必须有有界长度、数量、嵌套深度和 deadline。损坏、超限、来源不明、
  stale 或未来版本消息不得产生部分 Tavern 写入。
- 连接由一次 attempt 独占 `actionId + channelId + sessionNonce + MessageChannel`。
  host window `ready` offer、frame `handshake` 与 Controller port `ready` 必须原样
  回显同一个 attempt；只有三者闭环后业务 action 才可用。未闭环重试必须创建
  全新 attempt 和 port，不能复用已 transfer 的 `MessagePort`。
- 协议不得携带 Cookie、session JWE、OAuth token、Discord ID、profile、
  `pollSecret`、DPoP key/token 或其它秘密。

### 3.5 iframe 与认证

- Workshop V2 继承 `discord-auth-spec.md` 的目标 surface policy，不另建一套
  登录协议。当前源码的普通 Workshop principal reader 已按
  `primary → embed` 固定顺序实施；具体 Preview/Production 是否已经部署以及
  目标 Tavern/WebView 是否能够完成 Cookie 往返，仍须独立核验。管理顶层页面
  继续只读取 primary Cookie。
- 实际 iframe 上下文能回传 Cookie 时，Workshop 仍逐请求执行 profile/RBAC；
  Cookie 本身不授予任何 Workshop 角色。不能回传时，只有 Patch 1 明确登记的
  `workshop.artifact-download.v1` 普通 consumer 可以使用 DPoP fallback，请求
  Workshop 服务端为 current Registry 中可安装的已发布 `.dymod` 签发短期
  private Blob URL。DPoP 不直接访问 Blob provider，不创建 `WorkshopActor`；
  只有 canonical artifact `GET` 签发并计数，再以 `200` 专用能力 Envelope
  交给 iframe；iframe 使用无 Cookie/Auth/DPoP headers 的独立请求读取 Blob。
  `HEAD` 只执行相同鉴权、limiter 与 Registry 预检且不返回 `Location`；
  Workshop 创作、submission、review、publication、governance 与管理能力仍
  不得降级到用户 Bearer/DPoP。
- `/workshop/admin/**` document 始终拒绝 iframe，使用
  `frame-ancestors 'none'` 与 `X-Frame-Options: DENY`。嵌入页面中的管理
  入口只能以隔离 opener 的新顶层页面打开。
- Tavern modal 继承现有 `dao-modal-frame` 的安全性质：受信 URL allowlist、
  无 top-navigation 的 sandbox、`storage-access` 权限、`no-referrer`，以及
  精确 `event.origin` 和 `event.source` 校验。是否直接复用现有元素或提取
  共享 host primitive，待实现设计时按真实消费者决定；不得复制一套更宽松
  的 iframe。

### 3.6 V1 配置与解析不变量

V2 继续使用 `/workshop/configurations` 页面及 V1 已有的
`WorkshopPreviewSession`、availability/resolver、`actual -> proposed` 与
diff 语义，不另建 Tavern 专用配置器或第二套解析规则。提交应用方案前的固定
流程是：

1. Workshop iframe 在固定且已验证的 Registry generation 下识别
   `yanked` / `withdrawn` 实际安装，展示依赖或冲突诊断，并按 V1 规则限制
   用户操作。
2. 用户显式处理全部阻断异常后，Workshop 重新执行完整解析与内容检查；只有
   `verdict: valid` 才能生成可提交的最终方案。
3. 最终目标闭包只能包含 `available` package 的 `available` release。
4. Scripts controller 只确认收到的公开输入完整、未损坏且与方案声明一致，
   并确认当前 Tavern read set 仍与预览快照一致；两项通过后原样执行方案。
   它不判断版本是否可用或最新，不理解 availability 策略，也不重新解析依赖。

最终方案可以用 package ID、version、artifact hash 等稳定身份引用当前
`yanked` / `withdrawn` 异常安装，以表达关闭、卸载或基线校验；这些引用不得
成为目标安装、目标启用或 resolver 候选。Envelope 是否同时携带诊断标签只是
协议表示细节，不改变上述目标闭包约束。

## 4. 已确认的 capability 边界

D-002 已确认采用声明式 controller protocol；D-005 已确认 snapshot CAS，
D-007 已确认无 durable journal 的首错停止模型。消息字段、deadline 与
adapter 映射沿用既有版本化协议和宿主约束；资源类型之间的固定写入顺序由
D-012 确定。

```text
JS-Slash-Runner script iframe
  └─ 注册唯一 /dymod 命令、订阅已有按钮事件并持有 Tavern API capability
       └─ 安装/复用 Tavern 父页面中的 DaoYuan Workshop host
            ├─ 打开受信 Workshop iframe modal
            ├─ 读取当前角色 LocalSnapshot
            └─ 验证并应用受控 Tavern 写入

Workshop iframe
  ├─ 公开目录、详情、登录与账户 UI
  ├─ 固定并验签 Registry generation
  ├─ 复用 V1 Worker/resolver/actual/proposed/diff
  └─ 只通过版本化 request/response protocol 请求 host capability
```

Tavern API capability 留在 Scripts controller，不把函数、对象引用、Cookie
或秘密暴露给 Workshop iframe。iframe 负责展示、通过 Patch 1 登录入口获取
private artifact 原始 bytes、产生确定性计划和请求用户确认；controller 对
最终输入和本地事实独立校验后执行最小写入。

跨 iframe 协议只表达有界的业务操作，例如读取本地快照、准备/应用已确认
方案和取消。它不得逐个映射 `getWorldbook`、`createOrReplaceWorldbook`、
`setCurrentCharLorebooks`、`reloadCurrentChat` 或其它宿主
函数，也不得接受 JavaScript、callback 或跨 realm 对象引用。

根据 3.6 继承的 V1 不变量，Registry availability、候选版本搜索、依赖/冲突
求解、修复策略、差异和最终声明式计划全部属于 Workshop iframe。controller
不读取最新 Registry `current`、不比较 generation 新旧、不解释
`available | yanked | withdrawn`、不重新求解 dependency closure，也不替
用户选择升级/降级策略。它只确认收到的 bytes 与方案声明的同一固定
generation 和内容身份一致，并确认本地 snapshot/ownership/capability 没有
变化；通过后按方案执行。

## 5. 功能需求

### 5.1 安装、卸载与升级

已确认的产品结果：

- 用户能从 Workshop 对当前角色安装与卸载 DLC/MOD。
- 安装结果进入关联副世界书；package 条目具有可见的启停状态。

已确认的本地状态模型：

- 每个 Tavern 本地角色卡实例使用一本由实际 `additional[]` 绑定与书内绑定
  关系词条共同证明 ownership 的共享副世界书；
- 副世界书使用两个职责分离的禁用控制词条：绑定关系词条保存本地
  installation/character 关系，安装 ledger 词条保存 durable inventory；
  两者都永不进入 LLM 上下文；
- preview/apply 采用严格 snapshot CAS，任何漂移都要求重新预览。

其余 message 字段、资源上限和 deadline 等实现细节优先沿用现有版本化协议与
V1 约束；除非出现会改变安全边界或核心职责划分的 P0/P1 分歧，不再单独升级为
ADR 决策。

### 5.2 启用与停用

已确认的产品结果：

- 用户可以启用或停用 package 中的条目。
- 主世界书只承担既有条目的开关投影，不承担 package 正文安装。
- package owner 运行开关沿用 V1：停用时全部成员条目关闭，重新启用时按当前精确
  Release 的默认值重置，不记忆停用前组合；它不是独立持久化的 owner enabled 状态。
- 普通 CardComponent owner 沿用 V1 的 activation membership：停用时退出依赖闭包并停用全部成员，
  激活时重新进入闭包并按当前精确 Manifest 默认初始化。角色池 implementation 只执行受评审方案切换。
- package 正文条目只在副世界书和角色级 Regex 中切换；主世界书只投影精确
  CardManifest + SourceBinding 已安全定位的既有 CardComponent 条目。
- 多类 Tavern 资源不具有原子切换；失败按 D-007 首错停止并暴露 drift。

apply preflight 发现任一主世界书投影无法安全定位时，整个方案在首次写入前
拒绝，并提示“本地状态已变化”；不得省略失败投影后继续执行其余内容。

### 5.3 登录与 Workshop 页面

已确认的产品结果：

- iframe 中必须能够完成正常登录。
- 除 `/workshop/admin/**` document 外，Workshop 的消费者、authoring、
  submission、review、publication 与 governance 页面及其既有功能都必须在
  iframe 内正常工作。
- `/workshop/admin/**` document 继续拒绝嵌入；任何进入管理区的操作都在
  隔离 opener 的新顶层页面打开，不替换 Tavern 页面。
- “全部功能”要求复用同一业务事实源与页面能力，不允许维护一套删减版
  iframe 站点。页面可以按 Tavern surface 调整导航外壳、尺寸和 modal 协作，
  但不能因此删除或弱化非 admin 功能。

## 6. 安全不变量

以下不变量继承现有规范，不作为后续便利性权衡项：

1. iframe 不获得 Tavern 的通用代码执行接口。
2. Tavern controller 不接受 iframe 提交的任意世界书名、任意路径、任意 URL
   或任意 JavaScript。
3. 本地 snapshot 与 apply request 使用不同消息类型；apply 必须携带可验证的
   preview identity、计划 identity、当前角色 identity 与防重放标识。
4. controller 在写入前重新读取当前角色与所有受控目标；角色已切换、脚本已
   重载、snapshot 已变化或目标归属不明确时失败关闭。
5. 未完整验签的 Registry/ReleaseDocument/`.dymod`、未被固定 generation
   与当前 exact plan 共同绑定的 artifact、未来 schema 或超限内容不得安装。
6. 卸载只删除或修改能够证明由当前 DaoYuan controller 管理的内容；名称相同
   但缺少可靠 ownership evidence 的世界书、Regex 或条目一律不碰。
7. 任一写入错误后必须立即停止剩余步骤，不得为了“尽量完成”继续写入。由于
   Tavern 没有跨资源事务，错误前已经成功的写入可能保留；不得把这种结果
   报告为成功或让 ledger 假装已经提交。

这些校验运行在用户可修改的本地 JavaScript 环境中，只负责发现发布事实错配
与远程供应链传输/内容篡改，不构成不可篡改的本地信任根。用户修改 bootstrap、
controller、验证代码、配置公钥或其它同权限本地代码后，可以改变或绕过所有
本地行为；V2 不尝试对这种本地控制者建立安全边界。

## 7. 验收维度

最终 spec 至少需要覆盖：

- JS-Slash-Runner 脚本 iframe、普通浏览器 fixture 与目标 Tavern/WebView；
- 脚本重复执行、命令重复注册、热重载与卸载；
- modal 打开、关闭、焦点恢复、窄屏、键盘和失败 fallback；
- 匿名、已登录、登录失败、Cookie 不可回传、退出、session 过期，以及 private
  artifact URL 有效、过期和越权；
- 当前角色无主世界书、已有多个副世界书、名称碰撞与角色切换；
- 全新安装、卸载、升级、降级、启停、撤销、依赖修复与无解；
- apply 前漂移、apply 中断、Tavern API 失败和重启恢复；
- 非受控世界书/Regex/主世界书正文零修改；随机人物 inject component 只作用于
  CardManifest 明确登记的八条角色 Regex；
- 本地私有数据零网络、零日志、零遥测；
- 当前、受支持历史、损坏、超限与未知未来协议版本。

精确测试矩阵在对应决策确认后补充，当前列表不等于已经选择实现方案。

## 8. 决策登记

| ID | 决策 | 状态 | 当前建议 |
| --- | --- | --- | --- |
| D-001 | Workshop iframe 的功能边界 | 已确认 | 除 admin 外的完整 Workshop surface |
| D-002 | Scripts controller 与 Workshop iframe 的 capability 边界 | 已确认 | 声明式协议；Tavern API 只留在 controller |
| D-003 | 副世界书数量、命名、归属与绑定生命周期 | 已确认 | 每卡一本；实际绑定 + 关系词条；空书保留；稳定 ID 名称 |
| D-004 | durable 安装登记与实际内容事实源 | 已确认 | 独立关系/ledger 词条；标准 Envelope；永不进入 prompt |
| D-005 | LocalSnapshot / preview / apply 消息与并发模型 | 已确认 | 精确 snapshot CAS；漂移后整次拒绝 |
| D-006 | `.dymod` 获取、验签与解包 | 已确认（Patch 1 修订获取边界） | 登录后 private Blob 短期 URL；iframe 传原始 bytes；controller 最终校验 |
| D-007 | 安装、升级、卸载的原子性与故障恢复 | 已确认 | 无 durable journal；首错停止并暴露漂移 |
| D-008 | package/条目/主世界书投影开关语义 | 已确认 | V1 重置语义；不安全投影阻断整个方案 |
| D-009 | 角色切换、脚本热重载与 iframe 生命周期 | 已确认 | 角色切换阻断；parent 单例；写入后暂禁关闭 |
| D-010 | last-known-good 应用与 generation 回退 | 已确认 | 有效 LKG 可应用；不持久化或比较最高 generation |
| D-011 | Scripts 资产、版本握手与发布兼容窗口 | 已确认 | latest 双资产；单向 Schema 兼容；确认 apply 随业务写入惰性改写 |
| D-012 | Tavern 资源写入顺序与首次安装提交点 | 已确认 | Regex → 主世界书开关 → 副世界书/ledger → 首次绑定 |
| D-013 | ledger 的 Registry 与 PackageRelease identity | 已确认 | Schema v1 保存顶层 Registry identity + 有序 exact release identity |
| D-014 | ledger 的 controller-managed 资源 inventory | 已确认 | 最小 entry identity；Regex 额外保存 regexId |
| D-015 | 跨 iframe 的本地 LocalSnapshot 内容边界 | 已确认 | 只传 V1 所需的有界版本化投影，并且只驻留 iframe/Worker 内存 |
| D-016 | 随机人物 inject components | 方向已确认 | 原版/Workshop 两组件同步依赖 core、双向冲突；Character package 由发布者手动声明依赖 |

### 8.1 D-001：Workshop iframe 的功能边界

状态：**已确认**。

Workshop iframe 是除 admin 外的完整 Workshop surface。目录、搜索、
Package/Release 详情、登录/退出、账户展示、当前角色预览、安装、卸载、
升级、依赖修复、package/条目启停、authoring、submission、review、
publication 与 governance 都必须在 iframe 内正常工作。

`/workshop/admin/**` document 是唯一固定的页面级例外，继续由既有 CSP /
X-Frame-Options 边界拒绝嵌入，并从 iframe 以隔离 opener 的新顶层页面打开。

“消费者与本地安装配置留在 iframe，authoring/review/publication 全部转顶层”
的较窄方案已拒绝。

### 8.2 D-002：iframe 与 Tavern controller 的 capability 边界

状态：**已确认**。

Workshop iframe 只使用声明式 controller protocol，请求
`capture-snapshot`、准备/应用已确认方案、取消等有界业务操作。Scripts
controller 独占 JS-Slash-Runner API，重新读取当前角色和受控目标，校验计划
与 snapshot identity 后执行最小 Tavern 写入。

协议不映射任意 JS-Slash-Runner 函数，不接受 JavaScript、callback 或对象
引用。将世界书、角色绑定和 Regex API 包装成细粒度 Tavern RPC、再由
Workshop iframe 自行编排写入的方案已拒绝。

### 8.3 D-003a：副世界书的逻辑拓扑

当前 JS-Slash-Runner 把角色世界书绑定表示为：

```ts
type CharWorldbooks = {
  primary: string | null;
  additional: string[];
};
```

controller 只能重绑当前角色。现有 resolver 已经为启用的 CardComponent 与
package 生成确定性跨 package `loadOrder`，每个精确 PackageRelease 又以
`worldbookOrder` 唯一排列自己的 Worldbook/Character 条目。因此代码事实
允许把完整 closure 投影成一个有序的副世界书，也允许拆成多个 additional
worldbook；这是产品与本地状态模型选择，不应由 adapter 偶然决定。

状态：**已确认**。

每张 Tavern 角色卡拥有一本专属 DaoYuan 副世界书。该卡全部已安装
DLC/MOD 的 Worldbook/Character 条目按 resolver `loadOrder` 与各 release
`worldbookOrder` 合并进同一本 controller-owned 副世界书；不同角色卡不共享
物理副世界书或其中的启停状态。

“每个角色卡的每个 package 一本”和“按 package 跨角色卡共享一本”均已拒绝。
前者会放大世界书数量和多书事务面；后者会让一张卡的启停或升级改变其它卡。

本项只确认逻辑数量与作用域。角色 identity、ownership 关系词条、最后卸载和
物理名称分别由 D-003b/c/d/e 确认；首次创建/绑定的失败服从 D-005/D-007，
不再增加另一套 D-003 recovery protocol。

### 8.4 D-003b：本地角色卡 identity

代码事实：

- `data.name` 是展示/内容字段，不保证在本地角色列表中承担永久唯一身份。
- JS-Slash-Runner 提供 `getCurrentCharacterId()`，当前值来自角色记录的
  avatar ID/文件名。
- SillyTavern 的 additional-worldbook 绑定同样按 avatar 文件名去除扩展名后
  关联本地角色记录。
- CardManifest、`data.name`、正文 hash 或 core version 识别的是内容与兼容
  性，不足以区分用户导入的两份独立角色卡实例。

状态：**已确认**。

按 Tavern 本地角色卡实例区分，以当前 avatar/character ID 作为本地 locator。
复制、“另存为”或重新导入产生的新角色记录获得新副世界书；即使内容、
`data.name` 和 CardManifest 相同也不共享。只有替换/更新仍保留同一本地
character ID 的记录才继续关联原副世界书。

按 CardManifest/内容身份让副本共享状态，以及向角色卡扩展字段写入 DaoYuan
UUID 以跨导出/导入追踪的方案均已拒绝。

本项不决定副世界书物理名称或 ownership 关系词条。avatar/character ID 只作为
当前 Tavern 安装中的本地 locator，不发送到 DaoYuan 服务端，也不作为跨设备
或跨重新导入的身份。

### 8.5 D-003c：副世界书 ownership 证明

代码事实：

- SillyTavern 世界书处于同一个名称空间，JS-Slash-Runner 的读取、替换和删除
  API 都以世界书名称寻址；名称可能与用户已有世界书碰撞，也可以被用户修改。
- 世界书没有独立的顶层 metadata 对象，但 `WorldbookEntry.extra` 会被
  JS-Slash-Runner 读取、写入并往返保留。
- 当前角色的 `additional[]` 只能证明“这本书已绑定”，不能证明它由 DaoYuan
  创建或允许 controller 覆盖。
- JS-Slash-Runner 的 `getWorldbookNames()` 可以枚举本地世界书名称；
  `getCharWorldbookNames("current")` 可以独立回读当前角色的实际绑定。因此
  controller 无需新增 durable 全局索引即可在本地发现带关系词条但未完成
  当前角色绑定的世界书。

状态：**已确认**。

每本 DaoYuan 副世界书保留一个独立于 ledger 的禁用、空正文、不参与 prompt
的**绑定关系词条**。其 `extra.daoyuanWorkshop` 保存仓库标准 Envelope
包裹的 `kind: "character-binding" + installationId + characterId`。它只声明
“这本书预期属于哪个本地角色 installation”，不替代 Tavern 的实际绑定。

绑定／ledger 控制词条的读取要求名称正确、处于禁用状态、正文为空且 Envelope 有效。
概率、触发策略、关键词和递归开关是创建时的默认设置，不参与身份校验；其合法变化
不使安装记录失效。启用控制词条、加入正文或破坏 Envelope 仍不能授予写入权限。

controller 只有在以下两项同时成立时才授予 ownership：

1. 当前角色 `additional[]` 中恰好绑定这本世界书；
2. 书内恰好一个可解码的绑定关系词条同时匹配当前 `characterId` 与
   `installationId`。

因此，绑定 API 成功但关系词条缺失、损坏、错配或重复，以及关系词条正确但
实际绑定缺失，都不算成功，也不授予覆盖或删除权限。世界书名称只用于展示和
API 寻址，不承担 ownership；可选缓存不能成为事实源。

capture 与只读运行时实体采集通过 `getWorldbookNames()` 枚举名称，归属发现只读取
物理名称保留 `DaoYuan Workshop · ` 前缀的书；普通附加绑定不参与扫描。
保留前缀的改名仍由实际绑定与控制凭据识别；首次安装中断留下的前缀书仍可报告为
`orphan-binding-marker`。名称只限定发现范围，不能代替关系 Envelope 或实际绑定
授予写权限；controller 不自动绑定、认领、修复或删除孤儿书。

去掉前缀的历史安装不在新发现范围，系统无法自动识别其已有安装。使用新版本安装、
更新或卸载前，用户必须在 Tavern 恢复前缀及原角色绑定；系统不扫描、自动改名、迁移
或删除这些书。历史持久 Envelope 和 reader 保留，不声称历史字节已经消失；旧缓存
Controller 可能继续使用旧扫描范围，新范围随 Scripts Controller 更新生效。
原始关系 Envelope、character ID 与无关宿主字段留在 controller；识别、内容 diff
和冲突检查所需的规范 Worldbook 字段只按 D-015a 的有界 `LocalSnapshot` 投影
进入 iframe/Worker。

ownership 扫描与当前角色内容投影是两个阶段：前者只读取上述候选书中的固定
名称绑定关系/ledger 控制词条，并把同名但损坏的控制词条保留为 ownership
歧义证据；后者只严格投影当前主世界书、已证明 ownership 的副世界书和当前
角色 Regex。无工坊前缀的附加书不发起归属读取，其请求失败或结构异常不影响
扫描；当前主书仍是必需内容，缺失或不可读取仍失败。候选书中的普通正文结构或合法历史默认字段不阻断控制词条发现。

宿主桥接的 `getWorldbook(name, { scope: 'ownership' })` 只投影固定名称的控制
词条，不要求普通条目满足正文／展示排序合同；省略第二参数继续返回完整条目。
旧桥接忽略可选参数时，新 adapter 仍从完整返回值筛选控制词条，保留旧读取
能力及其限制。此调用不改变公开 Envelope。当前扫描名称上限为 16384，最多四本
并发读取并按名称顺序处理结果；1024 本书与 16384 条目限制作用于含控制词条的
候选书及控制词条，普通正文不消耗该预算。
全局名称索引只验证有界字符串数组，保留全部名称用于发现和新建碰撞检查，adapter
输出去重；无关名称的非法寻址字符或重复项不阻断当前目标。当前主书绑定、前缀候选
和 owner 实际读／写目标仍验证名称可寻址及索引唯一性；目标存在性沿用原有 absent
语义。原始绑定不因筛选发现范围而改变，写前比较和写后确认仍覆盖完整绑定。
候选书读取失败不能被解释成未安装。完整条目投影对缺失／null `displayIndex` 使用
宿主 UID 默认值，保持稳定排序且不写回。

当前角色绑定仅解码 settings 中匹配 avatar 的 charLore 记录，不再把整份全局设置
纳入快照字节或其他角色记录数配额；当前附加绑定最多 1024 本，重复、非法或未同步
目标仍拒绝。Tavern 观察快照独立使用 64 MiB、16384 条组合记录、单段 4194304
UTF-16 代码单元，以及每组 1024 个、每项 16384 代码单元的关键词/trimStrings 上限。
主世界书、受管内容和当前角色 Regex 优先；全局和预设 Regex 按作用域完整纳入剩余
记录及 canonical 字节预算，装不下的作用域沿既有 coverage=false 表达未知，不截断。
全局 Regex 只校验 extensionSettings 和全局数组；当前预设 Regex 只校验预设能力及
该预设数组，无预设返回空集合。执行环境只校验 enable／allow 事实，有活动预设时才
校验其授权容器和当前 API 名单，不依赖全局 Regex 内容。目标异常沿既有 coverage
表达未知，不能伪装为空或已关闭；有效范围不随无关字段异常降级。
Worker 在专用 codec 验证后直接投影，不重复套用上传文件的任意 JSON 节点限制。
单次宿主读取的等待期限为 30 秒，由宿主 adapter 独立定义；
capture/prepare/apply/cancel 的桥接操作等待期限为 60 秒；
取消与提交结果未知的处理保持。持久 ledger、artifact、写入内容和上传文件的限额
不因观察容量扩大而改变。详见[读取容量规格](../compose/spec/workshop-tavern-read-capacity.md)。

2026-09-15：每次 capture 从该次读取的 ledger 构建一个安装索引，供库存校验、快照投影、
prepare 和后续对照读取使用；新的 capture 重建索引，不复用旧快照的身份。prepare 对受管
世界书和 Regex 各扫描一次，按逻辑条目身份建立物理索引；重复身份或 Regex ID 仍作为歧义
拒绝，不能用 Map 的后写覆盖来选取某个候选。索引仅属于本地内存，不改变 ledger 或消息格式。

Workshop 从开始准备到得到 `prepared` 的总预算为 240 秒，包含计划生成、授权、制品下载和
等待 Controller。单次桥接超时与总预算超时沿现有本地异常附加 `stage / durationMs / budgetMs`，
复制诊断同时携带 `reason`。`durationMs` 是触发该超时的整个计时区间的实际耗时（单次桥接或
整个准备流程），`stage` 标识超时发生时正在等待的步骤；均不包含角色内容、URL 或原始异常。
诊断经现有反馈组件验证后展示，不进入跨 realm 消息、持久数据或远程上报协议。

绑定关系词条与 ledger 词条使用不同的数字 UID；UID 只需在当前书内唯一并由
adapter 创建后保留，不承担任何 identity。副世界书物理名称由 D-003e 确定，
空书保留由 D-003d 确定，Envelope 与 prompt 隔离要求由 D-004 确定。

### 8.6 D-004：durable 安装登记

> 2026-09-05 演进：下文五段名称标记和 ledger Envelope v1 是已发布历史。
> 世界书/人物当前名称为 `[MOD|DLC][包名][版本][真实条目名]`，身份写在各条目的
> `extra.daoyuanWorkshopEntry` Envelope v1，完整身份仍与安装库存交叉验证。
> ledger 当前写 Envelope v2、读 v1/v2；其 data 形状不变，v2 阻止旧 Scripts
> 管理已迁移安装。读取不改名，下一次正常 apply 原位迁移，保留 UID 和当前正文。
> Regex 新建／恢复签名内容时仍写五段名称；已有安装按 ledger regexId 认领，普通改名不改变身份。host/snapshot 当前写 Envelope v5，保留 v4 的 ownership 诊断并扩大观察容量，reader 保留历史版本；
> 先扩展 Workshop reader 再发布 Scripts，旧页面/Worker 需刷新。详见[错误反馈规格](../compose/spec/actionable-error-feedback.md)。
> 具体生命周期与迁移验收见
> [可读安装名称规格](../compose/spec/workshop-readable-installed-entry-names.md)。

V1 的成功方案只在当前标签页内存中形成临时 lock，包含精确
`packageId + version + artifactSha256 + releaseDocumentSha256` 与确定性加载
顺序；V2 必须额外提供插件安装的精确 PackageRelease 来源登记。

严格的 Worldbook `comment` / Regex `scriptName` 标记可以识别实际观察到的
单个条目，却不能单独证明某个 package 的完整条目闭包、已删除的 managed
Regex、最后成功应用的计划或 controller 应当管理的完整 inventory。

状态：**已确认**。

副世界书使用两个职责分离的控制词条，controller 只拥有各词条中的
`extra.daoyuanWorkshop` 保留键；每个值都采用仓库标准 JSON Envelope。
绑定关系词条只承担 D-003c 的关系证明：

```json
{
  "schemaVersion": 1,
  "data": {
    "kind": "character-binding",
    "installationId": "...",
    "characterId": "..."
  }
}
```

安装 ledger 词条只承担 durable inventory 与最后成功计划登记：

```json
{
  "schemaVersion": 1,
  "data": {
    "kind": "installation-ledger",
    "installationId": "...",
    "revision": 1,
    "registry": {
      "trustDomain": "production",
      "generation": "42",
      "indexSha256": "..."
    },
    "planHash": "...",
    "packages": [
      {
        "packageId": "...",
        "version": "1.2.3",
        "artifactSha256": "...",
        "releaseDocumentSha256": "..."
      }
    ]
  }
}
```

`packages` 数组顺序就是 resolver 的最终 `loadOrder`。`data` 还保存
package/entry inventory 与 controller-managed Regex identity；其精确字段由
D-014 确定。副世界书和实际 Regex 仍是当前正文与开关的事实；每次 capture
都把它们与 ledger、Registry/ReleaseDocument 交叉验证。严格名称标记是冗余
证据，不是唯一安装登记。

两个词条通过同一个 `installationId` 关联，但不互相代替。绑定关系与精确安装
登记随同一本角色卡副世界书自描述，脚本重载或缓存丢失后仍可分别判断
ownership、孤儿关系和完整 controller inventory；ledger 与实际内容不一致时
能够明确报告漂移，而不是把缺失条目误当成“没有安装”。

ledger 不复制 Worldbook/Regex 正文，也不把用户当前开关变成与实际内容竞争的
第二套状态。其 inventory 精确字段、资源上限和 plan identity 在后续协议
细化中确定。

唯一合法安装中的普通条目被删除时，capture 的 `installation-recovery-required`
表示安装内容不完整，不推断一定发生过安装中断。actual 保留缺失条目的未知开关；
proposal 从同版本已验证 ReleaseDocument 的默认开关生成可编辑恢复目标。现存条目
保留实际正文和开关，缺失条目使用 `restore-signed`，统一进入现有确认、验签、CAS
与回读链路。一个缺失 Regex 不撤销其他现存条目的正文保留权限。unsupported-card
卸载也复用同一目标包构造：完整保留包不增加制品要求，可恢复的不完整保留包按原版本
补齐并携带签名证据；不得通过丢弃 ledger 缺失记录使卸载“成功”。控制记录损坏、
归属歧义或恢复原件不可用仍失败关闭。

#### 8.6.1 LLM 上下文隔离

绑定关系与安装 ledger **都不得进入任何 LLM prompt 或上下文**。这是 V2
支持 Tavern / JS-Slash-Runner 版本的兼容性不变量，不是仅依赖正常路径的
约定：

- 两种控制 JSON 只能存在于各自词条的 `extra.daoyuanWorkshop`，不得复制到 `name`
  （Tavern 原始 `comment`）、`content`、主/副关键词、分组、automation ID
  或其它可能参与扫描、激活、展示性 prompt 拼装的字段。两个控制词条的
  `name` 只能是彼此不同、固定且不含安装信息的非敏感标识。
- controller 创建／重写两个控制词条时设置 `enabled: false`（原始 Tavern
  `disable: true`）、`content: ""`、selective 策略、空主/副关键词、
  `probability: 0`，并禁止 incoming/outgoing recursion。即使单一保护因宿主
  回归失效，也没有关系或 ledger 文本可被注入。读取身份只要求禁用、空正文与合法控制凭据，
  不因其余合法默认设置被调整而拒绝已有安装。
- 支持矩阵的兼容测试必须覆盖原始 Tavern 数据与 JS-Slash-Runner
  `WorldbookEntry` 的双向 round-trip，以及 `world_info_include_names` 开启和
  关闭时的 prompt 构造；使用唯一哨兵值断言两个 Envelope 及其中任何标识值
  均不出现在 prompt。
- controller 启动和 apply 前必须通过宿主能力/版本兼容门。若 `extra` 不再
  无损 round-trip，或无法证明 prompt 只消费允许字段，则 V2 安装管理整体
  失败关闭，不读取名称猜测状态，也不写入 Tavern。
- 关系与 ledger 都属于角色私有本地状态，不得经 DaoYuan HTTP、日志、遥测、
  错误上报或 iframe 协议原样发送；iframe 只接收最小化、脱敏后的声明式安装
  状态与有界孤儿诊断。

#### 8.6.2 Schema 演进

- `extra.daoyuanWorkshop` 从 `unknown` 开始，由 Zod 与
  `@daoyuan/schema/versioned-envelope` 的 `createVersionedEnvelopeCodec`
  解码；所有字符串、数组、对象深度和总序列化大小都有硬上限。
- writer 只写当前 `schemaVersion`。新 reader 明确列出并迁移所有曾由正式
  V2 writer 持久化、仍可能存在于 Tavern 的历史 schema，归一化到当前领域
  模型；只读 capture 不因迁移而回写，后续用户确认 apply 到达对应业务写入
  步骤时，才可由当前 writer 持久化当前版本。
- reader 把受支持的历史合并式 ownership/ledger 记录归一化为当前内存中的
  “绑定关系 + ledger”逻辑模型；当前 writer 只写两个职责分离的控制词条。
  拆分持久格式只能作为下一次用户确认 apply 的计划写入发生，不能因 capture
  或孤儿扫描自动改写旧世界书；若该 apply 随后失败，保留的写入继续按 D-007
  作为可能部分应用处理。
- 同一版本只能增加带默认值/归一化规则的可选字段；支持版本中的未知附加字段
  按仓库 Envelope 规则剥离。改变字段语义、删除字段或改变类型必须提升
  `schemaVersion`。
- 未知未来版本、解码/迁移失败或超限数据均失败关闭：
  controller 显示“需要升级/无法安全读取”，并禁止 capture 后续 apply、覆盖、
  删除和自动修复；不得退回名称推断或把未来数据按旧 schema 重解释。

已拒绝只从 Worldbook `comment` / Regex `scriptName` 重建安装状态，也拒绝把
精确 ledger 仅放入 script/global variables、Web Storage 等外部存储。前者
不能证明完整 inventory，后者会让副世界书在缓存丢失后失去自描述事实。

### 8.7 D-005：LocalSnapshot / preview / apply 并发模型

状态：**已确认**。

V2 采用严格 Snapshot Compare-And-Swap，不自动把已预览方案 rebase 到更新后
的 Tavern 状态。

#### 8.7.1 Snapshot identity

controller 每次 `capture-snapshot` 都从 Tavern API 重新读取一个有界、不可变
read set。它至少覆盖：

- 当前本地 character/avatar locator；
- 当前角色的 `additional[]` 绑定；
- controller-owned 副世界书的完整可写投影、绑定关系词条与 ledger
  revision，或首次安装时“目标不存在且名称未被占用”的事实；
- 本地枚举发现的、声明属于当前 character/installation 却未满足实际绑定的
  孤儿关系事实；
- 受计划影响的角色级 Regex 完整可写投影，以及相关非受控冲突事实；
- 可能被投影开关的主世界书身份、目标条目和当前值；
- 所有会改变 resolver 输入、ownership、目标选择或最小写入结果的本地事实。

只读角色 Regex capture 比较当前角色身份、持久 Regex 和内存 Regex，不依赖
角色编辑器是否挂载，也不比较整份 `json_data`；同角色聊天、备注或 JSON 格式
差异不属于 Regex 读取前提。写后编辑器同步与持久确认仍由 mutation owner 负责。
名称枚举只解码设置响应中的 `world_names`；当前角色绑定只严格解码匹配 avatar
文件名的 `charLore` 记录。两者共享单次 capture 的请求，不因其他角色记录异常
而拒绝当前目标，当前记录重复、非法或与宿主绑定不一致仍拒绝。

所有 Tavern 输入先从 `unknown` 经当前版本 Zod schema 解码和资源上限检查，再
形成不含运行时对象引用的规范 JSON。controller 对该当前版本规范 read set
执行域分离的 RFC 8785 JCS SHA-256，得到内部 `snapshotHash`。比较的是完整
规范 read set，不只比较 ledger revision、名称或更新时间。

controller 向 iframe 返回有界的实际状态投影和一个不透明 `snapshotId`；
`characterId`、ledger 原文与 `snapshotHash` 留在 controller 的会话内存中，
不得借 CAS 之名扩大跨 iframe 暴露。首次安装时 controller 为该 snapshot
预留候选 `installationId` 和 revision `0`，在第一个 Tavern mutation 以前只
存在于 controller session。首次写入后何时持久化、以及失败时可能留下何种
本地状态，由 D-012a 明确。

#### 8.7.2 Preview identity

iframe 在固定 Registry generation 上复用 V1 resolver 产生声明式目标方案，
再通过 `prepare-apply` 交给 controller 做 schema、ownership、release identity
和能力边界校验，但 controller 不重新求解或评价候选策略。跨 realm 计划只声明
entry identity、目标开关和 `preserve-current | restore-signed` 正文意图；controller
以 prepare capture 的当前持久正文和独立验签所得 ReleaseDocument 物料解析出完整最终目标。
controller 对 wire intent 与这份可信 resolved target 执行域分离 JCS SHA-256，生成
`planHash`，并返回
只绑定以下事实的不透明 `previewId`：

```text
controller session
+ snapshotId / snapshotHash
+ characterId
+ installationId
+ expected ledger revision
+ pinned Registry identity
+ planHash
```

用户确认的差异必须来自这个已准备计划。计划发生任何改变都产生新的
`planHash` 和 `previewId`；不能复用旧确认状态。

#### 8.7.3 Apply admission

`apply-prepared` 只携带当前 `previewId` 和一次性 `actionId`，不接受临时替换的
任意 Tavern 对象或写操作。controller：

1. 以 controller session 为边界只接纳一个 active action 和一个 writer，
   与 `installationId` 无关；`apply-prepared` 到达时立即预占 admission，已有
   action/writer 时返回结构化 busy，不排队执行可能已经过期的方案。
2. 在首次写入前从宿主持久后端重新读取与 capture 相同的完整 read set，
   不以当前 realm 的 Worldbook cache 或角色内存代替持久事实；使用 prepare 固定的同一 scope
   规范化 fresh capture，并要求它与 prepared source 完全相等。apply 不重新物化 target、
   不重新分配物理身份，也不通过第二个 hash 反推一致性。
3. 精确比较 controller session、当前 character、installation、ownership、
   ledger revision、Registry authority 与完整 normalized source；`planHash` 继续绑定 prepare
   已固定的 plan 和物化 target。
4. 任一不匹配都以结构化 stale/drift 原因拒绝整次 apply，并使 `previewId`
   失效；用户必须重新 capture、preview 和确认。
5. 一个 `actionId` 最多启动一次执行。重复投递绝不再次写入；controller
   会话内可以返回首次执行的已知结果，否则返回 replay/unknown-outcome 并
   要求重新 capture。

controller 只能串行化自身写入，不能把 Tavern 用户操作或其它脚本变成原子
CAS。当前宿主没有 conditional write，因此每笔持久 GET-before-write 只构成
optimistic CAS；controller 在每笔新写入前重新验证 session/action fence，各 resource owner
在 mutation resolve 前完成自己的持久化确认，controller 最后只执行一次 authoritative capture，
并要求同一 scope 的规范化结果与 prepared target 完全相等。compare 与 write 之间仍可能存在的
跨标签 TOCTOU，以及跨资源失败，按 D-007 首错停止并暴露漂移；D-005 不虚构
宿主不存在的原生事务。

已拒绝自动 rebase：任何基于最新 Tavern 状态重新求解或合并出的方案都不是
用户刚才审阅的 `planHash`，必须作为新 preview 展示，不能静默执行。

### 8.8 D-006：`.dymod` 获取、验签与解包

状态：**已确认**。

Workshop iframe 是登录保护的 private artifact bytes 获取方，Scripts
controller 是**本地执行器的最终输入校验方**。下载授权的详细事实源是
[`workshop-v2-patch-1-private-artifact-delivery.md`](./workshop-v2-patch-1-private-artifact-delivery.md)：

1. iframe 仍匿名获取并验证 descriptor、Index 与 ReleaseDocument；获取
   `.dymod` 时必须调用 canonical Workshop 安装入口，由服务端验证登录和
   release 可安装性后，仅在 `GET` 签发 exact-path、GET-only、短期 private
   Blob URL 并计数，再返回 `200` 专用版本化 JSON Envelope。iframe 从
   `unknown` 解码并核对当前 artifact identity，以 `credentials: "omit"`、
   `no-referrer` 且无 Cookie、`Authorization`、`DPoP` headers 的独立 GET
   读取 Blob。`HEAD` 只做已鉴权预检，不调用 signer/计数，也不返回
   `Location`。
   Workshop 应用按稳定 Cookie/DPoP subject 对 `GET + HEAD` 合计执行独立
   `120/60s`；Workshop edge provider 另叠加 exact-method、provider-specific
   network characteristics 的 `50/10s` edge
   limit 和 Preview/Production 两条默认关闭 emergency stop。这些边缘规则
   不进入 Auth/controller 协议，也不能撤销已经签发的 URL。
2. iframe 只通过有界、一次性的 transferable buffer 传递原始 bytes 与所选
   公开 identity，并只声明 `preserve-current | restore-signed` 正文意图；每次 prepare 还旁路传递
   与生成该计划的 preview bootstrap 相同的 signed RegistrySnapshot descriptor canonical bytes 和
   完整 canonical Index bytes。不把签名 URL、credential、自己解码出的 Worldbook/Regex 正文、
   展示元数据、物理 Regex ID 或“已验证”布尔值当成可信执行输入。
3. controller 从 `unknown` 开始，使用随本地执行器发布的公开验证配置，独立
   验证 descriptor 的 strict canonical JSON、独立 context、trust domain、Ed25519 签名和
   `[createdAt, expiresAt)`，再核对 Index canonical bytes 的 length/hash、计划 Registry identity，
   以及每个所选 package/version 的 available release membership、artifact 与 ReleaseDocument identity；
   随后验证实际 ReleaseDocument/artifact 的完整 SHA-256、`.dymod` 历史 manifest 原文签名、严格
   ZIP profile、文件闭包、Schema、ordering 与资源上限，不另外读取 Registry `current`。
   Scripts 的 Index decoder 是对完整签名树执行无损 canonical equality 的 selected-release membership
   projection，不重复实现 CardManifest、关系图、排序或展示等完整 Registry 业务 decoder。descriptor 的
   `contentBaseUrl` 仍在签名保护内，但 Scripts 不解析 locator 或从该 URL 取内容，因此不另建一份 origin
   配置；对本地写入而言，构建内置的 trust domain + keyring 授权的是随 proof 传入并经 hash 绑定的 bytes。
4. controller verifier 返回只由已验证 descriptor、Index membership、ReleaseDocument 与 manifest
   构造的 typed authority：Registry identity、有效期、全部 selected release identity 和有 artifact 的
   signed material。controller 从这份 authority 写 ledger provenance，只把 material 与自己的持久
   capture 归一化为 resolved target，再交给 Tavern adapter；raw plan 不拥有 durable provenance。
   `restore-signed`、首装、升级与降级必须有 exact artifact transfer；同一 release 只有全部 entry 均为
   `preserve-current` 时才允许 zero-artifact，但 signed descriptor + Index membership proof 始终必需。
   任一 package 失败都不返回可应用的部分输入。它不在此重做 availability 或 dependency resolver。
5. iframe 可以复用同一纯 verifier 为 UI 生成预览。`apps/scripts` 成为第二个
   真实消费者时，只提取现有签名/`.dymod` reader 所需的 provider-neutral
   纯逻辑与 schemas；不新建第二套格式或额外的安全框架。

本项的安全目标仅限于：

- 阻止未登录用户通过永久 public Blob URL 直接获取新的 `.dymod`；
- 防止 Registry、ReleaseDocument 与 `.dymod` 版本或哈希错配；
- 防止网络、CDN、远程页面或其它远程供应链环节用未发布或被修改的 bytes
  替换用户所选的已签名 PackageRelease；
- 防止未通过既有发布格式、签名、闭包和资源限制的输入进入 Tavern 写入。

本项明确**不**声称本地不可篡改。bootstrap 脚本、controller、verifier、随附
公钥配置、JS-Slash-Runner、Tavern 或同权限扩展/本地代码被用户修改后，均可
绕过本地校验；这是本地所有者的控制范围，不属于 V2 威胁模型。实现不增加
混淆、自校验、远程证明、代码签名、防调试、权限加固或其它本地防篡改设计。
短期 URL 在过期前也是可复制的 Bearer capability；Patch 1 不阻止已登录用户
转发 URL 或已经下载的明文 `.dymod`。

未选择“controller 从 Tavern origin 直接下载”作为主路径，因为它额外依赖
目标 Tavern/WebView 的 CORS 与 redirect 能力；也已拒绝直接信任 iframe
解码对象，因为那会失去最终执行输入与已发布 bytes 的独立一致性检查。

### 8.9 D-007：写入失败与恢复

状态：**已确认**。

V2 不为 Tavern 跨资源写入增加 durable transaction journal：

- ledger 不保存 `pendingOperation`、完整 before-image 或未完成目标计划；
- controller 不声称世界书、角色绑定、角色级 Regex 和主世界书开关之间具有
  原子提交；
- 不实现崩溃后自动续跑、自动回滚或自动判断一次漂移是否来自上次 apply。

通过 D-005 preflight 后，controller 按计划声明的固定顺序执行最小写入，并在
每一步后立即回读该资源。首次 API 错误、超时、角色切换或回读不一致时：

1. 立即停止所有尚未执行的步骤，不尝试“完成剩余部分”；
2. 不执行补偿性写入，避免在失败后的未知状态中覆盖用户或其它脚本的新修改；
3. 使 `previewId` 失效并返回 `partial-application-possible` 结果，只报告有界
   的资源种类、步骤和错误码，不记录私有正文；
4. 不推进 ledger revision，也不把 operation 记录为成功。

对已有 installation，新 ledger Envelope 是最后一个写入目标。只有此前全部
资源回读符合 plan、ledger 本身写入成功，且最终 capture 同时确认实际绑定、
唯一正确的绑定关系词条与完整目标状态，controller 才返回成功。若其中任何
一项失败，即使其它资源看起来已到达目标，也返回失败。首次安装需要先把绑定
关系词条与 ledger 写入完整副世界书，再建立角色绑定；它无法同时满足
“ledger 字面上最后写”和“绑定是最终成功条件”，其提交顺序由 D-012a 确认。

下一次 capture 只把实际 Tavern 状态与最后成功 ledger 进行普通交叉验证。两者
不一致时展示 drift/unknown state，无法区分它来自中断 apply、用户手改还是
其它脚本；用户必须基于当前实际状态重新 preview 并显式选择修复目标。V2 不
自动恢复旧计划、不自动接受实际状态，也不自动删除可疑资源。

这个选择接受以下限制：

- 硬中断后不能保证恢复用户手工修改过的旧正文或精确开关组合；
- 首次安装若中断在副世界书创建与角色绑定之间，会留下关系词条正确但未绑定
  的孤儿 marker 世界书。保留工坊前缀时，下一次当前角色 capture 可自行
  报告；根据 D-003c 它不满足 ownership，controller 不自动绑定、认领或删除；
- 所有资源可能已经达到目标但 ledger 未提交时，仍需重新 capture/preview，
  不能凭表面相同静默补记成功。

已拒绝 durable `pendingOperation`、完整 before-image、shadow worldbook 和
自动补偿事务。它们会为宿主没有提供的事务能力引入额外私有状态、迁移与恢复
协议，不符合本阶段的简洁范围。

### 8.10 D-008a：运行开关与条目开关重置

状态：**已确认**。

V2 不新增开关状态模型，完整沿用 V1 的 `actual`、`default`、`proposed`
语义：

- `actual` 来自当前 Tavern 副世界书、角色级 Regex 和安全定位的主世界书
  条目，是持久开关的唯一事实；
- `default` 来自当前精确 PackageRelease 的 ReleaseDocument 或精确
  CardManifest，只用于首次安装、升级中新条目以及显式重置；
- `proposed` 是当前 preview 内存中的目标，apply 成功后必须重新 capture，
  不作为第二份持久配置。

停用 package owner 的运行开关会把其全部成员条目设为关闭，但 Package 节点仍
保持安装。重新启用时，全部成员按当前精确 Release 的 `defaultEnabled` 重置；
不恢复停用前的逐条组合。普通 CardComponent owner 停用后退出组件选择集合，激活时按当前
精确 Manifest 的 `defaultEnabled` 初始化并重新进入集合；角色池 implementation 只在受评审 peers
之间切换。完成 owner 动作后，用户仍可逐条启停或显式恢复单条/整组默认。

PackageRelease 升级或降级继续按稳定 `entryId` 迁移：新旧版本都存在的条目
保留当前 `proposed.enabled`，新出现条目使用目标 release 默认值，删除条目从
目标中移除。运行停用后再恢复仍以目标 release 默认值为准，不恢复升级前
组合。运行开关只是批量编辑成员条目的动作，不形成独立的 owner enabled 事实。

package owner 或单个条目的运行停用只改变成员运行状态，owner 节点继续留在依赖/加载图，
满足依赖并参与冲突；普通 CardComponent owner 的停用是 membership 动作，会退出该图。
Resolver 不接收或修改运行开关，也不得自动移除其它安装节点来规避冲突。

ledger 不保存 owner 运行开关、逐条开关或“停用前状态”的副本，只登记受控 inventory。
已拒绝为了恢复运行而在 ledger 中持久化隐藏的逐条组合；这会让 ledger 与
Tavern `actual` 竞争并增加无必要的迁移规则。

### 8.11 D-008b：主世界书投影失配

状态：**已确认**。

apply preflight 必须重新读取当前角色主世界书，并对计划涉及的每个投影重复
完整的精确 CardManifest + SourceBinding 定位与内容身份检查。任一目标出现
缺失、重复、歧义、主世界书切换、locator 漂移或内容身份不一致时：

1. 返回稳定诊断码 `LOCAL_STATE_CHANGED`，用户文案固定为
   **“本地状态已变化”**；
2. 使当前 `previewId` 失效，要求用户重新 capture、preview 和确认；
3. 在首次 Tavern 写入前拒绝整个方案，副世界书、角色级 Regex、主世界书和
   两个控制词条均不得修改。

controller 不得删除失败投影后继续执行剩余计划，也不得根据最新状态自动改写
locator 或 `planHash`。这样既不会猜测并改错主世界书条目，也保证所有真正
开始执行的内容与用户刚刚确认的预览完全一致。

本项只描述 preflight 发现的状态变化。preflight 通过后 Tavern API 自身失败或
外部代码并发修改，仍按 D-007 首错停止并报告可能部分应用；不得把宿主缺少
事务的事实伪装成 preflight 可以保证的原子性。

### 8.12 D-003d：最后卸载后的副世界书

状态：**已确认**。

卸载当前角色最后一个 package 后，controller：

- 删除计划中全部 controller-managed Worldbook/Character 正文和对应角色级
  Regex；
- 保留原副世界书、当前角色 `additional[]` 绑定、绑定关系词条与 ledger
  词条；
- 使用原 `installationId + characterId` 关系提交下一 ledger revision，并把
  package/entry/Regex inventory 写为空集合。

空副世界书不是缺失安装，也不重新初始化 ownership。后续 capture 将其识别为
当前角色已有、零 package 的 DaoYuan installation；再次安装直接复用既有书和
`installationId`。两个控制词条保持禁用、空正文，重写时使用 D-004 的默认设置；
关系和 ledger 只保存在 extra，因此保留空书不会把它们带入 LLM 上下文。

普通“卸载最后一个 package”不提供隐式解绑或删除 DaoYuan integration。已
拒绝自动从 `additional[]` 解绑并删除副世界书：这会增加两个无事务写入点，
中断后可能留下失效绑定或不满足 D-003c ownership 的孤儿书。

### 8.13 D-003e：副世界书物理名称

状态：**已确认**。

首次创建使用：

```text
DaoYuan Workshop · <完整 installationId>
```

`installationId` 是 controller 通过现有 `uuid` 包创建的小写 UUIDv4；HTTP Tavern
缺少原生 `randomUUID` 时仍使用 `crypto.getRandomValues` 提供安全随机数。
完整保留在名称、绑定关系词条与 ledger 词条 Envelope 中。名称不包含角色
展示名、avatar/character locator、package 名称或其它角色私有内容，也不随
角色改名变化。

这个名称只用于首次创建时的 Tavern API 寻址和列表展示，不授予 ownership。
controller 以后只从保留该前缀的书中发现候选，并以 D-003c 的实际绑定和控制凭据
唯一匹配物理名称。手动改名保留前缀时继续使用新名称，不自动改回；去掉前缀的
旧安装须先恢复前缀及原角色绑定，才能继续安装、更新或卸载。不维护别名或外部映射。

首次创建前若完整候选名称已经存在，controller 把它视为本地状态变化，使
preview 失效且不读取、覆盖或认领同名书；下一次 preview 可以生成新的候选
`installationId`。不增加角色名清理、截断、短 ID、自动重命名或名称同步规则。

已拒绝 `角色名 + 短 ID` 和跟随角色改名：JS-Slash-Runner 没有处理绑定的安全
rename API，这些展示便利会增加字符规范化、碰撞和额外非事务写入。

### 8.14 D-009a：modal 内角色切换

状态：**已确认**。

每个 modal session 固定绑定打开或上次显式重载时 capture 的本地
character/avatar locator。JS-Slash-Runner `CHAT_CHANGED` 等事件只用于尽快
通知；controller 在每个业务请求和 apply preflight 中仍重新读取当前 locator，
不能把事件当成唯一事实。

检测到当前角色变化、没有当前角色或 locator 无法读取时：

- 立即使旧 `snapshotId`、`previewId` 和一次性 plan session 失效；
- 取消尚未进入 Tavern 写入的 capture、公开资源获取、验证和 prepare 工作；
- modal 保持打开，但进入只读阻断状态并显示“当前角色已切换”；
- 只有用户点击“加载当前角色”才销毁旧 `proposed`、Worker 和资源缓存，并以
  当时的当前角色创建全新 session。

用户切回原角色也不复活旧 session。controller 不自动把旧方案切换、复制或
rebase 到新角色，也不因事件直接关闭 modal。若切换发生在 apply 首次写入前，
整案无写入拒绝；若宿主事件发生在某个异步写入已经成功后，则按 D-007 首错
停止并报告可能部分应用。

已拒绝自动 recapture：它会无提示丢弃或替换用户正在审阅的方案。也未选择
自动关闭 modal；保持阻断页面可以清楚说明原因并让用户主动加载当前角色。

### 8.15 D-009b：同版本 bootstrap 重复执行与 controller 升级

状态：**已确认**。

2026-09-09 按 [`workshop-tavern-runtime-upgrade.md`](../compose/spec/workshop-tavern-runtime-upgrade.md)
收紧复用条件：本节中的脚本重载只指同一 loaded identity 的 rerun；跨版本升级必须重新加载整个
Tavern 页面。这取代此前“重复执行即可复用 host”未限定 release 的表述；历史 Report 保留原样，
不能据其推断旧 controller 已因新 bootstrap 执行而升级。

Tavern 父页面持有一个固定全局键下的 Workshop host/runtime。它只负责运行时
单例与生命周期，不是安全边界，也不试图防同权限本地代码修改：

- JS-Slash-Runner 脚本从 `sourceWindow.SillyTavern` 注册唯一的 `/dymod`
  slash command；每次 bootstrap 都创建捕获本次共享 initialization/open action 的新
  command，并由 parser 的 `addCommandObject` 原子式替换当前 `dymod`
  registration。parser 最终只通过 `dymod` 访问最新 command，旧 registration
  不再从 parser 可访问；
- 脚本同时从 `sourceWindow` 用 `getButtonEvent("道渊工坊")` 取得当前脚本已有
  button 的 event，并用 `eventOn` 被动订阅。每次 bootstrap 只撤销自身前一个
  listener，再注册捕获同一个 open action 的新 listener；不调用任何 button 创建、补齐、
  替换或持久化 API，也不清除同一 event 上的外部 listener；
- 父页面在任一时刻最多存在一个 Workshop modal、一个 active controller
  session 和一组 `message`/Tavern event listeners；
- 仅支持当前 lifecycle、状态为 `active`，且 immutable loaded `releaseId + channel +
  canonical workshopOrigin`（本地构建还比较 `buildId`）与请求完全相同的 runtime 可以复用；每次有效注册产生单调递增、
  仅存内存的 capability generation，并以最新 generation 替换旧 bridge；
- 旧 generation 的 snapshot、preview、action、消息来源和 in-flight
  pre-write 工作立即失效，旧 listeners/AbortControllers 被清理。

本地/测试区补充：`releaseId: local` 不证明代码相同。Scripts 构建器为四份 Workshop bootstrap/controller 变体生成确定性的共同代码指纹，作为 live registration 的可选 `buildId`；同页复用同时比较该值。正式不可变 release 仍使用原 release ID。该指纹只识别本地代码版本，不替代签名验证，也不改变 release manifest、Tavern 消息或 ledger。

同版本脚本重载发生时，当前 modal 保持打开但进入“控制器已重新加载”阻断状态。用户
必须显式重新加载或关闭后重开，才能用最新 capability 建立全新 session；
controller 不跨脚本 iframe 迁移 Worker、snapshot、plan、transferable bytes
或在途 apply 状态。

若同版本重载发生在首次 Tavern 写入前，旧操作无写入失败；若发生在某个异步写入
已经成功后，则按 D-007 停止后续步骤并报告可能部分应用。最新 generation
不得为了“接续”而自动重放旧 action。

已拒绝每次 bootstrap 创建独立 host，也拒绝让多个 generation 共存或迁移旧
session。前者会形成重复命令/modal/listeners，后者会让 stale capability 与
当前角色状态竞争。

当前 frozen runtime 增加 frozen `.lifecycle`：`owner: 'daoyuan-workshop'`、`version: 1`、
frozen loaded `registration` 与 `getState(): 'active' | 'disposing' | 'disposed'`。registration 从
`unknown` 经 Zod 验证，保持既有 release ID 限制与精确 HTTP(S) origin 规则。ownership、当前 ABI
支持、身份相等和 liveness 分开检查；不以最新 public API 的精确 key 数量认定 ownership。
对已存在实例，Bootstrap 与 direct host installation / `registerBridge` 都在 bridge、session、DOM 副作用前检查身份，
不改写已加载的 registration。全局读取只接受 own data descriptor；foreign accessor 与继承属性保持占用。

历史 `de677d9b4` 的 Symbol-linked `open + images getter`、`0d1729767` 的
`api.open/getImages`、`07b10966d` 的 `api.open/getEntry/getImages` 按实际 frozen object 与 exact
API reference 识别。识别不调用历史 getter 或方法；这些对象没有当前 lifecycle，均不得复用、卸载
或转换为当前 runtime。未知、孤立或错配的 globals 也不得覆盖。仅有 bridge 而没有支持的 runtime
或当前可识别 load record 时，初始化失败关闭。

角色 Regex 刷新能力在 bootstrap 内解析一次后传入 owner bridge：优先使用来源脚本
`SillyTavern.getContext().getOneCharacter`；SillyTavern 1.13 已在原生 `script.js` 导出此函数，
但 context 未暴露时，在真实宿主页面中导入已加载的同源 `script.js` module 标签的精确 URL
（保留查询参数），复用宿主的模块实例。不得在 runner iframe 导入另一份宿主模块，或手写角色内存同步。
原生导出通过一次性回调交付；加载失败、缺少函数或 20 秒内未完成均拒绝初始化，并清理回调。
模块注入本身返回不等于导出已就绪。异步解析后重新检查已有 runtime 身份，再替换 bridge。
并发重新注册通过临时宿主 attempt 标识保留最新 runner 的替换权；较早尝试的晚到结果不再注册或
发布 API，也不报升级失败。完成时只清理自己的标识，避免旧结果覆盖新 bridge 或终止新 session。
owner 的初始化检查与 Apply 共用已解析函数，继续执行持久化回读、原生角色刷新、fresh identity/CAS
检查、原生编辑器与聊天刷新和最终确认。该调整仅改变进程内能力取得路径，不改已发布的
bridge API、消息、持久化格式或历史 reader；不据此宣称已覆盖 1.13 的全部世界书执行语义。

新 bootstrap 从可访问的酒馆 document.defaultView 取得真实宿主窗口。酒馆助手的 parent Proxy
会绑定函数并清理 runner 写入，因此不能把它当作页面 owner；bridge 的来源能力仍由原脚本提供，
助手自己的清理规则保持有效。bootstrap 在父页面用一条 frozen load record 共享同一身份的
controller load；completion 使用父页面 realm 的 Promise，独立脚本 iframe 可以等待同一次加载。冲突身份不能替换 bridge；成功后
重新检查实际 runtime identity 再发布 API。每个加入的脚本也独立限制等待时间，避免最初的脚本
iframe 被销毁后，其停止运行的计时器让新脚本永久等待。失败、超时或已失去发起 iframe 的
不确定 load record 保持占用，因为 import 未必已取消，后续尝试必须等待整页恢复。
该记录只协调初始化，不构成 controller manager 或热替换机制。

打开会话沿用现有 phase 和单个 deadline timer 区分导航与握手：冷页面加载最多 20 秒，
首次 iframe load 后才开始原有 5 秒连接期限。重复 load 或 offer 重试不延长握手期限；
关闭、失败和握手完成均释放当前 timer。两阶段仍报告 connection-timeout，失败阶段分别是
frame loading 与 connection deadline，避免把网络下载时间提前算入协议握手。

`uninstall()` 立即令公共读取失效并拒绝新注册；若已有 mutation latch，runtime/API 与 owned bridge
留在父页面，lifecycle 为 `disposing`，独立 controller bundle 也不能启动第二个 writer。既有 terminal
settlement 完成后才移除 exact owned globals、active/deferred bridge，保留 foreign replacement 和
无关 listener。完全清理后允许新的安装。

已有按钮与 `/dymod` 都等待同一个有界初始化结果并复用同一 open action。历史 runtime、身份错配、
未知 ABI、disposing、孤立 bridge 或加载失败由 JS-Slash-Runner 暴露的 Toastr 显示固定、escaped、
可关闭、持久且去重的提示；原始异常只进入既有 console 诊断。已识别的页面驻留历史版本
提示“请刷新页面以更新创意工坊”，正文仅要求保存正在编辑的内容，再刷新酒馆页面。其他错误统一
提示“创意工坊暂时无法打开”，引导用户保存内容并刷新重试，不断言刷新无效或要求等待修复。
版本身份不匹配也使用通用提示，因为它不一定是页面残留旧版本。提示不要求用户停用脚本、重启
iframe 或读取控制台。系统不
自动刷新页面、停用脚本或迁移在途操作。上述本地实现不等于 CDN 已发布或现存 Tavern 已升级。

### 8.16 D-009c：apply 期间关闭 modal

状态：**已确认**。

apply admission 之前的 Registry/artifact 获取、验证、resolve、preview 和
preflight 都可以取消。用户关闭 modal 时，controller abort 这些工作、使
session identity 失效、销毁 iframe/message channel，并把焦点恢复到执行
打开动作前的活动控件；不会修改 Tavern。

controller 调用第一个 Tavern mutation 前切换到不可关闭状态：

- modal 关闭按钮、Escape 和 backdrop dismissal 暂时禁用，并用可访问状态
  文案说明“正在应用更改”；
- Controller `apply-state` 只发布 `preflight | mutating | verifying` phase；共享
  phase 谓词是 dismissibility 的唯一业务判定，`preflight` 可关闭，
  `mutating` 与 `verifying` 不可关闭。host 仍拥有 mutation latch 与对外
  `modal-state.dismissible`，Workshop 取消控件消费同一 phase 谓词；
- 不提供“取消”按钮，也不让关闭 UI 在后台继续 apply；
- 连接、读取和尚未进入 mutation 的准备步骤保持有界期限；第一个持久写入
  发出后，页面与 Adapter 不再用 `Promise.race` 或绝对 deadline 伪造终态，
  而是保持 single-writer latch，等待已开始的宿主调用 settle、持久回读并形成
  精确成功或部分失败；
- 最终持久状态验证完成后先交付 result；非权威的运行时刷新在 terminal 之后
  后台执行，不拥有 durable apply 的成功语义；
- host 发送进入 mutation 的精确 `result` / `failure` 后，仍保留该 terminal、
  single-writer latch 和已经排队的 session invalidation。Workshop 页面必须先
  settle 对应 action，再用同一 `channelId + sessionNonce + actionId` 回传
  `terminal-ack`；只有匹配 ACK 才释放 latch，并在其后完成角色切换或热重载
  失效。ACK 同步发送失败、静默丢失或原业务 port 中断时，host 使用新的
  `MessagePort` 和 `terminal-ready` 恢复握手，在不恢复 mutation capability 的
  前提下按同一会话/action identity 重放保留的精确 terminal；页面只重复 ACK，
  不重复 settle；
- 失败/timeout 是否可能部分应用由 D-007 结果明确标记。

成功连接后，关闭与连接状态由 Workshop desktop navbar / mobile shell top bar
呈现，Scripts host 不再叠加常驻 title/header。页面通过同一 attempt identity 请求
关闭并显示 host 发布的 dismissibility；host 仍是最终权限源，同时约束页面请求、
Escape 与 backdrop。handshake 前或 iframe/协议/session 不可用时，host 隔离页面并
恢复为只含安全状态、reload/加载当前角色与关闭动作的紧凑恢复卡。

浏览器刷新、Tavern 页面卸载、脚本热重载或宿主崩溃不能被 modal 锁阻止，也
不增加 `beforeunload` 拦截或后台续跑；这些外部中断继续服从 D-007。

modal 正常关闭或 iframe document reload 后，旧 message channel nonce、
snapshot、preview、Worker 和 transferable buffers 全部失效。重新打开必须
重新 handshake/capture。Workshop 消费者布局内的既有客户端导航仍可按 V1
共享 preview；离开该布局或发生 document reload 不额外持久化 proposed。

已拒绝“关闭后后台继续”和“关闭即停止后续 mutation”。前者让用户失去结果
可见性，后者主动制造部分应用，二者都把关闭按钮错误表达成安全撤销。

### 8.17 D-010a：last-known-good 会话能否应用

状态：**已确认**。

V1 已允许 `/workshop/configurations` 在 `current.json` 重新验证失败时，使用
仍在有效期内且本会话重新验签、验 Schema 与 hash 成功的 last-known-good
descriptor + Index；会话仍固定在这一代且不得混用 generation。过期、未知
key/schema、坏签名或坏 hash 已按 V1 规则停止选择与求解，因此不能产生 V2
可提交方案。

当上述 last-known-good 会话能够按 3.6 生成 `verdict: valid` 的最终方案时，
允许它触发 Tavern 写入，不增加新的离线子系统：

- iframe 必须持有并重新验证该方案实际要求的全部精确公开输入；普通 HTTP
  cache 中缺少某项仍必需的 ReleaseDocument 或 artifact bytes 时，对应应用
  动作不可用；
- 不要求一个只执行关闭/卸载且计划本身不读取 package artifact 正文的操作，
  为了“证明在线”而额外下载无关 artifact；但同一会话已经固定的 descriptor + Index proof
  仍随每次 prepare 传递并在 Controller realm 独立验证；
- controller 只确认 iframe 提供的原始 bytes 完整、仍在有效期内且与方案声明一致，再执行
  D-005 本地 CAS；它不查询 `current`、不比较 generation 新旧、不重新评价
  availability，也不解析依赖；
- 用户看到的差异、确认的 `planHash` 与实际执行目标完全相同；缺少必需输入
  时整案不执行。

“无法重新验证 `current.json` 就禁用全部 Tavern mutation”不采用。是否能够
提交只取决于 Workshop 能否用 V1 规则产生有效方案和备齐该方案要求的精确
输入；Controller 不增加 online/offline 分支。

### 8.18 D-010b：最高已接受 Registry generation

状态：**已确认**。

V2 不持久化或比较最高 Registry generation，也不承诺跨会话
rollback/freeze protection。它继续沿用 V1 的签名、有效期、hash 与会话固定
规则，并明确接受仍在有效期内的旧签名 generation 可能被使用。

Controller 不参与 generation 新旧判断。generation 仍是方案、descriptor、
Index、ReleaseDocument 与 artifact 输入共同绑定的精确身份；Controller
确认这些输入与方案声明的是同一 generation，但不得把数值更大解释成更可信，
也不得因为此前见过更大值而拒绝当前方案。

Controller 在 prepare 验证 descriptor 的 `[createdAt, expiresAt)`，只在临时 prepared record 保存该
区间，并在第一笔持久写入前再次检查同一区间。这样等待期间过期和本地时钟回拨都在零写入前失败；
成功后 descriptor 过期不反转已经完成并由 readback 证明的 durable 结果。

已拒绝在 ledger、Controller 状态或 Workshop Cache Storage 另存
`maxAcceptedGeneration`。该机制会引入新的持久状态、迁移与恢复语义，而本期
没有跨会话 rollback/freeze protection 的产品或威胁模型要求。

### 8.19 D-011a：Controller 资产更新方式

状态：**已确认**。

现有 `apps/scripts` 发布流程已经具备以下事实：

- 只有显式 `release:script:prod` / `release:script:preview` 才能写 CDN；
  Vercel build/deploy 不发布 Scripts 资产；
- 每次发布先写
  `/scripts/<channel>/releases/<releaseId>/...` 不可变资产，再更新
  `/scripts/<channel>/latest/...`；
- `latest` 使用必须重新验证的 cache policy，不可变 release 使用长期
  immutable cache；
- 现有 Tavern loader 已能从 JS-Slash-Runner iframe 向父 Tavern window
  注入并加载远程 ESM runtime。

沿用现有 term-widget 的发布与加载方式，不增加 updater 或签名引导层：

- `apps/scripts` 新增小型 `daoyuan-workshop.js` /
  `daoyuan-workshop.min.js` bootstrap，以及单一、自包含的
  `daoyuan-workshop-controller.js` /
  `daoyuan-workshop-controller.min.js` ESM bundle；
- 用户安装默认 `latest/daoyuan-workshop.min.js`。bootstrap 根据自己的
  `import.meta.url` 加载同一 channel、同一路径层级的 controller，因此
  `latest` bootstrap 只加载 `latest` controller，不跨 release/channel 拼接；
- 四个文件和扩展后的版本化 release manifest 一起写入
  `/scripts/<channel>/releases/<releaseId>/...`，全部完成后再按现有流程更新
  `/scripts/<channel>/latest/...`、purge 并逐 byte 验证；
- 普通用户自动跟随 `latest`。不可变 release URL 只用于发布验证、诊断和人工
  promote/rollback，不要求用户维护固定 releaseId；
- 同一次 Tavern 页面生命周期由 D-009b parent singleton 固定已加载
  controller；bundle 在握手中报告 release identity 与协议能力；
- 加载或握手失败时不创建可写 capability，不回退到旧的细粒度 API；
- 不增加 SRI、远程证明、自校验或其它加固。

已拒绝默认固定不可变 release URL并要求用户手动替换脚本。现有 `latest`
发布面已经是 Scripts 自动更新通道，额外 updater 没有必要。

### 8.20 D-011b：durable 兼容与 session rebaseline 边界

状态：**已确认**。

V2 不增加与 `schemaVersion` 平行的 `protocolVersion`。controller durable 数据与
iframe/controller session 消息都使用标准 `{ schemaVersion, data }` Envelope；Workshop
发布后，两者都按各自真实存储与部署生命周期保留已发布版本，不能再依赖全局 pre-launch 例外。

ownership relation、ledger 和其它 controller-owned durable Envelope 继续遵守
单向兼容：

- 新 Controller 必须能从 `unknown` 解码并显式迁移所有曾由正式 V2 writer
  写入、仍可能存在于 Tavern 中的历史 ownership relation、ledger 和其它
  controller-owned durable Envelope；Controller 更新本身不能让既有安装
  失效；
- 新 writer 永远只写当前 `schemaVersion`；
- 同版本新增字段只能使用 optional/default 或其它明确归一化规则；改变既有
  字段语义时递增 `schemaVersion`；
- 不保证旧 Controller 能读取新 writer 产生的数据。用户人工回退到旧
  Controller 后遇到未知未来版本时失败关闭，不猜测、不降级解释。

session-scoped 跨 realm Envelope 在发布前曾采用一次性收敛；现行发布形状已统一为 shipped
Envelope v1，后续规则如下：

- 当前 writer 只写 Envelope v1，reader 接受 shipped v1，不补回从未发布的 Envelope v2-v11 或
  历史 flat message shape。下一次破坏性变化必须分配新版本，先让 `apps/workshop`、`apps/scripts`
  与共享 codec 的 reader 覆盖支持的 old/new 部署组合，再切换 writer；旧 reader 只在缓存页面、
  CDN bundle、Tavern 会话与回滚窗口均不可达后删除。apply wire 只接受一个 strict
  `source-target` plan：source/target 完整描述本次 Workshop 可控的 package/entry 库存、component
  selection、Card Regex 与主世界书开关，target entry 使用 `preserve-current | restore-signed` 正文意图，
  根级 `evidence` 是本次 plan 唯一的签名 release 证据集合。Projection 仍可区分普通 proposal 与
  unsupported-card removal 的 eligibility，但 planner 必须把两者降为同一 source-target 合同；source-only
  package/entry 自然删除，不存在独立 removal variant、materializer、CAS 或 readback。Controller prepare
  只物化一次，确认后以 fresh normalized source 做 CAS，分阶段持久化，并只以 final normalized readback
  与完整 target canonical equality 判定成功。角色池 implementation replacement 必须携带相反 reviewed
  peer 的非空 source/target carrier；旧 nullable source intent 在 codec 层失败关闭。`apply-state` 只携带
  phase，关闭权限由共享 phase 谓词唯一推导；`modal-state.dismissible` 继续拥有 recovery、terminal
  settlement 与 host mutation 权限。该例外不扩张到上述 durable 数据、Registry、Scripts release metadata、
  Wiki 或其它 delivery-unit 契约；
- host `ready`、frame `handshake` 与 Controller `ready` 复用既有
  `actionId + channelId + sessionNonce` 作为连接 attempt identity，并强制声明
  `pageOwnedChrome: true`；新的 Tavern-specific source discriminant 使所有旧消息
  在 codec 层直接失配。未发布旧 shape、未知 future Envelope 或缺 capability 都失败关闭；
- frame modal dismiss 与 host dismissibility 通过已验证的 parent/frame window
  通道传递并绑定同一 attempt；capture、prepare、apply、snapshot 与 transferable
  bytes 只走 `MessagePort`。业务 port 失效不能复活 mutation capability；已形成
  的 apply terminal 则由 host 连同 mutation latch 保留到精确 `terminal-ack`。
  ACK 缺失时 `terminal-ready` 只可在新 port 上重放该 terminal，不能承载新的
  capture/prepare/apply；
- snapshot、preview、plan、request 和 response 都是 session-scoped 临时消息，
  Controller reload 后按 D-009b 失效，不提供历史 decoder 复活旧 session；
- Scripts host 的业务连接状态是
  `frame-loading → offer-sent → handshake-confirmed | failed`；mutation 后还可进入
  `mutation-settling → terminal-ready → terminal-ack` 恢复支线。首个 offer 未被
  listener 接收时，host 在总 deadline 内以新的 actionId、channel/session、
  MessageChannel 和 Controller 安全重试；只在匹配 handshake 经 Controller 回出
  ready 后揭示 iframe。正常态由 Workshop 页面 chrome 呈现状态与关闭，最终失败
  销毁或隔离 iframe、ports、Controller 与角色订阅，并显示 host 恢复卡；
- Workshop embed document 尽早安装唯一 document lease，精确固定 parent 与
  HTTP(S) origin，并同时校验 attempt/channel/session。业务 action 只在 ready
  后发送；`pagehide`、document reload 与 lease 结束释放 port、pending action 和
  listeners。非 embed document 不激活 bridge 或页面会话控件；
- 旧/future Envelope、缺 ready、`messageerror`、解码失败、bootstrap/异步
  Controller 异常都在连接/可取消 action 的有界 deadline，或由已接纳 apply 的唯一
  controller terminal，立即确定为固定的
  `controller-incompatible` / invalidated 状态。failure response 只携带固定枚举
  的安全阶段/字段诊断；世界书名、角色 ID、正文、关键词、消息 payload、宿主
  异常文本和 decoder 明细不得进入 iframe 消息、日志或遥测。已形成 terminal
  但缺少 ACK 不得伪造新的失败 terminal 或释放 writer；它只进入上述精确重放
  支线。

已拒绝单独增加 `protocolVersion`，也拒绝维护历史 writer、双向 Schema 兼容
或旧 session 状态机；durable 与 session Envelope 都由 `schemaVersion` 表达单向兼容，
但各自按实际持久化和独立部署窗口决定历史 reader 的保留期限。

### 8.21 D-011c：旧 durable Envelope 的改写时机

状态：**已确认**。

新 Controller 读取历史 ownership/ledger 后，可以在内存中归一化为当前
“绑定关系 + ledger”领域模型并正常 capture、preview 和准备方案；但“能够
读取”不自动授权修改 Tavern。

采用最小的惰性改写：

- 打开 modal、capture 或只读 preview 时只解码和内存迁移，不为了更新
  `schemaVersion` 单独写 Tavern；
- 只有用户确认的 apply 本来就需要提交新 ledger revision，且此前全部 Tavern
  目标写入与回读成功时，才由当前 writer 写入当前的关系/ledger Envelope；
  已有 installation 仍以 ledger 作为最后写入目标；
- 没有业务变更时，历史 Envelope 可以继续原样保留；
- 历史数据无法迁移或属于未知未来版本时失败关闭，不产生“修复 Schema”的
  隐式写入。

已拒绝在 capture 成功后立即把旧 ledger 原地升级；这会让单纯打开配置页也
产生未预览的 Tavern mutation，并增加额外部分失败路径。

### 8.22 D-012a：首次安装的关系词条、ledger 与绑定顺序

状态：**已确认**。

首次安装存在三个已经确认的约束：

- D-003c 只有“当前角色已绑定 + 书内绑定关系词条唯一正确”才能授予
  ownership；
- D-004 的绑定关系与 ledger 是同一本世界书中的两个独立控制词条；
- D-007 不增加 provisional/pending journal，并已接受创建与绑定之间中断时
  可能留下可报告、但不自动认领或删除的孤儿 marker 世界书。

因此不能同时要求“`installationId` 只在全部成功后首次持久化”和“首次
installation 的 ledger 字面上是最后一个 Tavern API 写入”。采用一个明确、
最小的首次安装例外：

1. D-005 preflight 通过后，先执行方案中的其它 Tavern 资源写入；它们的内部
   顺序服从 D-012b 已确认的固定顺序。
2. 使用一次 `createOrReplaceWorldbook` 创建完整目标副世界书：包含全部目标
   Worldbook/Character 条目、唯一正确的绑定关系词条，以及独立 ledger 词条
   中的最终 `installationId + revision 1 + inventory`。
3. 回读整本副世界书并核对目标内容、两个控制词条及其共同
   `installationId`。
4. 最后使用一次 `setCurrentCharLorebooks({ additional })` 把该书加入当前角色
   `additional[]`，回读绑定并执行最终 capture。只有实际绑定成功、绑定关系词条仍唯一正确、
   ledger 与全部目标状态也匹配时才报告成功。

这意味着首次安装中，ledger-bearing 世界书创建是最后一个**内容写入**，角色
绑定是最后一个 Tavern mutation。若创建成功而绑定失败，会留下带正确关系
词条和最终 ledger、但不满足 ownership 的孤儿 marker 世界书。controller 在
本次失败与保留工坊前缀的后续当前角色 capture 中自行报告它，但继续按 D-007
不自动绑定、认领、删除或续跑。`installationId` 会在这个部分失败状态中物理存在，但不会
被后续 capture 当作当前角色的有效 installation。

该方案不创建 revision `0` 的空 ledger、不先绑定没有正确关系词条的世界书，
也不为了让 ledger 字面上最后而对同一本书做第二次 replace。已有 installation
仍保持 ledger 最后写。

另一方案是先创建并绑定 revision `0` 的空 installation，再执行其它资源并在
最后改写完整 ledger。它能让最终 ledger 字面上最后，但增加一个 durable
scaffold 状态和一次额外世界书写入，接近已经拒绝的 pending 恢复协议。

### 8.23 D-012b：资源类型之间的固定写入顺序

状态：**已确认**。

D-012a 已固定副世界书/ledger 与首次绑定的末尾提交点。在不引入第二套事务
协议的前提下，采用以下固定顺序：

```text
角色级 Regex
→ 主世界书开关投影
→ 副世界书（目标内容 + 绑定关系词条 + ledger）
→ 仅首次安装：角色 additional[] 绑定
```

理由是先完成 controller-managed 的角色级外部资源，再触碰只允许开关投影的
角色卡主世界书；副世界书和 ledger 保持已有 installation 的最后写入，首次
安装再以实际绑定作为最后 mutation。每类资源只写一次最终投影并立即回读，
不增加按启用/停用拆分的多阶段提交。任一步失败继续服从 D-007，不宣称该顺序
消除了部分应用。

### 8.24 D-013a：ledger 的 Registry 与 release lock identity

状态：**已确认**。

现有 V1 代码已经定义两层可复用的精确公开身份：

- 固定 Registry handle 的 identity 是
  `trustDomain + generation + indexSha256`；
- Index 中每个 PackageRelease 以 `packageId + exact version` 定位，并分别
  提供完整 `artifact.sha256` 与 `releaseDocument.sha256`。

ledger 当前 writer 使用 `schemaVersion: 3`，持久化这些稳定身份、已确认的 `planHash`，以及
已验签 Worldbook/Character 的 exact Image：

```text
registry: { trustDomain, generation, indexSha256 }
planHash
packages[] in resolver loadOrder:
  {
    packageId, version, artifactSha256, releaseDocumentSha256,
    entries: [
      { entryId, kind: "worldbook", displayName, images },
      { entryId, kind: "character", displayName, images },
      { entryId, kind: "regex", regexId }
    ]
}
```

新 writer 的 `registry` 与每个 package release lock 只能从 Controller verifier 返回的 typed authority
构造，不能从 iframe plan 或 transfer object 直接复制；两者必须先与已验签 descriptor 和 Index
membership 精确相等。proof bytes、签名和 validity interval 只存在于本次 prepared record，不进入 ledger。

不持久化 descriptor/Index/ReleaseDocument 原始 bytes、签名、`expiresAt`、
ReleaseDocument 原始 pathname、availability 诊断、响应头或“已见最高 generation”。
每个 `images` 元素直接使用上游 `images.schema.json` 的
`{ url, theme, tags, comment? }`。URL 在进入 plan 前已经与 ReleaseDocument、manifest asset 和
blob 精确闭合；CSS-only、README-only 和未引用 asset 不进入 ledger。这些值要么只
属于 apply 时的最终输入校验，要么可以从固定 Index 验证，持久化后也不应成为
第二套 availability 或 freshness 裁决。ledger 过期后仍描述历史成功状态，
不能因为原 descriptor 后来过期而让本地 installation 失去 ownership。

artifact/ReleaseDocument 的 byte length 继续由提交方案和固定 Index 参与本次
输入核对，但不作为 durable identity 重复写入 ledger；SHA-256 已足以精确区分
内容。package 数组顺序就是 resolver 的最终 `loadOrder`，不再增加独立 order
字段。

ledger 已进入 Tavern 独立持久化生命周期，不适用 Workshop 内部 current-only 重基线。reader
严格读取正式 writer 曾产生的 schemaVersion 1、带 `imageAssets`/图片 `assetId` 的历史 v2、
canonical exact Image v2 与当前 v3；前两者缺失的 Worldbook/Character 元数据在当前内存和
capture snapshot 中显式归一为 `null`，保留 package/entry ownership 并强制重新下载、验签，
不得伪造成空图片或未安装。只有一次经用户确认且成功的当前 apply 才能以 exact Image 写出 v3；
只读 capture 不回写，未知未来版本失败关闭。

### 8.25 D-014a：角色级 Regex ownership

状态：**已确认**。

代码事实：

- JS-Slash-Runner 的角色级 `TavernRegex` 同时暴露本地 UUID `id` 和
  `script_name`，并通过整组读取/替换 API 更新当前角色 Regex；
- V1 已用严格 `scriptName` marker 表达
  `packageId + version + artifact hash prefix + entryId`；
- Regex 没有可供 controller 独占的 `extra` metadata，因此不能照搬世界书
  绑定关系词条。

采用双证据：ledger 对每个 controller-managed Regex 保存
`packageId + entryId + regexId`；controller 只在当前角色 Regex 列表中恰好
一个对象同时满足以下条件时授予该 Regex 的修改/删除权限：

1. `id` 等于 ledger 中的 `regexId`；
2. `script_name` 可按 V1 严格 marker 解码，且其 package/version/artifact/
   entry identity 与 ledger 的 exact release 和 `entryId` 一致。

同一稳定 `packageId + entryId` 跨升级保留 `regexId`，新 entry 才创建新的
小写 UUIDv4。只有 ID 或只有 marker 命中、任一字段损坏、重复或相互矛盾时都
视为 ownership drift，apply 在首次写入前整体阻断；controller 不自动认领、
改名或删除。Regex 正文、开关和其它设置仍来自当前 Tavern snapshot，不复制
进 ledger；内容被用户修改不移除 ownership。普通 apply 必须以 `preserve-current` 保留这份正文；
只有新 preview 中由用户明确选择的 `restore-signed` 才可在 artifact 验签后覆盖受控正文。

### 8.26 D-014b：ledger 的 entry inventory

状态：**已确认**。

现有 ReleaseDocument 已为每个 PackageRelease 提供稳定 `entryId`、entry type、
`worldbookOrder` 与 `regexOrder`。角色卡主世界书条目来自 CardManifest /
SourceBinding，并不由 controller 拥有；每次 apply 都必须重新精确定位。

在 D-013a 每个 `packages[]` 元素中增加最小 `entries[]`：

```text
entries in worldbookOrder followed by regexOrder:
  Worldbook: {
    entryId, kind: "worldbook", displayName,
    images: [{ url, theme, tags, comment? }]
  }
  Character: {
    entryId, kind: "character", displayName,
    images: [{ url, theme, tags, comment? }]
  }
  Regex: { entryId, kind: "regex", regexId }
```

已登记 Regex 用 ledger 内唯一 `regexId` 与实际 UUID 认领；普通可读名称可替代历史 marker。名称若仍是可解析 marker 却与 ledger 的 package/entry/version/artifact 身份矛盾，继续拒绝，不猜测改绑。没有 ledger 的历史导入仍依赖完整 marker。Workshop 保留快照已有的 Regex managed 身份，与 Worldbook 复用同一账本交叉核对；字段缺失的旧内存投影继续使用历史 marker 路径。`preserve-current` 保留名称和正文，`restore-signed` 才恢复签名内容与规范 marker。所有写入层都按 UUID 唯一定位，并继续核对捕获到的名称、正文和完整原始数组以防并发覆盖。

该数组精确登记最后成功方案应存在的完整受控 entry 集合；即使 Registry cache
丢失，也能发现世界书/Regex 条目缺失、重复或多余。数组顺序复用
ReleaseDocument 的两组规范顺序，不增加第二个 order 字段。

Worldbook/Character 的 exact Image 只服务已安装公共图片索引；Tavern writer 不消费它们，
也不把图片安装成 CSS 资源。inventory 仍不保存
enabled/defaultEnabled、正文、正文 hash、marker 文本、
Tavern 世界书数字 UID、source index/name 或主世界书 CardComponent 投影。
前几项属于当前 Tavern actual 或固定 ReleaseDocument，主世界书条目又不授予
ownership；把它们复制进 ledger 会制造竞争事实源。`packageType` 也由
`packageId` namespace 推导，不重复保存。

#### 8.26.1 D-014c：apply 正文来源与物化权限

状态：**已确认**。

跨 iframe apply plan 的 package entry 使用唯一、body-free 的 intent：

```text
{ entryId, kind, enabled, body: { mode: "preserve-current" | "restore-signed" } }
```

plan 不携带 Worldbook/Regex 正文、展示名称、图片、marker 文本、Worldbook UID 或物理 Regex ID，
也不保留与 `packages[].entries[]` 平行的正文数组。Workshop Worker 只拥有用户审阅后的 release、
entry 开关和正文意图：同一 installed release 默认及开关调整保持 `preserve-current`；用户显式恢复
对应 entry 时改为 `restore-signed`；首次安装、升级和降级全部使用 `restore-signed`。

Scripts Controller 是正文物化的唯一 owner：

- `preserve-current` 必须精确匹配 capture 中同一 package/release 的完整 ledger inventory，并从
  prepare capture 与 apply fresh preflight 的受控 Tavern 实体取得正文；Worldbook 保留稳定 UID，
  Regex 保留 ledger/capture 中唯一的物理 ID，只用 enabled mutation 改开关并保留宿主未知字段；
- `restore-signed` 必须有 exact transfer，并由 verifier 完成 ReleaseDocument hash、签名、ZIP/file/
  resource closure、entry count/order/id/kind 验证；正文与展示元数据只取 verifier 返回的 typed
  signed material。升级/降级可按稳定 `packageId + entryId` 复用既有 UID/Regex ID，新 entry 才采用
  signed identity；
- 一个 package 只要有任一 `restore-signed` entry 就必须传一份 artifact。全部 preserve 时可以零
  artifact；若当前 ledger 缺少可复用的 signed 展示元数据，也允许传 exact artifact 仅补足可信
  metadata，不能借此覆盖 preserve entry 正文。重复或 foreign transfer 一律失败关闭。

prepare 保存 verified Registry validity、materialized source/target、统一 readback scope 和覆盖目标的域分离
`planHash`。apply 在第一笔写入前重新检查 `[createdAt, expiresAt)`，再要求 fresh persistent capture 的
规范化结果与 prepared source 完全相等；它不重新物化 target 或重新分配身份。最终 readback 使用同一
规范化函数与完整 prepared target 做 canonical equality。这样 zero-artifact 只证明“保持 Controller 当前捕获正文”，
artifact 路径只证明“恢复已签名正文”，iframe 的 raw object 在两条路径上都不具备写入权限。

### 8.27 D-015a：跨 iframe 的本地 LocalSnapshot 内容边界

状态：**已确认**。

这里的边界不能只由“本地私有数据零网络”推导：从 controller 通过精确
`source/origin` 的 `postMessage` 把数据交给 Workshop iframe 不产生 HTTP
请求，但确实把数据交给了 Workshop origin 中运行的代码。

V1 的既有 Worker 需要在浏览器本地持有真实内容，才能完成 Zod 解码、hash、
CardManifest/SourceBinding 精确匹配、已安装 release 识别、内容检查、冲突
检查和统一 diff。D-002 又已经确认 controller 不复制这些 Workshop 职责。
因此必须明确 V2 是否继续采用 V1 的本地内容信任边界。

采用 V1 所需的有界版本化 `LocalSnapshot` 投影。controller 从 Tavern 原始
对象生成当前 schema 的规范投影，只包含识别、内容 diff 与冲突检查所需的
Worldbook/Regex/Card 字段、当前开关及归一化安装身份；通过受约束协议交给
iframe，并由 Workshop Worker 只在当前消费者 modal session 内存中处理。
不得进入 HTTP、持久存储、日志、错误上报或遥测。

每次 capture 同时按实际成功采集的 facet 生成 capability coverage：主世界书、
受控额外世界书、角色/全局/预设 Regex 与实际 Regex 执行门禁分别记录，不用固定
`partial` 代替证据。全局/预设 Regex 只传递冲突检查需要的有界投影。
准入依赖现有 owner bridge 的实际能力和操作数据，不再探测酒馆助手安装目录、
扩展类型或运行时版本字符串。为保留独立发布的历史快照契约，writer 继续发送
`runtime: null`、`extensions: []` 及对应的 false coverage；reader 接受旧值但不据此
产生准入诊断或覆盖范围告警。Workshop reader 必须先于 Scripts writer 发布。
Regex 条目同时保留原始开关与结合扩展总开关、角色授权、
真实当前 API/preset 授权得到的实际执行状态；门禁读取失败时
`environment.regexExecution = null` 且 `coverage.regexExecution = false`，所有相关
`effectiveEnabled` 保持未知，不产生“已关闭”或“未授权”的确定性诊断。未知门禁不得默认授权。某个可选 host
能力缺失或读取失败只把对应 facet 标为未覆盖，不抹掉其它已验证结果；只有
全部规定 facet 成功采集时才可声明覆盖完整。

CardManifest 的原始 `contentHash` 保留为 source JSON 的完整身份与构建证据；
Tavern 内容匹配使用单独的 `tavernObservableHash`。该 hash 由 source projector
和 Tavern projector 各自生成同一版本的显式可观测语义投影后计算，不从
Tavern DTO 反向拼装 V1 JSON；locator、名称、开关及 Tavern API 不可观测字段
均不参与内容身份。固定的历史 Registry generation 若缺少该 additive 字段，
条目保持已定位但内容身份为 `unverified`，并以 Registry 元数据缺失诊断提示；
不得将其判为 `modified`，也不得为兼容旧 generation 恢复 V1 反向拼装。

角色 locator、`characterId`、原始关系/ledger Envelope、`snapshotHash`、
无关 Tavern 字段和 Tavern API/capability 仍留在 controller。精确字段表与
hard cap 从 V1 codec 和完整快照覆盖范围推导，不再另造一套业务模型。

这与 V1 用户在 Workshop 页面本地选择角色卡文件的信任边界一致。沿用 V1
provider 生命周期：离开消费者路由、刷新、关闭 modal 或 `pagehide` 会终止
Worker 并清除 `LocalSnapshot`、`actual`、`proposed` 和未提交计划；
authoring、review 与 admin 不获得这些数据。返回配置页必须重新 capture 和
preview，不从 controller session 复活旧方案。

已拒绝只传状态摘要或 controller 计算好的 diff，因为这会要求 controller
复制 V1 的识别、内容检查和差异逻辑。也拒绝传递完整原始 Tavern 对象，因为
它会暴露 Workshop 功能不需要的本地字段。

### 8.28 D-016a：CardManifest 构建生成的互斥组件

状态：**已实现；目标 Tavern 运行验收待完成**。

每个受支持 core 的 CardManifest 从八条 legacy 随机人物 Regex 构建两个普通
CardComponent：原版实现与 Workshop 实现。两者继承相同 `coreVersion`、使用相同
core 依赖并双向冲突。包含 Character 的 MOD/DLC 是否依赖 Workshop inject
component，由发布者手动声明；resolver 只处理已声明的依赖和冲突，不扫描 package
内容生成隐式关系，也不提供自动切换建议。

两套组件对应同八条稳定角色 Regex，不能同时存在。controller 切换组件时保留
配置助手管理的 `disabled`，绑定精确 snapshot，并在写入后回读；混合、缺失、重复
或漂移在首次写入前阻断整案。选择原版组件即恢复原版实现，不增加字段级 override、
独立恢复状态或 package ledger ownership。详细规则以
[`workshop-daoyuan-card-integration.md`](./workshop-daoyuan-card-integration.md)
为准。

实现只接受共享 `WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT` 锁定的 v5.2/v5.3、两个
component ID 与八对 source/generated entry。CardManifest catalog、LocalSnapshot binder
和 session plan decoder 分层验证同一闭包；第九项、替代 entryId、错误 owner 或额外
build-generated relation 均失败关闭。mixed/custom 只有在八个 locator 唯一且内容、开关
可观测时，以仍精确匹配 Legacy/Workshop reviewed content 的成员数量推断唯一 carrier；票数
较多者胜出，平票保守归于 Legacy。用户显式选择相反 peer 时生成非空 source/target carrier
的完整八成员 replacement；缺失、重复和不可观测状态不可应用，旧 nullable source plan 在
session codec 边界失败关闭。

### 8.29 D-017a：公共 entry snapshot 与 term-widget overlay

状态：**已实现**。

Controller 的显式安装函数创建并冻结唯一的 `window.__DaoyuanWorkshopRuntime__`，将 Host 生命周期、
content runtime 与唯一冻结的 `.api` facade 收拢到同一个内部 singleton；Host 只挂载该内部 Runtime。
Bootstrap 必须通过 JS-Slash-Runner 的
`initializeGlobal('DaoyuanWorkshopAPI', runtime.api)` 成为公开名称的唯一写入者，并在注册 bridge
前拒绝缺失 publisher 或外部名称碰撞。两个旧全局 `window.workshop` 与
`window.DaoYuanWorkshop` 不保留。`.api` 精确暴露 `open()`、异步 `getEntry()` 与异步
`getImages()`；公开 `open()` 与内部 Runtime 使用同一个无 `this` 依赖的 host capability，第三方调用
与 `/dymod`、已有「道渊工坊」button event 进入同一 modal/session 状态机，公共 API 不暴露
`close()`、`uninstall()`、bridge、characters 或 entry subscription。bootstrap 只在该 API identity
首次成功 publication 后发出一次既有
无 payload internal entry-state invalidation；重复 same-value publish 和失败 publication 均不发出，
从而在不增加公共协议的前提下唤醒已经先安装的 term source。

内部 lifecycle ABI 与 controller 升级准入遵循 D-009b，不增加第四个公开方法。public API 名称存在
只证明有可发现的对象，不能证明其属于当前 release：旧启用脚本与父页面 retained singleton 可以跨
bootstrap 存活；pending disposal 期间名称仍可见，但两个读取方法已拒绝 `WORKSHOP_API_STALE`。

第三方先用 JS-Slash-Runner 的 `waitGlobalInitialized('DaoyuanWorkshopAPI')` 发现公开入口，再调用
`getEntry()` / `getImages()` 等待 Host 当前角色代的内容刷新。发现就绪与数据就绪是两层协议；不增加
固定延迟、第三方轮询、公开状态事件或第二个 ready facade。等待期间若角色代被取代，调用继续跟随最新
代，过期扫描不会发布或返回。两个方法共享一个 current attempt 和同一份冻结 content snapshot；每代只
调用一次 `readWorkshopTavernRuntimeEntities()`，公共读取不扫描 Ledger / Worldbook / Registry、不发
网络请求，也不 clone 或重建 index。完整输入与 origin 未变化时复用 content projection；仅图片变化时
entry metadata snapshot 与其不透明 `revision` 保持不变。

`getEntry()` 返回 shipped v1 Envelope，当前 writer/reader 均支持 v1，并包含
`revision + workshopOrigin + entries`。每个 enabled
Workshop managed Character / Worldbook 只投影
`packageId + packageDisplayName + version + entryId + kind + displayName + primaryKeys`；
`packageDisplayName` 来自同一受信 Ledger package 保存的签名 mod / DLC 作品名。当前角色关联、
binding、ledger 与 Worldbook/Character 物理 inventory 必须完整闭合。人物／图片读取不读取或要求 Regex 库存完整；Regex 缺失、改名或读取失败不否定这些独立验证的内容。完整 capture/apply 仍验证全部库存。`primaryKeys` 只来自当前受控物理 entry 的主
keys。Regex、控制词条、普通 Worldbook、disabled/unmanaged entry、secondary keys、正文、图片字节、
ReleaseDocument、Registry locator、mutation 和 session 信息均不公开。
组件选择偏好独立于上述内容库存：损坏、未知版本或与 ledger revision／planHash 不一致的
selection 仍阻断安装写入，但不阻断通过归属和库存校验的人物／图片读取。仅 v1 的非身份 hash 损坏按 schema-evolution 中的持久边界恢复规则处理，不将合法组件身份判为损坏。读取不修复、
删除或重写 selection；归属歧义、账本损坏和实际库存不闭合仍拒绝内容发布。
合法空集合成功返回 `entries: []`；非法 entry 状态与宿主读取失败分别拒绝
`WORKSHOP_ENTRIES_INVALID`、`WORKSHOP_ENTRIES_READ_FAILED`。

公共图片索引从同一 verified scan 读取所有 enabled Worldbook/Character：普通 Worldbook 映射为
`sect`，Character 映射为 `character`，exact Image 原样注册；同名跨类型冲突只让图片投影失败关闭，
不抹掉已经校验通过的 exact entry index。没有图片的 enabled entry 仍可由 `getEntry()` 返回，而
`getImages()` 可拒绝 `WORKSHOP_IMAGES_EMPTY`。其它图片失败为 `WORKSHOP_IMAGES_INVALID` 或
`WORKSHOP_IMAGES_READ_FAILED`；旧 facade 上的两个 async 方法都拒绝 `WORKSHOP_API_STALE`。公开错误只
承诺稳定 `code`，内部阶段、标识和原始异常仍由现有诊断 owner 持有。随机候选独立筛选 Character，
普通 Worldbook 即使有图片也不会进入 rand。Image URL 在写入 ledger 前必须与签名 ReleaseDocument、
manifest Blob 精确绑定，相同 release 只有在既有 ledger 元数据完整一致时才可免传 artifact。

Host 一旦收到真正进入 `mutating` 的 apply 状态就 supersede 写入前的 content attempt。成功与进入
mutating 后的任意失败（包括 partial apply）都执行 fresh authoritative scan；preflight 或确认零写入且
从未 mutating 的失败不额外刷新。这样 entry、图片与随机候选只会在同一 fresh materialization 后共同
更新，不把写入前缓存当作失败 fallback。mutation 中的 chat changes 只合并到一个
`contentRefreshPending` boolean：terminal 前变化由 mandatory terminal scan 覆盖；terminal 后、该 scan
在途时的新变化 supersede 它；terminal ACK 或 deferred bridge activation 最终只启动一次最新状态 scan，
不按事件数量排队或重复读取。

同 bundle 的 term-widget 仍先安装静态 Wiki TermIndex，再用共享 codec 从 `unknown` 解码
`getEntry()`，并独立验证 `workshopOrigin` 是否符合既有 first-party / local origin policy。验证通过后，
term source 使用同一 protocol leaf 的 canonical builders 从 origin 与 exact identity 派生 release / entry
embed URL，再交给既有 sanitizer 与 sealed allowlist。Host 仅在 entry 终态键变化时发出不携带数据的
Scripts-internal event；它不是公共 subscription。accepted `revision` 变化时，Widget 把 Workshop records
作为 overlay 合并进现有 Wiki records，只编译一个 matcher，并由原 streaming controller 和
MutationObserver 完成一次 reconciliation。相同 revision 不重建 matcher、不注册 records、也不扫描
DOM；缺 API、非法 envelope、origin 拒绝、读取失败、stale 或 uninstall 都原子清掉 Workshop records 并
回到 Wiki-only，迟到 Promise 由 request epoch 丢弃。

合法 `entries: []` 仍推进 source 记录的 API identity / revision，但不产生空 overlay。当前已经是
Wiki-only 时，runtime 在 registry replacement、matcher compilation、popover cleanup 和 page reconcile
之前返回；从非空 Workshop overlay 变为空时才执行一次必要 removal。entry codec 的浏览器闭包只通过
`workshop-dymod/identity-contracts` 读取 package / stable version / entry / package 与 entry display-name
identity，并通过
`images/limits` 读取文本长度常量；不导入宽 `workshop-dymod/contracts`、`semver` 或 artifact verifier。

Workshop record 的 literal terms 是 `displayName` 加 trim、去空并按首次出现去重的 `primaryKeys`，ID 为
`workshop:${packageId}:${version}:${entryId}`；Character 复用 `character` 大类，Worldbook 复用 `lore`
大类，`priority: 0` 让当前安装的 Workshop record 成为同名 primary，同时保留 Wiki alternative。共享
popover 在缺少简介、细类和缩略图时把 `packageDisplayName` 显示为右对齐的 `——「作品名」` 来源署名，
并保留 `Workshop · 角色` / `Workshop · 世界书` 来源 badge；普通 Wiki summary 保持原样。它仍复用同一
焦点、Escape、主题与 modal action，不复制第二套 Widget、popover、CSS、modal renderer 或状态机。
term source 派生的 `embedHref` 固定为
`/workshop/embed/packages/:packageId/releases/:version/entries/:entryId`；exact page 继续从固定 Registry
snapshot 验证签名 ReleaseDocument，并使用共享 Frame / Media / EmbedModalBridge 与文本 fallback。
若临时 access policy 因 iframe 分区没有有效 session 而改写该 URL，目标是同一 embed route group 的
门禁 surface：它复用 `EmbedModalBridge` 完成 ready/route-change，按 unauthenticated、denied、
provider unavailable 分别提供登录、切换账户或同 URL 重试，并由 Workshop BrowserAuth facade 与
session refresh bridge 在认证成功后恢复原 URL；普通页面门禁、授权判定、cookie 与 modal protocol 不变。
`randLegacy()` 以 `coreVersion + chatId + lastMessageId + 候选快照` 确定八项唯一
tuple；generated EJS 已通过本地执行 fixture，真实 SillyTavern Prompt Inspector 回读仍是
Scripts 发布前证据。
