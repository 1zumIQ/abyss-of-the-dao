# Wiki Dataset operations

Use this runbook to publish Wiki Datasets, check that a publication arrived,
read its signals, rebuild a namespace, and remove content. The
[design](../architecture/wiki-datasets-and-workshop-publishing.md) owns the
contracts and the reasons; the
[game version guide](./maintenance.md#wiki-dataset-publication) owns when a
builtin publication is due.

## What runs where

PostgreSQL and Git hold the content. The Wiki Dataset KV namespace is a
projection of it that the Wiki reads; nothing in it is an original.

| Part | Owner | Notes |
| --- | --- | --- |
| Selections | Workshop database | `workshop_wiki_builtin_datasets`, `workshop_wiki_entries`, `workshop_wiki_entry_revisions` |
| Publication Workflow | Workshop Worker, `daoyuan-workshop[-preview]-wiki-publication` | The only writer of the catalog pointer and its `wiki:current` copy. Wrangler limits it to one running instance. Tasks: `publish`, `retain`, `takedown` |
| Generation Workflow | Workshop Worker, `daoyuan-workshop[-preview]-wiki-generation` | One instance per lane of a run; selects documents and requests publication |
| Scheduled runs | Workshop cron `10 */2 * * *` | One `publish` run as reconciliation, one `retain` run |
| Catalog pointer | Wiki Worker, `WikiCatalogPointer` Durable Object | The catalog the Wiki serves. Workshop reads and advances it over the `WIKI_CATALOG_POINTER` service binding; each advance refreshes the pages it changes. `wiki:current` in the namespace is a copy for this runbook's commands |
| Reader | Wiki Worker | Reads the pointer and the namespace; it has no other catalog |

Commands (`pnpm -s daoyuan schema wiki <command>` lists flags). Each plans
without `--apply`. `publish`, `status` and `takedown` need the target's
database environment (`apps/workshop/.env.database.<target>`) and Cloudflare
credentials (`apps/workshop/.env.cloudflare.<target>` or
`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_API_TOKEN`) with Workers KV Storage Edit
and Workers Scripts Edit for the Workflows API. `images` and `generate` call
the target's Workshop using the [operator credentials for that target](../compose/spec/workshop-cli-operator-authority.md#cli-credential-management).

| Command | Does |
| --- | --- |
| `wiki publish --target <t> [--apply]` | Uploads the checkout's builtin Datasets, selects them and starts a publish run |
| `wiki status --target <t>` | Compares produced, selected and published state; read-only |
| `wiki takedown --target <t> --package <id> --entry <uuid> [--apply]` | Starts the run that deletes an unpublished entry's retained bytes |
| `wiki images --target <t> --package <id> --version <v> [--apply]` | Prepares a release's OG image derivatives |
| `wiki generate --target <t> --package <id> [--entry <uuid>] [--apply] [--client-request-id <uuidv7>]` | Starts WikiSummaryAgent runs for a package |
| `wiki export-references [--out <checkout>]` | Writes the builtin reference tree into a Wiki SDK checkout |
| `storage wiki-sdk publish --target <t> --commit <sha> [--apply]` | Publishes a Wiki SDK commit to the private bucket |

A target whose Wrangler environment binds no namespace ID blocks `publish`,
`status` and `takedown`.

## Publication

Every committed change requests its own publish run: an editor's save,
restore, unpublish or republish; each group a generation lane selects; a
release publication, yank, withdrawal or restoration the Registry applied;
and `wiki publish --apply`. A run carries no selection, only the packages
its request changed, when it knows them. It reads the current selections of
those packages, carrying every other Workshop Dataset from the catalog in
service, or of every package for a run that names none (scheduled, operator,
takedown) or when the catalog in service predates this rule. It finishes
without writing when the public catalog already carries their fingerprint.
Such a run only confirms the pointer to the Wiki. A run that has something to
publish projects from PostgreSQL only the Workshop Datasets whose selections
changed since the catalog in service. Every other Dataset reuses the
projection that catalog stores for it. When no Dataset changes what the
indexes read, such as a body-only edit, the catalog keeps its indexes and
search and reads no other Dataset's projection. A change no run named, such as
a lost request, is published by the next run that reads every package.

A request that fails to start loses nothing. The selection is committed, the
failure is reported (`start_wiki_publication`), and the two-hour scheduled run
publishes whatever is selected. To publish sooner, run
`wiki publish --target <t> --apply`: it starts a run whenever the catalog does
not carry the fingerprint of the current selections, builtin or Workshop,
also with nothing to upload or select.

**Builtin Datasets.** Publish after the generated catalog changes, from a
full-history checkout with the changes committed: each entry names the last
commit that changed its version's card or images snapshot.

```bash
pnpm -s daoyuan wiki publish --target preview            # Plan: unchanged | new | changed (provenance-only with --apply)
pnpm -s daoyuan wiki publish --target preview --apply    # Upload, select, start publication
pnpm -s daoyuan wiki status --target preview             # Produced, selected and published
```

`--apply` uploads the immutable resources first, then selects each new or
changed Dataset conditionally, then starts one publish run unless the catalog
is already current. A changed Dataset whose selected manifest already
publishes this checkout's content keeps its selection (`provenance-only`):
producing the version again under the selected manifest's source commit gives
that manifest, apart from resources that differ only in `data.generatedAt`.
Only the Git history of the source inputs differs, for example after a
rewritten or re-merged history, and a new selection would change every
manifest and refresh every stored page for nothing
([#1254](https://github.com/1zumIQ/abyss-of-the-dao/issues/1254)). The kept
manifest names an earlier commit that produced the same bytes. The plan
without `--apply` reads no namespace, so it still reports such a Dataset as
`changed`. A rerun of identical work changes nothing. A conflict means another selection changed
since the run read it: run `status` and publish again. Apply the Workshop
migrations to the target first (`daoyuan db migrate --target <target>
--apply`).

**Check a publication.** `wiki status` reports each builtin Dataset as
`in-sync`, `provenance-only` (in sync, see above), `unselected`,
`unpublished` or `not-produced`, and under
`publication` whether the catalog was projected from the selections the
database holds now, Workshop entries included. `pending: true` means a run
has not published them yet. It is also `true` when this checkout's projection
formats differ from the deployed Workshop's, so read it from a checkout of the
deployed commit. For one Workshop entry, its editor page shows whether the
catalog serves the selected revision.

**When readers see it.** Pages are stored for a year. When a run advances the
pointer, the Wiki purges the pages the change makes stale within seconds, and
the next request renders them; it repeats the purge 30 seconds later for a
render that was in flight. Pages the change cannot affect keep their stored
copies. Sitemaps are cached at the CDN for up to one hour as well. See
[page refresh](../architecture/wiki-datasets-and-workshop-publishing.md#page-refresh)
for which pages a change refreshes.

**A projection format change.** A deployment that changes the shape of
Workshop summaries, documents or search republishes on its next run without a
new selection. Until that run, a Wiki that already requires the new shape
answers 503 on the two Workshop lists. Start a run with the deployment
(`wiki publish --target <t> --apply`) rather than wait for the schedule.

**A builtin resource format change.** The deployed Wiki and the published bytes
switch at different times. For a builtin entry document or named resource
(`dataset-index`, `gallery`, `lore-index`, `fortune-index`, `changelog` or
`term-summaries`), release a new `schemaVersion` in this order for each target.

1. Deploy a Wiki whose codec reads both versions.
2. Publish the new bytes with `wiki publish --target <t> --apply` and check
   `wiki status`.
3. Remove the old reader in a later release, once no target's current or
   retained catalogs name the old bytes.

The compact builtin entries (v2) and Lore indexes (v3) can ship together once
Wiki reads entry v1/v2 and Lore index v2/v3. Workshop entries, including
permanent editorial history, keep their own v1 reader and writer.

On 2026-12-21 the Production Wiki that reads only fortune index v3 was live for
eight minutes before v3 was published, and `/v56/fortunes` could not render
([#1408](https://github.com/1zumIQ/abyss-of-the-dao/issues/1408)).

## Signals

All three are in the existing destinations: Workers Logs and Issues for
records, Sentry for error-level failures. Warnings stay in Workers Logs.

| Signal | Record | Read it as |
| --- | --- | --- |
| Publication lag | Workshop `wiki.publication_run` (info), one per finished run: `task`, `origin`, `status`, `lagMs`, `selections` (`packages` when it read only the packages its request named, `all` otherwise), and the run's counts; a published run's `projectedDatasets` counts the Workshop Datasets it projected from PostgreSQL, the others having reused their stored projection, and `keptIndexes` says it kept the served Workshop indexes and search | `lagMs` runs from the request (instance creation) to the end of the run: queueing behind the single slot, retries and the work. Seconds is normal |
| | Workshop `workshop.failure` warning, `operation = "observe_wiki_publication_lag"` | `error.kind = "WikiPublicationReconciled"`: the scheduled run had to publish, so a request was lost or a deployment changed the projection format. The delay was up to two hours. `WikiPublicationLagged`: a requested run took longer than 360 seconds; `error.durationMs` is its lag |
| | Workshop `workshop.failure` warning, `operation = "observe_wiki_publication_without_search"` | A Workshop search scope could not fit its partition budget. Inspect the scope, entry key and limit in the warning. Other published scopes remain searchable. |
| Workflow failure | Workshop `workshop.failure` error with `executionId`, `operation = "publish_wiki_catalog"`, `"retain_wiki_datasets"`, `"take_down_wiki_entry"` or `"run_wiki_publication_workflow"` (an input this version cannot read) | The run ended after its retries, or at once for a selected document that cannot be projected or a takedown of a still published entry. The instance is `Errored` in the Workflows dashboard |
| | Workshop `workshop.failure`, `operation = "start_wiki_publication"` or `"start_wiki_retention"` | A run could not be created. A warning for a requested run, which the scheduled run repairs; an error for the scheduled run itself |
| | Workshop `workshop.failure`, operations `run_wiki_generation_workflow` and `observe_wiki_generation_lane` | An execution error identifies a failed lane. Warnings identify unavailable dependencies (settings, credentials, SDK or sandbox), unwritten entries by reason, or an exhausted usage read or release. Match `executionId` with the `wiki.generation_lane` record for outcome counts, wall time and usage; a lane that stopped on an error writes it too, with `status: "interrupted"` and what its Agent spent, and reconciliation writes `status: "reconciled"` for a lane whose Workflow ended without reporting. Each lane's usage appears once. A failed usage read gives `usage: null`; image-only completion has zero model usage. Entries failed as `budget_exhausted` ran out of their group's cumulative step or token budget; a lane waiting in `wait to write` steps is queued behind the four lanes allowed to write across runs, and fails as `admission_timeout` after a day; a `conversation_budget` warning means a budget record could not be read and its group stopped ([spend bounds](../architecture/wiki-datasets-and-workshop-publishing.md#spend-bounds)). |
| Page refresh | Wiki `wiki_page_refresh_failure` (error): `stage` (`refresh` or `settle`), `scope` (`transitions` or `all`), `attempt` | A purge after a pointer advance failed. The pointer object retries it with backoff from 5 seconds to 10 minutes until it succeeds; until then the changed pages keep their old copies. A rising `attempt` means the Response Store purge keeps failing |
| | Wiki `wiki_catalog_pointer_alarm_restored` (warning): `stage` (`refresh` or `settle`), `scope` (`transitions` or `all`) | An advance that did not move the pointer (a run with nothing new, a retry whose answer was lost, or a stale advance answered `conflict`) found a stored refresh with no alarm and set it. An earlier alarm write failed, so the pages it covers kept their old copies until then. Occasional ones are harmless; a steady rate means the object's alarm writes keep failing. Restores at object start are not reported |
| | Wiki `wiki_catalog_pointer_alarm_restore_failure` (error) | The pointer object started with a stored refresh and no alarm and could not set one. It keeps serving the pointer; the next publish run's advance tries again, and until then the changed pages keep their old copies |
| | Wiki `wiki_catalog_pointer_state_unreadable` (error) | The pointer object could not decode its stored state, took the pointer from the `wiki:current` copy and refreshed every page. A publication since the copy's last write is repaired by the next run |
| | Wiki `wiki_catalog_pointer_load_failure` (error): `reason`, `state`, `suppressedRecords` | The pointer object cannot start, so catalog reads answer 503 and no run can publish. `copy-missing`: its stored state is unreadable and `wiki:current` does not exist. `copy-unreadable`: `wiki:current` holds bytes this version cannot decode. Nothing was overwritten: deploy a Worker version that reads them, or write `wiki:current` again with the catalog that was served, and the next request starts the object. `storage-failed`: the object's storage or the namespace failed, and the next request retries |
| | Wiki `wiki_page_refresh_fallback` (warning) | A refresh could not read one of its catalogs and purged every stored page instead. Harmless; repeated ones after a namespace was emptied are expected |
| 503 rate | Wiki `wiki_dataset_unavailable` (warning), one per 503 answered: `path`, `resource`, `key`, `failureId`, `elapsedMs` | Count them against the Worker's requests. `resource = "pointer"`: the pointer names no catalog yet, cannot be read, or its binding or the namespace is not bound. `catalog`, `dataset`, `entry`, `resource`, `search`: one referenced value is missing or unreadable. `elapsedMs` is how long the visitor waited for the 503. The failure itself is the `wiki_request_failure` record and Sentry event with the same `failureId`; its `fault` names the reason (`missing`, `not-listed`, `undecodable`, …) and the resource kind, and the Sentry issue groups by them across pages |

Useful Workers Logs filters:

- Runs of one day by origin: `event = "wiki.publication_run"`, grouped by
  `origin` and `status`; chart `lagMs`.
- Everything about one run: `executionId = "<instance ID>"`.
- 503s by cause: `event = "wiki_dataset_unavailable"`, grouped by `resource`;
  chart `elapsedMs` for the time to the retryable answer.
- Datasets projected per run:
  `event = "wiki.publication_run" AND status = "published"`; chart
  `projectedDatasets`.

A pointer read that fails with an error the runtime marks retryable, such as
`Network connection lost`, is read once more through a new stub before the
Wiki answers 503. Isolated pointer 503s with a high `elapsedMs` and normal
answers around them are such failures outlasting that retry: the object did
not answer in time, while the published bytes were intact.

503s after an emptied namespace last until the next run has published again.
A steady rate with `resource = "pointer"` means nothing was ever published to
this Wiki: check the bindings and run `wiki status`. A steady rate for one `key` means a
referenced value is gone: `wiki publish --apply` uploads a missing builtin
key again, and the next run that publishes any change rewrites a missing or
altered Workshop manifest, the documents it lists and its Dataset's projection.
A missing Workshop document whose manifest is intact is restored only by
rebuilding the namespace (below).

## Failed runs

A run is one step with five retries, starting two seconds apart. A failed
run changes no selection, and a later run starts from current state.

| Failure | Cause | Do |
| --- | --- | --- |
| `publish_wiki_catalog`, "holds an invalid document" or "does not describe its entry" | A selected revision cannot be projected. Every publish run fails until it is replaced | Open the entry in the editor, restore an earlier revision or save a corrected one |
| `publish_wiki_catalog`, a KV or database error | Throttling or an outage outlasted the retries | Nothing is lost. The next requested or scheduled run publishes |
| `retain_wiki_datasets` or `take_down_wiki_entry`, "cannot read `<key>`" | A retained catalog or manifest is unreadable, and deleting around it could remove bytes it references | Read the key. If no deployed reader can decode it either, delete that key with `wrangler kv key delete` and run again |
| `take_down_wiki_entry`, "still published" | The selections still publish the entry | Unpublish it or withdraw its source first; see [takedown](#takedown) |
| "The Wiki Dataset namespace is not bound" | A run was started in an environment without the namespace | Bind the namespace; the scheduled start already skips such environments |

## Rebuild an emptied namespace

KV holds nothing that cannot be rebuilt.

```bash
pnpm -s daoyuan wiki publish --target <t> --apply   # Uploads every builtin resource again and starts one run
pnpm -s daoyuan wiki status --target <t>            # Repeat until inSync and publication.pending is false
```

The run writes the Workshop Datasets, their projections, their indexes and
search and the catalog from PostgreSQL, then advances the pointer and writes
its copy. When no selection changed, the catalog's selection fingerprint equals
the one published before, and so does its revision unless that catalog predates
stored Dataset projections; `wiki status` compares fingerprints. The pointer
lives in the Wiki, not in the namespace, so it still names the catalog that was
deleted: the Wiki answers 503 from the moment the namespace is emptied until
the run has advanced it, and refreshes every page after that run, since it
cannot read the deleted catalog to compare.

## Retention

The scheduled `retain` run deletes keys that no retained catalog reaches and
that were written more than seven days ago. Retained catalogs are the current
one and every catalog superseded inside those seven days, so a browser session
pinned to an older catalog, or to the Workshop search manifest it published,
keeps working for a week. A run deletes at most
1,000 keys and reports the rest as `remaining` in its `wiki.publication_run`
record. It deletes nothing while no catalog is published.

No operator step is needed. To see what it did, filter
`event = "wiki.publication_run" AND task = "retain"`.

## Takedown

Removing an entry from publication (unpublishing it, withdrawing its package,
yanking its release) takes it out of the catalog at the next run. Its bytes
stay in KV for the retention window, where sessions pinned to an older catalog
or to the Workshop search it references can still read them. A takedown deletes them now.

1. Remove the entry from publication: "Unpublish" on
   `/workshop/admin/wiki/entries/<entryId>`, or the moderation action on its
   package or release.
2. Plan: `pnpm -s daoyuan wiki takedown --target <t> --package <packageId>
   --entry <entryId>`. `listed` says whether the public catalog lists the
   entry right now.
3. Apply with `--apply`. The run publishes current selections first, so step 1
   need not have been published yet. Then it deletes every superseded catalog
   that listed the entry, the manifest that listed it, its documents and
   editions, and those catalogs' Workshop indexes, search and Dataset
   projections. Keys that a catalog without the entry references are kept.
4. Read the result from the instance's output in the Workflows dashboard, or
   from its `wiki.publication_run` record: `status: "taken_down"` with
   `catalogs`, `deleted` and `remaining`. Run again while `remaining` is above
   zero. A run that finds nothing reports `deleted: 0`.

The run fails, deleting nothing, while the selections still publish the
entry.

A takedown does not reach:

- Copies already cached. The publication that removed the entry refreshed the
  stored pages that showed it, but the Wiki caches a referenced KV value for up
  to one hour at each location, and the CDN a sitemap for one hour.
- Editorial history. Revision rows stay in PostgreSQL, readable by editors.
- The release's own objects. Its images and their OG derivatives belong to
  the Workshop release and leave with it.

Sessions pinned to a deleted catalog or Workshop search manifest resolve the
current one again, once, as they do after retention.

## Workshop Wiki history

After the retention migration and matching Workshop Worker are deployed,
use the Workshop database maintenance connection to preview removal of
specific runs, revisions or both. Repeat each selector for additional IDs.

```bash
pnpm -s daoyuan db wiki-history prune --target <preview|production> \
  --run <run-uuid> --revision <revision-uuid>
```

Review the named records, their affected entries, cleared references and
blockers in the plan. Repeat the command with `--apply` to recheck and
execute the operation in one transaction. A blocker leaves the entire
batch untouched. The JSON receipt lists the removed IDs and references
updated. A missing ID is reported as already absent and can be retried
without affecting other records.

A run selector removes the entire run and its entry results, including
stored proposals. Its Wiki revisions stay unless selected separately.
The plan lists retained parent runs that could count as unresolved again
after a retry is removed. Revision deletion keeps the current head,
published editions and yank fallback inputs intact. It can make a retained
run's result revision unavailable while preserving the original outcome.
The command deletes PostgreSQL history and leaves published KV data under
its usual publication and retention workflow.

## A new environment

A Wiki reads only its namespace, so it answers 503 on every catalog route
until that namespace is bound and a catalog is published. Each step needs its
own authorization:

1. Create the namespace and bind its ID as `WIKI_DATASETS` in the environment
   of both `apps/workshop/wrangler.jsonc` and `apps/wiki/wrangler.jsonc`.
   Deploy.
2. `daoyuan db migrate --target <t> --apply`.
3. `daoyuan wiki publish --target <t> --apply`, then `wiki status` until
   `inSync`.
4. Read back `concurrency.limit: 1` on the deployed publication Workflow.

The Wiki Workers of Preview and Production may still carry a
`DAOYUAN_WIKI_DATASET_SOURCE` variable from the switch that selected KV
before the compiled catalog was removed. `keep_vars` preserves it and nothing
reads it; delete it under Settings, Variables and Secrets. Remove it from any
local `apps/wiki/.env.cloudflare.<target>` too, which deployment input
validation now rejects.

## Workshop content

**Images.** A Wiki document shows a Workshop image through the shared complete
image type, whose OG resource is a derived object beside the published image.
Prepare a release's derivatives before a view or a selected Dataset reads
them:

```bash
pnpm -s daoyuan wiki images --target preview --package <packageId> --version <version>          # Plan: images and missing derivatives
pnpm -s daoyuan wiki images --target preview --package <packageId> --version <version> --apply  # Derive and store the missing ones
```

The Workshop derives with its `IMAGES` binding, in batches, until none is
pending. The command reports each character and Worldbook entry's complete
images, and how many images are hosted outside the release and therefore left
out. A rerun reuses every derivative. Only a currently available release can
be prepared; publication cleanup removes a derivative with its image.

**Hand-written pages.** Moderators and administrators write the Wiki page of a
released character or Worldbook entry in the Workshop:
`/workshop/admin/packages`, "Wiki entries" on a package, then an entry. Saving
selects a new revision and requests a publication; the page shows whether the
public catalog already serves the selected revision. A save made against a
head that another editor has replaced is rejected with the text kept;
"Unpublish" and "Republish" change only visibility, and "Restore" selects an
earlier revision's content again. If the page reports that publication could
not be started, nothing is lost. The same operations are available to the
operator credential under `/workshop/api/admin/wiki/entries/<entryId>`.

**Generated pages.** The WikiSummaryAgent writes the Wiki pages of a package's
characters and Worldbook entries from its released source
([design](../architecture/wiki-datasets-and-workshop-publishing.md#parallel-summarization-and-automatic-publication)).
It runs only for a package the target's `workshop-wiki-generation` flag
admits (Flagship, evaluated with `packageId`; off by default), and only once
the target has all of:

1. A published Wiki SDK commit. The SDK is its own repository, cloned to
   `third-party/daoyuan-wiki-sdk`; the commit must be on its `main`.
2. `providers` rows and one `agent` row in the `WorkshopWikiAgentSettings`
   object (Cloudflare's Durable Object data studio), the `agent` row naming
   the provider, the model and the published commit as `sdk_revision`.
3. The provider's `WIKI_AGENT_KEY_*` entry in the
   [`WIKI_AGENT_KEYS` dictionary](../architecture/workshop-cloudflare-runtime.md), or the environment's Wiki
   AI Gateway. Set the environment's Worker variable `WIKI_AI_GATEWAY_ID` to the
   gateway to use. Configure the active third-party provider's credential on that
   gateway. Native Anthropic uses `ai-gateway-anthropic` and an official model ID,
   such as `claude-opus-5-6`. `ai-gateway` accepts catalog and Workers AI models.

Preview evaluations use the Wiki generation entry point and the same routing as
ordinary generation. Each third-party gateway request sets `cf-aig-no-wholesale: true`.
Missing credentials cause the request to fail. Workers AI models have their own billing.
The admin Agent settings endpoint reports the effective gateway for gateway access.
Older provider rows and in-flight snapshots can contain a `gateway` field. The
runtime selects the gateway from the Worker variable. Renaming it requires updating
that variable in the target deployment. [Cloudflare billing and credential rules](https://developers.cloudflare.com/ai-gateway/features/unified-billing/#prevent-unified-billing-fallback-for-byok-third-party-providers)

Before rolling back to a Workshop Worker that predates `ai-gateway-anthropic`,
select a provider row and model ID supported by that Worker.

```bash
pnpm -s daoyuan storage wiki-sdk publish --target preview --commit <commit>          # Plan the upload
pnpm -s daoyuan storage wiki-sdk publish --target preview --commit <commit> --apply  # Archive, trusted files, manifest last
pnpm -s daoyuan wiki generate --target preview --package <packageId>                 # Plan: runs, lanes, entries kept
pnpm -s daoyuan wiki generate --target preview --package <packageId> --apply         # Start the runs
pnpm -s daoyuan wiki generate --target preview --package <packageId> --entry <entryId> --apply
```

Each applied generation command logs its client request ID before sending it.
If the response is lost, rerun the same command with that
`--client-request-id` to recover its original runs. The CLI includes the ID
in the debug command for a failed request. Replay requires the Workshop
release with generation operation receipts. Earlier deployments ignore the
header and apply their usual entry-eligibility checks again.

`GET /workshop/api/admin/wiki/agent-settings` shows the decoded settings and
whether the key is set. The package generation flag gates all work. With it on,
`wiki generate` plans one run per eligible release, including yank fallbacks.
A run can carry forward images when writing settings, credentials or the SDK
are unavailable. A lane records a readiness failure for entries that still
need writing. Explicit proposal generation checks the writer before admission.
An automatic run writes only entries eligible for selection (no document yet, or an Agent-written
one whose source is older or yanked); `kept` counts the rest by reason
(`human`, `hidden`, `newer_source`, `unchanged_source`, and `in_progress` for an
entry another running run is already writing). An Agent-written entry whose
kind, name, Worldbook keys and text are unchanged since its document, so that
only its images or other fields differ, takes the new release's images and
source without a model call. Accepted documents are selected and
published as they arrive, so a rerun after a partial failure writes only what
is still missing. With the flag on, a release publication, a yank, a
withdrawal and their restorations start the same runs automatically.
Selecting another SDK commit or model changes later runs only and needs no
deployment; publications are never replaced, so moving back means naming the
earlier commit.

For a failed run, expand **Generation runs** to see the configured model and
each entry's reason. A completed Workflow can still have failed entries.
Search Workers Logs by run ID for `wiki.generation_lane` and the corresponding
`workshop.failure` records. The lane's `failedByReason` counts appear in the
`observe_wiki_generation_lane` warning under `error.cause.counters`. For an
unclassified failure, open the Workflow with that execution ID and check the
group's `write:wait` event. Provider messages can contain private input.
For `tool_choice_unsupported`, verify the native Anthropic request sends
`tool_choice.type = auto` for Opus 5.6 before retrying. An
`image_refresh_timeout` occurs before the model call. Check the lane's
numbered refresh steps for the affected batch. Earlier runs retain their
original reasons, including `turn_failed` and `interrupted`.

For a fresh summary of an existing page, select the entry in the Wiki
administration queue and choose **Regenerate**. The run can generate a
proposal for a human-authored page. Open it under **Generation runs** to
compare the current and generated summaries. **Use generated summary**
saves a new editorial revision and requests publication. It changes only
the summary of an existing page. If the head changed after the comparison
loaded, reload and review it again before confirming.

For the SDK's writing evaluation, use the Preview generation command above
with the package and entries bound to each case. Check the planned release
against the case before starting. Compare the selected documents with their
source entries in the Workshop editor, and record the lane outcomes and
measurements with the evaluation results.

**Builtin references in the Wiki SDK.** The Agent reads builtin content from
`references/builtin/` in the SDK, not from the Wiki. After the generated
catalog changes, write the tree into the SDK checkout, commit it there,
publish that commit and select it:

```bash
pnpm -s daoyuan wiki export-references                    # into third-party/daoyuan-wiki-sdk
pnpm -s daoyuan wiki export-references --out <checkout>
```
