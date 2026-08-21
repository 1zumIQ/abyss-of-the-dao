---
feature: image-settings-nai-toggle
status: delivered
updated: 2026-08-21
branch: preview-cf
commits: dc0b37770..working-tree # 交付时尚未提交，改动全部在工作区
---

# Image Settings — NAI Tags Toggle

## Report

**What was built** — Wiki 设置弹窗新增"图片"分区（图片设置页），首项为 `role="switch"` 的"NAI 图片"开关，默认关闭；状态持久化到新 localStorage key `daoyuan_character_gallery_image`（Envelope v1，`createCurrentVersionedEnvelopeCodec`，垃圾/未知版本 fail closed 回默认）。关闭时角色详情 modal 的主图、缩略图分组、点按预览与缩略图预取都不含 `theme === 'nai'` 的图片；开启后恢复原行为。过滤由 catalog 域的 `characterPortraitAssetsFor`/`characterPrimaryPortraitFor` 新 `includeNai` 选项（默认 `true`，其余调用方零影响）承担，modal 侧通过 `includeNaiPortraits` prop 从 `CharacterModalShell` 透传。共享 `AccountSettingsDialog` 新增可选 `sections` prop 实现多页导航；不传时保持单分区被动 `<span>` 导航项的原样行为（Workshop 焦点契约不变）。

**Verification** — wiki preferences vitest 54/54 PASS；catalog `character.test.ts` 10/10 PASS；wiki modal vitest 203/203 PASS；`pnpm check`（15 包 typecheck+lint+test+module-boundaries）43/43 PASS；`pnpm build:cloudflare` 5/5 PASS；reviewer 独立复跑 workshop `WorkshopHeader.test.tsx` 13/13 与 wiki `AuthClientComposition.test.tsx` 48/48 PASS。一次 `@daoyuan/catalog-data` search-artifact 并发测试在并行 turbo 下 flake，隔离重跑通过，标记 PRE-EXISTING（与本改动无关，产生的生成物 hash 扰动已还原）。

**Journey log** —
- 初版把共享弹窗 nav 条目统一改成 `<button>`，破坏了 Workshop 既有契约（单分区时 nav 是被动标签、焦点须落在真实操作上），`WorkshopHeader.test.tsx` 两个焦点测试抓住了它；修复为仅在存在额外分区时才渲染按钮。
- 存储选型：没有扩展 `portraitStorageCodec` 到 v4——nai 是图片 theme 过滤偏好而非 `PortraitVariant`，且 portrait store 镜像到 `default-portrait` cookie 参与 SSR；独立新 key + `createCurrentVersionedEnvelopeCodec`（首版即版本化、fail-closed）是更干净的演进基线。
- `pnpm check`/`build` 会就地重新生成 `packages/catalog-data/generated` 的 orama 搜索产物且 hash 非确定，产生的无关 churn 需 `git checkout --` 还原后再审查 diff。
- reviewer 确认无遗漏消费方：gallery、独立角色页、OG、rankings 等均走 `includeNai` 默认值，行为不变。

## [S1] Problem

Wiki 的角色详情弹窗（modal）当前会把 `theme === 'nai'` 的图片混入默认（male）分组直接展示与预取，用户无法选择不看这类 NovelAI 标签图片。需求：在设置弹窗中新增"图片设置"页，第一个设置项控制是否显示 nai tags 图片，默认关闭；只有开启后 modal 才展示/加载 nai 图片。设置需持久化到 localStorage，并建立可演进的版本化存储契约。

## [S2] Design

### 存储契约（新增独立 store，不复用 portrait store）

- 新增 `ImagePreferences = Readonly<{ nai: boolean }>`，默认 `{ nai: false }`（`apps/wiki/src/modules/catalog/preferences/domain/preferences.ts`）。
- 新 storage key `IMAGE_PREFERENCES_STORAGE_KEY = 'daoyuan_character_gallery_image'`，与现有 `..._favorites|_version|_portrait` 同族。
- 新 codec `imagePreferencesStorageCodec`（`domain/preference-storage-codecs.ts`）：复用 `@daoyuan/schema/versioned-envelope` 的 `createCurrentVersionedEnvelopeCodec`（专用于无历史 reader 生命周期的边界），`IMAGE_PREFERENCE_STORAGE_SCHEMA_VERSION = 1`。这是新 key，无历史字节；垃圾/旧标量/未知版本一律 fail closed 回默认值——兼容化体现在"从第一天起就是版本化 envelope"，未来迭代按既有 bump 模式加历史 reader。
- 不扩展 `portraitStorageCodec`：`PortraitPreferences` 绑定 `PortraitVariant`（male/female/special）域概念且镜像到 `default-portrait` cookie 参与 SSR；nai 是图片 theme 过滤偏好，无 SSR 消费者，混入会污染两个契约。
- `UserPreferencesProvider` 增加 `imagePreferences`、`setImagePreference('nai', enabled)`、`isImageHydrated`（复用 `useLocalStorageState`，模式与 portrait 完全一致）。
- 更新 `docs/architecture/schema-evolution.md` 的边界注册表与 lineage 文本。

### 域层过滤（packages/catalog）

