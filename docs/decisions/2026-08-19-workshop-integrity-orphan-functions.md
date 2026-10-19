# ADR: Remove four orphaned integrity functions before launch

> Status: Implemented. Date: 2026-08-19.
>
> Workshop is released. This direct rebaseline was pre-launch history; shipped objects and migrations now evolve forward under [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Sources: [database canonicalization](./2026-08-13-workshop-database-consolidation-rebaseline.md), [compatibility sweep](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md), and [final single baseline](../compose/spec/workshop-database-single-baseline.md). The latter supersedes intermediate migration counts/catalog identities, while these removals remain effective.

## Context

The accepted consolidation required deletion of functions belonging to removed tables/columns/versions. Four definitions survived without trigger mounts or TypeScript/test callers:

| Function | Removed dependency |
| --- | --- |
| `workshop_guard_review_feedback()` | `workshop_review_feedback` |
| `workshop_guard_upload_retention_policy()` | `retention_policy_version` |
| `workshop_validate_legacy_publication_configuration_commit()` | `execution_schema_version` and legacy configuration |
| `workshop_validate_review_feedback_commit()` | `workshop_review_feedback` |

The audit found only `CREATE OR REPLACE FUNCTION` definitions and no executable consumers. Calls would already fail because referenced objects did not exist. The reviewed diff had recorded columns/constraints/triggers but omitted function removals, carrying the dead bodies into target catalog. Trigger→function validation could not detect unattached functions.

## Decision

Remove all four definitions from the final pre-launch integrity source. Fold then-current final schema into baseline/integrity; narrow TrustedCatalogSnapshot checks to v2. Keep source provenance fixed and explicitly register each function-level removal and other expected folded differences in the reviewed diff. Refresh target/object/deployment compatibility identities only after reviewing those differences; never auto-refresh unknown drift into success. Inspect owning-invariant/call manifests for stale references.

## Remote environment boundary

This local pre-launch rebaseline changed migration hashes. Existing remote lineages could not be ordinary-migrated or silently adopted; exact-target reset/cutover required separate authorization. This ADR itself authorized no remote connection/write. That historical allowance no longer permits rewriting shipped lineage.

## Acceptance criteria

PGlite and official PostgreSQL 17 fresh/current/second apply and security/catalog checks prove the final functions absent, reviewed function removals present, and no unregistered drift. Search migration/schema/runtime/tooling/tests for stale names, allowing only the ADR and explicit removed-object evidence. Intermediate counts (93/87/89 functions and four/two entries) were delivery evidence, not permanent targets; the final single-baseline record owns the later identity.

## Consequences

Dead invariants no longer masquerade as active safety checks. Reference refresh remains a security-sensitive reviewed change. Speculative external callers provided no compatibility value because the orphan bodies already failed. Future removal of shipped functions requires a forward migration and real reachability evidence.
