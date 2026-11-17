# Wiki Datasets delivery roadmap

> Status: In progress. M1 to M5 are complete on Preview, including M5's
> [Workshop gallery](#m5-editorial-store-and-manual-editing) slice. M6 is
> implemented and not yet deployed: it has no Preview evidence, and no SDK
> revision or model is selected. M7's signals, takedown and runbook are
> implemented and not deployed; its switch removal and Production
> re-verification wait for the releases. Nothing is released to Production.
> See [implemented so far](#implemented-so-far).
> Date: 2026-11-12.
> The [accepted design](../architecture/wiki-datasets-and-workshop-publishing.md)
> owns contracts and acceptance criteria (AC1-AC8). This document owns only the
> order of work, its gates and the evidence still missing. Delete it when the
> last milestone closes and its facts live with the owning specifications.

## Process

Every milestone follows the same loop. The rules come from the
[contribution guide](../../CONTRIBUTING.md) and the README's
[builds and validation](../../README.md#builds-and-validation) and
[contributions and releases](../../README.md#contributions-and-releases).

1. **Track.** One GitHub issue per milestone, titled `[Wiki] ...` or
   `[Workshop] ...` with the matching area labels. Task PRs target `dev-cf`, use
   Conventional Commits and carry `Refs #N`; the PR that completes a milestone
   carries `Fixes #N`.
2. **Read first.** Before a change to package, route or deployment boundaries,
   read [project structure](../architecture/project-structure.md) and the
   [monorepo decision](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md).
   Before a persisted or cross-process contract, read
   [schema evolution](../architecture/schema-evolution.md) and state the
   producer/storage/consumer lifecycle in the PR.
3. **Slice.** A PR is one behavior that can be released alone. It ships its
   focused behavioral tests and removes what it replaces. A temporary switch is
   named in the PR that adds it together with the PR that removes it.
4. **Verify.** Run the narrowest relevant checks first. A change that crosses
   workspace, build, runtime or deployment boundaries needs `pnpm check` and
   `pnpm build:cloudflare`; a change to route wiring, barrels or public entries
   also needs `pnpm validate:module-boundaries`. Pre-commit and pre-push hooks
   own the affected and full local gates. When the shared worktree slot is
   configured, repository-wide checks, builds, E2E and database tasks run
   through it.
5. **Preview.** Merging to `dev-cf` deploys the Preview Workers and nothing
   else. Database migrations, KV writes, Dataset publication and flag changes
   are explicit operator commands that plan by default and write only with
   `--apply` and authorization. Within the target the order is: migration,
   Workshop (writer), publication, Wiki (reader).
6. **Production.** A release PR from `dev-cf` to `main-cf`, merged only with
   explicit Production authorization, then the same operator order. Preview and
   Production are independent; a Production release reuses existing evidence and
   validates its own configuration and deployed result.
7. **Record.** The milestone's PRs update the owning runtime, schema, image,
   search and operations documents. Evidence that only a deployed target can
   give is listed under [open acceptance](#open-acceptance) until it exists.

A milestone is done when its code is on `dev-cf`, its exit criteria hold on
Preview with recorded evidence, the replaced code is gone and the owning
documents describe the new behavior.

New lineages start at v1 and count Production releases, not Preview iterations:
shapes may change freely on Preview and are folded into v1 before the first
Production release of that lineage.

## Milestones

Sizes are relative effort, not dates: S is a few PRs, L touches most routes or
introduces a subsystem.

| # | Milestone | Depends on | Size | Acceptance |
| --- | --- | --- | --- | --- |
| M0 | Contracts and platform spikes | - | S | - |
| M1 | Builtin Datasets published to KV | M0 | M | AC8, AC2 (sole writer) |
| M2 | Wiki reads Datasets from KV | M1 | L | AC1, AC3 |
| M3 | Identity and browser migration | M2 | M | AC5 |
| M4 | Shared complete images | M0 | M | AC4 |
| M5 | Editorial store and manual editing | M2, M4 | L | AC7, AC2 (bursts), part of AC6 |
| M6 | WikiSummaryAgent, independent SDK and automatic publication | M5 | XL | AC2 (R2/R3), AC6 |
| M7 | Hardening and cleanup | M6 | S | all re-verified on Production |

Issues: M0 #544, M1 #545, M2 #546, M3 #547, M4 #548, M5 #549, M6 #550,
M7 #551.

M3 and M4 run in parallel with each other; M4 can start beside M1. M5 comes
before M6 on purpose: a hand-written entry exercises selection, projection,
eligibility and the Workshop routes end to end without model cost or model
variance, and it is the path AC7 requires to work when the provider is down.
M5's Workshop gallery slice also comes before M6: generation multiplies the
number of Workshop entries, and without the gallery a reader can reach them
only one package at a time.

### M0 Contracts and platform spikes

Deliver:

- Dataset, catalog and entry schemas v1, the KV key layout, the
  `{ datasetId, id }` reference types and the OG profile in `@daoyuan/content`.
- Spike evidence from real Preview resources:
  - `concurrency.limit` declared in Wrangler survives a deploy and serializes
    instances;
  - a Workshop search index builds inside one Workflow step within CPU and
    memory limits, sized against the largest current index (about 4 MB);
  - Wiki reads a resource of that size from KV at acceptable latency;
  - regeneration volume at 300-second revalidation is acceptable for Response
    Store writes.

Exit: schemas reviewed; each spike has a recorded result or a design amendment.

### M1 Builtin Datasets published to KV

Deliver:

- `@daoyuan/data`: deterministic Dataset production for v49-v55 from the
  existing extraction, including search, term/link, Modal and the
  Fortune/Changelog read closure.
- `@daoyuan/database`: migration for `workshop_wiki_builtin_datasets`.
- Workshop: KV binding, `WikiPublicationWorkflow` (projection, selection
  fingerprint, `concurrency.limit: 1`) and the retention run.
- `daoyuan` CLI: a Wiki publication command that plans by default, uploads
  through KV's bulk API, selects conditionally and starts publication, plus a
  read-only status command.
- [Maintenance guide](../operations/maintenance.md): the publication step and
  the publish-then-deploy order for a new game version.

Exit: Preview KV holds all seven builtin Datasets and equals the generated
catalog entry for entry; a repeated publication is a no-op; an emptied Preview
namespace is rebuilt; the concurrency setting is read back after a deploy. No
reader uses KV yet, so this milestone is invisible to users.

### M2 Wiki reads Datasets from KV

Deliver:

- The Dataset reader in `@daoyuan/data` and the KV binding in Wiki.
- Gallery, Lore, details, Modal, search, Markdown, sitemap and embed routes read
  through it: revisions pinned per render, uncached 503 on missing bytes, finite
  revalidation, no process-lifetime Dataset cache.
- The "registered and published" rule for builtin versions.
- A per-environment source switch (deployment assets or KV) that exists for
  exactly one Production release, so Production can keep assets until its
  Datasets are published and can roll back by configuration. A follow-up PR
  removes the switch, the asset loaders, their generated inputs and the Vercel
  provider code that only those loaders served.

Exit: on Preview every route renders from KV with the same content as the
asset reader; the real KV/ISR checks of AC3 are recorded; a builtin correction
reaches Preview without a Wiki deployment. M1 and M2 ship to Production
together as the first release.

### M3 Identity and browser migration

Deliver: `{ datasetId, id }` in search hits, navigation, links and entity maps;
the character-only applause mapping; favorites migrated from names to permanent
IDs through a new storage codec version that still reads the shipped ones.

Exit: AC5, including the ID 241 case and unchanged legacy applause clients.

### M4 Shared complete images

Deliver: the OG profile executed by Workshop's `IMAGES` binding at the asset
owner; the enriched read projection; derivatives prepared on use for old
images; image delivery for derived resources; open `theme` values in Wiki's
portrait controls.

Exit: AC4 on real old and new Workshop images.

### M5 Editorial store and manual editing

Deliver:

- `@daoyuan/database`: migrations for `workshop_wiki_entries` and `workshop_wiki_entry_revisions`.
- `@daoyuan/wiki-authoring`: revision operations (save, restore, hide,
  republish) with base matching and operation IDs.
- Workshop: authorized editor endpoints and a minimal editor with history.
- Projection extended to Workshop Datasets: derived eligibility and
  membership.
- Wiki: Workshop detail routes and their Modal, Markdown, embed and sitemap
  entries, with source provenance.
- Workshop gallery (open): `/characters/workshop` lists every public Workshop
  character across packages with the builtin gallery's facet filters, a
  package filter, search and favorites; `/lore/workshop` lists every public
  Workshop Lore entry with category and package filters and search. The
  publication step derives the catalog-level character index, Lore index and
  search resources they read. The per-package pages
  (`/packages/<packageId>`, its Lore list and category pages), the
  per-Dataset search resources and `/api/v1/packages/search/*` are removed;
  Workshop's package page links to the gallery with its package preselected.
  See "Workshop gallery resources" and "IDs, routes and applause
  compatibility" in the design.

Order of the open slice:

1. Spike: build the catalog-level search index for several thousand
   summary-sized documents inside the publication step, and measure size,
   CPU time and memory. It decides the part size and whether parts are needed
   at all. Done: one scope admits about 800 summary-sized entries, so parts
   are needed beyond that and are not built yet.
2. Projection: the two indexes and the search resources, referenced by the
   catalog; the selection fingerprint covers their format so a deployment
   re-projects without a new selection.
3. Wiki: the two list routes, their Markdown and sitemap entries, the
   navigation entry beside the game versions, and the links from entry pages.
4. Removal: the per-package routes, their search route and session, the
   per-Dataset search build and its limits; `GET
   /workshop/api/registry/packages/<packageId>/wiki` stays and its link
   changes target.
5. Preview: one gallery over at least two packages, filters and package
   preselection in a browser, convergence within the freshness bound after a
   save, an unpublish and a withdrawal, and a rebuild from an emptied
   namespace.

The gallery slice also puts Workshop and builtin entries in one Modal shell
inside the Wiki (design, "One entry Modal"). Replacing Workshop's own entry
preview with the Wiki's embed follows in M6, when generation gives most
released entries a public document; until then too few entries have one for
the replacement to be seen.

Exit: a hand-written entry is selected, published and rendered on Preview
within the freshness bound; a conflicting save is rejected in its response;
withdrawal, absence and unpublishing remove it; a burst of selections is
published without one projection each; every public Workshop character is
listed and filterable in one gallery, and no per-package list remains. No
model call exists yet.

### M6 WikiSummaryAgent, independent SDK and automatic publication

Deliver the
[WikiSummaryAgent design](../architecture/wiki-datasets-and-workshop-publishing.md#wikisummaryagent-responsibilities):

- **Reuse:** extract the
  [Script Review mechanisms](../architecture/wiki-datasets-and-workshop-publishing.md#reuse-script-review-mechanisms)
  each Wiki consumer needs into `@daoyuan/agent-runtime` and move Script
  Review to the same implementation in that slice: the Think/ThinkWorkflow integration, `runAgentConversation`,
  the provider/stream adapter, settings mechanics, the SDK publisher/loader,
  tool admission and execution cleanup. Settings and contracts stay separate
  per task, and Script Review behaves as before.
- **Independent SDK:** create its repository with instructions, character/Lore
  templates, classification guidance, examples, evaluation fixtures and the
  builtin reference files under `references/builtin/`, written by a new
  `daoyuan wiki export-references` command that the game-version maintenance
  guide gains a step for. Publish it with the shared commit publication and
  select it through `sdk_revision` in the Agent settings. Rule or reference
  updates need no Workshop deployment.
- **Agent and tools:** implement `WikiSummaryAgent` on the existing `Think`
  runtime, driven through `ThinkWorkflow` and `step.prompt()`. Add source
  search/read and `check_summary`; the Agent reads the bundled builtin files
  with the existing SDK file tools and `run_command`. Documents gain the
  `entry` source kind for cited builtin and related Workshop entries.
- **Execution and selection:** implement the generation run per package
  release with the design's allocation: groups of at most 12 entries, at
  most 4 Agents per package, packages running independently of each other.
  An Agent answers a group as a list, the gate and the selection stay per
  entry, and correction goes through the shared conversation runner. A rerun
  writes only entries without a head from that release. Add the automatic
  selection predicate, the registry metadata consumer trigger (including a
  release that drops an entry), yank fallback to the highest available release
  containing the affected entry (including past an older release that omits
  it, by the rule in
  [Visibility and retained sources](../architecture/wiki-datasets-and-workshop-publishing.md#visibility-and-retained-sources)),
  and a backfill command.
- **Writing evaluation:** a small real-content set with a written quality
  bar: character and Lore summaries, inherited builtin background, Workshop
  overrides of it, same-name records, content with no builtin background and
  long entries. Facets are filled from supported facts in builtin spelling,
  unknown ones left absent, package-specific properties in extras.

Order, each slice merged and shown on Preview before the next:

1. Shared mechanisms in `@daoyuan/agent-runtime` with Script Review moved onto
   them and unchanged in behavior. This slice reaches Production on its own.
2. The SDK repository, the export command and a published, selected revision.
3. The Agent, its tools and the gate, run by the backfill command for one
   package; results are selected and published.
4. Automatic triggers, the selection predicate under concurrent releases and
   the yank fallback.
5. The evaluation set, then Workshop's embed replacement.

Roll out behind a Workshop access flag, default off: operator backfill for one
allowlisted package, then automatic triggers on Preview, then Production. An
SDK revision and a model are selected in each environment before its flag is
enabled.

Also in M6: Workshop's package and release pages open the Wiki's embed for an
entry that has a public Wiki document, and keep the raw preview for the rest
(design, "One entry Modal").

Exit: R2/R3 converge in either order; a yank falls back and a human correction
survives; partial failures are isolated; the evaluation set meets its bar. An
updated SDK is published and selected without deploying Workshop, and Script
Review still passes its checks on the shared mechanisms. Record tokens,
sandbox time and wall time per entry on Preview for one small and one large
package.

### M7 Hardening and cleanup

Deliver: publication-lag, Workflow-failure and 503-rate signals in the existing
observability; an operations runbook covering publication, rebuild, retention
and takedown; every temporary switch removed; owning specifications updated;
this roadmap deleted.

Order:

1. Signals, the takedown task and its command, and the
   [runbook](../operations/wiki-datasets.md). Done in code; shown on Preview
   with M6's deployment.
2. After release A has run on Production with `kv` selected: remove
   `DAOYUAN_WIKI_DATASET_SOURCE`, the asset loaders, their generated inputs
   and the Vercel provider code only they served. It cannot come earlier: a
   Wiki without the switch answers 503 on every catalog route until its
   namespace is bound and published, and a merge to `main-cf` deploys Wiki and
   Workshop together.
3. After release D: decide whether `workshop-wiki-generation` stays as the
   per-package control or is removed.
4. Production re-verification, then delete this roadmap.

Exit: AC1-AC8 re-verified on Production with evidence in the owning documents.

## Production releases

| Release | Contains | Operator order after merge |
| --- | --- | --- |
| A | M1, M2 | Migrate; publish builtin Datasets; verify status; switch Wiki's source to KV; later remove the switch |
| B | M3, M4 | None beyond deployment; prepare images for views that need them |
| C | M5 | Migrate; enable editor access for moderators |
| D | M6 | Publish and select the SDK; select the model; enable the flag for one package; backfill; widen |

A merge to `main-cf` deploys Wiki and Workshop together, so release A relies on
the source switch to keep the Wiki reader on assets until publication has run.

## Gates

- **Cloudflare only.** Vercel is not a deployment target. No milestone builds,
  verifies or preserves Wiki's Vercel provider, and the KV reader gets no Vercel
  counterpart. Retiring the remaining Vercel configuration is separate work.
- **Design amendments.** A spike that contradicts the design changes the design
  document first, then the plan.
- **Authorization.** Remote migrations, KV writes, publications, flag changes,
  deployments and pushes each need explicit authorization for their target.

## Risks

| Risk | Retired by |
| --- | --- |
| Search index build exceeds a Workflow step's CPU or memory | M0 spike, re-checked in M5 with a large Worldbook |
| The catalog-level Workshop index or its search outgrows one value, one step or one page load as packages multiply | Measured in M5's Workshop gallery slice: one scope admits about 800 summary-sized entries; beyond that the catalog is published without Workshop search and the run reports it |
| KV latency for multi-megabyte search resources | M0 spike; measured from one location in M2, repeat from more locations before Production |
| Regeneration cost at 300-second revalidation | M0 estimate; CPU measured on Preview in M2, traffic-dependent cost still to be read from Production |
| A deploy resets the sole-writer setting | M1 readback, repeated in M7 |
| Preview database left behind a merged migration | Operator step in M1 and M5 |
| Summary quality or provider cost | M6 evaluation set and flagged rollout |
| Sharing the runtime changes Script Review behavior | M6 Script Review checks on the shared mechanisms |
| Generation cost or sandbox count grows with the number of entries | Design allocation (12 entries per Agent, 4 Agents per package); M6 Preview measurements of tokens, sandbox time and wall time |
| A stale pointer read lets a run finish early when selections return to an earlier fingerprint | Two-hour reconciliation run; not reproduced in the M2 KV checks, where a publication back to an earlier fingerprint ran |

## Implemented so far

The publication Workflow was built ahead of the milestones that feed and read
it, and is unreleased:

- M0: Dataset, catalog, manifest and entry document schemas v1, the KV key
  layout and the `{ datasetId, id }` reference types in
  `@daoyuan/content/wiki-dataset`. The OG profile arrived with M4; all four spikes are open.
- M1: the `workshop_wiki_builtin_datasets` table, the local KV binding and
  `WikiPublicationWorkflow` with projection, selection fingerprint,
  `concurrency.limit: 1` and the retention run. Deterministic builtin Dataset
  production for v49-v55 in `@daoyuan/data/wiki-datasets`: one entry document
  per character and Lore entry with its complete generated record, and the
  Dataset, Lore and Fortune indexes, term summaries, changelog and search
  artifacts as named (`wiki:resource:*`) and search resources in their existing
  bytes. `daoyuan wiki publish` (plan, KV bulk upload, conditional selection,
  publication start) and `daoyuan wiki status`, with the selection operations in
  `@daoyuan/wiki-authoring/server/builtin-selection` and the publication step in
  the [maintenance guide](../operations/maintenance.md#wiki-dataset-publication).
  Not moved into the Dataset: Wiki's Modal asset projections, which Wiki
  derives from the Dataset indexes and records, and the permanent applause
  registry, which stays compiled. The
  Preview exit checks are recorded under [open acceptance](#open-acceptance).
- M2, first slice: the Dataset reader in `@daoyuan/data/dataset-reader`
  (pointer, catalog and manifest resolution, loads shared inside one request,
  bounded memos of settled revision-keyed values, a retryable error for unusable published bytes
  and a separate error for an unlisted Dataset) and `createDatasetCatalogSource`,
  which implements the `CatalogSource` seam of `@daoyuan/data/server/catalog`
  for builtin Datasets; its tests show it equals `generatedCatalogSource` for
  every registered version. Wiki binds `WIKI_DATASETS` in Preview only, reads
  it through a Cloudflare store (pointer `cacheTtl` 60 seconds, immutable keys
  one hour), pins the catalog per request in the Worker entry and selects its
  catalog source with `DAOYUAN_WIKI_DATASET_SOURCE` (`assets` by default, or
  `kv`). Every catalog read of the Wiki's catalog reader (Gallery, Lore,
  character and Lore details, embeds, sharing, Markdown details and the catalog
  half of agent knowledge search), Fortune, the changelog, both sitemaps and
  the applause featured Top use the selected source; Gallery and Fortune no
  longer memoize datasets by version for the process lifetime.
- M2, second slice: the reader opens a catalog or manifest by revision
  (`catalogAt`, `datasetAt`; null when gone) for URL-pinned resources, and its
  store separates keys reached through a reference (one-hour `cacheTtl`) from
  keys a URL names (60 seconds); the Cloudflare store reads the entry documents one
  request asks for in one tick in bulk reads of at most 100 keys. In `kv` mode search resources
  come from the Dataset: pages hand the browser a search session (the Dataset's
  search revision and its manifest revision as URL token), the search route
  serves a pinned manifest's resources (`410` when gone, `404` for another
  version), the browser refreshes once on `410`, and server knowledge search
  reads the request's pinned Dataset. Modal routes resolve against the pinned
  catalog and reference route handlers pinned by catalog revision (character)
  and manifest revision (links) with the body digest; those routes and the
  search route answer unusable bytes with an uncached 503. Tests show the
  search bytes and Modal bodies equal the deployment assets for every
  registered version. The applause runtime no longer carries a dataset
  fingerprint: since the ranking cache dropped it, it only keyed the cached
  runtime services, which hold no catalog data.
- M2, third slice: unusable published bytes answer an uncached, retryable 503
  through one mechanism. The request-error hook marks the request scope and
  zeroes the request's cache life (vinext's request-scoped `cacheLife()`), and
  the Worker entry answers a marked request's `5xx`, or the reader error that
  escapes the framework, with `503`, `no-store`, `Retry-After: 60` and, for a
  document, a small page in the request's locale; the per-route 503 wrappers of
  the second slice are gone. A version gate above every Suspense boundary
  (characters, Lore and Fortune layouts, Gallery and embed version layouts,
  Modal slot pages, Markdown and Fortune descriptions handlers) applies the
  "registered and published" rule and on `kv` reads the request's catalog and
  manifest, so these fail with a real status; a later failure inside a Suspense
  boundary streams a 200 that is not stored. Sitemaps, the changelog, the
  landing redirect, catalog enumerations and the Modal `versionsWithCharacter`
  use the same rule; client version lists stay compiled. Public catalog routes
  revalidate after 300 seconds; detail routes render on demand, an unknown entry
  is a stored 404 and a junk version or Lore category a 404 that is never
  stored. The Lore entry keeps request-time static parameters from the
  request's catalog, because its page renders inside the category layout's
  Suspense boundary. The rankings board no longer keeps the default version's
  dataset for the process lifetime. On a local build in the Preview
  environment: with an empty namespace every catalog page, Markdown route,
  both sitemaps and the Fortune descriptions API answered 503 twice without a
  stored response while `/legal/disclaimer` answered 200, and the pinned search
  and Modal routes answered 503 once a key their pin references was deleted;
  with the exported
  Preview Datasets the `kv` and `assets` readers answered 963 routes alike
  (`--sample 12`, every version); a catalog without `v49` answered its routes
  with stored 404s. Preview reads `kv` since 2026-11-10, through the Worker
  variable; its exit checks are recorded under
  [open acceptance](#open-acceptance). Production and local development read
  `assets`. Open: the follow-up that removes the switch and the asset loaders
  after the first Production release.
- M3: content identity in `@daoyuan/content/wiki-dataset/identity`, a
  schema-free module the browser imports alone: entry IDs, `{ datasetId, id }`
  references with one map key, and `applauseCharacterIdOfEntry`, the only
  mapping to legacy numeric applause IDs, which needs the entry kind. A test
  over the produced Datasets shows every builtin character entry maps to its
  active registry character of the same name and no Lore entry maps, with
  `wiki:241` as Lore in v51 and character 241 in v52. Search keys have one
  owner, `wikiEntrySearchKey` and `wikiEntryOfSearchKey` in
  `@daoyuan/content/search`: a key is local to its Dataset, a hit is the
  artifact's Dataset plus the entry the key names (`wikiSearchHitReference`),
  builtin keys keep their published bytes and a Workshop entry's key carries
  its whole entry ID. Modal availability across versions joins by the permanent
  character ID, so a name or alias another version gives to a different
  character no longer joins them. Favorites are stored as entry IDs
  (`wiki:<permanent character ID>`, later `workshop:<entry ID>`) by storage
  codec v2, which reads the shipped bare array and v1 name lists through the
  permanent registry and is rewritten on the next visit; the cross-domain
  migration code is v3 with the same readers for flat v1 and v2. An older build
  keeps a v2 list it cannot read and says so, as it does for any newer
  version. Unchanged on purpose: builtin routes, navigation sequences and the
  changelog address a character by `{ version, name }`, which is one Dataset
  and the canonical name the build check binds to the permanent ID; the term
  index and Modal assets keep their per-version record IDs and bytes; applause
  APIs, the public registry file, Widget attributes, counts and Redis keys are
  untouched. Open for M5, with the first Workshop Dataset: the search session
  identity (`sourceVersion` today) becomes the Dataset ID, the character Modal
  hides applause for an entry without an applause ID, and the Workshop routes
  of AC5.
- M4: the OG profile and `managedImageOgSize` in `@daoyuan/content/images`.
  Builtin's `sharp` sync builds its profile from it and refuses another size; a
  test shows the committed manifest's 1,191 OG sizes equal the function and the
  profile fingerprint is unchanged, so no builtin image is re-synced. Workshop
  derives with its `IMAGES` binding (`cover` at the computed size, JPEG at the
  profile quality) through `prepareReleaseImageOg` in `@daoyuan/assets`, which
  checks the published bytes against their content identity, verifies the
  result's format and size, and writes the public object
  `<image>.og-512w-q88.jpg` beside the image without overwriting; publication
  cleanup deletes it before its image. `projectReleaseManagedImages` in
  `@daoyuan/domain/registry/release-managed-images` completes Image v2 items
  into `ManagedImage` from the ReleaseDocument asset alone, `theme` unchanged,
  and leaves images hosted outside the release out.
  `prepareWikiReleaseImages` in `@daoyuan/wiki-authoring` does both for every
  character and Worldbook entry of a release; M5 and M6 call it before they
  select a document. Operators reach it now through
  `POST /workshop/api/admin/wiki/release-images` (moderator access, plans
  unless told to apply, batches of 24 derivations) and `daoyuan wiki images`.
  Wiki's client image policy sends published Workshop images to its image
  endpoint, which already accepted them; OG derivatives are served by the
  Workshop object origin. The portrait controls show an image's own theme in
  its tooltip for every theme other than `default`, `female` and `special`,
  which the variant groups present. Decided against: a table of derivatives
  (the name and size are functions of the asset), a content-addressed object
  shared across releases (no release's removal could delete it), and deriving
  inside a read. Open for M5: the first Wiki view of Workshop images, and
  whether the builtin opt-in for `nai` and `real` themes applies to Workshop
  entries.
- M5, first slice: the `workshop_wiki_entries` and
  `workshop_wiki_entry_revisions` tables, in the same migration, and the
  projection of Workshop Datasets with derived eligibility and membership.
  Revision operations in `@daoyuan/wiki-authoring/server/entry-revisions`
  (save, restore, hide and republish): one transaction that locks the entry's
  head row, returns the revision a repeated operation ID already committed,
  rejects a base that is no longer the head and otherwise inserts the revision
  and selects it; a rejected operation writes nothing. A first revision is
  written against the highest available release that holds the entry, with
  that release's prepared images; later saves keep identity, images, sources
  and visibility. Editor reads in `.../server/entry-editor` (head with source
  status, history, a package's entries), whose public rule a test holds equal
  to the publication's. Moderator endpoints under
  `/workshop/api/admin/wiki/` (`packages/<packageId>/entries`,
  `entries/<entryId>`, `entries/<entryId>/revisions[/<revisionId>]`): a
  selection answers its revision and whether a publication run was started, a
  conflict answers `409` with `WIKI_REVISION_CONFLICT`, and a failed start
  still answers the committed revision. The editor at
  `/workshop/admin/wiki/packages/<packageId>` and
  `/workshop/admin/wiki/entries/<entryId>`, reached from "Wiki entries" on a
  package in content management: form, source text, status (selected, public,
  what the catalog shows) and history with view and restore; a conflict keeps
  the editor's text and blocks saving until the latest revision is loaded. The
  Registry metadata consumer starts a publication run after a yank, a
  withdrawal or their restoration. Contract changes, folded into v1 because no
  Workshop Dataset had been published: a Workshop source reference carries its
  release's SemVer, and a catalog that lists Workshop Datasets names a Workshop
  entry index (entry ID to Dataset ID) that retention keeps while a retained
  catalog names it. No model call exists.
- M5, second slice: the Wiki renders Workshop Datasets. The reader exposes a
  pinned Dataset's presentation and entries and finds a Workshop entry's
  Dataset through the catalog's entry index. `wikiWorkshopDatasets` in the
  Wiki's `platform/catalog` reads packages and entries from the request's
  pinned catalog; membership comes from the manifest alone. Routes, with path
  helpers in `@daoyuan/content/wiki-dataset/routes`: `/packages/<packageId>`
  (characters), its Lore list and categories, `/characters/workshop/<entryId>`
  and `/lore/workshop/<entryId>`, their direct and negotiated Markdown routes,
  embeds, the route Modal opened from the package gallery, and both sitemaps.
  Pages show a Workshop badge, the package, the source release's version and a
  link to the Workshop package page, every image with its authored theme, and
  no applause or builtin term links. On deployment assets, or for a segment
  that cannot name a package or entry, a route answers a 404 that is never
  stored; an unknown or removed entry and a kind mismatch answer a stored 404;
  unusable bytes answer the 503. A build test runs vinext's route matcher over
  the app directory: builtin routes resolve as before and no Wiki route begins
  with `/workshop`. The Workshop Markdown routes render per request: a stored
  copy outlived its entry's removal on Preview, because a route handler's 404
  is never stored. An entry's page, Modal and Markdown show each fact once
  (`@daoyuan/content/wiki-dataset/presentation`): body headings that repeat
  the title are left out, as are keywords that repeat the title or an alias
  and empty facts; images that share a theme are numbered; the Workshop badge
  appears once and a Lore category only as its badge.
- M5, third slice: search, favorites and the link back.
  `@daoyuan/search/document` holds the document projection with its pinyin
  fields and `@daoyuan/search/build` hashes with Web Crypto, so both run in a
  Worker; the builtin build uses the same two and its artifacts are unchanged.
  `buildWorkshopDatasetSearch` in `@daoyuan/content/workshop-search-build`
  builds a Dataset's `characters` and `lore` scopes in the builtin formats,
  admitted by `workshopSearchArtifactPolicy`
  (`@daoyuan/content/workshop-search`): the source is the Dataset ID, keys
  name Workshop entries of the scope's kind, and the manifest timestamp is a
  constant. The publication step builds the index of every Dataset whose
  previous manifest does not already list the same entries with an index in
  the current format, and writes only the resources that manifest did not
  name. A scope above 4,096 documents or 640 KiB of search documents gets no
  index: the Dataset is published without search and the step's result names
  it. The selection fingerprint covers the search format while a Workshop
  Dataset is selected. In the Wiki a search session is identified by the
  source its resources carry, a version key or a Workshop Dataset ID
  (`shared/search/search-source`), which chooses the admission policy and the
  URL; `/api/v1/packages/search/<resource>.<token>.json` serves a Workshop
  Dataset's resources by manifest revision alone, with the builtin `410`,
  `404` and immutable responses. The package gallery, Lore list and category
  pages filter by that Dataset's hits (the query is client state) and show no
  search box for a Dataset without an index. Workshop characters take the
  existing favorite control on cards, the page and the Modal, stored as
  `workshop:<entry_id>`, with the gallery's favorites-only toggle. The
  Workshop package page shows a link to the Wiki list while
  `GET /workshop/api/registry/packages/<packageId>/wiki` answers that the
  public catalog lists the package (60 seconds at the CDN; the page itself is
  stored for a year, so the link is read in the browser).
- M5, fourth slice: one definition per rule. A 38,000-character Lore body was
  refused on Preview because the editor schema allowed 200,000 characters
  while the handler read the request under the unrelated 64 KiB default. The
  revision command's byte bound is now computed from the text limits (six
  bytes per UTF-16 code unit plus 8 KiB), and the editor form takes its
  lengths from the same limits. `@daoyuan/content/workshop-identity` holds
  the package, publisher, release-entry and UUID grammar and the ID prefixes;
  the DYMOD contracts, the manifest schema, card manifests, the Wiki routes,
  Dataset identity and the editor API take their patterns from it, and a case
  table checks that the route parser and both Workshop schemas agree. Editor
  IDs are lowercase UUIDs, the form the database prints. Dataset resource
  names, the search artifact kinds, the scope to entry kind mapping, key
  prefixes, the pointer freshness, the release-entry kinds and "highest
  available release" each have one definition. Checks that repeated an
  earlier one in the same process are gone: the editor head document and the
  search manifest are decoded once per request, legacy search keys are
  checked once, and a revision document is validated once, as it is encoded.
  Trust-boundary decodes (KV bytes, PostgreSQL rows) stay. The seven builtin
  Datasets produce the same bytes as before. Left as they are: the SQL check
  constraints of the database schema, which guard storage on their own, and
  the `revalidate = 300` literals the framework reads per route.
  Open for M6, with the release trigger: a publication start after a release
  that drops an entry; the scheduled run covers it until then.
- M5, fifth slice: character facets. A Workshop character carried open facet
  names; it now carries the builtin record's five (`gender`, `world`, `realm`,
  `realmTier`, `affiliation`) as optional text, listed once in
  `@daoyuan/content/wiki-dataset/character-facets`, plus open `extras` for
  what they do not cover. No schema limits a value to the game's own; an
  absent facet is unknown. The revision operation normalizes facets once, as
  it composes the document (trimmed, builtin spelling for a builtin value,
  `未知` and empty left out, an affiliation's values split and deduplicated),
  and stores extras only when there are any. The editor shows one labelled
  field per facet with the builtin values as suggestions and a separate
  "Other properties" field for extras; its contract refuses a facet name
  outside the list and an extra named like a facet. Manifest summaries of
  Workshop characters carry facets and extras, the Markdown copy lists both,
  and search indexes their values as keywords. The selection fingerprint
  covers a Workshop projection format, so the deployment re-projects
  published Datasets without a new selection. On the Wiki the package gallery
  reuses the builtin filter controls over these facets, and the entry page
  shows facets and extras. The lineage stays at schema version 1: the open
  shape never reached Production, and Preview revisions written with other
  names decode without them. Builtin documents are unchanged.
- M5, sixth slice (Workshop gallery): `/characters/workshop` and
  `/lore/workshop` list every public Workshop entry of their kind, with
  package, facet, category and favorites filters, `?package=` preselection
  read in the browser, and search from one catalog-level index served at
  `/api/v1/workshop-search/<resource>.<catalog revision>.json`. The
  publication step writes the character index, the Lore index and the search
  resources and the catalog references them; the search index is rebuilt only
  when a scope's documents change. The Workshop projection format in the
  fingerprint is 3, so the first run after deployment re-projects. This
  replaces the second and third slices' per-package gallery, Lore list and
  category pages, their per-Dataset search resources and
  `/api/v1/packages/search/*`, and the fifth slice's package-gallery filter,
  all removed. The Workshop package page links to the gallery with its
  package preselected. The Workshop and builtin Lore Modals share their
  frame, back and expand buttons and header
  (`features/modal/ModalEntryFrame.tsx`); the builtin character Modal is not
  merged. Spike result and limits: design, "Workshop gallery resources".
  Not built: several search indexes per scope and paged index summaries,
  due before about 800 Workshop entries of one kind.
- M5, seventh slice (one UI): the sixth slice first shipped its own gallery
  and Lore list components; they are deleted. `/characters/workshop` renders
  the builtin gallery client and `/lore/workshop` the builtin Lore pages,
  each given a source (`features/gallery/gallery-source.ts`,
  `features/lore/lore-source.ts`). The character index carries the summary a
  card shows and the Lore index aliases (projection format 4). The package
  filter is a group in the builtin filter panel and Lore directory, held in
  the URL; extras are no longer filters.
- M5, eighth slice (one entry view): a Workshop character opens in the
  builtin character Modal and character page, and a Workshop Lore entry in
  the builtin Lore Modal and entry page; the separate Workshop entry
  components are deleted. An entry is a builtin one with its version or a
  Workshop one (`features/modal/character/character-entry.ts`,
  `LoreEntrySource` in `features/lore/lore-source.ts`). Controls that need a
  version (applause, share, version select, portrait variants) are not
  rendered for Workshop; its facts grid is the builtin grid, then the summary,
  package and source release. Replacing Workshop's
  own entry preview with the Wiki embed stays in M6.
- M5, ninth slice (entry parity): a Workshop body links the names of its
  package's other entries, from the Dataset manifest the entry route already
  reads. The character Modal steps and swipes through the Workshop gallery's
  filtered order, and both entry pages have previous and next. The Workshop
  Lore entry page renders inside the Lore directory sidebar. A character page
  shows one image for either source; the Modal shows them all.
- M6, first slice (shared runtime): `@daoyuan/agent-runtime` holds what
  both Agents share: the gated conversation runner (`conversation`), model
  retry (`model-retry`), the settings rows and their policy (`settings`), the
  SDK definition and commit publication (`sdk`, `sdk-publication`) and the
  workspace and sandbox contracts. In Workshop, `attempt-agent.ts` is the
  base both Agents extend (attempt Workflow start, turn settings, trusted
  files, sandbox, release), with one model adapter (`agent-model.ts`), one
  SDK loader (`agent-sdk.ts`), one settings object (`agent-settings-object.ts`)
  and one Wrangler SDK publisher (`tooling/agent-sdk`). Script Review runs on
  them with its own policy, prefix and tools; its tests pass unchanged in
  behavior. (The base, model adapter and SDK loader later moved to
  `@daoyuan/agent-runtime`, and both Agents' behavior to their packages; see
  step 3.1 of the change-surface refactor plan.)
- M6, second slice (SDK): the Wiki SDK contract (`@daoyuan/wiki-authoring/agent/sdk`:
  contract 1, trusted paths, a manifest that must carry the reference index),
  its private prefix `wiki/sdk/<commit>/`, `daoyuan storage wiki-sdk publish`
  and `daoyuan wiki export-references`, which writes
  `references/builtin/<version>/{characters,lore}/<n>.md` with two indexes
  from the produced builtin Datasets (2,112 files for v49-v55). The SDK's
  first content (instructions, writing, classification and evidence guides,
  templates, examples, the evaluation bar and its cases) is commit `b6bf362`
  of the private `kyriwebblight/daoyuan-wiki-sdk`, which worktree setup
  clones to `third-party/daoyuan-wiki-sdk`. That commit is published to
  Preview's private bucket (the archive and 8 trusted files, manifest last,
  2026-11-12). Open: no environment selects it, because the Preview Worker
  that holds `WorkshopWikiAgentSettings` is not deployed yet.
- M6, third slice (Agent and run): `WorkshopWikiSummaryAgent` with
  `read_source_entry`, `search_source_entries`, `check_summary`, the SDK
  file tools and `run_command`; documents cite builtin and Workshop entries
  through the `entry` source kind. `@daoyuan/wiki-authoring/agent/generation`
  plans a run (groups of 12 dealt to at most 4 lanes), and
  `WorkshopWikiGenerationWorkflow` runs a lane: it prepares the Agent with
  the release's frozen source and images, holds one gated conversation per
  group, selects each accepted document in its own transaction under a
  derived operation ID and starts a publication after each group. One check
  serves the Agent's tool and the final gate. `selectGeneratedWikiEntryRevision`
  applies the automatic rule (`automaticWikiSelectionRefusal`, also used to
  plan), so R2 and R3 converge in either order and a human or hidden head is
  kept. Operators plan and start runs with `daoyuan wiki generate`
  (`POST /workshop/api/admin/wiki/generation`) behind the
  `workshop-wiki-generation` flag, evaluated per package; the Agent's
  settings are their own object, read at `GET /workshop/api/admin/wiki/agent-settings`.
- M6, fourth slice (triggers and fallback): one entry point,
  `startWikiWorkAfterSourceEvent`, starts a publication run and the package's
  generation runs after the Registry metadata consumer applies a release
  publication, yank, withdrawal or restoration; the start cannot fail its
  event.
  A release that drops an entry therefore removes it at once. The yank
  fallback past an omitting release is implemented: `wikiEntryMember` and
  `wikiEntryPublic` in `server/release-source` are the one statement of
  membership and public eligibility, read by the publication source, the
  editor's status and generation planning. `readWikiGenerationTargets`
  returns the highest available release and, for entries that fall back,
  each older release that holds them; a start plans one run per release, so
  the four-Agent limit holds per run (design amended).
- M6, fifth slice (one entry view in Workshop): Workshop's package and
  exact-release pages open the Wiki's embed of a character or Worldbook entry
  whose public document was written against the release shown, and keep the
  raw preview for every other entry and inside a Tavern frame.
  `GET /workshop/api/registry/packages/<packageId>/wiki` answers the
  published entries with their source versions from the Dataset manifest
  (`readPublishedWorkshopPackage`); one client hook feeds the Wiki link and
  the embed resolver, which Registry receives as a slot. `EmbedFrameHost` in
  `@daoyuan/modal/embed/ui/frame-host` is the parent end of the
  `daoyuan-embed` protocol for a same-origin frame; an embed that reports an
  error, a not-found surface or no readiness within 15 seconds falls back to
  the raw preview. The `/embed` prefix of Workshop entries is stated once, in
  `@daoyuan/content/wiki-dataset/routes`. The evaluation set is specified in
  the SDK (`evaluation/`), with no case bound to Preview entries yet.
  Not built: explicit regenerate-and-replace of a human or hidden head (the
  backfill command regenerates only what the automatic rule would select),
  and lane results are logged, not stored.
- Workshop entry parity (after the fifth slice): the mobile chrome shows on
  `/characters/workshop` and `/lore/workshop` and their entries, which it
  had hidden as paths of no version (`workshopRouteKindOfPath`); a Workshop
  character's facts grid is the builtin grid alone, with package, source
  release and cited entries on one line below it (`WorkshopProvenance`, also
  under a Workshop Lore entry's grid); and the character Modal's version
  select offers the game versions beside the Workshop gallery, leaving for a
  version's gallery through the Modal session's `closeModalTo`. This
  supersedes the eighth slice's "summary, package and source release" facts
  and its missing version select.
- Workshop entry info and releases (supersedes the provenance line and the
  version select of the parity record above): provenance is behind an info
  action (`WorkshopInfoButton`) among the entry's actions, and the game
  version select on a Workshop character is gone with `closeModalTo`. A
  Workshop entry has a release switch instead (`WorkshopReleaseSelect`,
  `useWorkshopEntryRelease`). Publication projects each public entry's
  editions of earlier available releases into its Dataset summary
  (projection format 5), and the Wiki serves one at
  `/api/v1/workshop-entries/<kind>/<entryId>/releases/<version>`. An entry has
  an edition only for a release a listed revision was written from, so
  entries generated once show a plain release tag. Not built: a route per
  edition (the switch is page state), and editions in Markdown and embeds'
  host pages.

- M7, first slice (signals, takedown, runbook), not deployed. One function,
  `runWikiPublicationTask` in `@daoyuan/wiki-authoring/publication`, is the
  body of the publication Workflow's single step for its three tasks, and
  `observeWikiPublicationRun` gives each finished run its `wiki.publication_run`
  record (`lagMs` from the instance's creation) and its warnings: a scheduled
  run that had to publish, a requested run slower than 360 seconds, a catalog
  without Workshop search. The Workflow input names a publish run's origin and
  gains the `takedown` task, changed in place because no Production instance
  exists. Workshop creates runs in one place (`requestWikiPublication` and
  `startScheduledWikiPublication` in `providers/cloudflare/wiki-publication`):
  the editor handler, the generation lane and the source-event start no longer
  wrap the start in their own error handling, and a failed scheduled publish
  start no longer skips the retention start. A generation lane that ended
  without running or left entries unwritten is a warning. The Wiki writes one
  `wiki_dataset_unavailable` warning per 503, with the kind of value that was
  unusable; the escaped reader error is reported as `wiki_request_failure`
  like the hook's. `takeDownWikiEntry` deletes an unpublished entry's retained
  keys (design, "KV layout and publication"), started by `daoyuan wiki
  takedown`. `wiki status` reports `publication.pending` from the fingerprint
  of all current selections, and `wiki publish --apply` starts a run whenever
  the catalog lacks that fingerprint, which is the command a deployment that
  changes the projection format needs. Retention, takedown and publication
  read the stored graph through one module (`stored-resources`). The
  [runbook](../operations/wiki-datasets.md) takes the Workshop-side sections of
  the maintenance guide. Not done, by the order under M7: the source switch
  and the asset loaders stay until release A has run on Production.

The Preview namespace `daoyuan-wiki-preview-datasets` holds the seven builtin
Datasets, the Preview database carries the migration and their selections, and
Workshop's Preview environment binds the namespace by ID; Wiki's checked-in
Preview configuration binds it too. Production has no namespace: its deployed Workflow stops at its first check, its cron starts
nothing and both `wiki` commands block.


## Open acceptance

No criterion is fully met. Record here, per milestone, the evidence that local
tests cannot establish: real KV propagation and ISR behavior, Production
concurrency readback, regeneration cost, image derivation on old assets and
writing quality on real content.

### M1 on Preview, 2026-11-10

- **Sole-writer setting (AC2).** The deployed Workflow
  `daoyuan-workshop-preview-wiki-publication` reported `concurrency.limit: 1` on
  its newest version after each of two deployments. Two instances competing for
  the limit were not exercised.
- **Publication.** `daoyuan wiki publish --target preview --apply` uploaded
  2,183 keys (57,860,422 bytes) in four bulk requests, selected v49-v55 and
  started one run, which published a catalog of seven Datasets in about two
  seconds. `wiki status` reported every Dataset in sync.
- **Equality.** All 2,183 produced keys read back from KV byte for byte, and
  the generated record in each of the 2,103 entry documents equals the
  generated catalog file of its character or Lore entry.
- **No-op.** An identical second run reused all 2,183 keys and uploaded,
  selected and started nothing.
- **Rebuild (AC8, builtin part).** After all 2,185 keys were deleted, the
  command uploaded the 2,183 resources again and one run wrote the same catalog
  revision and the pointer; the comparison passed again. The REST API still
  returned the deleted pointer and catalog for some tens of seconds, which made
  the first rerun skip publication. The command now takes the key listing, not
  a read, as proof that a catalog exists.
- **Scheduled runs.** The two-hour cron started one publish and one retention
  run on Preview; both completed.

Still open from M1's criteria: retention deleting unreachable keys on real KV
after the seven-day window and the Production readback (M7). The rebuild of
Workshop Datasets is recorded under M5.

### M2 on Preview, 2026-11-10

All times are UTC. Every observation comes from one client location; none
states a propagation time.

- **Switch.** Preview reads `kv` since 11:54:58. The Worker variable
  `DAOYUAN_WIKI_DATASET_SOURCE=kv` was added to `daoyuan-wiki-preview` as a new
  Worker version, and its 30 other bindings read back unchanged. The Wiki's
  active deployment did not change again during the checks below.
- **Same content as the asset reader (AC1).** Before the switch, 7,686
  responses of the deployed build were recorded in `assets` mode: for v49-v55
  every Gallery, Lore index, Lore category, Fortune, character, Lore entry and
  embed page, every Markdown route, the Fortune descriptions, both sitemaps and
  the changelog (6,467 responses), and the 1,170 Modal assets and 49 search
  resources those pages reference. After the switch all 7,686 were equal, and
  none came from a response stored before it. Markdown, sitemaps, API routes,
  Modal assets and search resources are equal byte for byte. Pages are equal as
  multisets of Flight rows and HTML tags: row IDs, chunk boundaries, Suspense
  streaming scaffolding and the reader-specific resource URLs depend on read
  timing or on the reader by design and are abstracted. Direct `/modal/...`
  documents answer 404 by design; the embed pages and the Modal assets cover
  their data. On a local build of the Preview environment, with the Preview
  Datasets in the KV simulator, the two readers agreed on 9,782 routes and
  resources.
- **A builtin correction without a Wiki deployment (AC1).** A marker added to
  one v49 character was published with `wiki publish --apply`: one changed
  Dataset, one run from 12:23:53 to 12:23:56. The character's page and Markdown
  route showed it at 12:24:26 and 12:24:27, on the first request after their
  stored copies had passed revalidation.
- **Missing referenced value (AC3).** A second edit was published and its new
  entry document deleted from KV before any Worker had read it. For the next
  eight minutes a variant of the page that had never been rendered answered
  `503` with `Cache-Control: no-store` and `Retry-After: 60` on each of three
  requests. The stored page and Markdown route kept answering 200 with the
  previous publication's content at ages of 210 to 592 seconds, past their
  revalidation. `wiki publish --apply` then uploaded the one missing key and
  nothing else. The REST API listed the key at once and returned its value
  about ten seconds later; the page that had answered 503 rendered the new
  content in the same second, and the stored page and Markdown route followed
  within a minute. The cached miss was not held for the one-hour `cacheTtl`.
- **Pointer change and convergence (AC3).** The original Dataset was then
  published again: no key uploaded, one run from 12:36:39 to 12:36:41, and the
  catalog revision of the first publication came back. A fresh render in the
  second the run ended still pinned the previous catalog; the next one, seven
  seconds later, pinned the new one. A page stored under the previous catalog
  at about 12:34:53 kept that content until its revalidation and showed the
  original text at 12:40:29, the Markdown route at 12:40:51: about four minutes
  after the publication, inside the bound of the 60-second pointer cache plus
  300 seconds. After the first publication, one edge copy stored before it was
  still served at 12:25:41.
- **404 freshness.** On Preview an unknown version or Lore category answers
  the HTML not-found page and is rendered again on each request; an unknown
  character under a published version answers 404 and that answer is stored
  (served again at ages of 13 to 23 seconds). That a stored 404 expires with
  the route's 300 seconds was not waited for.
- **Cost.** Worker analytics for `daoyuan-wiki-preview`, all invocations in
  each window, no errors in any: first renders of every route on assets, CPU
  p50 2.2 ms and p99 142 ms; first renders on `kv`, CPU p50 3.5 ms and p99
  226 ms, wall time p99 2.3 s; background regeneration of every stored page on
  `kv`, CPU p50 7.6 ms and p99 322 ms. From the client, the largest search
  resource (4.0 MB) took 3.1 s on the first request and 1.8 s on the second;
  the other six took at most 2.9 s and 1.6 s.
- **Restored.** `wiki status` reports every Dataset in sync, all 2,183 produced
  keys read back byte for byte and the 2,103 entry records equal the generated
  catalog. The 961 recorded v49 responses were equal again. The two test
  publications left six unreachable keys (two catalogs, two manifests, two
  entry documents), written on 2026-11-10: the first keys retention should
  delete on real KV, after 2026-11-17.

Still open from M2's criteria: every KV and convergence observation is from
one location; the stale-pointer early finish of the publication Workflow was
not reproduced; client version switchers still list the compiled versions; the
switch, the asset loaders and their generated inputs are removed after the
first Production release; Production itself reads assets and has no namespace.

### M3 on Preview, 2026-11-11

Preview served merge commit `530eec7` (PR #565), reading `kv`. Observations are
from one client and one browser profile, 02:43 to 02:50 UTC.

- **ID 241 (AC5).** `/v51/lore/炼丹炼器/241-炼器体系` answered 200 and the same
  path under `v52` 404; `/v52/characters/魏喑`, character 241, answered 200 and
  the same path under `v51` 404.
- **Favorites (AC5).** A browser held the shipped v1 bytes
  `{"schemaVersion":1,"data":["魏喑","林若悠","不存在的人"]}`. After one visit
  to the v52 Gallery the stored value was
  `{"schemaVersion":2,"data":["wiki:241","wiki:2"]}` and the favorites filter
  listed both characters. The v51 Gallery listed 林若悠 alone, since v51 has no
  character 241. Removing her there left `["wiki:241"]`.
- **Search.** With the unchanged published search resources, the v52 Gallery
  query `魏喑` listed that one character.
- **Legacy applause (AC5).** `/applause-character-registry.json` answered its
  v2 Envelope with 197 names, `魏喑` as 241 and `林若悠` as 2. The rankings and
  weekly rankings routes answered their v3 Envelopes keyed by numeric
  `characterId`. No applause code, key or count changed in this milestone, and
  no applause was sent during the check.

Not covered here: the Workshop list and detail routes of AC5, which M5
delivers with the first Workshop Dataset, and a browser carrying the
pre-Envelope bare array, which only the frozen-bytes tests exercise.

### M4 on Preview, 2026-11-11

Preview Workshop first ran the milestone from a direct deployment of merge
commit `12f29a1` (PR #568), because Workers Builds were failing for causes
outside it (below); the checks were repeated on the Workers Builds deployments
of `4fc2287` (Workshop) and `9dc1729` (Wiki). Observations are from one
operator session, 03:20 to 04:40 UTC.

- **Old images (AC4).** `daoyuan wiki images` planned all 13 published
  packages; two releases, both published in October before the OG profile
  existed at Workshop, carried images. `--apply` created two derivatives for
  `template_character` 1.0.3 (1122x1402 to 512x640, 1055x1491 to 512x724) and
  one for a character package's 1.0.1 (2048x3072 to 512x768). A second run of
  each created none, as did the runs after both later deployments.
- **Stored objects.** Each derivative answers 200 `image/jpeg` with
  `public, max-age=31536000` beside its image as
  `<sha256>.og-512w-q88.jpg`; the JPEG frame sizes read from the bytes equal
  `managedImageOgSize`, and one was viewed: the whole frame, uncropped.
- **Delivery.** Wiki's image endpoint answers 200 `image/webp` at width 384
  for the same Workshop release images.

Not covered here: an image published after this milestone, since no release
was published during the check (publication itself is unchanged and the
derivative is prepared on use either way); a non-default `theme`, which no
published image carries, so the portrait controls' label is covered by tests
alone; an external image; and the projection inside a Workshop Dataset, which
M5 produces.

Workers Builds for both Preview Workers failed from 03:12 UTC, starting on a
commit unrelated to this milestone: the build machines began to allow 1,024
open files and to refuse container starts. PR #571 runs the Wiki's modal asset
generator without tsx's cache and PR #570 deploys a published Script Review
Sandbox image by digest instead of building it; both builds passed afterwards.
The limits are recorded in
[Workers Builds remote cache](../operations/workers-build-cache.md#build-machine-limits).

### M5 on Preview, 2026-11-11

Preview Workshop served merge commit `4dee467` (PR #573) and Preview Wiki
`64122f5` (PR #574), reading `kv`. The entry is the one character of package
`mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.template_character` (release
1.0.3), written through the editor endpoints with the operator credential.
Times are UTC; every observation is from one client location.

- **Hand-written entry selected and published (AC7).** A first save at
  05:30:09 answered its revision and a started publication; the run projected
  it (five writes: document, manifest, entry index, catalog, pointer) and the
  editor read reported the catalog showing the selected revision eight seconds
  after the save. The document carries the release's two images with the OG
  derivatives prepared in M4 and the source version 1.0.3. No model call
  exists in the deployment.
- **Operation IDs and conflicts (AC7).** Repeating the same operation ID
  answered the same revision and added none. A save whose base was no longer
  the head answered `409` with `WIKI_REVISION_CONFLICT`; history stayed at one
  revision.
- **Visibility and restore (AC6, in part).** Hiding removed the entry from the
  catalog after six seconds and republishing returned it after eight; both
  kept human authorship. Restoring the first revision selected a new revision
  whose parent was the previous head, with the first revision's body.
- **Burst (AC2).** Six saves in three seconds and a restore eight seconds
  later started seven runs. Two projected (the first run, and one that had
  been queued before the restore and saw it); five ended at the fingerprint
  check with no write. No two publish steps overlapped: each step began after
  the previous one ended.
- **Rendered within the freshness bound (AC1).** A correction saved at
  05:41:00 appeared in the Markdown route at 05:45:01 and in the detail page
  and embed at 05:45:35: 241 and 275 seconds, inside the 360-second bound.
- **Routes (AC5).** `/packages/<packageId>` lists the character with its
  Workshop image and links to `/workshop/packages/<packageId>`;
  `/characters/workshop/<entryId>`, its embed, its direct and negotiated
  Markdown routes answer 200 with the package title, the Workshop badge and
  source version 1.0.3. The same entry under `/lore/workshop/` and
  `/md/lore/workshop/` answers 404. An unknown entry UUID and an unknown
  package answer a 404 that is stored (served again at ages of 13 and 14
  seconds); a segment that is no UUID or package ID, and `/lore`,
  `/characters` and `/packages` alone, answer a 404 that is not stored.
  `/v55`, `/v55/lore` and `/v52/characters/魏喑` answer 200 as before. In a
  browser the gallery card opened the route Modal at the detail URL.
- **Unpublishing removes it (AC6, in part).** After an unpublish at 05:45:39
  the package list answered 404 at 05:50:32 (the Dataset had no other entry)
  and the detail page and embed at 05:50:44: 293 and 305 seconds. Republishing
  at 05:53:48 returned the list after 117 seconds and the detail page after
  129.
- **Defect found and fixed.** The entry's Markdown route still answered its
  stored 200 eight minutes after the unpublish: a route handler's 404 is never
  stored, so the stored copy was never replaced. The Workshop Markdown routes
  now render per request (PR #575); in the withdrawal below the Markdown route
  answered 404 after 99 seconds.
- **Lore routes.** Two hand-written Lore entries of
  `dlc:daoyuan.qa_408_recovery_1793537490499` in two categories: the Lore
  list, both category pages, the detail page, its Markdown route and its
  embed answered 200 within 13 seconds of the first save (no response had
  been stored for them); an unknown category and the entry under
  `/characters/workshop/` answered 404.
- **Withdrawal and restoration (AC6, in part).** That package was withdrawn
  at 06:07:51 through the moderation endpoint. The Registry metadata consumer
  started a publication run at 06:08:28, which wrote the catalog without the
  Dataset by 06:08:34; the scheduled run of 06:10 found nothing to do. The
  Markdown route answered 404 at 06:09:30 and the Lore list, detail page and
  embed at 06:12:42: 99 and 291 seconds after the withdrawal. The editor read
  reported the package withdrawn, the entry not public and the catalog not
  showing it; its history stayed readable. The restoration at 06:12:46
  started a run at 06:13:18; the Markdown route answered 200 after 87 seconds
  and every route by 06:17:53, 307 seconds. In between, the list, detail page
  and embed alternated between 200 and 404 for about a minute, as different
  stored copies were replaced.
- **Each fact once.** The first entry's page and Modal had shown its title
  three times (page title and two body headings), a keyword equal to the
  title, the Workshop badge twice and `default` on both image buttons. On the
  deployment of PR #576 the page and the Modal showed the title once, no
  keyword fact, one Workshop badge and image buttons `1` and `2`.
- **Sitemaps lag by design of their CDN cache.** `sitemap.xml` and
  `sitemap.md` listed the entry and the package while published, and still
  listed them eight minutes after the unpublish: discovery documents are
  cached at the CDN for one hour (`s-maxage=3600`), builtin content included.
  Their bound is therefore one hour, not 360 seconds.

The observations below were made later the same day on the deployment of
PR #579 (merge commit `272a699`), with the Lore entries of
`dlc:daoyuan.qa_408_recovery_1793537490499`.

- **Search index in the publication step.** The first run after the
  deployment of PR #578 wrote 16 keys and gave both existing Workshop
  Datasets an index, with no selection changed: the search format in the
  fingerprint migrated them. Five saves of 38,000 characters each, refused
  with `PAYLOAD_TOO_LARGE` before PR #579, answered 200 after it. Five
  entries of 50,000 characters (648,826 bytes of search documents, a
  2,439,707-byte index) were published with search in 5.7 seconds, in one
  attempt; the next save, which took the Dataset to 260,000 characters,
  published it without search in 2.7 seconds and the step's result named the
  Dataset. Every run of the day completed in one attempt, and the publish
  steps took 2 to 8 seconds. The step's CPU time and memory are not reported
  by the Workflows API; locally the builtin-sized Dataset (331 entries,
  4.7 MB of indexes) builds in 0.7 seconds of CPU.
- **Search resources.** `/api/v1/packages/search/<resource>.<manifest>.json`
  answered 200 for the manifest, the Lore index, the Lore documents and the
  empty characters index with the immutable cache policy (2 to 5 seconds for
  a first read from one location), 404 for a `fortunes` scope and for a
  Dataset published without search, 410 for an unknown manifest revision, and
  the builtin search route answered 404 for a Workshop manifest. A page
  stored before a save kept searching its own, retained manifest.
- **Search, favorites and the link in a browser.** The Lore list filtered to
  the one entry whose title was typed; the package gallery found its
  character by pinyin; the favorite control stored
  `workshop:01a04d3f-43fe-73fc-bd69-390b062cee25` and the favorites-only
  toggle kept the card; the Workshop package page showed "View in DaoYuan
  Wiki", and the link endpoint answered `published: true` for that package
  and `published: false` for an unknown one.
- **Editor pages in a browser (AC7).** With a moderator session the package
  page listed the five entries with their state. An entry page that had been
  open while another save landed refused its own save, kept the typed text,
  showed the conflict notice and offered "Load the latest revision"; after
  loading it the save was accepted, the status read "Publication pending",
  and history showed the new revision with the editor's name. Viewing an
  older revision and restoring it selected a new revision.
- **Yank and restoration (AC6, in part).** Release 1.0.3 of
  `mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.template_character`, the
  source of its entry's head, was yanked at 08:35:37 through the moderation
  endpoint. Twenty seconds later the editor read reported the source
  unavailable, the latest release 1.0.2 and the entry not public. The
  Registry metadata consumer's run wrote the catalog without the Dataset at
  08:36:16. The Markdown route answered 404 at 08:37:22, the detail page at
  08:37:33 and the list and embed by 08:42:23: 367 seconds after the catalog
  was written (406 after the yank), sampled every ten seconds. That is the
  360-second bound plus the one request that replaces an expired stored page.
  The restoration at 08:42:28 started a run that finished at 08:43:07; every
  route answered 200 by 08:47:39, 272 seconds later, and history kept its 14
  revisions throughout. As in the withdrawal, stored copies alternated
  between 200 and 404 while they were replaced.
- **Rebuild from an emptied namespace (AC8).** All 2,396 keys of the Preview
  namespace were deleted at 08:49:23. `daoyuan wiki publish --target preview
  --apply` uploaded the 2,183 builtin keys again in 29 seconds and started
  one run, which wrote 21 keys in 8.2 seconds: the two Workshop Datasets with
  their documents and indexes, the catalog and the pointer. The catalog
  revision (`d735673e`), its fingerprint and all nine manifest revisions
  equal the ones read before the deletion; the namespace then held 2,204
  keys, and builtin and Workshop routes answered 200 half a minute later.

Not covered here: an entry absent from a newer release (Preview has no
package whose newer release drops an entry; the projection rule is covered
by integration tests), a publication start after such a release (M6, with
the release trigger), the step's CPU and memory as the platform measures
them, and a model provider outage (no provider is called).

### M5 Workshop gallery on Preview, 2026-11-11

Two packages are published: one with a character, one with five Lore entries.

- **Publication.** The first run after deployment re-projected without a new
  selection and wrote the character index, the Lore index and the search
  resources (`withoutSearch: false`); the catalog references them.
- **Routes.** `/characters/workshop` and `/lore/workshop` answer 200 and list
  the entries; the sitemap and Markdown sitemap list both and every entry;
  `/packages/<packageId>`, its Lore list and `/api/v1/packages/search/*`
  answer 404.
- **Search resources.** `/api/v1/workshop-search/<resource>.<catalog>.json`
  answers 200 for the current catalog, 404 for a retained catalog without
  Workshop search and 410 for an unknown revision.
- **One UI.** In a browser at 1280 px, `/characters/workshop` shows the
  builtin gallery (topbar, version control naming Workshop, filter panel,
  card) beside `/v55`, and `/lore/workshop` the builtin Lore shell and
  directory beside `/v55/lore`. A gallery search by a facet value keeps the
  character, a Lore search by title narrows to one entry and an unmatched
  query shows the empty state; a card opens the entry Modal.
- **Freshness.** Hiding the character removed it from the gallery and its
  detail route after 320 s; relisting restored both after 304 s.
- **Rebuild (AC8).** The namespace was emptied (2,229 keys) and rebuilt with
  `daoyuan wiki publish --target preview --apply` (2,183 builtin keys) and
  one publication run (18 keys); the catalog revision is the one published
  before, and `daoyuan wiki status` reports every builtin Dataset in sync.
- **One entry view.** With the eighth and ninth slices deployed, a card
  opens the builtin character Modal over the Workshop character (builtin
  facts grid, then summary, package and source release; both images
  reachable). The Workshop Lore entry page renders inside the Lore directory
  with its entry marked and previous and next links; the Lore embed renders
  the builtin Lore Modal with new-tab links. At 375 px the character page and
  the Lore entry page stack without horizontal overflow. Detail, embed and
  list routes answer 200.

Not covered here: the package filter and `?package=` narrowing in a browser,
because each index names one package and the filter needs two (covered by
tests); stepping between Workshop characters, because Preview publishes one
(covered by tests); term links, because no Preview body names another entry
of its package (covered by tests); a withdrawal with this slice deployed (the detail
route's withdrawal was observed in M5).

A deployment whose reader requires a new index field answers 503 on the two
Workshop lists until the next publication run: observed for about 20 minutes
on Preview between the Wiki deployment and a manually started run. Start a
publication run with any deployment that changes the Workshop projection
format; once the lineage has shipped to Production, a new field needs a
reader for the previous shape.

### M7, open

Nothing of M7 is deployed, so every item needs a target:

- **Preview.** One `wiki.publication_run` record per run with a plausible
  `lagMs`; the reconciliation warning after a selection whose request was
  suppressed; a `wiki_dataset_unavailable` record for a 503 produced by
  deleting a referenced key; a takedown of an unpublished entry that leaves
  no retained key naming it and leaves the other routes at 200; a takedown of
  a still published entry that ends `Errored`.
- **Retention on real KV.** The six unreachable keys written on 2026-11-10
  are due after 2026-11-17.
- **Production.** The sole-writer readback, AC1-AC8, the switch removal and
  the deletion of this roadmap, in the order under M7.
