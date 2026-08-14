---
feature: workshop-release-card-alignment
status: in-progress
updated: 2026-08-15
branch: preview-cf
commits: 
---

# Workshop Release Card Alignment

## Report

## [S1] Problem

Workshop 编辑器发布页（`VersionSubmissionWorkspace`）的完整校验卡片存在两处严重的 UI 结构与视觉不一致问题：

1. **头部过度拥挤**：完整校验卡片的所有控制元素（提示文案、操作结果通知 `role="alert"` 消息槽、开始校验/提交审核操作按钮组）被挤在 `.c-panel__head` 中，导致头部布局复杂凌乱，违背了系统内 `.c-panel__head` 仅承载标题与状态徽标的统一规范。
2. **卡片结构与高度不对齐**：在桌面端且无校验问题可展示时（如校验通过或初始状态），完整校验卡片渲染了多余的 body 容器与“没有可展示的问题。”文案，导致左侧完整校验卡片与右侧“危险操作”卡片在格式风格和高度上无法对齐。

## [S2] Design

小范围重构 `VersionSubmissionWorkspace` 与 `release.css`，将完整校验卡片（`c-release-validation`）重构为与危险操作卡片（`c-release-danger`）及版本差异卡片（`c-release-diff`）一致的标准卡片结构。

### 1. 标准卡片头部 (`c-panel__head`)
- 仅保留卡片标题（`h3.c-panel__title`：“完整校验”）与右侧状态徽标（`Badge`，展示当前校验状态）。
- 移除 `.c-release-validation__head` 内部复杂脆弱的 Grid 模板区域。

### 2. 标准操作行 (`c-release-validation__row`)
- 将操作控制区从头部移入卡片主体首行操作行，结构与 `.c-release-danger__row` 对齐：
  - 左侧文案区（`c-release-validation__copy`）：
    - 提示说明（`c-release-validation__hint`：“保存草稿时不会自动运行；提交审核前需要通过一次完整检查。”）。
    - 预留操作结果通知槽（`c-release-validation__message`，带有 `role="alert"` 与 `data-tone="error"|"success"`）。
  - 右侧操作按钮组（`c-release-validation__actions`）：
    - “开始校验”按钮（`variant="outline"`，`size="sm"`）。
    - “提交审核”按钮（`variant="default"`，`size="sm"`）。
- 在容器宽度 ≥ 30rem 时，左侧说明文案与右侧按钮组单行自适应对齐；窄容器下自然折行。

### 3. 条件式次级信息区 (`c-release-validation__body`)
- 仅在有次级信息需要展示时才渲染次级区域（上边框分隔）：
  - 过期报告警告（`isAuthoringValidationStale`）
  - 轮询失败警告与重试（`pollFailure`）
  - 校验问题列表（`hasFindings` 时渲染 `c-ed-issues__list`）与分页按钮
  - 问题载入错误（`findingsError`）
- 当没有可展示的校验问题时（如校验通过且 findings 数量为 0），不渲染多余的 findings 空白容器与空文案，使完整校验卡片在桌面端与右侧危险操作卡片在高度与视觉格式上自然对齐。

### 4. 危险操作卡片视觉微调
- 统一危险操作卡片按钮尺寸为 `size="sm"`，确保两侧卡片操作行高度与视觉节奏一致。

## [S3] Out of Scope
- 不改变业务逻辑、校验与提交 API 调用、权限判断及轮询重试逻辑。
- 不影响流水线横带（`c-release-pipeline`）与版本差异（`c-release-diff`）卡片的业务数据展示。

## Tasks
- [ ] T1: 重构 `VersionSubmissionWorkspace.tsx` 中的 `c-release-validation` DOM 结构与头部/操作行规范（covers: S2）
- [ ] T2: 重构 `release.css` 中 `c-release-validation` 的样式规则，与 `c-release-danger` 视觉与网格对齐（covers: S2; depends: T1）
- [ ] T3: 更新回归测试用例 `VersionSubmissionWorkspace.controls.test.tsx` 验证对齐与状态展示（covers: S2; depends: T1, T2）
- [ ] T4: 全量测试验证、Typecheck、Lint 与独立审查（covers: S2; depends: T3）
