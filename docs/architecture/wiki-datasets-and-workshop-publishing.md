# Unified Wiki Datasets and Workshop Publishing

> Status: Accepted target design. The publication Workflow, its contracts and
> its tables, builtin Dataset production and the builtin CLI are implemented
> and unreleased. Preview KV holds the seven builtin Datasets and Production
> has no namespace. The Wiki reads Datasets through its reader where a source
> switch selects `kv`: Preview does, Production and local development read
> deployment assets. In `kv` mode catalog reads, search and Modal use the
> reader, unusable published bytes answer an uncached, retryable 503, catalog
> routes revalidate after 300 seconds, new detail routes render on demand and
> the "registered and published" version rule applies on the server.
> Date: 2026-11-10.
> Scope: Dataset delivery, shared images, content identity, parallel summarization,
> automatic publication and human revisions. This document authorizes no deployment
> or data migration. [Project structure](./project-structure.md) and
> [Wiki runtime](./wiki-cloudflare-runtime.md) describe the current implementation.

## Decision

Publish builtin and Workshop-derived Wiki content through one **Workers KV**
Dataset contract. Wiki renders both through the same reader and keeps vinext's
Response Store for ISR. Successful summaries publish automatically; editors can
publish corrections and inspect history. Workshop's existing immutable release
snapshots remain the original sources.

Use `{ datasetId, id }` for content references, with `wiki:<id>` and
`workshop:<entry_id>` as entry IDs. Preserve existing numeric applause identities
and APIs. Share the complete managed-image presentation type while retaining
daoyuan-image v2 source semantics. Start with the existing AI SDK in Workers and
per-entry Workflows; text summarization does not require a container.

The data flows one way through three layers:

1. **Sources of record.** PostgreSQL owns Workshop editorial revisions, their
   document bytes and the selected references. Git owns builtin content.
2. **Selection.** An ordinary SQL transaction at the caller chooses what is
   current. It is synchronous and reports conflicts immediately.
3. **Publication.** One Workflow projects current selections into KV. KV is a
   rebuildable public read projection, never an archive.

Wiki reads KV. The KV Dataset schema is the only contract between the two apps;
Workshop makes no runtime call to Wiki. Workflows own execution and retry.
Publication adds no application Durable Object, queue, lease or SQL job lifecycle.

## Current evidence

- Wiki's [catalog source](../../apps/wiki/src/platform/catalog/index.ts) is the
  [generated catalog](../../packages/data/src/server/index.ts) compiled into the
  deployment unless `DAOYUAN_WIKI_DATASET_SOURCE=kv` selects the
  [Dataset reader](../../packages/data/src/dataset-reader/reader.ts), which
  then also serves [search resources](../../apps/wiki/src/platform/catalog/dataset-search.ts)
  and [Modal assets](../../apps/wiki/src/features/modal/assets/published.ts)
  by URL-pinned revisions. Browser resources use
  [immutable acquisition](../../apps/wiki/src/shared/catalog/use-wiki-catalog-data.ts).
- Workshop [published entity images](../../packages/domain/src/entry-content/kind-content/index.ts)
  already use the shared [Image v2 schema](../../packages/content/src/images/index.ts).
  [ReleaseDocument projection](../../packages/registry/src/server/publication/release-document-projector.ts)
  already supplies asset dimensions and LQIP; builtin
  [image processing](../../packages/data/src/images/sync-r2-images.ts) also creates
  OG images, in a Node CLI using `sharp`.
- [Release authoring snapshots](../../packages/database/src/workshop/schema/publication.ts)
  retain source submissions and content in PostgreSQL. A Wiki revision can
  reference a release and entry without retaining another original-content snapshot.
- [Version definitions](../../packages/content/src/versioning/definitions.ts) are
  compiled, and applause membership statically imports the checked-in
  [character registry](../../packages/content/src/character/registry/registry.ts).
- Wiki binds the Dataset namespace in Preview only and has no database or
  service binding. Its only on-demand invalidation is
  the [applause cron revalidation](../../apps/wiki/src/platform/applause/cron-revalidate.ts)
  of two fixed paths. Public catalog routes, Gallery included, revalidate after
  300 seconds; detail routes have no catalog-derived static parameters except
  the Lore entry, whose parameters vinext reads from the request's catalog.
- Unusable published bytes reach one
  [Worker entry mapping](../../apps/wiki/src/platform/catalog/unavailable.ts) to
  the uncached 503, and a
  [version gate](../../apps/wiki/src/platform/catalog/published-versions.ts)
  above every Suspense boundary reads the request's catalog and manifest first.
  A read that fails later inside a Suspense boundary streams a 200 that is not
  stored. Keeping such renders out of the response cache relies on vinext's
  request-scoped `cacheLife()`; the
  [Wiki runtime](./wiki-cloudflare-runtime.md) records the check an upgrade
  repeats.
