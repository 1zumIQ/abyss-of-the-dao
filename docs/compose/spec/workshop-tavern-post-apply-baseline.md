---
feature: workshop-tavern-post-apply-baseline
status: in-progress
updated: 2026-08-23
branch: dev-cf
commits: 16102558741cbe9e2a6ed8b49aa714c2c6814624..<pending>
---

# Workshop Tavern 应用后基线闭环

## Report

## [S1] Problem

Workshop 从一次 Tavern capture 建立本地 actual/proposal 后，可以修改开关、生成计划并成功
写入 Tavern。成功响应目前只回显本轮旧 capture 的 `snapshotId`；Provider 随后清空该 ID，
再用 `accept-current-state` 仅清除 Worker 的撤销栈。这个动作没有 Tavern 最终 readback bytes，
因此无法重建真实 actual、CardManifest binding、package recognition、content baseline 和下一轮
CAS 基线。

结果是一次成功应用后，用户仍会看到可执行的“应用到 Tavern”，但第二次修改后没有可供
prepare 使用的 Tavern snapshot。点击应用会在 Provider 内直接降级成“检查没有完成，部分
内容加载失败，请重试”，不会产生 Console 异常；与此同时 Worker 还可能持有旧 actual 与
“已接受” proposal 的混合状态。重新读取路径也忽略 `importTavernSnapshot()` 的 `false`
结果，无法准确表达读取已完成但本地检查失败。

## [S2] Final readback is the next baseline

- Tavern Controller 继续在首次写入前用原 capture 做完整 CAS，并在写入后完成现有 final
  capture 与严格 readback 验证。成功 result 同时携带原 `sourceSnapshotId`、final capture 的
  `snapshotId` 与 canonical `snapshotBytes`；原 ID 只证明被应用计划的因果身份，final ID/bytes
  是下一轮真实状态。Controller 的 action outcome replay 保存并重放同一份有界 final snapshot。
- session-scoped Workshop Tavern Envelope 按 pre-launch current-only 规则原子重基线；
  Workshop、Scripts 与共享 codec 只读写最终合同，不增加历史 reader、迁移、alias、双写或
  兼容分支。host 转发 final snapshot bytes 时使用 transferable buffer。
- Provider 只有在 bridge apply 成功、`sourceSnapshotId` 与 prepared snapshot 匹配、会话与
  bridge 仍 current 后，才通过现有 `importTavernSnapshot` pipeline 导入 final snapshot。
  导入会原子替换 Worker 的 snapshot/actual/binding/recognition/content/undo 和 package intent
  基线，并继续复用已有 ReleaseDocument hydration；成功后 final snapshot 立即成为下一次
  prepare 的 CAS 基线。
- 删除 `accept-current-state` Worker action、session API 和仅清 history 的 domain helper。
  Tavern 最终 readback import 成为应用后基线提交的唯一 owner；普通“重置全部调整”仍只重置
  尚未应用的本地历史。

## [S3] Capability and failure behavior

- Preview context 显式投影“当前是否持有可 prepare 的 Tavern snapshot”。Picker 只在 bridge
  ready、检查结果可应用且该 capability 为真时显示“应用到 Tavern”；不能从 verdict 猜测
  snapshot availability，也不能把缺少基线呈现成内容加载失败。
- capture 后若 `importTavernSnapshot()` 返回 `false`，Picker 将本次读取视为失败，并保留
  Provider 已分类的安全错误；不得表现为读取成功或继续开放 apply。
- Tavern durable apply 成功但 final snapshot 的本地导入失败时，不能把已经完成的写入宣称为
  apply failure。Provider 清除本地 Tavern capability 与 prepared state，显示固定的“已应用，
  需要重新读取”反馈；用户重新读取成功后恢复 apply capability。未知 apply outcome、partial
  apply、stale、ownership、artifact 与 session invalidation 继续使用既有失败合同。

## [S4] Regression boundaries

- 共享 codec 测试证明 apply result 的两个 snapshot identity 与有界 transferable final bytes，
  并拒绝缺字段、旧形状和 future Envelope。
- Scripts Controller 测试证明成功 result 使用 final capture bytes、outcome replay 保持相同
  bytes，且写前 CAS/readback/failure 语义不变。
- Workshop bridge/provider/Worker 测试覆盖：首次 capture → 修改 → apply → final readback import
  → 再次修改或恢复默认 → prepare 可用；final import 失败明确要求重新读取；没有 snapshot 时
  UI 不提供保证失败的 apply 动作；capture import 的 `false` 不被吞掉。
- 测试只断言公开协议、状态转换和可访问 UI 反馈，不断言私有字段、mock choreography 或精确
  文案全文。

## [S5] Out of Scope

- 不放宽 Tavern CAS、ownership、resource limit、final readback 或 durable ledger 的历史读取。
- 不改变 `.dymod`、Registry、数据库、R2、发布、部署或远程状态。
- 不自动处理角色切换，不持久化 Workshop 预览历史，不增加 redo，也不让旧 snapshot 继续生成
  新 plan。
- 不承诺真实 SillyTavern/JS-Slash-Runner 宿主验收；本地交付以共享 codec、Controller、Worker、
  Provider 与 UI 的完整 fixture 链为证据。

## Tasks

- [ ] T1: 重基线 Tavern apply success result — acceptance: result 同时证明 source capture identity
  并传输 final readback snapshot；Controller replay 与 host transfer 保持同一份有界 bytes，旧
  result 形状失败关闭 (covers: S2, S4)
- [ ] T2: 以 final snapshot import 替换虚假 accept action — acceptance: apply 成功后 Worker 的
  actual/binding/recognition/content/history 来自 final readback，`accept-current-state` 从 domain、
  Worker protocol、session 与 Provider 完整删除 (covers: S2; depends: T1)
- [ ] T3: 收紧 snapshot capability 与失败反馈 — acceptance: 无 snapshot 时不显示可执行 apply；
  capture import false 明确失败；durable apply 后 final import 失败显示已应用但需重新读取，重新
  capture 成功后恢复 capability (covers: S3; depends: T2)
- [ ] T4: 补齐端到端领域回归与静态门禁 — acceptance: 首次应用后再次修改/恢复默认可继续
  prepare，无通用 check-incomplete 降级；相关 codec、Controller、bridge、Worker、Provider、UI
  测试及 Workshop/Scripts/Catalog typecheck、lint 和模块边界通过 (covers: S4; depends: T1, T2, T3)
