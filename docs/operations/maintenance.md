# Game version maintenance

Use this guide to add or update DaoYuan game versions: exact cards, version
registration, catalog inputs, images and generated data. The
[README](../../README.md) covers project structure, development, validation and
releases; the [contribution guide](../../CONTRIBUTING.md) owns engineering and
commit conventions.

## Version maintenance commands

`VERSION_DEFINITIONS` in `packages/content/src/versioning/definitions.ts` is the
single version source: `catalog` selects each Wiki series input, `catalogPolicy`
owns publication/default/latest-term policy, and `cards` owns exact identities and
capabilities. Exact cards live at `packages/data/data/cards/<version>/source.json`;
series inputs (`term-summaries.json`, `images.json`, `cover.png`), overrides,
extraction settings and image sidecars live under `packages/data/data/catalog`.

Every step is a `daoyuan version` command (run `pnpm -s daoyuan schema version <step>`
for flags). Each prints one JSON envelope; large diffs, provenance and reports are
run artifacts under `.daoyuan/runs/<id>/`. Mutating steps are dry runs without
`--apply`, and `--apply` writes only local files.
Use these commands for extraction and comparison; do not overwrite an existing
exact card source or hand-edit generated Manifests, loaders or pools.

| Command | Responsibility |
| --- | --- |
| `version inspect --card <png\|json>` | Digests, PNG chunk CRCs, decoded `chara`/`ccv3` agreement, name and counts. Content is parsed as data and never executed. |
| `version extract --card <file> --version <x.y.z> [--apply]` | Saves the exact decoded source bytes and the metadata-free cover (image chunks byte for byte, text chunks removed) with a provenance artifact. An identical source is reused; a differing existing source fails and is never overwritten. An older patch never replaces the series cover. |
| `version diff --from <x.y.z> (--to <x.y.z>\|--card <file>)` | Worldbook IDs/names/content/settings, Regex UUIDs/names/content and rotations, Tavern Helper scripts and card fields. |
| `version compatibility check --from <x.y.z> (--to\|--card) [--reviewed <digest>]` | Mechanical evidence: source contract, new formal name, identity uniqueness, reviewed-binding coverage, character-pool injection Regexes and pools, opening data, Regex execution modes. Facts that need judgment (dropped identities, changed pools/opening, changed scripts or extensions) are `review` items with a `reviewDigest`. |
| `version register --version <x.y.z> [--from <x.y.z>] [--apply]` | One deterministic `VERSION_DEFINITIONS` edit: exact identity from `data.name`, profile/ancestry/capabilities inherited from `--from` unless overridden (`--profile`, `--inherits-from`, `--character-pools`, `--opening`), and the series selection advanced (`--keep-selection` keeps it). A new key registers a new series. `--publish`, `--default` and `--term-index-latest` change policy only when passed. A rerun changes nothing; an existing identity is never rewritten. |
| `version images refresh --series <vNN> (--file <path>\|--fetch --revision <sha>) [--revision <sha>] [--apply]` | Compares a candidate ImageIndex v2 with `images.json`, records the source revision in its artifact and reports new image source URLs separately. `--fetch` is the only network read. |
| `assets images sync\|verify --versions <vNN>` | Managed-image work, run only when `images refresh` reports new sources (R2 reads; `sync --apply` is an authorized external write). |
| `version summaries plan --series <vNN>` | Builds a staging catalog in the run directory and lists unchanged, reusable and pending summaries. |
| `version summaries update --series <vNN> [--reviewed <file>] [--llm] [--apply]` | Reuses unchanged reviewed records, applies reviewed edits (a JSON map of record ID to summary, written as `manual`) and leaves the rest pending. Only `--llm` calls the paid provider, which needs explicit authorization. Locked and unrelated records keep their bytes. |
| `version generate [--apply]` | Manifests, lazy loaders, character pools and opening projections. It refuses to rewrite an existing exact Manifest unless that version is passed to `--allow-historical` after review. |
| `version build [--apply]` | `build:data` (version-artifact check, catalog/search/term-index data, Wiki public copies) and the Wiki Modal sync. It requires committed timestamp inputs or an explicit `SOURCE_DATE_EPOCH`. |
| `version validate [--version <x.y.z>]` | Registration, catalog policy, generated freshness, unchanged committed exact sources and Manifests, and the card's Manifest, pools and opening recognition; lists the wider gates it does not run. |

