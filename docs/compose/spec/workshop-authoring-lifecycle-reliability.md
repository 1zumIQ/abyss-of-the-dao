---
feature: workshop-authoring-lifecycle-reliability
status: delivered
updated: 2026-08-29
branch: preview-cf
commits: fdf3e2bde32458935b52eb049eb2ae856f9afb41..f968cb3b64af2b7a4c6d7f056d517b7b32ca1c0d
---

# Workshop Authoring Lifecycle Reliability

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — Workshop 的创建、编辑、校验、提交、审核与发布入口现在服从同一组 current-only owner：

- Basic Information 表单、mutation 与 WebMCP inspect/update 共用唯一 strict schema，`tags` 在工具往返中完整保真；
- `DraftEditorProvider` 统一拥有 editor shell 生命周期，提交、focus/online 与短暂 publication 刷新不会再让导航、
  工具能力或较晚返回的旧响应发生状态回退；
- 完整校验状态不再通过 validation 派生 `key` 重挂 release 子树；原有 `AuthoringIssuesProvider` 在原位区分
  lifecycle 给出的 editor validation 快照和启动响应/polling 推进的 live value，因此旧 RSC 初值不会清空 queued/running；
- 初始作品和下一版本使用稳定 UUIDv7 请求身份精确重放；窄 creation intent 只保存不可变命令身份与结果地址，
  因此聚合硬删除后旧请求不能复活作品，而新请求仍可复用已释放的 slug；
- slug 冲突成为作品 ID 字段的可访问错误并聚焦该字段，不确定响应保留原请求身份供原地重试；
- Authoring raw diff 直接依赖 `content-diff` owner，Review 的无行为转发边界已删除，WebMCP 测试改为等待真实注册事件。

已有 validation API/Workflow、submission snapshot、review decision CAS、publication lease/object ledger、signed
artifacts 与 Registry CAS 的业务 owner 和公开行为保持不变；没有引入兼容 reader、双写、软删除、额外查询、
刷新或轮询层、通用缓存、后台同步器、平行 context/store 或第二套状态机。

**Verification** — 本次校验 live-state 修复的 2 个聚焦测试文件共 19 项通过，目标 ESLint、Workshop typecheck、
完整 lint、524 个测试文件/4058 项单测、3531 个 production source 的 module-boundary validator 与
`git diff --check` 均通过。实现提交的 affected pre-commit 共 40/40 项通过，其中 Workflow 8/8、Cloudflare Worker
34/34、Workshop 524/4058。fresh independent reviewer 对冻结范围分别完成 spec compliance、correctness/security/
data integrity、codebase consistency/test gaps 与 complexity/overengineering 审查，P0/P1/P2/P3 均为 0；其确认
两字段的局部状态记录、render-time reconciliation 与真实 shell 测试夹具都是区分外部 lifecycle 快照和内部 polling
推进所需的最小复杂度，移除 `key` 还减少了重挂与 effect 重放，没有形成新框架或平行 owner。按用户明确要求未做
浏览器测试；本次客户端生命周期修复未跨构建或部署边界，因此未重跑 build。未 push、部署、发布或写入远端数据。

**Journey log**

1. Basic Information 的问题来自 owner 分裂，因此先把字段 schema/type 收敛到 Authoring domain，再让 UI 与工具边界派生。
2. editor shell 收回唯一 lifecycle owner 后，validation 派生 `key` 又把普通状态更新升级成 release 子树重挂，重放了
   旧 RSC 初值；最终保留原 provider 实例并原位协调权威快照，没有增加 refresh、轮询器或第二套 validation owner。
3. 创建请求用只含 actor/request/hash/result address 的窄 intent 延长请求身份生命周期，并以现有数据库约束保证
   结果地址、不可变身份及删除语义，没有复制 payload 或建立通用 receipt 系统。
4. 审核与发布核心路径经回归验证后保持原 owner，不用入口缺陷作为重写正确事务模型的理由。
5. 本次只完成本地实现、验证和独立审查；没有浏览器验收、push、部署、发布或 Preview/Production 外部写入。

## [S1] Problem

