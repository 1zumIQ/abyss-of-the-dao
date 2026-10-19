# ADR: Remove the unused CardManifest Presentation projection

> Status: Implemented. Date: 2026-08-18.
>
> Sources: [project structure](../architecture/project-structure.md), [schema evolution](../architecture/schema-evolution.md), and [local preview](../architecture/workshop-local-configuration-preview.md).

## Context

Catalog Data generated both live `published-manifests/v*.ts` and an independent Presentation lineage containing `safePreview`, `managementPath`, and display fields. The latter had its own codec, builder, loader, identity closure, generator, tests, and v49–v53 modules, approximately 19,127 dedicated lines and 1.8 MiB of generated projections.

A production-consumer audit found no app, tooling, e2e, or other package reader of `loadPublishedCardManifestPresentationSnapshot`, its builder/codec, or `published-presentations`. Its only loader caller was generator freshness testing. The actual administration catalog, local preview, Registry, character pool, and integrity checks consumed ordinary CardManifest or existing indexes.

## Decision

Remove `presentation.ts`, `presentation-loader.ts`, `build/presentation-builder.ts`, v49–v53 Presentation modules, source maps/loader exports, generator/render/freshness branches, and dedicated unused types. Preserve ordinary published Manifest generation, strict decoding, source identity/hash binding, loader/cache API, and freshness validation.

Do not add Presentation fields to CardManifest or retain deprecated wrappers. A future real UI consumer must define its own smallest useful projection. Internal workspace exports do not imply a speculative external compatibility promise.

## Contract boundary

Published CardManifest content/canonical identity, Catalog source/integrity/name indexes, character pool, Workshop administration, preview, Registry, Scripts, URLs, HTTP, Redis, database, R2, Widget, and CDN behavior remain unchanged. Only the unconsumed internal lineage and assertions unique to it were retired.

## Implementation and verification

Generator branches/exports were removed before implementation and generated files so freshness could not recreate them. Three dedicated suites were migrated to live Manifest envelope, loader/cache, and source-binding behavior without empty shells or duplicate assertions. Searches verified retired names/exports absent; Catalog Data typecheck/tests/freshness and relevant Workshop tests checked surviving contracts. Export-boundary changes used dependency/root checks.

## Consequences

Catalog updates no longer generate or review a second unowned artifact tree. The repository no longer precomputes safe preview/management paths for every entry. Keeping generated data without exports, merging unused fields into live Manifest, and retaining a hypothetical future UI layer were rejected.
