---
feature: workshop-tavern-runtime-failure-diagnostics
status: delivered
updated: 2026-08-23
branch: dev-cf
commits:
  - 1b3817416
  - 7efb0c80c
---

# Workshop Tavern Runtime Failure Diagnostics

> 本规格记录 2026-08-23 交付时的默认隐私边界；后续用户主动开启错误报告的例外由
> [workshop-consented-error-reporting.md](./workshop-consented-error-reporting.md) 规定。

## Report

### Implementation

- Scripts bootstrap entrypoint now owns rejected bootstrap promises. Parent host connection failures use one
  cause-aware transition that reports the first terminal reason, then preserves the existing cleanup and safe UI
  recovery. Caught values and the payload-free iframe error event remain the direct Console argument; signal-only
  failures use `WorkshopTavernRuntimeError` with a stable local code.
- Workshop iframe bridge uses the same first-terminal-reason transition for deadline, window/port transport,
  decode, identity and sequencing failures. Protocol payloads and `MessageEvent` objects are never logged; the
  bridge constructs `WorkshopTavernClientRuntimeError` locally and keeps the existing coarse public state.
- Tavern action UI now reuses the Workshop Tavern Console entrypoint while retaining the existing actionable
  classification. Provider/Worker keep their broader Local Preview disposition owner, so remote capture policy and
  expected cancellation/stale/teardown silence remain unchanged.
- A reported bridge terminal failure now rejects remaining actions with a payload-free Tavern session-termination
  type. Picker and Provider preserve safe UI feedback but treat that propagated lifecycle result as UI-only, so the
  original bridge cause is reported exactly once. `apply-outcome-unknown` remains a distinct actionable and
  reportable error because its mutation result still requires operator attention.
- Expected pre-mutation Controller conflicts remain the existing silent `stale` domain outcome. After a trusted
  `session-invalidated`, delayed ready/origin/messageerror signals only release transferred ports and cannot replace
  the authoritative reason or produce a second diagnostic; trusted modal-state updates remain available.
- The Workshop diagnostic entry is registered as a narrow browser-safe module boundary instead of being exported
  through the broad client barrel, preserving the lazy configuration graph.

The Provider previously projected a propagated bridge teardown through the generic `check-engine-failed` fallback.
It now uses the existing `session-ended` lifecycle presentation. This is an intentional classification correction:
the UI remains safe and recoverable, while it no longer represents an already-reported connection termination as a
new engine failure or sends it to local/remote reporting.

### Verification evidence

- Red regressions: host connection deadline and iframe error, iframe bridge connection deadline and
  `messageerror`, and bootstrap rejection all failed before implementation because no intentional Console call was
  present. The strict Console guard also identified one configuration-page fake-timer test that exercised the new
  deadline behavior; it now declares that diagnostic explicitly.
- Targeted Scripts: 3 files, 59 tests passed.
- Targeted Workshop before reviewer fixes: 4 files, 77 tests passed; the indirect configuration page test also
  passed 13/13. The final bridge, picker, Provider policy, session and configuration regression set passed 84/84.
- Full Scripts unit suite: 46 files, 444 tests passed.
- Full Workshop unit suite: 498 files, 3834 tests passed. The final affected pre-commit run also passed Workshop
  workflow 8/8 and Cloudflare Worker 18/18.
- `@daoyuan/scripts` and `@daoyuan/workshop` workspace typechecks and full lints passed.
- Root module-boundary validation passed for 3434 production sources.
- Root `pnpm build:cloudflare` passed all 5 delivery tasks. No deploy, publish, remote write or push command ran.

### Independent review

- The initial review found three Major ownership defects: a propagated bridge teardown could be reported again by
  UI/Provider, an expected pre-mutation stale conflict was logged, and delayed window signals could replace an
  authoritative invalidation reason and emit a new diagnostic.
- Commit `7efb0c80c` resolved all three with one session-termination propagation contract and live-connection guards,
  without a compatibility layer or a second reporter. The same reviewer then rechecked the complete
  `492fa380b..7efb0c80c` range and returned Clean with no Critical, Major or Minor findings.