Workshop 的创建、编辑、提交、审核与发布核心事务已经具备 revision CAS、immutable validation/submission
snapshot、审核决定并发栅栏、publication attempt/lease、R2 object ledger 与 Registry CAS，但用户入口仍有几处
横跨契约和生命周期的断点：

- Basic Information 已把受控 `tags` 作为必填 current-v1 字段，WebMCP inspect/update 仍输出并接受旧形状；
  一次工具更新可能让编辑器本地 basic value 丢失 `tags`，并把同一字段定义散落在表单、工具和 mutation 层。
- shared draft layout 只在首次渲染读取 editor shell，release leaf、shell 导航和 WebMCP provider 分别维护提交后的
  局部状态。页面内提交可以冻结 release 表面，却仍让顶层导航和工具能力保留旧的可编辑状态；外部审核或发布
  完成后，已打开页面也没有明确的重新同步时机。
- editor lifecycle 收敛后，完整校验启动返回的新 run 会先进入 authoring issue context，再因 shell validation `key`
  变化重挂 release 子树；重挂后的 leaf 把初始 RSC `routeEditor` 写回 lifecycle，导致 queued/running 状态和轮询 owner
  被旧快照清空。服务端校验仍会完成，但用户必须刷新页面才能看到结果。
- 创建作品和创建下一版本都是有超时的写请求，却没有稳定的客户端请求身份。服务端已经提交而响应丢失时，用户
  重试只会遇到 slug 冲突或 active workflow，无法恢复原始 draft 地址。
- slug 冲突已经有稳定领域错误码，但 browser presenter 把所有 `409` 合并成通用消息，表单无法把冲突定位到
  作品 ID 字段。
- editor shell 通过类型断言猜测并不存在的 `package.displayName` / `draft.basic.displayName`，实际长期退化为 slug；
  Review 还保留一层只做 re-export 的 diff 兼容入口，模糊 raw diff 与 review projection 的所有权。
- WebMCP provider 测试依赖固定的一秒等待动态 import，在完整测试负载下偶发超时，不能稳定证明真实工具注册完成。

本次修复要让这些入口重新服从现有 owner 和 current-only 契约，而不是在核心审核/发布流程旁新增通用收据系统、
生命周期状态机、兼容 reader 或后台同步器。

## [S2] One current Basic Information contract

- Authoring domain 拥有唯一的 Basic Information editor value 字段 schema/type：`version`、`displayName`、
  `summary`、`tags`。表单初始值、section mutation、server inspect 和 WebMCP input/output 都从该 owner 派生；
  HTTP envelope 保持既有 additive-field stripping，WebMCP 工具边界保持 strict，不得再声明一个近似字段结构。
- WebMCP `inspect_current_basic` 返回完整 current shape，`update_current_basic` 必须接收完整 current shape；
  missing/unknown/invalid/non-canonical tags 均在 Zod 边界失败关闭，不添加 optional fallback 或旧 shape reader。
- 工具更新继续走现有 coordinator、revision CAS、autosave/flush 和 section mutation，不增加 WebMCP 专属草稿状态。

## [S3] One editor lifecycle owner

- `DraftEditorProvider` 拥有当前 editor shell read model；shell 导航、authoring issue context 与
  `DraftWebMcpProvider` 消费同一个当前值。顶层不再从首次 RSC props 渲染一份永久快照，WebMCP 不再维护
  `submittedDraftId` 这类平行生命周期事实。
- 完成任何本地提交路径后，以权威 editor-shell GET 重新同步 owner；同页 release UI 与 WebMCP 提交使用同一
  refresh 行为。提交成功后导航和工具能力都必须立即反映 frozen / awaiting-review 状态。
- 已打开页面在重新获得焦点或网络恢复时重新读取 editor shell；只有短暂的 `approved` / `publishing` 状态使用
  有界轮询直到进入稳定状态。`draft`、`awaiting_review`、`rejected`、`published` 不维持空转轮询，不增加
  WebSocket、SSE、Queue、Cron 或第二套 workflow。
- editor read model 显式携带 draft-owned `displayName`，shell 直接读取该字段；不通过断言猜测 package 或 basic
  私有结构。服务端仍从现有 draft content 投影名称，不把可变名称错误下沉为 package identity。
