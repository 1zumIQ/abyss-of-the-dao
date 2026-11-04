# ADR: Retire the Workshop Vercel target and Workflow DevKit path

> Status: Implemented locally. Date: 2026-10-20.
>
> Amends [vinext, R2, and Cloudflare Workflows for Workshop](./2026-07-30-workshop-vinext-cloudflare.md) sections 0 and 4, [Vitest and Workflow testing](./2026-07-19-vitest-and-workflow-testing.md) sections 3–5, and the Workshop development command list in [Monorepo, Turborepo, and Multi-Zones](./2026-07-16-monorepo-turborepo-multi-zone.md).
>
> Current owners: [project structure](../architecture/project-structure.md) and [Workshop Cloudflare runtime](../architecture/workshop-cloudflare-runtime.md).

## Context

The Cloudflare migration kept Vercel as a buildable historical provider and reference, never as a concurrent serving environment, runtime fallback, rollback target, or Workflow handover. Cloudflare serves Workshop Preview and Production; Vercel deployments hold no formal-domain traffic.

The retained target no longer described a working platform. Its Queue and notification adapters threw or returned `UNAVAILABLE`, so Registry metadata requests could never drain there. Workflow DevKit (WDK) must see each step call in the workflow body, so publication kept a hand-written copy of the shared orchestration. That copy had drifted: it ran Registry seal and commit as one step and never refreshed consumer pages. The default Workshop `test` still ran eight Local World suites against it.

## Decision

1. Cloudflare is Workshop's only platform. Every `#workshop/provider/*` import resolves to its Cloudflare leaf; `cloudflare-development` still selects the local Queue leaves. The Vercel provider leaves, the Vercel Blob runtime adapter, the WDK workflow and step functions, and the WDK-only proxy route class for `/.well-known/workflow/**` are removed. `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER` stays an explicit, fail-closed build selection that accepts only `cloudflare`, and deployment commands keep their `<action> <provider> <target>` shape.
2. The shared orchestration and operations used by the Cloudflare Workflow entrypoints are the only publication and validation implementation. Direct orchestration and operation tests carry the WDK unit-test cases, including resumption of shipped V1 step results, fence binding, bounded asset concurrency, and fail-closed future inputs. The Workers entrypoint suites remain in `test:workflow:cloudflare`.
3. Node-hosted tooling cannot use Worker bindings. Operator CLIs (`db:bootstrap-admin`, `db:grant-*`, `registry:adopt-current:*`) and the authoring profilers run with `--conditions=workshop-node`, which selects the tooling-owned `pg` pool leaf for `#workshop/provider/database`. Workers, Vite, Vitest, TypeScript, and module-boundary graphs all resolve the Cloudflare leaf. Vitest, the e2e auth fixture, and `register-cloudflare-workers-stub.mjs` give Node fixtures the same `cloudflare:workers` stub. All of them read `DAOYUAN_ENVIRONMENT`; `VERCEL_ENV` no longer selects Workshop behavior.
4. Workshop drops `dev:vercel`, `build:vercel`, `preview:vercel`, `deploy:{prepare,publish,check}:vercel:*`, `deploy:vercel:*`, `verify:next-build-budgets`, `verify:http-semantics`, `test:e2e:public-production`, and `test:workflow`, plus `vercel.json`. The root drops `dev:workshop:vercel`, `workshop:deploy:*:vercel:*`, and `test:workflow`. Root `dev:vercel`, `build:vercel`, and `verify:vercel` keep their Wiki, Scripts, and Check IP paths and exclude Workshop. `test:e2e:workshop-cloudflare-preview` keeps the shared public-route HTTP and browser assertions that the Next harness also used.

## Retained on purpose

- Codecs, run-ID schemas, and shipped step-result readers stay unchanged; database rows that recorded WDK run IDs still decode.
- `registry:adopt-current:*` kept its legacy read-only Vercel Blob source in Workshop tooling, with the target passed explicitly instead of through `VERCEL_ENV`. It was deleted on 2026-11-03 with the Registry history adoption modules.
- The artifact WAF tooling keeps its `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=vercel` firewall branch for the existing Vercel project, which is why the `vercel` CLI stays a development dependency.
- Cloudflare preparation still deletes a stale generated `src/app/.well-known/workflow` tree, and lint still ignores it, because existing checkouts may hold one from an earlier Vercel build.
- Registry's `publishRegistrySnapshot` combinator was left for a separate Registry change, which has since removed it. The Registry step service now exposes only the seal and commit steps the Cloudflare Workflow runs.

## Compatibility and operations

No persisted, HTTP, or cross-process contract changes. Cloudflare Workflow instances, step names, and retry policy are unchanged. This change does not create, modify, or delete Vercel projects, deployments, settings, or firewall rules; restoring Vercel delivery would need a new decision.

## Consequences

One orchestration and one provider closure remain, and the default Workshop gate runs only suites that describe the deployed runtime. The `workflow`, `@workflow/vitest`, `flags`, and `@flags-sdk/vercel` dependencies leave the lockfile. Node operator tooling now depends on the explicit `workshop-node` condition, and unit-test type checking uses minimal Workers declarations in `cloudflare-runtime-test-globals.d.ts`, as it already did for R2.
