# Structural refactoring progress

Historical record of the 2026-10-20 simplification work below. Its completed tasks
do not establish completion of the later capability-package migration. Current
target ownership and completion criteria are defined in [capability package
boundaries](docs/architecture/capability-package-boundaries.md); current workspaces
are recorded in [project structure](docs/architecture/project-structure.md).

Branch: `refactor/overnight-2026-10-20` (from `dev-cf` at `160266d5c`).

Iteration: 21

## Baseline

Recorded 2026-10-20 on a clean tree (README "Core checks"):

| Command | Result |
| --- | --- |
| `pnpm check` (typecheck, lint, `validate:module-boundaries`, `test:unit`, `test:resolver-wasm`, `test:workflow:cloudflare`) | pass — 43/43 (static) and 35/35 (tests) Turbo tasks |
| `pnpm build:cloudflare` | pass — 5/5 Turbo tasks |
| `pnpm validate:catalog-versions` | pass |
| `pnpm peers check` | pass — no peer issues |

Pre-existing failures: none.

Not run (out of scope for refactoring verification; need databases, browsers or
remote providers): `pnpm verify:local` e2e/database steps, Vercel verification.
The Husky pre-commit hook runs `pnpm check:affected` on every commit.

Search note: `apps/workshop/.tmp/workflow-vitest` holds ~1,243 copied files;
exclude hidden directories (use `git grep`) when counting callers.

## Checklist

Paths are relative to the repository root; `W` = `apps/workshop/src`. Ordered by
priority (breadth of use, recurring change cost, competing ownership). Survey
leads are unverified until promoted to a task.

1. [x] Publication ↔ Registry publication seam — issues → T1, T2, T3 (all DONE) — `W/modules/publication/server`,
   `W/modules/registry/server/publication`. Leads: obsolete `publishRegistrySnapshot`
   (→ T1); duplicated runtime-component resolution in
   `publication/server/runtime-configuration.ts:47-79` and
   `registry/server/publication/runtime.ts:63-82`; unimplemented port types in
   `publication/server/persistence.ts:349-427`.
2. [x] Workshop runtime environment and public-origin resolution — issue → T4 (DONE) —
   `W/platform/runtime-environment`, `W/platform/providers/cloudflare/runtime-environment.ts`,
   `W/platform/blob/server/r2-runtime-config.ts`, `W/modules/publication/server/runtime-config.ts`,
   `W/modules/registry/server/materialized-read-runtime.ts`, `W/modules/dymod/server/key-environment.ts`.
   Leads: one-member `WorkshopRuntimeEnvironmentVariable` parameter; environment→trust
   mapping and public Blob origin parsing written three times.
3. [x] Admin route gate pipelines — issues → T5 (DONE), D1 (decision: gate order). Zone flag `=== 'true'` repeated at ~37 entry points is a fixed fail-closed contract re-checked on purpose; not a task. — `W/app/workshop/api/admin/**`, `W/modules/administration/server`,
   `W/modules/notifications/server/handlers.ts`, `W/app/workshop/api/_lib`. Lead: five
   gate copies with differing step order (order change is externally visible).
4. [x] Workshop identity and publisher administration — issue → T6 (DONE) — `W/modules/identity/{server,domain}`.
   Lead: `manage_roles` checked in service and persistence; pass-through request service.
5. [x] Admin query/URL codecs — reviewed, no substantiated problem: page URLs and the shipped API URLs are separate contracts with different strictness (API accepts `limit`/`schemaVersion`; pages pin `limit` 50 and reject repeated keys); the page codecs changed once since 2026-07-01, so sharing one codec would couple two contracts for a change cost that has not occurred. — `W/modules/administration/{routes,ui/data}`,
   `W/app/workshop/[locale]/(site)/(private)/admin/_lib`, `W/modules/client-data/domain/keys.ts`.
   Lead: each list query encoded/decoded in four places.
6. [x] Workshop authoring — issues → T7, T8, T9 (DONE). Not taken: `WorkshopDraftToolApi` interface + default table is a compiler-checked pair whose `import type` keeps the shared runtime helper free of API value imports; merging saves little. — `W/modules/authoring` (272 files). Leads: package-id split
   (`mod:<publisher>.<name>`) re-implemented in `authoring/server/draft-diff.ts:57-77`,
   `validation/domain/submission-content.ts:315-333`, `review/server/transport.ts:120-127`
   (grammar owner `content/domain/manifest.ts`); mutation-failure classification
   repeated in `authoring/ui/api/request.ts` and `image-upload.ts`; 27-member
   `WorkshopDraftToolApi` declared twice; dead `ASSET_PATH_CONFLICT_MESSAGE`,
   `DASHBOARD_STAT_ITEMS`, `projectAuthoringDraftResolutionCandidate`.
7. [x] Workshop local preview → T10 (DONE) — `W/modules/local-preview` (202 files). Lead:
   `PACKAGE_RELEASE_*` diagnostic severities defined in both
   `domain/installed-package-recognition.ts` and `domain/actual-state.ts`.
8. [x] Workshop validation and workflow dispatch → T11 (DONE, first step; remainder noted) — `W/modules/validation`,
   `W/platform/workflow-dispatch`. Lead: `workflow-dispatch/persistence.ts:311-323`
   re-implements the validation snapshot lineage check.
9. [x] Workshop review, moderation, content and content-diff → T12, T14 (DONE) — `W/modules/{review,moderation,content,content-diff}`.
   Leads: package lock/ownership sequence duplicated in moderation
   `drizzle-persistence.ts:107-165` and `drizzle-release-persistence.ts:101-149`; dead
   `OPENING_VALUE_LABELS`.
10. [x] Workshop shell UI and client data — behaviour difference, not duplication → D2 — `W/modules/shell/ui`, `W/modules/client-data`.
    Lead: access-gate 403 classified differently in three client classifiers.
11. [x] Registry snapshot trust admission and reads → T13 (DONE) (trust admission: 3 sites with distinct error contracts/inputs — not taken) — `W/modules/registry/{domain,server}`
    (non-publication), `W/modules/monitoring/server/registry-readiness.ts`. Leads: trust
    admission repeated in four readers; `ARTIFACT_CONSUMER_LIMIT` mirrored as a Lua literal.
