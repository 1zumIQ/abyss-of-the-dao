---
feature: workshop-consented-error-reporting
status: in-progress
updated: 2026-09-30
branch: codex/workshop-consented-sentry
commits: 1a435f7dd7abef17f6652d0746d396ab5c0c1311..e42883ad08d1f0930a8cba5b6ec886840e414a22
---

# Workshop 用户可控错误报告

## Report

**What was built** — 工坊设置新增面向用户的「错误报告」开关，默认关闭。用户开启后，Workshop 浏览器和当前酒馆连接才会尝试发送原始异常名称、文字、堆栈和原因链；设置明确告知这些文字可能包含角色、世界书或正则规则内容。偏好按当前浏览器存储上下文保存，读写失败时停止上报。浏览器与酒馆脚本都在最终发送边界复核同意状态，并过滤 SDK 内部事件、附件及无关元数据；本地控制台和复制诊断仍可使用。

酒馆脚本在原始异常所在的宿主环境直接报告，复用既有故障入口，并以独立、带当前连接身份的同意消息控制上报；已发布业务协议保持原样。可选 SDK 作为独立资源纳入 Script Release Manifest v6 的发布校验。最终核对现在把快照读取失败、会话失效、目标缺失或状态不一致区分为固定的本地类别，保留既有 `partial-apply` 恢复语义。代码交付没有启用生产上报；启用前还须核实 Sentry 的保存期限和处理地点、更新公开声明及法律版本，并完成单独授权的配置、部署和脚本发布。

上报测试进一步收敛为真实 SDK 和内存 transport：Tavern reporter 与 host 共用 33 行夹具，删除了手写 `Scope`、捕获和过滤替身。测试通过最终事件、可选模块请求和平台异常回调证明原因链、隐私过滤、普通附件清除、同意撤销、SDK 故障与控制器替换；Workshop 验证真实全局错误及未处理的 Promise 拒绝。测试与夹具相对首轮交付净减少 46 行，生产代码与契约没有改动。

**Verification** — 2026-09-30 测试收敛：`pnpm check` 57/57 通过，包含 Scripts 71 个文件 / 987 项测试、Workshop 614 个文件 / 5317 项测试；两 app typecheck、lint 和模块边界通过。修订后的 Reporter/Host 定向 65/65 通过，提交检查 `pnpm check:affected` 57/57 通过，`git diff --check` 通过。独立审查及修订复核确认既有覆盖保留、异步与隔离可靠、夹具复用和新增复杂度合理。

2026-09-29 功能交付：Controller/Host 定向 172/172、Scripts 构建、`pnpm build:cloudflare` 和 `pnpm build:vercel` 各 5/5 通过。使用本地假 DSN 和临时启用标志，在桌面 1280×800、手机 390×844 验证了匿名用户设置、默认关闭、开启/关闭及隐私文案，未见横向溢出或前端异常。测试收敛没有改动生产代码，因此未重复这些构建和浏览器检查。

**Journey log**

- 已发布的 Tavern 业务消息只传安全摘要；独立同意消息让旧页面与旧脚本继续按原协议运行，原始异常留在宿主环境发送。
- Sentry 的 SDK 内部事件可能绕过 `beforeSend`，附件也可能由 hint 加入；因此两端都在 transport 处再做一次发送门控。
- 最终读回目标消失或重复会在常规比对前抛错；复用唯一定位检查后，这类故障也能得到受控类别而不暴露目标内容。
- 收敛测试时须保留可选 SDK 懒加载与普通错误清除附件后仍送达的证据；真实 SDK、内存 transport 和现有动态导入等待工具能直接证明这些边界。

## [S1] Problem

Workshop 的错误详情和 Sentry 目前只包含安全分类。Tavern 的原始异常留在宿主控制台，
`apply-final-verification / snapshot / unexpected-error` 等报告无法区分最终读取、目标不一致和
会话中断。浏览器 Sentry 还同时受部署时开关控制；诊断编号是本地生成的，不能证明报告已经送达。
用户需要在工坊设置中自行选择是否把详细错误发送给道渊，并能在关闭时继续使用本地诊断。

## [S2] Design

### [S2.1] 用户选择与文案

- 在现有「设置」对话框中增加「错误报告」分区，复用 `AccountSettingsDialog.sections`，
  对登录和未登录用户均可见。使用有标签和描述的开关；文案面向用户，说明开启后会自动尝试发送
  错误的名称、文字、堆栈及原因链，可能包含酒馆角色、世界书或 Regex 内容；关闭后不再发送新的报告。
