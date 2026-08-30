---
feature: workshop-builtin-regex-change
status: delivered
updated: 2026-08-18
branch: dev-cf
commits: abc07e745..5f46a7a0e
---

# Workshop Built-in Regex Change

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### What shipped

- 将 Tavern apply plan 原子重基线为可复用的 `builtinRegexChanges`，统一表达普通角色卡 Regex
  开关与八成员角色池实现切换；完整识别继续验证所有条目，计划只为实际变化生成写入。
- Scripts Controller 对点名 Regex 完成唯一物理身份、prepare 初态、整表 CAS、一次性 apply 和完整
  readback；计划失败拆分为稳定且不泄露条目数据的 reason，准备界面复用统一 diff 摘要。
- Worldbook 写入确认与本次原始目标精确关联，忽略首次创建空事件和写后同名旧事件，并在目标事件后
  绕过 cache 做服务端非 2xx 与原始 JSON 校验，继续保持 fail-closed。

### Verification

- 相关协议、Workshop 计划/摘要及 Scripts Controller/持久化共 58 个回归测试通过；新增覆盖 0 项、
  桃幽、普通 Regex、组合变化、Regex 漂移、重复身份、角色池双向切换及 Worldbook 并发事件。
- `pnpm check` 通过（43/43 tasks；Scripts 45 files / 410 tests；Workshop 476 files / 3652 tests，
  另含 8 个 workflow 与 15 个 Workers 测试）；module boundaries 通过 3406 个 production sources。
- `pnpm build:cloudflare` 与 `pnpm build:vercel` 均通过（各 5/5 tasks）。
- Chrome/SillyTavern v5.3 真实流程完成启用桃幽、整页重载确认、停用桃幽、再次整页重载确认；最终
  桃幽停用，普通 Regex 两页状态未被意外修改，0 项准备显示准确摘要。独立复核 critical 清零。

### Journey

- 根因不是桃幽本身，而是计划器在统一变化判断前拒绝未变化的普通 Regex，且协议没有普通 Regex
  变更类型；修复收敛到既有识别、绑定、计划和 Controller 边界。
- 独立复核进一步发现 Worldbook 首次创建事件、非 2xx 假事件及写后同名旧事件可能导致假成功；
  最终以宿主 cache 中本次转换后原始目标关联事件，再用服务端直读完成持久化确认。
- 未引入通用 mutation 框架、兼容适配器或无关重构，也未 push、部署或发布任何产物。

## [S1] Problem

Workshop 的 Tavern 应用计划把角色卡内置 Regex 只建模为角色池的八成员实现替换，普通
Regex 没有可写计划类型。计划生成器又在判断条目是否变化之前拒绝所有非实现组 Regex，
因此 v5.3 中即使只停用 Worldbook 条目“桃幽”，未变化的“基础正则”也会使整个计划以
笼统的 `plan-invalid` 失败；停用普通 Regex 本身同样无法形成安全写入。

现有角色池替换路径已具备物理身份、prepare、CAS、批量写入和 readback 基础，但模型把
“实现替换”与“单条 Regex 变化”绑死，且曾容忍 prepare 后的 Regex enabled 漂移。准备完成
界面只显示计划哈希，没有复用已存在的统一 diff 摘要；Worker 也把不同计划失败折叠为一条
内部错误文案，无法安全定位失败边界。

## [S2] Design

### [S2.1] Unified built-in Regex change contract

将共享 Tavern 应用计划中的 `builtinRegexReplacements` 原子重基线为
`builtinRegexChanges`。每个元素描述一个物理角色卡 Regex：snapshot source ID、稳定的
Regex ID 与脚本名、源/目标 manifest entry ID、初始 enabled 与可观察内容、目标 enabled
与可观察内容，以及可空的角色池实现切换上下文。