- Reviewer verification passed the real Scripts stale owner-boundary regression, Workshop bridge/picker/Provider
  policy regressions (33/33), and `git diff --check`; security/privacy review confirmed that raw values remain local
  to their final Console owner and no protocol payload or MessageEvent entered diagnostics.

## [S1] Problem

Workshop Tavern 运行链路跨越 Scripts bootstrap、Tavern parent host、跨 origin iframe、Workshop
bridge、Local Preview session/Worker，以及 capture、prepare、apply、cancel 和 post-apply refresh 动作。
现有 UI 能把多数失败安全投影为连接或动作反馈，Controller/Worker/UI 也已在部分最终 catch owner 输出
原始 thrown value；但连接 deadline、iframe `error`、MessagePort `messageerror`、协议解码或身份核对
失败等非 throw 信号直接调用 `failConnection()`，动作链的 owner/operation policy 又分散在 runtime、
bridge、Provider 和组件中。结果是相同的用户可见失败有时有 stack/cause、有时完全静默，且后续维护
很难判断哪一层应该报告、静默或只继续安全投影。

`workshop-publication-runtime-failure-diagnostics` 已在 publication owner 区分真实领域终态与 owner
boundary 外逃的 runtime failure；Tavern 连接链路需要采用同样的所有权原则，但它是浏览器本地诊断，
不得复用 publication 持久化 code，也不得把原始错误送进跨 realm protocol、Sentry、服务端日志或 UI。

## [S2] Runtime failure ownership and diagnostics

Scripts bootstrap、Tavern parent host 与 Workshop iframe bridge 各自在其能够确定失败终态、且不会再把
原始信息交给下游 owner 的位置报告。连接失败使用小而穷尽的本地 reason taxonomy，覆盖 bootstrap、
frame load、connection deadline、window/port transport、message decode、identity 和 state-machine
violation；不把所有情况压缩成一个模糊的 `controller-incompatible` Console 标签。现有公开协议和 UI
状态仍可保持粗粒度、安全且向后不变。

同一套 owner 规则覆盖连接后的动作链：Scripts Controller/adapter 在把 capture、prepare、apply、
readback、verification、character/content refresh 异常压缩成安全 host failure 之前报告原始值；
Workshop bridge、Provider/Worker 与动作 UI 只报告各自真正拥有且不会再交给信息更完整 owner 的失败。
Provider/Worker 已有的 Local Preview disposition owner 继续负责 session/Worker 异常与远程 capture policy；
Tavern bridge 和动作 UI 通过 Tavern 窄入口复用本地 raw Console 语义，避免为了表面统一绕过或复制
既有通用 failure classifier。
已有 actionable disposition 保持穷尽：host/input/verification/write/integrity、未知 transport/runtime
失败进入 Console；busy、cancelled、stale、session-invalid、ownership ambiguity、replay、superseded、
teardown 和 cleanup 等预期业务/生命周期结果保持静默。不得因为统一实现而把安全 domain outcome 变成
Console 噪音或重复报告。

真实 `catch` 路径必须把捕获到的原始 thrown value 作为 `console.error` 的独立参数传给现有
never-throw reporter，不 stringify、不 clone、不用包装后的 message 替代。payload-free 的 iframe
基础设施 event 可以保留原始 event；MessageEvent、协议内容和其它可能携带角色/安装数据的信号不得
直接输出，而是在最终 owner 处创建带稳定本地 reason code 的 `Error`。没有原始异常或安全 event 的
deadline 同样创建本地 Error，使 Console 获得产生位置的 stack。该 Error 不进入 wire contract 或
远程 observability。

最终连接失败由一个 cause-aware transition 统一完成“报告一次、释放 transport、更新安全 UI”三个
动作，避免每个 listener 先零散报告再调用无原因的 `failConnection()`。每个 delivery unit 使用一个
明确的 Tavern 本地诊断入口和 operation union，连接与动作 owner 复用相同的 raw-value、never-throw、
同对象去重语义，而不是组件或 listener 各自拼接 `console.error`。同一 active session/connection 只报告
第一个终态原因；已失效 session 的迟到事件、正常关闭、页面卸载、显式重新加载、热重载接管、用户取消
和 mutation settlement 的预期 cleanup 保持静默。已经由独立最终 owner 报告、且只是继续传播的
rethrow 不重复输出。

