# Workshop Card Components

> This page describes the component model before the
> [single-core decision](../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md).
> The [card core](./workshop-card-core.md) page describes the current
> implementation. Shipped CardManifest v1 bytes, signed component relations,
> component selection sidecars and Tavern plans described here remain
> readable history; the active model no longer writes or resolves them.

CardComponent is a reviewed functional unit, not one source record or a broad technical container. Each built-in entry has one owner; stable entryId is independent of ownership. Only daoyuan.core is required installation root; every nonroot resolution node connects to it through SemVer dependency. Source/default facts come from exact registered CardManifest; runtime actual values come from LocalSnapshot.

## Model and selection

Core represents base card identity/content. MVU Worldbook and status bar are separate optional functional units; Regex splits by independent function/physical lifecycle; remaining primary-book content belongs to the reviewed Worldbook core component. Official extension components retain exact source IDs and membership defined in Card Data; names are domain content and cannot be translated into new identity. Character-pool original/Workshop inject pair is build-generated with peer conflicts, core dependency and reviewed replacement evidence.

Selection intent and observed member switches are different facts. Turning an entry off does not erase selected component; activation/deactivation batches member switches. Membership sidecar shares installation/revision/planHash with ledger but is its own v1 lineage. An absent sidecar bootstraps from current addressable enabled members; an empty selection is valid. Live enabled members identify their current ordinary component owners even across core upgrades, preserving individual switches. Saved IDs additionally retain all-off choices only for the same coreVersion. Actual/default switch projection and stable identity determine reconciliation, not arbitrary manifest-hash inference.

Replacing a card can restore its original character-pool Regex while retaining installed packages. On every authenticated import, a selected exact release whose Workshop injection dependency accepts the current core restores the Workshop implementation in the proposal when the observed carrier is the reviewed original. This preserves each slot's switch and uses the current Manifest's generated bodies; custom or unavailable carriers remain unchanged. Recovery does not depend on a first-open marker or a version mismatch in the component sidecar. It precedes the full dependency solve, so an unrelated incompatible package cannot discard the proposed switch. Actual state still records the original carrier, remaining conflicts still block apply, and the existing source-target apply performs the replacement after they are resolved.

Starting with exact core 5.4.0, the reviewed original character scripts join the same component selection: `MVU` and `ZOD` belong to `daoyuan.worldbook.core.mvu` (still named **MVU 数据协议**); the floating status bar, Wiki Widget, Workshop runtime and Phone each have their own optional component. The floating status bar and Phone depend on the MVU component; Wiki and Workshop depend on core. The three variable-update Regex remain in `daoyuan.regex.core`. Earlier exact Manifests keep their bytes and grouping. Each version keeps its source script ID and default switch, including the disabled floating status bar and the Phone ID change at 5.5.0.

These are source-backed entries, not package installations: selection changes only the native script's enabled state through the existing character-script writer and durable readback. It preserves code, buttons and data and never adds a package-ledger claim. Native ID ambiguity or a package-owned script cannot be adopted as a source-backed script. Closing the Workshop component also closes its character-script runtime/entrypoint.

## SourceBinding and entities

Exact card formal name/aliases selects registered Manifest; fuzzy names/content never identify version. Bind sources by reviewed source type/stable ID/name/index/observable evidence, allowing body edits without ambiguous locator. Primary-source entries ordinarily own only enable switch, not body rewrites; inject component is an explicit narrow exception. Worldbook and Character share complete structured worldbook/images entity; Character alone participates random pool. Upstream image theme/tags/comment schema remains one contract. Strict Zod and controlled historical migrations cover complete host behavior without silently dropping fields.

Package installation and ordinary component selection have distinct lifecycle: package release/pin/upgrade/remove vs component activate/deactivate. Release changes use stable entryId proposed diff and preserve-current/restore-signed body intent. Deterministic preferred candidates are exact-pinned within session. Solver selects SemVer closure; final dependency graph owns order, with stable tie-break for independent nodes and separate Worldbook/Character vs Regex ordering.

## Publication and storage

Package withdrawal differs from release yank and does not recursively hide dependents. Withdrawn tombstone preserves historical relations/artifact identity; new download returns 404. Git owns manifests and exact card source; Neon combines relational identity/workflow with versioned JSONB; environment-isolated object storage/ledger separates private draft from formal release. Shared owner generates one full strict CardManifest per exact core version and pins original immutable hashes. Source meaning is defined at build, runtime matches/degrades rather than infers new grouping.

Preview imports/identity checks precede proposed resolver phase. Directory/detail/configuration share one pinned Registry/session/proposal graph and one diff/restore operation. [Card integration](./workshop-daoyuan-card-integration.md), [local preview](./workshop-local-configuration-preview.md), [Tavern apply](./workshop-tavern-integration-v2.md), and [schema evolution](./schema-evolution.md) govern exact current contracts/versions. First-release development rebaselines do not authorize changing shipped v1 bodies or removing historical readers.
