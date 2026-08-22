---
feature: tavern-local-content-safety
status: delivered
updated: 2026-08-22
branch: preview-cf
commits: 08f884774,e4f7bfd7c,98b46f7a5,7e235db03,889f2ba09,bc3d749b3
---

# Tavern Local Content Safety

## Report

### Delivered

- Tavern observation 与 Workshop write contract 已彻底分离。角色 Regex 读取按真实宿主语义容忍
  缺失集合、历史 ID、旧字段和编辑器产生的非有限 depth；只把 `undefined`、`null` 与非有限
  number 归一为不限深度，字符串等未知类型仍安全拒绝。严格 UUID、整数和完整行为约束只用于
  package、managed inventory 与真正的写入目标。
- Bootstrap 只负责父窗口发现、controller 加载与 bridge 注册；所有接触 Tavern 原始对象的写入
  集中在唯一 `owner-bridge`。该边界提供 Regex targeted mutation、primary Worldbook enabled
  switch、managed Worldbook replacement 与 character additional Worldbook rebind 四类窄操作，
  没有旧整表 writer、兼容 alias、双写、历史 session reader、通用 command bus 或 JSON Patch。
- Regex 写入以 current character avatar 加 `id OR expected scriptName` 做 owner-local CAS；新目标要求
  ID 与 marker 均不存在。只更新目标项并保留无关 Regex 的原始对象、未知字段、
  `substituteRegex` 与相对顺序，同时兑现 release 的 managed Regex 顺序。角色切换、目标漂移、
  locator 重复和 marker 碰撞均在第一笔宿主写入前成为 `stale + partial:false`。
- Primary Worldbook switch 只修改目标 raw entry 的 `disable`；managed Worldbook replacement 以
  exact raw fingerprint/absence 做写前 CAS。两者都复用 `worldinfo_updated` 与后端直读确认，
  保留所有未建模字段；缺失、重复 UID、expected state 漂移在写前判 stale，写入开始后的持久化
  不确定性才判 partial。
- Additional Worldbook rebind 固定当前 avatar 与完整旧 bindings，只向宿主写发生变化的
  `additional`，然后调用真实 `builtin.saveSettings`。成功后只接受 Tavern 当前
  `{ settings: JSON string }` 响应，经 16 MiB UTF-8 上限与有界 Zod schema 解码，再从持久层精确
  确认当前角色唯一记录及目标 additional bindings；内存更新不再被误认成 durable success。
- Ownership 扫描只打开当前绑定或 reserved-prefix 的候选 Worldbook；失效 reserved binding、重复
  名称、控制词条损坏与 inventory ambiguity 继续 fail closed。普通无关 Worldbook 的总词条数、
  读取异常和内容结构不再阻断 Workshop。普通 local modification 保留 warning 语义；八条 Regex
  的自定义实现只限制该实现组的自动替换，不再全局阻断无关操作。
- Runtime 与 Workshop capture 共用同一宽容 observation，因此一个编辑器保存出的 `NaN`、旧式
  ID、缺省字段或无关本地 Regex 不再清空角色池和图片运行时。安全诊断保持字段级且不泄漏 Regex
  表达式、替换文本、Worldbook 正文、名称或 marker 内容。

### Verification

- 聚焦真实边界的 5 个 Scripts 文件：`78/78` tests PASS；完整 Scripts：`46` files、`436/436`
  tests PASS；Scripts typecheck、定向 ESLint 与 `git diff --check` PASS。
- 根级 `pnpm check`：`43/43` tasks PASS；最终两个实现提交的 pre-commit affected gate 均为
  `42/42` tasks PASS。Workshop unit/integration 为 `498` files、`3830/3830` tests，durable
  workflow `8/8`，Workers `18/18`；module boundaries 覆盖 `3432` 个 production sources。
- 独立 reviewer 在多轮复审中找出 raw owner CAS、unknown-field round-trip、managed order、reserved
  binding、持久化确认和真实宿主 capability/response shape 等问题；每轮均修复后重审。最终对完整
  protocol → adapter → Controller → owner → durable readback 链明确 PASS，未发现可操作的
  correctness、数据完整性、并发或架构问题，并确认当前实现是单一 final-state contract。
- 未部署、未发布 Scripts、未修改 ignored TauriTavern/JS-Slash-Runner checkout，也未写入真实 Tavern
  数据。真实嵌入会话中的路由、事件与持久化时序仍属于上线前宿主验收边界。

## [S1] Problem

