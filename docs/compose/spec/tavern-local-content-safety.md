---
feature: tavern-local-content-safety
status: in-progress
updated: 2026-08-22
branch: preview-cf
commits:
---

# Tavern Local Content Safety

## Report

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

The Scripts bootstrap bridge reads current-character `regex_scripts` from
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

Add two narrow bridge operations owned by Scripts:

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

Controller readback verifies the targeted observable result and the bridge tests verify
raw unknown-field preservation. No generic mutation command bus or arbitrary JSON patch
API is introduced.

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
