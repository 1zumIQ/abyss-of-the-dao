---
feature: tavern-local-content-safety
status: delivered
updated: 2026-08-22
branch: preview-cf
commits: cc460d18a..48907f536
---

# Tavern Local Content Safety

## Report

**What was built** — Tavern observation 与严格 write contract 继续保持为两条边界，所有原始
宿主写入仍由唯一 owner bridge 负责 targeted mutation、精确 CAS、未知字段 round-trip 与持久化
确认，没有旧整表 writer、兼容 alias、双写、历史 session reader、通用 command bus 或 JSON
Patch。八条角色池 Regex 的最终领域模型拆成三个正交维度：物理成员的内容匹配事实、整组的
`reviewed(componentId) / custom / unavailable` 观察事实，以及 proposal 的 nullable reviewed
target；`custom` 不再承担全局 blocking 语义。

source-backed 一侧仅作为非 reviewed 组的物理 locator/observation owner，generated peer 只保留
reviewed target 对照，不重复诊断、统计或 diff，也不会冒充 active implementation。真实 detail
从已验真的 CardManifest 提供公开 Regex 标题，所以 `7 × source + 1 × modified` 快照会显示一条
具体“本地已修改”且允许 enabled-only 编辑；默认 target 为 `null` 并原样保留正文，无关 Package、
Regex、Worldbook 和依赖继续检查。Package 明确依赖 Workshop 实现或用户显式选择 reviewed 实现
时，真实 resolver 才选择对应候选；前者生成完整八成员 replacement，后者成为 solver root。

enabled-only proposal 虽同步两个逻辑 peer 的开关事实，但公开 diff 和 apply plan 只有一个物理、
content-preserving field change；`unavailable` 或 locator 冲突只让相关依赖/操作 fail closed。
diagnostic effect 现在只有领域层一个权威，UI severity 与最终 verdict invariant 均从它派生，因此
本地修改不再触发 `Final verdict must match its fixed diagnostic effects`。本轮没有修改 v5.3
Catalog 中的 `\\[RANDOM_NPC\\]/g` reviewed 内容或实际 Regex 执行语义。

**Verification** — 独立 reviewer 对 `cc460d18a..48907f536` 做最终只读复审，并运行真实
Worker + WASM、binding、diff、proposal、resolver、graph/detail 与 apply-plan 的 7 个相关文件，
结果 `138/138` tests PASS；`pnpm --filter @daoyuan/workshop typecheck`、Catalog typecheck、Catalog
protocol `13/13` 与 `git diff --check cc460d18a..48907f536` 均 PASS，结论为 PASS，无 Critical、
High、Medium 或 Low finding。实现阶段另通过 Workshop Rust/WASM `7/7`、unit/integration `498`
files、`3848/3848` tests、durable workflow `8/8`、Workers `18/18`，以及最终修正聚焦套件
`136/136`、定向 ESLint；Catalog 全量 `189/189`、Scripts 全量 `442/442` 也在受影响检查中通过。

首个实现提交前根级 `pnpm check` 为 `43/43` tasks PASS，pre-commit affected gate 为 `42/42`
PASS。最终修正后两次完整并发 gate 分别只剩未改文件中的 React 懒加载/`act(...)` 时序波动：
`WorkshopTavernConnectionBadgeSlot` 和 `ConsumerReleaseShowcase`；脱离全仓并发后分别 `2/2` 与
`10/10` PASS，本 feature 的真实相关套件均未失败。未部署、未发布 Scripts、未修改第三方 checkout、
未写入真实 Tavern，也未通过 Chrome 操作真实会话；宿主实际 CAS、事件和持久化时序保留为上线前
Tavern 验收边界。

**Journey log**

1. 初始异常不是 Regex 语法解析失败，而是同一个 group diagnostic 同时承担成员内容、组级分类与
   写入 applicability，且领域/UI 各维护一份冲突的 effect authority。
