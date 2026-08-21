---
feature: workshop-publication-runtime-failure-diagnostics
status: in-progress
updated: 2026-08-21
branch: preview-cf
commits: 670cebb51e3c2931425297b98578b5790343d954..4e72f42947772240d55ae1f562b708aae52e386b
---

# Workshop Publication Runtime Failure Diagnostics

## Report

**What was built** — Workshop publication dispatch 现在把 Development 与部署环境的执行所有权明确
分开：当 `DAOYUAN_ENVIRONMENT=development` 时，publication 在调用 provider 前由现有 dispatch
persistence 原子结束为 `PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED`，不会创建本地模拟
Workflow，也不会留下自动 dispatch 循环；该 attempt 仍允许操作者从已部署 Preview Workshop 人工
重试。Development validation、Preview publication 与 Production publication 保持原有 provider start
和 acknowledgement 行为。

publication Workflow owner 现在将已完成领域失败持久化的 authentic terminal error 投影为
`PublicationWorkflowTerminalError`，将领域终态路径之外的 runtime/adapter escape 投影为固定、无
敏感信息的 `PublicationWorkflowRuntimeError / PUBLICATION_WORKFLOW_RUNTIME_FAILED`。审核详情和任务
列表复用同一个 failure presentation；`running && canRetry` 明确显示“等待重试”和
`PUBLICATION_EXECUTION_LEASE_EXPIRED`，不再伪装成普通“发布中”，也不伪造数据库 failure。

**Verification** — 测试先证明旧行为失败，再完成修复。Workshop 最终单元套件为 491 文件、
3763/3763 测试；Workflow 8/8、Cloudflare Workers 18/18。新增 PGlite 集成测试证明 Development
publication 不调用 provider、原子持久化独立失败并保持人工重试；表驱动 service 测试证明 Preview 与
Production publication 仍启动并 acknowledge provider run。Workshop 四套 TypeScript、完整 ESLint、
3414 个 production source 模块边界和根 Cloudflare 5/5 build 通过；两次实现提交钩子均为 42/42
affected tasks。

真实本地审核页只读验证了当前卡住记录：详情与列表均呈现“等待重试”、alert、
`PUBLICATION_EXECUTION_LEASE_EXPIRED · 基础设施 · 可重试`，尝试 ID 和时间仍完整。首次独立审查提出
一个 Medium 测试缺口（缺少 Preview/Production publication 正向边界），补齐后复核为 No findings。
全程未点击重试、未修改 Preview Neon/R2/Registry/Workflow、未部署、未 push。

**Journey log**

1. 用户给出的 ID 是 attempt ID，不是 release publication ID；只读数据库追踪到三个对象均 verified、
   Registry generation 2 snapshot 已 ready，但 current pointer 与最终事务尚未完成。
2. publication 与 attempt 的执行租约已过期，Local Explorer 只剩不可用业务 ID 描述的 `Unknown`
   orphan；这证明本地模拟 Workflow 已丢失，而远端持久 ledger 仍停在 running。
3. 根因不是普通 publication 领域失败：正常失败会先记录 attempt failure，再抛 authentic terminal
   error；本次异常逃出了该路径，所以旧日志只能得到 `UnknownFailure`，页面也没有 failure 可显示。
4. `canRetry` 已是数据库时钟证明执行租约过期的浏览器契约；直接复用这一事实即可呈现 runtime
   attention，不需要新增 API、定时器、UA 分支或后台 reconciliation。
5. 当前记录的真正恢复仍需代码部署后从 Preview Workshop 人工重试，由 Registry owner 对 ready
   snapshot 做 pointer reconciliation 与最终事务；本次本地交付没有扩张到该远端写操作。

## [S1] Problem

Workshop Development 把 Cloudflare Workflow 保存在本地模拟 runtime，却让 Workflow step 操作
持久的 Preview Neon 与远端 R2。dev server 热重载、重启或本地 Workflow 状态损坏后，远端
publication ledger 仍可能停在 `running`，但本地实例已不可恢复。本次实例
`publication-01a02287-3136-74d2-b840-515bec75a191` 已出现该错配：publication 执行租约过期，
三个发布对象均已验证，Registry generation 2 snapshot 已为 `ready`，但 current pointer 与最终事务
尚未完成；Local Explorer 只剩一个无法解析业务实例 ID 的 `Unknown` orphan。

现有页面把数据库状态继续显示为“发布中”，虽然 `canRetry` 已由数据库时钟证明租约过期；同时
Workflow 顶层只认识已持久化的 `PublicationWorkflowTerminalError`，runtime 在领域失败记录之外
中断时统一记录 `UnknownFailure`。操作者因此既看不到需要重试的原因，也无法区分领域终态失败与
Workflow runtime 中断。

## [S2] Development publication execution boundary

Development 不再启动 publication Workflow。workflow dispatch service 在 provider 调用前根据明确的
`DAOYUAN_ENVIRONMENT=development` 与 `work.kind=publication` 选择稳定的 terminal environment
failure；它通过现有 dispatch persistence 原子结束 pending attempt，不创建本地 Workflow，也不留下
自动 reconciliation 会反复领取的 pending work。

该失败投影为独立的 publication failure code
`PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED`、classification `workflow_start`、可重试，并使用
安全提示说明 publication 必须从已部署 Preview Workshop 发起。这里的“可重试”表示同一持久记录可由
正确的已部署环境创建新 attempt，不表示 Development 会自动重试。Preview、Production、非
development 环境以及 validation dispatch 保持现有 provider 行为。