普通 Regex 开关变化使用相同 entry ID、相同可观察内容和不同 enabled；角色池实现变化使用
相同 enabled、不同可观察内容和非空实现上下文。协议拒绝 no-op、混合修改内容与开关的普通
变化、破坏已审源/目标关系的实现变化、重复 source ID、Regex ID 或脚本名，以及不是恰好
八个已审成员的实现组。Workshop 尚未发布，按既有 Tavern Envelope 例外同步更新 Workshop、
Scripts 与共享 codec，不保留双版本适配器。

### [S2.2] Recognition and change planning boundary

完整角色卡识别继续由现有 snapshot projection、CardManifest binding 与实现组识别负责：全部
source-backed 条目仍按 ID、名称、内容和 enabled 形成 exact/modified/ambiguous 等事实，角色池
继续验证唯一物理 locator 和八成员结构。计划生成器不复制识别逻辑。

计划生成器先对 manifest 条目的识别初态与 proposal 目标态作统一变化判断；相同状态立即视为
无操作，既不生成写入，也不因其条目类型阻塞其他变化。只有实际变化才按普通 Worldbook、普通
Regex 或角色池实现切换分流，并要求该变化具备 exact binding。普通 Regex 从已识别的 snapshot
source 生成一个 `builtinRegexChange`；角色池实现选择生成同一模型的八个变化。任何真实变化
缺少精确身份都 fail closed，不以 `continue` 丢弃。

初次读取由 actual state 直接生成的 proposal 合法处于 `unchecked`：它尚未包含需要 resolver
确认的用户意图，但已经通过完整角色卡识别与 valid verdict。计划边界因此接受 `unchecked` 与
`resolved` 两种安全状态，并继续拒绝 `unsatisfiable`/`incomplete`；包计划仍逐项核对 Index 与
hydrated ReleaseDocument，不把“未运行 solver”误判成 0 项调整失败。

### [S2.3] Controller safety and observability

Scripts prepare 对每个 `builtinRegexChange` 校验 source ID 属于本次 snapshot、物理 ID 与脚本名
在整份角色卡 Regex 中各自唯一、初态 enabled 与可观察内容精确匹配、目标不是 Workshop 管理
Regex，且所有计划操作互不重叠。prepare 后 apply 重新捕获完整状态并按 snapshot hash 与 ledger
revision 做 CAS；任意 Regex enabled、内容、ID、脚本名或顺序漂移均在首次写入前返回 stale。

通过现有整数组替换 adapter 一次生成目标 Regex 列表，只改计划点名的物理 Regex，保留无关
Regex 的完整对象与顺序。写入后立即读取完整角色卡 Regex 并与目标列表相等比较，最终 capture
再次验证所有 built-in Regex 目标和 Workshop ledger；成功 result 回显 prepare 所绑定的
snapshot ID 供 Workshop 关联本次动作，Controller 内部保留新 capture 只作为后续权威状态。
任一不一致继续按现有 partial/fail-closed 语义处理。

Tavern Helper 的 Worldbook replace API 会先更新内存 cache、再延迟持久化；仅做立即 readback
会产生可通过同会话校验、却在宿主重载后回退的假成功。首次创建同名书时还会在目标内容保存前
发出空书事件，宿主持久化函数也可能在写请求非 2xx 时照常发事件。bootstrap 因此在发起 replace
前订阅精确书名的 `worldinfo_updated`；replace 返回后立即从 SillyTavern cache 捕获本次调用已经
转换完成的目标原始数据，只接受与该目标精确一致的同名事件，因此写入前的空书事件及写入后才完成
的旧并发事件都不会提前确认。收到目标事件后，再用 SillyTavern 请求头绕过 cache 直接读取
`/api/worldinfo/get`，要求响应成功且服务端原始 JSON 与目标事件精确一致，才让 Controller 进入
其既有规范化 readback。超时、非 2xx、订阅异常或内容不一致全部失败关闭。该确认只收紧既有
adapter 的提交边界，不改变写入顺序、Worldbook 内容模型或 mutation latch。