## Patch release of an existing series

Advance a series from its selected card (`--from`) to a supplied patch card
(`--to`). Read the current selection from the `catalog` entries in
[version definitions](../../packages/content/src/versioning/definitions.ts):

```bash
pnpm -s daoyuan version bump --from <x.y.z> --to <x.y.z> --card /path/to/card.png
pnpm -s daoyuan version bump --from <x.y.z> --to <x.y.z> --card /path/to/card.png --apply
```

`bump` runs the commands above in dependency order, each as its own run
(`data.steps` lists every command, its run ID, log, duration and outcome). The
plan stops after the registration plan. With `--apply` it extracts, compares,
checks compatibility, registers, generates, builds and validates. It stops with
`manual_required` (exit 3) and the exact continuation in `data.next` when:

- compatibility facts need review: review `compatibility.json`, add reviewed
  bindings to `packages/card-data/src/manifests/build/builtin-entry-registry.json`
  or accept the facts, then rerun with `--reviewed <reviewDigest>`. The digest
  accepts exactly the reported facts. A mechanical failure (for example unbound
  source entries) fails until the reviewed inputs exist. Ask the user before
  accepting removed identities whose impact cannot be determined from the evidence.
- catalog inputs are uncommitted: commit the source, cover, registration and
  generated Manifests, then rerun (see below).
- summaries need reviewed text: run `version summaries update --reviewed <file>
  --apply` (or `--llm` with authorization), then rerun.

A rerun reuses completed work: identical sources, an existing registration,
current artifacts and unchanged summaries are reported as reused, and nothing is
duplicated. Pass `--images <file> [--images-revision <sha>]` to refresh the series
snapshot; without it the snapshot and managed images are reused, with no CDN or
source sweep. `bump` never pushes, deploys, publishes, uploads to R2 or calls a
summary provider; the managed-image sync it may name stays a separate explicit step.
Review and continue the named step when the available facts and authorization allow
it; `manual_required` does not by itself require asking the user.

## New series and larger upgrades

Run the steps individually with explicit decisions: `version extract`, `diff`
and `compatibility check` against the closest registered card; reviewed identity
bindings for new or renamed entries; `version register --series <vNN> --from
<x.y.z>` with the reviewed `--profile`, `--inherits-from`, `--character-pools` and
`--opening`; a new `images.json` (`version images refresh`), summaries and, when
needed, extraction settings and overrides. Required replaced images go in
`$historyImages.<version>.<portraitType>.<character>` in overrides, after current
images, ordered and deduplicated. Then `version generate --apply`, commit the
inputs, `version build --apply` and `version validate --version <x.y.z>`. New
protocols or content differences still need implementation and review.