12. [x] Workshop access gate and proxy — reviewed, no substantiated problem: the static `config.matcher` literal must stay literal for Next/vinext and `W/proxy.test.ts:584-605,713-716` cross-checks it against the route classifiers; the duplicated `.md` path pair is a low-value 3-file change — `W/modules/access`, `W/proxy.ts`.
13. [x] Workshop cleanup lanes and assets → T14 (DONE) — `W/modules/cleanup`, `W/modules/assets/server`,
    publication `cleanup-service.ts`. Lead: dead `updateLockedUsage`.
14. [x] Notifications across Wiki and package → T15 (DONE) — `packages/notifications`,
    `apps/wiki/src/modules/notifications`. Lead: reminder ordering implemented twice.
15. [x] Wiki and package auth → T16 (DONE) — `packages/auth/src`, `apps/wiki/src/modules/auth`.
    Lead: test-only `getConsumerPolicy`, redundant persistent DPoP policy guard.
16. [x] Catalog search ranking — reviewed, not taken: the substring switch literals equal `CATALOG_SEARCH_MATCH_TIER` and are pinned by `substring-search.test.ts:36-47`; importing the contract would pull zod/versioned-envelope into the client `@daoyuan/catalog/search/substring` closure, so a fix needs a new leaf for little payoff — `packages/search`, `packages/catalog/src/search`,
    `apps/wiki/src/modules/catalog/search`. Lead: tier literals instead of
    `CATALOG_SEARCH_MATCH_TIER`.
17. [x] Wiki composition layer and lore directory → T17 (DONE) — `apps/wiki/src/app/composition`,
    `apps/wiki/src/modules/catalog/lore`. Lead: uncontrolled `LoreDirectory` path used only by tests.
18. [x] Wiki preferences, gallery and modal → T18 (DONE) — `apps/wiki/src/modules/catalog/{gallery,modal,preferences}`,
    `packages/catalog/src/modal`. Lead: preference re-sanitising effects.
19. [x] Embed protocol and Scripts Workshop integration → T19 (DONE) — `packages/catalog/src/embed`,
    `apps/scripts/src/modules/workshop`, `apps/scripts/src/platform`.
20. [x] Applause — reviewed, no substantiated problem (route `methodNotAllowed` wrappers delegate to one handler; the two `retryAfterSeconds` functions parse vs compute) — `apps/wiki/src/modules/catalog/applause`, `packages/catalog/src/applause`,
    Scripts applause widget (Redis/Lua contracts are review-only).
21. [x] Locale parsing across apps — reviewed, not taken: the four parsers differ in trim/lowercase/prefix rules on public inputs (`lang="zh_CN"` Widget attribute, `zh ;q=1` headers); unifying would change accepted input — `packages/i18n`, `apps/check-ip`, `apps/scripts/src/platform/embed`.
22. [x] Catalog data Workshop projections — reviewed, no substantiated problem (only unused type/loader re-exports from the entry) — `packages/catalog-data/src/workshop`.
23. [x] Wiki providers and platform — reviewed, not taken: the empty `platform/providers/index.ts` exists as a registered boundary `entryFile`; removing it is a 2-file config shuffle with no behavioural payoff; condition variants are real — `apps/wiki/src/platform`.
24. [x] Deployment tooling — duplicated Workers Builds helpers → D3 — `apps/{wiki,check-ip}/tooling/cloudflare/workers-builds.ts`,
    `W/../tooling/{database,deployment}` (compatibility guards are review-only).
25. [x] Verification tooling and e2e → T20 (DONE) — `tooling/verification`, `tooling/dev`, `e2e/`.

## Tasks

### T1 — Remove obsolete `publishRegistrySnapshot` combinator

- Status: DONE — `8e0e65855`
- Anti-pattern: 8 (dead/obsolete path) and 4 (pass-through).
- Paths: `W/modules/publication/domain/execution.ts:753-756` (interface member,
  documented "Historical WDK step"), `W/modules/registry/server/publication/release-steps.ts:480-487,603`
  (implementation: `sealRegistrySnapshot` then `commitRegistrySnapshot`),
  `W/modules/registry/server/publication/service.ts:102`,
  `W/modules/publication/workflow/operations.test.ts:68,217`,
  `W/modules/registry/server/publication/service.test.ts` (16 call sites).
- Callers/owner: no production caller (`git grep`). Cloudflare Workflow operations
  call `sealRegistrySnapshotOperation` and `commitRegistrySnapshotOperation`
  (`publication/workflow/operations.ts:290,314`) as separate durable steps. The WDK
  workflow that used the combinator was removed by ADR
  `docs/decisions/2026-10-20-retire-workshop-vercel-target.md`, which defers this
  removal to "a separate Registry change".
- Costly change today: every change to the Registry step-service contract must keep
  a third, unused entry point and its mock in sync; tests exercise the combinator
  rather than the two steps production runs.
- Repair: delete the interface member, implementation and service export; type
  `claimReleaseRequest` input as `PublishRegistrySnapshotWorkflowStepInput`; Registry
  service tests call a test-local helper that runs seal then commit (identical
  semantics to the removed combinator), keeping every assertion.
- Acceptance: `publishRegistrySnapshot` has zero references in `apps/`; the Registry
  step service exposes exactly the operations the Cloudflare Workflow runs; all
  previously asserted behaviours still asserted.
- Result: before — three Registry publish entry points (seal, commit, combinator)
  plus two mocks of the unused one; after — two, matching the Workflow steps.
  `git grep publishRegistrySnapshot apps packages` is empty; the 12 Registry service
  test call sites run seal then commit via a test-local helper with unchanged
  assertions; the ADR's deferred-removal note is updated. Full baseline suite green.

### T2 — Resolve Registry publication runtime from the publication components

- Status: DONE — `782f6f7f7`
- Anti-pattern: 1 (duplicated policy) and 4 (pass-through port member).
- Paths: `W/modules/registry/server/publication/runtime.ts:49-82`,
  `W/modules/publication/server/registry-publication-runtime.ts`,
  `W/modules/publication/server/runtime-configuration.ts:47-79` (owner).
- Evidence: `resolveWorkshopPublicationRuntimeComponents` resolves publication,
  database, Blob and signing config, checks the four-way environment/trust-domain
  equality and calls `assertWorkshopPublicationSigningKeyIsolation`.
  `createWorkshopRegistryPublicationRuntime` re-resolves database, Blob and signing
  config from the same environment, repeats the identical four comparisons, and
  receives the key-isolation check as an injected `assertSigningKeyIsolation` port
  member. Its only caller is `createWorkshopPublicationRegistryRuntime`
  (`registry-publication-runtime.ts:17`); no test constructs it.
