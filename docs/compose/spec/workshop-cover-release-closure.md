---
feature: workshop-cover-release-closure
status: delivered
updated: 2026-08-20
branch: dev-cf
commits: c6eb9a7f2..5b040ef6f
---

# Workshop Cover Release Closure

## Report

### What shipped

- 将 `assets/cover.webp` 的 package release-root 策略收敛到共享的
  `@daoyuan/catalog` Workshop Dymod protocol；Workshop assets domain 只保留共享常量别名。
- validation resource analyzer、content compiler、Workshop hostile archive reader 与
  Scripts/Tavern transport verifier 统一用该策略初始化各自的资源根集合，同时继续独立解析和验证
  各自信任边界中的资源闭包。
- 增加 cover-only publication artifact 完整构建回归及签名 artifact、ReleaseDocument、apply plan
  通过真实 transport verifier 的跨交付回归；普通未引用 asset 仍失败关闭。
- 修复 zip.js buffered entry 在 workerd 中创建无限 Web Streams 队列导致的整数转换失败；归档所有者
  现在提供由 artifact byte limit 约束的有限 stream，并把归档写入异常归类为不可重试的 artifact
  build failure，而不是未知基础设施故障。
- Node 与真实 workerd 共享同一个 cover-only publication fixture，并都通过生产
  `buildPublicationArtifact` 执行 compiler、签名、ZIP 与 hostile readback，防止底层 ZIP 回归与发布
  回归分叉。

### Verification

- PASS：失败 publication `01a01b67-013f-76ee-8995-d5ffd14f6461` 冻结输入只读重放完整 artifact
  build（6046 bytes、2 files、1 asset）。
- PASS：Workshop 聚焦 5 files / 72 tests；Catalog 29 files / 174 tests；Scripts 45 files /
  407 tests。
- PASS：Catalog、Scripts、Workshop typecheck/lint；Workshop 覆盖 default、Cloudflare、test 与
  Workers test 四份 TypeScript 配置。
- PASS：Cloudflare full build 5/5；module boundaries 3406 production sources。
- PASS：当前 Cloudflare compatibility date 下的真实 Miniflare/workerd cover publication artifact
  与 Node 生成相同 artifact hash 和 byte length。
- PASS：最终 pre-commit affected suite；Workshop 489 files / 3714 tests、Workflow 8/8、Workers
  16/16。
- PASS：独立 reviewer 分别确认 spec compliance、correctness 与 codebase consistency；无 unresolved
  critical finding。

### Journey

1. 先前修复只让 validation rule 与 Submission projection 共享 cover root，却把“发布闭包已修复”
   误判为端到端结论。
2. 失败冻结输入的 compiler 重放暴露 `ASSET_CLOSURE_INVALID`；完整 artifact 回归继续在 hostile
   reader 暴露 `RESOURCE_CLOSURE_INVALID`，证明不能只测纯 compiler。
3. 首轮独立审查又发现 Scripts/Tavern transport verifier 是第四个生产闭包边界；只修 Workshop
   会把故障从发布阶段推迟到用户安装阶段。
4. 最终只共享窄的 package release-root 分类策略，四个边界仍各自重算内容引用、验证签名与身份，
   避免了并行策略，也没有抽象成通用 closure framework。
5. 真实冻结输入、完整 artifact、ReleaseDocument/apply-plan transport、跨 workspace build/test 和
   复审共同关闭了发布到安装前验证的完整链路。
6. 本地 Workflow 随后的重复 `retry_build_artifact` 暴露了另一个独立故障：zip.js 默认使用
   `highWaterMark: Infinity` 缓冲 archive entry，Node 接受而 workerd 拒绝。真实 workerd 探针将它
   定位到 ZIP writer；修复归档所有者的 stream 契约后，再用共享 cover-only publication fixture
   走完整生产 builder，避免只证明底层 ZIP 而漏掉发布路径。

## [S1] Problem

Workshop 将规范路径 `assets/cover.webp` 定义为可选的公开目录封面，但验证资源分析只把
Character/Worldbook 图片、README 图片和 CSS 图片引用作为 release 资源闭包的根。仅通过
“公开封面”控件上传的封面因此会被报告为 `asset_unused`，并在不可变 Submission 投影时被过滤，
使发布端无法执行已经定义的“显式封面优先”规则。