- RSC editor props 只负责把真实页面导航或刷新得到的新快照交给 lifecycle owner；lifecycle 内部 validation
  状态迁移不得通过重挂整棵页面重新应用同一份初始 props。authoring issue context 在原位采纳 lifecycle validation，
  保留现有 run polling 与 findings owner，不新增第二套 editor/validation 状态机。

## [S4] Exactly replayable creation commands

- 初始作品和下一版本创建命令都携带必填 UUIDv7 `clientRequestId`。客户端为一次逻辑创建保留同一 ID；只有输入
  身份改变或成功导航后才换 ID，因此超时、网络中断、5xx 或响应解码不确定后再次点击会精确重放。
- 现有 `workshop_package_version_workflows` 继续拥有真实创建结果；窄作用域
  `workshop_package_creation_intents` 只拥有 `createdByProfileId + clientRequestId + commandHash` 与指向该结果的
  地址。相同 ID、相同命令在结果仍存活时返回原始 package/work item/draft 及 base release，相同 ID、不同命令
  稳定失败；不得增加通用幂等框架、复制结果 payload 或平行 workflow。
- 请求查重、命令比较和新 workflow 写入在同一数据库事务/锁顺序内完成。并发重复请求只能产生一套 package、
  workflow、draft 与 quota allocation；精确重放不会重新占用 quota，也不会绕过 package ownership 或 active
  workflow 规则。
- 未发布 package 的硬删除继续真正释放 Draft、quota 与 slug，同时通过 creation intent 的 `ON DELETE SET NULL`
  只清空结果地址并保留不可变请求身份。删除后到达的旧请求稳定返回 package 不再存在，不能重新创建已被作者
  删除的 aggregate；不得为了保留请求身份改成软删除或把 tombstone 伪装进 workflow。
- Workshop 尚未上线，命令 envelope、Drizzle schema、consolidated baseline、snapshots、producer、consumer
  与 fixture 原子更新为唯一 current shape；不增加 optional request ID、迁移、历史 reader、alias 或双写。
  本地实现不执行 Preview/Production rebaseline。

## [S5] Actionable creation errors

- browser error presenter 按稳定领域错误码解释冲突；`PACKAGE_SLUG_CONFLICT` 显示作品 ID 已占用，不再与其它
  `409` 共用笼统提示。
- 创建表单把 slug 冲突绑定到作品 ID 字段、使用可访问错误关联并把焦点移到该字段；修改 ID 后错误随新输入
  清除。其它服务端冲突仍通过现有 form status 呈现，不伪装为字段校验错误。
- 不确定 mutation 继续明确说明结果待确认，但保留创建请求身份；用户原地重试可以恢复已创建 draft，而不是
  要求猜测新 slug 或另建版本。

## [S6] Remove false boundaries and flaky timing

- Authoring raw draft diff 直接依赖 `content-diff` owner；Review 只拥有 review-bounded projection。删除仅做 re-export
  的 Review diff 兼容文件和 barrel export，所有真实消费者改为 concrete owner import。
- WebMCP provider 行为测试使用工具注册完成这一可观察事件作为同步点，不用任意全局 timeout 放宽断言；测试值
  使用真实 current Basic Information shape 并证明 tags inspect/update 保真。
- 不改变审核权限、submission snapshot、review mutation token/decision CAS、publication execution/Registry
  lease、object ledger、signed artifacts 或 Registry CAS；这些已经正确的核心 owner 只做回归验证。

## [S7] Verification and operational boundary

- 聚焦测试证明：Basic schema 单一且 WebMCP tags 保真；UI/WebMCP 提交都刷新唯一 lifecycle owner；focus/online
  与短暂 publication 状态刷新不会形成重复轮询；shell title 来自显式 read model；slug 冲突可访问且聚焦字段；
  初始/续版创建对顺序和并发重复请求精确重放、不同命令冲突且 quota 不重复。
- 更新 current database lineage 后运行 Workshop domain/component/request/integration tests、typecheck、lint、database
  contract/rebaseline/current-lineage、module boundaries、Workflow/Cloudflare provider suites、根级 `pnpm check`、
  必要 Cloudflare build 与 `git diff --check`。