- `character.ts` 新增导出常量 `NAI_IMAGE_THEME = 'nai'`（与现有 'female'/'special' 字面量同处）。
- `characterPortraitAssetsFor(character, variant, options?: { includeNai?: boolean })`：默认 `includeNai: true`，保持所有现有调用方行为不变；`includeNai: false` 时从默认分组再排除 `theme === 'nai'`（female/special 分组本就不含 nai）。
- `characterPrimaryPortraitFor(character, variant, index, options?)` 透传 options，保证主图与缩略图分组一致。

### Modal 消费（仅 modal 范围）

- `CharacterModalShell` 从 `useUserPreferences()` 取 `imagePreferences.nai`，向下传递 `includeNaiPortraits` prop：`CharacterModalShell → CharacterDetailContent → CharacterPortraitMedia`（prop 默认 `true`，不影响 embed 等其他渲染方）。
- `CharacterPortraitMedia` 的 `characterPrimaryPortraitFor` 与 `portraitGroups` memo 使用该 prop。
- Shell 中的 `prefetchCharacterPortraitThumbnails(character.images)` 在关闭时先过滤 nai 图片（用 `NAI_IMAGE_THEME`），保证"不显示即不加载"。

### 设置弹窗多页化（packages/ui，Workshop 兼容）

- `AccountSettingsDialog` 新增可选 prop `sections?: readonly AccountSettingsSection[]`，`AccountSettingsSection = { id, label, icon?, content }`。
- 内部 `useState` 跟踪活跃分区（默认 account）。nav 由"账户 + sections"组成；**仅当存在额外分区时**条目才渲染为 `<button type="button">`（现有 `.c-settings-dialog__navigation-item` CSS 本就是 button 语义），活跃项保留 `is-active` + `aria-current="page"`；无额外分区时维持原有的被动 `<span>` 标签（Workshop 依赖其不参与焦点序列）。选中额外分区时以其 `content` 替换账户 `<section>`（content 自带标题结构）。不传 `sections` 时行为与今天完全一致，Workshop 包装器零改动。

### Wiki 图片设置页

- 新组件 `apps/wiki/src/modules/catalog/preferences/ui/ImageSettingsSection.tsx`：分区标题（eyebrow + h2，复用 `c-settings-dialog__*` 类）+ 设置行。
- 通用行组件 `SettingsToggleRow`（同目录）：`{ label, description, checked, onCheckedChange }`，`<button role="switch" aria-checked>` 自定义开关，BEM 类 `c-settings-toggle*`；CSS 放 `preferences/ui/image-settings.css` 并在 `globals.css` 注册。该页会有更多设置项，行组件是有依据的复用而非投机抽象。
- `CatalogAccountSettingsDialog` 传入 `sections=[{ id: 'image', label: '图片', icon: ImageIcon, content: <ImageSettingsSection/> }]`，从 `useUserPreferences()` 读写 nai 偏好。复制文案：标题"图片设置"，开关标签"NAI 图片"，说明"开启后，角色详情中会显示并加载 NAI 标签的图片"。

### 测试边界

- codec 单测：v1 round-trip、垃圾/标量/未知版本 fail closed（`client/preference-storage-codecs.test.ts` 既有模式）。
- 域单测：`includeNai` 过滤与默认行为（`packages/catalog/src/character/domain/character.test.ts`）。
- Provider 测试补充 nai 切换；`ImageSettingsSection` 渲染与 `role="switch"` 切换行为各一个聚焦测试。

## [S3] Out of Scope

- Gallery 卡片缩略图、独立角色页（`StandaloneCharacterPage`，自有立绘渲染路径）、OG/分享图：均不接入该偏好，行为不变。
- 不改动 `PortraitPreferences` / `default-portrait` cookie 契约，不动迁移码导入流程。
- Workshop 不新增图片设置页（仅共享组件 API 向后兼容地扩展）。
- 不做 nai 的 SSR 感知；hydration 前按默认关闭渲染是可接受的一帧差异（modal 为客户端交互路径，打开时早已 hydrated）。

## Tasks

- [x] T1: ImagePreferences 域类型 + v1 envelope codec + Provider 接线 + codec/provider 测试 — acceptance: 新 key 读写 round-trip，非法字节 fail closed 到 `{ nai: false }`，`useUserPreferences()` 暴露 `imagePreferences`/`setImagePreference` (covers: S2)
- [x] T2: catalog 域 `NAI_IMAGE_THEME` + `includeNai` 选项与单测 — acceptance: `includeNai: false` 时默认分组与主图选择均不含 nai，缺省行为不变 (covers: S2)
- [x] T3: `AccountSettingsDialog` 支持 `sections` 多页导航 — acceptance: 传 sections 时可切换分区且 aria-current 正确；不传时结构与今天一致，`apps/workshop` 类型检查通过 (covers: S2)
- [x] T4: wiki 图片设置页（ImageSettingsSection + SettingsToggleRow + CSS + 弹窗接线）— acceptance: 设置弹窗出现"图片"分区，开关默认关，切换即持久化并刷新后保留 (covers: S2; depends: T1, T3)
- [x] T5: modal 过滤与预取接线 — acceptance: 偏好关闭时 modal 主图/缩略图/预览/预取均不含 nai 图片，开启后恢复 (covers: S2; depends: T1, T2)
- [x] T6: 更新 `docs/architecture/schema-evolution.md` 注册表 — acceptance: 浏览器存储 lineage 与边界表包含新 key 与 v1 契约 (covers: S2; depends: T1)
