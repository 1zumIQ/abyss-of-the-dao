# Unified Wiki Datasets and Workshop Publishing

> Status: Implemented and released. Preview and Production publish the builtin
> and Workshop Datasets to their own KV namespaces, and both Wiki Workers read
> them only through the Dataset reader; the catalog compiled into the
> deployment and its source switch are gone. The catalog pointer lives in a
> Wiki Durable Object that Workshop advances over a service binding, and each
> advance purges the pages it changes. `WikiSummaryAgent` and the
> independently published Wiki SDK run on Script Review's Agent runtime,
> admitted per package by the `workshop-wiki-generation` flag. The
> [runbook](../operations/wiki-datasets.md) covers publication, signals,
> rebuild, retention and takedown; [acceptance evidence](#acceptance-evidence)
> records what Preview and Production showed.
> Date: 2026-12-08.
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
daoyuan-image v2 source semantics. Build `WikiSummaryAgent` on the same `Think` /
`ThinkWorkflow` runtime used by Script Review, with one Agent per group of up
to 64 entries and at most four Agents per run. Reuse its conversation runner, provider configuration and SDK delivery.
The independent Wiki SDK supplies writing rules, templates, examples and builtin
reference files. The Agent reads those files with the path-based document reader; Workshop source reads retain their frozen release identity. The
Agent and independent SDK are part of the first generation release.

The data flows one way through three layers:

1. **Sources of record.** PostgreSQL owns Workshop editorial revisions, their
   document bytes and the selected references. Git owns builtin content.
2. **Selection.** An ordinary SQL transaction at the caller chooses what is
   current. It is synchronous and reports conflicts immediately.
3. **Publication.** One Workflow projects current selections into KV. KV is a
   rebuildable public read projection, never an archive.

Wiki reads KV. The KV Dataset schema and the catalog pointer binding are the
only contracts between the two apps: Workshop's one runtime call to Wiki reads
and advances the pointer, which the Wiki keeps in a Durable Object and follows
with a refresh of the pages that changed. Workflows own execution and retry.
Publication adds no queue, lease or SQL job lifecycle.

## Current evidence

- Wiki's [catalog source](../../apps/wiki/src/platform/catalog/index.ts) is
  the [Dataset reader](../../packages/data/src/dataset-reader/reader.ts),
  which also serves [search resources](../../apps/wiki/src/platform/catalog/dataset-search.ts)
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
- Wiki binds each environment's Dataset namespace and has no database. It hosts
  the catalog pointer, which Workshop's publication Workflow advances over a
  service binding, and refreshes the pages each advance changes; the other
  on-demand invalidation is the
  [applause cron revalidation](../../apps/wiki/src/platform/applause/cron-revalidate.ts)
  of two fixed paths. Public catalog routes, Gallery included, are stored for a
  year; detail routes have no catalog-derived static parameters except the Lore
  entry, whose parameters vinext reads from the request's catalog.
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

An entry's summary also lists its **editions**: the documents written from
earlier available releases of its package, newest release first, each with its
source release. Lists, search, links, sitemaps and Markdown show the entry's
own document only; an entry page offers its editions through a release switch
(see [One entry Modal](#one-entry-modal)). The rule is under
[Visibility and retained sources](#visibility-and-retained-sources).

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

A document's own source is either the registered builtin version with its Git
revision, or the exact Workshop `releaseId + entryId` with that release's
package SemVer, so a page names its source without a Workshop read. Another
entry used as substantive evidence is cited as an entry reference,
`{ datasetId, id }`: a third source kind, `entry`, beside `builtin` and
`workshop`. It needs no revision of its own, because the page links to the
cited entry as the Wiki shows it now. The application supplies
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
with `、`, as in the builtin record. The editor suggests the builtin values.
The Workshop document keeps custom values as written.

What the five do not cover, such as a mod's own power system, goes in the
character's optional `extras`: open names and values taken from the content. An
extra cannot use a facet's name. Extras are indexed as search keywords together
with the facet values. They are not shown on the entry page, which lists the
builtin character grid (aliases, world, faction, realm, gender) and the
entry's provenance, because a
package may write any number of them. They are not gallery filters: an extra's
name means something only inside the package that wrote it. A document without
extras omits the field, so builtin document bytes are unchanged.

A Workshop character's manifest summary carries its facets and extras when it
has any, and the [Workshop gallery index](#workshop-gallery-resources) is
built from those summaries, so the gallery filters without reading documents.
Builtin summaries carry neither; the builtin gallery reads the generated index. The
Dataset lineage stays at schema version 1: the earlier open-facet shape never
reached Production, and unpublished development shapes need no readers
([schema evolution](./schema-evolution.md), §2.2).

## Selection

Selection happens before publication, in one SQL transaction owned by the caller:
the editor request handler, the generation step or the builtin CLI. The
transaction inserts the editorial revision with its document and conditionally
selects its head, or conditionally replaces a builtin Dataset's manifest
reference. The caller learns success or conflict from that transaction. Only
successful selections enter editorial history. While a revision is retained,
its operation ID lets a retried request or Workflow step return what it
already committed. A new intentional action uses a new ID. An identical builtin selection
is a no-op and a changed expected reference is a conflict.

After commit the caller starts the publication Workflow. If that start fails, the
selection is still saved: the caller reports it as saved but unpublished and may
start publication again, and any later run publishes it.

## KV layout and publication

Use separate Preview and Production namespaces. The logical keys are:

| Key | Value |
| --- | --- |
| `wiki:current` | Copy of the catalog pointer for operator tooling; the Wiki's pointer Durable Object is the authority |
| `wiki:catalog:<revision>` | Dataset directory, exact Dataset manifest references, each Workshop Dataset's stored projection reference, the Workshop entry index reference and the selection fingerprint |
| `wiki:dataset:<revision>` | Entry summaries/references with each Workshop entry's editions, named resource references and search references |
| `wiki:entry:<revision>` | One immutable builtin, generated or human-edited document |
| `wiki:resource:<revision>` | A named Dataset resource in its own format, one of a catalog's Workshop indexes or its search manifest, or a Workshop Dataset's stored projection |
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
that every builtin manifest references. A Workshop manifest names no resources
and no search: Workshop search is a catalog-level manifest, described under
[Workshop gallery resources](#workshop-gallery-resources). A catalog that lists a Workshop Dataset also names one
`wiki:resource:<revision>` Envelope, the Workshop entry index, which gives every
published Workshop entry ID its Dataset ID: a Workshop detail route carries no
Dataset segment and finds its Dataset there. The catalog also names the
[Workshop gallery resources](#workshop-gallery-resources) and the Workshop
citation index beside them. The catalog schema requires the entry index with a
Workshop Dataset and forbids every Workshop resource without one; it will also
require the character and Lore indexes once every stored catalog names them,
that is, once retention has removed the catalogs written before 2026-11-11
(about 2026-11-18). Unchanged entries are referenced again, not recopied into every
Dataset. Keep bodies separate from list projections. Split large resources at
ordinary Dataset/scope boundaries before KV's value limit; no generic
chunk-storage framework is needed. Dataset JSON lives in KV, not R2. Image
binaries keep their existing object storage. KV holds nothing that cannot be
rebuilt from PostgreSQL and Git.

A catalog's Workshop Dataset also names its stored projection, a
`wiki:resource:<revision>` Envelope (schema version 1, owned by
`@daoyuan/wiki-authoring`). It holds the Dataset's selection hash, its manifest
revision, and what the catalog's Workshop indexes and search read of each entry:
ID, kind, title, aliases, keywords, summary and sources; a character's facets,
extras and first image; a Lore entry's category. It also holds the ID, kind and
sources of each kept edition. Only the publication step decodes it. The
Wiki's Workshop search route may read such a key when a URL names its token,
but answers 404, because the bytes are not a search manifest. Retention and
takedown treat it like the catalog's Workshop indexes.

### Workshop gallery resources

Readers browse Workshop content in one place: a gallery of every public
Workshop character and one list of every public Workshop Lore entry, across
all packages. A package is the unit of publication and of provenance, not a
place to browse. The Wiki has no per-package gallery or Lore list; a package's
own page is Workshop's `/workshop/packages/<packageId>`, and the gallery
narrows to a package through its package filter.

A Workshop Dataset stays the unit the publication step writes: one per
package, rewritten only when its entries change, so one package's failure or
size never blocks another. The pages read three catalog-level resources, and
the [page refresh](#page-refresh) a fourth, that the same step derives from the
entry documents it has just projected and, for each Workshop Dataset whose
selections did not change, from that Dataset's stored projection, with no
further read of PostgreSQL:

| Resource | Contents |
| --- | --- |
| Workshop character index | One summary per public Workshop character: entry ID, package ID, title, summary, first image, facets and extras; the packages it names, each with its title |
| Workshop Lore index | One summary per public Workshop Lore entry: entry ID, package ID, title, aliases and category; the packages it names, each with its title |
| Workshop search | One search manifest for all Workshop Datasets, with separate character and Lore partitions using the builtin artifact formats |
| Workshop citation index | For each cited entry, the Workshop entries whose selected document cites it, and the editions whose document cites it, by Dataset ID, entry ID, kind and edition version |

The Workshop citation index is a schema version 1 Envelope,
`{ cited: [{ datasetId, id, citedBy: [{ datasetId, id, kind, version? }] }] }`,
named `workshopCitations` in the catalog. A citer without `version` is an entry
whose selected document cites; a citer with `version` is one edition, named by
its release's SemVer, whose document cites. The same entry may appear both
ways. The index has one row per cited entry, sorted by `datasetId` and then
`id` in UTF-16 code units; each `citedBy` list is sorted the same way and
unique. A cited entry may be absent from the catalog: the index records what
documents cite, not what exists, so a removed entry's citers are still found.
It is built from the selected document and every listed edition document of
every Workshop entry the catalog publishes. Builtin documents are not indexed,
because a builtin Dataset change already refreshes every page. One pure
builder in `@daoyuan/content/wiki-dataset`, next to its codec, owns the rule
for who cites whom; the publication step and the Wiki test fixture both call
it. The publication step builds the index from the documents it has just
projected and writes it with the other catalog-level indexes, so an unchanged
index is referenced again. It is present exactly when the catalog lists a
Workshop Dataset, and retention and takedown treat it like the other indexes.

Each is a `wiki:resource:<revision>` or `wiki:search:<revision>:<scope>` value
that the catalog references by revision, so a catalog is still one consistent
snapshot and unchanged resources are referenced again. An index does not
store a Dataset ID: it is the package ID under the Workshop prefix.

The search uses the builtin formats and the builtin pinyin projection
([`@daoyuan/content/workshop-search-build`](../../packages/content/src/workshop-search-build/index.ts)).
Its manifest's `sourceVersion` is the constant `workshop` and its timestamp
is a constant, so the index is a function of its documents alone. Its
documents carry what a reader searches a list by: title, aliases, keywords,
facet and extra values, the Lore category and the summary. Entry bodies stay
out. The publication step compares the documents' hash with the published
search manifest and reuses a leaf whose documents and search format are unchanged.
The browser fetches the resources at
`/api/v1/workshop-search/<resource>.<search manifest revision>.json`. The
manifest revision names the manifest, whose descriptors name the artifacts,
so a catalog that publishes the same search keeps the URL and the pages that
pin it stay stored. The catalog's artifact references are those
descriptors, which retention and takedown read.

Each kind starts with one index. A multi-document leaf targets 160 KiB of
canonical documents. Larger leaves split on the next most significant bit
of the SHA-256 of the UTF-8 search key. A single document or a leaf at the
maximum prefix depth can use up to 640 KiB. Each leaf must also fit the
format limits of 4,096 entries, 2 MiB of encoded fallback documents and
8 MiB of native snapshot.
The producer splits only that leaf, in canonical key order. Unsuffixed scopes
name root leaves; a split leaf is named e.g. `characters-01`. The manifest and
catalog references use this name, while the document payload retains its logical
scope. The publisher writes each new leaf's verified immutable artifacts
before building the next leaf and keeps their descriptors for the manifest.
Unchanged leaves reuse their descriptor and artifact references. The
published manifest identifies a complete snapshot of every available scope. A
single unsplittable entry leaves its kind unavailable and the publication warning
identifies its key. Empty scopes have one empty root leaf. If the shared manifest
exceeds its 256 KiB limit, publication omits the kind with the most leaf
descriptors first and reports the manifest budget.

The Wiki requests only the selected kind from the search its session names,
by manifest revision. The provider validates each leaf against the gallery
keys routed to that prefix and searches at most two leaves concurrently. A
leaf may recover using its verified fallback. A single leaf keeps its
provider's relevance ranking. Results from multiple leaves use match tier and
gallery order because BM25 scores are local to each leaf. Any unavailable leaf
fails the query. A search manifest past retention (`410`) prompts a page
refresh even when another leaf failed transiently.

The boolean `workshop-wiki-browsing` controls public access to both Workshop
lists and their entries. Wiki's `WIKI_FLAGS` binding uses the environment's
Workshop Flagship app. Its default variation is `off` (false) and its
unconditional rule serves `on` (true) when enabled. The Worker checks before
serving HTML, RSC, embeds, Markdown, search resources and release editions.
A closed or unavailable flag returns an uncached 404. The two public sitemaps
then serve their builtin-only copies. Clients check
`HEAD /api/v1/workshop-wiki/visibility` before showing a Wiki entry point.
A 204 reveals it. Workshop package pages otherwise use their raw entry previews.
Generation and publication have their own controls.

Both lists are the Wiki's own pages with another source, not separate
pages: `/characters/workshop` renders the builtin gallery (topbar, filter
panel, virtual grid, cards, search modes) and `/lore/workshop` the builtin
Lore shell, directory, category and entry cards. A gallery or Lore source is
a game version or Workshop, and one module per feature answers what differs:
paths, search identity, and which version-only features apply. The Workshop
gallery shows each character's published world on its card, using `未知` when
the world is absent. For gender and realm tier, it uses the game's values
and maps other or absent values to `未知`. Both galleries share the filter
panel, URL state and matching rule. A version offers the game's own options,
with realms and factions grouped by world. Workshop offers the values its
cards carry, including custom worlds and factions. Its world filter lists
builtin worlds in game order, followed by custom worlds in catalog order.
Opening a character's world link selects that world. With no `world` query
parameter, all worlds are selected. A facet with no options has no filter
group. In both galleries, a character that carries no option of a facet passes
it only while every option is selected. Workshop adds one filter, the package,
kept in the URL as `package` beside the others. A
Workshop Lore category is chosen on the same route with `?category=`.
Workshop has no applause, ranking order, featured row, portrait variants or
fortune link, and those controls are not rendered. The Workshop gallery's
filtered order is the Modal's sequence, as a version gallery's is.

Each page still loads its full summary index. Fetching pages of summaries on
scroll is independent of search partitioning.

### One entry Modal

Three implementations show an entry in a Modal today: the Wiki's builtin
character and Lore Modal, the Wiki's Workshop entry Modal, and Workshop's own
entry preview, which renders a release's raw entry from the Workshop modal
asset. Once the Workshop gallery exists they converge on one:

- **Inside the Wiki**, a Workshop entry and a builtin entry open in the same
  Modal shell, fed by the common entry view. What differs is data, not a
  component: applause and share links appear only for an entry that has
  that identity. A Workshop character's facts grid holds what a builtin
  character's does and nothing else, and a Workshop Lore entry keeps its
  summary as a fact because a Lore page shows it nowhere else. The entry's
  package, source release and cited entries are behind an info action among
  the entry's other actions (the mobile action menu of a character Modal),
  not beside its facts. Where a builtin character has its version select, a
  Workshop entry has a release switch: the package releases the Wiki has a
  document of the entry from, or a plain tag naming the one release while
  there is nothing to choose. A game version is no choice there, since a
  Workshop entry is in no game version. Choosing an earlier release fetches
  that edition from
  `/api/v1/workshop-entries/<kind>/<entryId>/releases/<version>` and shows it
  in place; the choice is the page's own state, so the route, its canonical
  URL and every link stay the entry's. The mobile chrome treats
  `/characters/workshop` and `/lore/workshop` as the character and Lore
  sections, with those two tabs staying in the Workshop source. A Workshop
  body links the other characters and Lore
  entries of its package, from its Dataset manifest's entries, as a builtin
  body links its version's.
- **Workshop shows the Wiki's entry** wherever the entry has a public Wiki
  document: its package and release pages open the Wiki's embed of
  `/characters/workshop/<entryId>` or `/lore/workshop/<entryId>` through the
  existing embed protocol, and no longer render that entry themselves.

Workshop keeps a raw preview only where no public Wiki document can exist:
an entry kind the Wiki does not publish, a release whose entry content differs
from the release the document was written against, a hidden or not yet
generated entry, and the
authoring and review surfaces, which must show exactly what a release
contains. That preview is the reduced remainder, not a second presentation
of the same content. The Workshop modal asset contract is retired when no
reader of it is left.

Use two Workflow definitions with distinct work:

| Workflow | Responsibility |
| --- | --- |
| Generation | Run parallel model calls and prepare document/image resources; select the result in SQL; start publication |
| `WikiPublicationWorkflow` | Project current selections into KV; remove expired keys; take one entry's retained bytes down |

Human saves, restore, visibility changes, builtin CLI publication, generation and
reconciliation all start the same publication Workflow after their own selection.
It takes no selection input and there is no generic operation Workflow wrapping
them. The builtin CLI uploads its immutable resources through KV's bulk API before
it selects; the Workflow only assembles references to them.

A run's input names its task: `publish` with the origin that asked for it
(`editor`, `generation`, `source_event`, `operator` or `scheduled`), `retain`,
or `takedown` with one entry. The origin selects nothing; it tells the run's
record apart. Workshop creates runs in one place, which never fails its
caller: a start that fails is reported there and repaired by the scheduled
run. Each task is the whole body of the Workflow's single step, run by one
function of `@daoyuan/wiki-authoring/publication`.

All pointer advances go through this environment-local Workflow, declared
with `concurrency.limit: 1` in Wrangler configuration. Generation Workflows remain
parallel. The pointer's compare-and-set rejects an advance from a catalog the
run did not read, and this sole writer performs one `step.do()` callback that:

1. Reads the builtin Dataset references, eligible Workshop heads and earlier
   edition revision IDs in a consistent PostgreSQL snapshot. Those IDs pin the
   immutable documents used in this publication. The read transaction ends
   before KV I/O.
2. Computes the selection fingerprint: the canonical hash of the builtin
   references and the eligible `{ datasetId, id, revision }` membership. If the
   current catalog carries the same fingerprint, the run advances the pointer to
   that same catalog, which moves nothing, and finishes. A burst of
   selections is therefore published by the first run that sees them, and the
   runs queued behind it exit here. The fingerprint also covers each Workshop
   Dataset's title, which comes from release metadata, not from a revision.
3. Reads the stored projection the current catalog names for each Workshop
   Dataset, and checks it against its key. A Dataset whose projection carries
   the same selection hash and manifest, and whose listed manifest is still
   stored, reads no document. The selection hash covers the projection format,
   the Dataset's title and each entry's revision and edition revisions. For
   every other Dataset, the step reads the pinned revisions in batches and
   writes the immutable entry documents, the Dataset manifest and the Dataset
   projection. Then it builds the catalog's Workshop indexes and search from
   every Dataset's projection. If a pinned revision disappears during
   publication, the attempt fails and a retry reads a fresh snapshot. After
   all referenced resources are written, the publisher writes the catalog,
   advances the pointer and updates the `wiki:current` copy.

The previous catalog is a hint for skipping work, never the writer's base. A
Workshop Dataset whose verified stored projection matches its current selection
hash keeps that projection and its manifest: none of its documents is read and
nothing is written for it. Any other Dataset is projected again. Because keys
are content-derived, a stale or missing hint only causes redundant work. While
a Workshop Dataset is selected, the selection fingerprint covers the search
format and a Workshop projection format, a constant bumped whenever the shape
of Workshop summaries, documents or stored Dataset projections changes, so a
deployment that changes either format republishes those Datasets on its next
run although no selection changed. Each Dataset's selection hash covers that
format too, so no stored projection of an earlier format is reused. Model
calls, image derivation and source extraction stay outside this step. No
candidate merge or second accepted-catalog authority is needed.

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

What a run did is a log record, not a row. Each finished run writes one record
with its task, origin, outcome and its lag: the time from the run's request to
its end. A scheduled run that had to publish, a requested run slower than the
freshness target below, and a catalog published without Workshop search are
warnings; a failed run and a run that could not be created are reported under
their task. The Wiki writes one record per 503 it answers for unusable
published bytes. The [runbook](../operations/wiki-datasets.md#signals) lists
them.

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
projection.

A moderation takedown that cannot wait for the window is a third task of the
same Workflow, started by an operator for one entry. In one step it projects
current selections, so the removal that precedes it is in the catalog, and
refuses to continue while that catalog still lists the entry: a takedown
follows a removal, it does not perform one. It then deletes every superseded
catalog that listed the entry, the Dataset manifest that listed it, the entry's
documents with their editions, and those catalogs' Workshop indexes, search and
Dataset projections, which carry its summary. Keys that a catalog without the
entry references are kept, so only sessions pinned to a deleted catalog or
Workshop search manifest resolve the current one again. Leaves are deleted
before catalogs, so a run that stops halfway is completed by the next one from
the catalogs that remain. Like retention it deletes nothing while a retained
catalog cannot be read. It removes bytes from KV only: the publication of the
removal already refreshed the pages that showed the entry, and revision history
stays in PostgreSQL for editors.

Workshop's existing two-hour cron starts the retention run, and one publish run
as reconciliation, through the Workflow binding. Do not use the binding's own
`schedules`: instances it creates run outside the concurrency limit for up to
an hour. The reconciliation run publishes a selection whose Workflow start
failed. The pointer is read strongly consistently, so a run never finishes early
on a stale one. After a namespace was emptied the pointer still names a catalog
that is gone; the next run cannot read it as the previous catalog, so it
projects every selection again and advances from that catalog.

See [Workflow configuration](https://developers.cloudflare.com/api/resources/workflows/methods/update/),
[waiting and concurrency](https://developers.cloudflare.com/workflows/reference/limits/)
and [KV limits](https://developers.cloudflare.com/kv/platform/limits/).

## Catalog pointer and page refresh

The catalog pointer is the one mutable value of the Datasets. It lives in the
Wiki's [`WikiCatalogPointer`](../../apps/wiki/src/platform/providers/cloudflare/catalog-pointer/index.ts)
Durable Object, a single instance, not in KV, so every read of it is strongly
consistent: a render never reads a catalog older than the last advance, and
the publication Workflow reads exactly the catalog it replaces. Immutable
values stay in KV, whose propagation is eventual, including cached missing
keys. See [KV consistency](https://developers.cloudflare.com/kv/concepts/how-kv-works/).

- The Workflow reads and advances the pointer over its `WIKI_CATALOG_POINTER`
  service binding to the Wiki's `WikiCatalogPointerBinding` entrypoint. An
  advance is a compare-and-set from the catalog the run read
  (`wikiCatalogPointerAdvanceCodec` in `@daoyuan/content/wiki-dataset`): from
  another catalog it is a conflict and the step retries from current state,
  and a retried advance whose answer was lost finds its own target. A run with
  nothing new advances to the catalog it read, which moves nothing; the object
  uses any advance that does not move the pointer to restore a refresh alarm a
  failed write lost. A run that publishes writes `wiki:current` after its
  advance, a copy for operator tooling that nothing renders from; a run with
  nothing new writes no copy.
- Immutable values are written before the pointer names them, and no reader
  requests a key before a catalog references it, so no location has cached
  them as missing and a location's first read reaches the stored value. This
  write order is the only protection; there is no fallback to an earlier
  snapshot. Referenced keys keep a one-hour `cacheTtl`, which also bounds a
  cached miss; keys a request URL names keep KV's default 60 seconds.
- Pin the catalog/Dataset revisions once per render or browser resource session.
  Resolve all resources for that read against those references. Immutable
  resource URLs and SWR/provider/in-memory keys include Dataset identity and
  revision; `useSWRImmutable` remains appropriate for those resources.
- If referenced bytes still cannot be read, return an uncached, retryable 503.
  Missing referenced bytes are not an empty Dataset or an entry 404. Keep existing
  ISR behavior on regeneration failure, which continues to serve the stored page.
  A pointer that cannot be read is the same 503.
- A browser session whose pinned resource has passed the retention window
  resolves the current revisions again, once.
- The object adopts the `wiki:current` copy when it is first created, with
  nothing to refresh: its Worker version starts with an empty Response Store.
  Remove the adoption once Preview's pointer lives in the object; Production has
  no namespace and adopts nothing.

### Page refresh

Public catalog pages, their embeds and Modal transport, builtin Markdown, and
the Workshop entry edition API use a one-year revalidation interval
(`revalidate = 31_536_000`). The Worker selects the sitemap for the current browsing flag before reading
the Response Store. Both variants use the discovery policy internally.
Public responses require a fresh flag check. A builtin catalog change
refreshes both variants, and a Workshop change refreshes the full sitemaps. Fortune descriptions are immutable
only when the URL's revision matches the current projection.
The applause rankings pages use the same lifetime; the weekly cron refreshes
them and the Gallery as before. Freshness comes from the pointer:

1. Each advance that moves the pointer records the transition
   `{ previous, current }` as pending and sets the object's alarm. The first
   publication records a full refresh. The state is stored before the alarm.
   A failed alarm write can therefore leave stored work without one, and the
   object sets the missing alarm when it starts and on each advance that does
   not move the pointer. An alarm that is already set keeps its time.
2. The alarm sends the pending transitions to the Wiki's `WikiPageRefresh`
   entrypoint, which runs the internal `/api/internal/page-refresh` route through
   the framework, so the purge has a request context. The Worker entry answers
   every public request under `/api/internal/` with an uncached 404.
3. The [route](../../apps/wiki/src/app/api/internal/page-refresh/route.ts) plans
   the stale pages from the two immutable catalogs of each transition
   ([plan](../../apps/wiki/src/platform/catalog/page-refresh.ts)) and purges
   them in one awaited Response Store call, which also clears their edge copies.
   A plan that cannot read its catalogs is a full refresh: a purge only makes the
   next request render again. Each stored revision keeps its cache tags in R2,
   so every edge copy of it carries them. The store clears those copies with the
   plan's own tags, at most 100 per request. Before, it sent one tag per stored
   response. Workers Cache purges always have the Free plan's
   rate limit, a burst of 25 requests and then 5 a minute. A refresh matching a
   few thousand responses therefore outran it
   ([#123](https://github.com/1zumIQ/abyss-of-the-dao/issues/123)).
4. Thirty seconds later the alarm repeats the purge. It catches a render that
   read the old pointer before the advance and stored its page after the first
   purge.
5. A failed purge is reported as `wiki_page_refresh_failure` and retried on the
   alarm, with backoff from 5 seconds to 10 minutes, so a refresh is not lost.
   Transitions that advance during a purge stay pending for the next alarm;
   more than eight pending transitions become one full refresh.

| A transition changes | Its refresh purges |
| --- | --- |
| A builtin Dataset (added, removed or a new manifest), or a catalog that is no longer stored | Every stored response, through the root layout's implicit tag |
| A Workshop Dataset (added, removed or a new manifest) | Every entry page it had or has, since an entry page shows its Dataset's other entries and title, with their embed and Modal transport pages and edition API responses; both Workshop lists; both sitemaps |
| The Workshop Lore index or Workshop search manifest | Each Workshop Lore entry page, which renders beside the Lore directory and pins the search by its manifest revision, but not its embed or Modal transport, which render the entry alone; both Workshop lists, which also pin the search; both sitemaps. A new search format or reprojection without a Dataset change takes this row |
| The Workshop character index | Each Workshop character page whose neighbours changed, but not its embed or Modal transport; both Workshop lists; both sitemaps |
| An entry's title or kind, or its presence | The entry pages and historical edition responses of unchanged Workshop Datasets that cite it, found in the new catalog's citation index; a catalog without one is a full refresh |
| The catalog revision advances without a builtin Dataset change | Builtin character Modal and embed responses that reference the previous catalog revision, via the shared catalog-pin tag. Workshop pages carry no catalog revision, so a catalog whose Workshop Datasets, indexes and search are unchanged purges no Workshop page |

The citing pages come from the new catalog's
[citation index](#workshop-gallery-resources), without reading entry
documents. For each entry whose title, kind or presence changed, the refresh
purges each citer whose Dataset is unchanged in the transition. This is exact:
citers in a changed Dataset are already purged with their Dataset, and an
unchanged Dataset has the same manifest, hence the same documents and
citations, before and after, so the new catalog's citation index lists them.
A citer without a version purges its entry's pages and every edition response
its summary in the new catalog lists; a citer with a version purges only that
edition's response. A catalog that names no citation index plans a full
refresh. Only catalogs written before the index existed lack it, and every
publication writes one, so the fallback ends after one publication in each
environment. The index is optional in the catalog schema while it rolls out,
so the Workshop and Wiki Workers deploy in either order: an older Wiki ignores
the field, and a newer Wiki refreshes everything on an older catalog. It
becomes required with a Workshop Dataset only after an operator check shows
that every stored catalog in every environment names it: the one in service
and each superseded catalog that retention still keeps, not the current one
alone. A required field fails the strict decode of an older catalog, which a
pinned browser session still resolves and which retention and takedown must
read before they delete anything.

A stored page carries each locale's internal pathname (`/en/...`, `/zh/...`) as a
cache tag and a route handler its own path, so the purge names both locales of
each page, as Workshop's [scoped refresh](./workshop-cache-invalidation.md) does.
A stored 404 of an unknown entry lasts as long: a newly published entry is part
of its transition, so its 404 is purged. A Response Store namespace belongs to
one Worker version, so a deployment starts empty and a refresh purges the version
that serves it.

Keep vinext's existing Response Store, locale-aware cache identity and public
response admission. Remove version-only process memoization of published
datasets. New detail routes generate on demand. The Wiki catalog
reader shares each source read within the request's catalog scope, so a
render's metadata, layouts, page and static params read a value once; nothing
is shared between requests.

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
`packages/<packageRecordId>/assets/<sha256>.<profile>.jpg` for a package-shared
image, and
`packages/<packageRecordId>/releases/<version>/assets/<sha256>.<profile>.jpg`
for the release-keyed image of an earlier release. Its URL and size therefore
follow from the ReleaseDocument asset alone, and the projection from Image v2
to `ManagedImage` is a pure function that stores and measures nothing.
Preparing a derivative is idempotent: it reuses an existing object, and
otherwise derives from the published bytes after checking them against their
content identity. The derivative shares its image's name and so its lifetime:
releases that share an image share its derivative, and publication cleanup
deletes it with its image, which happens only when a never-released package is
removed.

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

The entry kinds are `character` and `lore`, stated once as `WIKI_ENTRY_KINDS`
in `@daoyuan/content/wiki-dataset/identity`, in the order lists, sitemaps and
schemas name them. Dataset documents, term indexes and term summaries store
these names; the Wiki, Data, Terms, Publishing, Wiki Authoring and Governance
derive their kind schemas, types, per-kind tables and route segments from it,
and the Wiki's route directories, literals Next reads, are compared with it in
a test. Which Workshop entry kinds have a Wiki document, and of which kind (a
Character entry is a character, a Worldbook entry Lore), is the `wikiKind` fact
of Domain's entry-content kinds, read through `workshopEntryWikiKind` and
`WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS` by Wiki Authoring, the Terms Widget and
Registry. Domain already depends on Content, so the mapping adds no workspace
edge, and Wiki's closure still excludes Domain.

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
| Gallery | `/{version}` | `/characters/workshop` |
| Lore list | `/{version}/lore` | `/lore/workshop` |
| Lore category | `/{version}/lore/<category>` | none; a category is a filter of the Lore list |
| Character detail | `/{version}/characters/<name>` | `/characters/workshop/<entryId>` |
| Lore detail | `/{version}/lore/<category>/<id-title>` | `/lore/workshop/<entryId>` |

A builtin list route's leading segment selects its Dataset. The two Workshop
list routes select none: each lists every public Workshop entry of its kind
across packages and is the parent path of that kind's detail routes. There is
no `/packages/<packageId>` route. Package, facets, Lore category, the search
query and favorites-only are client state of the list. A link may preselect a
package with `?package=<packageId>`, which the page reads in the browser: the
stored response is the same for every query. Workshop's package page links to
`/characters/workshop?package=<packageId>` while the catalog lists the
package, and a Workshop entry page links to Workshop's
`/workshop/packages/<packageId>` and back to its list. Workshop detail routes
carry no Dataset segment because an entry ID is globally unique; the page
takes its package context from the entry. The Wiki's navigation offers the
Workshop gallery beside the game versions. No Wiki route may begin with `/workshop`:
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

Start one generation run per package release that has character/Worldbook
entries to write: after new Workshop releases, after a yank or restore changes
an eligible source, and through an operator's bulk/backfill action. Automatic
runs normally target the package's highest available release by SemVer. For
yank recovery, use the highest available release that contains the affected
entry, subject to the visibility rule below. Task completion time does not
order sources. Read the immutable release snapshot; exclude drafts, Regex and
script execution. One entry produces one Wiki document in the first version.

1. Fix the source release. When an automatic update changes only the images of
   a listed Agent document, carry its writing and provenance forward, select
   the new images under the automatic selection rule and request publication.
2. For entries that still need writing, prepare the lane's `WikiSummaryAgent`
   with the configured model and Wiki SDK revision, then use
   the shared conversation runner and `ThinkWorkflow`'s `step.prompt()` for its
   reading, searching, comparison, drafting and structured answer.
3. Apply the final application-owned output gate. Resolve accepted evidence
   references and attach identity, the exact released entry text as the body, and managed images.
4. For automatic generation, select the result in one SQL transaction under
   the automatic rule below and start publication. For explicit regeneration,
   retain the checked result on the run for editorial review.

Workflow parameters carry references and configuration; results carry the
accepted answers. PostgreSQL stores the final editorial document. Think holds
the temporary conversation and workspace state, which can contain source
excerpts, and it is released through Script Review's settlement-then-release
lifecycle.

Runs start only for a package the `workshop-wiki-generation` flag admits,
evaluated with its `packageId` in the environment's Workshop Flagship app and
off when the binding or the evaluation fails. The flag began as the rollout
control and stays as the permanent per-package admission: model spend and
writing quality are per package, a provider or SDK regression must be
stoppable for one package or all of them without a deployment, and
publication, editing and the routes do not depend on it. Runs already started
finish. It sits beside `workshop-script-review` and `workshop-wiki-browsing`,
which control their own capabilities the same way.

### Allocation

A run does not start an Agent or a sandbox per entry: a package can hold
hundreds of entries and dozens of characters. A run's entries are split, in
release order, into as few groups as hold them at no more than 64 entries
(m = 64), of sizes that differ by one at most, and at most four
Agents (n = 4) work on one run at a time. A release of up to 64 entries stays
with one Agent in one conversation. Each Agent is one `Think`
instance with one conversation and one sandbox checkout of the SDK; it takes
the next group, writes it, and takes another until none is left. A package
has one run for its highest available release. A yank fallback that writes
from an older release is a run of its own with its own Agents, because an
Agent is prepared with one release's source; such a run holds only the
entries that fall back. Packages run independently of each other, under the
existing provider rate limits and retry policy, except that at most four lanes
across all runs write at a time ([spend bounds](#spend-bounds)).

Acceptance stays per entry. An Agent answers a group as a list of structured
entries; the gate accepts or refuses each one, and each accepted entry is
selected for automatic publication or recorded as a proposal. One refused or
failed entry does not hold back the others in its group, a failed group does
not roll back another, and Workshop release success remains independent. A
later run writes the entries that have no head from that release.
Regenerating one entry, and the yank fallback of one entry, are a run with one
group of one.
See [Think Workflows](https://developers.cloudflare.com/agents/harnesses/think/workflows/).

### Run record

The lane Workflows stay a run's executor; PostgreSQL keeps its record so
administrators can follow and retry runs. `workshop_wiki_generation_runs`
holds one row per run that starts a lane: package and release, trigger (an
operator, or the Registry request whose event started an automatic run),
actor, the run it retries, scope (the whole release or named entries),
whether it rewrites, model, SDK commit, lane count, the number of entries it
writes and its written, skipped and failed counters, status and times.
`workshop_wiki_generation_run_entries` holds one outcome per entry it
considered: `skipped` with the automatic rule's reason for an entry the plan
kept, otherwise `pending` until its lane settles it as `selected` (with the
revision), `proposed` (with the checked Wiki document), `superseded` (with the rule's reason), `refused` (with the gate's
problems) or `failed` (with the reason).

The start records the run and its entries before the first lane starts, and a
lane that does not start fails its entries. Each lane settles a group's
entries in a step as soon as the group ends, and a lane that cannot run or
stops fails what it left pending. Settling locks the run row first, updates
only pending entries, adds what it settled to the counters and finishes the
run once nothing is pending: `succeeded` without failures, `failed` when
nothing was written, else `partial`. A replayed step changes nothing it
settled. Own-row guards keep run identities immutable, counters monotonic
and outcomes single-settlement during ordinary execution. Maintainers can
prune finished runs and their outcomes through the database CLI. If a lane
ends before settling, scheduled reconciliation recovers its committed selections,
settles the remaining entries and releases its Agent. A failed usage read or
Agent release emits a lane-correlated warning. Settled results and the original
generation error survive either failure.

### WikiSummaryAgent responsibilities

`WikiSummaryAgent` owns the model-driven reading and writing task for one group
of entries: for each entry, understand its source, retrieve relevant context, compare builtin conventions,
write a useful summary and correct an invalid answer. It produces title,
aliases/keywords, summary, character facets/extras or Lore category,
and references to evidence it actually read. It preserves authored language and
distinguishes source facts from inherited background.
The Workflow supplies the body from the immutable Workshop release; the Wiki and
the matching Workshop embed both render that body.

The Workflow fixes inputs and runtime budgets, owns retries and calls the existing
selection/publication operations. Tool executors and the final output gate belong
to the application. The Agent cannot select a head, change visibility, write KV,
edit source records or publish itself. A valid answer proceeds automatically
through the existing source-eligibility and human-edit protection rules.

The Agent is a dedicated `Think` instance with a Wiki-specific tool/context
contract. It uses the existing attempt-scoped Durable Object lifecycle, one
attempt being one group; the
publication Workflow remains the existing sole writer, with no publisher DO.

### Reuse Script Review mechanisms

Both Agents run on one implementation. Each mechanism below was extracted
when its Wiki consumer was wired, and Script Review moved to it in the same
change with its behavior kept.

| Mechanism | Shared implementation | Shared behavior and task-specific input |
| --- | --- | --- |
| Agent/Workflow execution | [Attempt Agent](../../packages/agent-runtime/src/attempt-agent.ts), extended by the [Script Review Agent](../../packages/script-review/src/agent/agent.ts) and the [WikiSummaryAgent](../../packages/wiki-authoring/src/agent/summary-agent.ts), whose Workshop classes ([Script Review](../../apps/workshop/src/platform/providers/cloudflare/script-review-agent.ts), [Wiki](../../apps/workshop/src/platform/providers/cloudflare/wiki-summary-agent.ts)) supply bindings, model access, telemetry name and failure reporting | Attempt identity, `runWorkflow`, turn hooks, structured `step.prompt()`, recovery and delayed cleanup; each task supplies its preparation and tools |
| Answer correction and turn restart | [`runAgentConversation`](../../packages/agent-runtime/src/conversation.ts) | One runner owns issue feedback, round names/idempotency, correction allowance and the restart of a turn Think could not continue; each task supplies its answer schema and gate |
| Providers and streaming | [Agent model adapter](../../packages/agent-runtime/src/model.ts) | Provider/access selection, credential lookup, effort, request policy, stream-delta batching, Anthropic prompt-cache breakpoints and the attempt's [usage record](../../packages/agent-runtime/src/usage.ts); each task names its key secrets, gateways and telemetry identity |
| Settings | [Settings policy](../../packages/agent-runtime/src/settings.ts) and [settings object](../../apps/workshop/src/platform/providers/cloudflare/agent-settings-object.ts) | Row shapes, parsing, storage and snapshotting; each task has its own object, limits, model and `sdk_revision` |
| SDK publication and loading | [SDK definition](../../packages/agent-runtime/src/sdk.ts), [publication](../../packages/agent-runtime/src/sdk-publication.ts), [Wrangler publisher](../../apps/workshop/tooling/agent-sdk/wrangler-publication.ts) and [loader](../../packages/agent-runtime/src/published-sdk.ts) | Commit export, trusted-file delivery, manifest-last upload and compatibility checks; each task supplies its repository, object prefix and descriptor |
| Workspace and reference files | [Workspace](../../packages/agent-runtime/src/workspace.ts) and [sandbox](../../packages/agent-runtime/src/sandbox.ts) contracts, run by the [sandbox adapter](../../apps/workshop/src/platform/providers/cloudflare/agent-sandbox.ts) | Wiki renews its checkout for the 120-minute maximum at each turn, restoring the pinned SDK if it stopped. Outbound events use `wiki.sandbox_outbound` with `laneId` set to `<runId>-<lane>`. |

Wiki and Script Review select their model and SDK revision independently, and
each has its own SDK repository, object prefix and tool/output contract. The
shared pieces move to a new package, `@daoyuan/agent-runtime`, which
`@daoyuan/script-review` and `@daoyuan/wiki-authoring` both consume; the
Cloudflare bindings stay in Workshop. Script
Review keeps JS-X-Ray, webcrack, risk classification and report settlement;
Wiki keeps source retrieval, writing validation and editorial selection. The
reference tree stays in the existing sandbox checkout, behind the Wiki document reader.

### Tools and context reading

The initial context contains the group's `releaseId + entryId` references,
package metadata, the SDK instructions, the output contract and the builtin
reference directory's index. The Agent searches and reads files as needed; the
reference corpus is not placed in its prompt.

| Tool | Responsibility |
| --- | --- |
| `read` | Read the supplied document path. Follow a non-null `nextOffset` with the same path and that byte offset, including inside a very long line. |
| `ls`, `find`, `grep` | List workspace directories, find files by glob and search release entries or trusted guides by regex. |
| `run_command` | Run Bash in the SDK sandbox, including `rg -n -C 2` on reference files under `/workspace/sdk`. |
| `search_source_entries` | Find entries of the pinned release by title, keys and text. Results include the entry ID, path and excerpts. |
| `search_sdk` | Search a directory of the pinned SDK, including builtin references. Open a returned path with `read`. |
| `check_summary` | Run the same application-owned schema and evidence checks as final acceptance and return actionable problems to the Agent |

Search results locate evidence. The Agent reads the complete primary entry, then
opens related entries and references as needed. A writing turn receives only the
paths and pages it requests. The runtime reads source and trusted files from its
workspace and SDK files from the pinned checkout.

### Referencing builtin data

Builtin content ships in the Wiki SDK's `references/builtin/` directory, one
file per entry. Search results and version indexes supply full document paths.
The reference version is fixed for the run.

```text
references/builtin/
  INDEX.md
  v54/characters/42.md
  v54/lore/0.md
  v55/characters/42.md
  ...
```

A file's path names its game version, kind and entry ID. The file holds the
entry's title, aliases/keywords, full text, summary and facets or category.
`INDEX.md` lists the versions and how the files are organized. The monorepo's
operator CLI writes the tree from the generated catalog into an SDK checkout
(`daoyuan wiki export-references --out <sdk checkout>`), beside the command
that publishes builtin Datasets; the result is committed to the SDK
repository, and updating it is a new SDK commit. The SDK records nothing about
the monorepo: the coupling runs one way, from Workshop's settings to an SDK
revision.

The reference tree is part of the SDK archive and is unpacked into
`/workspace/sdk` by the existing sandbox flow, not copied into the Durable
Object file store.

Builtin reference serves two purposes:

- **Writing and classification:** consult real builtin articles, term summaries,
  categories and facet values to match the Wiki's structure and terminology.
- **Relevant background:** read the person, faction, realm, location or rule the
  Workshop entry refers to or explicitly modifies. Carry supported inherited
  facts with source attribution; Workshop's explicit additions and overrides
  remain authoritative for the target entry.

The Agent uses the bundled version that the release's compatibility metadata
names. Content that stands on its own may have no applicable builtin
background. Equal names do not establish identity, and a style example is not
factual evidence for the target entry.

A builtin citation is an entry reference: `v54/characters/42.md` is cited as
`{ datasetId: "builtin:v54", id: "wiki:42" }` in the document's `sources`. A
related Workshop entry of the same release is cited the same way. The SDK
revision in Workshop's Agent settings fixes which files a run reads.

### Execution loop and output gate

1. After deterministic updates settle, load the trusted instructions and unpack
   the SDK from the settings snapshot for the entries that need a turn.
2. Give the Agent its group. Let it read each entry's Workshop source and
   search/read SDK reference files, collect evidence and draft the structured
   answer through the existing Think tool loop and `step.prompt()`. For a large
   source, synthesize section notes into one complete answer.
3. The Agent can call `check_summary` while drafting, on any of the documents
   it is writing, so it checks each document once rather than its whole draft
   again. Every final answer passes the same gate again.
4. Supply the Wiki gate to the shared `runAgentConversation`, which returns
   problems to the same conversation under the Wiki's correction allowance of
   three returns, while the group's cumulative step budget lasts
   ([spend bounds](#spend-bounds)). The gate selects each passing entry at once and keeps it;
   a correction asks for only the entries still missing or refused, with their
   problems, and the draft check narrows to them. When the allowance ends, a
   refused entry stays `refused` with its problems and an entry never answered
   fails as `unanswered`, without selecting partial output. A turn that
   reaches its step limit must answer with what it has, which the next
   correction completes. When the group's step or token budget is spent
   before its answer passes, no further round is sent: what the gate selected
   stays, and the group's other entries fail as `budget_exhausted`.
5. Return accepted output to the Workflow for composition and SQL selection,
   then release the Agent, workspace and sandbox through the shared cleanup.
   Retrying publication never reruns the Agent.

The gate checks the character/Lore output schema, text limits and facet/extra
rules, the target entry and kind, and that each citation names an entry of the
fixed Workshop release or a file in the SDK's reference tree. The application
supplies source metadata and prepares images; model text cannot introduce an
image URL or an identity. Selection still rechecks release availability and
the conditional-head rule after generation finishes.

These checks establish shape and traceability, not the truth of every sentence.
Faithfulness and writing quality are evaluated with real examples: the
backfill command runs the SDK's fixture packages on Preview, and the results
are judged against the SDK's written bar. Editorial
history keeps the generated document, its source references and the model
identity; tool reads stay in SDK-managed execution state under the shared
[execution-state and trace lifecycle](../compose/spec/workshop-script-security-review.md#storage-observability-and-cleanup).

### Spend bounds

The application bounds what a run's Agents request, whichever provider
transport the settings choose:

| Bound | Where it holds | When it is reached |
| --- | --- | --- |
| Turn | The [attempt Agent](../../packages/agent-runtime/src/attempt-agent.ts)'s turn hooks: the settings' steps per turn and the last fifth of the prompt's wait | The step must answer with what the turn finished |
| Group conversation | Every round of one group's conversation, its corrections, its restart and Think's continuations of a lost reply included, draws on twice the settings' steps per turn (`AGENT_CONVERSATION_TURN_BUDGETS`) and on 24 million input and output tokens, opened by `beginGroup`. Steps count every request a step starts, in `beforeStep`, so a request whose reply is lost counts; tokens count what the provider reported for each finished request, cached input included. A turn gets at most the steps that are left, and a step after which a request as large as the attempt's largest so far would not fit must answer; the hooks read the count at every step, so a continuation numbered from its own first step answers too. Before another round, `runAgentConversation` reads the count in a `budget before round <n>` step | No round is sent. The gate's selections stay, the group's other entries fail as `budget_exhausted`, and the lane goes on to its next group under a new budget |
| Run fan-out | At most four lanes per run ([allocation](#allocation)) | — |
| Writing lanes | At most four lanes across all runs write at a time (`WIKI_GENERATION_MAX_WRITING_LANES`) | A lane waits before it prepares its Agent, for a day at most |

The first turn and one restart each get a full turn's steps; corrections draw
on what those leave. Measured groups of twelve entries took 6 to 19 requests,
so the default 400 steps per turn leaves a 64-entry group's conversation 800.
The one completed Production lane on record wrote 38 entries in 12 requests
and 841,146 tokens, so a 64-entry group at that rate needs about 1.4 million;
24 million leaves about seventeen times that, where 800 steps of
200,000-token requests would allow 160 million. A budget record the Agent
cannot decode counts as spent: its turn gets one step, which must answer, the
runner sends no further round and the lane reports a `conversation_budget`
warning. Only a group begun before budgets existed, which has no record,
keeps only its per-turn budgets.

Tokens are counted only as providers report them. A request whose reply is
lost mid-stream or whose turn is aborted reaches no step end, and an
OpenAI-compatible relay that omits streamed usage reports none; such requests
add no tokens, and only the step budget holds them. No monetary ceiling is
enforced: the application holds no prices for the models a settings row may
name.

A lane asks for admission in its `prepare agent` step, after the settings,
credential and SDK checks and before its sandbox starts. It may write when it
is among the four oldest lanes, across all runs, that still hold pending
entries, ordered by their run's start time, then run and lane
(`admitWikiGenerationLaneWriting`). Recording a run takes one database lock
before the package lock and holds it until its transaction commits, and the
run guard stamps the start time from the insert statement, after the lock,
overriding the column's `now()` default; so start order follows commit order
and a newly recorded run sorts after every lane already in the order: at most
four admitted lanes hold pending entries at once. A lane leaves the order when
its last entry settles, through its own groups or
`failPendingWikiGenerationLane`, so no place is released by hand; a lane whose
Workflow stopped keeps its place until reconciliation settles it. A lane in
the order that is still preparing images also holds its place. A lane that may
not write yet records `queued` with the time, sleeps two minutes
(`wait to write <n>`) and asks only for admission again (`admit to write <n>`);
once admitted it checks its dependencies and prepares in
`prepare agent after admission`. After a day of waiting it fails its entries
as `admission_timeout`, and a rerun writes them. A sleeping instance holds no
Workflow concurrency, and its sleep does not count toward the instance's step
limit. A lane that recorded `prepare agent` before admission existed replays it
without asking; such lanes are the oldest, so they still count against the
bound for newer ones. The run record has no lane status, so a waiting lane
shows as its run still running with pending entries, and its Workflow as
waiting in `wait to write` steps.

The generation Workflow binding has no `concurrency.limit`, because it would
not bound Agent turns. Cloudflare queues instances above a Workflow's limit
instead of rejecting them, and starts them as running instances finish or
enter `waiting` ([concurrency limits](https://developers.cloudflare.com/workflows/build/concurrency-limits/#per-workflow-concurrency-limits));
an instance in `waiting` does not count toward the limit
([limits](https://developers.cloudflare.com/workflows/reference/limits/)).
`step.prompt()` submits the turn to the Agent and then waits for its completion
event with `step.waitForEvent`, so a lane would give up its slot exactly while
its Agent's turn runs and bills. Publication keeps its sole-writer limit.

Direct-provider access (`openai-compatible`, `openai-responses` and
`anthropic`) bypasses AI Gateway, with its logs, rate limits and spend limits.
The bounds above hold for it unchanged: the turn hooks and usage record wrap
every transport, and admission comes before any model request. Gateway spend
limits, which Cloudflare estimates and applies eventually consistently, and
any provider-side ceilings stay outside the application. Usage counts the
model steps and tokens providers report, not a bill.

Each lane's Agent usage is reported once in a `wiki.generation_lane` record:
by the lane when it completes, by the lane as `status: "interrupted"` when it
stops on an error, after failing its pending entries, and by reconciliation as
`status: "reconciled"` when it settles a lane whose Workflow ended without
reporting, as after termination or running out of memory. The Agent answers
its usage only to the first reporter that asks (`claimUsageReport`), so a
reconciled lane its Workflow already reported, or whose Agent it already
released, logs nothing more. A failed usage read reports `usage: null` and a
warning.

Rolling back to a Worker that predates these bounds ignores the budget
records, so its turns keep only their per-turn budgets. A lane that recorded a
`queued` admission replays it on the older Worker, which reads it as a
prepared Agent and fails at its first group: the lane fails its pending
entries as `interrupted`, and its Workflow errors. After the rollback, retry
the affected runs' failures from the run list. The older Worker shows the
`budget_exhausted` and `admission_timeout` reasons as their codes.

### Independently published Wiki SDK

The Wiki SDK is a separate repository, released independently from the
monorepo. It owns `AGENTS.md`, character/Lore templates, taxonomy and facet
guidance, the builtin reference files, worked examples and evaluation
fixtures. The application owns source tools, output schemas, the gate and
selection/publication policy. A rule, template or reference update is
published and selected without deploying Workshop.

Publication uses the shared implementation of the
[Review SDK publication flow](../decisions/2026-10-30-script-review-sdk.md),
parameterized for the Wiki repository, prefix and contract: a commit goes to
an immutable prefix in the private object store, manifest last, and the
existing loader seeds the workspace.

An operator selects a published SDK revision in the Agent settings, as for
Script Review, under Wiki's own settings identity. A run uses the revision
selected when it starts. A missing or incompatible publication fails
preparation.

## Revisions, editing and provenance

Use the existing database for content, selections and history. The tables
carry the `workshop_` prefix because Workshop's catalog verification, ownership
and grants cover only objects under it:

| Record | Required information |
| --- | --- |
| `workshop_wiki_builtin_datasets` | Builtin Dataset identity and selected immutable manifest reference |
| `workshop_wiki_entries` | Workshop entry identity and selected editorial revision |
| `workshop_wiki_entry_revisions` | Operation/revision identity, entry, parent revision, source release, document, content authorship, actor, visibility (`listed` or `hidden`), the reason an editor gave for hiding, creation time, and when and by whom an Agent revision was reviewed |

The revision row holds its document, as release authoring snapshots already hold
theirs. Content authorship records Agent model/SDK commit identity (the SDK commit
uses the writing-rule revision field) or the human editor; the actor records who
performed this operation, including automatic
versus explicit generation. A visibility-only operation preserves content
authorship and records its human actor. Editorial revision IDs identify
operations; different revisions may hold identical documents. The selected
references are publication inputs; KV's current catalog is the public read
version. Builtin references let a later publication reconstruct the complete
catalog without reading KV.

The database maintenance CLI can prune named historical revisions. It
keeps the selected head, old edition selection and yank fallback inputs
intact. A retained run preserves its outcome when its result's revision
link is cleared. A proposal whose approval revision was pruned remains
applied.

Use ordinary keys, necessary foreign keys/uniqueness and one conditional head
update. Validate document JSON at its Zod boundary. Do not duplicate snapshot
hashes, package metadata, source bodies, task counters or JSON format checks
across SQL columns.

| Action | Result |
| --- | --- |
| First generation | Select the successful revision as `listed` and publish if source-eligible |
| New source release, current content is `listed` and Agent-authored | Automatically generate and publish the update |
| New source release keeps the entry's content, current content is `listed` and Agent-authored | Keep the revision; plan no generation |
| Human save | Select a new human revision; preserve source references and visibility |
| New source release, current content is human-authored | Keep the correction and show that the source has advanced |
| Selected source release yanked, current content is `listed` and Agent-authored | Apply the yank fallback in the visibility rule below |
| Explicit regeneration | Prepare a proposal from the run's released source, including for a human-authored head |
| Accept generated summary | Select an editorial revision against the head reviewed by the editor, preserving the rest of an existing document and its visibility |
| Restore historical content | Select a new human revision with that content and its original sources; preserve current visibility |
| Unpublish / republish | Select a revision with `hidden` / `listed` visibility; preserve content authorship and record the actor |

Human saves, restoration, visibility changes and acceptance of a generated summary require
their original base to match; otherwise report conflict in the response and
retain the caller's input for a deliberate retry. Each operation locks the
entry's head row, so the replay check, the base check and the head update see
one head. A first human revision of an entry is written against the highest
available release that holds it, listed, with that release's prepared images;
later saves keep the head's identity, images, sources and visibility and
replace only the text.

Automatic selection is one predicate inside the conditional head update. The
result's source release must still be available, and the head must be empty, or
`listed` and Agent-authored with a source release that is no longer available,
or older than the result's and holding a different content of the entry. It
needs no base revision and no history walk. R3 therefore follows R2 in either
completion order, and a result from R2 replaces R3 once R3 is yanked. A human
correction or a hidden entry is left alone, an equal or newer available source
makes the result superseded, and so does an older available source with the
same entry content (`unchanged_source`). A superseded result is discarded.
Successful selection records the replaced head as parent in the same transaction.

Entry content is compared by `workshop_package_release_entries.content_hash`,
the SHA-256 of the canonical released entry file, which package metadata and
the README do not enter. One SQL predicate,
[`wikiEntryContentEquals`](../../packages/wiki-authoring/src/server/release-source.ts),
compares an entry in two releases with two primary-key lookups, for
planning, selection, the Outdated queue and the Workshop embed. A release that
leaves an entry's content unchanged therefore plans no Agent work for it: the
head keeps its revision, its original source citation and its review state,
and stays out of the Outdated queue and on the release page's embed. The head
is compared, not the previous release, so a release that keeps the content of
an intervening release whose generation failed still regenerates the entry.
Explicit regeneration ignores `unchanged_source` and keeps its own rules.

Selection also rechecks the entry's current generation source, the release
planning would write from now with the same highest-available and yank
fallback rule, after it locks the head. A result whose entry content differs
from that release's is superseded as `changed_source`: with R1 = A selected,
R2 = B generating and R3 = A released, R3 keeps the R1 page and the late R2
result is discarded. Planning reads one snapshot after the release commits,
then confirms each head it keeps as unchanged under `FOR SHARE` at READ
COMMITTED, and reads again if one moved. A selection holds its head
`FOR UPDATE` from before it reads the release list until it commits, so
either the confirmation waits for it and plans the moved entry, or the
selection locks afterwards, sees R3 and is superseded.

An operator's explicit regeneration prepares a proposal for each eligible
entry, including an equal-source Agent head or a human head. The proposal
does not change the current revision. The console and CLI give each applied
command an operation ID. The admission transaction records its original
result with the runs it creates, including every work selected by a bulk
filter. If the reply is lost, the same operator can replay the command to
recover that result or resume outstanding lane starts. A new action gets a
new ID. Generation runs show the proposed and
current summaries together. Accepting a proposal uses the same base check as
an editor save. The new editorial revision keeps an existing document's
body, other fields and visibility, and pins the approved result to the run.

Marking an Agent revision reviewed records when and by whom on that revision.
It is the one change a revision accepts after its insert, it is made once,
and it changes nothing on the Wiki. Every later revision starts unreviewed.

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
| Entry absent from the highest available release | Remove it from the current Dataset and public detail/Markdown routes, except for the yank fallback below |
| Selected source release yanked | Remove the entry until an eligible fallback is selected. Apply the fallback rule below to Agent-authored content; keep a human correction removed and show its editor that the source is unavailable |
| Package withdrawn, or no available release contains the entry | Remove affected content |
| Editor unpublishes | Remove it and keep the `hidden` selection across later source releases |
| Source eligibility restored or editor republishes | Include it only when source eligibility and selected `listed` visibility both hold |

An entry can be public only when its head is `listed`, the package is not
withdrawn and the head's source release is available. In addition, the highest
available release must contain the entry unless the yank fallback applies.
A prior listed Agent revision from a still-yanked source permits fallback past
an omission if the highest available release is older than the yanked source
by SemVer and was already published when the source was yanked. Generate from
the highest available release that contains the entry and make the entry public
once that revision is selected. For example, if R4 contained X and is yanked,
R3 omits X, and R2 contains X, generate X from R2. If the highest available
release supersedes the yanked source or was published after the yank, its
omission removes X under the normal rule. Generation planning, publication
and the editor's public status decide through one function,
[`wikiEntryPublic`](../../packages/wiki-authoring/src/server/release-source.ts),
and its membership rule `wikiEntryMember`.

A public entry's editions are derived in the same read. For each available
release older than the head's source release, the edition is the last revision
written from that release, when that revision is `listed`. A yanked release
has no edition, a release whose last revision is `hidden` has none, and a
release newer than the head's source has none: a head that trails a release
is an editor's choice of the older text. An edition whose stored document
cannot be projected is left out, where an unprojectable head fails the
publication. Editions enter the selection fingerprint, so a new or withdrawn
edition is a new publication, and retention keeps the documents a retained
manifest lists as editions.

Restoring the yanked release regenerates from it like any new highest release.
A human correction whose source is yanked is never replaced automatically;
its editor restores an earlier revision or regenerates explicitly.

Start Wiki work after a committed release publication, yank/restore, or
package withdrawal/restoration. Plan generation for entries of the highest
available release that the automatic rule could select and for eligible yank
fallbacks. Start one publication run as well. Removal needs no generation
because eligibility is derived at projection.
Operator backfill repairs both membership and summaries. Search, lists, details,
Modal and Markdown follow the same membership. The page refresh after each
publication purges what a removal changes, and the removed bytes leave KV under
the retention rule.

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
- `@daoyuan/wiki-authoring`: Wiki Agent behavior, source tool executors,
  SDK reference/citation resolution, output gate, generation, revision operations,
  projection and their focused tests. It consumes the shared Agent/SDK mechanisms with Script Review;
  it does not own another provider, conversation runner or SDK publisher.
- Independent Wiki SDK repository: versioned writing rules, templates, builtin
  reference files, examples and evaluation fixtures; released by commit.
- `@daoyuan/database`: schema/migrations; `@daoyuan/assets`: shared image work;
  `@daoyuan/search`: index construction and query behavior.
- Workshop binds authoring UI, both Wiki Workflows, the attempt-scoped
  `WikiSummaryAgent`, KV and shared provider/SDK/settings adapters. Wiki binds
  KV for reading, hosts the catalog pointer and owns its public routes and their
  refresh. Workshop's one runtime call to Wiki is the pointer binding; there are
  no cross-App source imports and no new standalone deployment units.

Builtin CLI publishing uses the same publication Workflow. Builds/deployments do
not publish datasets, migrate databases or release Scripts implicitly.

The work was delivered in three stages: (1) versioned KV Dataset
production/reading with the catalog pointer and page refresh, (2) shared
complete images and identity/browser migration, (3) parallel generation,
automatic selection and editor/history integration. Stage 1 included the
publication Workflow, the KV namespaces and `workshop_wiki_builtin_datasets`
in Workshop, because the projector is the sole pointer writer from the start.
Existing builtin content was published in the new contract before readers
switched; search, Modal and other resource discovery moved together, and the
Wiki's compiled catalog loaders, their generated inputs and the temporary
source switch were removed once Production had served from KV, with no
dual-source fallback. Cloudflare is the only deployment target: the
KV reader gets no Vercel counterpart and Wiki's Vercel provider is not
preserved.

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
3. Real verification covers the page refresh after an advance (a changed entry's
   page goes `HIT -> MISS -> HIT` while a page of another package keeps its
   `HIT`), uncached retryable failure on missing referenced values and existing
   ISR behavior. No fixed KV propagation SLA is inferred from local tests or a
   single location.
4. Both sources render identical image contracts with original themes and
   correct dimensions/LQIP/OG, including old Workshop images prepared when used.
5. Same-name entries and cross-Dataset numeric reuse (including ID 241) remain
   distinct, including at the applause boundary. Workshop list and detail routes
   resolve without colliding with `/{version}` or `/workshop*`. The Workshop
   gallery lists every public Workshop character across packages and filters
   them by the shared facets and by package; no per-package list exists. Character favorites retain
   cross-version meaning; legacy applause IDs, clients and counts work unchanged.
6. Real character/Lore samples summarize usefully, publish automatically, isolate
   partial failures and retain exact provenance after source updates/withdrawal.
   Human edits and restoration preserve lineage. Removal, withdrawal and explicit
   unpublishing update every public projection after convergence. A yank
   replaces Agent-authored content with a revision from the highest available
   release that contains the entry when the yank fallback applies. A human
   correction stays removed, and a result whose source is unavailable is never
   selected. Hiding or republishing alone does not turn Agent content into a
   human correction;
   protected source/history reads remain available to editors. The Agent
   reads bundled builtin files through the SDK tools, respects explicit
   Workshop overrides and cites what it used. An invalid answer can be
   corrected within the same conversation; an exhausted run selects nothing.
   An SDK-only release changes new runs without a Workshop deployment. Script
   Review and Wiki use the same runtime and publication mechanisms, and Script
   Review behaves as before.
7. Human saves and visibility changes work when the model provider is unavailable
   and report conflicts in their response. A failed selection leaves permanent
   history unchanged; publication never requires another model call.
8. An emptied KV namespace is rebuilt from PostgreSQL and Git: the builtin CLI
   uploads its resources again and one publication projects the rest. Keys the
   current catalog does not reach are removed after the retention window, and
   an unpublished entry's keys at once by a takedown, which leaves every other
   retained catalog readable.

Use focused behavioral tests for these boundaries and a small real-content
evaluation for writing quality.

## Acceptance evidence

Focused tests hold each criterion's boundaries. This section records what only
a deployed environment shows. Times are UTC, and every Preview observation is
from one client location, so none of them states a KV propagation time.
Production was read back on 2026-12-08 without writing anything: Workflow
versions and instance counts from the Workflows API, seven days of Workers Logs
records, and public requests from one location. The detailed Preview logs of
2026-11-10 and 2026-11-11 are in the removed delivery roadmap:
`git show 2b34778f2:docs/todos/wiki-datasets-delivery-roadmap.md`.

| AC | Preview | Production |
| --- | --- | --- |
| 1 | Before the switch to `kv`, 7,686 recorded responses of every route and resource for v49-v55 equalled their `kv` answers (byte for byte for Markdown, sitemaps, APIs, Modal and search; Flight rows and tags for pages). A builtin correction appeared about 30 seconds after its 3-second run without a deployment; a hand-written Workshop correction in 241 to 275 seconds, inside the 360-second bound. Sitemaps follow within their one-hour CDN cache | Builtin version pages, Lore, Markdown and both Workshop lists answer 200 from KV. 130 publish runs in seven days: 120 found the catalog current, 10 published, among them a Registry source event with `lagMs` 110,757 |
| 2 | `concurrency.limit: 1` read back after each of two deployments. Six saves in three seconds plus a restore started seven runs; two projected, five stopped at the fingerprint check, and no two steps overlapped | All 11 versions of `daoyuan-workshop-wiki-publication` deployed from 2026-11-17 to 2026-12-05 report `concurrency.limit: 1`; 231 instances complete, none errored. R2/R3 order and bursts not observed here; tests hold them |
| 3 | A deleted, never-read entry document answered an uncached 503 with `Retry-After: 60` until `wiki publish --apply` restored the one key; a pointer change converged within the 60-second pointer cache plus 300 seconds (since replaced by the pointer object and page refresh) | No `wiki_dataset_unavailable` record in the seven days to 2026-12-08. On 2026-11-18 two landing requests answered 503 after 15.2 and 23.2 seconds when the pointer object's RPC failed with `Network connection lost`; catalog bytes were intact ([#551](https://github.com/1zumIQ/abyss-of-the-dao/issues/551)). The pointer read now retries a runtime-retryable failure once, and the record carries `elapsedMs`. `HIT -> MISS -> HIT` after an advance not observed here |
| 4 | `wiki images` derived OG images for the two October releases that predated the OG profile (512 px wide, uncropped, immutable caching); reruns derived none | Not observed |
| 5 | Lore 241 answers under `v51` only and character 241 (魏喑) under `v52` only; v1 favorites migrate to `["wiki:241","wiki:2"]`; the legacy registry and rankings answer their shipped Envelopes. Workshop list and detail routes answer without colliding with versions; unknown entries and packages answer 404 | `/v52/characters/魏喑` 200 and the same path under `v51` 404; `/characters/workshop`, `/lore/workshop` and `/applause-character-registry.json` 200; an unknown package 404 |
| 6 | Hide, republish and restore kept human authorship and lineage; a withdrawal, a yank and their restorations removed and returned every route within the bound plus one replacing request, with history kept | 29 generation Workflow instances complete, none errored; 20 lanes completed in seven days. Writing quality, yank fallback and takedown not observed here |
| 7 | Saves with the same operation ID answered the same revision; a stale base answered 409 and kept history; the editor kept typed text and offered the latest revision. No model call exists in the path | Not observed |
| 8 | An emptied namespace was rebuilt twice from `wiki publish --apply` and one run, to the same catalog revision and manifests | 120 `retain` runs in seven days; two deleted unreachable keys on real KV (435 on 2026-12-02, 45 on 2026-12-04), none left remaining. Rebuild and takedown not exercised |

Still to observe on Production, each a write that needs its own
authorization: a page refresh after an advance, a builtin correction without a
deployment, a burst of editor saves, a hand-written save and visibility change
while the provider is unavailable, a yank fallback, a takedown and its run
record, and an emptied-namespace rebuild. Costs measured on Preview: first
renders on `kv` used CPU p50 3.5 ms and p99 226 ms (assets: 2.2 ms and
142 ms); background regeneration p50 7.6 ms and p99 322 ms; the largest search
resource (4.0 MB) took 3.1 seconds on a first read.
