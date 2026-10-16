# ADR: Consume upstream ImageIndex v2 directly

> Status: Accepted and implemented. Date: 2026-08-20.
>
> Specification: [upstream ImageIndex](../compose/spec/catalog-upstream-image-index.md). Supersedes [v53 multi-portrait model](./2026-07-28-catalog-v53-multi-portrait-data-model.md). Reader lifecycle follows [generated artifact policy](./2026-08-20-catalog-generated-artifact-current-only.md).
>
> Projection amendment: The initial character-only projection below is historical. The current [Catalog image specification](../architecture/catalog-v53-multi-portrait-spec.md) includes managed sect images in Lore detail artifacts; [schema evolution](../architecture/schema-evolution.md) owns their current artifact versions.

## Context

Upstream `images.json` v2 replaced the fixed three-group `portraits.json`. Entity images have open `theme`, `tags`, and optional `comment`, with `character | sect` entities. Mapping this back to `default/female/special` would lose data and duplicate the external decoder already used by Workshop.

The v53 input is pinned to upstream revision `7e2f578ab1edacb9ac8ead332f8fe4932c3605cc`. Ordinary builds stay offline and do not fetch GitHub.

## Decision

`@daoyuan/catalog/images` owns the strict upstream v2 schema/types. Catalog Data, Workshop, and Scripts use explicit exports. Pin complete `images.json` and validate both character and sect entities. The initial implementation projected only characters and preserved sect fields in source/types. The current build projects both domains through the same managed-image manifest: character images into Character artifacts and sect images into exact-title Lore detail artifacts. Unknown or ambiguous Lore titles fail the build.

Characters have one ordered `images` collection with `theme/tags/comment?` and managed CDN metadata. Wiki keeps exact `female`/`special` entries in their existing controls; other open themes join the main carousel. Manifest usage is `version + name + absolute index`, not a closed theme enum.

Image Manifest writer/reader uses v6 and explicit synchronization/rebuild; Character uses Envelope v5. There is no portraits alias, dual writing, runtime v4 migration, or permissive old/future decoding. Explicit R2 operations generate immutable main/OG images; ordinary `build:data` reads the closed manifest without network/upload.

## Consequences

Open upstream metadata is preserved without duplicate format owners or dropped images. New entity kinds require coordinated schema evolution; only `character | sect` is supported today. Snapshot switches require dry-run, authorized R2 synchronization, idempotent readback, and regeneration.
