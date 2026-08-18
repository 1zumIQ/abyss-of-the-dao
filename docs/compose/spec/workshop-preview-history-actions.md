---
feature: workshop-preview-history-actions
status: in-progress
updated: 2026-08-18
branch: dev-cf
commits: 7a09136822abad7455380bdc742f6d7bac406106..HEAD
---

# Workshop 预览历史操作

## Report

## [S1] Problem

Workshop 嵌入设置页当前只提供逐步撤销，并为撤销使用了通常表示重置的
`RotateCcw` 图标。用户无法一次回退本次预览会话中的全部修改；确认应用成功后，旧的
撤销栈仍然保留，也会让已经写入 Tavern 的状态看起来仍可回退。

## [S2] Design

- 历史状态继续由 Local Preview Worker 单独拥有。逐步撤销、回退全部修改和接受当前
  状态为新基线都作为一次原子 Worker action 执行，共用现有 action revision、过期检查、
  checkpoint 回滚和结构化错误边界；React 层不循环发送多个撤销请求。
- “撤销调整”只回退最近一帧，使用 `Undo2` 图标并继续显示剩余历史深度；“重置全部调整”
  使用 `RotateCcw` 图标，将所有历史帧按逆序恢复并把历史深度归零。两者仅在存在历史时
  显示，并共同服从 busy、只读和检查中禁用规则。
- Tavern 确认应用只有在 bridge 返回成功、结果身份校验通过且 action 仍属于当前会话后，
  才接受当前 Worker 状态为新基线并清空历史。清理历史失败时整个 UI action 报失败，
  保留可诊断错误；Tavern 应用失败、失效或取消时不清理历史。
- Local Preview Worker 与其浏览器 session 属于同一构建产物，协议 writer/reader 原子升级
  到当前最终形态，不新增历史 reader 或兼容分支。

## [S3] Out of Scope

- 不新增 redo、不持久化预览历史，也不改变读取角色、求解、准备应用或 Tavern 写入语义。
- 不改变已应用 Tavern 内容的远程回滚能力；“重置全部调整”只作用于尚未确认应用的本地
  预览会话。
- 不修改其他 Workshop 或 Wiki 页面中 `RotateCcw` 的使用。

## Tasks

- [ ] T1: 扩展 Worker 历史 action 并贯通 session/provider — acceptance: 一次重置请求回退
  全部可撤销修改且深度归零；一次接受基线请求保留当前可见状态并仅清空历史；无历史撤销
  继续失败关闭 (covers: S2)
- [ ] T2: 重组预览历史按钮语义 — acceptance: 有历史时同时显示可访问的逐步撤销与全部
  重置按钮，分别使用 Undo2 与 RotateCcw；无历史时两者均不显示，禁用规则保持一致
  (covers: S2; depends: T1)
- [ ] T3: 在 Tavern 应用成功边界接受新基线 — acceptance: 仅成功且身份校验通过的应用会
  清空历史；失败或取消保留历史，清理失败不报告整体成功 (covers: S2; depends: T1)
- [ ] T4: 增加行为回归测试 — acceptance: Worker、session/provider、操作按钮和应用流程分别
  在最窄公开边界证明回退全部、接受基线、图标语义及成功/失败后的历史行为 (covers: S2;
  depends: T1, T2, T3)
