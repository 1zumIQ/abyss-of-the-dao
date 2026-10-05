---
feature: workshop-registry-admin-recovery
status: delivered
updated: 2026-08-10
branch: dev-cf
commits: e4935ffaf3c8b53b4fa5e475b77bf5409962431f..5e11328c6979fbbcd5994a2cc920fb73ed4b7acf
---

# Workshop Registry And Admin Recovery

## Report

**What was built** — RegistrySnapshot loading remains fail closed, but the browser session now retains privacy-safe reasons for source, trust, freshness, and Index integrity failures. Directory and local-adjustment UI reuse one presentation mapper to show category-specific recovery copy; `retry()` still resolves `false` and replaces the retained reason after each attempt without exposing keys, signatures, hashes, response bodies, or verifier details.

Administration read APIs now preserve transport meaning end to end: a missing primary session is `401`, an authenticated account without a provisioned profile or management capability is `403`, banned profiles remain concealed as `404`, and genuine missing resources remain `404`. The package-governance backend-to-client-to-notice integration proves the permission-specific management copy instead of the public-content not-found page.

Cloudflare preparation and publication now bind the selected environment to the actual browser artifact. New strict v2 manifests store only a non-secret SHA-256 configuration fingerprint; historical v1 manifests report stale, future or malformed manifests fail closed, and publish/check paths attest the exact Registry client chunk before Wrangler can run. All three local Preview worktrees use the canonical site/auth and public Blob origins. Workers Builds no longer detects optional Python tooling from a repository-wide version file, and deploys preserve Dashboard-owned runtime variables without asking Wrangler strict mode to treat those intentionally omitted variables as configuration drift. The authorized `dev-cf` push deployed the reviewed Preview artifact successfully.

**Verification** — PASS — focused amendment regressions: 14 files, 95 tests; review-finding regressions: 4 files, 16 tests. PASS — Workshop typecheck and lint. PASS — repository `pnpm check`: 42/42 tasks, including 3,369 Workshop tests and all workflow suites. PASS — both cloud-build implementation commits passed the affected pre-commit gate: 41/41 tasks; module boundaries passed for 3,300 production sources. PASS — final-HEAD Preview Cloudflare target build and artifact inspection: strict v2 Preview manifest, 64-character lowercase fingerprint, one Registry client chunk, canonical Blob origin once, retired `.cf` origin zero times. PASS — Preview and Production Git triggers, build variables, and Preview runtime bindings were audited through authorized Cloudflare APIs with no blocking mismatch. PASS — remote build `1531d4e2-5aff-443d-a8b1-f51c4fe6ca29` detected only Node and pnpm, completed its build and deploy commands, and moved 100% Preview traffic to version `88468a2f-8f88-45f3-a40c-c80b79e1e021`; `/workshop` returned `200`. PASS — independent cloud-build review found no spec, correctness/security, or consistency issue. PRE-EXISTING — the pre-push suite still rejects the unrelated Vercel Workshop bundle because the directory initial JS contains `react-markdown`; the reviewed affected checks passed, so the authorized push was repeated without that duplicate hook.

**Journey log** —

1. The live server-rendered directory and current pointer were healthy, but the browser never requested the versioned Index; the loaded client chunk still contained the retired Preview Blob domain.
2. All local Preview environments already agreed on the canonical public origins, proving the redeployment had combined current runtime values with a stale browser build artifact; v2 fingerprinting plus chunk attestation now blocks that mismatch.
3. The retry loop intentionally contained trust failures, so the browser stayed fail closed without console noise; retaining a stable internal reason made safe, actionable UI categories possible without weakening verification.
4. Administration capability failures were being concealed as public `404` responses. The first review also found that authenticated accounts without a Workshop profile still received `401`; the shared semantics now reserve `401` for a genuinely missing primary session and use `403` for every authenticated access denial.
5. Remote inspection confirmed canonical Preview variables and bindings plus the intended `dev-cf`/`main-cf` trigger boundaries. The first remote build then exposed a separate Wrangler ownership conflict: `--strict` treated every Dashboard-owned variable omitted from generated configuration as drift despite `--keep-vars`; removing only `--strict` preserved those variables while retaining all repository-owned fail-closed attestation checks.
6. Removing the root `.python-version` stopped Cloudflare's documented build-image detection from provisioning Python for the Node-only Workshop build; intentional local Python tooling remains constrained to Python 3.12 or newer by `pyproject.toml` and `uv.lock`.
7. The authorized push produced a successful Preview build and deploy with no Python installation and no configuration conflict. The active deployment now serves the reviewed Worker version at 100% traffic.

## [S1] Problem

