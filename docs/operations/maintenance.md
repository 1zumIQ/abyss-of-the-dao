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
The commands, like `daoyuan assets images`, reach `@daoyuan/data` and
`@daoyuan/card-data` through the bindings in
[`tooling/data-operations`](../../tooling/data-operations/README.md); the logic
stays in the two packages, which depend on neither the App manifest nor the CLI.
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
| `version generate [--apply]` | Manifests, lazy loaders, character pools and opening projections. It refuses to rewrite an existing exact Manifest unless that version is passed to `--allow-historical` after review. A newly registered card publishes a single-core v2 Manifest (see [card manifests](#card-manifests-and-entry-groups)). |
| `version build [--apply]` | `build:data` (version-artifact check, catalog/search/term-index data, the Wiki's applause registry copy). The Wiki reads catalog, search and Modal data from the published Datasets, not from this build. It requires committed timestamp inputs or an explicit `SOURCE_DATE_EPOCH`. |
| `version validate [--version <x.y.z>]` | Registration, catalog policy, generated freshness, unchanged committed exact sources and Manifests, and the card's Manifest, pools and opening recognition; lists the wider gates it does not run. |

## Card manifests and Entry Groups

Each card supplies one required `daoyuan.core` and optional
[built-in DLCs](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#570-ownership).
Edit membership in the [DLC resources](../../packages/content/src/workshop-identity/preinstalled-dlcs)
and register new files in the [loader](../../packages/content/src/workshop-identity/bundles.ts).
Core owns the remaining entries. The CardManifest lists stable IDs, source
bindings and default switches, and the Entry Groups players browse and switch
them by. The cards listed in `CARD_MANIFEST_V1_CORE_VERSIONS`
(`packages/card-data/src/manifests/build/reviewed-source-plan.ts`) shipped v1
Manifests with components and generated Workshop Regex. Their bytes and hashes
are history, so generation keeps reproducing them exactly; never add a version
to that list. Every other registered card publishes a v2 Manifest without
components or generated entries.

Entry Groups come from the reviewed identity facts. In
`packages/card-data/src/manifests/build/builtin-entry-registry.json` an entry's
`componentId` names the first group that lists it, and the optional
`additionalEntryGroupIds` lists further groups. A group's name and description
come from the reviewed definitions in `reviewed-source-plan.ts`. Grouping never
changes ownership, switches or installed packages. A group without members
is omitted.

The exact `source.json` is also the registered card source that in-place
replacements of built-in entries read their originals from
(`@daoyuan/card-data/source-originals`); each original is verified against its
Manifest binding. A card registered with `--character-pools` also needs a
matching [character-pool DLC release](./workshop-cli-authoring.md#official-character-pool-dlc).
Publishing it is a separate, authorized Workshop write; `bump` never performs
it.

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
namespace. Publish them after the generated catalog changes, from a
full-history checkout with the changes committed. The
[Wiki Dataset runbook](./wiki-datasets.md) owns the commands.

**New game version: publish, then deploy.** Registering a version remains a
Content change and a Wiki deployment. Commit the registration and generated
catalog, publish its Dataset to the target and confirm with `wiki status` that
it is published, and only then deploy the Wiki that registers it. Wiki lists a
builtin Dataset only when it both registers the version and finds it in the
catalog.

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