2. 先加入真实签名 Tavern snapshot → Worker → projection 回归，旧实现稳定复现最终 verdict Zod
   错误；这避免只把 presentation severity 改成 warning 的局部修补。
3. 首轮独立复审发现 custom 事实虽可求解，却没有真实 graph observation owner，并且一个物理修改
   被 source/generated 虚拟 peer 双计数、双 diff；最终以唯一物理 owner 收敛，而没有引入第三个
   solver component。
4. 最终并发 gate 暴露两处未改 React 测试的 `act(...)` 时序波动；分别单独复现为全通过，因此没有
   扩大范围修改无关 UI 测试，并在报告中保留了完整验证边界。
5. `\\[RANDOM_NPC\\]/g` 的实际内容纠错被明确留在本 feature 之外；本次只修本地差异的观察、
   依赖解析、展示与安全 mutation 语义。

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

The delivered custom-group model still conflates three independent facts. A uniquely
located Regex whose observable content differs from both reviewed implementations is an
ordinary local modification; the eight-member aggregate is then custom; and only a
concrete mutation can determine whether overwriting it is applicable. Today one
`unrecognized` value and one diagnostic code represent all three. Domain verdict and UI
presentation assign that code different effects, so a real Tavern import reaches a
`valid-with-warnings` verdict and is then rejected by the final projection schema as
`Final verdict must match its fixed diagnostic effects`. Even if that presentation drift
were patched, the resolver receives custom components as `fixed` with `enabled: null`
and rejects the whole dependency check instead of producing a normal dependency result.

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

Replace the current `selection + selectedComponentId + applicable` model with three
orthogonal final-state contracts:

1. Each reviewed physical Regex first uses the ordinary entry matcher. A unique readable
   locator is `exact` when its observable content matches that manifest entry,
   `alternative` when it exactly matches the peer implementation, and `modified` when it
   matches neither. Only that physical member receives
   `CARD_MANIFEST_ENTRY_CONTENT_MODIFIED`; one custom member must not rewrite the other
   seven members' entry facts or diagnostics.
2. The group observation is a discriminated fact: `reviewed(componentId)` when all eight
   members equal one reviewed implementation, `custom` when all eight locators are unique
   and readable but their contents are modified or mixed, and `unavailable` when the
   reviewed structure, locator uniqueness, content, or enabled state is insufficient for
   safe targeting. Custom is structurally addressable and is not itself a verdict
   diagnostic. Unavailable retains the precise member locator/readability diagnostics;
   it is also not promoted into a global resolver failure.
3. Proposal intent separately carries a nullable reviewed target component. `null` means
   preserve the observed custom group; a reviewed target means the operation proposes
   that complete implementation. Only `unavailable` observations reject target selection.
   The apply plan derives write applicability from this explicit target and the fresh
   member CAS, never from a global diagnostic effect.

Resolver input exposes reviewed and custom groups as one implementation choice. A custom
group has no currently satisfied implementation and no implicit replacement preference:
when no selected Package or relation requires either implementation, resolution leaves
the target `null` and preserves all local content; when a Package requires the Workshop
implementation, resolution normally selects that reviewed candidate and the proposal
shows the resulting member content replacements. Until the user applies that visible
proposal, no Tavern write occurs. An unavailable component is represented as unavailable
to dependency resolution, so a relation that actually requires it becomes normally
unsatisfiable while unrelated packages and components still resolve.

Enabled-only edits are physical-entry mutations rather than implementation selection.
For an addressable custom group, editing either logical peer synchronizes the proposed
enabled value for that one shared physical member and emits an ordinary built-in Regex
change with identical initial/target content and `implementation: null`. The owner bridge
therefore patches only `disabled` under the existing locator/content CAS and preserves
the local Regex body, substitute mode, unknown fields, other members, and order. Selecting
a reviewed target instead produces one complete reviewed eight-member intent; members
that already match the target remain part of group CAS, while only the final reviewed
content and explicitly proposed enabled values are written.

