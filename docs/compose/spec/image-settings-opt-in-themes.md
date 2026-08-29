---
feature: image-settings-opt-in-themes
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: 872366140913a486102a966914640d5f72e27740..556ce569f00a421265f97d0ce8e391c3a790dd6c
---

# Image Settings — Opt-in Image Themes

## Report

**What was built** — Wiki 图片设置现在以 current-only Envelope v1 保存 `{ nai, real }`，
“NAI 图片”和“真人图片”两个开关独立且默认关闭。设置页通过一份局部只读定义复用现有
`SettingsToggleRow`，没有新增 store、context、hook、注册器或表单框架。

Catalog 与 modal 的过滤链已收敛为一个 `excludedThemes` 集合：Wiki preferences domain 唯一负责
把关闭的 opt-in theme 投影为集合，Shell 将同一集合交给主图选择和媒体组件；媒体在分组前过滤，
因此主图、切换控件、预览和预热使用同一可见图片闭包。逐主题 `includeXxx` options/props 已删除，
未来新增同类开关不再扩张跨层 API。

**Verification** — `packages/catalog: pnpm typecheck && pnpm lint && pnpm test:unit` PASS
（42 files / 256 tests）；`apps/wiki: pnpm typecheck && pnpm lint` PASS；Wiki focused vitest PASS
（5 files / 49 tests）；`apps/wiki: pnpm test:unit` PASS（241 files、5 skipped；1613 tests、34 skipped）；
`git diff --check` PASS。提交钩子 `check:affected` 40/40 tasks PASS，覆盖 Catalog Data 309 tests、
Scripts 558 tests、Workshop 4065 tests、Workshop workflow/Cloudflare worker workflow、Wiki、Catalog、
typecheck、lint 与 module boundaries。独立 reviewer 审查
`872366140913a486102a966914640d5f72e27740..556ce569f00a421265f97d0ce8e391c3a790dd6c`，
四项结论全部通过，critical findings 为 0。

**Journey log** —
- 初版按主题增加 `includeNai` / `includeReal` 及对应 props，会让每个未来开关扩张整条调用链；
  修订为一个 excluded-theme set 后，产品字段仍显式，过滤 transport 保持固定。
- 图片偏好尚未发布，因此直接重定基线为 Envelope v1 `{ nai, real }`；没有 v2、旧 `{ nai }`
  reader、alias、迁移或双写。
- 自审删除了集合成为事实源后无消费者的主题常量，以及没有提供真实约束收益的 UI `satisfies`，
  只保留 tuple/type、投影函数、集合契约和设置数组四个有当前复用依据的原语。
- Wiki lint 曾发现 UI 新增了未登记 domain import，并要求 memo 使用完整稳定依赖；最终复用既有 client
  边界且以稳定 `imagePreferences` 对象为依赖，没有注册新 public entry 或增加抽象层。
- 独立审查确认过滤发生在唯一 `groups` 输入之前，主图、controls、preview 与 warming 不存在第二条
  未过滤图片路径；浏览器网络录制未执行，但不构成未满足的验收项。

## [S1] Problem

Wiki 图片设置需要在已有默认关闭的 NAI 图片开关旁增加同样默认关闭的真人图片开关，
真人图片对应 Catalog 中现有的 `theme === 'real'`。当前原型把每个主题建模为独立的
`includeXxx` option 和跨组件 prop；继续沿用会让 Catalog、modal shell、详情组件与媒体叶子
随开关数量同步扩张，形成重复条件和不必要的 API 面积。

本次需保留用户可观察行为与 current-only Envelope v1 基线，同时把跨层过滤能力收敛为一个
窄的主题集合契约。未来增加同类开关时可以扩展偏好 schema、设置项定义与默认值，而无需继续
增加 `includeXxxPortraits` 透传链。

## [S2] Design

### 图片偏好与存储契约

- `ImagePreferences` 直接以可选图片 theme 为键，当前为 `{ nai: boolean; real: boolean }`；两项
  默认均为 `false`，彼此独立。
- `daoyuan_character_gallery_image` 尚未发布，继续使用 current-only Envelope v1。v1 当前唯一
  data shape 直接重定基线为 `{ nai, real }`；不增加 v2、旧 `{ nai }` reader、alias 或迁移。
  损坏数据、缺失字段和未知未来版本失败关闭到两项全关。
