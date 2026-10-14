# ADR: One owner for Registry lossless canonical validation

> Status: Implemented. Date: 2026-08-24.
>
> Sources: [schema evolution](../architecture/schema-evolution.md), [project structure](../architecture/project-structure.md), and [ownership convergence](../compose/spec/simplification-ownership-convergence.md).

## Context

Workshop snapshot codecs and shared Registry authority duplicated the same security wrapper: strict JSON preflight rejecting accessors/exotic prototypes/symbols/non-JSON, domain Zod validation with full issue/path forwarding, canonical comparison preventing silently stripped members, and optional UTF-8 byte caps. Both enforce the same signed Registry wire invariant.

`@daoyuan/schema/canonical-json` owns RFC 8785/I-JSON representation, not Registry domain errors or schemas.

## Decision

Export one Registry-specific helper from `@daoyuan/catalog/embed/protocol/workshop-registry-authority`. Descriptor/protected messages and Workshop Index v1/v2/v3/ReleaseDocument use it; remove the duplicate wrapper and issue helper.

The helper owns only strict JSON preflight, Zod parse, canonical member-loss comparison, and optional UTF-8 cap. Reuse its byte counter; do not move full Index/ReleaseDocument schemas or migrations. Preserve wire bytes, versions, signature/hash input, issue paths/error classification, and historical reader scope.

## Acceptance criteria

One implementation serves every Registry cryptographic boundary. Test strict JSON, invalid issue paths, canonical equality, caps, signing/verification/hash, historical migration, and future rejection. Relevant Catalog/Workshop/Scripts tests, typecheck/lint, and module boundaries pass.

## Risks and consequences

Explicit authority exports prevent a broad Catalog root barrel from entering browser/Worker graphs. Shared primitive ownership removes wrapper drift without merging domain lifecycles. Moving it to representation-only Schema, dropping member-loss comparison, or using deduplication to remove historical Index readers were rejected.