- Costly change today: a new isolated component, key-separation rule or environment
  comparison must be added in both functions, and the Registry copy silently drifts
  if missed.
- Repair: `createWorkshopPublicationRegistryRuntime` passes the resolved Blob and
  signing components plus `publicOrigin` from `resolveWorkshopPublicationRuntimeComponents`;
  the Registry runtime drops its own resolution, comparison and the
  `assertSigningKeyIsolation`/`environment`/`trustDomain` port members. The Registry
  service's own trust-domain guard (`registry/server/publication/service.ts:61-71`)
  stays as the Registry-owned invariant.
- Acceptance: one implementation of the publication runtime isolation check (was
  two); the Registry composition port carries only values it consumes; same
  environment/key validation runs before the Registry runtime is built.
- Result: before — two resolutions of database/Blob/signing config and two copies of
  the four-way isolation comparison, with key isolation injected as a port member;
  after — `resolveWorkshopPublicationRuntimeComponents` is the only resolver and
  checker, and the Registry port carries `publicOrigin`, `blob`, `signing`,
  persistence and business port only. Validation order is unchanged; the only
  difference is the message text of the misconfiguration `Error` ("Workshop
  publication runtime environment isolation is invalid"). Module boundaries and the
  full baseline suite are green.

### T3 — Remove superseded publication port declarations

- Status: DONE — `5811ff8ac`
- Anti-pattern: 8 (dead/superseded declarations competing with the live contract).
- Paths: `W/modules/publication/server/persistence.ts:349-427`.
- Evidence: `WorkshopPackageReleaseReadPort`, `WorkshopPublicationCleanupHandoffPort`
  (+ `PublicationCleanupHandoffRecord`, `PublicationCleanupHandoffResult`),
  `WorkshopPublicationCleanupPersistence` (+ `ClaimPublicationCleanupResult`) have no
  implementer, importer or test reference anywhere in `apps`, `packages`, `tooling`,
  `e2e` or `docs` (`git grep -w`); they are reachable only through the
  `publication/server/index.ts` `export *` barrel. They date from the original
  publication commit `05fc243b5` (2026-07-19). The live cleanup contract is
  `WorkshopPublicationCleanupRuntimePersistence` (`cleanup-service.ts:103`),
  implemented by `drizzle-cleanup-persistence.ts`.
- Costly change today: a reader changing cleanup persistence finds two interfaces
  with the same method names (`claimBatch`, `freezeItemDestination`) but different
  shapes and must discover which one is real; the barrel exports both.
- Repair: delete the six unused declarations and any imports left unused.
- Acceptance: publication server declares one cleanup persistence contract;
  `git grep -w` for each removed name returns nothing; typecheck/lint/tests green.
- Result: before — two cleanup persistence interfaces and two never-implemented
  ports exported from the publication server barrel; after — one live contract.
  80 lines and three now-unused type imports removed; full baseline suite green.

### T4 — One owner for `DAOYUAN_ENVIRONMENT` parsing and deployment mapping

- Status: DONE — `dda2309b8`
- Anti-pattern: 5 (one-value parameter), 4 (binding layer) and 1 (strict
  deployment mapping copied three times).
- Paths: `W/platform/runtime-environment/index.ts`,
  `W/platform/providers/cloudflare/runtime-environment.ts`,
  `W/platform/blob/server/r2-runtime-config.ts:80-92`,
  `W/modules/publication/server/runtime-config.ts:47-58`,
  `W/modules/registry/server/materialized-read-runtime.ts:96-121`,
  `W/modules/administration/server/cleanup-request-service.ts:100-104`.
- Evidence: every platform function takes `variableName: WorkshopRuntimeEnvironmentVariable`,
  whose only member is `'DAOYUAN_ENVIRONMENT'`; the Cloudflare provider leaf exists
  only to bind that constant, and two callers bypass it with the string literal.
  The strict rule "variable required; `production` → production, anything else →
  preview" is written inline in R2 config, publication runtime config and
  materialized Registry runtime (the lenient variant already lives in platform).
- Costly change today: adding or renaming a deployment target or the variable means
  editing the platform module, the provider binding, two literal call sites and
  three inline ternaries that must agree for storage/trust isolation.
- Repair: platform owns `WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE`, the bound
  read/resolve functions and a strict `requireWorkshopDeploymentEnvironment`; the
  provider leaf re-exports them (the `#workshop/provider/*` seam stays per ADR
  2026-10-20); the three strict callers use the shared mapper inside their existing
  try/catch so their own error types and `variableName`s are unchanged; the two
  literal callers use the bound functions.
- Acceptance: one definition of the variable name (was 4 spellings), one strict and
  one lenient deployment mapper (strict was 3 inline copies), no `variableName`
  parameter; error classes and messages seen by callers unchanged.
- Result: `platform/runtime-environment` defines the variable once and exports
  `readWorkshopRuntimeEnvironment`, `resolveWorkshopRuntimeEnvironment`,
  `resolveWorkshopDeploymentEnvironment` (lenient) and `requireWorkshopDeploymentEnvironment`
  (strict); the provider leaf is a 9-line re-export keeping all 29 alias importers
  unchanged; R2, publication and materialized Registry config share the strict
  mapper inside their existing try/catch. 6 files, net −33 lines; full suite green.
  Not changed: the three `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` schemas differ in
  accepted values (bare origin vs content-base URL), so unifying them would change
  validation; the Vite build adapter `shared-runtime-environment.ts` serves shared
  packages and is a separate contract.

### T5 — Route handlers reuse the shared request-shape predicates

- Status: DONE — `4d4b2c010`
- Anti-pattern: 1 (duplicated HTTP request-shape rule).
- Paths: `W/app/workshop/api/_lib/http.ts:172-182` (owner, 25 importers),
  `W/app/workshop/api/registry/dymod-keys/_lib/handlers.ts:52`,
  `W/app/workshop/api/review/publications/_lib/read-handlers.ts:46`.
- Evidence: the dymod-keys handler re-implements `hasNoQueryParameters`
  (`searchParams.size === 0`, same accept set as the shared `max(0)` schema) and the
  review publications read handler re-implements `hasNoRequestBody` byte-for-byte
  while already importing other helpers from `@/app/workshop/api/_lib/http`. The
  shared module's imports (zod, browser-json, cache-headers) are already in both
  routes' closures. `modules/notifications/server/handlers.ts` keeps its copies:
  a module may not import route `_lib` code, and no platform owner exists yet.
- Costly change today: tightening the "no query / no body" request contract (for
  example rejecting a bare `?` or chunked empty bodies) silently misses these copies.
- Repair: delete the two local functions and import the shared ones.
- Acceptance: route code under `W/app/workshop/api` has one definition of each
  predicate; behaviour unchanged; focused route tests and full suite green.
- Result: route code has one definition of each predicate (was two each); the
  notifications module copy remains for the dependency-direction reason above.
  Full suite (including module boundaries) green.

### T6 — Publisher administration authorizes once, inside the transaction

- Status: DONE — `42d42cf74`
- Anti-pattern: 7 (redundant re-validation) / 1 (one authorization rule, two owners).
- Paths: `W/modules/identity/server/publisher-administration-service.ts:51-53` and its
  five read methods; authoritative owner `W/modules/identity/server/drizzle-publisher-administration.ts`
  (`readCurrentAdmin`, lines 146-182, first statement of every read at 754, 810, 828,
  873, 941; `lockMutationContext` line 351 for mutations).
- Evidence: the service calls `requireWorkshopCapability(actor, 'manage_roles')` on the
  request-time actor snapshot for reads only; persistence then re-reads profile
  status and active role grants inside the same transaction and calls the same
  `requireWorkshopCapability`. `readActor` derives the snapshot from the same profile
  status and grants, and the handler pre-parses every query with the same schemas,
  so the pre-check can only differ from the in-transaction check in a
  grant/revoke race (where the transaction state is the correct answer). The
  integration test "stale active actor → `PROFILE_BANNED`" already proves
  persistence is the effective gate. Mutations are already authorized only in
  persistence.
- Callers: production — `api/admin/_lib/handlers.ts`, which composes
  `createWorkshopPublisherAdministrationService` directly; tests — the Drizzle integration
  suite (admin or stale-admin actors only).
- Costly change today: changing who may administer publishers (capability, status
  rule, or a new delegated role) means keeping two checks in agreement for reads but
  one for writes, and a reader cannot tell which is authoritative.
- Repair: drop the service-level `authorize` and its five calls; document that
  persistence owns the check.
- Acceptance: `manage_roles` for publisher administration is enforced in exactly
  one layer (persistence) for reads and writes; integration and handler tests pass
  unchanged.
- Result: before — reads checked twice (service snapshot + persistence), writes
  once; after — persistence is the single gate for both, documented on the service
  factory. 17 focused tests and the full suite green with no test changes.
  Survey leads not taken: the request service owns actor lookup and transaction
  lifecycle (a real responsibility, not a pass-through); the service's input
  re-parse is its `unknown` boundary used directly by the integration suite.

### T7 — One owner for splitting package IDs into name and publisher

- Status: DONE — `181075bdf`
- Anti-pattern: 1 (duplicated rule, already drifting).
- Paths: owner `W/modules/content/domain/manifest.ts` (package ID grammar);
  copies in `W/modules/authoring/server/draft-diff.ts:58,75`,
  `W/modules/validation/domain/submission-content.ts:319,324,331`,
  `W/modules/review/server/transport.ts:122-124`,
  `W/modules/registry/domain/snapshot-index.ts:525`,
  `W/modules/registry/domain/snapshot-verification.ts:128`.
- Evidence: five sites strip the `dlc:`/`mod:` prefix and/or take the publisher ID as
  the mod name's first `.` segment, with three different spellings
  (`split('.', 1)[0] ?? ''`, `indexOf('.', 4)` with `''` fallback,
  `slice(4, indexOf('.'))`, which drops a character when no `.` exists). Every input is
  already grammar-validated (`packageIdSchemaV1` or the dlc/mod ID regexes in the
  review lineage, submission source, Registry V3/V4 package schemas) except the
  draft-diff source read from the DB column, whose projection is decoded downstream;
  on valid IDs all spellings agree.
- Costly change today: any change to the package ID grammar (a new package type, a
  publisher ID that may contain `.`, a new separator) must be found and mirrored in
  five modules, including hashed submission content and Registry wire expansion.
- Repair: add `packageNameFromId` and `publisherIdFromModPackageId` beside
  `packageIdSchemaV1` and call them from the five sites.
- Acceptance: the grammar module is the only place that knows how a package ID
  splits; no `'mod:'.length`/`'dlc:'.length` slicing remains outside it; outputs for
  valid IDs unchanged (submission-content hash fixtures, Registry index tests,
  review transport tests green).
- Result: before — five hand-written splits in four modules with three
  behaviours on dot-less input; after — two grammar-owned helpers, no prefix-length
  slicing outside `content/domain/manifest.ts`. 381 focused tests (validation
  domain, review server, Registry domain, content domain, draft diff), module
  boundaries and the full suite green.

### T8 — One classifier for uncertain vs definitive mutation failures

- Status: DONE — `28edbcd5c`
- Anti-pattern: 1 (duplicated client rule with drifting spelling).
- Paths: `W/modules/authoring/ui/api/request.ts:65-67,142-150` (owner of mutation HTTP
  classification), `W/modules/authoring/ui/api/image-upload.ts:155-164`.
- Evidence: both decide "a 5xx response leaves the mutation outcome uncertain
  (`DraftMutationRequestError(..., uncertain=true)`) unless the code is the definitive
  `NORMALIZATION_PROVIDER_UNAVAILABLE`; otherwise raise `WorkshopAuthoringApiError`".
  `request.ts` names the rule `isCommittedMutationFailure`; the XHR upload path inlines
  `code !== 'NORMALIZATION_PROVIDER_UNAVAILABLE'`. Callers: every authoring mutation
  through `requestDecodedData`, and `normalizeImageUpload` (raw XHR for progress).
  The uncertain flag drives save-result confirmation in
  `state/draft-mutation-coordinator.ts:416,579` and `failures.ts:110`.
- Costly change today: declaring another definitive server failure (or changing the
  5xx rule) must be mirrored in the upload path, otherwise uploads ask the user to
  confirm an outcome the server already reported as failed (or vice versa).
- Repair: export `mutationFailureError(status, code, message, failureId, retryAfter)`
  from `request.ts`; both paths throw/reject its result. The upload path keeps passing
  no Retry-After (null), exactly as before.
- Acceptance: the definitive-failure rule exists once; error classes, `uncertain`,
  `code`, `failureId` and `retryAfterMilliseconds` unchanged for every status/code;
  authoring UI API tests and full suite green.
- Result: one exported classifier replaces the private `isCommittedMutationFailure`
  helper and the inline upload copy (2 files, net −4 lines). 467 authoring UI tests
  and the full suite green.

### T9 — Remove dead authoring exports (eager default-locale copy, superseded projector)

- Status: DONE — `7ca69cb47`
- Anti-pattern: 8 (dead code that competes with the live path).
- Paths: `W/modules/authoring/ui/failures.ts:73` (`ASSET_PATH_CONFLICT_MESSAGE`),
  `W/modules/authoring/ui/dashboard/DashboardOverview.tsx:70` (`DASHBOARD_STAT_ITEMS`),
  `W/modules/authoring/server/draft-resolution-preview.ts:147-155`
  (`projectAuthoringDraftResolutionCandidate`).
- Evidence: zero references anywhere in `apps`, `packages`, `tooling`, `e2e`, `docs`
  (`git grep -w`). The two UI constants freeze default-locale (English) copy at module
  load next to the locale-aware functions every caller actually uses
  (`assetPathConflictMessage(locale)`, `getDashboardStatItems(locale)`); the projector
  dates from `9d17f871d` and was superseded by the placeholder-aware candidate parse
  inside `createWorkshopDraftResolutionPreviewService`.
- Costly change today: a new caller that picks the exported constant silently ships
  English copy in the `zh` UI; resolution-preview changes must consider a second,
  unused candidate projector with different version semantics.
- Repair: delete the three exports.
- Acceptance: zero definitions/references remain; typecheck, lint, authoring tests
  and full suite green.
- Result: three exports removed (3 files, −15 lines); the misplaced doc comment
  now sits on `presentWorkshopAuthoringFailure`, which it describes. Full suite green.

### Verified backlog (from the iteration-9 verification pass; details re-checked before each repair)

- T10 (item 7, DONE — `0590fa824`) — anti-pattern 1. `PACKAGE_RELEASE_*` codes and effects
  were declared in both `W/modules/local-preview/domain/installed-package-recognition.ts`
  (owner: emits the diagnostics) and `actual-state.ts` (aggregates the verdict; its map
  is the shipped one via `domain/verdict.ts:169` → view-model). Not cross-realm or
  persisted. Costly change: a severity edit in one table silently contradicts the
  other. Acceptance: one declaration; actual-state's code array and effect map
  element-for-element identical (verified at runtime against the previous commit with
  a temporary test, then removed); 1,017 local-preview tests and full suite green.
- T11 (item 8, DONE — `e6701470a`) — anti-pattern 1 (and 6). `W/platform/workflow-dispatch/persistence.ts:310-323`
  (`failValidation`) re-implements the snapshot checks of
  `W/modules/validation/server/canonical.ts` (hash, byte length, catalog hash, and the
  five-field row-lineage comparison owned by `assertValidationSnapshotIdentityMatchesRow`,
  used by validation persistence, run reads, submission and authoring editor query).
  Platform may not depend on `validation.server` (no platform area depends on a module's
  server area; the dispatch singleton is shared with publication), and the hash checks
  need server-only crypto, so moving the whole failure writer into validation is a
  larger redesign. First step: the lineage rule — the part that changes when a lineage
  field is added — moves to a pure `validationSnapshotMatchesRowLineage` predicate in
  `validation/domain` (an allowed edge for workflow-dispatch); the server assertion and
  the dispatch check both call it. Costly change today: adding a lineage field
  (e.g. base release) silently leaves dispatch's copy checking the old set.
  Acceptance: one definition of the lineage comparison; check order and results
  unchanged (catalog hash before lineage in dispatch; same error code in the server
  assertion); canonical tests, validation integration tests and full suite green.
  Remaining (not done): hash/byte/catalog checks stay duplicated in platform until
  validation-specific dispatch writes move behind a validation-owned port.
  Result: one lineage comparison (was two); 220 validation/dispatch/editor-query tests
  and the full suite green.
- T12 (item 9, DONE — `578b56274`) — anti-pattern 1. `W/modules/moderation/server/drizzle-persistence.ts:107-165`
  (package soft-delete/restore, only caller `mutatePackage`) and
  `drizzle-release-persistence.ts:101-149` (release yank/restore, only caller at :408)
  each implement "read hint → reject impossible owner shape → lock owner profile →
  lock package row → re-check published, type and owner under the lock". The
  owner-before-package order is the cross-mutation deadlock contract. Differences are
  caller policy: the package path maps owner/type drift to an integrity failure and
  additionally requires one release row; the release path maps every miss to not
  found and needs only `packageId`; the package copy also carries one provably
  unreachable clause. Costly change today: changing lock order or the consistency
  re-check means editing two copies that must stay in step to avoid deadlocks.
  Repair: `published-package-row.ts` owns the row projection/type and one
  `lockPublishedPackage` returning found/not_found/integrity; the package caller keeps
  its release probe and mapping, the release caller maps anything but found to not
  found and compares `row.packageId`. Acceptance: one lock sequence; each caller's
  outcomes, query order and lock order unchanged (the release path's lock select now
  reads the full moderation row — same lock, more columns); moderation integration
  tests and full suite green.
  Result: one lock sequence (was two, already drifting in projection and an
  unreachable clause); 124 moderation tests including both PGlite integration
  suites and the full suite green.
- T13 (item 11, DONE — `7b4860c93`) — anti-pattern 2 (mirrored constant). In
  `W/modules/registry/server/artifact-download-metrics.ts` the per-consumer `.dymod`
  first-hop limit is declared as `ARTIFACT_CONSUMER_LIMIT = 120` (never referenced) and
  `ARTIFACT_CONSUMER_WINDOW_MS = 60_000` (used only for the `retryAfterSeconds` schema
  bound), while the limiter Lua script enforces literal `60` (EXPIRE and TTL bound) and
  `120`. The script is loaded with `createScript(...).eval` — no EVALSHA digest, no
  test pins its text. Costly change today: editing the TS limit or window silently
  does nothing (or desynchronises the retry schema from the TTL bound). Repair:
  interpolate both constants into the `String.raw` template. Acceptance: the limiter
  script's bytes are identical to before (checked by substituting the values into the
  old and new template text); the TS constants are the only source; registry tests
  and full suite green.
  Result: three Lua literals replaced by the two constants (plus a derived seconds
  value shared with the retry schema); rendered script identical in Python and Node
  checks; 501 registry tests and the full suite green.