Workshop currently uses one strict canonical model for three different jobs: observing
third-party Tavern data, deciding whether a known Workshop target is writable, and
reconstructing complete Regex/Worldbook collections for host writes. Real Tavern data
does not satisfy that assumption. In particular, the Regex editor writes empty depth
inputs as `NaN`; JS-Slash-Runner passes that value through because `typeof NaN ===
'number'`; the Scripts adapter then rejects the complete current-character Regex
collection because the Workshop write schema accepts only integers or `null`.

The same ownership error gives unrelated local content an excessive blast radius:
legacy Regex identities and finite non-integer host values can reject a complete
snapshot; ownership discovery reads every Worldbook; a full snapshot hash makes
unrelated edits stale; complete Regex and primary-Worldbook rewrites discard host fields
that the Workshop projection does not model. Editing one of the reviewed eight Regex
members also turns the complete implementation group into a blocking diagnostic, even
when the requested operation does not mutate that group.

## [S2] Design

### [S2.1] Separate observed host data from writable Workshop targets

Keep the existing strict Regex and Worldbook schemas as the write contract for package
artifacts, generated targets, managed inventory, and full managed-Worldbook writes. Add
bounded observation schemas for Tavern snapshots:

- observed Regex IDs are bounded, trimmed host identities rather than necessarily
  lowercase UUIDv4; managed and generated write identities remain lowercase UUIDv4;
- missing legacy booleans and arrays are normalized according to Tavern runtime defaults;
- non-finite Regex depth sentinels normalize to `null`; finite host numbers are observed
  without truncation, so local fractions become modified content instead of poisoning the
  collection;
- `substituteRegex` is part of observed Regex behavior and defaults to `0` only when the
  host field is genuinely absent;
- observed Worldbook numeric behavior accepts bounded finite host values, while the write
  schema continues to require the current integer contract.

The session-scoped Workshop Tavern protocol is current-only and may be atomically
rebaselined across Catalog, Scripts, and Workshop. Tavern durable binding/ledger schemas
remain unchanged. Existing total entry, text, node, and snapshot-byte limits continue to
reject the complete capture; this change does not truncate oversized local content or
silently claim complete coverage.

### [S2.2] Read character Regex from the raw SillyTavern owner

The Scripts owner bridge reads current-character `regex_scripts` from
`SillyTavern.getContext()` instead of using JS-Slash-Runner's lossy TavernRegex
projection. The adapter still decodes the result from `unknown` and owns all defaults,
bounds, enum mapping, and privacy-safe diagnostics. Global and current-preset Regex stay
optional best-effort JS-Slash-Runner captures because they do not participate in
character writes and their unavailable coverage is already explicit.

Ownership discovery only opens plausible ownership books: books currently bound as
additional character Worldbooks and books using the reserved `DaoYuan Workshop · `
prefix. The full host name list may contain unrelated books without making their entry
counts or read failures part of Workshop ownership. Candidate names, current bindings,
control entries, duplicate candidates, and ambiguous installations remain strictly
bounded and fail closed.

### [S2.3] Replace lossy collection writes with owner-local targeted mutation

The Scripts owner bridge is the only layer allowed to translate Workshop mutations into
Tavern raw writes. Bootstrap retains only discovery, loading, and registration. Add four
narrow current-state operations:

1. Character Regex mutation removes only previously Workshop-managed IDs, upserts only
   planned managed/generated targets, and patches only explicitly selected built-in
   targets. It operates on the current raw array, requires unique target identities,
   preserves order and every unrelated raw object, and preserves unknown fields. An
   enabled-only change updates only `disabled`; a reviewed implementation replacement
   writes its complete supported behavior including `substituteRegex`; a Workshop-owned
   package Regex is written from the strict target contract. Persistence uses
   `writeExtensionField`, followed by the existing host refresh boundary.
2. A primary Worldbook switch loads the raw Worldbook, verifies the expected UID and
   enabled state, changes only that entry's `disable` field, and persists the complete raw
   data through SillyTavern's `saveWorldInfo`. The existing event plus direct server
   readback confirmation is reused, so unknown entry fields and unrelated entries round
   trip unchanged. Complete replacement remains valid only for the Workshop-owned managed
   Worldbook.

3. Managed Worldbook replacement carries exact fresh raw state, or expected absence, to
   the owner boundary. It performs CAS immediately before the host writer and then uses
   the same durable event/server confirmation.
4. Character Worldbook rebind pins the avatar and exact previous bindings, changes only
   `additional`, explicitly persists through `builtin.saveSettings`, and confirms the
   target from Tavern's bounded persisted settings snapshot.

Controller readback verifies each targeted observable result and owner tests verify raw
unknown-field preservation, unique locators, character identity, durable confirmation,
and the boundary between pre-write stale and post-write partial failure. No generic
mutation command bus, compatibility alias, dual path, or arbitrary JSON patch API is
introduced.

