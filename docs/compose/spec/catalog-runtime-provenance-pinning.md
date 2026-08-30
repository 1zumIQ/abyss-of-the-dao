---
feature: catalog-runtime-provenance-pinning
status: delivered
updated: 2026-08-06
branch: dev-cf
commits: 5b4237604..e13e7af3b
---

# Catalog Runtime Provenance Pinning

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — The rebaseline provenance gate no longer hashes the whole
`pnpm-lock.yaml`; it pins exactly the catalog-affecting runtime facts.
`catalog-runtime-provenance.ts` reads the resolved `@electric-sql/pglite` and
`drizzle-orm` versions from the installed package manifests and the PGlite
embedded server version is asserted live via `SHOW server_version` against the
`embeddedPostgres` pin. Adding an unrelated dependency (e.g. `next-themes`)
no longer blocks pushes, and the previously decorative runtime fields in the
reference fixture are now enforced. The fixture (`database-catalog-reference.ts`)
became a pure data module with `contractVersion: 3`, and
`serializeWorkshopPrelaunchCatalogReference` is the canonical serializer that a
byte-identical regression test pins to the committed file.

Both verifiers now share the same provenance core instead of duplicating it:
`db:verify-rebaseline` and `db:verify-rebaseline:pg17` accept `--refresh`,
which skips the runtime assertion, runs the full catalog parity, and only after
parity holds atomically rewrites the fixture's runtime section (fail closed —
a parity failure leaves the file untouched). The refresh is idempotent.

**Verification** — `vitest` provenance suite 6/6 PASS, source-text verifier
suite 3/3 PASS; `db:verify-rebaseline` PASS (`equivalent: true`);
`db:verify-rebaseline --refresh` PASS with the fixture byte-identical
(idempotent); fail-closed check (corrupted summary hash + `--refresh`) exits 1
with the fixture untouched; `db:verify-rebaseline:pg17` PASS (`equivalent:
true`), `--refresh` idempotent; workshop `tsc --noEmit`, `lint`, and
`validate:module-boundaries` (3231 sources) PASS; full workshop test suite PASS
(433 unit + 8 workflow + 3 workers files); root `pnpm check` pre-commit gate
PASS. Independent review: no critical findings; its minor findings
(serializer quoting, temp-file cleanup on write failure, test literals, pg17
chain arg forwarding, spec signature drift) were all addressed in `e13e7af3b`.

**Journey log**
- The fixture serializer is JSON-round-tripped into TS (unquote keys, single
  quotes) rather than a hand template — the fixture must be regenerated from
  the serializer, not hand-edited, or the byte-identity test fails. The first
  serializer draft duplicated the summary closing brace and mis-indented the
  rest body; regenerate via `serializeWorkshopPrelaunchCatalogReference`
  output and iterate against the byte test.
- `pnpm <script with && chain> --flag` appends the flag only to the last
  command — a two-stage chain cannot forward refresh from one invocation; the
  documented flow is `db:verify-rebaseline --refresh` then
  `db:verify-rebaseline:pg17`.
- `import.meta.url`-derived app root for `node_modules` reads must be the app
  root (two levels up from `tooling/testing`), not the repo root; pnpm symlinks
  resolve transparently through `readFile`.
- PGlite `SHOW server_version` reports the plain embedded version (`18.3`),
  so the pin is a `major.minor` prefix — normalize before comparing or
  re-pinning.
- The provenance check was duplicated verbatim in both verifiers
  (`verifyLocalCatalogProvenance`); consolidating into the reference module
  also made the `--refresh` path a single implementation instead of two.

## [S1] Problem

The rebaseline provenance gate pins the whole `pnpm-lock.yaml` byte hash
(`runtime.lockfileSha256`), while the catalog generated from the baseline
migrations only depends on three runtime facts: `@electric-sql/pglite`,
`drizzle-orm`, and PGlite's embedded PostgreSQL. The whole-file hash therefore
fires on every unrelated dependency change — e.g. commit `6b3d80571` added
`next-themes@0.4.6` and blocked the push even though all catalog-affecting
versions were unchanged — and each false positive forces a manual edit of the
`database-catalog-reference.ts` fixture, which has no supported refresh path.

Two secondary defects:

- The recorded runtime fields (`pglite`, `drizzleOrm`, `embeddedPostgres`) are
  decorative: nothing verifies them, only the lockfile byte hash is enforced.
- The provenance check is duplicated verbatim in `verify-rebaseline-catalog.ts`
  and `verify-rebaseline-postgres17.ts` (`verifyLocalCatalogProvenance`).

## [S2] Design

### S2.1 Runtime provenance contract

The `runtime` section of `database-catalog-reference.ts` becomes an enforced
contract, pinned at the granularity that actually affects catalog generation:

- `pglite`: the resolved version of `@electric-sql/pglite`, read at verify time
  from `apps/workshop/node_modules/@electric-sql/pglite/package.json`.
- `drizzleOrm`: the resolved version of `drizzle-orm`, read from
  `apps/workshop/node_modules/drizzle-orm/package.json`.
- `embeddedPostgres`: the PGlite embedded server version, verified at verify
  time by running `SHOW server_version` against the live PGlite database and
  matching the `major.minor` prefix (empirically `18.3`).

`lockfilePath` and `lockfileSha256` are removed. `contractVersion` bumps from
`2` to `3`. The `source` and `generator` pins are unchanged and stay manually
maintained — changing the catalog reader or migration lineage remains a
deliberate act.