## [S3] Bootstrap and cross-realm boundaries

Scripts bootstrap entrypoint 必须显式拥有 rejected bootstrap promise，确保 parent/controller 模块加载、
可访问 parent 查找和 controller ready deadline 的原始异常进入 Tavern Console，而不是依赖 WebView
是否展示 unhandled rejection。现有 inline module microtask fallback 保留，避免改变宿主 WebView 的加载
兼容行为；真正的 bootstrap rejection 仍由 entrypoint 最终报告。

Scripts 与 Workshop 继续是独立 delivery unit，各自复用本应用现有 Console reporter，不跨 app 导入
源码。此次不新增或修改 Workshop Tavern Envelope，不把 reason、event、stack、cause、URL、消息内容
或角色数据发送给另一 realm。UI 继续只消费既有 `connecting / ready / failed / invalidated` 与安全
reason；不改变文案、DOM/CSS、关闭锁、重载动作或 5 秒连接 deadline。

## [S4] Verification and delivery boundary

回归测试先证明 deadline、iframe error、MessagePort messageerror、协议失败和 bootstrap rejection
当前没有 Console 诊断，再验证每个最终 owner 同时保留既有 UI 恢复与原始本地失败参数。动作链回归
覆盖至少一个 Scripts 原始 adapter/controller 异常、一个 Workshop actionable 标准化错误和一组预期
静默 outcome，证明统一入口没有丢失 cause、重复输出或放宽噪音策略。测试必须证明迟到事件和正常
lifecycle 不制造 Console 噪音，并继续使用严格 unexpected-console guard 约束所有未声明输出。

验证依次运行 Scripts/Workshop 定向测试、两 workspace 的 typecheck 与 lint、根模块边界，以及跨越
Scripts browser bundle 和 Workshop Cloudflare client graph 所需的相关构建。全程不启动发布命令、
不部署、不发布 Scripts、不修改远端数据或监控配置、不 push。

## [S5] Out of Scope

- 不在本功能中定位某一次真实 Preview iframe 失败的网络/provider 根因，也不自动重试或延长 deadline。
- 不改变 publication/validation/queue Workflow 的错误契约、持久化状态或操作者页面。
- 不把本地原始异常纳入 Sentry、LogTape、HTTP、MessagePort、Worker 或持久化契约。
- 不改变 capture/prepare/apply/cancel 的业务语义、局部事务、mutation latch、partial/unknown outcome
  处理或现有安全 UI 文案；动作链只收敛最终 owner、复用与诊断一致性。
- 不为所有浏览器事件建立通用日志框架，不新增依赖、全局事件监听器或推测性的 telemetry abstraction。

## Tasks

- [x] T1: 固化 runtime owner 回归 — acceptance: host、iframe bridge 与 bootstrap 的代表性 deadline、event、protocol 和 rejected promise 测试先因缺少 Console 诊断失败，现有 action 测试同时证明原始异常、actionable 标准化错误和预期静默 outcome 的基线 (covers: S2, S3, S4)
- [x] T2: 收敛 Scripts 最终 owner — acceptance: bootstrap、parent host 与 Controller 动作通过统一 Tavern 诊断入口和 cause-aware 终态路径报告稳定 operation，原始 thrown value/event 不被替换，同一 session 只报告一次且预期 action/lifecycle 静默 (covers: S2, S3; depends: T1)
- [x] T3: 收敛 Workshop 最终 owner — acceptance: iframe bridge 与动作 UI 复用统一 Tavern 客户端诊断入口，Provider/Worker 保持既有通用 disposition owner；connection deadline、transport、decode、identity、状态机和 actionable 动作失败报告正确原始值，同时保留既有安全状态、UI 与静默 disposition (covers: S2, S3; depends: T1)
- [x] T4: 完成验证与独立复核 — acceptance: S4 的定向、静态、边界与构建检查全部有新鲜结果，独立 reviewer 对规格符合性、正确性和代码库一致性均无 critical finding (covers: S4; depends: T2, T3)