- 冻结实现提交范围后，由全新 reviewer 分别检查 spec compliance、correctness/security/data integrity、codebase
  consistency 与新增复杂度是否合理；不得以测试通过替代审查，也不得保留未解决 critical finding。
- 回归测试必须使用真实 `DraftEditorShell`、`AuthoringIssuesProvider` 与 release workspace 组合，证明校验启动后的
  queued 状态在 editor-shell reload 后仍可见，并由现有 polling 测试继续证明 queued/running 到 terminal 的原位迁移；
  不以 mock 调用次数或手动刷新作为验收。
- 不 push、不部署、不发布，不写 Preview/Production Neon、R2、Registry、Queue 或 Workflow，不进行真实登录态、
  审核决定或 publication 操作。

## [S8] Out of Scope

- 不重写已经正确的 validation、submission、review decision 或 publication orchestration；
- 不增加通用 command bus、幂等中间件、通用 receipt/audit 系统、事件流或实时协作基础设施；
- 不把 editor lifecycle 扩展成通用缓存框架，不增加跨标签页同步或后台常驻 polling；
- 不改变公开 URL、auth/session、package slug 规则、审核权限或发布恢复策略；
- 不修改 validation API、Workflow、数据库或服务端 run 状态机，不以 `router.refresh()`、额外 timeout、重复查询层、
  新 context/store 或兼容分支掩盖客户端 owner 回退；
- 不执行远端数据库 rebaseline、部署、push 或真实发布验收。

## Tasks

- [x] T1: 统一 Basic Information current contract 与 WebMCP 工具 — acceptance: form、mutation、inspect/update 共用一份字段 schema/type，WebMCP strict 且 tags 完整保真，旧 shape 失败关闭且没有兼容 reader（covers: S2, S6, S7）
- [x] T2: 建立唯一 editor lifecycle owner 与显式标题投影 — acceptance: shell 与 WebMCP 消费同一 current editor；UI/WebMCP 提交后立即刷新，focus/online 和短暂发布状态按边界同步，displayName 不再靠断言猜测（covers: S3, S7; depends: T1）
- [x] T3: 为两类创建命令实现 current-only 精确重放 — acceptance: 相同 actor/request/command 顺序或并发重试返回同一创建结果且只占一次 quota；同一请求 ID 的不同命令稳定失败；聚合硬删除后旧请求不能复活作品；schema/baseline/snapshots 同步（covers: S4, S7）
- [x] T4: 提供作品 ID 冲突字段反馈并复用创建请求身份 — acceptance: slug 冲突聚焦并关联作品 ID 字段；不确定结果保留 request ID，修改创建身份后生成新 ID；续版入口使用同一逻辑（covers: S4, S5, S7; depends: T3）
- [x] T5: 删除 Review diff 假边界并稳定 WebMCP 行为测试 — acceptance: raw diff 直接从 content-diff owner 导入，Review 不再 re-export；测试等待真实注册事件并覆盖 current tags（covers: S6, S7; depends: T1）
- [x] T6: 完成全量验证与独立复杂度审查 — acceptance: 规格列出的聚焦/数据库/边界/构建验证有新鲜通过证据；fresh reviewer 分别确认规范、正确性、代码库一致性及复杂度合理，无未解决 critical finding（covers: S7, S8; depends: T1, T2, T3, T4, T5）
- [x] T7: 固化完整校验 live-state 回归 — acceptance: 真实 shell 组合在启动请求和 editor-shell reload 后持续显示 queued，而既有 polling 行为仍能迁移到 completed（covers: S3, S7）
- [x] T8: 消除旧 RSC 快照回写闭环 — acceptance: lifecycle validation 更新不再重挂 release leaf，issue context 原位采纳权威 editor validation，且不增加新 store、状态机、刷新或轮询层（covers: S3, S8; depends: T7）
- [x] T9: 验证并独立审查修复 — acceptance: 聚焦测试、Workshop typecheck/lint、相关边界检查及必要根级 gate 通过；fresh reviewer 分别确认规范、正确性、代码库一致性和新增复杂度合理，无过度设计或未解决 critical finding（covers: S7, S8; depends: T8）
