---
feature: non-production-overdesign-trim
status: delivered
updated: 2026-08-05
branch: release
commits: 8f7f28027..f905f9b5d
---
# Non-Production Over-Design Trim

## Report

**What was built** — The non-production over-design backlog was trimmed across four fronts. (1) A new `packages/cloudflare-waf` package owns the fingerprint engine (`stableSerialize`, canonicalization, rule/preservation fingerprints), the parameterized Cloudflare WAF rules toolkit, and the WAF client; the wiki and workshop firewall stacks keep their rule sets, emergency data, plan functions, and sync orchestration as thin app wrappers, and the scripts CDN cache rules consume the shared `stableSerialize`. (2) The database migration safety suite consolidated its plumbing into `migration-plumbing.ts`: one identity preflight SQL superset plus an `asserts`-predicate target guard, single journal read SQL and DDL constants, one exact-match journal assert, a shared PG17 apply-script builder (fixing the rebaseline verifier's hardcoded `5min/15min` timeouts), and shared server-version/catalog/NOT-NULL readers — with all evidence gates (preflight, catalog verifier, provenance pins, concurrency suite) kept and routed through the shared core. (3) Tooling CLIs unified on cac via `tooling/cli` (`@daoyuan/cli/parse`): 11 hand-rolled parsers migrated with preserved per-site usage strings, duplicate/`=`-form rejection, `--help` exit behavior, and idempotent repeated-flag semantics (repeated flags resolve to the last occurrence). (4) Test infrastructure: one shared workflow step-service double with unified vitest interception; `createNextNavigationMock` covering all 36 wiki `next/navigation` mock sites; `renderWithProviders`/`provider()` shared render helpers; a Redis provider harness (env gate, client construction, cleanup) plus glob-based provider-test discovery; and de-restated mocks — the lore search tests now stub only the provider resource boundary while running the real substring search/ranking, and the applause quota header derives from production constants and the real Beijing-day reset.

**Verification** — Root gate `pnpm check` 42/42 tasks PASS (incl. `validate:module-boundaries`, 3232 production sources); workshop unit 3346, wiki 1403 passed/34 skipped, scripts 361, workflow 8/8, workers 7/7, all fresh on the delivered tree. DB gates: `db:check`, `db:verify-rebaseline`, `db:verify-current-lineage`, and `db:verify:pg17` (Docker PG 17.10, both verifiers `equivalent: true`) PASS. Independent review found two criticals — repeated-flag array accumulation silently inverting apply/dry-run, and spec criteria drift — both fixed in `f905f9b5d` and re-reviewed to approval.

**Journey log**
- cac's `parse(argv, { run: false })` skips its own unknown-option and required-value checks — the shared helper must implement them (raw-args scan) plus numeric coercion back to strings; mri turns repeated flags into arrays, so last-occurrence normalization is required to keep historical idempotent/last-wins behavior.
- `@workflow/vitest` bundles workflow steps with its own esbuild that cannot see Vite aliases and derives step identities from the runtime tree paths — a symlinked source tree loses those identities (8 workflow tests fail); the cpSync snapshot is a hard constraint, not removable.
- The module-boundary checker's area model forbids cross-area fixture sharing (registered private `build` area vs unregistered `testing` dir) in both directions without test-support entry + alias registration — the v52 fixture merge (T11) was intentionally dropped and the constraint recorded in the spec.
- The wiki/workshop firewall engines were already mutually divergent in one debug key (`conditionGroups` vs `groups`) — unifying to `groups` changes wiki fingerprint byte output; safe only because fingerprints are never persisted and all comparisons are same-version runtime.
- React 19's `createElement` typing rejects provider elements whose props require `children`; a `provider(Component, props)` factory that omits children cleanly solves the shared render-helper API.

## [S1] Problem

The repo's non-production code (tooling, verification tooling, test infrastructure, fixtures) contains verified duplication and over-engineering:

- The WAF/firewall stack is duplicated across wiki and workshop: `cloudflare-waf-client.ts` 96% identical (2×138 lines), the rules core (`cloudflare-waf-rules.ts`) has ~375 identical lines, and the config fingerprint engine (`stableSerialize`, `canonicalCondition`, field whitelists, `canonicalizeFirewallRule`, three fingerprint functions) is duplicated twice plus a third `stableSerialize`/fingerprint copy in `apps/scripts/tooling/script-cdn-cache-rules.ts:217-230`. This violates the AGENTS.md two-consumer rule.
- The database migration safety suite duplicates plumbing 2-4×: identity preflight SQL (4 variants), journal read SQL (3 byte-identical + 3 near-identical), journal DDL (3), `verifyRecordedJournal` (3), migration apply loops (3, two of them psql-script re-implementations in the PG17 verifiers), `readServerVersion` (2 near-identical), `readWorkshopCatalogFromPostgres` (2 identical), NOT-NULL count query (2), and `verify-rebaseline-postgres17.ts` hardcodes timeout literals instead of `workshopMigrationTimeouts`.
- The workflow integration harness has double wiring: whole-`src` `cpSync` + generated tsconfig/package.json, a custom resolveId plugin with three match strategies, and two near-identical globalThis `Symbol.for` step-service doubles.
- ~11 hand-rolled CLI argument parsers with no shared framework.
- Mocks restate production algorithms: `detail-route-prefetching.test.tsx:54-80` re-implements substring matching/tier scoring/ranking inside a `vi.mock`; `applause-embed-auth.test.tsx:50` hardcodes production quota constants (`r=200;t=14400`).
- Per-file boilerplate: 36 wiki test files hand-mock `next/navigation` with no shared render helper; 5 wiki Redis provider tests each re-implement an env-gated describe + connection/cleanup; `run-redis-provider-tests.ts` hardcodes the 5-file list.
- The v52 fixture plan exists twice (`v52-partial-source-plan.fixture.ts`, `v52-partial-manifest.fixture.ts`).

Item 1.1 of the report (module boundary checker) is already delivered on this branch (commit `8f7f28027`); Playwright is already a single minimal project. Both are excluded from this pass.

## [S2] Design

### S2.1 Shared WAF package `packages/cloudflare-waf`

New workspace `packages/cloudflare-waf` (name `@daoyuan/cloudflare-waf`, ESM, explicit subpath exports — no root barrel). Consumers: wiki, workshop, scripts (3 delivery units — satisfies the AGENTS.md rule). Contents:

- `./fingerprint`: `stableSerialize`, `canonicalCondition`, `unexpectedRecordFields` + field whitelists (`RULE_FIELDS`, `ACTION_FIELDS`, `MITIGATE_FIELDS`, `RATE_LIMIT_FIELDS`, `CONDITION_GROUP_FIELDS`, `CONDITION_FIELDS`), `unexpectedManagedRuleFields`, `canonicalizeFirewallRule`, `firewallRuleFingerprint`, `rawFirewallFingerprint`, `firewallPreservationFingerprint`, and the `FirewallCondition` / `FirewallRule` / `FirewallRuleUpdate` types. Moved from `applause-firewall-config.ts:141-282` / `artifact-firewall-config.ts:124-291`. App configs re-export the types and keep their rule data and plan functions.
- `./waf-client`: the `CloudflareWafClient` class, parameterized by `appRoot` and the wrangler `--filter` (the only two diffs between the wiki/workshop copies).
- `./rules`: shared core moved from `cloudflare-waf-rules.ts` — `wireString`, `wireStringSet`, `cloudflareWafExpression(rule, pathCondition)`, `translateManagedRule`, `cloudflareWafRuleInput`, `cloudflareWafRuleFingerprint`, `cloudflareWafPreservationFingerprint`, `decodeManagedCloudflareWafRule`, `planCloudflareWafRules`, `decodeCloudflareWafResponse`, `decodeCloudflareWafRulesetResponse`, response/error schemas, and the phase/host/rate-limit constants. Verified by diff: the two current `planCloudflareWafRules` implementations are identical (both preserve emergency active state), so the core is parameterized only by data — per-app `ruleRefByName` map, `managedRefs`, `emergencyRefs`, desired rule set, and the path-condition strategy function (wiki `CLOUDFLARE_PATHS_BY_VERCEL_REGEX` set-membership vs workshop strict-wildcard).

App-local (genuinely diverged, stays in apps): rule definitions (5 vs 4 rules, rate limits 60/30 vs 50), rule names, emergency data, sync scripts (rollback recovery vs initial-empty-config handling), `set-artifact-emergency.ts`, `retire-applause-global-limiter.ts`.

`apps/scripts/tooling/script-cdn-cache-rules.ts` imports `stableSerialize` from the package and drops its private copy; `cacheRuleFingerprint` becomes a one-liner.

Behavior parity is the contract: the existing fingerprint/plan tests in both apps stay and pass, exercising the shared engine through the app wrappers.

Amended (review F3): the `unexpectedManagedRuleFields` unexpected-fields key was unified to `groups` (the workshop name) — the old wiki engine emitted `conditionGroups`, so wiki `firewallRuleFingerprint` strings differ from the pre-refactor byte output. Safe because fingerprints are never persisted and every comparison is same-version runtime (desired vs current at sync time); no test asserts the old key. The engine tests remain in the two app suites (which exercise the shared code through the wrappers); no duplicate package-level suite was added per the AGENTS.md no-over-testing rule (review F2).

### S2.2 Migration suite shared plumbing

New internal module `apps/workshop/tooling/database/migration-plumbing.ts` (single consumer: workshop tooling; stays in-app, not `packages/*`). It consolidates:

- Identity preflight: one SQL text + one `assertWorkshopMigrationIdentitySafe` guard merging `safe-migration-runner.ts:70-81,161-178`, `remote-preflight.ts:93-124,287-302`, `remote-catalog-verifier.ts:88-95,330-339`.
- Journal: `createJournalSql`, `readJournalSql`, journal zod schema, `readRecordedJournal`, `verifyRecordedJournal` (merging `migration-contract.ts:72-82` copies, runner/preflight/catalog-verifier reads, `current-lineage-verifier.ts:205-232`, and the pg17 pairs).
- PG17 apply script builder: `buildPostgres17MigrationApplyScript` merging the two psql-script loops (`verify-current-lineage-postgres17.ts:125-181`, `verify-rebaseline-postgres17.ts:294-353`), sourced from `workshopMigrationTimeouts` — this fixes `verify-rebaseline-postgres17.ts:331-334` hardcoding `5s/5min/30s/15min`.
- `readServerVersion`, `readWorkshopCatalogFromPostgres`, and the NOT-NULL constraint count query (each 2 copies → 1).

Evidence gates stay untouched in behavior: `remote-preflight.ts`, `remote-catalog-verifier.ts`, `database-catalog-reference.ts`, `postgres17-concurrency-suite.ts`, `draft-storage-postgres17.ts` — they route their SQL/guards through the shared module only. The safe-migration-runner keeps its session-based apply loop: it drives node-postgres with `$1` parameters and an advisory lock, which the docker-exec psql channel cannot express; the psql-style verifiers share a script builder instead (recorded constraint).

Acceptance: zero duplicated copies of the listed SQL texts, guards, and verifier functions (grep-verifiable); `db:check`, `db:verify-rebaseline`, `db:verify-current-lineage` (including `db:verify:pg17`) and the migration unit suites stay green.

### S2.3 CLI argument parsing with cac

`cac` (^6.7.14) registered in the root pnpm catalog and declared only in consuming workspaces. Migrated sites (hand-rolled parsers only):

- wiki: `sync-applause-firewall.ts:435-455`, `verify-route-runtime-boundaries.ts:10-13`, `generate-redis-scripts.ts:133`, `retire-applause-global-limiter.ts:133`
- workshop: `sync-artifact-firewall.ts`, `grant-role.ts:126`, `bootstrap-admin.ts:138`
- scripts: `publish-script-assets.ts:85`, `sync-script-cdn-cache.ts:84`, `release-script-assets.ts:113`, `run-streaming-perf-compare.ts:604`

Zod-positional sites (`workers-builds.ts` ×2, `run-wrangler.ts:402-407`) are already declarative and stay as-is. Contract: exact flag names, defaults, positionals, exit behavior, and dry-run/apply semantics are preserved; `--help` remains truthful. Acceptance: each migrated script's `--help` output and existing tests pass; no hand-rolled `process.argv` loop remains at migrated sites.

### S2.4 Workflow test harness simplification

- One shared double file `apps/workshop/tooling/testing/workflow-step-service.ts` replacing `publication-workflow-step-service.ts` (52 lines) and `validation-workflow-step-service.ts` (32 lines); exports install/reset/get for the publication, registry-publication, and validation step services via the same `Symbol.for` globalThis pattern. The two doubles are structurally identical except type imports.
- `vitest.workers.config.ts`: collapse the three-strategy resolveId plugin to the shared double. The relative `./step-service` interception must remain (Vite aliases cannot match relative imports — documented constraint); the absolute-path and `@/` strategies fold into it or plain aliases.
- `vitest.workflow.config.ts`: same shared double in the runtime tsconfig paths + the vitest alias. The whole-`src` snapshot mechanism is required because `@workflow/vitest` bundles workflow step dependencies with its own esbuild that cannot see Vite aliases (documented in the existing plugin comment). Replacement attempt: a symlinked `runtime/src` (real tree, no copy) with the shared double as a real file — kept only if the 8 `*.workflow.integration.test.ts` tests pass with identical workflow identities; otherwise retain the `cpSync` snapshot and record the constraint.
- Update the 8 workflow + 3 workers test files' double imports; delete both old double files.

### S2.5 Shared wiki test utilities

- `apps/wiki/tooling/testing/mock-next-navigation.ts`: `mockNextNavigation(overrides)` producing the common `vi.mock('next/navigation')` body (defaults + per-site overrides). Migrate all 36 wiki test files that hand-mock `next/navigation` to one-liners.
- `apps/wiki/tooling/testing/render-with-providers.tsx`: `renderWithProviders` composing the production provider stack (Nuqs + CatalogData + Modal + RouteModal + Preferences + Toast) with per-test overrides; migrate test files that currently hand-assemble that stack.
- `apps/wiki/tooling/testing/redis-provider-harness.ts`: env-gated `describeRedisProvider(envFlag, name, suite)` factory + shared connection/cleanup helpers; migrate the 5 `*.provider.test.ts` files; `run-redis-provider-tests.ts` discovers `*.provider.test.ts` by glob instead of a hardcoded 5-file list.

### S2.6 Mock de-restating

- `detail-route-prefetching.test.tsx`: the `vi.mock('@/modules/catalog/lore/client')` re-implements substring normalization, tier scoring, and hit ordering (`:54-80`). Replace with a mock that stubs only the I/O boundary (e.g. `importActual` + stub of the store/cache call) so the real search/rank logic runs; delete the re-implementation.
- `applause-embed-auth.test.tsx:50`: replace the hardcoded `RateLimit: '"applause-day";r=200;t=14400'` with the production `APPLAUSE_QUOTA_POLICY` / period-end helpers (the sibling `AuthClientComposition.test.tsx` already does this).

### S2.7 v52 fixture merge (amended)

Attempted but NOT merged: the boundary checker's area model blocks cross-area fixture sharing — a merged fixture would have to live in either `card-manifests/build` (registered private area, cannot import the unregistered `contracts` codec) or `card-manifests/testing` (unregistered, cannot import the registered `build/source-builder` plan type) in either direction. Test-support registration plus a new path alias would be required for a ~60-line fixture. The two fixtures also have distinct roles: the source plan is builder input, while the manifest is a pinned encoding artifact (its `contentHash`/`sourceBinding` hashes are the contract the hash/integrity tests verify — deriving it from the builder would make those tests circular). Both files stay as-is; no test-support registration added.

### S2.8 Boundary config and docs

- `tooling/verification` entries for the new workspaces (`packages/cloudflare-waf` and its consumers wiki/workshop/scripts) — package entries derive from `package.json` exports; add workspace entries with correct allowed edges.
- `docs/architecture/project-structure.md`: record the two new workspace additions (cloudflare-waf package; cac in the pnpm catalog). No RELEASE-CHANGELOG entry (internal tooling only). No hardening-doc changes (evidence commands unchanged).

## [S3] Out of Scope

- The two giant hand-written test engines: `client-store.test.ts` (2,723 lines) and `AuthClientComposition.test.tsx` (2,043 lines) — deferred by user decision.
- `write-admission-model.ts` oracle (638 lines) and `legacy-three-key-write` fixture — policy-endorsed in `docs/architecture/schema-evolution.md` §5; left as-is.
- `postgres17-concurrency-suite.ts` (794 lines) and `draft-storage-postgres17.ts` — documented evidence gate E-DB-003; dedupe around them only.
- `database-catalog-reference.ts` sha256 pinning and `remote-preflight`/`remote-catalog-verifier` merge — evidence gates, kept.
- Any production code, WAF rule definitions/limits, sync-script behavior, migration-contract phase policy, `packages/schema` envelope, PGlite harness, and `validate:runtime-env` parser.

## Tasks

- [x] T1: Create `packages/cloudflare-waf` with the fingerprint engine, parameterized waf-client, and rules core — acceptance: `./fingerprint`, `./waf-client`, `./rules` exports exist; engine behavior proven green through both app suites (covers: S2.1)
- [x] T2: Migrate wiki firewall stack (config types/data, rules, client, sync) onto `@daoyuan/cloudflare-waf` — acceptance: wiki firewall tests green; fingerprint behavior unchanged (wiki fingerprints differ only by the documented `groups` key unification, see S2.1) (covers: S2.1; depends: T1)
- [x] T3: Migrate workshop firewall stack (incl. `set-artifact-emergency.ts`) onto the package — acceptance: workshop firewall tests green; emergency semantics unchanged (covers: S2.1; depends: T1)
- [x] T4: Migrate `apps/scripts/tooling/script-cdn-cache-rules.ts` to the shared `stableSerialize`; delete its private copy — acceptance: scripts CDN tests green; private copy gone (covers: S2.1; depends: T1)
- [x] T5: Create `apps/workshop/tooling/database/migration-plumbing.ts` and route runner/preflight/catalog-verifier/pg17 verifiers through it; delete duplicated SQL/guards/verifiers; `verify-rebaseline-postgres17` uses `workshopMigrationTimeouts` — acceptance: grep shows single copies of each listed SQL text/function; `db:check` + `db:verify-rebaseline` + `db:verify-current-lineage` + `db:verify:pg17` green (covers: S2.2)
- [x] T6: Register cac in the root pnpm catalog and migrate the 11 hand-rolled CLI parsers, preserving flags/behavior — acceptance: all migrated sites compile, `--help` smoke passes, per-app tests green, no `process.argv.slice(2)` loops remain (covers: S2.3)
- [x] T7: Merge the two workflow step-service doubles into one shared double; collapse the workers resolveId plugin; unify the workflow config interception; try symlink runtime, keep snapshot only if needed — acceptance: 8 workflow + 3 workers tests green; old double files deleted (covers: S2.4)
- [x] T8: Add `mockNextNavigation` + `renderWithProviders` wiki test utils and migrate the 36 `next/navigation` mock sites and provider-stack renders — acceptance: zero remaining inline `vi.mock('next/navigation')` bodies; wiki unit suites green (covers: S2.5)
- [x] T9: Add the Redis provider harness and migrate the 5 provider tests; runner discovers tests by glob — acceptance: 5 provider tests use the harness; runner list no longer hardcoded (covers: S2.5)
- [x] T10: De-restate `detail-route-prefetching.test.tsx` (stub I/O only) and `applause-embed-auth.test.tsx` (import production constants) — acceptance: no substring/tier/score re-implementation and no hardcoded quota literal remain; suites green (covers: S2.6)
- [ ] T11: Merge the two v52 fixtures into one module and update consumers — acceptance: one fixture file; consumers green (covers: S2.7)
- [x] T11a: v52 fixtures — NOT merged; documented boundary constraint (covers: S2.7) — acceptance: amendment recorded with the boundary analysis
- [x] T12: Add boundary-checker entries for the new workspaces and update `docs/architecture/project-structure.md` — acceptance: `pnpm validate:module-boundaries` green; doc lists new workspaces (covers: S2.8)
- [x] T13: Run full verification: root `pnpm check` (42 tasks), app typecheck/lint/test suites, workflow/workers suites, `db:check` + db verify gates — acceptance: all green; baseline failures marked PRE-EXISTING (covers: S1, S2.1-S2.8; depends: T1-T12)

## Verification notes

- Regression surface is large: do not re-run heavy suites on review unless evidence is stale.
- PG17 gates (`db:verify:pg17`) require Docker; verify locally once, mark PRE-EXISTING if the host lacks Docker.
