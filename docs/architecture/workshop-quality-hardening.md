# Workshop 质量收敛与整改规格

> 状态：实施中（按波次收口，未满足第 9 节完成条件）
>
> 日期：2026-07-27
>
> 决策记录：
> [`2026-07-27-workshop-internal-module-boundaries.md`](../decisions/2026-07-27-workshop-internal-module-boundaries.md)、
> [`2026-07-27-workshop-prelaunch-database-rebaseline.md`](../decisions/2026-07-27-workshop-prelaunch-database-rebaseline.md)、
> [`2026-07-27-secretless-ci-quality-gate.md`](../decisions/2026-07-27-secretless-ci-quality-gate.md)
>
> 上位架构：
> [`project-structure.md`](./project-structure.md)、
> [`schema-evolution.md`](./schema-evolution.md)

## 1. 目标与非目标

### 1.1 目标

本规格收敛 Workshop 已确认的发布安全、性能、成本、使用体验、可访问性、
数据访问、发布可靠性、模块边界与验证门禁问题。完成状态必须由可重复的测试、
构建产物、查询与 bundle 指标证明，不能只以代码已修改或单元测试通过作为完成。

整改遵循以下原则：

- 先恢复发布与测试事实源，再优化运行时；
- 用小而内聚的重构消除问题根因，不堆叠局部补丁；
- 复用现有 domain、codec、组件、provider 和成熟依赖；
- 保持 app-local 逻辑 app-local，只有两个交付单元真实消费时才下沉
  `packages/*`；
- 对数据库、Blob、Workflow、浏览器 Worker 和跨进程协议设置可验证的时间、
  字节、并发和生命周期上限；
- 每个实施切片拥有明确回滚点，不把整个整改做成一次不可审查的大改。

### 1.2 非目标

除非后续决策明确改变，本次不：

- 改变既有 URL、API、Auth/session、RBAC、Redis、Registry wire、
  ReleaseDocument、Widget 或公开命令；
- 改变 package/release 的业务语义；
- 引入新的通用 DI、entitlement、event bus、repository framework 或设计系统；
- 为一次整改把 Workshop 内部实现提前抽成跨 workspace 平台；
- 通过扩大超时、静默吞错、伪造迁移数据或降低 schema 校验来换取绿灯；
- 自动执行 Production migration、部署、release、Blob 写入或其它外部变更。

## 2. 事实源与所有权

本规格只拥有问题清单、目标状态、实施顺序和验收指标。稳定架构继续由以下文档
拥有：

- workspace、route、zone、部署与 module boundary：
  [`project-structure.md`](./project-structure.md)；
- persisted/cross-process schema：
  [`schema-evolution.md`](./schema-evolution.md)；
- Production 准入：
  [`workshop-production-access-gate.md`](./workshop-production-access-gate.md)；
- 客户端数据面：
  [`workshop-client-data-plane.md`](./workshop-client-data-plane.md)；
