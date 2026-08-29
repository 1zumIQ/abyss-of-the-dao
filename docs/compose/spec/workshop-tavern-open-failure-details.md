---
feature: workshop-tavern-open-failure-details
status: in-progress
updated: 2026-08-30
branch: preview-cf
commits:
---

# Workshop Tavern Open Failure Details

## Report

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

- [ ] T1: 固化失败恢复行为回归 — acceptance: timeout、iframe event、Error cause、connecting/reload 与成功态测试先证明现有恢复卡缺少错误详情和网络诊断，并约束既有 Console、cleanup、focus 与按钮行为不回退 (covers: S3, S4, S5)
- [ ] T2: 收敛 Scripts embed 诊断所有权 — acceptance: Wiki fallback 与 Workshop Host 通过一个 Scripts embed 公开叶复用相同 copy、DOM、URL、安全属性和样式，Workshop 仅在最终失败时惰性物化且不重复创建 (covers: S2, S4, S5; depends: T1)
- [ ] T3: 投影完整可读打开错误 — acceptance: 最终 `failConnection` 显示稳定错误码、已有失败阶段及 never-throw 的完整 Error/message/cause 或安全 primitive/Event 内容，同时保留首次终态去重、原始 Console 参数和全部会话语义 (covers: S3, S4, S5; depends: T1)
- [ ] T4: 完成验证与独立复核 — acceptance: S4 的聚焦、静态、边界、资产和构建检查都有新鲜结果，独立 reviewer 对规格符合性、正确性/隐私/回归和代码库一致性均无 critical finding (covers: S2, S3, S4, S5; depends: T2, T3)
