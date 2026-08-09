---
feature: workshop-registry-admin-recovery
status: in-progress
updated: 2026-08-10
branch: compose/workshop-registry-admin-recovery
---

# Workshop Registry And Admin Recovery

## Report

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

## Tasks

- [ ] T1: Add the public-bucket CORS plan/apply/readback command and regression tests — acceptance: Preview and Production resolve to their canonical bucket/origin pairs, dry-run performs no write, explicit apply verifies exact remote readback, and mismatched readback fails (covers: S2)
- [ ] T2: Correct the administration forbidden state and add a regression test — acceptance: a `403` renders permission-specific copy with creation-center and public-directory actions, while `401` and `404` retain their existing behavior (covers: S2)
- [ ] T3: Apply and verify Preview CORS while inspecting Production read-only — acceptance: the Preview object response allows `https://preview.daoyuan.mayuworld.com`, the Preview Workshop no longer shows the registry-load warning, and Production state is reported without mutation (covers: S2; depends: T1)
- [ ] T4: Run focused and repository verification — acceptance: every relevant test, typecheck, lint, build, and browser check is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T1, T2, T3)
