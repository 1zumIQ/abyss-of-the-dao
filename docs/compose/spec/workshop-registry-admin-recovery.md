# Registry and administration recovery

Public-bucket CORS synchronization derives bucket and canonical origin from an explicit Preview/Production target, defaults to a read-only plan, and permits only the exact desired GET policy. Explicit apply requires exact remote readback. Preserve object URLs, pointer/Index schemas, SSR fallback and client flow.

Administration keeps 401 for unauthenticated, 403 for authenticated callers without capability and 404 for genuinely missing resources; banned-profile concealment retains its existing policy. Render 403 as an explicit account-permission notice with creation-center/public-directory navigation, never a public-content not-found page.

## Artifact and diagnostics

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
## Cloud build configuration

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
