# Contributing

These conventions apply to human contributors and agents. Start with
[local setup](./docs/development/local-development.md), then choose the
[checks for your change](./docs/development/verification.md#checks-by-change).
See the [documentation index](./docs/README.md) for architecture and operations.

## Authority

- For answers, reviews, diagnosis, or planning, inspect and report without editing unless asked. For changes, builds, or fixes, make in-scope local edits and run relevant non-destructive checks without pausing for approval.
- Require explicit authorization for external writes, destructive actions, paid operations, production releases, or material scope expansion.

## Sources of truth

- Before changing workspace, package, route, zone, or deployment boundaries, read `docs/architecture/project-structure.md` and `docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md`. Resolve commands, branches, projects, triggers and topology from those documents and checked-in configuration.
- Before Next.js work, read the relevant `node_modules/next/dist/docs/` documentation.
- Preserve URLs, APIs, auth/session behavior, Redis/generated-data contracts, Widget interfaces, DOM/CSS behavior, and public commands unless the request explicitly changes them.

## Architecture

- Follow [data modeling](./docs/architecture/data-modeling.md) for data flow, type and schema variants, and business rule ownership.
- `apps/wiki`, `apps/workshop`, `apps/scripts`, `apps/check-ip`, `apps/notification-worker`, and `apps/og-worker` deploy independently; never import app source across apps. An App may completely own its dedicated pages and features, with related components, state, queries, styles and tests kept together. Page-local implementation stays near the route; complete features used across routes live in `src/features`; cross-feature code is organized by its actual responsibility. Do not impose a universal layering scheme or forwarding layer.
- An independent package owns a shared capability or a cohesive boundary with concrete dependency, runtime, verification or maintenance benefits. Consumer count is not the sole criterion, and pages or directories do not mechanically become packages. Keep each capability implementation and its behavior tests cohesive, dependencies acyclic, and browser/server/persistence/runtime requirements explicit. Remove replaced implementations and obsolete forwarding entries when ownership changes. Packages never import app source; cross-workspace imports use explicit `@daoyuan/*` exports, without filesystem deep imports or broad root barrels. See the [capability-package decision](./docs/decisions/2026-10-24-capability-packages-and-domain-consolidation.md).
- `tooling/*` is non-deployed. Game inputs and generated data belong to the data packages: `@daoyuan/data` (source exports and content data) and `@daoyuan/card-data` (manifest, character-pool and opening data). Scripts owns configured Widget entrypoints, artifact assembly, and CDN release tooling; runtime implementations and their lifecycle tests belong to their complete capability packages.
- Workshop and Scripts fail closed unless their enable flag is exactly `true`. Builds/deployments never publish CDN assets; only an explicit `daoyuan scripts release --channel <preview|prod> --apply` (or `daoyuan scripts publish --channel <preview|prod> --apply` for a built package or promotion) may do so.

## Workshop import boundaries

- For the Workshop capabilities assigned to packages, pages, layouts, Route Handlers and composition helpers are delivery adapters: import concrete operations, queries, components or hooks from their owners. App-owned features may keep their complete implementation locally under the general ownership rule above. Configured bindings construct and connect operations; they do not implement business policy, state machines, repositories or workflows. Leaves are import boundaries, not mandatory service/runtime/factory layers. Routes sharing real dependencies may share an owning operation or composition leaf; avoid per-endpoint service chains, locators, facades, and full-service stubs.
- Judge boundaries by the complete non-type static import closure. Ordinary reads, status paths, pages, and APIs must not pull unrelated Publication execution/build code, executable Validation rules, Registry mutation/persistence, image normalization/native loaders, maintenance, Worker/WASM, Tavern controls, editor code, or other route-specific capabilities.
- Read, mutation, execution, preview/normalization, maintenance, and workflow paths may share domain contracts and low-level transaction, CAS, persistence, auth, and error primitives. Move behavior out of aggregate implementations; do not copy it into narrower services.
- Route-facing Client Components use concrete leaves when broad UI barrels pull unrelated pages/runtimes; renaming the barrel does not narrow its closure. Feature-owned server queries, mutations, persistence and business transactions move with their capability; database schemas, migration histories, connection and transaction mechanisms have one infrastructure owner, `@daoyuan/database`; business repositories and model/wire codecs retain their capability owners. Preserve atomic SQL fencing and cross-capability transaction boundaries. Register public entries only across strict boundaries that require them, not for every internal leaf.
- After changing route wiring, barrels, runtime composition, or public-entry policy, run `pnpm validate:module-boundaries` and focused graph checks. Registration alone does not prove a narrow closure.

## Data and production compatibility

- Before changing persisted or cross-process JSON/API contracts, read `docs/architecture/schema-evolution.md` and classify producer/storage/consumer lifecycles. Decode boundary data from `unknown` with Zod. Writers emit the current version, or the lowest down-level version registered on the lineage's codec whose bytes round-trip exactly through that lineage's own reader; no content predicate chooses a version. Sealed replay never re-chooses: hashed or signed bytes keep their recorded version.
- Workshop is released. Production schemas, migrations, public/persisted artifacts, browser/Tavern durable values, cross-realm messages, HTTP contracts, and independently deployed Workshop/Scripts boundaries are shipped history.
- Count schema versions by Production releases, not Preview iterations. A Preview-only or otherwise unshipped version is outside Production compatibility scope unless its bytes crossed another independently deployed boundary that still retains them. Before raising a compatibility finding, record the deployment target, the shipped artifact or schema version, and why old bytes can still arrive. Between Production releases, keep an unchanged lineage's version or advance it once; fold unshipped intermediate shapes into that next version and remove their readers, writers and fixtures. Verify the previous Production source and independently published Scripts/artifacts before deciding a version is unshipped. New independent lineages start at v1.
- Keep shipped SQL and migration metadata immutable; append forward migrations through the existing system. Never rebaseline Production lineage, reuse a shipped schema version for changed semantics, or remove readers merely because repository producers changed.
- Retain, verify, and normalize historical versions at the owning boundary while their bytes can reach supported readers through storage (including Neon and R2/Registry history), immutable artifacts, signed `.dymod` or ReleaseDocument artifacts, browser/Tavern storage, or independent releases. First-party page read responses may require refresh after a deployment; do not retain old endpoints or decoders solely for already-open pages or a short deployment overlap. See the lifecycle policy in [schema evolution](./docs/architecture/schema-evolution.md#21-classify-lifecycle-before-compatibility).
- Remove a historical reader once its bytes can no longer arrive, and record why in the owning lineage row: the last Production or Scripts writer of that version, the storage or in-flight bound that has since elapsed (TTL, cache freshness, sign-in round trip, best-effort session state, completed backfill), and what a straggler now meets. Do not keep expired readers for caution alone. See [retiring historical readers](./docs/architecture/schema-evolution.md#25-retiring-historical-readers).
- Same-build boundaries, whose writer and reader always come from one build artifact (a bundler `?worker` Worker, a file one tooling run writes and reads, generated data only the same package build imports), carry no Envelope, `schemaVersion`, version-numbered names or version history; still decode them from `unknown` with their Zod schemas, validating a large body whole in one realm only. See [same-build boundaries](./docs/architecture/schema-evolution.md#11-same-build-boundaries).
- Current-only contracts require proof that all bytes, references, producers, and readers switch atomically, safely regenerate, or follow the first-party page refresh policy. Session scope/content hashes alone do not retire durable browser values, iframes, Service Workers, CDN releases, or independent Scripts hosts.
- Clearing/rebaselining remote Workshop, Neon, Registry, or R2 data is destructive recovery, requiring exact-target evidence and explicit authorization.

## Language and implementation

- Use English for development documentation, records, comments, logs, API messages, validation reasons, and diagnostics. Support `en` and `zh` UI through typed i18n resources, with English as default and source for every message; Chinese interface copy belongs only in `zh`.
- Preserve authored catalog/lore/character content, Unicode test inputs, and frozen historical protocol bytes in their original language. Localize labels without renaming persisted identifiers or rewriting shipped migrations, artifacts, or fixtures.
- Keep the public URLs of the [authoring guide](./apps/workshop/public/workshop/authoring-guide.md) and [MVU field reference](./apps/workshop/public/workshop/mvu-fields.md) stable. Preserve original MVU keys and lookup names when explaining them in English.
- For Zod string limits, share the owning field limit with the editor. Count and truncate with `codePointLength` and `truncateCodePoints` from `@daoyuan/schema/text`, and bind `codePointLimit` from `@daoyuan/ui/code-point-limit` to editable controls (Creator uses `textLimit`). Native `maxlength` and JavaScript string offsets count UTF-16 units. Keep byte budgets and DOM selection offsets in their own units.
- Use repository capabilities or mature maintained dependencies for database access/migrations, schema validation, cryptography, serialization, and dependency/graph analysis. Avoid dependencies for trivial logic; register external versions in the root pnpm catalog and declare them only in consuming workspaces.
- Mobile layout bounds use viewport/root-relative units rather than fixed pixel dimensions/padding. Keep CSS selectors semantic and flat, follow BEM vocabulary, avoid utility-name collisions, and merge shadcn classes with `cn()`. Follow the [design system](./docs/architecture/design-system.md): change shared tokens and components at their owner instead of overriding them per page.

## Test contracts

- Judge overlapping tests by independent failure modes, including integration wiring, not repeated assertions alone. Preserve surviving behavior and safety coverage when removing or migrating obsolete tests; never delete tests just to silence failures.
- Behavior/component tests use role/name/label, focus/accessibility, routes/URLs/history/storage/cookies/messages, public hooks, visible loading/error states, and external effects. Do not assert source text, private helper/import names, mock choreography, private DOM, BEM classes, internal `data-*` state, or exact CSS.
- Assert exact values/copy only for external, persisted, security, accessibility, or compatibility contracts; otherwise prefer semantic state or stable visible fragments.
- Redaction tests check distinctive injected sensitive values and expected redacted fields, not ordinary words across entire logs or stack paths. Avoid repeating constraints already proven by exact result equality or claiming coverage that the test inputs never exercise.
- Architecture validators may assert module identities, entry relations, runtime kinds, and transitive dependencies using graph tooling, not source-text matching or exact module/chunk counts. Use typechecking, lint, schema checks, builds, browser tests, or visual inspection where they better prove the constraint.

## Commits, issues and pull requests

Use descriptive task branch names. Use Conventional Commits:
`<type>(scope): <summary>`. The `commit-msg` hook checks the type, the
50-character summary limit and the layout
(`tooling/verification/commit-message/check.mjs`). Write the summary as an
English imperative; add a body when the reason or impact needs explanation.

Changes driven by an existing issue must reference that issue in the commit
body. Use `Fixes #N` when the change resolves it and `Refs #N` for partial or
related work. Reference each relevant issue when a commit addresses more than
one. Changes without an existing issue do not require opening one.

```text
fix(workshop): keep pagination clear of preview dock

Fixes #29
```

`dev-cf` is the GitHub default branch and the day-to-day integration trunk.
Open task PRs against `dev-cf`; its configured builds update Preview.
Production releases use a release PR from `dev-cf` to `main-cf`. Merge it only
with explicit Production release authorization; the merge triggers matching
Production builds. Review the final commit range and relevant verification evidence
before merging, because new `dev-cf` commits become part of an open release PR.
Follow the [release scope for each target](./docs/operations/releases.md#choose-the-target); merging does not require a
Preview deployment or acceptance run.

PR descriptions explain the problem, resulting behavior and validation, and
carry the same issue references. Release PRs summarize the resolved issues.

Use repository-relative references for source files. Attach only the relevant
sanitized diagnostics or screenshots to issues and PRs. Remove personal
filesystem paths and credentials from shared evidence before posting.
Preserve issue references in squash commit messages. For already-merged changes,
add the appropriate issue references and link the
implementation commits in the release PR rather than rewriting history solely
to add issue metadata.

GitHub closes an issue when a commit containing `Fixes #N` reaches the remote
default branch, `dev-cf`. Closing keywords in PR descriptions apply only to PRs
targeting that default branch; local merges alone do not close issues. Release
PRs to `main-cf` track Production delivery. See [GitHub's linking rules](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue).

Issue closure records the integrated fix and does not require a separate
deployment acceptance step. Keep deployment status in existing release records
and reopen the issue if the same problem persists. Existing verification and release
requirements still apply.

## Verification and release

Use the [verification guide](./docs/development/verification.md) for browser tests,
local checks and builds. Follow the [release guide](./docs/operations/releases.md)
for migration ordering, Worker deployments and Scripts CDN publication.