The plan and Controller continue to reject an unreviewed target, unavailable group,
duplicate or crossed ID/name locator, character drift, or fresh content drift in an
actual mutation target before the first host write. These conditions scope the failed
operation; they do not make snapshot import, browsing, or unrelated dependency checking
an engine failure.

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

Diagnostic business effect has one domain-owned authority. Actual, resolution, and
check diagnostics resolve their `warning`, `blocking`, or `no-verdict` effect from that
authority. UI presentation owns only category and copy; overlay severity is derived from
the domain effect. The final projection schema continues to reject an internally
inconsistent verdict, but validates it against the same domain effect rather than a
second hand-maintained presentation table. Remove
`CARD_MANIFEST_REGEX_IMPLEMENTATION_UNRECOGNIZED`: member-level modified/locator
diagnostics describe the observable facts, while group classification and mutation
applicability remain typed state rather than overloaded verdict codes.

Regression coverage must prove the real boundaries rather than helper text:

- editor-shaped `NaN` depths and legacy character Regex values produce a valid bounded
  snapshot with `null` depths;
- observed fractions are retained, while the strict write contract still rejects them;
- unrelated Worldbook failures and counts are not opened by ownership scanning;
- targeted Regex and primary-switch writes preserve unknown raw fields,
  `substituteRegex`, unrelated objects, and order;
- unrelated edits between prepare and apply are preserved, while mutation-target drift
  is stale before the first write;
- seven exact members plus one unique locally modified member import through the real
  Worker projection, show local modification without an engine error, and leave an
  unrelated dependency visible and checkable;
- a custom eight-member implementation remains unchanged under unrelated resolution,
  satisfies neither reviewed implementation, and becomes a reviewed replacement only
  when a selected dependency or direct intent targets that implementation;
- custom enabled-only edits produce a field-only change and preserve content; reviewed
  replacement covers all eight members, including mixed or already-matching members;
- unavailable groups make only dependencies or mutations that require that group fail;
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
- Correcting the catalog source expression `\\[RANDOM_NPC\\]/g`, rebuilding published
  CardManifest/Registry bytes for that content change, or deciding its intended Tavern
  execution semantics.
- Adopting the separate untracked Workshop installation/activation redesign; this
  amendment changes only local content observation, resolution, proposal, and mutation
  applicability.
- Adding a generalized host mutation framework, migration layer, historical session
  protocol reader, deployment, Scripts release, or real Tavern data mutation.

## Tasks

- [x] T4: Rebaseline member binding and implementation-group observation — acceptance: one unique modified physical Regex yields one member-level local modification, seven unaffected exact members, and a `custom` addressable group; missing, duplicate, crossed, or unreadable members yield `unavailable` without a group-level blocking diagnostic (covers: S2.4)
- [x] T5: Separate proposal target from observed implementation and resolve custom/unavailable groups normally — acceptance: unrelated resolution preserves a null custom target, a Package dependency can select the reviewed Workshop target, and unavailable groups only make relations targeting them unsatisfiable (covers: S2.4; depends: T4)
- [x] T6: Produce target-scoped enabled and reviewed replacement plans — acceptance: a custom member switch emits one content-preserving enabled-only change; a custom or mixed group selected for replacement carries all eight reviewed members, preserves proposed enabled values, and remains guarded by target CAS (covers: S2.3, S2.4; depends: T4, T5)
- [x] T7: Unify diagnostic effect authority and add real projection regressions — acceptance: UI severity and projection invariants derive from domain effects, the overloaded group code is absent, a seven-exact/one-modified Tavern snapshot imports through the real Worker as reviewable local content, and unrelated graph/dependency facts remain available (covers: S2.5; depends: T4, T5)
- [x] T8: Verify the amended contract end to end — acceptance: focused binding, proposal/resolver, apply-plan, projection/interaction, Worker runtime, affected typecheck/lint, and workspace checks pass without deployment, Scripts release, catalog-content mutation, or real Tavern writes (covers: S2.4, S2.5; depends: T6, T7)
