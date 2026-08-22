---
feature: tavern-local-content-safety
status: delivered
updated: 2026-08-22
branch: dev-cf
commits: 01d83fca1..35c40bd9f
---

# Tavern Local Content Safety

## Report

**What was built** — tolerant Tavern observation 和严格 Workshop write target 继续保持为两个边界：
editor-shaped depth sentinel、旧宿主默认值和本地 Regex 正文可以被安全观察，但所有写入仍由 Scripts
owner bridge 在 fresh locator/content CAS 后做 targeted mutation、未知字段 round-trip、单次
`regex_scripts` rewrite 与持久化 readback。member content match、group
`reviewed(componentId) / custom / unavailable` observation、以及 carrier installation membership
彼此正交；本地修改只有 member-level warning，不再充当组级 resolver blocker 或写入 applicability。

与 CardComponent 安装模型合并后，custom/mixed 八成员组只安装一个 source-backed Legacy carrier。
它满足安装关系但不声称正文是 reviewed Legacy；Workshop peer 只是 available candidate。无关 resolver
检查保持 carrier 和正文，enabled-only 动作只改一个物理成员的 `disabled` 且不触发求解；Package
依赖或显式 Workshop installation 才以完整八成员 CAS 替换 carrier。proposal/main graph 因此始终只有
一个角色池注入节点，修复了截图中的“本地自定义 + Workshop 注入”双节点，同时没有削弱 custom
内容保留、target-scoped stale detection、Controller 单次写入或 readback 边界。

**Delivery and verification** — 本地内容安全提交通过真实双父 merge `35c40bd9f` 集成到 `dev-cf`，
第二父为 `preview-cf@b8980ac62`。独立 reviewer 抽查真实 Worker、binding/proposal、graph/detail、
apply plan、共享协议、Controller 和 owner bridge 后，对 correctness、数据完整性、原子 mutation 与
current-only 闭包均给出 PASS；唯一 Low 是本交付记录未更新，本次收尾闭合该项。完整验证证据与
安装语义规格一致：focused `195/195`、affected `42/42`、根级 check `43/43`、两套平台 build
各 `5/5`。没有部署、发布、远端数据写入或真实 Tavern mutation。

**Journey log**

1. 初始 local-content 修复证明自定义正文应是 warning 和可寻址 observation，而不是全局 blocking
   implementation failure。
2. 合并审查发现旧 nullable-target/two-peer proposal 会把一个物理组投影成两个安装节点；最终用
   single-carrier membership 取代该模型，而没有新增第三种组件。
3. reviewed、custom 和 mixed fixture 都覆盖 enabled-only、八成员 replacement、目标开关组合与
   no-op 防护；成员已经等于目标正文时仍保留在 CAS group。
4. 两份规格共用同一安装/启停边界，local content safety 不再被描述为独立、未跟踪的设计。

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
   locator records a source match, generated match, local modification, or unavailable
   observation. The one installed carrier projects ordinary `exact` or `modified` entry
   facts; only a physically modified source-carrier member receives
   `CARD_MANIFEST_ENTRY_CONTENT_MODIFIED`; one custom member must not rewrite the other
   seven members' entry facts or diagnostics.
2. The group observation is a discriminated fact: `reviewed(componentId)` when all eight
   members equal one reviewed implementation, `custom` when all eight locators are unique
   and readable but their contents are modified or mixed, and `unavailable` when the
   reviewed structure, locator uniqueness, content, or enabled state is insufficient for
   safe targeting. Custom is structurally addressable and is not itself a verdict
   diagnostic. Unavailable retains precise locator/readability facts and is not promoted
   into a global resolver failure.
3. Installation membership names exactly one physical carrier. A reviewed observation
   installs its matching peer; a custom observation installs the source-backed Legacy
   carrier without claiming that its bodies are reviewed Legacy content; unavailable
   installs neither peer. Proposal membership is the desired carrier, so no nullable
   target field, synthetic custom component, or simultaneous logical peer nodes exist.
   The apply plan derives write applicability from actual/proposed carrier difference and
   fresh member CAS, never from a global diagnostic effect.

Resolver input exposes the one addressable carrier as a replaceable implementation
preference. A custom group prefers its source-backed Legacy carrier and therefore remains
installed, satisfies installation-only relations, and preserves all local content when
no selected Package requires a different peer. A Workshop Character Package dependency
or explicit Workshop component installation selects the reviewed Workshop carrier and
the proposal atomically replaces Legacy instead of appending a second node. Until the
user applies that visible proposal, no Tavern write occurs. An unavailable group exposes
neither installable peer, so a relation that requires it becomes normally unsatisfiable
while unrelated packages and CardComponents still resolve.

Enabled-only edits are physical-entry mutations on the sole installed/proposed carrier,
not implementation selection. For an addressable custom group, editing a Legacy carrier
member emits one built-in Regex change with identical initial/target content and
`implementation: null`. The owner bridge therefore patches only `disabled` under the
existing locator/content CAS and preserves the local Regex body, substitute mode, unknown
fields, other members, and order. Selecting the other reviewed carrier instead produces
one complete reviewed eight-member intent; members already matching the target remain in
the group CAS, while only final reviewed content and explicitly proposed enabled values
are written. The implementation source is nullable for custom observations because the
installed carrier is known while its current content implementation is deliberately not.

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
- a custom eight-member group remains one installed Legacy carrier under unrelated
  resolution, does not claim reviewed Legacy content, and is replaced by Workshop only
  when a selected dependency or direct install targets that carrier;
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
- Adding a generalized host mutation framework, migration layer, historical session
  protocol reader, deployment, Scripts release, or real Tavern data mutation.

## Tasks

- [x] T4: Rebaseline member binding and implementation-group observation — acceptance: one unique modified physical Regex yields one member-level local modification, seven unaffected exact members, one addressable custom group, and exactly one source-backed installed carrier; missing, duplicate, crossed, or unreadable members yield `unavailable` without a synthetic component or group-level blocking diagnostic (covers: S2.4)
- [x] T5: Integrate proposal membership with custom/reviewed observation — acceptance: unrelated resolution retains one custom Legacy carrier, a Package dependency or direct install atomically replaces it with the reviewed Workshop carrier, the graph never contains both peers, and unavailable groups only make relations targeting them unsatisfiable (covers: S2.4; depends: T4)
- [x] T6: Produce target-scoped enabled and reviewed replacement plans — acceptance: a custom member switch emits one content-preserving enabled-only change; a custom or mixed carrier selected for replacement carries all eight reviewed members, preserves proposed enabled values, and remains guarded by target CAS (covers: S2.3, S2.4; depends: T4, T5)
- [x] T7: Unify diagnostic effect authority and add real projection regressions — acceptance: UI severity and projection invariants derive from domain effects, the overloaded group code is absent, a seven-exact/one-modified Tavern snapshot imports through the real Worker as one reviewable installed carrier, and unrelated graph/dependency facts remain available (covers: S2.5; depends: T4, T5)
- [x] T8: Verify the integrated contract end to end — acceptance: focused binding, proposal/resolver, apply-plan, projection/interaction, Worker runtime, affected typecheck/lint, and workspace checks pass without deployment, Scripts release, catalog-content mutation, or real Tavern writes (covers: S2.4, S2.5; depends: T6, T7)
