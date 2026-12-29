# @daoyuan/data

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Dataset index | v3 | Current-only fully rebuilt generated tree. data/artifacts |
| Builtin gallery in Wiki Dataset KV | v1 | Optional named `gallery` resource with card and ranking portraits. Older manifests omit the resource, so the reader derives the same cards from their character documents. A referenced but unreadable resource fails the read. |
| Character artifact | v5 ordered images | Current-only; reject v1–v4. No temporary source locators enter artifact |
| Lore detail/index | v3/v3 | Detail owns ordered managed images. The v3 directory keeps only ID, category, title and keys for each entry. Read retained v2 KV indexes and discard their redundant search text until no catalog or retention window reaches them. |
| Fortune/Changelog | v3/v3 | Current-only rebuilt tree. Fortune adds companion categories and their spirit roots. Changelog canonical portrait/oldPortrait/newPortrait includes URL/dimensions/LQIP |
| Catalog Image Manifest | v6 | Current-only Git state regenerated/synchronized with branch-matching reader; usage is version/name/index, reject v1–v5; physical namespace remains characters/images/v1 |
| Public applause registry | v2 | Read flat v1; permanent identity owner unchanged |
| Term summaries | v2 | Current only; reject flat v1. Committed `data/catalog/versions/*/term-summaries.json` is v2 since c549a2aae (2026-07-28); Wiki Datasets first carried the `term-summaries` resource in 1e5cd9d2d (2026-11-09), from those v2 bytes, so no KV revision holds v1. The builtin Datasets publish the committed file's bytes, which the catalog build requires to be in their written form; Scripts read the file compiled into their own build |

Current-only holds for the copies compiled into a build. Wiki Datasets also publish the Dataset index, gallery, Lore index, Fortune index, Changelog and Term summaries to KV, where the deployed Wiki and the bytes switch separately. The next version of one of these needs a codec that reads both versions first: see [a builtin resource format change](../../docs/operations/wiki-datasets.md#publication).

Term-summary instructions now have an English source and exact Chinese I18N translation; existing generation still explicitly selects the original Chinese bytes. promptVersion remains 2 and no summary regeneration/cache invalidation occurs. Its runtime prompt SHA-256 remains `5bfa50b06122e477e617aed06243155bebd47f6fbda283efe1b233f1a569379b`. This source-language change does not alter TermSummary wire or generated content identity.
