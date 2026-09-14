---
feature: workshop-asset-path-conflict-recovery
status: delivered
updated: 2026-09-14
branch: preview-cf
commits: 5e8b0715cc68f74569d35c517c7837f50bb6bfb1..3d19c90b60edf9537bd422bbea4b0d23dc67ab98
---

# Workshop Asset Path Conflict Recovery

## Report

**What was built** — “图片与样式”的新增图片路径输入框现在惰性取用不重复的默认路径（`assets/image.webp` 被占用时自动改为 `assets/image-2.webp`…），每次创建上传成功后推进到下一个空闲路径；创建路径在上传前经过本地格式 + 冲突校验，冲突时行内报错、标记 `aria-invalid` 并禁用提交，不再白白创建上传任务。`ASSET_PATH_CONFLICT` 有专属可操作中文文案，并在上传前校验与服务端失败提示间共享同一措辞。

协调器层面，`DraftMutationCoordinator` 的分区快照新增可选 `operation` 字段，`structural()` 接受操作名（图片工作区按服务端可观测词汇标注 `attach_image`、`rename_draft_asset`、`delete_draft_asset`），顶部保存失败弹窗据此显示真实操作而不是固定 `draft_save`。`#flushNow` 在没有待保存内容时不再把 `error` 分区重置为 `clean`，点击“重新保存”不会再把失败的图片挂载伪装成“已保存”；图片操作的真实恢复入口仍是“上传图片”控件（失败后已选文件保留、可重试）。服务端路径唯一性保护未改动。

**Verification** — `pnpm --filter @daoyuan/workshop typecheck` PASS；`lint`（max-warnings=0）PASS；`test:unit` 580 文件 / 5022 测试 PASS；`test:workflow` 8 文件 / 9 测试 PASS；`test:workflow:cloudflare` 7 文件 / 41 测试 PASS；根 `pnpm validate:module-boundaries` PASS（4029 生产源）。提交时 husky `pre-commit` 的 `pnpm check:affected` 30 任务全部成功。未执行远程写入、部署或 push。

**Journey log** —
- 误诊风险：根因横跨三层（组件固定默认路径、通用 409 文案、`#flushNow` 无条件清错误状态），其中“重新保存→已保存”的假象完全由协调器状态清理造成；组件层校验只是减少触发频率。
- `assets` 分区的 adapter.save 是 no-op（纯 structural 分区），因此“无事可存的 flush”过去会静默抹掉图片失败状态——保留 error 守卫是本次的关键修复。
- 条目图片上传（`use-entry-image-upload.ts`）本就用 UUID 路径，无冲突问题；按规格 S3 未给其它 structural 调用方标注 operation，维持 `draft_save` 默认。
- 复审残留 NOTE：`#reconcileUncertainStructural` 的 no-op 成功分支仍遗留 `code`/`failureId`/`operation`（前两者为既有行为），不可见于用户；复审 PASS 后按收敛原则不再改动不确定响应路径，留作后续卫生清理。

## [S1] Problem

作者在“图片与样式”连续添加图片时，新增图片的文件路径输入框固定默认为
`assets/image.webp`，选择文件、上传成功都不会改变路径；上传按钮也不检查路径是否已被草稿占用。
因此第二次添加图片极易把 `attach_image` 提交成与已有资源完全相同的路径，服务端以
409 `ASSET_PATH_CONFLICT` 拒绝（该唯一性保护是有意设计，必须保留），图片没有加入草稿。

同时前端反馈链路掩盖真实失败：

- `ASSET_PATH_CONFLICT` 没有专门文案，落入通用 409 “服务器状态已经变化”，作者不知道发生了什么、
  也不知道只改“图片名称”没有用。
- 顶部保存状态弹窗的诊断信息固定写 `operation: draft_save`，掩盖真正失败的 `attach_image`，
  反馈问题时无法对应服务端日志。
- 上传失败后点击顶部“重新保存”不会重试图片操作：`draftPendingSaveSectionIds` 会把处于
  `error` 状态的 `assets` 分区交给 `flush`，而 `DraftMutationCoordinator.#flushNow` 在没有待保存
  内容时无条件把分区状态重置为 `clean`，错误状态、错误代码和诊断编号全部被清除，顶部显示“已
  保存”，作者误以为图片已经保存成功。

## [S2] Design

### 不重复的默认路径与上传前校验（作者工作区）

- `asset-files.ts` 新增 `uniqueAssetPath(existingPaths, preferred?)`：从既有资源路径集合出发，
  `preferred`（缺省 `assets/image.webp`）空闲则原样返回，否则按 `assets/image-2.webp`、
  `assets/image-3.webp`… 递增生成第一个空闲路径。只做纯函数生成，不改动用户输入。
- `AssetStylesWorkspace` 的“添加新图片”路径输入框初始值惰性取 `uniqueAssetPath(当前资源路径)`；
  每次**创建模式**上传成功后，把路径重置为基于最新资源列表的下一个空闲路径，使连续添加图片不再
  沿用冲突路径。用户手动编辑过的路径不被自动改写。
