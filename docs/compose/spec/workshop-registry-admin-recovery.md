---
feature: workshop-registry-admin-recovery
status: in-progress
updated: 2026-08-10
branch: dev-cf
commits: db6004b14a34df1a0593935418b4071649e6047d..e01d01a4c36b692fbd085db57ad15db95f32ea1c
---

# Workshop Registry And Admin Recovery

## Report

**What was built** — Added target-explicit, repository-owned commands that plan the public Workshop R2 CORS policy by default and require an explicit `--apply` before writing through Wrangler. An applied policy is immediately read back and must exactly match the canonical environment contract. Preview now allows `https://preview.daoyuan.mayuworld.com`; Production was inspected read-only and remains unchanged.

Administration `403` responses now render a permission-specific state with links back to the creation center and public directory. Existing `401` login recovery, genuine `404` handling, and API authorization behavior remain unchanged. The application code was not deployed to Preview in this delivery at the user's request.

**Verification** — PASS — focused Workshop regressions: 2 files, 9 tests. PASS — operational script safety: 1 file, 19 tests. PASS — Workshop and verification typecheck/lint. PASS — pre-commit affected gate: 41/41 tasks, including full Workshop suites; module boundaries passed for 3296 production sources. PASS — Workshop Cloudflare build. PASS — Preview CORS apply/readback, exact response header check, and live browser recovery with no registry warning, paused-adjustment state, or console error. PASS — Production dry-run reported drift without mutation. PASS — independent review of `db6004b14..e01d01a4c`: spec compliance, correctness, and codebase consistency with no findings.

**Journey log** —

1. The server-rendered directory and current pointer were healthy; the failure began only when the browser fetched the versioned Index from the R2 custom domain, isolating the fault to bucket CORS.
2. Both public buckets still named retired `*.cf.daoyuan.mayuworld.com` origins, so the new command makes target selection explicit and keeps remote writes opt-in.
3. Administration pages reused one failure boundary that mapped both `403` and `404` to `notFound()`; separating those branches corrected the message without weakening API authorization.
4. Preview CORS was repaired immediately, while Production remained read-only and the reviewed administration code was intentionally left undeployed.

## [S1] Problem

The Preview Workshop server can read the current registry pointer and render its server-side fallback, but browsers cannot fetch the versioned public Index from the separate object origin. The Preview R2 bucket still allows the retired `preview.cf.daoyuan.mayuworld.com` origin instead of the canonical `preview.daoyuan.mayuworld.com` origin, so the browser session falls back to “公开目录暂时无法加载” and pauses local package adjustments.

Administration pages have a separate presentation defect. Their APIs correctly return `403` when an authenticated account lacks administrator privileges, but the shared administration data boundary converts both `403` and `404` into the Workshop public not-found page. Users therefore see “这里没有可公开的内容”, which incorrectly describes an authorization failure as missing public content.

## [S2] Design

- Add a repository-owned Cloudflare R2 CORS command for the public Workshop bucket in each environment. It must derive the bucket name and canonical Workshop origin from an explicit `preview` or `production` target, compare the remote rules with one exact desired `GET` rule, and default to a read-only plan.
- Applying CORS must require an explicit apply flag, write the desired policy through Wrangler, read the remote policy back, and fail unless the readback exactly matches. Wildcard origins and implicit environment selection are not allowed.
- This delivery applies and verifies the Preview policy for `https://preview.daoyuan.mayuworld.com`. It inspects and reports Production drift without changing Production.
- Keep the public registry pointer, Index schema, object URLs, SSR fallback, and client fetch flow unchanged. After the Preview policy is corrected, the existing browser client must load the public Index without entering its registry-error state.
- Keep administration API authorization unchanged: unauthenticated requests remain `401`, authenticated non-admin requests remain `403`, and missing resources remain `404`.
- Render an explicit administration access notice for `403` responses instead of invoking the public not-found route. The notice must say that the current account lacks management permission and offer navigation to the creation center and public directory. Existing login guidance continues to handle `401`; only genuine `404` responses use the not-found page.
- Cover the CORS target mapping, plan/apply/readback behavior, and administration `403` rendering with narrow regression tests. Verify the public registry in a real Preview browser after CORS application; verify the administration experience locally unless a separate Preview application deployment is authorized.