- T14 (items 9, 11, 13, DONE — `7051151ab`) — anti-pattern 8. Unreferenced declarations, each
  re-checked with `git grep -w` across apps/packages/tooling/e2e/docs:
  `updateLockedUsage` (`W/modules/assets/server/drizzle-persistence-primitives.ts`);
  `WORKSHOP_REGISTRY_METADATA_QUEUE_BINDING` (`W/platform/registry-metadata-queue-topology.ts`;
  the binding is typed by the generated Worker `Env` and configured in `wrangler.jsonc`);
  seven schema/type re-exports in `W/modules/registry/server/materialized-query.ts`
  (importers take only `createMaterializedRegistryQuery`/`MaterializedRegistryQuery`);
  `RegistryPackageWithdrawalReservationPersistence`
  (`W/modules/registry/server/publication/persistence.ts`, a stale duplicate of the live
  `RegistryPublicationPersistence.lockPackageWithdrawalReservation` declaration in the
  same file); `OPENING_VALUE_LABELS` (`W/modules/content/domain/opening-preset-fields.ts`,
  hard-coded English labels beside the localized `openingValueLabel`). Costly change
  today: readers maintain or mistakenly reuse competing declarations (English-only
  labels, a second withdrawal-port type). Repair: delete them; move the withdrawal lock
  order documentation onto the live method so it is not lost. Acceptance: zero
  references remain; the lock-order contract stays documented; full suite green.
  Result: 5 files, net −40 lines; lock-order doc now on
  `RegistryPublicationPersistence.lockPackageWithdrawalReservation`; full suite green.
