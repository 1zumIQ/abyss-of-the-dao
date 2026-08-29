---
feature: workshop-entry-image-immediate-save
status: delivered
updated: 2026-08-29
branch: codex/ui
commits: fdf3e2bde32458935b52eb049eb2ae856f9afb41..141e41dabe6123ee6e4e6c8a6f6481accd3f262a
---

# Workshop 条目图片上传后立即保存

## Report

- Delivered the exact empty-entry direct-drop flow: after the existing image upload, normalization, and
  package draft asset attachment returns an asset ID, the controlled entry value receives the image and
  the existing entry controller flushes immediately.
- Entry-save failure keeps the uploaded image visible and projects the existing retryable save error;
  retry uses the existing coordinator path. No image-specific recovery state or duplicate error UI was added.
- Existing-image operations, modal selection, image metadata/order changes, and ordinary autosave timing are
  unchanged.
- Verification passed: focused Vitest (2 files, 28 tests), focused ESLint, Workshop typecheck, and the
  pre-commit affected suite (40/40 tasks; Workshop unit 524 files/4059 tests, workflow 8/8, Cloudflare
  workflow 34/34).
- Fresh independent review of the frozen range found no actionable issues and approved specification
  compliance, correctness/data integrity, codebase consistency, and complexity proportionality. It
  explicitly found no overengineering: the production change adds only the narrow callback wiring needed
  to reuse the existing entry controller and save/retry ownership.

## [S1] Problem

条目没有图片时，用户把第一张图片直接拖入空态上传区。图片规范化并 attach 到 package draft
的 assets 后，当前实现只把返回的 asset ID 加入浏览器中的条目状态，条目仍等待十秒自动保存。
如果页面生命周期或后续保存中断，图片已经出现在草稿图片库中，条目却仍没有引用它；用户会感觉
图片莫名消失或没有加入条目。

## [S2] Design

- 保留现有上传、规范化和 package draft asset attach 流程，不改变服务端 API、持久化合同或
  Draft mutation coordinator。
- 直接拖放成功取得 asset ID 后，复用当前 entry controller：先把图片加入当前
  `entry.content.images` 的本地值，再立即 `flush` 当前条目，不等待 autosave debounce。
- 本地值先于保存可见。条目保存失败时继续保留图片卡片，并由现有全局保存失败/重试状态向用户
  暴露问题；不得把已经成功的 asset upload 误报为图片消失，也不得新增第二套错误或恢复状态。
- 普通图片选择、排序、元数据编辑和既有十秒 autosave 行为保持不变。本次只收敛直接拖放上传
  完成后的条目保存时机。
- 回归从空图片条目的直接拖放入口证明：asset attach 后立即调用条目保存；保存成功后条目持久化
  第一张图片；保存失败时图片仍可见且现有保存错误可重试。

## [S3] Out of Scope

- 不新增服务端原子上传并绑定命令、事务、恢复协议、状态机或 API 字段。
- 不修改图片规范化、asset attach、package draft 图片库、autosave debounce 或 Draft revision 规则。
- 不把所有图片编辑改成即时保存，不改变弹窗内选择既有草稿图片的保存行为。
- 不部署、不发布、不写远端 Preview/Production 数据。

## Tasks

- [x] T1: 建立空条目直接拖放的失败回归 — acceptance: asset attach 成功后，不推进计时器也会立即提交包含第一张图片的 entry；保存失败时图片仍可见并出现既有可重试保存状态 (covers: S2)
- [x] T2: 实现直接拖放上传后的本地更新与立即 flush — acceptance: 复用 entry controller 和既有错误状态，仅直接拖放路径改变保存时机，无新服务端合同或状态机 (covers: S2; depends: T1)
- [x] T3: 完成聚焦验证和独立复杂度审查 — acceptance: 相关组件测试、Workshop 类型检查与 lint 通过；reviewer 分别确认规格符合性、正确性、代码库一致性，并明确确认新增复杂度与问题规模相称 (covers: S2, S3; depends: T2)
