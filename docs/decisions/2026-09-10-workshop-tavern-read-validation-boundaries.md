# ADR: Narrow Tavern read validation and separate ownership discovery

> Status: Accepted; original read repairs delivered locally. The 2026-09-12 scope amendment is authoritative. A1/U1 remain separate verification items.
>
> Date: 2026-09-10. Source baseline: `a04dbdffe0b2f7cc74fd78a182caf1fddb985fd1`; component-semantics follow-up: `1aa165068024e453a84a7e005011954053744c97`.
>
> Ownership discovery reads only books retaining the literal physical prefix `DaoYuan Workshop · `. It does not scan ordinary additional bindings or recognize arbitrary names without the prefix. Prefix-preserving renames and orphan diagnostics remain supported. A user must restore the prefix and original character binding before operating on an old installation whose prefix was removed. Add no global scan, auto-rename, migration, or recovery mechanism.
>
> Sources: [Tavern architecture](../architecture/workshop-tavern-integration-v2.md), [character write identity](../compose/spec/workshop-tavern-character-write-identity.md), [capture scope](../compose/spec/workshop-tavern-capture-read-scope.md), [admission simplification](../compose/spec/workshop-tavern-admission-simplification.md), [failure ownership](../compose/spec/workshop-tavern-host-contract-failure-ownership.md), and [owning implementation specification](../compose/spec/workshop-tavern-read-validation-boundaries.md).
>
> This ADR authorizes no release or modification of user Tavern data.

## Context

Read operations inherited unrelated whole-editor, all-character, and full-book validation. The repair removes unnecessary read prerequisites while retaining real identity, authority, persistence, and write-target evidence. It does not build a dirty-editor framework, global blocker, unknown-state machine, scan-budget framework, automatic retry, second cache, or arbitrary MOD-effect proof system.

Live observations, isolated actual-owner reproductions, code/tests, and unverified reports are distinct evidence. The user's mutable production `latest` bundle was not pinned to an immutable release, so field observations do not establish exact equality with the source baseline. Third-party inspection used SillyTavern `8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8` and JS-Slash-Runner `71843967b272fb6f6011d9c645f24fae57865087`.

## Findings

### F1: Read-only Regex depended on complete editor JSON

The owner read persistent character identity/Regex, then required hidden editor JSON string equality. A live observation had 23 matching Regex rules but an unrelated stale top-level `chat` value; capture failed. Isolated reproduction also rejected unrelated creator notes, formatting differences, missing editor control, and empty Regex with unrelated JSON drift.

Whole-editor equality adds no evidence for the requested Regex. Real Regex disagreement remains protected. Separate read-only capture from write-time synchronization; keep post-write reread/confirmation. Relaxing read-only capture must not discard unsaved edits or change the current chat; any concrete refresh regression belongs to the owning write/refresh path. Do not replace whole equality with expanding irrelevant-field whitelists or require a new dirty-state tracker. Chat-switch sequencing plausibly explains editor drift but was not proved the only trigger.

### F2: Optional Worldbook display order blocked the whole book

Projection required every `displayIndex` finite. Removing this display-only field from an otherwise legal historical entry blocked the book. Supported SillyTavern behavior falls back to `entry.displayIndex ?? entry.uid`; use explicit host default and stable order without guessing body/identity/control corruption.

### F3: Ownership discovery inherited ordinary body projection

Scanning control entries called a full-book projection first. An unrelated ordinary additional book entry lacking display order was reported as a control-read failure. Credential discovery should validate control inputs, not require ordinary body projection. Under the accepted amendment, only prefix candidates are read; ordinary non-prefix additional books are skipped.

### F4: Name/current-binding reads required all character records valid

The full settings decoder validated every `charLore.extraBooks` before selecting the current character or listing `world_names`. Isolated input `{ "name": "someone-else", "extraBooks": null }` blocked otherwise valid current reads. Decode only bounded name strings or the matching current character record, while retaining current-target corruption/duplicate rejection and full raw binding CAS/persistence confirmation.

### F5: Prefix removal made an unbound installation undiscoverable

A valid current-character binding in an unbound prefix-preserving book was found; renaming it without the prefix omitted it. This proved missed discovery, not that later unsafe mutation occurred. The original all-name scanning proposal was explicitly withdrawn on 2026-09-12. The accepted product boundary requires restoring the prefix/original binding rather than global discovery. Names constrain discovery but never grant ownership or write authority.

### A1: Background content propagation and recovery

The content controller's authoritative scan also reads character Regex, so a shared read failure can clear entry/image/random candidate projections to read-failed. Public getters read the latest result and do not rescan per call; recovery uses existing chat events, bridge registration, or apply terminals. Live APIs were successful during inspection, so no live broken index was established.