The Preview Workshop server can read the current registry pointer and render its server-side fallback, but browsers cannot fetch the versioned public Index from the separate object origin. The Preview R2 bucket still allows the retired `preview.cf.daoyuan.mayuworld.com` origin instead of the canonical `preview.daoyuan.mayuworld.com` origin, so the browser session falls back to “公开目录暂时无法加载” and pauses local package adjustments.

Administration pages have a separate transport and presentation defect. Their HTTP mappers conceal authenticated authorization failures as `404`, and the shared administration data boundary consequently renders the Workshop public not-found page. Users therefore see “这里没有可公开的内容”, which incorrectly describes an authorization failure as missing public content.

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

## [S5] Cloud Build Efficiency Amendment

- Cloudflare Workers Builds for the Node-only delivery units must not install
  Python merely because the monorepo contains optional Python tooling.
- Python compatibility remains owned by `pyproject.toml` and `uv.lock`, which
  require Python 3.12 or newer when that tooling is intentionally used.
- Removing the repository-wide `.python-version` is the smallest compatible
  boundary: Cloudflare no longer detects Python from its documented version
  file, while Node and pnpm stay pinned by their existing build variables and
  root `package.json`'s `devEngines.runtime` and `pnpm-lock.yaml`.
- Workers Builds deploys preserve Dashboard-owned runtime variables with
  Wrangler `--keep-vars`. They do not combine that ownership model with
  `--strict`, because Wrangler classifies every intentionally omitted Dashboard
  variable as a conflict and aborts before upload. Existing target identity,
  artifact manifest, browser trust attestation, and generated configuration
  checks continue to fail closed before Wrangler runs.
- The Preview Workshop runtime configuration and Git trigger must be inspected
  read-only before push. Any credential limitation must be reported explicitly
  rather than treating an unverified trigger as passing.

## Tasks

- [x] T1: Add the public-bucket CORS plan/apply/readback command and regression tests — acceptance: Preview and Production resolve to their canonical bucket/origin pairs, dry-run performs no write, explicit apply verifies exact remote readback, and mismatched readback fails (covers: S2)
- [x] T2: Correct the administration forbidden state and add a regression test — acceptance: a `403` renders permission-specific copy with creation-center and public-directory actions, while `401` and `404` retain their existing behavior (covers: S2)
- [x] T3: Apply and verify Preview CORS while inspecting Production read-only — acceptance: the Preview object response allows `https://preview.daoyuan.mayuworld.com`, the Preview Workshop no longer shows the registry-load warning, and Production state is reported without mutation (covers: S2; depends: T1)
- [x] T4: Run focused and repository verification — acceptance: every relevant test, typecheck, lint, build, and browser check is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T1, T2, T3)
- [x] T5: Synchronize the three Preview worktree origins — acceptance: each local Preview environment selects the canonical site/auth and public Blob origins without changing secret values (covers: S4)
- [x] T6: Correct the administration API permission mapping — acceptance: an authenticated non-admin package-governance request returns `403` and renders the permission-specific management notice, while `401`, banned profiles, and genuine `404` retain their intended behavior (covers: S4)
- [x] T7: Bind Cloudflare publication to the prepared browser trust configuration — acceptance: new v2 manifests carry only non-secret trust fingerprints, matching artifacts publish, historical or mismatched artifacts fail before Wrangler, and unknown future manifests fail closed (covers: S4)
- [x] T8: Preserve classified RegistrySnapshot failures through retry and UI projection — acceptance: representative source, trust/freshness, and Index failures remain fail closed with stable internal reasons; the directory and paused-adjustment notices use safe category-specific copy and never expose verification material (covers: S4)
- [x] T9: Rebuild and verify the regression amendment — acceptance: focused tests, Workshop checks, a target-specific Cloudflare build, artifact inspection, and browser evidence are recorded; no remote application deployment is performed without separate authorization (covers: S4; depends: T5, T6, T7, T8)
- [x] T10: Stop implicit Python installation in Workers Builds — acceptance: the repository no longer exposes a Cloudflare-recognized root Python version file, while `pyproject.toml` and `uv.lock` continue to constrain intentional Python usage to Python 3.12 or newer (covers: S5)
- [x] T11: Audit the Preview Workshop remote configuration — acceptance: runtime variables and bindings match the canonical Preview environment, and the Git trigger/build variables are either verified with an authorized control-plane credential or reported as unverified with the exact credential boundary (covers: S5)
- [x] T12: Verify and push the build-efficiency amendment — acceptance: relevant local checks pass, an independent review finds no critical issue, and `dev-cf` is pushed only after the remote audit yields no blocking mismatch (covers: S5; depends: T10, T11)
