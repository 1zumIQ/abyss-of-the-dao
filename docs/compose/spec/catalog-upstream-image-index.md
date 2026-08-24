---
feature: catalog-upstream-image-index
status: delivered
updated: 2026-08-24
branch: preview-cf
commits: d5a8ac38c43e3f99c4a51ef0fdaf24041a8353bc..714c2c155
---

# Catalog Upstream Image Index

## Report

- Delivered one shared `@daoyuan/catalog/images` ImageIndex v2 contract and pinned the latest
  upstream v53 `images.json`: 203 entities (179 character, 24 sect) and 635 source images decode
  strictly, including open themes/metadata and own-property names such as `__proto__`.
- Replaced the fixed portrait buckets with one ordered, theme-aware image lineage. Manifest v6,
  Character artifact v5 and Wiki Modal Character asset v3 retain strict current-version codecs;
  their obsolete migration readers were later removed by the current-only generated-artifact ADR.
- Catalog v53 now generates 176 characters and 615 managed character images with no missing image
  metadata or per-character duplicate URL. Wiki exposes exact female/special controls and places
  every other open theme in the existing main carousel; sect data remains typed and unrendered.
- After the authorized R2 sync, 278 objects were uploaded and 695 manifest entries were written;
  the final resync was idempotent with 0 uploads and 695 skips. No deployment, Scripts release,
  Registry/database write or push was performed.
- Final gates passed: focused Catalog Data 70 tests, `check:affected` 42/42, 3398 production-source
  module boundaries, `build:cloudflare` 5/5 and deterministic `build:data`. Independent review of
  `d5a8ac38c..714c2c155` passed with no unresolved findings.
- 2026-08-24 follow-up audit found that the delivered external artifacts already have one ordered
  `images` fact, but the build and R2 tooling still retain an internal
  `SourceImageMap → legacy portrait buckets → SourceImageMap` bridge to reuse the old character
  cleaner. Its proposed removal is owned by
  [`2026-08-24-catalog-source-image-single-intermediate.md`](../../decisions/2026-08-24-catalog-source-image-single-intermediate.md);
  the current delivered behavior remains unchanged until that ADR is accepted and implemented.

## [S1] Problem

Catalog v53 still snapshots and decodes the upstream legacy `portraits.json` projection. That
format flattens images into three fixed buckets, cannot preserve open themes, tags or comments,
and cannot represent non-character entities. The upstream source of truth is now ImageIndex v2
from `images.json`; its latest data contains character themes beyond `default`, `female` and
`special`, plus `sect` entities. Workshop already models most of this wire shape under a
Workshop-specific module, so adding a second Catalog decoder would duplicate the same external
contract.

## [S2] Design

### [S2.1] One shared ImageIndex v2 contract

`@daoyuan/catalog/images` owns the strict runtime schema and TypeScript types aligned with the
latest upstream `images.schema.json` and `daoyuan-images` SDK: HTTPS-only URL, open bounded
entity/theme/tag strings, unique tags, optional bounded comment, non-empty entity image tuples,
`character | sect` entity kinds and a non-empty schema-v2 index. Workshop imports or aliases this
single contract and keeps only its additional authoring/display-name refinements locally; it does
not maintain another ImageIndex or Image schema.

The versioned v53 snapshot becomes `images.json` copied from the pinned upstream main revision.
Catalog validates the complete index from `unknown`, including `sect` entities, even though only
character entities enter current generated Catalog artifacts. Builds remain offline and never
read mutable GitHub content.

### [S2.2] Theme-aware Catalog image lineage

The source-image adapter emits ordered character images with their open `theme`, `tags`, optional
`comment` and source URL. v49-v52 legacy extraction synthesizes the same model with `default` and
`female` themes. Canonical-name and alias resolution operate once on this shared model.

Image Manifest usage identity becomes `version + character name + ordered image index`; image
metadata remains source-owned and is not duplicated into the asset manifest. The current
writer/reader use the new manifest schema. Schema transitions happen through the explicit
synchronization/regeneration operation; runtime decoding does not migrate an older checked-in
manifest. Catalog artifacts emit one ordered `images` collection per character. Each item preserves
upstream theme/tags/comment and adds the managed image, LQIP and OG metadata; there is no parallel
`portraits` fact.

The Dataset Character envelope advances to a new current version and accepts only that current
shape. Older and unknown-future versions fail closed; the complete generated Dataset tree is
rebuilt with its readers from one checkout. Generated-data and Wiki readers consume the current
normalized character model.

### [S2.3] Bounded Wiki presentation

Wiki displays every character image without introducing a new theme-navigation system: existing
female and special controls keep their behavior, while all other open themes participate in the
main ordered carousel. Existing share URLs and portrait preferences remain limited to their
current male/female/special public contract. Image tags and comments are preserved in data but are
not rendered yet. `sect` entities are validated and retained in the source snapshot/types but are
not projected into Lore artifacts or UI in this delivery.

### [S2.4] Data synchronization and verification boundary

Source synchronization is explicit: update the pinned `images.json`, run the image R2 synchronizer
in dry-run mode, and require separate authorization before any R2 or manifest write. The
synchronizer keeps immutable object keys and exact readback behavior. After an authorized sync,
`build:data` regenerates artifacts from the updated manifest. No deploy, Scripts release,
Registry/database write or push is part of this feature.

Tests cover the shared upstream contract, complete entity decoding, source-version adaptation,
theme/metadata preservation, current manifest usage closure, non-current version rejection,
current artifact projection, and observable Wiki grouping behavior. Verification runs the relevant
Catalog, Catalog Data and Wiki tests/typechecks/lints, generated-data checks, module boundaries and
Cloudflare build where the final diff crosses those boundaries.

## [S3] Out of Scope

- No Lore/Worldbook/sect image UI or Lore artifact projection.
- No generic theme selector, tag filtering, comment rendering, or changes to share/preference URL
  contracts.
- No runtime fetch of GitHub `main`, dependency on the upstream npm package, or copied SDK query
  facade.
- No compatibility alias for `portraits.json`, duplicate ImageIndex schema, parallel portraits
  output, or speculative entity kinds beyond upstream `character | sect`.
- No unapproved R2 mutation, deployment, release, Registry/database write or push.

## Tasks

- [x] T1: Consolidate the upstream ImageIndex v2 contract and v53 snapshot — acceptance: one shared
  schema strictly decodes the pinned latest `images.json`, including character and sect entities,
  and Workshop consumes the same schema/types without a duplicate ImageIndex definition (covers:
  S2.1)
- [x] T2: Replace portrait discovery with the theme-aware source and manifest lineage — acceptance:
  v53 preserves ordered theme/tags/comment records, v49-v52 adapt to the same model, alias
  resolution and R2 usage closure are deterministic, and explicit synchronization/regeneration
  produces the current usage identity (covers: S2.2, S2.4; depends: T1)
- [x] T3: Evolve Character artifacts and Wiki grouping — acceptance: current character payloads
  contain one ordered managed-image collection with upstream metadata, non-current payloads fail
  closed, every character image is reachable through the existing main/female/special UI
  grouping, and no sect image is rendered (covers: S2.2, S2.3; depends: T2)
- [x] T4: Complete local gates and independent review — acceptance: focused behavior tests,
  relevant workspace checks, generated-data verification, module boundaries and required builds
  have fresh results; independent review passes spec compliance, correctness and codebase
  consistency with no unresolved critical finding (covers: S2.4; depends: T1, T2, T3)