- [Workshop](../../apps/workshop/wrangler.jsonc) already runs Workflows, the AI SDK,
  the `IMAGES` binding and `pg` through Hyperdrive with interactive transactions.
  Wrangler declares per-Workflow `concurrency.limit`.

## Dataset and content contracts

A Dataset has a stable ID, source kind (`builtin` or `workshop`), presentation
metadata and an immutable manifest revision. Builtin datasets retain their game
version context; one Workshop Dataset represents one package across its releases.
Each entry records its actual source release, so partial generation and preserved
human edits can coexist without claiming that every entry uses the latest release.
Workshop package SemVer is source metadata, not a fabricated `ConcreteVersionKey`.
Compatibility comes from existing Workshop release metadata.

The common entry view contains `id`, `kind` (`character` or `lore`), title,
aliases/keywords, summary, Markdown body, images and source references. Character
facets and extras (see [Character facets](#character-facets)) and the Lore
category belong to their respective variants. Workshop output does not invent
builtin-only fields or reuse `rawText` to mean generated prose. Keep authored
languages; filter choices come from the values entries actually carry.

A builtin document also carries the complete generated record in an optional
`builtin` field of its variant (the character record or the Lore record), so a
builtin page renders exactly what the generated catalog gives today. Its common
fields are derived from that record: the name or title, aliases, Lore keys as
keywords, images, the validated term summary, `rawText` as the body, the
character's facets (the record's fields of the same names, empty ones left out)
and the Lore category. Workshop documents never set `builtin`. Builtin Lore
numbering starts at `wiki:0`.

Source references identify either the registered builtin source/version and its
Git revision, or the exact Workshop `releaseId + entryId` with that release's
package SemVer, so a page names its source without a Workshop read. Related entries used
as substantive evidence also receive exact references. The application supplies
identity, source locators and image metadata; the model supplies prose and
content classification.

Builtin extraction and Workshop generation produce this same contract. A
builtin source reference names the version key and the last commit that changed
that version's own source inputs (its card and images snapshot), found the way
the catalog build dates its inputs, so an unchanged version keeps its entry
documents. Its generated indexes carry the catalog-wide `generatedAt`, so a
catalog build that advances it gives every version new named resources and a
new manifest. Builtin production reads only committed generated artifacts and uses
no wall-clock time, so one checkout always yields the same bytes. Builtin
inputs and generators remain in Git; an explicit data publication updates KV
without redeploying Wiki for every game version the deployed Wiki registers. The
catalog also supplies search revisions, term/link data and Modal resource
references. Catalog resources for existing Fortune/Changelog consumers move with
their generated read closure where necessary; their product behavior is not
redesigned.

Registering a new game version remains a Content change and a Wiki deployment.
Version definitions and the permanent character registry stay compiled
authorities; this design does not move them to runtime. Publish the new Dataset
first, then deploy its registration. Wiki lists a builtin Dataset only when it is
both registered and present in the catalog, and ignores catalog Datasets it does
not register.

### Character facets

A character carries five facets under the builtin record's field names:
`gender`, `world`, `realm`, `realmTier` and `affiliation`. The list is defined
once, in
[`@daoyuan/content/wiki-dataset/character-facets`](../../packages/content/src/wiki-dataset/character-facets.ts);
the document schema, the editor contract and form, entry summaries and filters
are built from it. Each facet is optional text, and an absent facet means
unknown. A Workshop document leaves an unknown facet out; the builtin record
spells it `未知`, and both read as unknown. A facet name outside the list is
dropped when a document is read, so a reader older than a new facet still reads
the document.

No schema limits a facet to the values the game defines. A package may extend
the game with its own worlds, realm tiers or factions, so what a value should be
is the writing rule's concern: generation fills the five from the source, uses
the builtin values where the game defines them, and leaves a facet empty rather
than guess. Values are normalized once, where the revision operation composes a
document for storage, so every writer stores the same value the same way:
trimmed, in the builtin spelling when it matches a builtin value under Unicode
compatibility, spacing and case folding, and left out when empty or `未知`. An
affiliation may name several values; they are split, deduplicated and joined
with `、`, as in the builtin record. The builtin values are suggestions in the
editor and give the shared filter options. A value outside them is kept as
written and is its own option.

What the five do not cover, such as a mod's own power system, goes in the
character's optional `extras`: open names and values taken from the content. An
extra cannot use a facet's name. Extras are shown on the entry page, indexed as
search keywords together with the facet values, and offered as filters only
among the entries of their own Dataset. A document without extras omits the
field, so builtin document bytes are unchanged.

A Workshop character's manifest summary carries its facets and extras when it
has any, so a package gallery filters without reading documents. Builtin
summaries carry neither; the builtin gallery reads the generated index. The
Dataset lineage stays at schema version 1: the earlier open-facet shape never
reached Production, and unpublished development shapes need no readers
([schema evolution](./schema-evolution.md), §2.2).

## Selection

Selection happens before publication, in one SQL transaction owned by the caller:
the editor request handler, the generation step or the builtin CLI. The
transaction inserts the editorial revision with its document and conditionally
selects its head, or conditionally replaces a builtin Dataset's manifest
reference. The caller learns success or conflict from that transaction. Only
successful selections enter permanent history. A unique operation ID makes a
retried request or a retried Workflow step return the revision it already
committed; a new intentional action uses a new ID. An identical builtin selection
is a no-op and a changed expected reference is a conflict.

After commit the caller starts the publication Workflow. If that start fails, the
selection is still saved: the caller reports it as saved but unpublished and may
start publication again, and any later run publishes it.

## KV layout and publication

Use separate Preview and Production namespaces. The logical keys are:

| Key | Value |
| --- | --- |
| `wiki:current` | Current catalog reference |
| `wiki:catalog:<revision>` | Dataset directory, exact Dataset manifest references, the Workshop entry index reference and the selection fingerprint |
| `wiki:dataset:<revision>` | Entry summaries/references, named resource references and search references |
| `wiki:entry:<revision>` | One immutable builtin, generated or human-edited document |
| `wiki:resource:<revision>` | One named Dataset-level resource in its existing format |
| `wiki:search:<revision>:<scope>` | One search artifact of a scope: its Orama index or its document set |

A resource's revision is the lowercase hex SHA-256 of its stored UTF-8 bytes,
so a key is derived from its content. Pointer, catalog, manifest and entry
documents are versioned Envelopes stored as canonical JSON, produced with the
existing canonical JSON/hash utilities. Named resources and search artifacts
keep the bytes and schemas of their existing formats; the manifest lists them as
`resources: [{ name, resource }]` and `search: [{ scope, kind, resource }]`, with
`kind` `orama` or `documents`. A name identifies its format to readers. Builtin
manifests name `dataset-index`, `lore-index`, `fortune-index`, `term-summaries`,
`changelog` and `search-manifest`; the cross-version changelog is one resource
that every builtin manifest references. A Workshop manifest names
`search-manifest` and references the index and the document set of its
`characters` and `lore` scopes, both always present. They use the builtin
search formats and the builtin pinyin projection
([`@daoyuan/content/workshop-search-build`](../../packages/content/src/workshop-search-build/index.ts));
the search manifest's `sourceVersion` is the Dataset ID and its timestamp is a
constant, so an index is a function of its Dataset's documents alone. A Dataset
whose entries exceed the search limits is published without search resources;
its pages offer no search and the run reports it. The limits per scope are
4,096 documents and 640 KiB of search documents, about 200,000 Chinese
characters of entry text: a native index measures about ten times its
documents and the format admits 8 MiB, so the document size is checked before
an index is built. A catalog that lists a Workshop Dataset also names one
`wiki:resource:<revision>` Envelope, the Workshop entry index, which gives every
published Workshop entry ID its Dataset ID: a Workshop detail route carries no
Dataset segment and finds its Dataset there. Unchanged entries are referenced again, not recopied into every
Dataset. Keep bodies separate from list projections. Split large resources at
ordinary Dataset/scope boundaries before KV's value limit; no generic
chunk-storage framework is needed. Dataset JSON lives in KV, not R2. Image
binaries keep their existing object storage. KV holds nothing that cannot be
rebuilt from PostgreSQL and Git.

Use two Workflow definitions with distinct work:

| Workflow | Responsibility |
| --- | --- |
| Generation | Run parallel model calls and prepare document/image resources; select the result in SQL; start publication |
| `WikiPublicationWorkflow` | Project current selections into KV |

Human saves, restore, visibility changes, builtin CLI publication, generation and
reconciliation all start the same publication Workflow after their own selection.
It takes no selection input and there is no generic operation Workflow wrapping
them. The builtin CLI uploads its immutable resources through KV's bulk API before
it selects; the Workflow only assembles references to them.

All `wiki:current` writes go through this environment-local Workflow, declared
with `concurrency.limit: 1` in Wrangler configuration. Generation Workflows remain
parallel. KV has no conditional pointer write, so this sole writer performs one
`step.do()` callback that:

1. Reads a consistent PostgreSQL snapshot of builtin Dataset references, Workshop
   editorial heads with their documents, and source eligibility. The read
   transaction ends before KV I/O.
2. Computes the selection fingerprint: the canonical hash of the builtin
   references and the eligible `{ datasetId, id, revision }` membership. If the
   current catalog carries the same fingerprint, the run finishes. A burst of
   selections is therefore published by the first run that sees them, and the
   runs queued behind it exit here. The fingerprint also covers each Workshop
   Dataset's title, which comes from release metadata, not from a revision.
3. Builds the Dataset manifests and search resources, writes the entry documents
   and resources the new catalog references, then the catalog, then
   `wiki:current`.

The previous catalog is a hint for skipping work, never the writer's base. A
Workshop Dataset whose previous manifest lists the same entries under the same
presentation, with a search manifest in the format this build writes, keeps
that manifest: no index is built and nothing is written for it. Any other
Dataset has its index built again; because keys are content-derived, a stale
hint only causes redundant work. While a Workshop Dataset is selected, the
selection fingerprint covers the search format and a Workshop projection format,
a constant bumped whenever the shape of Workshop summaries or documents changes,
so a deployment that changes either republishes those Datasets on its next run
although no selection changed. Model calls, image derivation and source extraction
stay outside this step. No candidate merge or second accepted-catalog authority
is needed.

Every retry of that callback reads current selections again. Do not split its
snapshot read and pointer write across durable steps or a `step.sleep`: waiting
instances release concurrency slots, so another publication may complete before
an older instance resumes. An old retry must therefore project the latest state.
Do not maintain a separate last-known-good snapshot registry. Native step retries
with a delay of at least one second handle KV write throttling.

Completion means this run published every selection committed before its
snapshot; it does not promise that a newer selection is included. UI compares the
selected revision with the public catalog. A failed run is restarted or replaced
by a new run; both are idempotent. PostgreSQL keeps business history and choices,
not retry counters, task statuses, leases or heartbeats.

KV keys carry their write time as key metadata. A scheduled run of the same
Workflow deletes keys that no retained catalog reaches and that are older than
the retention window, initially seven days. Retained catalogs are the current
one and every catalog superseded inside the window; a catalog was in service
until the next catalog was written, so listing catalog keys with their write
times gives that moment without another record. A key therefore survives the
whole window after the last catalog that referenced it left service, which is
what covers pinned browser sessions, and the write-time condition protects
resources uploaded ahead of their selection. Retention deletes nothing while no
catalog is published or while a retained catalog cannot be read. Running it as
one step under the publication concurrency limit keeps it from racing a
projection. A moderation takedown that cannot wait for the window deletes the
entry's keys by operator action.

Workshop's existing two-hour cron starts the retention run, and one publish run
as reconciliation, through the Workflow binding. Do not use the binding's own
`schedules`: instances it creates run outside the concurrency limit for up to
an hour. The reconciliation run publishes a selection whose Workflow start
failed. It also corrects the one case the fingerprint check can miss: the sole
writer reads `wiki:current` through KV's eventual consistency, so when
selections return to an earlier fingerprint within the propagation delay, as a
package withdrawal followed at once by its restoration does, a stale pointer
can make the run finish early. A run right after a namespace was emptied is the
same case: the deleted pointer can still be read for a short time.

See [Workflow configuration](https://developers.cloudflare.com/api/resources/workflows/methods/update/),
[waiting and concurrency](https://developers.cloudflare.com/workflows/reference/limits/)
and [KV limits](https://developers.cloudflare.com/kv/platform/limits/).

## KV consistency and ISR

KV propagation is eventual, including cached missing keys. Publishing does
**not** promise immediate global visibility. A fixed sleep or a successful local
read is not proof of propagation. This tradeoff is accepted with KV. See
[KV consistency](https://developers.cloudflare.com/kv/concepts/how-kv-works/).

- Pin the catalog/Dataset revisions once per render or browser resource session.
  Resolve all resources for that read against those references.
- Use a small supported KV `cacheTtl` for the mutable pointer. Immutable resource
  URLs and SWR/provider/in-memory keys include Dataset identity and revision;
  `useSWRImmutable` remains appropriate for those resources.
- Immutable values are written before the pointer that references them, and no
  reader requests a key before a catalog references it, so no location caches
  them as missing. This write order is the only protection; there is no fallback
  to an earlier snapshot.
- If referenced bytes still cannot be read, return an uncached, retryable 503.
  Missing referenced bytes are not an empty Dataset or an entry 404. Keep existing
  ISR behavior on regeneration failure, which continues to serve the stored page.
- A browser session whose pinned resource has passed the retention window
  resolves the current revisions again, once.
- Actual unknown entry 404s have finite freshness so a newly published URL is
  not stuck missing.
- Public mutable catalog pages and directory responses use finite revalidation
  only, initially 300 seconds. After KV converges, a page is stale for at most the
  pointer `cacheTtl` plus this value. That sum is the product's freshness target;
  tune it against regeneration cost.

There is no on-demand invalidation after publication. Workshop has no channel to
Wiki's Response Store, and a regeneration that follows a pointer write can read a
still-cached old pointer and store the old page as fresh, so finite revalidation
is what actually converges. The existing applause cron revalidation is unchanged.

Keep vinext's existing Response Store, locale-aware cache identity and public
response admission. The revalidation bound covers Gallery/Lore lists, details,
Modal, search discovery, Markdown and relevant sitemap routes in both locales,
and any mutable data-cache entry. Remove version-only process memoization of
published datasets. New detail routes generate on demand.

Editors read revisions and history from PostgreSQL, where a save is visible at
once. The public catalog shows which revision is live: the editor compares the
document revision the current catalog publishes for the entry with the one the
selection should publish, and reports them as equal, pending or unknown. No
parallel application job-status model is needed.

## Shared images

Keep daoyuan-image v2's `url`, `theme`, `tags` and optional `comment` unchanged.
Both products consume the existing
[`ManagedImage` schema and type](../../packages/content/src/images/index.ts),
including dimensions, LQIP and OG metadata.

Workshop already computes dimensions and LQIP. The shared read projection adds
the OG resource, prepared at the asset owner. The OG profile (width, fit,
format and quality) is stated once, as data beside the `ManagedImage` schema,
together with the function that gives an image's exact OG size. Builtin's
`sharp` CLI and Workshop's `IMAGES` binding both execute that profile and must
produce that size; neither copies the other's code, and an encoder option only
one of them has is not part of the profile. Preserve open `theme` values: Wiki's
portrait controls show a theme as its author wrote it and never narrow it to
`male/female/special`.

A Workshop image's OG derivative is a public object beside the image, named by
the image's content identity and the profile:
`packages/<packageRecordId>/releases/<version>/assets/<sha256>.<profile>.jpg`.
Its URL and size therefore follow from the ReleaseDocument asset alone, and the
projection from Image v2 to `ManagedImage` is a pure function that stores and
measures nothing. Preparing a derivative is idempotent: it reuses an existing
object, and otherwise derives from the published bytes after checking them
against their content identity. The name is scoped to the release so that the
derivative shares the image's lifetime; publication cleanup deletes it with its
image. The same image in a later release is derived again, which is the price
of not keeping a shared object that no single release's removal could delete.

Prepare the images a migrated view or selected Dataset actually needs before
switching its reader or publishing it; ordinary reads and visibility changes
reuse the result. Old releases need no migration: their derivatives are
prepared on use, their signed bytes and historical Image v2 payloads stay
intact, and the read projection enriches them from the metadata their
ReleaseDocument retains. An image hosted outside the release has no trusted
measurement and is left out of the managed set. Wiki's image endpoint serves
Workshop images at responsive widths like catalog images; OG derivatives are
served by the Workshop object origin as stored. Components keep one complete
presentation type.

## IDs, routes and applause compatibility

| Content | Wiki ID |
| --- | --- |
| Builtin character or Lore | `wiki:<existing numeric id>` |
| Workshop character or Worldbook entry | `workshop:<entry_id>` |

Keep kind, game/package version and document revision outside the ID. Builtin
content references always include `datasetId`; preserve existing numbering.
Numeric IDs are unique within a builtin Dataset, not across versions: ID 241 is
Lore in v49-v51 and a character from v52 onward. Generic search hits, navigation,
links and entity maps use `{ datasetId, id }`, never cross-Dataset ID-only
deduplication. Workshop uses its existing globally unique entry identity.
Renaming or regenerating an entry does not change its identity; equal names do
not merge identities.

Preserve existing builtin URLs, which address characters by name and Lore by
`id-title` under `/{version}`. Workshop routes are Wiki-owned:

| Page | Builtin | Workshop |
| --- | --- | --- |
| Gallery | `/{version}` | `/packages/<packageId>` |
| Lore list | `/{version}/lore` | `/packages/<packageId>/lore` |
| Lore category | `/{version}/lore/<category>` | `/packages/<packageId>/lore/<category>` |
| Character detail | `/{version}/characters/<name>` | `/characters/workshop/<entryId>` |
| Lore detail | `/{version}/lore/<category>/<id-title>` | `/lore/workshop/<entryId>` |

A list route's leading segments select the Dataset: `{version}` for builtin,
`packages/<packageId>` for Workshop. `<packageId>` is the encoded package ID that
Workshop's own `/workshop/packages/<packageId>` page uses, so the two pages link
to each other mechanically. Workshop detail routes carry no Dataset segment
because an entry ID is globally unique; the page takes its package context from
the entry and links back to its list. No Wiki route may begin with `/workshop`:
the Workshop Worker owns `/workshop*` on the shared host. Modal, Markdown and
embed targets mirror these paths under their existing prefixes. List and detail
variants are path segments, never query parameters, because Response Store page
keys ignore the query. Gallery/Lore expose source and package/version context. Character
favorites retain their cross-version meaning through the permanent character
identity below; resolve a favorite within the selected Dataset for navigation.
Migrate old name-based favorites through the existing character registry under
the existing browser-storage lifecycle policy. A Workshop favorite stores its
`workshop:<entry_id>`.

Preserve `/applause-character-registry.json`, `/api/v1/characters/applause*`,
numeric Widget attributes/messages and existing counts/Redis keys. Applause
membership keeps validating against the checked-in permanent registry. This
design adds no registry API; add one when a consumer needs Workshop identities.

Only this character identity boundary deduplicates builtin characters across
Datasets by the permanent applause registry ID and canonical name. Lore is excluded.
Version-specific display text stays in the Dataset; this lookup does not create
one character identity per game version.

At the legacy applause boundary, a builtin **character** `wiki:42` maps
deterministically to numeric `42`. The mapping requires the entry kind, because
Lore reuses numbers: Lore `wiki:241` in v49-v51 is not character 241. No extra
mapping table or duplicated numeric column is needed. Workshop IDs never borrow a
same-name builtin's votes. This design adds no Workshop voting/counting protocol.

## Parallel summarization and automatic publication

Start one Workflow per selected released character/Worldbook entry: after new
Workshop releases, after a yank or restore changes the highest available
release, and through an operator's bulk/backfill action. Automatic
runs target the package's highest available release by SemVer, using the existing
Registry selection policy; task completion time does not order sources. Read the
immutable release snapshot; exclude drafts, Regex and script execution. One entry
produces one Wiki document in the first version.

1. Fix source references, model and writing-rule revision.
2. Read source text inside `step.do()` and use the installed AI SDK's structured
   generation with the character/Lore output schema.
3. Validate the structured character/Lore answer and its actual source references.
   Attach source identity and managed images deterministically.
4. Select the result in one SQL transaction under the automatic rule below, then
   start publication. No normal human approval gate precedes publication.

Workflow parameters and step results contain references or bounded intermediate
summaries. The final document is stored with its revision in PostgreSQL; source
text stays in execution memory. Large entries use section summaries and a final
synthesis within their Workflow; select only the complete result. Model-directed
retrieval can justify a tool loop later.

Start with generation `concurrency.limit: 8` and tune against provider limits;
native retries handle transient failures. One failed entry does not roll back
successful entries. Workshop release success is independent of downstream Wiki
success; backfill can resume missing publications.

Keep writing instructions, templates, classification guidance and examples with
the authoring implementation, and record their content revision and model identity.
The first version needs no separately published SDK, container or persistent chat
Agent. An independent writing-rule release is justified only when changing rules
without a Workshop deployment becomes a requirement.

## Revisions, editing and permanent provenance

Use the existing database for content, selections and history. The tables
carry the `workshop_` prefix because Workshop's catalog verification, ownership
and grants cover only objects under it:

| Record | Required information |
| --- | --- |
| `workshop_wiki_builtin_datasets` | Builtin Dataset identity and selected immutable manifest reference |
| `workshop_wiki_entries` | Workshop entry identity and selected editorial revision |
| `workshop_wiki_entry_revisions` | Operation/revision identity, entry, parent revision, source release, document, content authorship, actor, visibility (`listed` or `hidden`) and creation time |

The revision row holds its document, as release authoring snapshots already hold
theirs. Content authorship records Agent model/writing-rule identity or the human
editor; the actor records who performed this operation, including automatic
versus explicit generation. A visibility-only operation preserves content
authorship and records its human actor. Editorial revision IDs identify
operations; different revisions may hold identical documents. The selected
references are publication inputs; KV's current catalog is the public read
version. Builtin references let a later publication reconstruct the complete
catalog without reading KV.

Use ordinary keys, necessary foreign keys/uniqueness and one conditional head
update. Validate document JSON at its Zod boundary. Do not duplicate snapshot
hashes, package metadata, source bodies, task counters or JSON format checks
across SQL columns.

| Action | Result |
| --- | --- |
| First generation | Select the successful revision as `listed` and publish if source-eligible |
| New source release, current content is `listed` and Agent-authored | Automatically generate and publish the update |
| Human save | Select a new human revision; preserve source references and visibility |
| New source release, current content is human-authored | Keep the correction and show that the source has advanced |
| Selected source release yanked, current content is `listed` and Agent-authored | Automatically generate from the highest available release that contains the entry |
| Explicit regenerate-and-replace | Generate against the selected source, or the highest available release when that source is unavailable; preserve current visibility |
| Restore historical content | Select a new human revision with that content and its original sources; preserve current visibility |
| Unpublish / republish | Select a revision with `hidden` / `listed` visibility; preserve content authorship and record the actor |

Human saves, restoration, visibility changes and explicit regeneration require
their original base to match; otherwise report conflict in the response and
retain the caller's input for a deliberate retry. Each operation locks the
entry's head row, so the replay check, the base check and the head update see
one head. A first human revision of an entry is written against the highest
available release that holds it, listed, with that release's prepared images;
later saves keep the head's identity, images, sources and visibility and
replace only the text.

Automatic selection is one predicate inside the conditional head update. The
result's source release must still be available, and the head must be empty, or
`listed` and Agent-authored with a source release that is older than the
result's or no longer available. It needs no base revision and no history walk.
R3 therefore follows R2 in either completion order, and a result from R2
replaces R3 once R3 is yanked. A human correction or a hidden entry is left
alone, and an equal or newer available source makes the result superseded. A
superseded result is discarded; it is not a permanent editorial revision.
Successful selection records the replaced head as parent in the same transaction.

Content authorship governs automatic replacement; visibility records the independent
decision to publish or hide. Republishing unchanged Agent content allows future
automatic updates. No `locked` or `manualOverride` field is needed.
Reuse existing Workshop administrator/moderator access for editing and history.

## Visibility and retained sources

Public eligibility is derived from the selected revision and current Workshop
release metadata at projection time; do not copy source availability into another
SQL state machine.

| Event | Current public Wiki |
| --- | --- |
| New release still contains the entry | Keep its selected revision while generation runs, including human corrections; display its actual source release |
| Entry absent from the highest available release | Remove it from the current Dataset and public detail/Markdown routes |
| Selected source release yanked | Remove the entry until a fallback is selected. Agent-authored content regenerates from the highest available release that contains the entry; a human correction stays removed and its editor sees that the source is unavailable |
| Package withdrawn, or no available release contains the entry | Remove affected content |
| Editor unpublishes | Remove it and keep the `hidden` selection across later source releases |
| Source eligibility restored or editor republishes | Include it only when source eligibility and selected `listed` visibility both hold |

An entry is public when its head is `listed`, the head's source release is
available and the highest available release still contains the entry. A yank
therefore falls back instead of hiding the package: the entry disappears only
for the time its fallback takes to generate, and restoring the yanked release
regenerates from it like any new highest release. A human correction is never
replaced automatically; its editor restores an earlier revision or regenerates
explicitly.

The existing [registry metadata consumer](../../apps/workshop/src/platform/providers/cloudflare/registry-metadata-consumer.ts)
starts Wiki work after it applies a committed release publication, yank/restore
or package withdrawal/restoration. It starts generation Workflows for the
entries of the highest available release that the automatic rule could select,
and one publication run. Removal needs no generation because eligibility is
derived at projection. Today the consumer starts the publication run after a
yank, a withdrawal or their restoration; a release publication does not pass
through it, so an entry that a new release drops leaves with the scheduled run
until generation adds the release trigger.
Operator backfill repairs both membership and summaries. Search, lists, details,
Modal and Markdown follow the same membership. Finite revalidation provides
convergence; removal does not recall cached copies, and the removed bytes leave
KV under the retention rule.

Public pages show exact source identity and status and link to eligible public
Registry views. Exact authoring snapshots and editorial history are read from
PostgreSQL through authenticated editor endpoints, including after withdrawal.
Retain all referenced source snapshots, including related evidence, and revision
rows without TTL; these records, not KV or Workflow traces, are the archive.
Source bodies stay in the existing snapshots rather than another content store.

## Ownership and delivery

- `@daoyuan/content`: common Wiki/Dataset/identity and image contracts, including
  the KV key layout, codecs and OG profile.
- `@daoyuan/data`: builtin extraction, deterministic Dataset production and the
  Dataset reader, beside today's catalog read entry.
- Planned `@daoyuan/wiki-authoring`: generation, revision operations, projection
  and their focused tests. Only Workshop depends on it.
- `@daoyuan/database`: schema/migrations; `@daoyuan/assets`: shared image work;
  `@daoyuan/search`: index construction and query behavior.
- Workshop binds authoring UI, both Workflows, KV and provider access. Wiki binds
  KV for reading and owns its public routes and revalidation. There are no
  cross-App source imports, no runtime calls between the apps and no new
  standalone deployment units.

These are target responsibilities, not claims that the new package/bindings exist.
Builtin CLI publishing uses the same publication Workflow. Builds/deployments do
not publish datasets, migrate databases or release Scripts implicitly.

Implement in three stages: (1) versioned KV Dataset production/reading with
finite revalidation, (2) shared complete images and identity/browser migration,
(3) parallel generation, automatic selection and editor/history integration.
Stage 1 includes the publication Workflow, the KV namespaces and
`workshop_wiki_builtin_datasets` in Workshop, because the projector is the sole pointer
writer from the start. First publish existing builtin content in the new
contract, then switch readers. Move search, Modal and other migrated resource
discovery together; remove replaced production loaders rather than keeping
indefinite dual-source fallback. Cloudflare is the only deployment target: the
KV reader gets no Vercel counterpart and Wiki's Vercel provider is not
preserved. The [delivery roadmap](../todos/wiki-datasets-delivery-roadmap.md)
orders the work into milestones and releases.

Revision documents in PostgreSQL are historical bytes with their own lifetime.
Apply [schema evolution](./schema-evolution.md): new lineages start at v1, readers
precede writers, and retain readers for reachable historical bytes. KV resources
are re-projected, so a KV schema change republishes; old KV readers are needed
only while a deployed Wiki or the retention window can still reach old bytes. The
existing
[current-only artifact policy](../compose/spec/catalog-generated-artifact-current-only.md)
continues to describe deployment-local artifacts until migrated; its atomic
deployment premise does not apply to the new KV lineage. Update owning runtime,
schema, image, search and operations specifications during implementation.

## Acceptance criteria

1. Workshop content, and builtin content of registered game versions, update
   without Wiki redeployment. A new game version publishes its Dataset before the
   deployment that registers it. Gallery, Lore, details, search, Modal and
   Markdown resolve the selected Dataset revision.
2. Concurrent entries survive publication; R2/R3 generation in either completion
   order converges to R3, while human selections survive automatic runs. A burst
   of selections is published without one full projection per selection. Retry
   after SQL commit, failed Workflow start or interrupted pointer write preserves
   selections. A publication waiting for retry rereads current selections after a
   newer run completes; it cannot replay the older snapshot. Verify the
   sole-writer configuration survives deployments.
3. Real KV/ISR verification covers stale pointers, uncached retryable failure on
   missing referenced values, convergence within the stated freshness bound and
   existing ISR behavior. No fixed propagation SLA is inferred from local tests or
   a single location.
4. Both sources render identical image contracts with original themes and
   correct dimensions/LQIP/OG, including old Workshop images prepared when used.
5. Same-name entries and cross-Dataset numeric reuse (including ID 241) remain
   distinct, including at the applause boundary. Workshop list and detail routes
   resolve without colliding with `/{version}` or `/workshop*`. Character favorites retain
   cross-version meaning; legacy applause IDs, clients and counts work unchanged.
6. Real character/Lore samples summarize usefully, publish automatically, isolate
   partial failures and retain exact provenance after source updates/withdrawal.
   Human edits and restoration preserve lineage. Removal, withdrawal and explicit
   unpublishing update every public projection after convergence. A yank
   replaces Agent-authored content with a revision from the highest available
   release, keeps a human correction removed, and never selects a result whose
   source is unavailable;
   hide/republish alone does not turn Agent content into a human correction;
   protected source/history reads remain available to editors.
7. Human saves and visibility changes work when the model provider is unavailable
   and report conflicts in their response. A failed selection leaves permanent
   history unchanged; publication never requires another model call.
8. An emptied KV namespace is rebuilt from PostgreSQL and Git: the builtin CLI
   uploads its resources again and one publication projects the rest. Keys the
   current catalog does not reach are removed after the retention window.

Use focused behavioral tests for these boundaries and a small real-content
evaluation for writing quality. No implementation or verification is claimed by
this design-only change.
