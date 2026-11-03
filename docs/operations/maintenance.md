# Game version maintenance

Use this guide to add or update DaoYuan game versions: exact cards, version
registration, catalog inputs, images and generated data. The
[README](../../README.md) covers project structure, development, validation and
releases; the [contribution guide](../../CONTRIBUTING.md) owns engineering and
commit conventions.

## Adding a game version

The example uses `5.3.0` / `v53`. `VERSION_DEFINITIONS` in
`packages/content/src/versioning/definitions.ts` is the single version source:
`catalog` selects each Wiki series input, `catalogPolicy` owns publication/default/
latest-term policy, and `cards` owns exact identities and capabilities.

1. Save the complete exact card at `data/cards/5.3.0/source.json` and create series
   inputs `data/catalog/versions/v53/{term-summaries.json,images.json,cover.png}`
   under `packages/data`. Overrides, extraction settings and image
   sidecars remain shared catalog inputs.
2. Register exact SemVer cards oldest first, with names/aliases, series, reviewed
   Manifest profile/ancestry and character-pool/opening capabilities. Existing
   capabilities require no consumer version arrays or manual loader edits.
   New protocols/content differences still need implementation and review.
   Preserve old exact inputs/identities. Same-series patches retain the series key;
   update only its selected `coreVersion` (v54 currently selects 5.4.2).
3. Run `pnpm generate:versions` to generate Manifest/lazy imports/pools/opening
   projections, then `pnpm build:data` and `pnpm validate:catalog-versions`.
   Runtime uses `@daoyuan/data/server`; do not restore public datasets or
   `/api/datasets` compatibility paths. Review opening support per exact card.
4. Refresh `images.json` from the registered upstream snapshot (v53 uses
   `https://raw.githubusercontent.com/YttriumCarbide/Daoyuan/main/images.json`).
   Preserve its complete ImageIndex v2. Catalog projects character images into
   Character artifacts and sect images into exact-title Lore artifacts through
   the shared managed-image manifest. Required replaced images go in
   `$historyImages.<version>.<portraitType>.<character>` in overrides, after current
   images, ordered/deduplicated. Synchronize images and regenerate data.

```bash
pnpm -s daoyuan assets images sync --versions v53
pnpm -s daoyuan assets images verify --versions v53
pnpm -s daoyuan assets images sync --versions v53 --apply
```

`sync` without `--apply` is a dry run: it reads and verifies target CDN objects
without uploading or writing manifests. `verify` additionally downloads every
selected source and variant and checks its SHA-256; it fails when anything would
upload or the manifest would change. `sync --apply` updates `image-assets.json`;
`--force` re-encodes. Profile migrations must inspect all registered versions and
authorize actual R2 writes separately:

```bash
pnpm -s daoyuan assets images sync --all
pnpm -s daoyuan assets images verify --all
pnpm -s daoyuan assets images sync --all --apply
```

`sync --apply` and `daoyuan assets images clean --apply` are distinct external
writes. No build, CI or deployment runs them automatically. Each command prints
one JSON result; see the [operations CLI](../../README.md#operations-cli).

The legacy scripts remain shims over the same operations:
`pnpm sync:images:r2 --versions v53 --dry-run [--verify-content]` plans or
verifies, `pnpm sync:images:r2 --versions v53` writes, and
`pnpm sync:image:clean [--apply]` cleans.

5. Generate/review summaries with `pnpm generate:term-summaries --version v53 --no-llm`
   or the explicitly authorized external-LLM variant without `--no-llm`.
   Output belongs to the series `term-summaries.json`; reviewed entries can be locked.
6. When publication is intended, add the series to `catalogPolicy.published` and
   run `pnpm validate:versions`. Change `default` or `termIndexLatest` only when
   explicitly required; both are independent and must be registered/published.
7. `pnpm build:script` generates only published version term indexes; latest uses
   `termIndexLatest`. Never commit `apps/scripts/public/scripts/*/latest/`.
8. Complete data/version/type/lint/test/script/site validation. Follow the
   [README release guidance](../../README.md#contributions-and-releases) for
   authorized Preview and Production publication.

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
and commit the generated changes. Production release keeps its existing
clean-worktree preflight.