- 默认关闭。选择按当前 Workshop 浏览器存储上下文保存在一个新 key 的 Envelope v1 中，
  从 `unknown` 经 Zod 解码；缺失、损坏、未知未来版本或存储不可用一律视为关闭。
  写入并回读成功后才更新可见状态；失败时保持关闭并给出用户可理解的提示。
- 部署未启用浏览器错误报告或未提供有效 DSN 时，开关明确显示当前不可用，不能让用户误以为已发送。
  开关控制该浏览器上下文中的 Workshop 页面和嵌入页错误；服务器和后台任务的运维监控
  不受个人设置影响。不同站点或隔离的第三方浏览器存储上下文不承诺同步选择。

### [S2.2] Workshop 浏览器发送

- 部署级公开启用开关和有效 DSN 仍是必要条件；满足后由用户选择决定是否发送。
  初次关闭时不初始化 Sentry SDK；开启后才动态初始化。关闭后即使 SDK 已加载，
  `beforeSend` 清除附件并过滤事件，最终 transport 只接受该过滤器标记的单个错误事件，
  且发送前同步重新读取选择；SDK 自身跳过 `beforeSend` 的内部事件和附件不能绕过此门。
  报告失败不得改变业务结果或设置状态。
- 已同意的浏览器事件保留原始 `Error` 名称、message、stack 和由 SDK 支持的 Error cause 链，
  以便 Sentry 显示真正的异常。SDK 不另附加用户身份、请求/响应、Cookie、headers、面包屑、附件、
  Session Replay、性能追踪、任意 Error 自有属性或浏览器页面内容；异常文字本身可能包含这些
  信息，设置须据实告知。未同意时远程事件为零，
  本地 Console 与复制诊断继续可用。
- 本地诊断编号继续作为反馈关联值，不宣称它是送达回执；Tavern `actionId` 继续用于
  宿主与 Workshop 事件关联。现有可行动/预期业务失败分类不变。

### [S2.3] Tavern 原始异常

- Scripts 仍由已有 `reportWorkshopTavernFailure` 唯一捕获所有 24 类宿主故障；它继续原样输出
  Tavern 控制台。取得当前 Workshop iframe 的明确开启信号后，使用维护中的 Sentry Browser SDK
  在 Tavern realm 直接 capture 原始 `Error`，避免复制、重建或跨 realm 传输用户异常。
  Bootstrap 与 Controller 是独立 bundle；前者仅在同窗口当前 Controller 已安装且同意有效时
  委托其上报闭包，未安装时仍只记录本地日志，不新增公开 runtime ABI。
  原有 Workshop 安全摘要继续作为旧 Scripts 和宿主上报不可用时的回退；同一次应用故障在
  新宿主上可能产生一条原始异常事件和一条安全摘要事件，二者以现有 `actionId` 关联，
  不增加第二次宿主原始 capture 或业务重试。
- 开启信号使用独立的、Zod 解码的诊断控制 Envelope v1，经 `window.postMessage` 传递布尔值和
  当前连接的 `channelId/sessionNonce`。宿主只接受来自当前 iframe `contentWindow`、精确 Workshop
  origin、当前连接身份的消息；关闭、页面离开和连接失效立即撤销本页同意。旧页面和旧 Scripts
  忽略该独立消息；已发布 frame v1/host v6 业务协议、握手和错误 payload 保持不变。
- Scripts 的公开 DSN 由当前 channel 的显式构建输入注入，并与 Workshop 使用同一目的地；
  缺失或非法时只保留本地 Console。Scripts SDK 不启用自动全局捕获、用户数据、请求信息、
  附件、面包屑、Replay 或 tracing。SDK 是独立的可选 ESM 资产，仅在同意后加载；
  Scripts 的最终 transport 同样只发送经本地过滤器标记且当前连接同意仍有效的错误事件；
  Script Release Manifest writer 升至 v6，明确将该资产纳入发布和逐字节验证闭包，
  v1-v5 历史 reader 继续可用。异常不是 `Error` 时只报告固定类别，绝不遍历任意对象。
- 在 iframe 尚未建立并确认用户选择前，尤其是首次启动和 iframe 无法加载时，Tavern 没有
  可验证的同意，原始异常仅留在本地。这是默认关闭的必要边界，UI 不承诺每次故障都能送达。

### [S2.4] 失败分类与交付

