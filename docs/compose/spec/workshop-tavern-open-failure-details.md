---
feature: workshop-tavern-open-failure-details
status: delivered
updated: 2026-08-30
branch: preview-cf
commits: b4032a9a907eb4b7cdca21f81441dc18f032de09..1f1f07dde5eb4314cb7f9b944f19fdf81ae27651
---

# Workshop Tavern Open Failure Details

## Report

**What was built** — Workshop Tavern Host 的最终连接失败恢复卡现在直接展示稳定错误码、真实失败阶段与
完整可读错误内容。错误投影继续由现有 `failConnection` 终态 owner 驱动：结构化 runtime error 保留其
code，否则使用 `runtime-error`；Error 显示 name、完整 message 与 Error/primitive cause 链，Event 和
primitive 也有明确文本。投影不会显示 stack、枚举对象字段或序列化协议 payload，并对循环引用、不可读
cause 与 hostile object 保持 never-throw。原始异常仍只按现有语义写入 Console，连接 deadline、重试、
transport cleanup、关闭锁、mutation settlement、Envelope 与 iframe client 均未改变。

Wiki fallback 原有的服务状态 badge、出口 IP、双语 copy、DOM、安全属性与样式已收敛为 Scripts 内
`catalog.embed` 的精确公开叶，由 Term Widget 和 Workshop Host 共同复用。Workshop 仅在最终失败时惰性
创建远端诊断；重新加载时立即隐藏，再次失败复用同一 DOM，不预加载诊断，也没有增加第二套状态机、
跨 app import、依赖或兼容层。

**Verification** — 新增回归先在旧恢复卡上失败，再证明 timeout、iframe Event、Error/cause、显式
`cause: undefined`、循环与不可读 cause、connecting/reload、成功会话、Console 原参数、cleanup、focus、
按钮、诊断安全属性和单 DOM 复用。最终聚焦 Vitest 为 119/119，Scripts 全量单元测试为 52 文件、
562/562；Scripts typecheck、lint、`build:script`、3532 个 production source 模块边界、根 `pnpm check`
53/53 tasks、Cloudflare build 5/5 与 `git diff --check` 均通过。

浏览器验证覆盖 440x956 移动端和 1280x800 桌面端：错误详情、badge、IP 与动作全部可见，卡片没有横向
或内部滚动溢出；重新加载后详情和远端诊断隐藏，并回到“正在连接本地控制器”。独立 reviewer 首轮发现
显式 `undefined` cause 被当作“无 cause”的 Critical 缺口；补充先红后绿的 formatter 回归并修正属性存在
语义后，对冻结范围复核为 Spec compliance、Correctness、Codebase consistency 全部 Clean，无新增
Critical、Major 或 Minor finding。未 deploy、release、publish、push 或执行任何远端写入。

**Journey log**

1. 根因 owner 已持有稳定 code、operation 与原始 error；缺口只在恢复卡的安全可读投影，不需要改变
   Workshop/Tavern 协议或连接状态机。
2. Wiki 诊断与 Workshop Host 都属于 Scripts delivery unit，因此复用点落在现有 `catalog.embed` 叶，原
   Widget 实现直接移动并删除旧 owner，没有复制 URL、DOM 或 CSS。
3. 首轮移动端可视检查发现 recovery card 使用 content-box 导致 440px viewport 横向越界；在共享布局
   约束内加入 border-box 后，移动端与桌面端几何均重新验证通过。
4. 独立审查发现标准 `Error` 的显式 `cause: undefined` 应属于完整 primitive cause 链；窄层失败测试证明
   后，formatter 改为仅根据 cause 属性是否存在判断，复核关闭该 Critical。
5. Cloudflare build 产生的 20 个 Catalog diff 经逐项证明只有 `generatedAt` 时间戳噪声后被精确恢复；
   用户原有未跟踪空文件保持未跟踪且未进入提交。

## [S1] Problem

Tavern 宿主打开 Workshop 时，Scripts runtime 已在最终失败 owner 持有失败阶段、稳定的本地 runtime
错误码和原始异常，并会把原始值写入本地 Console；但恢复卡只显示“本地控制器连接失败，请重新加载”。
用户无法从页面判断是 iframe、连接超时、消息通道还是 Controller 初始化失败，也看不到可复制的完整
错误内容。相同宿主中的 Wiki 内容弹窗已经在加载失败时显示 DaoYuan 服务状态 badge 与当前出口 IP，
Workshop 恢复卡没有复用这套诊断，因此现场网络状态也不可见。

## [S2] Shared service and network diagnostics

`apps/scripts` 继续拥有 Tavern Host 与 Widget runtime。把现有 Wiki fallback 使用的 badge、ip-check、
中英文文案解析和安全属性收敛到 Scripts 内已有的 embed 叶模块，通过该模块的精确公开入口供 Term
Widget 与 Workshop Tavern Host 共同消费；不把 Scripts runtime 上提到跨交付单元 package，也不复制
URL、DOM 构造、样式或请求生命周期。

