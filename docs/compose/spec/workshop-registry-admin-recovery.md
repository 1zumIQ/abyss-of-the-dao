# Registry and administration recovery

Target source owners are Registry for its complete session/diagnostics/recovery operations and repositories, and Workshop Administration for complete administrator access policy/UI/operations over Workshop Governance's identity and RBAC policy. The App owns configured routes and deployment/provider binding. Follow the [capability-package specification](../../architecture/capability-package-boundaries.md); current operational paths below remain valid and do not establish completed source moves or a permanent App business remainder.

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
- The repository has no Python tooling; the unused root `pyproject.toml`
  and `uv.lock` were removed on 2026-11-13.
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
- Before an authorized push, inspect the Workshop runtime configuration and Git
  trigger for the environment that push deploys. Report any credential limitation
  rather than treating an unverified trigger as passing.