- T15 (item 14, DONE — `25ca507b1`) — anti-pattern 1. The reminder order "open polls, other
  unread, then read; reminder time (deadline once closed) descending; id ascending" is
  implemented in `apps/wiki/src/modules/notifications/server/rules.ts:210-228`
  (`compareNotificationReminders`, used by `consumer.ts:159` for discovery) and
  `packages/notifications/src/ui/use-notifications.ts:32-43` (`compareNotificationSummaries`,
  used at :452 for the client list shared by Wiki and Workshop). Inputs differ only in
  derivation: server `voting = closesAt !== null`, client `voting = pollCount > 0`
  (equal under `notificationContentSchema`'s poll/deadline invariant); server
  `unread = lastReadStage < stage`, client uses the server-computed `unread`. Costly
  change today: re-tiering reminders (e.g. surfacing closed polls) needs two edits in two
  workspaces or the badge list and discovery disagree. Repair: export
  `compareNotificationReminderFacts` over neutral facts from
  `@daoyuan/notifications/contracts` (already imported by both); each side keeps its own
  fact derivation. Acceptance: one tier/tiebreak implementation; `rules.test.ts`,
  `consumer.test.ts`, `use-notifications.test.tsx`, discovery ordering tests and full
  suite green.
  Result: one comparator in the package; the server wrapper and client hook only map
  their data to facts. 35 Wiki notification tests, 72 package tests and the full suite
  green. The SQL `ORDER BY` in the discovery actor stays separate (different realm).
- T16 (item 15, DONE — `6300a994d`) — anti-patterns 7 and 8. In
  `apps/wiki/src/modules/auth/dpop-consumer/server`: `getConsumerPolicy`
  (`consumer-policy.ts:21-26`) is referenced only by its test and an unused index
  re-export; `getPersistentDpopConsumerPolicy` (`consumer-registry.ts:18-24`) checks the
  id against the keys of the exhaustive `Record<ConsumerPolicyId, …>` it then reads, so it
  never returns null for a typed id. Its callers receive Zod-decoded enum ids
  (`token-exchange.ts:64` via `parseDpopTokenExchangeRequest`; `dpop-attempt.ts:66` after
  `boundDpopAttemptCodec.decode`), making their null branches unreachable
  (`consumer-not-authorized` stays reachable through the grant allowlist at :89).
  Costly change today: readers must reason about a "persistent" subset that does not
  exist and keep two lookup wrappers in step with the shared package registry.
  Repair: callers use `getDpopConsumerPolicy` from `@daoyuan/auth/server/dpop-consumer`
  directly; delete both wrappers and the unreachable branches; keep
  `DPOP_PERSISTENT_CONSUMER_POLICY_IDS` (grant claims); the identity assertion moves
  nowhere because `packages/auth/.../policy.test.ts:25` already asserts it.
  Acceptance: one policy lookup (the package's); no observable change; auth tests and
  full suite green.
  Result: 6 files, two wrappers and two unreachable branches removed; the test kept
  every policy-content assertion (the removed identity check is asserted by the
  package). 228 Wiki auth tests (3 opt-in provider tests skipped as before) and the
  full suite green.
- T17 (item 17, DONE — `397a2ce56`) — anti-patterns 2, 8 and 9. `apps/wiki/src/app/composition/lore/LoreDirectory.tsx`
  supports an uncontrolled mode (local query state, deferred query, its own substring
  ranking via `lore-filtering.ts` `filterLoreGroups`/`filterLoreEntries`/
  `loreEntrySearchMatchPriority`/`loreEntrySearchText`) beside the controlled props.
  The only production render (`LoreCatalogShell.tsx:130-141`) passes every controlled
  prop and ranks through the catalog search provider, yet the component still computes
  `filterLoreGroups` and two counts on every render and discards them. The uncontrolled
  path is reached only by `detail-route-prefetching.test.tsx:521,571` and
  `lore-filtering.test.ts:25`. Costly change today: lore ranking changes must consider a
  second, provider-independent ranking that users never see, and the directory's props
  admit two sources for the same query/result facts. Repair: `LoreDirectory` takes the
  same controlled props as `LoreMobileControls` (one shared props type; `groups` drops
  out), delete the fallback ranking functions, keep `groupRankedLoreEntries`; the two
  prefetch tests render the directory controlled (canonical links, filtered groups,
  query forwarding) while `LoreCatalogShell.test.tsx` keeps covering type-to-filter
  through the real shell. Acceptance: one query/result source for the directory and one
  lore ranking path; Wiki lore tests and full suite green.
  Result: `LoreDirectory` and `LoreMobileControls` share one controlled props type;
  four fallback ranking functions and the per-render discarded computation are gone. Tests: the deleted `filterLoreEntries` unit test covered only
  the removed fallback; the prefetch test still asserts canonical links and filtered
  rendering and now also query forwarding. 51 lore/prefetch/mobile-shell tests and the
  full suite green. (Diff: 5 files, +40/−122, net −82 lines.)
- T18 (item 18, DONE — `730c6faa9`) — anti-patterns 2 and 7 (effect-based synchronization of
  a fact that is already canonical). `apps/wiki/src/modules/catalog/preferences/client/UserPreferencesProvider.tsx`
  derives `favoriteList = sanitizeFavoriteList(stored)` and
  `defaultVersion = sanitizeStoredVersion(stored, initialVersion)`, then two effects write
  the "sanitized" values back to storage when they differ, and `toggleFavorite`
  sanitizes again. The storage owner already guarantees both values:
  `useLocalStorageState` only ever holds its typed initial value, a codec-decoded value
  (`favoriteListSchema = z.array(z.string())`; version schema requires
  `normalizeVersionKey(v) === v`, legacy values are normalized by the codec), or typed
  setter input; every published `VersionKey` normalizes to itself (checked at runtime).
  Corrupt storage is repaired by the hook's own persistence effect after it falls back
  to the initial value. So neither write-back effect can fire and both derivations are
  identities. Costly change today: a storage-format change must keep three places in
  agreement (codec, hook fallback, provider re-sanitisation/write-back), and readers
  must reason about a second repair path that never runs. Repair: use the stored values
  directly, delete both effects, `hasSameStringItems`, the toggle's re-sanitisation, and
  the then test-only `sanitizeStoredVersion` (its unit test covered only that helper;
  the codec and provider "corrupt version" tests keep covering the fallback).
  Acceptance: the codec + hook are the single normalization/repair path;
  `UserPreferencesProvider.test.tsx` (including both corrupt-storage repair tests),
  hook/codec tests and full suite green.
  Result: two effects, one helper, one re-sanitisation and one domain function removed
  (3 files); 188 preference/gallery tests — including "repairs corrupt favorites" and
  "normalizes corrupt version storage" — and the full suite green.
- T19 (item 19, DONE — `4616928e8`) — anti-pattern 1. The Scripts rule "an app origin is the
  origin of an `http:`/`https:` URL" is implemented twice:
  `apps/scripts/src/platform/embedded/external-auth-host.ts:36-44` (`normalizedHttpOrigin`,
  null on failure; used at :73 and :121 for the external Auth bridge and start-URL
  allowlist) and `apps/scripts/src/modules/catalog/applause/widget/runtime/index.ts:649-656`
  (`normalizeApplauseOrigin`, undefined on failure; used by runtime :114, element :65 and
  entrypoint :43, each followed by `?? DEFAULT_APPLAUSE_APP_ORIGIN`). Neither is in the
  public Widget barrel (`applause/widget/index.ts`), and the applause runtime already
  imports `@/platform/embedded`. Costly change today: tightening which app origins a
  Tavern-hosted widget accepts (e.g. HTTPS-only outside loopback) must be mirrored, or
  the applause surface and its external Auth bridge disagree about the same origin.
  Repair: export one `normalizeHttpOrigin` from the platform embedded module; the
  applause callers use it with their existing default (`??` treats null like
  undefined). Acceptance: one origin normaliser; external-auth and applause widget tests
  and full suite green.
  Result: one exported `normalizeHttpOrigin` (5 files); 31 embedded/applause tests, the
  Scripts build within `build:cloudflare`, and the full suite green.
- T20 (item 25, DONE — `4fe5c89f6`) — anti-pattern 1 (tooling). `tooling/verification/module-boundaries/rules.ts:661-663`
  keeps a private `normalizeProjectPath` identical to the exported one in
  `import-policy.ts:309-311`, although `rules.ts` already imports that module; boundary
  config normalization and rule checks must normalize paths identically or the
  validator mismatches areas. `colorDistance` (RGB max-channel distance) and
  `pixelIndexes` (box interior with a 2 px inset) are private in
  `tooling/verification/android-modal/display-analysis.ts:122-130,158-169` and copied
  verbatim into `e2e/android/modal-display-runner.ts:236-244,270-281` and
  `e2e/modal-paint-stability.spec.ts:334-346`, whose thresholds (18/24/40/48) are tuned
  to that same metric; both e2e files already import types from display-analysis.
  Costly change today: changing the pixel metric or inset in the analyser silently
  leaves the Android runner and paint spec measuring something else. Repair: rules.ts
  imports `normalizeProjectPath`; display-analysis exports the two pixel helpers and the
  e2e copies are deleted (the spec's `expect`-based `assertCompatibleFrames` and the
  runner's two-index `colorDistanceAt` differ and stay). Acceptance: one definition of
  each helper; verification tests, e2e typecheck/lint and full suite green (browser
  e2e runs are outside the baseline).
  Result: four copies removed (4 files); 149 verification tests, e2e typecheck/lint and
  the full suite green. Not run: the Android/Playwright browser suites themselves.

## Decisions needed

### D1 — Unify the admin request gate order (checklist item 3)

Five admin route families run the same gate steps in different orders:
publisher administration (`W/app/workshop/api/admin/_lib/handlers.ts:364-369`) is
zone → primary session → mutation boundary (Origin); cleanup administration
(`admin/_lib/cleanup-handlers.ts:279-283`) is zone → mutation boundary → session;
moderation (`admin/packages/_lib/http.ts:263-352`), notifications administration
(`W/modules/notifications/server/handlers.ts:118-135`) and card manifests
(`admin/card-manifests/_lib/handlers.ts:51-62`) differ again. A cross-origin,
unauthenticated mutation therefore receives 401 from some families and 404 from
others, and tests pin each order. One shared gate would remove five copies, but
choosing the order changes externally visible HTTP status codes, so it needs an
owner decision (security preference is usually boundary-before-session so
cross-origin probes learn nothing about session state). Not changed.

### D2 — Access-paused 403 on Workshop reads (checklist item 10)

The proxy returns 403 `WORKSHOP_ACCESS_DENIED` when Workshop access is paused
(`W/modules/access/server/proxy.ts:193,316-318`). Mutation clients present it as
"temporarily unavailable, try again" (`W/modules/shell/ui/client-http.ts:41`,
`W/modules/authoring/ui/failures.ts:122`), but the shared read client maps every 403 to
`forbidden` (`W/modules/client-data/ui/http.ts:123-134`), so an open page whose SWR
refetch hits the pause shows the caller's "no permission" copy without a Reload button
(`W/modules/shell/ui/DataFailure.tsx`) and clears cached data
(`http.ts:149`). Aligning reads with mutations changes user-visible copy and cache
behaviour, so it needs a product decision. Not changed.

### D3 — Share Workers Builds deploy-safety helpers (checklist item 24)

`apps/wiki/tooling/cloudflare/workers-builds.ts` and
`apps/check-ip/tooling/cloudflare/workers-builds.ts` carry identical
`readGeneratedConfig`, artifact-path containment, `runCommand`, artifact assertion
and environment-scrub logic (they differ in prefix lists, input schema, Wiki's
`upload` action and worker names). The natural shared home is `@daoyuan/cli`
(`tooling/cli`), but Check IP does not depend on it today, so the repair adds a
workspace devDependency and changes `pnpm-lock.yaml`. Recorded instead of done
because of the no-new-dependency guardrail.

**Resolved 2026-11-03.** The shared logic now lives in a new non-deployed package,
`@daoyuan/workers-builds` (`tooling/workers-builds`). Wiki, Check IP and the
Notification Worker take it as a devDependency. See spec §7.1 step 3 of the
[unified CLI](docs/compose/spec/workshop-cli-operator-authority.md).

## Summary

Completed at iteration 21 (wind-down threshold 25 not reached): all 25 checklist areas
are reviewed and every confirmed task (T1–T20) is DONE; none is BLOCKED. Branch
`refactor/overnight-2026-10-20` holds 20 scoped `refactor(...)` commits plus
`chore(progress)` commits on top of `160266d5c`: 70 files changed, +461/−848 lines
outside this file. No migration, schema, Wrangler, package manifest or lockfile
changed; nothing was pushed or deployed.

### Anti-patterns removed (before → after)

Duplicated rules consolidated under one owner:

- T2 publication runtime isolation: two resolutions of database/Blob/signing config and
  two copies of the environment/key-isolation check → one resolver in publication.
- T4 `DAOYUAN_ENVIRONMENT`: 4 spellings of the variable and 3 inline
  production→preview mappings → one platform owner with strict and lenient mappers.
- T5 request-shape predicates: route-local copies in two handlers → the shared helpers.
- T7 package ID split: 5 hand-written splits in 4 modules (3 behaviours on malformed
  input) → two helpers beside the package ID grammar.
- T8 uncertain vs definitive mutation failure: request helper + XHR upload copy → one
  classifier.
- T10 local-preview `PACKAGE_RELEASE_*` codes/severities: two tables → actual state
  composes the recognition module's table.
- T11 snapshot row-lineage comparison: validation assertion + inline dispatch copy →
  one validation-domain predicate (first step; see remaining work).
- T12 moderation lock order: two copies of the deadlock-relevant owner→package lock
  sequence → one `lockPublishedPackage`.
- T15 notification reminder order: Wiki server + shared hook copies → one comparator in
  `@daoyuan/notifications/contracts`.
- T19 HTTP origin normalization in Scripts: two copies → one `normalizeHttpOrigin`.
- T20 tooling: duplicate `normalizeProjectPath` and two e2e copies of the display
  analysis pixel helpers → single definitions.

Mirrored state and redundant defensive machinery:

- T6 publisher administration: reads authorized twice (snapshot + transaction) →
  persistence-owned check only.
- T13 download limiter: Lua literals mirroring unused TS constants → script
  interpolates the constants (rendered bytes identical).
- T16 DPoP consumer policies: test-only wrapper + always-true re-check with unreachable
  error branches → direct shared lookup.
- T18 Wiki preferences: provider re-sanitisation and two write-back effects that could
  never fire → codec + storage hook as the single normalization/repair path.
- T17 lore directory: uncontrolled mode with a second, test-only ranking computed and
  discarded on every render → one controlled props contract shared with the mobile
  controls.

Dead or obsolete paths:

- T1 retired-WDK `publishRegistrySnapshot` combinator; T3 superseded publication ports
  (incl. a competing cleanup persistence interface); T9 eager English-only authoring
  constants and a superseded resolution projector; T14 five unreferenced Workshop
  declarations (lock-order documentation moved onto the live method).

### Verification compared to baseline

| Command | Baseline (160266d5c) | Final (HEAD) |
| --- | --- | --- |
| `pnpm check` | pass, 43/43 and 35/35 Turbo tasks | pass, 43/43 and 35/35 Turbo tasks |
| `pnpm build:cloudflare` | pass, 5/5 | pass, 5/5 |
| `pnpm validate:catalog-versions` | pass | pass |
| `pnpm peers check` | no issues | no issues |

Every repair also passed the full suite before its commit, plus focused suites
(e.g. 1,017 local-preview, 501 Registry, 467 authoring UI, 381 domain, 228 Wiki auth,
188 preference/gallery, 124 moderation tests including PGlite integration).
Pre-existing opt-in tests (3 Upstash provider contracts) stay skipped as at baseline.
Not run, as at baseline: `pnpm verify:local` database/browser steps, Android and
Playwright browser suites, Vercel verification.

Test changes audit: assertions were only removed where they exercised deleted dead
code whose surviving behaviour is still asserted elsewhere — `publishRegistrySnapshot`
mock/assertion (T1; the type now forbids the call), the `getConsumerPolicy` identity
check (T16; asserted in `packages/auth` policy tests), the `sanitizeStoredVersion` unit
test (T18; fallback covered by codec and provider "corrupt version" tests), and the
`filterLoreEntries` unit test (T17; fallback ranking removed, shell search tests cover
filtering). Registry service and lore prefetch tests were restructured with the same
assertions (the lore test gained a query-forwarding assertion).

### Remaining blockers and decisions

- D1 — unify the admin request gate order (externally visible 401 vs 404 differences).
- D2 — align access-paused 403 handling on Workshop reads with mutations (user-visible
  copy and cache clearing).
- D3 — share Workers Builds deploy-safety helpers via `@daoyuan/cli` (needs a new
  workspace devDependency for Check IP and a lockfile change).
- Remaining work, not blocked: T11 left the snapshot hash/byte/catalog checks
  duplicated in `platform/workflow-dispatch`; removing them means moving
  validation-specific dispatch writes behind a validation-owned port (a larger
  redesign of the dispatch service shared with publication).
- Not taken after review (recorded per checklist item): admin page/API query codecs
  (separate contracts), `WorkshopDraftToolApi` pairing, registry trust-admission
  sites, proxy matcher literal, search tier literals, locale parsers, empty Wiki
  provider entry file.