## [S3] Out of Scope

- Changing grants, administrator identities, authentication/session behavior, or administration API status codes.
- Changing the global public not-found page copy for genuine missing packages, versions, or publishers.
- Mutating the Production R2 CORS policy or deploying Production application code.
- Changing registry schemas, publication data, object keys, CDN release commands, or Vercel deployment topology.

## [S4] Redeployment Regression Amendment

- A Cloudflare publish must prove that the prepared artifact was built from the
  same Preview or Production browser trust configuration selected at publish
  time. The deployment manifest records only non-secret SHA-256 fingerprints
  of the build-inlined public key registry and public Blob origin; a stale or
  mismatched artifact fails before Wrangler is invoked.
- The manifest reader accepts the historical v1 shape only to report a clear
  stale-artifact failure. New builds write v2 exclusively; unknown future
  versions fail closed.
- RegistrySnapshot loading remains fail closed, but no longer collapses every
  rejection into one undifferentiated failure. The browser session retains a
  stable internal reason for source/network failure, descriptor trust or
  signature failure, snapshot freshness failure, and Index integrity failure.
  UI presentation maps those reasons to safe, actionable categories without
  exposing key IDs, signatures, hashes, response bodies, or verifier details.
- `retry()` continues to resolve `false` for a failed attempt instead of
  surfacing an unhandled browser exception. The classified reason remains on
  the failed session snapshot and is replaced by a later retry result.
- Authenticated callers that lack an administration capability receive `403`
  from administration read APIs. Genuine missing packages and releases remain
  `404`, banned profiles remain concealed, and unauthenticated callers remain
  `401`.
- All three local Preview worktrees use the canonical
  `https://preview.daoyuan.mayuworld.com` site/auth origin. The public Blob
  origin remains `https://workshop-objects.preview.daoyuan.mayuworld.com`.

## Tasks

- [x] T1: Add the public-bucket CORS plan/apply/readback command and regression tests — acceptance: Preview and Production resolve to their canonical bucket/origin pairs, dry-run performs no write, explicit apply verifies exact remote readback, and mismatched readback fails (covers: S2)
- [x] T2: Correct the administration forbidden state and add a regression test — acceptance: a `403` renders permission-specific copy with creation-center and public-directory actions, while `401` and `404` retain their existing behavior (covers: S2)
- [x] T3: Apply and verify Preview CORS while inspecting Production read-only — acceptance: the Preview object response allows `https://preview.daoyuan.mayuworld.com`, the Preview Workshop no longer shows the registry-load warning, and Production state is reported without mutation (covers: S2; depends: T1)
- [x] T4: Run focused and repository verification — acceptance: every relevant test, typecheck, lint, build, and browser check is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T1, T2, T3)
- [ ] T5: Synchronize the three Preview worktree origins — acceptance: each local Preview environment selects the canonical site/auth and public Blob origins without changing secret values (covers: S4)
- [ ] T6: Correct the administration API permission mapping — acceptance: an authenticated non-admin package-governance request returns `403` and renders the permission-specific management notice, while `401`, banned profiles, and genuine `404` retain their intended behavior (covers: S4)
- [ ] T7: Bind Cloudflare publication to the prepared browser trust configuration — acceptance: new v2 manifests carry only non-secret trust fingerprints, matching artifacts publish, historical or mismatched artifacts fail before Wrangler, and unknown future manifests fail closed (covers: S4)
- [ ] T8: Preserve classified RegistrySnapshot failures through retry and UI projection — acceptance: representative source, trust/freshness, and Index failures remain fail closed with stable internal reasons; the directory and paused-adjustment notices use safe category-specific copy and never expose verification material (covers: S4)
- [ ] T9: Rebuild and verify the regression amendment — acceptance: focused tests, Workshop checks, a target-specific Cloudflare build, artifact inspection, and browser evidence are recorded; no remote application deployment is performed without separate authorization (covers: S4; depends: T5, T6, T7, T8)
