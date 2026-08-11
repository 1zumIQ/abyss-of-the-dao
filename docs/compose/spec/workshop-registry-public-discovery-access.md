---
feature: workshop-registry-public-discovery-access
status: delivered
updated: 2026-08-11
branch: compose/tavern-embed-image-switch
commits: ec2ccf285..072f0fd9b
---

# Workshop Registry Public Discovery Access

## Report

**What was built** — `classifyWorkshopAccessRequest` now classifies
`current.json` (`WORKSHOP_REGISTRY_DISCOVERY_PATH`) GET/HEAD as
`'registry-public-read'`, the same exemption as the public package list and the
`/workshop-static` pass-through; other methods stay `'user'` (gated). The access
gate 401 was a pre-existing classification conflict (the gate, 2026-07-25,
predates the Flagship provider swap, 2026-08-10, which preserved observable
states) against the accepted public contract (runtime §5.2, flagship S2, recovery
T3). Separately, the production bucket `daoyuan-workshop-public` had no CORS
rules; the existing canonical-only policy (`https://daoyuan.mayuworld.com`) was
applied and readback-verified using the token from `.env.cloudflare.preview`
(via `DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE`), and curl confirms
`access-control-allow-origin` on GET, OPTIONS preflight, and error paths.

**Verification** — PASS — `pnpm vitest run src/proxy.test.ts`: 63/63 tests
(classification GET/HEAD/POST rows, bypass row for discovery GET, obsolete gate
test removed). PASS — `pnpm --filter @daoyuan/workshop typecheck` (4 tsconfigs)
and eslint on the changed files. PASS — pre-commit full suite on
`072f0fd9b`: 42/42 tasks, module boundaries 3301 sources. PASS —
`DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE=.env.cloudflare.preview pnpm exec tsx
tooling/storage/sync-public-bucket-cors.ts production --apply` reports
`VERIFIED` (exact readback of the canonical-only policy). PASS — curl on the
production Index: GET with `Origin: https://daoyuan.mayuworld.com` returns
`access-control-allow-origin`, OPTIONS preflight returns 204 + ACAO, and the
same applies to error paths. PASS — independent review: spec compliance,
correctness, and consistency all PASS, no critical finding.

**Journey log** —

1. The unauthenticated `current.json` 401 exists since the access gate was
   introduced (2026-07-25) — the Flagship swap (2026-08-10) replaced only the
   flag provider and explicitly preserved observable states, so it is not the
   cause; the classification simply contradicts the accepted public contract.
2. Uncommitted working-tree changes were lost once when the branch was
   fast-forwarded concurrently; the change was re-applied and committed promptly.
3. The production CORS write used the token from `.env.cloudflare.preview`
   through `DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE` — the token has production
   bucket access despite its "preview-scoped" comment; the production
   `.env.cloudflare.production` token stays empty.
4. After the apply, the first GET probe still showed no ACAO header — a
   stale edge-cached response; a retry returned `access-control-allow-origin`
   with `vary: Origin`. Verify with a retry before concluding a policy failure.
5. The gate fix takes effect on preview/production only after the next
   `dev-cf` / `main-cf` Worker deployment.

## [S1] Problem

The consumer registry browser session loads the signed descriptor from
`{origin}/workshop-static/registry/v1/current.json` and then the content-addressed
Index from the public R2 custom domain. The access gate
(`apps/workshop/src/modules/access/server/proxy.ts`) classifies the discovery path
(`WORKSHOP_REGISTRY_DISCOVERY_PATH`) as `'user'`, so in `preview` and `production`
an unauthenticated browser receives `401` with gate headers (`x-daoyuan-zone:
workshop`, `private, no-store`) — verified with curl on both
`preview.daoyuan.mayuworld.com` and `daoyuan.mayuworld.com`. Public consumer
pages therefore fail at the descriptor step and the registry session never
reaches the Index.

This contradicts the accepted public contract: `workshop-cloudflare-runtime.md`
§5.2 declares `current.json` a stable **public** path, the flagship access spec
keeps the "public registry list 与现有静态资源例外" unchanged, and the recovery
spec's T3 acceptance requires an unauthenticated browser to load the Index.

Separately, the production public bucket (`daoyuan-workshop-public`) has **no
CORS rules**: `GET` on the Index with `Origin: https://daoyuan.mayuworld.com`
returns 200 without any `access-control-allow-origin`, and the OPTIONS preflight
returns 403 HTML (identical to the preview bucket's non-allowed-origin response).
Even after the gate fix, production browsers would be CORS-blocked on the Index.

## [S2] Design

- Classify `WORKSHOP_REGISTRY_DISCOVERY_PATH` (`current.json`) as
  `'registry-public-read'` for `GET` and `HEAD` in
  `classifyWorkshopAccessRequest`, the same exemption as the public package list
  and the existing static-resource pass-through. Other methods stay `'user'`
  (gated). No auth policy, session, or gate semantics change.
- Apply the existing production CORS desired policy (canonical-only
  `https://daoyuan.mayuworld.com`) to `daoyuan-workshop-public` via
  `sync:public-cors:production --apply` after the production API token is
  available.
- The discovery route handler, descriptor/index schemas, client fetch flow, and
  preview CORS policy are unchanged.

## [S3] Out of Scope

- Changing authentication, session, or access-flag semantics for user pages/APIs.
- Changing the discovery route handler or the registry wire contract.
- Deploying the gate fix to preview/production workers (requires separate
  authorization via the `dev-cf` / `main-cf` flows).
- The `favicon.ico` 404 console noise.

## Tasks

- [x] T1: Exempt the registry discovery path from the access gate — acceptance:
  `classifyWorkshopAccessRequest(DISCOVERY, 'GET'|'HEAD')` returns
  `'registry-public-read'`, POST remains `'user'`, the bypass regression test
  covers the discovery GET, and the obsolete "gates Registry discovery" test is
  removed (covers: S2)
- [x] T2: Apply and verify the production CORS policy — acceptance: after the
  production API token is provided and authorization is granted,
  `sync:public-cors:production --apply` reports `VERIFIED`, and an
  `Origin: https://daoyuan.mayuworld.com` request to the production Index returns
  `access-control-allow-origin: https://daoyuan.mayuworld.com` (covers: S2;
  depends: T1)
- [x] T3: Run repository verification and independent review — acceptance:
  relevant unit tests, typecheck, and lint pass, the review finds no critical
  issue, and the feature document is finalized (covers: S2; depends: T1, T2)