Fix shared reading and reuse those triggers first. A remaining reproducible recovery gap is separate work; do not add polling/cache fallback preemptively. Never return another character's stale content.

## Unresolved component semantics

### U1: Not inferred selected does not prove disabled or irrelevant

An unlocated optional entry retains `sourceIndex: null`, `enabled: null`, and diagnostics. With no stored selection, only addressable components with observed enabled entries enter `actual.components`; an unaddressable component can therefore be absent from the logical set despite unknown or partly enabled physical state.

Unknown remains in `availableComponents`. Downstream proposals/verdicts must not interpret absence as disabled/nonexistent/no effect. Write-target safety, declared dependencies/conflicts, logical intent, and physical enable/execute evidence are different facts.

No end-to-end dependency/conflict/replacement/disable case was established here. Keep existing unknown/diagnostics; examine the relevant owner only when the operation or a declared relation depends on that component. Do not declare all execution safe, invent a global unknown blocker, require proof for unrelated custom content, or make U1 a prerequisite for read repairs.

ACU title changes and prior helper metadata gates explain earlier observations but do not justify UID-only claims or renewed install-directory/version detection. Existing admission simplification already narrowed optional unselected failures. It did not prove unlocated components disabled or semantically irrelevant.

## Decision

| Read responsibility | Accepted boundary |
| --- | --- |
| Character Regex capture | Persistent authority, current identity, actual Regex validation; no whole-editor JSON/DOM prerequisite. Keep write confirmation separately. |
| Worldbook display ordering | Supported missing-field default and stable ordering within the current projection. |
| Ownership discovery | Prefix book control credentials only; no ordinary bodies or non-prefix additional-book reads. Preserve bounded incomplete/failure diagnostics. |
| Settings | Bounded global name array; addressability/duplicate checks only on current main book, prefix candidates, actual read/write targets; current binding validates matching character only. |
| Optional Regex/environment | Global settings/array, current preset capability/array, and consumed enable/allow fields independently; active presets validate their current authorization/API container. |

Use existing owner/decoder/limits/diagnostics. Actual binding, character/installation IDs, control credentials, and ledger integrity remain write authority. Prefix read failure is not evidence of no installation. Preserve full names for discovery/collision and raw bindings for CAS/confirmation. Invalid targets fail or express unknown coverage, never pretend empty/disabled/complete.

Keep historical Binding/Ledger readers and envelope versions. Cached old Controllers may still use their original discovery range until Scripts updates; this is not atomic deletion of historical bytes. Add no diagnostic code/schema/alias/auto-repair for this change.

### Retained safety boundaries

Preserve exact current character/write target/order, real Regex conflicts, distinction between logical intent and actual execution, strict unknown decoding/resource limits, signed artifact/binding/ledger identity/integrity, durable backend confirmation, and unknown/partial post-write outcomes.

Main-Worldbook writes submit the whole book even when changing selected switches; they preserve unrelated content as the apply preflight read it and verify the planned changes. An edit made elsewhere during the apply is replaced, as [capture read scopes](../compose/spec/workshop-tavern-capture-read-scope.md#freshness) describes. The Main-Worldbook editor refresh remains best-effort rather than a persistence-success gate. Same-character chat reload does not invalidate the character session.

## Acceptance criteria

Verify with actual owner/adapter paths: read-only capture across same-character chats/unrelated JSON/format/missing control/empty rules; historical display fallback; no non-prefix additional requests; prefix rename/orphan detection and corrupt control diagnostics; unrelated character/name corruption isolation with real target rejection; independent optional Regex/environment failures; preserved actual conflicts, role changes, persistence failure, normal apply, and refresh.

An incomplete scan cannot report confirmed absence. Verify behavior at the narrowest layer without repeating the same assertions across mocks and integration layers. Owning specification carries delivery evidence; investigation-time tests are not proof of subsequent fixes.

### Follow-up scenarios

A1 examines a reproducible recovery gap after shared repairs. U1 examines unknown enabled renamed entries without selection, declared relationships that depend on their state, and whether logical removal is incorrectly presented as actual disable. Each is existing-behavior verification; add a minimal local repair only after a concrete failure.

## Risks and ownership

The [capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md) assigns bridge/adapter/controller/Host implementation and its tests to Tavern Runtime, and consumer preview/localization/diagnostics to their capability owners. Scripts and Workshop retain configured entrypoints and delivery bindings. The original prohibition on creating a package for this narrow repair does not override that later ownership decision. Do not import App source across delivery units or retain a second implementation in either App. Private read prerequisite changes preserve public/storage shapes; touching snapshot/diagnostic/durable bytes requires [schema evolution](../architecture/schema-evolution.md) and [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md). Historical pre-launch exceptions no longer apply. Update the owning architecture and surviving regressions without modifying shipped migration, publishing Scripts, or changing user content.
