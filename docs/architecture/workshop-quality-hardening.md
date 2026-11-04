# Workshop Quality and Release Gates

Package extraction acceptance follows the [capability-package specification](./capability-package-boundaries.md): a capability includes its state, UI, services, repositories and tests, with explicit runtime entries and independent verification. App pages/routes/configured entrypoints bind the established Workshop package operations. Dedicated App-owned features are also valid cohesive owners; shared mechanisms and page behavior may have separate owners without duplicating state or rules. Database retains one schema/migration/transaction owner, and cross-capability atomicity must survive extraction. This target does not claim the current package inventory already meets it.

Current stable contracts live in [project structure](./project-structure.md), [schema evolution](./schema-evolution.md), [runtime](./workshop-cloudflare-runtime.md), and the owning content/Registry/preview/Auth specifications. The completed review/remediation journey is retired; its surviving safeguards remain normative here.

## Delivery safety

Ordinary code work/build/check never authorizes push/deploy/release/migration/reset/provider apply. Exact-target recovery uses verified environment/resource counterparts, quiescence, persistent read-only fence/control/advisory lock, checkpointed compatible Worker, paginated object purge/readback, approved migration and signed Registry/probes before fence release. Workshop shipped: append migrations, retain reachable historical bytes/readers, never reuse shipped version/SQL identity. Prelaunch empty-data/rebaseline remediation is completed history, not current exception.

Vercel deploymentEnabled is fail-closed with only dev auto-Preview, main blocked and explicit nested-branch tests. Existing deployments/runtime state are not stopped by config. Cloudflare independent Workers Builds does not restore GitHub Quality. CDN assets release only by an explicit `daoyuan scripts release --channel <preview|prod> --apply` (or `daoyuan scripts publish --channel <preview|prod> --apply` for a built package or promotion) with purge/public-byte verification. Secrets/origin/keyring/targets never enter Git/log/fixture/output; dotenv/isolated environment runner preserves exact JSON rather than shell-eval parsing.

## Runtime and data invariants

Route adapters use concrete owning query/operation leaves, complete non-type static closure and explicit exports. Ordinary reads exclude publication execution, native normalization, Registry write, maintenance/editor/Tavern/Worker/WASM. One business owner implements each behavior; no request-service/runtime/factory chains or copied facades.

Public projections only read materialized verified Registry and frozen content; no request-time dynamic second Catalog/Neon index. Selective Draft/report reads validate actual selected bytes/identity and do not claim full unseen hash. Full submission/publication/replay verifies raw canonical identity/signature/closure. Database permission/status/lease/fence/CAS remains current; cache/provider status never becomes authority.

Bounded browser JSON/RSC aggregate, draft/image/quota/archive/Index/closure/snapshot budgets and deterministic offline artifact drift protect real boundaries. Local private snapshot/proposal/body stays browser memory. Real Worker cancellation/watchdog/generation prevents stale application. Host apply has one writer/source CAS/exact target readback, retains partial failure and terminal acknowledgment rather than false timeout success. Unrelated roots/providers must not receive heavy native/build/client execution closure.

## Verification

Narrow observable behavior/security/data-integrity tests precede full check. Full `pnpm check` covers typecheck/lint/unit/Resolver/Workers/complete graph. Database schema/current-lineage/rebaseline verification runs explicitly and nondestructively; migrated SQL/baseline remains immutable. The default `build:cloudflare` validates emitted static client dependency closures and Worker constraints; Cloudflare production fixtures cover HTTP and browser behavior. `verify:local` additionally runs audit, drift and browser navigation, and is enforced by pre-push with full final exit status. `DAOYUAN_VERIFY_VERCEL=true` (shell before root `.env.local`) appends the Wiki, Scripts, and Check IP Vercel build and fresh .next graph/trace checks; Workshop has no Vercel artifact. Explicit `verify:vercel` always validates that separate artifact family.

Browser acceptance covers Cookie/OAuth on real main origin, exact framework history/RSC, mobile focus/keyboard/layout, private upload/download, reviewed publication/retry/cache/Queue, and real Tavern install/partial recovery. Fixture/unit/build success is not actual provider/device/deployment evidence. Store only safe finite failure identifiers; expected errors remain local and user-consented raw-error reporting has a final privacy gate.

Tests assert public routes/roles/labels/focus/cookies/messages/storage/results and exact values only when external/accessibility/security/persistence contracts. Avoid private helpers/mock choreography/source text/CSS exact-value tests. Architecture tools may assert real module/entry/runtime/transitive graph contracts. Do not delete surviving invariant tests to silence failure; remove obsolete behavior tests only with the owning behavior removal.
