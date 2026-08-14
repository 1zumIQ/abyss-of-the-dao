---
feature: workshop-release-card-alignment
status: delivered
updated: 2026-08-15
branch: preview-cf
commits: 738e4b4eb7b1247d611e7089623492f45b8645ee..f25ddc3ce
---

# Workshop Release Card Alignment

## Report

**What was built** — 重构了 Workshop 编辑器发布页（`VersionSubmissionWorkspace`）的全部卡片与操作行，提炼了统一的组件与样式抽象，彻底消除了各卡片之间的重复 CSS 与结构冗余：

1. **统一组件抽象 (`ReleaseCard` 与 `ReleaseActionRow`)**：
   - 提取了统一的 `ReleaseCard` 组件（封装 `.c-panel.c-release-card`、标准 `.c-panel__head`、标题 `h3.c-panel__title` 与状态 `badge`，支持 `danger` 变体），全页面 4 张卡片（发布流水线、完整校验、危险操作、版本差异）统一使用。
   - 提取了统一的 `ReleaseActionRow` 组件（封装 `.c-release-card__row`、`.c-release-card__copy`、`.c-release-card__actions`，以及按需渲染的 `role="alert"` 消息通知槽），用于完整校验与危险操作的所有操作条目。
2. **统一样式与撑满全行抽象 (`.c-release-card*`)**：
   - 操作卡片操作行采用统一的双层垂直布局：上方为文案与通知槽，下方为独立操作按钮行；
   - 按钮组（`.c-release-card__actions`）宽度为 100%，子按钮（`[data-slot="button"]`）设置 `flex: 1 1 0%`，使多个操作按钮（如“开始校验”与“提交审核”）各占 50% 均匀平铺撑满整行，单个按钮（如“删除草稿与 package”）占 100% 撑满整行；
   - 危险卡片通过 `.c-release-card--danger` 语义化变体混入错误边框色。
3. **条件渲染与高度自然对齐**：
   - 完整校验卡片在无 findings 且无错误/过期提示时，不渲染次级 body，与右侧危险操作卡片在格式风格、按钮排版与桌面端高度上完美对齐。
4. **统一按钮规格**：
   - 所有卡片操作按钮统一为 `size="sm"`，视觉韵律完全一致。

**Verification** —
- `pnpm typecheck`：15 个 package 全部通过。
- `pnpm lint`：15 个 package 全部通过，0 warning。
- `pnpm --filter @daoyuan/workshop exec vitest run src/modules/authoring/ui/editor/release/`：2 个测试文件 / 18 个用例全部通过。
- `pnpm check`：全量 43 项检查全部通过（含 3504 个单元测试、8 个 workflow 测试、12 个 Cloudflare worker 测试）。
- 模块边界与架构校验：3356 个生产源文件全部通过。

**Journey log** —
- 根因定位：之前尝试将操作消息通知槽放进头部，导致头部采用四行复杂网格并挤入全部按钮和文案；而校验通过后的空文案又单独占用 body，造成左右卡片高度完全失衡。
- 规范对齐与组件化抽象：将卡片操作统一为“标准头部 + 操作行 + 条件式次级内容”三层结构，进一步提取出通用的 `ReleaseCard` 与 `ReleaseActionRow`，将多套重复的 CSS 规则整合为一套通用的 `.c-release-card` 体系，在保证最佳可复用性与可维护性的同时去除了所有冗余代码。

## [S1] Problem

Workshop 编辑器发布页（`VersionSubmissionWorkspace`）的完整校验卡片存在两处严重的 UI 结构与视觉不一致问题：

1. **头部过度拥挤**：完整校验卡片的所有控制元素（提示文案、操作结果通知 `role="alert"` 消息槽、开始校验/提交审核操作按钮组）被挤在 `.c-panel__head` 中，导致头部布局复杂凌乱，违背了系统内 `.c-panel__head` 仅承载标题与状态徽标的统一规范。
2. **卡片结构与高度不对齐**：在桌面端且无校验问题可展示时（如校验通过或初始状态），完整校验卡片渲染了多余的 body 容器与“没有可展示的问题。”文案，导致左侧完整校验卡片与右侧“危险操作”卡片在格式风格和高度上无法对齐。
3. **样式与组件重复**：完整校验卡片与危险操作卡片的操作行、文案区、按钮组及容器查询在 CSS 中各自重复编写，缺乏统一的卡片/行抽象。

## [S2] Design

对 `VersionSubmissionWorkspace` 与 `release.css` 进行规范化重构与统一抽象：

### 1. 统一组件与 DOM 抽象
- **`ReleaseCard`**：
  - 封装标准 `.c-panel.c-release-card`，统一标题区域 `.c-panel__head`、`h3.c-panel__title` 及右侧 `badge`。
  - 支持 `danger` 属性应用 `.c-release-card--danger` 变体。
- **`ReleaseActionRow`**：
  - 封装标准 `.c-release-card__row`：左侧为 `.c-release-card__copy`（标题 + 说明文案 + 可选的 `.c-release-card__message` 消息通知槽），右侧为 `.c-release-card__actions`（按钮组）。

### 2. 统一 CSS 规则 (`release.css`)
- 统一 `.c-release-card` 容器查询体系：在容器宽度 ≥ 30rem 时，左侧说明文案与右侧按钮组单行自适应对齐；窄容器下自然折行。
- 删除重复的 `.c-release-validation__row`、`.c-release-danger__row` 等多套重复 CSS。

### 3. 条件式次级信息区 (`c-release-validation__body`)
- 仅在有次级信息需要展示时才渲染次级区域（上边框分隔）：
  - 过期报告警告（`isAuthoringValidationStale`）
  - 轮询失败警告与重试（`pollFailure`）
  - 校验问题列表（`hasFindings` 时渲染 `c-ed-issues__list`）与分页按钮
  - 问题载入错误（`findingsError`）
- 当没有可展示的校验问题时（如校验通过且 findings 数量为 0），不渲染多余的次级容器，使完整校验卡片在桌面端与右侧危险操作卡片在高度与视觉格式上自然对齐。

## [S3] Out of Scope
- 不改变业务逻辑、校验与提交 API 调用、权限判断及轮询重试逻辑。
- 不影响流水线横带与版本差异卡片的业务数据展示。

## Tasks
- [x] T1: 重构 `VersionSubmissionWorkspace.tsx` 中的 `c-release-validation` DOM 结构与头部/操作行规范（covers: S2）
- [x] T2: 重构 `release.css` 中 `c-release-validation` 的样式规则，与 `c-release-danger` 视觉与网格对齐（covers: S2; depends: T1）
- [x] T3: 提炼通用的 `ReleaseCard` 与 `ReleaseActionRow` 组件及统一的 `.c-release-card*` CSS 规则，消除重复代码（covers: S2; depends: T1, T2）
- [x] T4: 更新回归测试用例 `VersionSubmissionWorkspace.controls.test.tsx` 验证对齐与状态展示（covers: S2; depends: T3）
- [x] T5: 全量测试验证、Typecheck、Lint 与规范检查（covers: S2; depends: T4）