dispatch failure contract 是 Workshop-only persisted state；Workshop 未上线，producer、storage 与
consumer 在同一 checkout 原子更新，因此直接 rebaseline 当前 v1 code/classification 集合，不增加
历史 reader、migration、alias 或双写。

## [S3] Reviewer-visible interrupted execution

详情页和发布任务列表复用一个小型 presentation helper 与 failure notice 组件。已持久化为 `failed` 的
attempt 继续显示其真实 `failure`；`running && canRetry` 不伪造持久化 failure，而是单独显示
`PUBLICATION_EXECUTION_LEASE_EXPIRED` 的 runtime attention，明确表示数据库租约已过期、Workflow
没有完成持久化终态、操作者可以安全重试。该状态的 badge 不再展示为普通“发布中”。

presentation 只消费现有 browser contract；不增加 API/schema 版本，不把 provider 原始异常、stack、
Workflow payload、对象路径或凭据发送给浏览器。测试通过 role/name 与稳定 failure code 验证操作者
可见行为，不断言内部 DOM、class 或完整文案。

## [S4] Observability ownership

publication Workflow 顶层 projector 继续优先返回 authentic
`PublicationWorkflowTerminalError` 的 code、classification、phase 与 retryability。其它从该明确
owner boundary 逃逸的异常统一投影为 `PublicationWorkflowRuntimeError`，code 固定为
`PUBLICATION_WORKFLOW_RUNTIME_FAILED`；它只表示 Workflow 未走完领域终态记录路径，不猜测具体
provider cause，也不包含 message、stack、cause、input 或运行身份。

因此日志可以区分“已分类并持久化的 publication 终态失败”与“Workflow runtime/adapter 在领域路径
之外中断”，未知来源在其它 observability owner 仍保持 `UnknownFailure`。本次已有日志与数据库记录
不会被本地代码回写。

## [S5] Verification and recovery boundary

回归测试覆盖 Development publication 不调用 provider 且落为独立 terminal failure、validation 与
deployed publication 行为不变、Workflow 两种 error projection，以及列表/详情对过期租约和真实失败
的不同展示。验证运行定向 Vitest、Workshop typecheck/lint、模块边界和 Cloudflare build；不点击当前
记录的重试、不启动新 publication、不修改 Preview Neon/R2/Registry/Workflow、不部署或 push。

当前卡住记录的恢复属于独立远端写操作：代码交付后应从已部署 Preview Workshop 发起人工重试，让
Registry 从 ready snapshot 执行 pointer reconciliation 与最终事务；本功能不会自动替操作者执行。

## [S6] Out of Scope

- 不通过 Cloudflare REST API 从 Development 远程代发 Workflow，也不增加控制面 token 权限。
- 不尝试修补或迁移 Cloudflare Local Workflows 的 orphan storage。
- 不改变 publication lease、Registry CAS/finalization、手工重试或 cleanup 语义。
- 不把 runtime attention 持久化为虚假的 attempt failure，也不在只读状态 API 中执行 reconciliation。
- 不执行当前卡住记录的重试、清理、数据库更新、R2 写入、Registry publish 或部署。

## [S7] Post-CAS retry finalization time ownership

Registry `publishedAt` 是在外部 current-pointer CAS 之前冻结并进入签名内容的业务时间；它继续只用于
Package Release、Release authoring snapshot 与 package 首次发布时间。publication attempt、authoring
workflow 和 publication ledger 的完成/更新时间属于最终数据库提交事务，由各自数据库 guard 或写入
语句使用数据库时钟产生，并保持 `publishedAt <= workflow completedAt <= publication updatedAt <= attempt
finishedAt` 的单调闭包；不能在人工重试恢复时回填为早于 retry attempt 创建/开始时间的冻结业务时间。

当外部 CAS 已提交而数据库最终事务尚未提交时，新的人工重试必须能够用原 Registry request 与 ready
snapshot 恢复成功；测试使用冻结发布时间早于 takeover attempt 的真实时序，证明最终状态原子提交且
attempt 时间保持单调。错误投影仍不得暴露底层 PostgreSQL 约束或异常详情。

## Tasks

- [x] T1: 收敛 Development publication dispatch 边界 — acceptance: Development publication 在 provider
  前结束为 `PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED` 且允许从已部署环境人工重试，provider
  未调用；validation 与 deployed publication 保持现有启动行为 (covers: S2, S5)
- [x] T2: 区分 Workflow terminal 与 runtime failure 日志 — acceptance: authentic terminal error 保留
  既有分类，owner boundary 的其它异常稳定投影为无敏感信息的
  `PUBLICATION_WORKFLOW_RUNTIME_FAILED`，其它 observability owner 不受影响 (covers: S4, S5)
- [x] T3: 复用操作者可见的 failure presentation — acceptance: 详情页和任务列表把
  `running && canRetry` 显示为执行租约已过期并提供稳定 code，持久化 failed attempt 仍显示真实
  failure，两者视觉与语义可区分 (covers: S1, S3, S5; depends: T1)
- [x] T4: 完成定向与静态验证 — acceptance: 相关 dispatch、workflow、UI 回归测试以及 Workshop
  typecheck/lint、模块边界和 Cloudflare build 通过，且未执行任何远端写入 (covers: S5, S6;
  depends: T1, T2, T3)
- [ ] T5: 修复 post-CAS takeover 的完成时间所有权 — acceptance: 冻结发布时间早于人工重试时，
  Registry 恢复事务仍能原子完成，Release 保留冻结业务时间，attempt/workflow/publication 使用数据库
  拥有的最终事务时间且不违反时间单调性 (covers: S7; depends: T4)
