---
feature: workshop-preview-history-actions
status: delivered
updated: 2026-08-18
branch: dev-cf
commits: 7a09136822abad7455380bdc742f6d7bac406106..13b8032c1
---

# Workshop 预览历史操作

## Report

### What was built

Local Preview Worker 现在统一拥有三类历史动作：逐步撤销、一次性重置全部修改，以及在应用
成功后接受当前状态为新基线。重置全部修改在单次 Worker action 内原子完成；接受新基线会
保留已应用 entries、按其摘要提交 owner 参与状态并清空撤销历史，因此全关节点此时才退出
活动图。对应的浏览器 session/provider 接口与 Worker 协议一起升级到当前版本。

嵌入设置页在存在历史时同时提供“撤销调整”和“重置全部调整”。前者使用 `Undo2` 并保留
历史深度提示，后者使用 `RotateCcw`；两个动作复用相同的忙碌、只读与检查中禁用条件。

Tavern 确认应用仅在 bridge 成功、返回身份匹配且 action 仍属于当前会话后接受新基线。
bridge 失败、过期或接受基线失败都不会误报整体成功，并继续通过现有错误边界提供反馈。

### Verification

- 定向行为测试：3 个补充测试文件、50 个测试通过；更早的相关 8 个文件、132 个测试通过。
- `pnpm --filter @daoyuan/workshop lint`：通过。
- `pnpm --filter @daoyuan/workshop typecheck`：通过。
- 提交门禁 affected tasks：42/42 通过。
- Workshop 全量测试：477 个单元测试文件、3662 个测试，8 个 workflow 测试和 15 个
  Workers 测试全部通过。
- Module boundaries：3398 个 production sources 通过。
- `git diff --check 7a09136822abad7455380bdc742f6d7bac406106..13b8032c1 --`：通过。
- 独立审查：PASS，无 critical findings。未进行浏览器验证；本次交互、provider 与 Worker
  行为已在各自最窄公开边界覆盖。

### Journey log

1. 从现有 Worker 撤销栈的所有权出发，将“全部重置”和“接受当前基线”设计为同一 action
   模型中的两个显式动作，避免 React 层循环撤销或维护第二份历史。
2. 将跨线程协议、session、provider 和按钮语义原子升级，并让 Tavern 成功路径在完整身份
   与 currentness 校验之后才清理历史。
3. 首轮独立审查发现公开 provider 编排、图标语义和空历史恢复能力缺少直接回归证据；随后
   在最窄公开边界补齐测试，没有引入测试专用生产接口。
4. 最终实现、完整测试门禁和复审均通过，已审查范围固定为
   `7a09136822abad7455380bdc742f6d7bac406106..13b8032c1`。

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
  才接受当前 Worker 状态为新基线、按已应用 entries 汇总 owner 参与状态并清空历史。接受
  基线失败时整个 UI action 报失败，
  保留可诊断错误；Tavern 应用失败、失效或取消时不清理历史。
- Local Preview Worker 与其浏览器 session 属于同一构建产物，协议 writer/reader 原子升级
  到当前最终形态，不新增历史 reader 或兼容分支。

## [S3] Out of Scope

- 不新增 redo、不持久化预览历史，也不改变读取角色、求解、准备应用或 Tavern 写入语义。
- 不改变已应用 Tavern 内容的远程回滚能力；“重置全部调整”只作用于尚未确认应用的本地
  预览会话。
- 不修改其他 Workshop 或 Wiki 页面中 `RotateCcw` 的使用。

## Tasks

- [x] T1: 扩展 Worker 历史 action 并贯通 session/provider — acceptance: 一次重置请求回退
  全部可撤销修改且深度归零；一次接受基线请求保留已应用 entries、提交其 owner 参与状态并
  清空历史；无历史撤销继续失败关闭 (covers: S2)
- [x] T2: 重组预览历史按钮语义 — acceptance: 有历史时同时显示可访问的逐步撤销与全部
  重置按钮，分别使用 Undo2 与 RotateCcw；无历史时两者均不显示，禁用规则保持一致
  (covers: S2; depends: T1)
- [x] T3: 在 Tavern 应用成功边界接受新基线 — acceptance: 仅成功且身份校验通过的应用会
  清空历史；失败或取消保留历史，清理失败不报告整体成功 (covers: S2; depends: T1)
- [x] T4: 增加行为回归测试 — acceptance: Worker、session/provider、操作按钮和应用流程分别
  在最窄公开边界证明回退全部、接受基线、图标语义及成功/失败后的历史行为 (covers: S2;
  depends: T1, T2, T3)