- 本地预览与 Registry：
  [`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)；
- 内容、发布与持久化：
  [`workshop-content-platform.md`](./workshop-content-platform.md)。

实现稳定后，长期事实回填对应上位规格；本文不复制完整协议。

## 3. 当前基线

基线提交为 `95e73f91`。

### 3.1 已通过

- Workshop typecheck 与 lint；
- 368 个 Vitest 文件、2,886 个测试；
- 7 个 Workflow integration tests；
- Next.js Production build；
- module-boundary validation；
- Rust resolver tests；
- `db:check`；
- 未登录公开页面的桌面与移动浏览器 smoke。

### 3.2 已失败或缺失

- Navigation Playwright 的 409 conflict 场景稳定失败：测试仍等待 native
  `page.dialog`，实现已改成 React `ConfirmDialog`，确认后的预期路由也已漂移；
- 常规 `check` 不包含 Production build、navigation Playwright、
  `db:check` 或 committed WASM rebuild/diff；
- 没有远程阻塞门禁；
- 20 个 Route Handler adapter 没有直接接线测试；
- readiness 生产组合、真实多连接竞争、关键移动无障碍行为缺少 owning tests。

### 3.3 性能基线

- `/workshop` 首载 JS：约 3.47 MiB raw / 1.02 MiB gzip；
- Workshop root layout：约 2.69 MiB raw / 784 KiB gzip；
- Local Preview Worker：约 1.06 MiB raw / 289 KiB gzip；
- resolver WASM：约 325 KiB raw / 119 KiB gzip，首次 solve 加载；
- 95 个 route functions 中 76 个 trace 超过 20 MiB；
- `healthz` trace 约 24.39 MiB，并包含 Sharp/libvips 与 Workflow。

这些数值是整改前基线，不是永久预算。预算在相关切片完成后根据拆包结果冻结。

### 3.4 凭据事件与外部操作门禁

2026-07-27 的审查工具转录曾暴露一组仅用于 Preview 的凭据。本文只登记受影响的
凭据类别：数据库池化与非池化连接凭据、public/private Blob 写 token、
maintenance 鉴权 secret，以及 deployment protection bypass secret。禁止在
仓库、issue、日志或后续证据中记录这些凭据的值、hash、prefix 或其它可用于
识别原值的派生信息；本记录也不据此推断 Production 凭据状态。

轮换状态为 **Pending**。在全部受影响凭据完成轮换、旧值撤销并由不输出凭据的
检查确认前，真实 Provider CI 与所有远端数据库操作保持阻塞。Preview 与
Production 两个精确 Workshop 数据库的数据处置已决定为丢弃并重建，不再需要
重复请求删除授权；该授权不扩张到 Blob、Redis、其它数据库或部署。数据库
rebaseline 仍必须先通过全部本地门禁，再冻结 writer、Cron、Workflow、
maintenance 与 deployment，执行逐环境 fresh identity/version/journal/row
preflight，并严格按 Preview 验收通过后再处理 Production。任一目标身份不符
立即停止。

## 4. 整改矩阵

严重度表示整改优先级；同一根因只实现一次。状态只使用 `Open`、
`In progress`、`Locally verified`、`External pending`、`Closed` 和
`Superseded`。dirty worktree 中的实现和验证只能作为 candidate，必须在里程碑
提交后重新绑定证据，不能据此标记 `Closed`。

### 4.1 发布与迁移

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REL-001 | P0 | `broken_sister_grimm` 对旧表直接增加无默认值 `NOT NULL` 列；pending + non-empty 数据库无法跨过 | 建立并本地验证当前关系 schema baseline pair；完成凭据轮换与本地全门禁后按 Preview → Production 重建并验收 | External pending | baseline + integrity pair、catalog verifier 与 PG17 逐 migration fresh apply 已本地验证 | 完成凭据轮换、writer freeze、fresh preflight、Preview/Production 重建与验收 | E-DB-001～003 |
| REL-002 | P1 | 三个 zone 的 Production 自动部署会在整改尚未完成时扩大未验证变更 | Wiki、Workshop、Scripts 统一保留 `dev` Preview 并冻结 `main` 自动 Production；现有 deployment 不受影响，恢复必须显式授权 | External pending | 三 zone `vercel.json` 与架构断言已本地验证 | 未获准 push，远端 Git deployment policy 尚未改变；不得在本任务内部署 | E-REL-001 |
| REL-003 | P1 | migration backlog 由 runner 放入单一长事务，含全表回填、普通索引与强锁 | 为未来在线迁移定义 expand/backfill/validate/contract、超时、互斥与 preflight | Locally verified | owned runner 已实现严格 lineage/hash preflight、session mutex、PG17 timeout、逐 migration transaction 和 phase contract | 远端执行只随 REL-001 授权流程进行；普通 build/start/request 不调用 runner | E-REL-002、E-DB-003 |
| REL-004 | P1 | 409 navigation E2E 与当前自定义冲突对话框语义漂移 | 用真实 role/name 操作对话框，验证 cancel、reload、焦点与跨 reload server state | Locally verified | role/name、cancel、reload、跨 reload state 和 Escape focus 均已验证 | 最终完整门禁复跑 | E-NAV-001 |

2026-07-27 09:41:06 UTC 的只读 Preview 观察显示
43 张 Workshop 表合计已有 38 行、其中 19 张非空，旧 journal 为 25 条且
waterline 为 2026-07-26T03:10:29.698Z；Production 的 server major、journal
与行数仍未核验。上述行数不再阻止获准的数据丢弃，但只是易失观察，不能代替
执行前 preflight。当前外部阻塞是受影响 Preview 凭据尚未轮换、本地全门禁尚未
完成且 writer 尚未冻结。本地仍需修复仓库中的故障迁移路径；普通“追加一个更晚
migration”不能修复未来从旧基线升级且尚未跨过故障 migration 的非空数据库。

### 4.2 客户端性能

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WEB-001 | P1 | root layout 通过宽泛 `'use client'` barrels 拉入完整 editor/preview/shell 图 | Server layout 只依赖 server-safe leaf；client boundary 下推；建立 route bundle budget | In progress | server-safe layout/leaf import candidate 与 import-graph test 已落盘 | fresh build 量化 public/root chunks，继续下推边界并固化自动预算 | E-WEB-001 |
| WEB-002 | P1 | 所有 consumer route 挂载即启动完整 Preview Worker 并加载 Registry | 长驻轻量 RegistrySession 负责验签、generation pinning 与公开读取；PreviewSession、Solver Worker、WASM、Tavern 和本地闭包只在首次真实预览操作时加载 | In progress | RegistrySession 与 lazy PreviewSession candidate 已实现 | 证明首次真实操作前无 Worker/WASM/Tavern/closure，并建立 chunk/网络预算 | E-WEB-001 |
| WEB-003 | P2 | root CSS 无条件包含 dashboard 样式；图片 `sizes` 高估实际列宽 | route/layout 级 CSS ownership；图片候选与容器、列宽一致 | Open | root CSS 与图片声明尚未完成系统性归属复核 | 拆 route CSS，修正 `sizes`，用产物和浏览器候选验证 | — |
| WEB-004 | P2 | Preview context fanout 令所有卡片随完整 snapshot 重渲染并重复线性扫描 | 拆 stable actions/client 与 selection state；建立按 packageId 索引 | Open | 仍以完整 snapshot 广播和线性扫描为主 | 拆 context/index，并建立 render-count budget | — |
| WEB-005 | P2 | draft coordinator 广播整个 store，任一按键拖动无关重型 editor | per-section/primitive selector subscription；稳定 controller identity | Open | coordinator 仍广播整份 snapshot | 引入窄 selector subscription 与无关 editor 不重渲染测试 | — |

### 4.3 Server、Registry 与数据库成本

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DATA-001 | P1 | server root barrels 让 health/readiness 等轻路由携带 Sharp、Workflow 与完整 Registry | config、read、image、publication、workflow 使用显式 leaf runtime | In progress | `healthz` leaf 将 trace 从 24.39 MiB 降到 1.77 MiB | 拆剩余 route/runtime barrels；75/95 traces 仍超过 20 MiB；加入禁入与大小预算 | E-TRACE-001 |
| DATA-002 | P1 | 匿名 Registry 请求每次读取 pointer、验签并解析最多 16 MiB Index | 只缓存完成验签的 immutable snapshot；按 descriptor/hash singleflight | Open | 验签正确但每次仍重读/验签/解析；React cache 仅 request-owned | module LRU + identity-safe singleflight、条目/字节上限、readyz bypass | E-REG-001 |
| DATA-003 | P1 | 常用 actor read 使用 `FOR UPDATE` 并更新 profile/lastSeen | 纯读事务不写库；身份变化才更新；lastSeen 时间窗节流 | Open | 已有未接入主读路径的只读原语；实际 `readActor` 仍锁并写 | 接入所有 GET，lastSeen CAS 节流，真实并发/查询形状测试 | E-DATA-001 |
| DATA-004 | P1 | review queue 最坏一页读取、hash、decode 约 800 MiB JSON | 列表读取有界 summary projection；详情才加载完整内容；匹配游标索引 | Open | queue 仍读取完整 `contentEnvelope` | 写入有界 projection、匹配游标索引、PG17 explain 与 payload budget | E-DATA-001 |
| DATA-005 | P1 | 保存少量关系扫描全站 release，超过 10,000 后非空关系失败 | 只查询目标 package IDs；本地先消解 card components | Open | 仍使用 `readTargetReleases(10001)` 全站扫描 | targeted query、本地 Card 解析、>10k 无关数据回归 | E-DATA-001 |
| DATA-006 | P1 | 900ms autosave 读取、hash 并重写整份 JSONB | 合并高频更新；必要时按拥有边界分行，不破坏权威 snapshot | Open | client 已 debounce/FIFO；DB 仍重写整份 JSONB | burst 合并测试、TOAST/WAL 基线；超预算则按拥有边界拆行 | E-DATA-001 |
| DATA-007 | P2 | 每次 DB 操作创建 `Pool(max:1)` 并立即 `end()` | 按运行环境安全复用 module-instance pool，事务仍为请求级 | Open | 每次调用仍创建并关闭 pool | module-instance 复用、fatal 重建、隔离与泄漏测试 | E-DATA-001 |
| DATA-008 | P2 | validation 可无限生成近 8 MiB snapshot/run，缺少 retention 与账户并发上限 | prepare 前 rate/concurrency gate；未冻结历史有数量/字节/时间上限 | Open | 只有相同 run 复用；删除 guard 还阻止 retention | 原子 quota/concurrency、受控 retention invariant、HTTP 契约与恢复测试 | E-DATA-001 |
| DATA-009 | P2 | 40MP Sharp normalization 只有字节配额，无账户级和全局并发门 | Blob fetch 前限流；主图与 LQIP 共用有界计算预算与 deadline | Open | 只有 intent lease/body deadline；无跨实例 slot | DB-backed account/global slot、完整 compute deadline、RSS/延迟预算 | E-DATA-001 |
| DATA-010 | P2 | validation queued/running 状态仍在用户请求内串行运行规则并反复建连 | 将长执行交给可靠有界 job，或至少复用 client 并按 lease 预算退出 | Open | POST 仍同步运行并逐规则续 lease | durable bounded job、aggregate deadline/attempt、stale claimant tests | E-DATA-001 |

### 4.4 Publication 与维护

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PUB-001 | P1 | 最多 100 个资产在一个 retryable step 中顺序处理，晚失败会重放前序成本 | 单资产或小批稳定幂等 step；只读取未验证对象；受控并发 | Open | 仍是单个大 step 串行处理，重试包含已完成对象 | 稳定 work identity、小批 durable steps、跳过 verified、并发/重放预算 | E-PUB-001 |
| PUB-002 | P1 | cleanup 单批最坏 2,295s，route 预算 300s，5 分钟 lease 无 heartbeat | item 级 lease/heartbeat；按剩余时间 claim；安全提前退出 | Open | 仍以 batch `updatedAt` 作 5 分钟 fence，无总时限感知 | item lease/heartbeat、remaining-time claim、takeover 与 300s 提前退出测试 | E-PUB-001 |
| PUB-003 | P1 | 非空 Registry 的 CardManifest drift 无迁移路径，并会续签旧目录 | 明确兼容重算/升级路径；drift 成为可观测阻断，禁止静默续旧 | Open | renewal window 内仍捕获 drift 并续签旧 Index | 兼容重算/升级；drift fail closed；禁止旧签名续期回归 | E-PUB-001 |
| PUB-004 | P2 | Blob/fetch timeout 只覆盖响应头，body 可无限挂起 | 统一连接、body deadline 与 reader cancellation | Open | 私有 Blob adapter 已有 body timeout；公开 Registry fetch 没有 | 公开 Index/ReleaseDocument 总 deadline、abort/cancel/finally tests | E-PUB-001 |
| PUB-005 | P2 | readiness 不验证 public Blob token/store 绑定 | 对当前公开 Index 做认证只读 probe，校验 environment/store/origin | Open | 当前只私有 HEAD pointer + 匿名 public URL fetch | 独立 uncached authenticated probe、freshness/store/origin 校验与 owning tests | E-PUB-001 |
| PUB-006 | P2 | maintenance 成功处理恰好上限项后仍报 queue-limit，并阻塞续期 | 返回显式 `hasMore`；续期与 backlog 处理解耦 | Open | V1 summary 无 `hasMore`，满 4 项无条件报错 | V2 writer + V1 migration reader、bounded backlog 与 renewal 解耦 tests | E-PUB-001 |

### 4.5 Local Preview

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PRE-001 | P1 | supersede 不能取消同步 WASM，过时 solve 阻塞最新动作 | 可中断 epoch 或安全重启 Worker；合并未开始的过时动作 | Open | 仅拒绝旧 Promise；同一 Worker 内同步 WASM 仍阻塞 | 可终止 resolver Worker/epoch、intent coalescing、最新动作延迟预算 | E-PRE-001 |
| PRE-002 | P1 | Tavern snapshot 在多次 structured clone 后才检查总大小 | 发送方先执行总预算；使用 canonical transferable bytes 单次 bounded decode | Open | 仍传结构化对象并在 Worker stringify 后检查 | wire migration、发送端 16 MiB 总预算、single decode/transfer tests | E-PRE-001 |
| PRE-003 | P2 | 每次动作重新编译完整 10k release/100k relation catalog | 会话级 immutable compiled catalog；动作只叠加 overlay 与可达子图 | Open | 每次动作仍重新构造并遍历完整 catalog | session compiled catalog、overlay/reachable graph、compile-count budget | E-PRE-001 |
| PRE-004 | P2 | Registry 启动重复完整验真，hot guard 每次复制 bytes 并遍历冻结树 | acceptance port 返回不可构造的 verified capability；热路径不复制 | Open | acceptance 后 runtime 仍二次验真并复制 bytes | module-private capability/O(1) guard，删除重复 verifier/copies | E-PRE-001 |
| PRE-005 | P2 | ReleaseDocument closure 64 并发下载且跨边界多轮复制 | 4–6 有界并发/流式 transfer；按实时内存而非仅序列化总量限额 | In progress | candidate 已降为 6 并发并加 32 MiB 序列化总量门禁 | 流式 transfer/ack、live reservation/high-water test，移除重复 copies | E-PRE-001 |
| PRE-006 | P2 | 首次 transient failure 永久缓存 rejected Promise | 只缓存进行中与成功；rejection 以 identity check 清除 | In progress | Registry/Preview/Tavern/WASM Promise 都按 identity 清理 rejection，tests 通过 | 绑定里程碑提交并在全量测试复跑 | E-PRE-002 |

### 4.6 使用体验与可访问性

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UX-001 | P1 | review section 首次加载会卸载并清空未提交决定草稿 | 决定表单按 submissionId 常驻；正文局部加载 | Open | 任一 section 未就绪仍替换整页并卸载 form | form 常驻、正文局部 loading/error、输入持久性测试 | E-UX-001 |
| UX-002 | P1 | reviewer 只见 diff 计数，看不到 before/after/deleted | 有界、按需的完整 diff 与可定位深链 | Open | transport/UI 只投影五类计数 | 有界完整 diff endpoint/section、before/after/deleted 与深链 tests | E-UX-001 |
| UX-003 | P1 | command 成功后 SWR refresh 失败被误报为 command 失败 | 统一 command outcome/revalidation helper；幂等 ID 生命周期正确 | Open | mutation 与 `mutate()` 仍在同一 catch；retry ID 可提前轮换 | command/revalidation 分态 helper、ID 生命周期和成功后刷新失败 tests | E-UX-001 |
| UX-004 | P1 | session revision 作为私有树 `key`，认证刷新卸载全部交互状态 | 只轮换数据 cache scope，不 remount 用户树 | Open | `sessionRevision` 仍作为 provider key | 仅 principal/scope 变化隔离 cache；同账号 refresh 不 remount 测试与 ADR 回填 | E-UX-001 |
| UX-005 | P1 | 配置 error 强制 reload；package intent 失败无就地反馈 | error boundary 优先 reset；动作位置提供持久、可访问反馈 | In progress | `reset()` 与原位持久 status/retry candidate 已实现 | 提交后复跑 browser/behavior tests | E-UX-002 |
| UX-006 | P1 | 窄屏底栏链接无 accessible name；搜索/筛选/dialog 关闭后焦点落到 body | 保留 SR 名称；所有 overlay 有 opener、initial focus 与 close restore | In progress | 底栏名称、搜索/账户/冲突 dialog 焦点已修；筛选 drawer 关闭仍落 body | 筛选 opener/initial/restore，所有 overlay 正反路径测试 | E-A11Y-001 |
| UX-007 | P1 | 公开详情使用不存在的 `.c-btn*` class | 统一共享 Button primitive，并以测试保证 class/variant 契约 | In progress | `.c-btn*` 已替换为共享 `c-button`，防回归 test 通过 | 绑定里程碑并全量复跑 | E-UX-002 |
| UX-008 | P1 | streamed loading 让动态 notFound 返回 200 soft-404；redirect 退化为 meta refresh | existence/格式判断前不提交流；真实 404 与 HTTP redirect | In progress | root loading 已删除，adapter 使用 `notFound()`；仅有 mock tests | fresh production server 验证真实 404/3xx/Location，修正兼容 redirect | E-HTTP-001 |
| UX-009 | P1 | approve/reject/retry、自封禁/自撤权等高风险操作缺少目标化确认 | 统一高风险确认政策；显示目标、后果、不可撤销性，自操作额外告警 | Open | 相关危险动作仍直接提交 | 复用 ConfirmDialog policy、目标/后果/self-action 文案与行为 tests | E-UX-001 |
| UX-010 | P2 | 管理数据 refresh 失败仍可对 stale data 执行危险操作；409 错误码混同 | 显式 stale 状态并暂停危险操作；按稳定 error code 分支 | Open | stale data 仍可操作；409 被泛化 | stale gate、稳定 code 分支与 stale `{data,error}` tests | E-UX-001 |
| UX-011 | P2 | nested main、缺 skip link、伪 radio/tabs/listbox 键盘模型不完整 | 单一 main；使用原生语义或完整 APG 行为 | Open | shell/editor 形成 nested main；缺 skip；复合控件只声明 role | 单 main/skip link；roving tabindex、箭头/Home/End tests | E-A11Y-001 |
| UX-012 | P2 | no-JS 移动筛选不可用；reduced-motion、forced-colors、对比和触控目标不足 | SSR 基础能力优先；统一无障碍 token 与行为测试 | Open | 320/360 无横向溢出；部分 motion/forced-color 已处理 | no-JS 筛选、4.5:1 token、44px touch、全局 motion/forced-color tests | E-A11Y-001 |
| UX-013 | P2 | “查看更多”实际替换整页；README fragment 无 target；分页无焦点/live | 语义与行为一致；真实锚点；加载、焦点与状态公告完整 | In progress | README stable anchors 已实现；pagination 仍替换整页且无 focus/live | 增量语义或改名、focus handoff/live announcement tests | E-UX-002 |
| UX-014 | P2 | 无效图片元数据在 attach 前才失败；角色转 worldbook 丢字段无确认 | 在产生上传成本前共享 schema 校验；破坏性转换可确认/撤销 | Open | 上传后才验证 metadata；转换直接丢字段 | 上传前共享 schema；转换确认/撤销与成本测试 | E-UX-001 |
| UX-015 | P2 | authoring/master-detail、关系添加、反馈移除等成功路径丢焦点 | 抽取小型 master-detail/overlay focus primitives，补正向行为测试 | Open | 多个成功删除/关闭路径仍让焦点随节点消失 | 小型复用 focus handoff primitive 与 owning focus tests | E-UX-001 |

### 4.7 模块、契约与验证

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ARC-001 | P2 | publication HTTP contract 多份定义；通用 SWR error 对未来版本 fail-open | transport/domain 单一 strict codec；writer/reader 共用；未来版本关闭失败 | Open | production/review contracts 仍重复；SWR error 无版本 | owning codec、显式历史 migration、未知未来版本 fail closed tests | E-ARC-001 |
| ARC-002 | P2 | 文件图无环，但业务模块聚合后形成 12-module SCC | publication 拥有 identity/status；review 单向消费；增加 module SCC gate | Open | 仍有 11-module runtime SCC；现有 validator 只测 file graph | 拆 publication/review 反向依赖并增加 module SCC gate | E-ARC-001 |
| ARC-003 | P2 | 权限、last-admin、Markdown 外链安全策略有重复生产实现 | 每项策略在 owning bounded context 内只有一个实现 | Open | 三类策略仍有多个生产实现 | 合并到 owning module、删除重复实现并锁定 import/behavior | E-ARC-001 |
| ARC-004 | P2 | App Router adapter 承担 publication 业务编排 | `app/**` 只做 decode/auth/Response/runtime wiring；application service 回模块 | Open | `_lib` 仍承担业务编排 | application service 回模块，adapter contract tests | E-ARC-001 |
| ARC-005 | P2 | server barrel 混合公共 API 与有副作用 composition root | focused side-effect-free entry 与显式 `server/runtime` 分离 | In progress | 若干 leaf 已建立但 42 个 App 文件仍用宽 server barrels | 完成 focused entries/runtime roots 并以架构测试禁止回归 | E-ARC-001 |
| ARC-006 | P2 | 多个 1,800–3,100 行单元混合状态机、I/O、projection 与生命周期 | 保留 facade，按纯 reducer、I/O coordinator、lifecycle 小步拆分 | Open | Preview runtime 部分降至 1,806 行；publication/registry persistence 仍 >2,800 行 | 保留 facade，按责任拆 reducer/I/O/lifecycle 并设职责/体积基线 | E-ARC-001 |
| TEST-001 | P1 | Rust source 与 committed WASM 可“双绿但发布旧 artifact” | 远程阻塞执行 fmt/clippy/test 与 deterministic rebuild/diff | External pending | fmt/clippy/test/rebuild 与 tracked/untracked artifact drift verifier 已本地通过并进入 Quality workflow | 未获准 push，GitHub 首跑与 required check 尚未执行 | E-CI-001 |
| TEST-002 | P1 | 默认门禁不含 build、真实 Next browser、db check；没有远程阻塞任务 | 建立最小确定性远程门禁；外部 provider canary 单独定成本与失败语义 | External pending | secretless Quality workflow 已覆盖 check、db、rebaseline、WASM、navigation 和 build | 补真实 Next browser/budgets；未获准 push，GitHub 首跑尚未执行 | E-CI-001 |
| TEST-003 | P2 | 20 个 route adapter 与 readiness composition 未直接测试 | 自动 route inventory/contract test；readiness ports 可注入 | Open | 91 routes 中 19 个仍无 owning test，三个 readyz 均缺 composition test | 自动 inventory、补 19 routes、可注入 readiness ports | E-ARC-001 |
| TEST-004 | P2 | PGlite/mock provider 不证明真实多会话与供应商语义 | 增加真实 PostgreSQL 竞争 suite；限额 Preview provider canary | Open | PG17 只证明 fresh apply，不含多会话竞争 | PG17 多连接 invariant suite；Provider canary 待凭据轮换/受信上下文 | E-DB-003 |
| TEST-005 | P2 | ARIA/交互测试大量依赖源码 substring | user-event/Playwright 验证键盘、焦点、announcement 与移动行为 | In progress | navigation focus 与部分 overlay/user behavior 已转为真实行为测试 | 覆盖 APG、pagination、master-detail、320/360、forced-colors | E-NAV-001、E-A11Y-001 |
| TEST-006 | P2 | 没有 bundle、Function trace、WASM、solver、query/step cost budget | 记录修改前后基线，为发布关键路径设置留有余量且可解释的自动预算；全局 coverage threshold 不在本项强制范围 | Open | 只有审查期 baseline 数字，没有自动预算 | fresh before/after measurements；bundle/trace/WASM/query/solver/step budgets | E-TRACE-001、E-WEB-001 |

## 5. 目标模块与运行时边界

目标边界由配套 ADR 约束：

- `app/**` 是 delivery adapter，不拥有业务工作流；
- domain/transport codec 跟随所属业务模块；
- static、client、server API 与 runtime composition 使用显式入口；
- server-safe 组件不能通过 `'use client'` barrel 导出；
- application service 可以依赖 domain ports，低层 adapter 不反向导入
  composition root；
- module graph 必须单向；module-level SCC 与 file-level cycle 同时阻塞；
- 大文件拆分以现有 facade 为兼容边界，不借机重写整个系统。

## 6. 资源与失败预算

所有异步和外部资源路径都必须回答：

1. 谁拥有 deadline；
2. 谁拥有 cancellation；
3. 最大并发、最大字节和最大活跃内存是多少；
4. retry 是否会重做已经确认成功的工作；
5. lease 如何续期，进程被终止后如何恢复；
6. command 成功但 projection 刷新失败时用户看到什么；
7. transient failure 后是否可以在不刷新整个页面的情况下重试。

预算必须在 owning module 的 contract/test 中表达，不集中成通用“任务框架”。

## 7. 实施波次

### W0：恢复可信基线

- 修复 REL-004 navigation fixture；
- 为 REL-001 生成并验证一次性 baseline + integrity migration；
- 冻结整改前 bundle/function trace；
- 建立问题 ID 到测试的可追踪清单。

### W1：发布安全与确定性门禁

- 完成 REL-001 选定迁移路径；
- 对齐 REL-002 上位文档与已接受 ADR，并用架构测试锁定三 zone 临时
  `main: false`；
- 将 build、db check、navigation E2E、WASM verify 加入选定门禁；
- 不在此波处理性能重构。

### W2：边界瘦身与公开读路径

- WEB-001、WEB-002、DATA-001、DATA-002、ARC-001、ARC-005；
- 先拆显式 entry/composition，再引入已验证 snapshot cache；
- 保持 URL、cache safety、Registry wire 与准入行为。

### W3：数据库、资源与发布可靠性

- DATA-003 至 DATA-010；
- PUB-001 至 PUB-006；
- 先建立窄 projection/targeted query 和资源 gate，再调整 job/lease 形态；
- schema 改动遵循 expand/backfill/validate/contract。

### W4：Local Preview

- PRE-001 至 PRE-006；
- cancellation 与 Tavern ingress budget 优先；
- compiled catalog、verified capability 和 copy reduction 后续完成；
- 每个切片保持 generation pinning、revision fence 与隐私边界。

### W5：用户操作正确性

- UX-001 至 UX-015；
- 先修数据丢失、误报成功/失败、危险操作和 HTTP 状态；
- 再统一 overlay/master-detail focus、语义组件和视觉 token；
- 不为视觉统一引入第二套组件库。

### W6：模块收敛与长期门禁

- ARC-002 至 ARC-006、TEST-003 至 TEST-006；
- 在行为已由测试保护后拆巨型单元；
- 性能/coverage 预算先观察再阻塞，避免固化错误阈值。

依赖关系为：

```text
W0 -> W1 -> W2 -> W3
             \-> W4
W2 + W3 + W4 -> W5 -> W6
```

W3 与 W4 可在 W2 的显式边界稳定后并行。

## 8. 验证矩阵

### 8.1 接管证据账本

下表是本规格唯一的整改证据索引；数据库 catalog 的 hash/provenance 细节只由
数据库 rebaseline ADR 拥有。`candidate` 表示命令在尚未提交的共享工作树执行，
里程碑提交后必须重跑并更新为对应 commit。性能项只有同时具备修改前后数字和
自动预算才可关闭；HTTP 项只有 fresh Next Production server 的真实响应才可
关闭。

| Evidence ID | 里程碑/工作树 | 精确命令或测量 | 观察结果 | 有效性 |
| --- | --- | --- | --- | --- |
| E-REL-001 | W0/W1 milestone | `pnpm --filter @daoyuan/architecture exec vitest run --config vitest.config.ts tests/package-scripts.test.ts tests/quality-workflow.test.ts` | 16 package-script tests；Quality workflow contract 通过 | locally reproducible；远端生效待获准 push |
| E-REL-002 | W1 milestone | migration contract/runner/config Vitest + tooling ESLint + production/test typecheck | 3 files / 31 tests；旧/未来/hash lineage、mutex、timeout、rollback、resume、secret redaction 通过 | locally verified；无远端连接 |
| E-DB-001 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop db:check` | Drizzle schema/migration catalog 与 phase contract 一致 | locally verified |
| E-DB-002 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop db:verify-rebaseline` | old/new catalog difference 0；77 functions、86 triggers | locally verified |
| E-DB-003 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop db:verify-rebaseline:pg17` | PostgreSQL 17.10；candidate 2 migrations / 2 transactions；second apply 0；catalog difference 0 | locally verified；不证明远端 Provider 或多会话业务竞争 |
| E-NAV-001 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop test:e2e:navigation` | 5/5；409 cancel/reload、跨 reload state 与 Escape focus 通过 | locally verified |
| E-WEB-001 | W2 dirty worktree | public initial graph test + Preview/Registry/WASM lazy tests；fresh build measurement pending | 静态图 2/2、lazy tests 17/17；旧基线 root 2,690,623 raw/784,480 gzip，consumer page 3,016,045/885,273 | candidate；无 fresh emitted/network budget，不能关闭 |
| E-TRACE-001 | W2 dirty worktree | fresh route `.nft.json` audit | `healthz` 24.39 MiB → 1.77 MiB；75/95 routes 仍 >20 MiB | candidate；需 fresh build 与自动预算 |
| E-REG-001 | W2 source audit | materialized reader/maintenance/readiness targeted suite | 验签基础正确；server LRU/singleflight、公开 body deadline、public-token readiness 仍缺失 | gap evidence |
| E-DATA-001 | W3 source/query-shape audit | identity/review/relation/draft/validation/assets persistence inspection | DATA-003～010 均未闭环；DATA-003/006 仅部分基础 | gap evidence |
| E-PUB-001 | W3 source audit + targeted suites | publication/maintenance/materialized/persistence/workflow/blob suites | 既有 fence/CAS tests 通过；PUB-001～006 核心缺口仍存在 | gap evidence |
| E-PRE-001 | W4 source audit + 10 focused files | Preview tests 105/105；Tavern protocol 7/7 | 证明既有行为；PRE-001～004 和 live-memory 目标仍缺失 | gap evidence |
| E-PRE-002 | W4 dirty worktree | rejected-Promise identity cleanup focused tests | Registry/Preview/Tavern/WASM failure retry candidate 通过 | candidate，提交后全量复跑 |
| E-UX-001 | W5 source audit + 7 focused files | review/admin/authoring source inspection；相关 tests 65/65 | 证明既有行为；所列 P1/P2 仍缺目标 owning tests | gap evidence |
| E-UX-002 | W5 dirty worktree | configurations error、intent、SafeReadme、button contract focused tests | UX-005/007 与 README anchor candidate 通过 | candidate，提交后复跑 |
| E-A11Y-001 | W5 dirty worktree | focused tests 62/62；Chromium 320/360/reduced-motion/forced-colors audit | 无横向溢出；发现 drawer focus、no-JS、contrast、touch/APG 缺口 | candidate；最终必须用规定浏览器路径复验 |
| E-HTTP-001 | W5 | fresh Next Production server status/header probe | 尚未执行 | pending |
| E-ARC-001 | W6 source audit | `pnpm validate:module-boundaries` + module/route inventory | file boundary candidate 通过；runtime SCC、19 route tests 与重复策略仍缺 | gap evidence |
| E-CI-001 | W1 milestone | architecture 4 files / 44 tests；`pnpm --filter @daoyuan/workshop verify:resolver-wasm` | workflow contract、module boundary、fmt/clippy/Rust 7 tests、deterministic WASM rebuild/drift 全部通过 | locally verified；GitHub 首跑因禁止 push 未执行 |

### 8.2 必跑命令

每个切片先运行最窄测试，合并波次前至少执行：

```text
pnpm --filter @daoyuan/workshop typecheck
pnpm --filter @daoyuan/workshop lint
pnpm --filter @daoyuan/workshop test:unit
pnpm --filter @daoyuan/workshop test:workflow
pnpm --filter @daoyuan/workshop test:e2e:navigation
pnpm --filter @daoyuan/workshop db:check
pnpm --filter @daoyuan/workshop db:verify-rebaseline
pnpm validate:module-boundaries
pnpm --filter @daoyuan/workshop verify:resolver-wasm
pnpm --filter @daoyuan/workshop build
```

REL-001 收口还必须运行
`pnpm --filter @daoyuan/workshop db:verify-rebaseline:pg17`。该命令固定
`--pull=never` 和无网络容器，只在操作者已显式缓存 ADR 所列 image digest
后运行；普通 Quality job 不隐式下载容器镜像。

涉及真实外部 provider 的验证必须使用独立命令、唯一前缀、成本上限和
`finally` cleanup；在相关决策确认前不进入普通本地 test。

## 9. 完成条件

只有同时满足以下条件，本文状态才能改为“已实施”：

- REL-001 的新数据库创建与升级路径均通过测试；按已授权流程完成 Preview 与
  Production 重建验收，或记录精确且无法自行解除的外部阻断；
- 所有 P0/P1 问题关闭；
- 所有 P2 问题关闭或由更可靠、具有同等可复验证据的方案取代；
- 公开 404/redirect、审核草稿、command/revalidation、危险操作和移动键盘/焦点
  行为有真实浏览器或行为测试；
- route bundle、Worker、function trace、Registry/DB/Blob/Workflow 成本相对基线
  有测量结果；
- module graph 无不允许的 SCC，schema reader 对未知未来版本 fail closed；
- 完整验证矩阵通过；
- 文档只描述已验证事实，不把 Accepted ADR 写成已部署事实。

## 10. 决策登记

| ID | 问题 | 状态 | 推荐 |
| --- | --- | --- | --- |
| D-001 | Production 是否已经跨过故障 migration，相关历史表如何处置 | Accepted / preflight pending | Preview 与 Production 的 Workshop 数据已获准丢弃；writer freeze 后仍须分环境即时重验身份、版本、journal 与行数 |
| D-011 | 是否采用一次 migration rebaseline | Accepted / external execution pending | 生成并验证当前 baseline pair；凭据轮换和本地全门禁完成后按 Preview → Production 执行 |
| D-002 | 质量整改期间哪些项目保留 `main` 自动 Production | Accepted | Wiki、Workshop、Scripts 全部临时设为 `main: false`；保留 `dev` Preview，现有 deployment 不受影响，恢复需通过门禁并再次显式授权 |
| D-003 | 是否增加远程阻塞 CI | Accepted / Provider blocked | 主 Quality job 零业务 env、零应用 secrets，只证明无配置时的确定性检查和 fail-closed/disabled 路径；enabled Preview 属于尚未实施的 trusted/manual Provider job，且在凭据轮换和 Vercel 变量类型确认前阻塞 |
| D-004 | draft 高频写是否需要拆分持久化行 | Pending | 先测量并合并写入；只有仍超预算时做 section rows |
| D-005 | Registry 已验证快照采用进程 LRU 还是 Runtime Cache | Pending | module LRU + singleflight 起步；跨实例 Runtime Cache 只保存可验证 identity/bytes |
| D-006 | resolver cancellation 使用 Worker restart 还是 shared atomic epoch | Pending | 优先 atomic epoch；不支持时以 Worker restart 作为兼容退路 |
| D-007 | Tavern wire 是否升级为 transferable canonical bytes | Pending | 是；发送方预算检查，接收方单次 bounded decode |
| D-008 | publication asset 重试粒度 | Pending | 单资产稳定幂等 step，必要时小批受控并发 |
| D-009 | 高风险 UI 操作确认范围 | Pending | 不可逆、supersede、自封禁/自撤权必须目标化确认 |
| D-010 | P2/P3 是否允许延期 | Accepted | 本任务内全部 P2 逐项验收，不接受延期；无关 P3 不扩入本次范围 |
| D-012 | 公开 Registry 与本地 Preview 是否共用一个 eager Worker | Accepted | 否；同一标签页使用 eager 轻量 RegistrySession 与 lazy PreviewSession，两者绑定同一已验签 generation；不预建第二个 Registry Worker |