- 把最终捕获失败、最终状态与目标不一致、会话失效区别为固定的本地异常类别；
  对不一致只记录发生差异的受控范围，不记录名称、正文、Regex、hash 或实际值。
  现有安全 failure code、stage/field/reason 和 `partial-apply` 恢复语义不因上报改变。
- Workshop 与 Scripts 是独立交付单元。新选择 key 是新 browser durable lineage，首版只写 v1，
  后续更改须保留可达的 v1 reader；诊断控制消息是独立的新 v1 lineage，旧业务消息字节不变。
  若将来扩展控制消息，先扩读侧再切 writer。新增的 Script Release Manifest v6 只写当前版本，
  保留已发布的 v1-v5 reader；更新原有隐私文档，明确仅用户主动开启后的原始异常允许进入遥测。
- 验证涵盖：默认关闭、开启/关闭与存储失败、跨标签页状态更新、全局未捕获错误和显式报告的
  最终发送门、Tavern 来源/身份拒绝、旧版本互通、原始 Error 与非 Error、Sentry 不可用、
  现有业务行为、模块边界及相关构建。部署模板要求启用远端上报前核对 Sentry 的保存期限与
  处理地点，并更新公开声明和法律版本；这与 DSN 配置、部署、CDN 发布一起留待明确上线授权。

### [S2.5] 上报测试收敛

- Tavern reporter 与 host 测试使用真实 Sentry Browser SDK 和一个本地内存 transport，
  复用小型测试夹具，不再重写 `Scope`、异常捕获或过滤流程。
- 以最终发出的事件验证原始异常、原因链、隐私过滤、同意撤销、独立 bundle 委托和旧 owner
  清理行为；SDK 故障只在其公开调用边界注入，不断言内部配置名或调用编排。
- Workshop 初始化测试实际触发浏览器全局异常，验证开启后的送达和关闭后的阻断；
  过滤器测试保留必要的安全边界，缩减重复完整预期对象。
- 不为测试增加生产 API、通用测试框架或新的运行时契约；保留全部现存行为与安全不变量。

### [S2.6] 清理无行为价值的测试断言

- 构建测试使用真实构建产物及 bundler 依赖图验证可选 SDK 的发布闭包，移除测试自己写入
  字符串再读回的断言、固定构建次数和内部构建配置编排。保留已发布 Manifest v1-v5
  字节兼容、缺失资产阻止发布、发布与读取使用同一资产等真实边界。
- 浏览器上报入口用真实 SDK 验证部署开关、用户选择、延迟加载、失败后重试和异常发送；
  不再分别以 mocked bootstrap 调用次数和 SDK 配置验证同一行为。
- 存储与设置测试验证重新读取选择、可见开关和失败状态；移除 JSON 字符串排版、完整文案
  和 listener mock 次数断言。隐私测试保留允许的异常数据与禁止的内容，缩减重复预期对象。
- 已发布 wire/storage 字节、安全分类、实际发送目的地与可访问性名称可以是固定夹具；
  每条保留的断言须对应可说明的行为回归，不以测试数量或删除行数作为验收标准。

## [S3] Out of Scope

- 不主动读取或附加完整角色卡、世界书、Regex、快照、安装计划、协议消息或任意错误对象属性；
  仅用户开启后发送异常自身的名称、文字、堆栈和 Error cause 链，且 UI 明示这些文字可能包含私有内容。
- 不新增账户级偏好、数据库、服务端同意查询、Sentry 项目管理、Source Map 发布或新的通用遥测框架。
- 不保证 iframe 尚未提供有效同意时可以上传 Tavern 的启动或连接失败；不据诊断编号承诺送达。
- 不执行 push、部署、Script CDN release、远端监控配置或生产数据写入。

## Tasks

- [ ] T9: 清理构建与发布测试 — acceptance: 真实产物证明 SDK 发布闭包，缺失资产与历史 Manifest 兼容保留，没有自写自验或内部构建次数断言 (covers: S2.6)
- [ ] T10: 合并浏览器上报入口验证 — acceptance: 真实 SDK 验证开关、加载撤销和重试，删除重复 bootstrap 替身及初始化编排断言 (covers: S2.6)
- [ ] T11: 清理存储、设置与隐私断言 — acceptance: 选择持久化、通知产生的状态、可见失败和隐私边界可观察，不依赖 JSON 排版、整段文案或内部状态名称 (covers: S2.6)
- [ ] T12: 验证并独立审查 — acceptance: 必要检查通过，审查逐项说明保留的行为与安全边界，且没有用新测试框架替换原有复杂度 (covers: S2.6; depends: T9, T10, T11)