- 上传前本地校验：创建模式下 `assetPathError(path)`（既有格式校验，与服务端契约同源）加上与当前
  资源列表的路径冲突检查；校验失败时在路径输入框下方显示错误、输入框标记 `aria-invalid`，并禁用
  “上传图片”按钮，不创建上传任务。替换模式不校验路径。
- 服务端 409 `ASSET_PATH_CONFLICT` 仍作为并发场景（其他页面/标签页同时占用路径）的最终保护。

### 明确的失败文案与真实诊断操作名

- `presentWorkshopAuthoringFailure` 增加 `ASSET_PATH_CONFLICT` 分支，给出可操作中文提示：
  路径已被草稿中的其他图片使用，请更换文件路径后重新上传，或改用“替换已有图片”。
- `DraftMutationCoordinator.structural()` 增加可选 `operation` 参数，随失败记录进分区快照
  （新可选快照字段 `operation`）；`AssetStylesWorkspace` 按服务端可观测词汇标注
  `attach_image`（上传/替换图片）、`rename_draft_asset`（更改路径）、`delete_draft_asset`（删除）。
  `AutosaveStatus` 失败弹窗的诊断信息改用 `failure.operation ?? 'draft_save'`，不再对所有失败
  固定显示 `draft_save`。普通值保存通道（flush）不设置该字段，维持 `draft_save` 语义。

### 失败状态不被普通保存清除（协调器）

- `#flushNow` 在 `savedGeneration === generation`（没有待保存内容）时不再无条件把分区重置为
  `clean`：`error` 状态及其 `message` / `code` / `failureId` 保留，直到对应操作真正重试成功、
  分区被重新编辑（`update()` 已有清理逻辑）或草稿重新载入。有 pending generation 时循环逻辑不变，
  保存成功仍正常收敛到 `clean`。
- 图片操作的真实恢复入口是“上传图片”控件本身：失败后已选文件保留、按钮恢复可用、错误提示显示
  专门文案，作者修正路径后重新点击即重试整个上传流程。顶部“重新保存”只负责值保存通道，不再产生
  “已保存”的假象。

### 验证边界

- 单元/组件回归：`uniqueAssetPath` 生成规则；工作区初始路径、上传成功后路径推进、冲突路径禁用
  提交且不上传；协调器“无待保存内容时 flush 保留 error 状态”及 `operation` 随 `structural` 进入
  快照。
- 运行 Workshop 定向 Vitest、typecheck、lint 与 affected checks。不启动服务、不部署、不推送、
  不写入远程数据。

## [S3] Out of Scope

- 不改动服务端路径唯一性保护、attach 流程、上传 intent/normalize 协议和任何 SQL/持久化契约。
- 不改变“图片名称”与“文件路径”的语义分工（名称仍是展示标签，路径仍是发布包内唯一标识）。
- 不从顶部保存条重放图片上传：重试所需的 `File` 与路径输入只属于图片工作区状态，跨组件重放
  需要新的可重放任务抽象，收益不抵复杂度。
- 不改动其他 structural 调用方（条目图片、封面等）的 operation 标注；未标注的维持
  `draft_save` 默认。
- 不执行 Preview/Production 部署、远程数据库/R2 写入或 push。

## Tasks

- [x] T1: 协调器保留失败状态并记录操作名 — acceptance: 分区处于 `error` 且无待保存 generation 时，
  `flush` 不改变 `state`/`message`/`code`/`failureId`；`structural(..., operation)` 失败后快照携带
  该 `operation`，成功后清除；`update()` 清理与新字段语义一致（covers: S2）
- [x] T2: 新增 `ASSET_PATH_CONFLICT` 作者文案 — acceptance: 包含该 code 的错误经
  `presentWorkshopAuthoringFailure` 返回路径冲突专属可操作提示，不再落入通用 409 文案
  （covers: S2; depends: T1）
- [x] T3: 新增图片唯一默认路径与上传前校验 — acceptance: `uniqueAssetPath` 对空闲/冲突/连续占用
  生成正确路径；工作区初始路径避开既有资源；创建上传成功后路径推进到下一个空闲路径；冲突或非法
  路径在点击前被禁用并显示错误，且不会调用 `uploadAndAttachImage`（covers: S2）
- [x] T4: 失败弹窗展示真实诊断操作名 — acceptance: `AutosaveStatus` 对带 operation 的分区失败显示
  该操作名（如 `attach_image`），无 operation 时仍显示 `draft_save`（covers: S2; depends: T1）
- [x] T5: 定向验证 — acceptance: 相关 Vitest、Workshop typecheck、lint、affected checks 通过并记录
  结果；无远程写入（covers: S2; depends: T2, T3, T4）
- [x] T6: 独立审查与交付记录 — acceptance: fresh reviewer 复核规格符合性、正确性与代码一致性，
  无未解决 critical finding；本规格记录 reviewed range 与验证结果（covers: S2; depends: T5）
