# ADR: SourceImageMap is the sole Catalog image intermediate

> Status: Implemented. Date: 2026-08-24.
>
> Sources: [upstream images](../compose/spec/catalog-upstream-image-index.md), [schema evolution](../architecture/schema-evolution.md), and [ownership convergence](../compose/spec/simplification-ownership-convergence.md).

## Context

The live image pipeline already adapted source images to an open theme/tags/comment SourceImageMap. Build and R2 synchronization still projected it back to fixed default/female/special portraits so the old character cleaner could create temporary fields/stats, then rebuilt final images and statistics from the original map. No runtime/UI consumer needed that lossy intermediate.

Legacy v49–v52 portrait decoding and portrait→SourceImage adaptation remain necessary to rebuild historical Catalog inputs from the current checkout.

## Decision

The character cleaner owns image-independent text, canonical name, aliases, and identity only. SourceImageMap is the sole adapted image intermediate; the image pipeline owns alias resolution, main-image selection, managed projection, and final statistics. Build and R2 sync share the same identity extraction.

Remove `projectSourceImagesToPortraits`, temporary image/portrait fields, duplicate statistics, and test-only old postprocessing helpers. Keep `decodeLegacySourcePortraits` and `sourcePortraitsToImages` for real legacy ingress. `default/female/special` remain legitimate input themes without forming a second build model.

Ordinary builds remain offline. R2 operations remain explicit and separately authorized; this ADR authorizes no R2 write.

## Acceptance criteria

Prove no production SourceImageMap→portrait reverse projection, one image alias/statistics owner, v49–v52 rebuild, v53 open metadata preservation, canonical/alias ambiguity rejection, own-property names, stable main-image priority, and female/special statistics. Temporary-root full `build:data` must be deterministic and fresh. R2 verification is dry-run/read-only. Migrate surviving test behavior to its owner without empty or duplicate suites.

## Risks and consequences

Canonical identity must precede image alias resolution, and open themes must retain explicit main-image priority. Shared identity extraction prevents a build/tooling fork. Cleaner-only image statistics and old convenience helpers are intentionally retired; image statistics derive from final ordered facts.

## Rejected alternatives

Deleting all portrait code would lose supported ingress; dual cleaner APIs would retain two paths; implicit R2 sync would violate offline builds and authorization; unknown-theme fallback through fixed buckets would keep data loss.