### [S2.4] Scope concurrency and custom implementation handling to mutation targets

Apply preflight continues to pin the character, reject blocked ownership, and compare the
managed installation revision and managed inventory state. It then compares only the
sources that the prepared plan will mutate: selected Regex identities and initial
observable behavior, primary Worldbook UID entries, and the current managed inventory
being replaced. Unrelated character Regex, unrelated Worldbooks, card display name,
optional global/preset Regex, and environment discovery do not make the plan stale.

An eight-member Regex group whose content is neither the reviewed source nor generated
implementation becomes a warning with `selectedComponentId: null`, not a global blocking
diagnostic. The group is never auto-rewritten. Unrelated valid operations can proceed;
an explicit user selection of either reviewed implementation produces the existing
reviewed eight-member replacement plan from the custom state. The plan and Controller
continue to reject partial groups, ambiguous locators, unreviewed targets, or background
content drift in any member actually being replaced.

The runtime character/image projection consumes the same tolerant raw character Regex
observation. Therefore editor-produced `NaN`, legacy optional fields, custom substitute
mode, and non-UUID unrelated Regex no longer clear the Workshop runtime. Genuine
ownership corruption, unavailable required managed content, and hard resource-limit
violations continue to fail closed.

### [S2.5] Diagnostics and verification boundary

Adapter failures retain the existing privacy rule: no local Regex text, Worldbook
content, script name, or entry marker is emitted. Where a host value remains
unrepresentable, use stable field-level diagnostics (for example Regex identity,
placement, or depth) instead of folding every issue into the generic collection field.

Regression coverage must prove the real boundaries rather than helper text:

- editor-shaped `NaN` depths and legacy character Regex values produce a valid bounded
  snapshot with `null` depths;
- observed fractions are retained, while the strict write contract still rejects them;
- unrelated Worldbook failures and counts are not opened by ownership scanning;
- targeted Regex and primary-switch writes preserve unknown raw fields,
  `substituteRegex`, unrelated objects, and order;
- unrelated edits between prepare and apply are preserved, while mutation-target drift
  is stale before the first write;
- a custom eight-member implementation permits unrelated apply and can only be replaced
  after explicit selection of a reviewed implementation;
- runtime refresh survives the representative locally edited Regex values.

## [S3] Out of Scope

- Editing, committing, releasing, or requiring changes in the ignored TauriTavern and
  JS-Slash-Runner reference checkouts.
- Relaxing durable Workshop binding/ledger identity, package marker validation,
  installation ambiguity checks, signed artifact validation, or managed-inventory
  ownership.
- Truncating or partially accepting snapshots that exceed the established 16 MiB,
  4,096-entry, string, node, or collection hard limits.
- Installing CSS or JavaScript package assets, changing Regex execution semantics, or
  compiling user Regex during capture.
- Adding a generalized host mutation framework, migration layer, historical session
  protocol reader, deployment, Scripts release, or real Tavern data mutation.

## Tasks

- [x] T1: Split observed and writable Tavern schemas and update current-only codecs — acceptance: representative legacy/finite host values decode into bounded snapshots, `NaN` depth normalizes to `null`, substitute mode participates in observable identity, and strict package/managed writes retain their existing integer/UUID constraints (covers: S2.1, S2.5)
- [x] T2: Add raw character-Regex observation and targeted Regex mutation to the Scripts bridge/adapter — acceptance: adapter capture accepts editor-shaped values; enabled-only and reviewed replacement mutations preserve unrelated raw objects, ordering, substitute mode, and unknown fields while strict managed targets write canonical behavior (covers: S2.2, S2.3; depends: T1)
- [x] T3: Scope ownership scanning and primary Worldbook writes — acceptance: only bound/reserved ownership candidates are opened; unrelated books cannot exhaust the ownership entry budget or fail its reads; primary switches change only the target raw `disable` field and retain durable event/server confirmation (covers: S2.2, S2.3; depends: T1)
- [x] T4: Replace full-snapshot CAS and global custom-group blocking with target-scoped behavior — acceptance: unrelated local edits survive apply, drift of every actual mutation target fails before writing, custom eight-member content permits unrelated plans, and only an explicit reviewed selection generates its replacement (covers: S2.4; depends: T1, T2, T3)
- [x] T5: Verify protocol, adapter, Controller, Workshop planning/verdict, and runtime behavior — acceptance: focused regression suites, affected typechecks/lint/module-boundary checks, and the real adapter probe pass; no external publish/deploy or real Tavern mutation is performed (covers: S2.5; depends: T2, T3, T4)