Tavern apply Worker 保留顶层可控错误响应，但把 `plan-invalid` 补充为稳定的安全 reason：
`card-recognition-invalid`、`proposal-plan-invalid`、`package-plan-invalid`、
`builtin-regex-change-invalid`、`primary-switch-change-invalid` 或 `plan-contract-invalid`。
reason 穿过 client error 分类进入可观测报告 code，不携带 entry ID、脚本名、正文或原始异常；
用户提示区分“当前角色卡条目无法形成精确计划”与自动检查引擎运行异常。

### [S2.4] Prepared summary and verification boundary

准备成功后复用当前统一 diff 的 `accessibleText` 显示本次调整摘要，并继续显示截断计划哈希；不在
Controller 或协议中维护第二份易漂移的 UI 计数。零项调整显示“当前没有准备中的调整”，桃幽与
普通 Regex 同改时显示现有统一 diff 计算出的节点数和条目数。
新的 prepare 会清空上一轮 apply 的阶段状态，避免成功写入后的 `verifying` 文案遮住下一份摘要。

回归使用接近 v5.3 的最小代表结构：required 零成员 core、一个 primary Worldbook 角色条目、
一个普通内置 Regex，以及已有的八成员角色池 fixture。覆盖零项调整、仅桃幽、仅普通 Regex、
二者同时修改、prepare 后 Regex 漂移、重复 Regex ID/脚本名、原版与 Workshop 角色池双向切换。
测试只保留验证行为所需的少量条目，不复制生产角色卡或把生产实现写进断言。

真实验收在本地 Chrome/SillyTavern 中完成：准备摘要与 proposal 一致；应用后桃幽为停用；无关
普通 Regex 保持原样；目标普通 Regex 精确写入；重新读取角色及整页重载 SillyTavern 后 Workshop
显示的 actual/proposal 状态与持久化结果完全一致。

## [S3] Out of Scope

- 不引入通用 mutation 框架、命令总线、兼容 adapter 或新的持久化层。
- 不修改 package ledger 所有权、dymod artifact 下载、Worldbook 写入顺序或 mutation latch。
- 不放宽 CardManifest、角色池已审关系、snapshot coverage、valid verdict 或 prepare/apply 安全门槛。
- 不复制完整 v5.3 生产 manifest/source.json 到测试，也不增加只验证私有 helper 或 mock 调用次数的测试。
- 不 push、部署或发布 Scripts/Workshop 产物。

## Tasks

- [x] T1: 重基线共享 `builtinRegexChange` schema 与 codec — acceptance: 普通开关和八成员实现切换均可表达，no-op、非法关系及重复物理身份在协议边界失败关闭 (covers: S2.1)
- [x] T2: 重构 Workshop 计划生成与安全 reason — acceptance: 只对实际变化分流；零项、桃幽、普通 Regex、组合变化和角色池双向切换生成精确计划；失败返回稳定且无敏感内容的 reason (covers: S2.2, S2.3; depends: T1)
- [x] T3: 扩展 Scripts Controller 的 Regex prepare/CAS/apply/readback，并收紧 Worldbook 持久化确认 — acceptance: 只修改点名 Regex，重复 ID/脚本名与 prepare 后任意 Regex 漂移在首次写入前拒绝；Worldbook 写入忽略首次创建早期事件和写后同名旧事件，只在目标事件后通过服务端原始回读确认；最终读取与宿主重载后均精确一致 (covers: S2.3; depends: T1)
- [x] T4: 在准备态显示统一 diff 摘要并改善错误提示 — acceptance: 成功准备显示准确的零项或多项摘要；计划识别失败不再冒充自动检查引擎故障且报告只含稳定 reason (covers: S2.3, S2.4; depends: T2)
- [x] T5: 完成窄层、跨工作区与真实 Tavern 验收 — acceptance: 代表性回归、相关类型/静态检查通过；Chrome 中实际写入并重新读取证明桃幽、目标 Regex 与无关 Regex 状态精确 (covers: S2.4; depends: T2, T3, T4)
