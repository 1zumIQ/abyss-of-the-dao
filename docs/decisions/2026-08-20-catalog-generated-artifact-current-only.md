# ADR: Current-only readers for atomically generated Catalog artifacts

> Status: Accepted. Date: 2026-08-20.
>
> Owning specification: [generated-artifact readers](../compose/spec/catalog-generated-artifact-current-only.md). Amendment: [upstream ImageIndex](./2026-08-20-catalog-upstream-image-index.md).

## Context

A schema version identifies shape and mismatch; a historical reader is needed only when old bytes can legitimately reach a new reader. Dataset, Changelog, Image Manifest, and Wiki content-addressed Modal assets previously treated these as equivalent and retained unreachable migrations.

For these lineages the writer, complete byte set, references/indexes, and reader rebuild from one checkout and switch in one release. An old page keeps its old bundle/content hash or receives a missing response. Runtime migration cannot make an old deployment understand a new writer or restore a missing old asset.

## Decision

Dataset index/Character/Lore/Fortune, Changelog, Unified Search documents, Image Manifest, and Wiki Modal Character/Links assets use current-only codecs. Retain their current `schemaVersion`, strict unknown/Zod boundary, and rejection of old, malformed, and future input. Shape changes require complete regeneration; Image Manifest requires explicit synchronization/rebuild.

Unified Search `.legacy.json` remains: its name identifies the current substring fallback algorithm, not a historical schema reader. Before adding historical compatibility, record the exact mixed-lifecycle path and support window.

Browser local/session storage, database, Redis/Runtime Cache, auth/session, user/operator state, rolling deployment, and independently published/signed protocols remain governed by their registered historical readers.

## Consequences

Readers match actual artifact delivery and retain useful mismatch diagnostics. This is not a rollback protocol. If an artifact moves to a mutable key, staged rollout, or independent consumer, reclassify its lifecycle and design reader-first deployment, dual writing, a new keyspace, or a bounded historical-reader window from evidence.