Workshop 只在一次打开尝试进入最终失败恢复态时物化服务与网络诊断，显示与 Wiki fallback 相同的
`https://status.daoyuan.mayuworld.com/badge?theme=light` sandboxed iframe 和
`https://check-ip.mayuworld.com` 图片、相同标签、尺寸、referrer policy 与无脚本 sandbox。连接中、
握手成功、显式关闭、热重载等待和 mutation settlement 不显示也不预加载这些远端诊断。重新加载新会话
时先隐藏旧诊断；若再次失败则复用同一 DOM，不创建重复节点或第二套状态机。

## [S3] Complete readable failure presentation

Scripts 的现有 `failConnection(state, session, operation, error)` 仍是唯一最终连接失败 transition；
它在现有“报告一次、释放 transport、进入安全恢复”顺序内，额外生成一个纯本地、只用于 UI 的失败
presentation。不得修改 Tavern Envelope、公开 `DaoyuanWorkshopAPI`、Workshop iframe client 状态、
连接 deadline、重试、关闭锁或 mutation latch。

失败恢复卡保留现有摘要与“重新加载 / 关闭”动作，并新增三个有明确可访问标签、可换行和可选择复制的
字段：

- 错误码：优先显示 `WorkshopTavernRuntimeError.code`；没有该本地结构化码时显示稳定 fallback
  `runtime-error`。
- 失败阶段：显示最终 owner 已有的 `WorkshopTavernFailureOperation`，不从 message 猜测阶段。
- 错误内容：`Error` 显示 name 与未经截断的完整 message，并按顺序显示 Error/primitive cause 链；
  `Event` 显示事件类型；string、number、boolean、bigint、symbol、null 与 undefined 显示其完整文本。

错误内容不显示 JavaScript stack，不枚举任意对象字段，不 stringify 协议对象，也不把 `MessageEvent`、
角色、安装、artifact 或 Tavern 消息内容投影到 UI。无法安全读取的非 Error 对象只显示其类型标签。
cause 遍历必须识别循环引用并以明确标记终止，presentation 自身必须 never-throw；诊断 UI 不能替代
已经处理完成的原始失败，也不能改变现有 Console 原始参数与同一 session 首次终态去重语义。

## [S4] Verification and delivery boundary

先用 Scripts Host 的公开可见行为写回归：连接 timeout 必须显示 `connection-timeout`、阶段、完整错误
message、Wiki badge 与 ip-check；原始 iframe error 和带 cause 的 Error 必须显示安全完整内容；连接中、
成功会话与重新加载中的恢复态不得显示或预加载网络诊断。现有 Console 原始参数、iframe cleanup、按钮、
focus、dismissibility 与 handshake 行为必须继续通过。

验证依次覆盖聚焦 Vitest、Scripts workspace typecheck/lint、模块边界、Scripts 资产构建与必要的根级
检查/Cloudflare build。完成新鲜验证后，由独立 reviewer 分别检查规格符合性、正确性/隐私/回归与
代码库一致性。全程不执行 deploy、release、publish、push 或任何远端写入。

## [S5] Out of Scope

- 不定位截图所对应某次真实 Preview/Tavern 失败的 provider 或网络根因，不改变自动重试和 5 秒 deadline。
- 不在成功 Workshop 页面、普通 Wiki 页面或独立 Check IP app 增加第二份诊断 UI。
- 不引入通用日志/序列化框架、remote telemetry、错误上报服务、依赖或跨 app 源码导入。
- 不显示 stack、协议 payload、任意对象字段或其它可能携带角色、安装和 artifact 数据的原始内容。
- 不部署或发布 Scripts CDN 资产；真实 TauriTavern 与已部署 Preview 验收仍是本地代码交付之外的边界。

## Tasks

- [x] T1: 固化失败恢复行为回归 — acceptance: timeout、iframe event、Error cause、connecting/reload 与成功态测试先证明现有恢复卡缺少错误详情和网络诊断，并约束既有 Console、cleanup、focus 与按钮行为不回退 (covers: S3, S4, S5)
- [x] T2: 收敛 Scripts embed 诊断所有权 — acceptance: Wiki fallback 与 Workshop Host 通过一个 Scripts embed 公开叶复用相同 copy、DOM、URL、安全属性和样式，Workshop 仅在最终失败时惰性物化且不重复创建 (covers: S2, S4, S5; depends: T1)
- [x] T3: 投影完整可读打开错误 — acceptance: 最终 `failConnection` 显示稳定错误码、已有失败阶段及 never-throw 的完整 Error/message/cause 或安全 primitive/Event 内容，同时保留首次终态去重、原始 Console 参数和全部会话语义 (covers: S3, S4, S5; depends: T1)
- [x] T4: 完成验证与独立复核 — acceptance: S4 的聚焦、静态、边界、资产和构建检查都有新鲜结果，独立 reviewer 对规格符合性、正确性/隐私/回归和代码库一致性均无 critical finding (covers: S2, S3, S4, S5; depends: T2, T3)
