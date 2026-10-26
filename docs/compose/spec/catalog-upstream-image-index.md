# Catalog upstream image index

## Contract

### [S2.1] One shared ImageIndex v2 contract

`@daoyuan/content/images` owns the strict runtime schema and TypeScript types aligned with the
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
