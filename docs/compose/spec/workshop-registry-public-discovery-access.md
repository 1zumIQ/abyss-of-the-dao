---
feature: workshop-registry-public-discovery-access
status: designed
updated: 2026-08-11
branch: compose/tavern-embed-image-switch
---

# Workshop Registry Public Discovery Access

## Report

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

- [ ] T1: Exempt the registry discovery path from the access gate — acceptance:
  `classifyWorkshopAccessRequest(DISCOVERY, 'GET'|'HEAD')` returns
  `'registry-public-read'`, POST remains `'user'`, the bypass regression test
  covers the discovery GET, and the obsolete "gates Registry discovery" test is
  removed (covers: S2)
- [ ] T2: Apply and verify the production CORS policy — acceptance: after the
  production API token is provided and authorization is granted,
  `sync:public-cors:production --apply` reports `VERIFIED`, and an
  `Origin: https://daoyuan.mayuworld.com` request to the production Index returns
  `access-control-allow-origin: https://daoyuan.mayuworld.com` (covers: S2;
  depends: T1)
- [ ] T3: Run repository verification and independent review — acceptance:
  relevant unit tests, typecheck, and lint pass, the review finds no critical
  issue, and the feature document is finalized (covers: S2; depends: T1, T2)
