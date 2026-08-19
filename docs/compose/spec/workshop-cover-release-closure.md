---
feature: workshop-cover-release-closure
status: delivered
updated: 2026-08-19
branch: dev-cf
commits: 8783ea515937891040c2a71bf8c5ff3b5884e597..c47396d14e490197ec08e36b728b02cdd9a4e6f6
---

# Workshop Cover Release Closure

## Report

**What was built** — Workshop 验证资源分析现在把存在的规范 `assets/cover.webp` 作为 package
级资源闭包根。仅通过公开封面控件上传的封面不再产生 `asset_unused`，会进入图片数量与字节限制、
archive 重复 Blob 检查及不可变 Submission，并继续由既有 publication 逻辑优先选作目录缩略图。

普通未引用图片的告警与排除行为保持不变；没有新增 cover ID、schema、投影或发布算法。三条因共享
闭包变化而改变行为的 active validation rule 均已推进 semantic fingerprint。

**Verification** — 新增回归先以 `asset_unused` 失败，修复后验证/规则身份/发布的 3 个测试文件共
35 个测试通过；reviewer 修复后的受影响验证与规则身份测试 2 个文件、21 个测试通过。Workshop
typecheck、lint 与 `git diff --check` 通过。最终 pre-commit gate 为 42/42 Turbo tasks；Workshop
479 个测试文件、3666 个测试，workflow 8/8，Cloudflare workers 15/15 均通过；模块边界检查覆盖
3397 个 production sources 并通过。

**Journey log** —

1. 失败回归确认封面在共享闭包入口即被判为 `asset_unused`，不是 publication 回退算法的问题。
2. 修复只在资源分析所有者中按既有规范路径常量加入原 asset ID，所有下游继续消费同一集合。
3. 初次审查发现 archive duplicate-Blob rule 也是共享集合消费者，但其 fingerprint 尚未推进。
4. 将既有 duplicate-Blob 测试收敛为“未被内容引用的封面 + 被 CSS 引用的普通图片共享 Blob”，
   直接证明 archive 行为，并同步推进该 rule fingerprint。
5. 独立复核确认所有 analyzer 消费者、规则身份、普通图片边界和发布选择均符合规格，无剩余 finding。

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

- [x] T1: 建立显式封面的验证与投影回归 — acceptance: 仅上传的 `assets/cover.webp` 不产生 `asset_unused`，且不可变 Submission 保留同一 asset（covers: S2）
- [x] T2: 将规范封面纳入共享资源闭包根 — acceptance: 验证告警、资源限制、archive Blob 闭包和 Submission 投影共享同一封面引用结果，普通未引用图片行为不变（covers: S2; depends: T1）
- [x] T3: 验证规则身份、发布选择和 Workshop 静态质量门 — acceptance: 所有行为变化的 active rule 均推进 fingerprint，相关验证/投影及发布测试、Workshop typecheck、lint 和差异检查通过（covers: S2; depends: T2）
- [x] T4: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性，无未解决 critical finding（covers: S2; depends: T3）