### S2.2 Shared provenance core

`apps/workshop/tooling/testing/database-catalog-reference.ts` grows into the
fixture plus its own provenance core (single consumer set, cohesive):

- `readCatalogRuntimeProvenance(appRoot)` — reads the resolved versions from
  the app's `node_modules` package manifests; errors hint at `pnpm install`
  when a manifest is missing.
- `assertCatalogReaderProvenance(sourcePath, expectedSha256)` — asserts the
  catalog reader file hash; changing the reader stays a deliberate act.
- `assertCatalogRuntimeProvenance(provenance, runtime)` — throws with the
  exact expected/actual versions and the `--refresh` hint on mismatch.
- `assertEmbeddedPostgresVersion(serverVersion, expected)` /
  `normalizeEmbeddedPostgresVersion(serverVersion)` — match the PGlite server
  version by `major.minor` prefix.
- `serializeWorkshopPrelaunchCatalogReference(reference)` — canonical
  TypeScript serialization of the whole reference (single quotes, 2-space
  indent, `satisfies WorkshopCatalogSummary`, `as const`), byte-identical to
  the committed fixture for unchanged values.
- `refreshCatalogRuntimeReference(referenceFilePath, reference, newRuntime)` —
  atomically rewrites the fixture file with the caller-composed runtime
  (temporary file + rename, cleanup on failure); only the runtime section
  changes. It never runs before the caller has proven catalog parity (fail
  closed).

### S2.3 Verifier integration

`verify-rebaseline-catalog.ts`:

- Parses `--refresh` with the shared `@daoyuan/cli/parse` (`parseCliOptions`),
  same convention as the wiki route-runtime-boundaries verifier.
- Replaces the lockfile byte-hash check with
  `assertCatalogRuntimeProvenance` and adds the live `SHOW server_version`
  check against the embeddedPostgres pin while creating the PGlite catalog.
- With `--refresh`: skip the provenance assertion, run the full parity
  verification, and only after parity passes rewrite the reference via the
  shared refresh helper and report the new runtime evidence.

`verify-rebaseline-postgres17.ts`:

- Replaces its duplicated `verifyLocalCatalogProvenance` with the shared
  `assertCatalogRuntimeProvenance`; keeps `startLocalPostgres17` /
  `stopLocalPostgres17` usage and the no-spawn/no-secret/no-statement-timeout
  source constraints asserted by `current-lineage-verifier.test.ts`.

`db:verify-rebaseline:pg17` chains `db:verify-rebaseline && …postgres17.ts`;
pnpm appends trailing arguments only to the last command, so re-pinning from a
stale pin runs `pnpm db:verify-rebaseline --refresh` first and then
`pnpm db:verify-rebaseline:pg17`. The pg17 verifier itself also accepts
`--refresh` (idempotent) for standalone runs; the refresh is a no-op when the
pin is current.

### S2.4 Documentation

Update the provenance paragraph of
`docs/decisions/2026-07-27-workshop-prelaunch-database-rebaseline.md` from the
lockfile byte hash to the resolved-version pin plus the `--refresh` flow.

## [S3] Out of Scope

- The `source` commit/tree/journal/waterline and `generator` reader pins stay
  manual — only the runtime contract gains an automated refresh.
- The PG17 docker image digest pin (`local-postgres17.ts`) keeps its own
  mechanism; it is not moved into the reference.
- No YAML lockfile parsing and no new dependencies: resolved versions are read
  from installed package manifests, which is the actual runtime evidence.
- No CI or hook changes.

## Tasks

- [x] T1: Provenance core — add `readCatalogRuntimeProvenance`,
  `assertCatalogRuntimeProvenance`, `serializeWorkshopPrelaunchCatalogReference`,
  `refreshCatalogRuntimeReference` to `catalog-runtime-provenance.ts`; reduce
  `database-catalog-reference.ts` to the pure fixture data regenerated from the
  serializer; bump `contractVersion` to 3; drop
  `lockfilePath`/`lockfileSha256` — acceptance: new vitest proves read matches
  the committed pins, assert throws on mismatch with the `--refresh` hint,
  refresh with unchanged values is byte-identical (serializer/fixture
  consistency), and refresh rewrites only runtime while preserving
  source/generator/summary (covers: S2.1, S2.2)
- [x] T2: Catalog verifier — `verify-rebaseline-catalog.ts` uses the shared
  assert, checks `SHOW server_version` against embeddedPostgres, and supports
  `--refresh` (skip assert, run parity, rewrite after pass, report evidence) —
  acceptance: `pnpm --filter @daoyuan/workshop db:verify-rebaseline` passes;
  `--refresh` on the current tree exits 0 with no file change (idempotent) and
  prints runtime evidence; `--refresh` refuses to rewrite when parity fails
  (covers: S2.2, S2.3; depends: T1)
- [x] T3: PG17 verifier — `verify-rebaseline-postgres17.ts` uses the shared
  assert, removes the duplicated `verifyLocalCatalogProvenance` and its
  sha256/lockfile reads — acceptance: `db:verify-rebaseline:pg17` passes and
  `current-lineage-verifier.test.ts` (source-text constraints) stays green
  (covers: S2.3; depends: T1)
- [x] T4: Documentation — update the provenance paragraph of the
  `2026-07-27-workshop-prelaunch-database-rebaseline.md` ADR to the
  resolved-version pin and `--refresh` flow — acceptance: prose matches the
  implemented contract and commands (covers: S2.4; depends: T2, T3)
