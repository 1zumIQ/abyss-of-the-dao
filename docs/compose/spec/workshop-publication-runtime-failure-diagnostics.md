---
feature: workshop-publication-runtime-failure-diagnostics
status: in-progress
updated: 2026-08-21
branch: codex/fix-workshop-publication-diagnostics
commits: 670cebb51e3c2931425297b98578b5790343d954..HEAD
---

# Workshop Publication Runtime Failure Diagnostics

## Report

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

## Tasks

- [ ] T1: 收敛 Development publication dispatch 边界 — acceptance: Development publication 在 provider
  前结束为 `PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED` 且允许从已部署环境人工重试，provider
  未调用；validation 与 deployed publication 保持现有启动行为 (covers: S2, S5)
- [ ] T2: 区分 Workflow terminal 与 runtime failure 日志 — acceptance: authentic terminal error 保留
  既有分类，owner boundary 的其它异常稳定投影为无敏感信息的
  `PUBLICATION_WORKFLOW_RUNTIME_FAILED`，其它 observability owner 不受影响 (covers: S4, S5)
- [ ] T3: 复用操作者可见的 failure presentation — acceptance: 详情页和任务列表把
  `running && canRetry` 显示为执行租约已过期并提供稳定 code，持久化 failed attempt 仍显示真实
  failure，两者视觉与语义可区分 (covers: S1, S3, S5; depends: T1)
- [ ] T4: 完成定向与静态验证 — acceptance: 相关 dispatch、workflow、UI 回归测试以及 Workshop
  typecheck/lint、模块边界和 Cloudflare build 通过，且未执行任何远端写入 (covers: S5, S6;
  depends: T1, T2, T3)
