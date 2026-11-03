# Workshop preview client profile

Target source owners are Domain for shared capacity contracts, Rules for deterministic eligibility, Previewer for the complete session/Worker/UI/profile lifecycle, Registry for authenticated acquisition/cache and repositories, and Tavern Runtime for Host execution. App entrypoints only bind configured package operations. Follow the [capability-package specification](../../architecture/capability-package-boundaries.md); this allocation does not claim all current source moves are complete.

## Shared capacity

`WORKSHOP_TAVERN_PROTOCOL_LIMITS` is the authority for installation/apply closure: 768 packages and 10240 logical entries across source/target inventories, selections and evidence. Aggregate artifact bytes keep their separate budget, 160 MiB since the [script capacity budgets](./workshop-content-capacities.md#script-package-and-installation-budgets) (128 MiB before). Observed snapshots retain their separate record budget; their byte ceiling and the accumulated ReleaseDocument budget are separate 160 MiB limits sized like the artifact aggregate. These measure different byte sets, so Tavern preparation and fresh preflight also measure the complete required target before writing.

A single ReleaseDocument remains limited to 4096 entries; this is distinct from the machine-wide closure. Registry preview derives 768 releases, 10240 entries and 160 MiB canonical ReleaseDocument bytes from its shared owning predicates. Larger read limits accept historical bytes without reinterpretation.

Derived UI profile: graph nodes and package selections use releases times two; diff entry items use closure entries plus local-input entries; relation facts per side share entry budget, and union edge/unresolved sets use twice that budget. These are budgets, not assumed mathematically proven bounds for unbounded relation maps. Diagnostic limits derive the closed code set.

Assert only independent reportable dimensions not already bounded by an earlier invariant. Conflict-ID subsets, closed diagnostic codes, duplicate side-node counts and equivalent diff-node counts do not need parallel failures. Presentation explanation/detail limits truncate with explicit omission counts. The typed reportable list owns error budget names and exhaustive UI labels.

## Diagnostics and observations

Shared closure predicates own actual `releases/entries/releaseDocumentBytes`. Worker view projection carries these counters. Derive a 0.75 watermark and report each watermark set once per Worker session through existing sanitized diagnostics with bounded safe counters. Preserve declared severity, including warnings for expected 4xx failures; do not add a UI warning surface or telemetry store.

A hard capacity failure carries safe `profileViolation { budget, actual, limit }`, maps to `CLIENT_PROFILE_LIMIT_EXCEEDED`, presents localized capacity facts and is not retryable for the same content. Release-document fetch limits use that same category while retaining their load-stage diagnostic. Node-detail failures without precise dimension do not invent values; reopening performs the existing fresh read. Diff rows share the existing six-item pagination and accessible progress control.

## Deployment and scope

Capacity support in independently published Scripts must precede Workshop's use of larger apply plans; an older Scripts consumer rejects plans above its supported cap. Preserve all shipped protocol readers and [schema lifecycle](../../architecture/schema-evolution.md). Do not claim profile-based publication gates exist: they require separate evidence of real installation distributions. Local-file budgets (16 MiB, 4096 entries, 200000 JSON nodes), observation budgets and artifact bytes keep their owning limits.

Verify shared cap/cap+1, aggregate byte accumulation, fetch rejection before resource requests, reportable dimensions, counter/severity privacy and pagination at their narrow owners; do not duplicate huge boundary fixtures across layers.