首次修复只让 validation resource analysis 的规则与 Submission projection 共享上述根引用。发布端的
content compiler 与 `.dymod` hostile reader 仍各自从空集合重新计算 Character/Worldbook、README
和 CSS 引用，因此合法封面先在 `build_artifact` 被 compiler 误报为 `ASSET_CLOSURE_INVALID`；只修
compiler 后，reader 仍会把同一封面误报为 `RESOURCE_CLOSURE_INVALID`；只修 Workshop 发布链路后，
Scripts/Tavern transport verifier 还会在安装前误报 `WORKSHOP_DYMOD_VERIFICATION_FAILED`。四个信任
边界需要保持独立解析与验证，但不能各自重新定义哪些 asset 是 package release root。

## [S2] Design

- `@daoyuan/catalog` Workshop Dymod protocol 是跨 Workshop 与 Scripts 的 package release root 策略
  唯一所有者。它根据既有规范路径
  `assets/cover.webp` 从任意 asset record 找到显式封面身份；不增加通用策略框架、`coverAssetId`
  字段或第二份封面标记。
- validation resource analyzer、content compiler、hostile archive reader 与 Scripts/Tavern transport
  verifier 都必须用同一个领域策略初始化各自的 root asset set。四者继续独立解析各自信任边界中的
  引用：validation/compiler 处理 source asset ID 与相对路径，reader 只信任签名 manifest、archive
  文件和编译后的 immutable URL，transport verifier 只信任已验证 artifact、ReleaseDocument 与 apply
  plan；不跨边界传递或信任 compiler 的中间引用集合。
- 显式封面与其它已引用图片使用同一后续契约：进入图片数量和去重字节限制、archive 重复 Blob
  闭包检查及不可变 Submission content，能够完成 deterministic compile、签名、hostile readback，
  并继续由发布端现有缩略图选择逻辑优先使用。
- 非封面 managed image 的闭包语义保持不变：只有被条目、README 或 CSS 引用才会保留；真正未
  引用的普通图片仍产生 `asset_unused` 并从 Submission 排除，compiler/reader 也继续失败关闭。
- 回归测试必须在真实 publication artifact builder 边界证明 cover-only Submission 能完成 compile、
  sign、ZIP build 与 hostile readback，并证明封面 ReleaseDocument 与 apply plan 能通过真实 transport
  verifier；不能用纯 compiler 成功或 manifest 文本断言代替生产边界。
- deterministic archive builder 必须在 Node 与真实 workerd Web Streams 语义下生成同一受 hostile
  reader 接受的归档。归档所有者显式提供受 artifact byte limit 约束的有限 buffered-entry stream，
  不依赖 zip.js 仅在 Node 接受的无限队列默认值；Cloudflare runtime 回归必须实际执行 workerd，
  不能用 Node 中的 Cloudflare entrypoint double 代替。

## [S3] Out of Scope

- 不改变上传、图片规范化、封面固定路径、Draft/Submission schema 或 Registry wire format。
- 不改变普通未引用图片的告警和排除行为，也不把所有 managed image 自动纳入 release。
- 不削弱 hostile reader 的独立重解析、签名、路径、URL、内容闭包或二进制身份校验。
- 不改变发布缩略图选择算法、目录 UI、失败分类或历史 release；不部署、不写远端数据库或对象存储。

## Tasks

- [x] T5: 建立 cover-only publication artifact 完整失败回归 — acceptance: 修复前真实 builder 在 hostile readback 以资源闭包错误失败，测试覆盖 compile、sign、ZIP 与 reader 而非纯函数或 fixture 文本（covers: S2）
- [x] T6: 收敛 package release root 领域策略并接入四个信任边界 — acceptance: validation、compiler、reader、transport verifier 共享 `@daoyuan/catalog` 的唯一策略；封面完整构建与安装前验证成功，普通未引用图片仍失败关闭（covers: S2; depends: T5）
- [x] T7: 重放失败 publication 的冻结输入并完成静态与构建验证 — acceptance: `01a01b67-013f-76ee-8995-d5ffd14f6461` 的只读冻结输入越过完整 artifact build；cover-only artifact、ReleaseDocument 与 apply plan 越过 transport verifier；相关 package/Workshop typecheck、lint、Cloudflare build 与模块边界通过（covers: S2; depends: T6）
- [x] T8: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性，无未解决 critical finding（covers: S2; depends: T7）
- [x] T9: 修复 deterministic archive builder 的 workerd Web Streams 契约 — acceptance: cover publication artifact 在当前 Cloudflare compatibility date 的真实 workerd 中完成 ZIP build、签名和 hostile readback，Node 归档身份保持不变（covers: S2）
- [x] T10: 建立真实 workerd 回归并完成独立复审 — acceptance: 自动化回归能够在修复前复现无限队列整数转换失败、修复后通过；聚焦测试、Workshop typecheck/lint 与 Cloudflare build 通过，reviewer 无 unresolved critical finding（covers: S2; depends: T9）