Publication is independent: `version register --publish` adds the series to
`catalogPolicy.published`; change `--default` or `--term-index-latest` only when
explicitly required (both must be registered and published). `pnpm build:script`
generates only published term indexes, with latest from `termIndexLatest`. Never
commit `apps/scripts/public/scripts/*/latest/`. Complete data/version/type/lint/
test/script/site validation and follow the
[README release guidance](../../README.md#contributions-and-releases) for
publication to the selected, authorized environment.

## Wiki Dataset publication

Builtin Wiki Datasets carry the generated catalog into the Wiki Dataset KV
namespace ([design](../architecture/wiki-datasets-and-workshop-publishing.md)).
Publish after the generated catalog changes, from a full-history checkout with
the changes committed: each entry names the last commit that changed its
version's card or images snapshot.

```bash
pnpm -s daoyuan wiki publish --target preview            # Plan: unchanged | new | changed
pnpm -s daoyuan wiki publish --target preview --apply    # Upload, select, start publication
pnpm -s daoyuan wiki status --target preview             # Produced, selected and published
```

`--apply` uploads the immutable resources first, then selects each new or
changed Dataset conditionally in `workshop_wiki_builtin_datasets`, then starts
one run of the Workshop publication Workflow, the only writer of the public
pointer. A rerun of identical work changes nothing. A conflict means another
selection changed since the run read it: run `status` and publish again. A
failed Workflow start leaves the selections saved; rerun the command or let the
two-hour reconciliation publish them. Publication is eventually consistent:
`status` reports the catalog once the Workflow has run. The commands need the
target's database environment (`apps/workshop/.env.database.<target>`) and
Cloudflare credentials (`apps/workshop/.env.cloudflare.<target>` or
`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_API_TOKEN`) with Workers KV Storage Edit and
Workers Scripts Edit for the Workflows API. Apply the Workshop migrations to the
target first (`daoyuan db migrate --target <target> --apply`). Production has
no namespace yet, so both commands block there until Workshop's
`wrangler.jsonc` binds one.

A Wiki whose Worker variable `DAOYUAN_WIKI_DATASET_SOURCE` is `kv` serves the
published catalog without a deployment; Preview does. A publication reaches a
page after at most the 60-second pointer cache plus the 300-second
revalidation, and on the first request after that. Set or remove the variable
on the Worker (dashboard: Settings, Variables and Secrets), not in
`wrangler.jsonc`, which local development also runs. Through the API, a
settings update of the Worker must repeat the `exports` block of
`apps/wiki/wrangler.jsonc` and inherit every existing binding. Removing the
variable returns that Wiki to the catalog compiled into its deployment.

**Workshop images for the Wiki.** A Wiki document shows a Workshop image
through the shared complete image type, whose OG resource is a derived object
beside the published image. Prepare a release's derivatives before a view or a
selected Dataset reads them:

```bash
pnpm -s daoyuan wiki images --target preview --package <packageId> --version <version>          # Plan: images and missing derivatives
pnpm -s daoyuan wiki images --target preview --package <packageId> --version <version> --apply  # Derive and store the missing ones
```

The command calls the target's Workshop as the operator
(`DAOYUAN_WORKSHOP_OPERATOR_TOKEN` or `daoyuan auth login`); the Workshop
derives with its `IMAGES` binding, in batches, until none is pending. It reports
each character and Worldbook entry's complete images, and how many images are
hosted outside the release and therefore left out. A rerun reuses every
derivative. Only a currently available release can be prepared; publication
cleanup removes a derivative with its image.

**Wiki pages of Workshop entries.** Moderators and administrators write the
Wiki page of a released character or Worldbook entry in the Workshop:
`/workshop/admin/packages`, "Wiki entries" on a package, then an entry. Saving
selects a new revision and starts a publication; the page shows whether the
public catalog already serves the selected revision, and the Wiki follows
within its freshness bound (the 60-second pointer cache plus 300 seconds). A
save made against a head that another editor has replaced is rejected with the
text kept; "Unpublish" and "Republish" change only visibility, and "Restore"
selects an earlier revision's content again. If the page reports that
publication could not be started, nothing is lost: the two-hour scheduled run
publishes whatever is selected. A package withdrawal, a yank or their
restoration starts a publication at once, and so does a release publication,
which removes an entry the new release drops. The same operations are
available to the operator credential under
`/workshop/api/admin/wiki/entries/<entryId>`.

**Generated Wiki pages.** The WikiSummaryAgent writes the Wiki pages of a
package's characters and Worldbook entries from its released source
([design](../architecture/wiki-datasets-and-workshop-publishing.md#parallel-summarization-and-automatic-publication)).
It runs only for a package the target's `workshop-wiki-generation` flag
admits (Flagship, evaluated with `packageId`; off by default), and only once
the target has all of:

1. A published Wiki SDK commit. The SDK is its own repository, cloned to
   `third-party/daoyuan-wiki-sdk`; the commit must be on its `main`.
2. `providers` rows and one `agent` row in the `WorkshopWikiAgentSettings`
   object (Cloudflare's Durable Object data studio), the `agent` row naming
   the provider, the model and the published commit as `sdk_revision`.
3. The provider's key secret (`WIKI_AGENT_KEY_*`), or the environment's Wiki
   AI Gateway for `ai-gateway` access.

```bash
pnpm -s daoyuan storage wiki-sdk publish --target preview --commit <commit>          # Plan the upload
pnpm -s daoyuan storage wiki-sdk publish --target preview --commit <commit> --apply  # Archive, trusted files, manifest last
pnpm -s daoyuan wiki generate --target preview --package <packageId>                 # Plan: runs, lanes, entries kept
pnpm -s daoyuan wiki generate --target preview --package <packageId> --apply         # Start the runs
pnpm -s daoyuan wiki generate --target preview --package <packageId> --entry <entryId> --apply
```

`GET /workshop/api/admin/wiki/agent-settings` shows the decoded settings and
whether the key is set. `wiki generate` reports why generation is unavailable
(flag off, no settings, invalid settings, missing key, unpublished SDK commit)
or one run per release: the package's highest available release, and each
older release a yank fallback writes from. A run writes only the entries the
automatic rule would select a result for (no document yet, or an Agent-written
one whose source is older or yanked); `kept` counts the rest by reason
(`human`, `hidden`, `newer_source`). Accepted documents are selected and
published as they arrive, so a rerun after a partial failure writes only what
is still missing. Each lane logs one `wiki.generation_lane` line with its
outcome counts, token usage and wall time. With the flag on, a release
publication, a yank, a withdrawal and their restorations start the same runs
automatically. Selecting another SDK commit or model changes later runs only
and needs no deployment; publications are never replaced, so moving back
means naming the earlier commit.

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

**New game version: publish, then deploy.** Registering a version remains a
Content change and a Wiki deployment. Commit the registration and generated
catalog, publish its Dataset to the target and confirm with `wiki status` that
it is published, and only then deploy the Wiki that registers it. Wiki lists a
builtin Dataset only when it both registers the version and finds it in the
catalog. Until the Wiki reads Datasets from KV (roadmap M2), deployments still
serve the generated catalog from their assets.

## Managed images

```bash
pnpm -s daoyuan assets images sync --versions <vNN>
pnpm -s daoyuan assets images verify --versions <vNN>
pnpm -s daoyuan assets images sync --versions <vNN> --apply
```

`sync` without `--apply` is a dry run: it reads and verifies target CDN objects
without uploading or writing manifests. `verify` additionally downloads every
selected source and variant and checks its SHA-256; it fails when anything would
upload or the manifest would change. `sync --apply` updates `image-assets.json`;
`--force` re-encodes. Profile migrations must inspect all registered versions and
authorize actual R2 writes separately (`--all` in place of `--versions`).
`sync --apply` and `daoyuan assets images clean --apply` are distinct external
writes. No build, CI or deployment runs them automatically. See the
[operations CLI](../../README.md#operations-cli).

## Deterministic catalog builds

Catalog `generatedAt` is the newest Git committer timestamp across the registered
card/image inputs and tracked shared catalog inputs. History follows byte-identical
renames, ignoring the move itself; an edit, including an edited rename, still
counts. Merge resolutions that change the input relative to every parent count
as edits; ordinary merges retain the source timestamp. Each merge parent is
compared with exact-rename detection, so an edit on one branch retains its date
when another branch moves that input. Rebuilding unchanged inputs must preserve
the committed catalog bytes.
Package moves previously caused timestamp-only drift in 24 files (#409), because
the lookup stopped at the new path's creation rather than its content history.

Use a full-history checkout for maintenance and Scripts releases (CI checkout:
`fetch-depth: 0`). Shallow checkouts, source exports without Git, and inputs not
yet committed require an explicit non-negative integer `SOURCE_DATE_EPOCH` in
seconds. It is a fallback only: complete source history takes precedence. A
shallow boundary is not a trustworthy input date. To reproduce committed bytes
without history, supply the canonical input epoch used for those artifacts;
another epoch intentionally changes timestamp metadata. Never use wall-clock time
or reset generated files to conceal drift. After changing inputs, commit them
before the final generation so their source commit time is available, then review
and commit the generated changes. `daoyuan version build` and `version bump`
enforce this order: they stop while timestamp inputs are uncommitted unless
`SOURCE_DATE_EPOCH` is set. Production release keeps its existing
clean-worktree preflight.
