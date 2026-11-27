# @daoyuan/content

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

game-version authority and card identity, character/lore/fortune models, the term models, index, matching sources and Markdown text extraction, and permanent character identities, image and Wiki Modal asset contracts, content-specific version and entity/index admission semantics, the Wiki Dataset KV contract (key layout, catalog, manifest and entry document), the Workshop ID grammar, including the package type list, the package local name and its creation cap, and how a package ID composes, splits and names its type, and the published release-object pathnames, all shared by Workshop and Wiki; the zone URL space of the main origin and the paths of the Workshop pages other zones request. It renders nothing: the term popover that presents these terms is `@daoyuan/term-popover`, so Content depends on no UI or Modal workspace

## Explicit entry examples

exact capability subpaths, `/character/registry`, `/wiki-dataset`, `/workshop-identity`, `/workshop-identity/release-object-pathname`, `/zones`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Upstream ImageIndex | strict third-party v2, no Envelope | Validate character/sect, open themes/tags; project to owning generated artifacts. Content image contracts |
| Catalog Search manifest/documents | v1/v2 | Deployment-local current-only; complete manifest/artifact/routes/consumer atomic closure. Three scope indexes, not a fourth aggregate |
| Workshop search manifest | v2, with exact v1 emission for unpartitioned characters and Lore | Both versions name native snapshots and v2 document payloads. V2 admits disjoint hash-prefix scopes and independently unavailable kinds. Retained catalog revisions still serve v1 manifests. The revision hashes the same v1 semantic descriptor, including all physical scope names. Deploy the Wiki reader before the Workshop publisher. |
| ModalAsset/Modal Links | v4/v2 | Wiki v4 content-addressed full body/path/manifest rebuild is current-only and rejects Workshop branch. Workshop v4 protected entry-preview HTTP has independent client lifecycle and must retain v4 reader. Shared modal/asset and Wiki client-data |
| Term index/summaries | v3/v2 | Read flat v1/v2 and flat v1. Shared term codecs |
| Wiki Dataset pointer, catalog, manifest and entry document | each initial v1, unreleased | KV resources are re-projected from PostgreSQL and Git, so a KV shape change republishes and old readers last only while a deployed Wiki or the retention window reaches old bytes. The entry document is also the `workshop_wiki_entry_revisions.document` column, which is permanent history: retain its readers once Production holds a row. Named Dataset resources (`wiki:resource:*`), including the Workshop catalog indexes in the next row, and search artifacts keep their own lineages, listed here and in the [Data](../data/README.md#wire-lineages) and [Search](../search/README.md#wire-lineages) READMEs; once Wiki reads them from KV, their current-only readers must also cover what the retention window reaches. `content/wiki-dataset`. [Design](../../docs/architecture/wiki-datasets-and-workshop-publishing.md) |
| Workshop catalog entry, character, Lore and citation indexes | each initial v1, unreleased | `wiki:resource:<revision>` Envelopes that a catalog names as `workshopEntries`, `workshopCharacters`, `workshopLore` and `workshopCitations`. Every publication re-projects them from the documents it projects, so a shape change republishes; their current-only readers must cover every catalog the retention window keeps. `workshopCitations` is optional on the catalog until every stored catalog names it, and a catalog without it plans a full page refresh. `content/wiki-dataset`. [Design](../../docs/architecture/wiki-datasets-and-workshop-publishing.md#workshop-gallery-resources) |
| Wiki catalog pointer binding messages | initial v1, unreleased | The advance request and its result between Workshop's publication Workflow and the Wiki's `WikiCatalogPointerBinding`, two independently deployed Workers; `read` answers the Wiki Dataset pointer Envelope. A lineage of its own, apart from the Dataset schema. Deploy the Wiki side first: a Workshop that calls before the entrypoint exists fails its step and retries, losing nothing. `content/wiki-dataset` |

Catalog search manifest binds three independent character/lore/fortune document sets and primary Orama/fallback payloads with hashes. Seven URLs share deployment-local searchRevision; six payloads exclude their own derived revision. Search artifact identity is source version, scope and revision (plus runtime namespace for provider caching); manifest `generatedAt` remains schema-validated metadata and is excluded from revision. A timestamp-only dataset update cannot reject an otherwise verified cached immutable manifest. Agent-knowledge response/cursor resource timestamps retain their existing independent validation. Consumer metadata is deployed atomically with Wiki routes, not RSC/latest discovery. Workshop Registry Search only reuses generic substring provider over its pinned Index; it adds no search lineage.
