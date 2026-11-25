# @daoyuan/data

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

original inputs including base-card source exports, deterministic content generators, committed artifacts, search-field projections and artifact generation through Search, builtin Wiki Dataset production, and read adapters: the catalog source seam with its generated implementation, and the Wiki Dataset reader over a supplied KV read store

## Explicit entry examples

`/server`, `/server/catalog`, `/dataset-reader`, `/wiki-datasets`, `/search`, `/testing/search-assets`, `/artifacts`, `/paths`, `/image-normalizer`, `/source-json`, `/version-definitions`

## Operator bindings

This package depends on neither the App manifest (`tooling/app-manifest`) nor the CLI kit (`tooling/cli`), and holds no `daoyuan.config.ts`. [`tooling/data-operations`](../../tooling/data-operations/README.md) declares the `images` and `catalogVersions` provisions behind `daoyuan assets images` and `daoyuan version`, and reaches the libraries here through build entries: `/catalog-build`, `/image-manifest`, `/image-sync`, `/image-cleanup`, `/image-index-snapshot`, `/source-diff`, `/card-file`, `/extraction-config`, `/term-summaries`, `/term-summaries/generate` and `/version-registration`. These libraries resolve their own files from `/paths` and run `wrangler` in this package's directory, whatever the caller's working directory.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Dataset index | v3 | Current-only fully rebuilt generated tree. data/artifacts |
| Character artifact | v5 ordered images | Current-only; reject v1–v4. No temporary source locators enter artifact |
| Lore detail/index | v3/v2 | Current-only; detail owns full managed ordered images, index does not duplicate them |
| Fortune/Changelog | v2/v3 | Current-only rebuilt tree. Changelog canonical portrait/oldPortrait/newPortrait includes URL/dimensions/LQIP |
| Catalog Image Manifest | v6 | Current-only Git state regenerated/synchronized with branch-matching reader; usage is version/name/index, reject v1–v5; physical namespace remains characters/images/v1 |
| Public applause registry | v2 | Read flat v1; permanent identity owner unchanged |
| Term summaries | v2 | Current only; reject flat v1. Committed `data/catalog/versions/*/term-summaries.json` and `generated/catalog/*` are v2 since c549a2aae (2026-07-28); Wiki Datasets first carried the `term-summaries` resource in 1e5cd9d2d (2026-11-09), from those v2 bytes, so no KV revision holds v1. The Wiki and Scripts otherwise read the files compiled into their own build |

Term-summary instructions now have an English source and exact Chinese I18N translation; existing generation still explicitly selects the original Chinese bytes. promptVersion remains 2 and no summary regeneration/cache invalidation occurs. Its runtime prompt SHA-256 remains `5bfa50b06122e477e617aed06243155bebd47f6fbda283efe1b233f1a569379b`. This source-language change does not alter TermSummary wire or generated content identity.