- `UserPreferencesProvider` 继续只暴露一份 `imagePreferences` 和通用
  `setImagePreference(key, enabled)`；不新增 store、context、hook 或同步状态。

### Catalog 主题过滤契约

- Catalog 明确导出当前 opt-in themes（`nai`、`real`）及其类型，作为偏好键与图片 theme 的同一
  字面量事实源；female/special 立绘 variant 仍保持现有独立语义。
- `characterPortraitAssetsFor` / `characterPrimaryPortraitFor` 只接受一个可选的
  `excludedThemes: ReadonlySet<string>`，默认空集合以保持不使用 Wiki 偏好的其他调用方行为。
  默认立绘分组排除集合中精确命中的 theme；female/special 分组规则不变。
- 删除 `includeNai`、`includeReal` 及其他按主题增长的 option，不保留兼容 facade。

### Wiki 偏好投影与 modal 消费

- Wiki preferences domain 从一份 `ImagePreferences` 派生 disabled theme set：值为 `false` 的
  opt-in theme 进入集合。该投影是偏好到图片过滤策略的唯一 owner。
- `CharacterModalShell` 只计算并传递一个 `excludedPortraitThemes`；
  `CharacterDetailContent → CharacterPortraitMedia` 只透传这一个 prop。主图选择、媒体分组、
  缩略图预览与预热共享同一集合，保证“不显示即不加载”。
- 删除 `includeNaiPortraits`、`includeRealPortraits` 透传链。未来增加同类 theme 时不改变 modal
  组件 API 或 Catalog helper options。

### 设置页结构

- `ImageSettingsSection` 使用一份局部、只读的设置项定义渲染现有 `SettingsToggleRow`，每项包含
  preference key、用户文案和说明；当前两项为“NAI 图片”和“真人图片”。
- 该定义只消除已经存在的重复行并保证 key 类型安全，不引入动态注册、插件系统、表单框架或
  新组件层。未来新增开关仍需显式更新 v1 schema、默认值和设置项定义。

### 复杂度预算与测试边界

- 本次允许的复用原语只有：一个 opt-in theme 字面量集合/类型、一个 disabled-theme 投影、一个
  `excludedThemes` 过滤契约和设置项数组；不得引入通用策略引擎、主题注册表、provider 层级或
  第二套过滤状态。
- codec/provider 测试证明 v1 current shape、两项默认关闭、独立更新及 discarded shape fail closed。
- Catalog 测试证明同一集合可同时或分别排除 NAI/real，且缺省行为、female/special 不变。
- modal 测试证明一个集合同时控制主图候选、切换控件与媒体预热输入；设置页测试按可访问名称
  证明两个 switch 默认关闭且独立切换。
- 独立审查除规格一致性、正确性和代码库一致性外，必须单列“复杂度合理性”：逐项判断新增原语
  是否由当前两个主题的真实复用支撑、未来扩展是否减少跨层改动，以及是否存在过度设计。

## [S3] Out of Scope

- Gallery 卡片、独立角色页、OG/分享图和 rankings 不接入该偏好，行为保持不变。
- 不改动 `PortraitPreferences`、`default-portrait` cookie 或偏好迁移码。
- 不把所有开放 theme 都做成设置项，也不让任意数据 theme 自动生成用户设置。
- 不新增 SSR 图片偏好投影、共享 UI 框架、动态注册机制或历史存储兼容。

## Tasks

- [x] T7: current-only v1 图片偏好扩展与设置项结构化 — acceptance: v1 只接受 `{ nai, real }`，两项默认关闭且可独立持久化；设置页复用同一行组件呈现两个可访问 switch (covers: S2)
- [x] T8: 收敛 Catalog 与 modal 为 excluded theme set — acceptance: 代码中不再存在 `includeNai`、`includeReal`、`includeNaiPortraits` 或 `includeRealPortraits`；一个集合一致控制主图、分组、预览与预热，其他调用方缺省行为不变 (covers: S2; depends: T7)
- [x] T9: 更新生命周期文档与行为测试 — acceptance: schema 文档登记 v1 `{ nai, real }` current-only 契约；codec、provider、Catalog、设置页和 modal 聚焦测试覆盖独立开关及过滤边界 (covers: S2; depends: T7, T8)
- [x] T10: 完成类型、lint、测试与独立复杂度审查 — acceptance: 聚焦验证全部通过；review 分别给出规格、正确性、代码库一致性和复杂度合理性结论，且无 critical finding (covers: S2; depends: T9)
