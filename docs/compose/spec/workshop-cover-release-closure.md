---
feature: workshop-cover-release-closure
status: in-progress
updated: 2026-08-19
branch: dev-cf
commits:
---

# Workshop Cover Release Closure

## Report

## [S1] Problem

Workshop 将规范路径 `assets/cover.webp` 定义为可选的公开目录封面，但验证资源分析只把
Character/Worldbook 图片、README 图片和 CSS 图片引用作为 release 资源闭包的根。仅通过
“公开封面”控件上传的封面因此会被报告为 `asset_unused`，并在不可变 Submission 投影时被过滤，
使发布端无法执行已经定义的“显式封面优先”规则。

## [S2] Design

- 资源分析器是验证告警、资源限制和 Submission 投影共享的闭包所有者。分析开始时，若 Draft
  资产中存在规范路径为 `assets/cover.webp` 的资源，就将其 asset ID 作为 package 级根引用加入
  `referencedAssetIds`；不增加 `coverAssetId` 字段，也不要求 README、CSS 或条目再次引用封面。
- 显式封面与其它已引用图片使用同一后续契约：进入图片数量和去重字节限制、archive 重复 Blob
  闭包检查及不可变 Submission content，并继续由发布端现有缩略图选择逻辑优先使用。所有消费
  该共享分析结果且行为发生变化的 active validation rule 都必须推进 semantic fingerprint。
- 非封面 managed image 的闭包语义保持不变：只有被条目、README 或 CSS 引用才会保留；真正未
  引用的普通图片仍产生 `asset_unused` 并从 Submission 排除。
- 回归测试在共享验证/投影边界证明仅上传的显式封面不产生 unused 告警且被投影保留；现有发布
  测试继续证明显式封面优先，以及缺少封面时按 asset ID 稳定回退。

## [S3] Out of Scope

- 不改变上传、图片规范化、封面固定路径、Draft/Submission schema 或 Registry wire format。
- 不改变普通未引用图片的告警和排除行为，也不把所有 managed image 自动纳入 release。
- 不改变发布缩略图选择算法、目录 UI 或历史 release；不部署、不写远端数据库或对象存储。

## Tasks

- [ ] T1: 建立显式封面的验证与投影回归 — acceptance: 仅上传的 `assets/cover.webp` 不产生 `asset_unused`，且不可变 Submission 保留同一 asset（covers: S2）
- [ ] T2: 将规范封面纳入共享资源闭包根 — acceptance: 验证告警、资源限制、archive Blob 闭包和 Submission 投影共享同一封面引用结果，普通未引用图片行为不变（covers: S2; depends: T1）
- [ ] T3: 验证规则身份、发布选择和 Workshop 静态质量门 — acceptance: 所有行为变化的 active rule 均推进 fingerprint，相关验证/投影及发布测试、Workshop typecheck、lint 和差异检查通过（covers: S2; depends: T2）
- [ ] T4: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性，无未解决 critical finding（covers: S2; depends: T3）
