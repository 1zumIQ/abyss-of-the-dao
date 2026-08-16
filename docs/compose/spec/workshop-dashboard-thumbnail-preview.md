---
feature: workshop-dashboard-thumbnail-preview
status: in-progress
updated: 2026-08-16
branch: preview-cf
commits: fed648fe6..fed648fe6
---

# Workshop Dashboard Thumbnail Preview

## Report

待实现与验证后回填。

## [S1] Problem

创作中心 Dashboard 的作品卡片目前无条件把标题首字渲染为封面占位符。Dashboard read model
没有投影任何图片预览目标，卡片组件也没有接入现有的作者资产预览组件，因此浏览器不会发出封面
请求；这不是当前对象存储、图片归一化或预览端点返回 404 导致的降级。

Dashboard 展示的是作者当前创作工作流。可变阶段的图片权威来源是当前物化 Draft；提交后 Draft
冻结且 private 图片引用已交接给不可变 Submission，权威来源应切换为提交快照。若提交前 Draft
内容曾暂时丢失 `assets`，继续只读 Draft 会错误显示占位符，即使 Submission 快照和图片对象都
完整存在。

## [S2] Design

### 当前工作流的缩略图投影

- Dashboard 卡片展示当前创作版本的缩略图，不回退到旧的公开发布版本，也不请求 Registry
  公共目录数据。
- Draft 仍可变时，从当前物化 Draft 选图；Draft 冻结且已有 Submission 时，从该 work item 的
  不可变 Submission 内容快照选图。提交快照必须经现有版本化 codec 解码，未知或无效边界数据
  失败关闭，不把原始持久化 JSON 直接传给 UI。
- 选图规则与公开作品卡片保持一致：优先使用规范路径 `assets/cover.webp`；没有显式封面时，按
  二进制文本顺序选择最小 `assetId` 的图片；内容中没有图片时才保留标题首字占位符。
- Dashboard DTO 只下发渲染所需的安全预览目标：Draft ID 与 asset ID。private object、Blob、
  R2 pathname、提交内部身份及签名信息都不进入客户端数据。

### 复用既有作者预览边界

- 卡片继续使用既有同源、受鉴权的
  `/workshop/api/drafts/:draftId/assets/:assetId/preview` URL；不新增 Dashboard 专用图片端点，也
  不让作者改用审核员 Submission preview API。
- 该 URL 已在 Draft 冻结后通过精确 Submission 引用解析图片，并继续绑定 actor、package、
  work item、asset、private object、冻结 Blob 与环境。Dashboard 只投影候选目标，最终授权和
  对象身份仍由预览服务失败关闭地判定。
- 抽取并复用 Draft asset preview target 的领域 schema，避免编辑器与 Dashboard 各自维护同一
  客户端契约；保持当前 API 版本和既有编辑器 payload 兼容。

### 卡片渲染与降级

- 卡片复用 Workshop 的 `ThumbnailImage` 与 preview path helper，以 `fill` 覆盖现有 4:3 容器，
  保持桌面和移动端几何尺寸、状态区域及交互不变。
- private、cookie 鉴权的图片使用 `unoptimized`，避免 Next Image 优化器代请求时丢失用户鉴权；
  图片作为装饰内容使用空 `alt`，卡片现有可访问名称不变。
- DTO 无候选图片，或真实图片加载失败时，统一回退到现有标题首字占位符。加载失败只影响该卡片，
  不隐藏操作按钮或工作流状态。

### 回归契约

- read model 回归覆盖：可变 Draft 使用当前内容；冻结 Draft 优先使用 Submission 快照；显式封面
  优先于其他图片；无显式封面时选择稳定的首张图片；无图片或快照无效时安全返回占位状态。
- UI 回归通过用户可观察的图片 `src`、空 `alt` 与错误降级证明行为，不断言私有 DOM 层级、BEM
  类名或精确 CSS 数值。
- 既有 Dashboard payload 解析、编辑器预览 target、Draft/Submission 资源鉴权及其他作品类型继续
  通过原有测试。

## [S3] Out of Scope

- 不修复另一分支处理的编辑器保存时资产状态丢失，也不修改重复校验或重复提交入口。
- 不修改上传、归一化、promotion、引用计数、额度释放、GC、审核、发布或 Registry wire format。
- 不恢复已删除的 Draft private 引用，不复制 Submission 图片，不重新占用作者图片额度。
- 不改变公开作品卡片的封面算法、Dashboard 卡片尺寸或创作中心信息架构。
- 不部署 Preview、不修改远端数据库或 R2 数据。

## Tasks

- [ ] T1: 建立 Dashboard 缩略图领域与 read model 回归 — acceptance: 可变 Draft、冻结 Submission、显式封面、稳定首图、空/无效内容的可观察 DTO 结果均被覆盖（covers: S2）
- [ ] T2: 实现生命周期感知的安全缩略图投影 — acceptance: Dashboard 仅下发复用的 Draft asset preview target，并从对应阶段的权威内容按统一规则选图（covers: S2; depends: T1）
- [ ] T3: 接入卡片图片渲染和错误降级 — acceptance: 有目标时加载既有鉴权 preview URL，无目标或加载失败时显示标题首字，布局与操作保持不变（covers: S2; depends: T2）
- [ ] T4: 完成相关测试、类型、lint、构建及浏览器回归 — acceptance: 窄层测试先通过，Workshop 相关 gate 与本地真实页面行为有明确证据（covers: S2; depends: T3）
- [ ] T5: 完成独立审查和交付记录 — acceptance: fresh reviewer 确认规格符合性、权限边界、生命周期正确性、测试质量和代码库一致性，无未解决 correctness finding（covers: S2; depends: T4）
