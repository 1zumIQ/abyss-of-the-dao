# 《道渊》域名迁移与本地收藏迁移设计

Status: locked for implementation
Date: 2026-07-02

This spec is the source of truth for migrating users from the legacy Vercel domain to the new canonical domain without losing browser-local preferences. If implementation details conflict with this document, update the spec first or stop for product clarification.

## Background

The gallery stores user preferences in browser-local storage:

- `daoyuan_character_gallery_favorites`
- `daoyuan_character_gallery_version`

The root route also writes a `default-version` cookie, but browser storage and cookies are scoped by origin. A Vercel Dashboard 308 redirect from the legacy `*.vercel.app` host to the new domain would prevent legacy-host JavaScript from running, so the app would lose its chance to read and export legacy-host `localStorage`.

Therefore the domain migration must run as an in-app client migration before any Dashboard-level permanent redirect is enabled.

## Goals

1. Preserve users' existing character favorites when moving from the legacy domain to the new canonical domain.
2. When favorites are migrated, carry the user's default version preference with that migration payload.
3. Keep old links usable during the migration window.
4. Let users migrate explicitly by clicking a clear control, instead of silently redirecting them.
5. Keep the migration fully client-side for this phase.
6. Provide a manual copy/paste migration-code fallback.
7. Make repeat migration safe and idempotent.
8. Allow a later, separate decision to enable a Vercel Dashboard 308 after the migration window.

## Non-Goals

- Do not enable the Vercel Dashboard 308 as part of the initial migration feature.
- Do not create server-side migration state, APIs, KV records, or database tables.
- Do not add analytics or migration event tracking in this phase.
- Do not filter imported favorite names against the current generated dataset.
- Do not migrate browser bookmarks automatically.
- Do not expose the migration banner on the new domain outside the `/migrate` import page.
- Do not make the legacy domain a migration-only landing page; the full app must remain usable during the migration window.

## Deployment Phases

### Phase A: Migration Window

The legacy domain remains fully usable. It shows a global migration banner and lets users export local preferences to the new domain.

### Phase B: Stronger Legacy Warning

After a product-decided window, the legacy banner copy can become stronger, for example saying that the legacy domain will stop being maintained. The full app still remains usable.

### Phase C: Dashboard Redirect

Only after a separate decision should the legacy domain be configured in Vercel Dashboard to redirect permanently to the new domain. Once this happens, users who have not migrated local preferences can no longer be reliably migrated because legacy-host JavaScript will not run.

## Domain Configuration

The app must use public environment configuration rather than hardcoded domain strings in components.

Suggested environment variables:

```text
NEXT_PUBLIC_CANONICAL_ORIGIN=https://new-domain.example
NEXT_PUBLIC_LEGACY_ORIGINS=https://old-project.vercel.app
```

Rules:

- `NEXT_PUBLIC_CANONICAL_ORIGIN` is the destination origin for migration.
- `NEXT_PUBLIC_LEGACY_ORIGINS` is a comma-separated list of origins that should show the migration banner.
- The client compares `window.location.origin` with `NEXT_PUBLIC_LEGACY_ORIGINS`.
- If no legacy origins are configured, no migration banner is shown.
- If no canonical origin is configured, migration export controls must not navigate users away.
- Preview deployments must not accidentally point real users to production unless the values are explicitly configured for that environment.

## Legacy Domain UX

The legacy domain keeps rendering the normal app on every route, including gallery pages, character pages, share pages, changelog pages, and lore pages.

A global, non-blocking migration banner appears on all legacy-domain pages:

- Desktop: fixed bottom banner with safe-area padding.
- Mobile: fixed bottom banner with safe-area padding.
- It must not be a full-screen modal.
- It must not prevent reading or navigating the old page.

Banner copy depends on local state:

- If favorites exist: say that this browser has saved favorites on the old domain.
- If no favorites exist: identify the old domain and offer to open the new domain directly.

The default version preference must not make the banner enter migration mode by itself. The preferences provider may write the current default for ordinary visitors, and a version-only migration adds friction without protecting user-created favorites. If favorites exist, the migration payload may still include the current default version.

Primary actions:

- With local favorites: `迁移收藏并前往新站`
- Without local favorites: `前往新站`

Secondary actions:

- `稍后`
- `复制迁移码` only when local favorites exist.

The user must click the primary action before migration data is exported. The app must not automatically encode local preferences into a URL and navigate away.

## Dismissal Behavior

Clicking `稍后` hides the banner only for the current browser session.

Suggested storage:

```text
sessionStorage.daoyuan_domain_migration_dismissed = "1"
```

The banner can reappear in a later browser session. Long-lived dismissal should not be the default because users may still need a chance to migrate legacy-domain local storage.

## After Export Behavior On Legacy Domain

When the user clicks the migration action, the legacy domain may write a local marker:

```text
localStorage.daoyuan_domain_migration_started_at = "<ISO timestamp>"
```

This marker only means that export was attempted. It does not prove the new domain imported successfully.

On later visits to the legacy domain:

- Show a downgraded legacy-domain reminder rather than permanently hiding the banner.
- Primary action may become `前往新站`.
- If migratable favorites still exist, keep a secondary `重新迁移收藏` action.
- Repeated migration must be allowed.

## Migration Payload

Migration data is encoded into the URL hash on the new domain:

```text
https://new-domain.example/migrate#import=<base64url-json>
```

Use hash instead of query because the payload should not be sent to the server, included in server logs, or affect metadata and route handling.

Encoding must be UTF-8 safe:

1. Serialize the payload with `JSON.stringify`.
2. Convert the JSON string to bytes with `TextEncoder`.
3. Base64url-encode those bytes.
4. Decode by reversing the process with base64url decoding and `TextDecoder`.

Do not call `btoa(JSON.stringify(payload))` or `atob(...)` directly on Unicode strings. Favorite names contain Chinese characters and raw Latin-1 browser base64 helpers can throw or corrupt data if used without UTF-8 byte conversion.

The payload must be a versioned JSON object:

```json
{
  "schemaVersion": 1,
  "favorites": ["韩立", "林若悠"],
  "defaultVersion": "v52",
  "returnTo": "/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female",
  "exportedAt": "2026-07-02T00:00:00.000Z"
}
```

Fields:

- `schemaVersion`: required, currently `1`.
- `favorites`: sanitized string array from `daoyuan_character_gallery_favorites`.
- `defaultVersion`: optional sanitized version value from `daoyuan_character_gallery_version`.
- `returnTo`: optional current in-app path.
- `exportedAt`: ISO timestamp for display or debugging only.

Payload must not include:

- user identifiers
- cookies
- full legacy origin
- analytics metadata
- arbitrary localStorage values

## Return Path Rules

The migration payload should include the current page so users return to the same content on the new domain after import.

Use only:

```text
window.location.pathname + window.location.search
```

Validation rules:

- Must start with `/`.
- Must not start with `//`.
- Must not include the legacy origin.
- Must not include hash.
- If invalid, fall back to the default gallery path.

## New Domain Import UX

The new domain exposes `/migrate`.

With a valid `#import=...` hash:

1. Decode and validate the payload.
2. Merge favorites through the same preference owner used by the app UI.
3. Write the imported default version if valid.
4. Write the matching `default-version` cookie if the imported default version is valid.
5. Write a local import marker.
6. Verify persistent writes succeeded.
7. Clear the hash from the URL.
8. Show a short success state using the same fixed bottom banner treatment as the legacy-domain migration banner.
9. Automatically navigate to `returnTo` after a short delay.

Suggested success copy:

- `已迁移 12 个收藏`
- `默认版本已同步`
- `建议将浏览器书签更新为新域名。`

The success state should include an `立即进入` button, a visible status-badge countdown, and automatically continue after about 10 seconds. The countdown should share the banner's subdued tag treatment, with only a small thin-line mark rotating 360 degrees once per second.

Suggested local marker:

```text
localStorage.daoyuan_domain_migration_imported_at = "<ISO timestamp>"
```

With no hash:

- Show a manual paste form for a migration code.
- Explain that the code comes from the old-domain migration banner.

With invalid input:

- Stay on `/migrate`.
- Show a clear error.
- Offer the paste form.
- Do not write partial data.

With persistence failure:

- Stay on `/migrate`.
- Show an error that the browser did not allow saving the migration.
- Offer the manual paste form so the user can retry.
- Do not show the success state unless the expected persisted values can be read back.

Persistence failures include `localStorage.setItem` throwing for required preference values, read-after-write mismatch for required preference values, or the imported default version failing to appear in the `default-version` cookie when a valid default version was imported.

The local import marker is not required preference data. Writing `daoyuan_domain_migration_imported_at` is best-effort and must not turn an otherwise successful favorites/version import into a failed migration.

## Preference Ownership And Persistence

The import flow must not perform out-of-band `localStorage` writes that leave `UserPreferencesProvider` with stale in-memory state.

Implementation must choose one of these safe patterns:

- Add a provider-level import API, for example `mergeImportedPreferences({ favorites, defaultVersion })`, that updates React context state, writes `localStorage`, and writes the `default-version` cookie as one user-visible transaction.
- Or extract a shared preference writer used by both `UserPreferencesProvider` and the migration importer, with a notification path that updates the mounted provider state before it can rewrite stale values.

The preferred implementation is the provider-level import API. The current provider already owns `favoriteList`, `favoriteNames`, `setDefaultVersion`, storage hydration, and the `default-version` cookie. Migration should extend that owner rather than bypass it.

An import is successful only after persistence is verified:

- `daoyuan_character_gallery_favorites` reads back as the merged favorite list.
- `daoyuan_character_gallery_version` reads back as the imported valid default version when one was imported.
- `document.cookie` contains the matching `default-version=<version>` when one was imported.

If any required persistence write fails, the importer should restore prior persisted values when practical, report failure, and avoid navigating away automatically.

## Import Merge Rules

Favorites are merged, not overwritten.

Rule:

```ts
nextFavorites = unique([...importedFavorites, ...existingFavorites]);
```

The imported order wins. Existing new-domain favorites that were not in the import are appended after imported favorites.

Default version behavior:

- If the imported default version is valid, write it to `daoyuan_character_gallery_version` and to the `default-version` cookie before navigation.
- If the imported default version is invalid or missing, keep the existing new-domain value.

The cookie write matters for root-route navigation. The server root route reads `default-version`, so navigation to `/` immediately after import must observe the imported version rather than an older cookie or the app default.

Import must clear the hash after validation so refreshes do not repeat the import payload in the visible URL.

## Favorite Name Preservation

Imported favorite names should not be filtered against the current dataset.

The current preference model stores names as strings, and older versions may contain names that are absent from the latest dataset. Migration should preserve all valid favorite strings. The normal gallery favorite filter can decide what is visible in the active dataset.

## Limits And Validation

Apply the same limits on export and import:

- Decoded JSON size: maximum `1KB` / `1024` UTF-8 bytes.
- Encoded migration code length: maximum `1400` characters.
- Favorites count: maximum `50`.
- Single favorite name length: maximum `80` characters.
- `favorites` must be an array of strings after sanitization.
- Invalid `schemaVersion` fails the import.
- Malformed base64url or malformed JSON fails the import.

If limits are exceeded, fail the import and do not partially write data.

Export must apply these limits before navigating to the canonical domain. If the legacy-domain payload would exceed the limits, stay on the legacy page, show a clear error, and do not create a migration URL or migration code. This phase does not provide a separate large-payload transport.

## Manual Migration Code

The legacy banner should expose a secondary `复制迁移码` action.

The migration code is the same base64url JSON payload used in `#import=...`, without needing a separate server-side token.

The new `/migrate` page should provide a paste field for this code when:

- the page has no `#import` hash
- automatic import fails
- the user chooses manual recovery

Manual import follows the same validation and merge rules as hash import.

## New Domain Normal Pages

The migration banner must not appear on normal new-domain pages.

New-domain migration UI is limited to:

- `/migrate#import=...`
- `/migrate` manual import form
- short post-import success state
- optional one-time lightweight success toast after navigating to the target page

## Accessibility And Layout

The banner must be reachable by keyboard and readable by screen readers.

Requirements:

- Use semantic buttons for actions.
- Make `稍后` and `复制迁移码` keyboard accessible.
- Do not trap focus because this is not a modal.
- Use `role="status"` or an equivalent polite announcement for import success.
- Use project CSS conventions and BEM-style custom classes.
- Follow the responsive unit standard from `AGENTS.md`: avoid hardcoded mobile layout `px`, use `rem`, `%`, `vw`, `dvh`, `clamp()`, and safe-area insets where appropriate.

## Suggested Modules

Implementation can be split into small pieces:

- `src/domain/preferenceMigration.ts`
  - payload schema
  - UTF-8-safe base64url encode/decode
  - sanitize and validation
  - merge helpers
  - return path validation
- `src/components/DomainMigrationBanner.tsx`
  - legacy-domain detection
  - export action
  - copy-code fallback
  - dismissal state
- `src/app/migrate/page.tsx`
  - server shell for the import page
- `src/components/DomainMigrationImport.tsx`
  - client import flow
  - paste form
  - success/error states
- `src/components/UserPreferencesProvider.tsx`
  - provider-level import or merge API
  - synchronized `localStorage` and `default-version` cookie persistence

These names are suggestions. Existing project patterns should win if implementation reveals a cleaner local fit.

## Test Coverage

Domain helper tests:

- encodes and decodes schema v1 payloads.
- preserves Chinese favorite names through UTF-8-safe base64url encoding.
- rejects malformed JSON and malformed base64url.
- rejects unknown schema versions.
- enforces size, count, and name length limits.
- validates safe `returnTo` paths.
- merges favorites idempotently.
- preserves imported favorite strings without dataset filtering.
- writes imported default version to storage and cookie only when valid.

Component tests:

- legacy banner appears only on configured legacy origins.
- banner does not appear on the canonical origin.
- `稍后` hides the banner for the current session.
- export action creates a hash import URL on the canonical origin.
- export action refuses oversized payloads before navigation and shows an error.
- copy migration code uses the same payload as the export URL.
- post-export legacy visits show downgraded reminder behavior.
- `/migrate#import=...` imports and clears the hash.
- `/migrate` without hash shows the paste form.
- invalid import shows an error and writes nothing.
- storage or cookie persistence failure shows an error and does not navigate.
- import marker persistence failure does not fail an otherwise successful import.
- stored default version equal to the current app default is not treated as migratable data when there are no favorites.
- stored default version differing from the current app default is still not treated as migratable data when there are no favorites.
- successful import shows the fixed bottom success banner before navigating.
- successful import shows the 10-second countdown and updates it once per second.
- successful import updates provider-visible favorites and default version state, not just raw storage.
- successful default-version import writes the `default-version` cookie before navigating.
- successful import shows a short success state and then navigates to `returnTo`.

Browser smoke:

- legacy gallery page with favorites migrates to canonical gallery.
- legacy character detail path migrates and returns to the matching canonical detail path.
- legacy share path remains usable during the migration window.
- mobile banner is visible and does not cover core modal controls.
- repeated migration does not duplicate favorites.

## Acceptance Criteria

The feature is complete when:

1. A user on the configured legacy domain can migrate favorites, with the default version carried along when present, to the configured canonical domain.
2. Existing legacy-domain pages remain usable during the migration window.
3. New-domain normal pages do not show the migration banner.
4. The `/migrate` page supports both automatic hash import and manual paste import.
5. Repeating the migration is safe and does not duplicate favorites.
6. Import failures do not partially overwrite existing new-domain preferences.
7. The implementation has focused unit/component coverage for schema, merge, banner, and import flows.
8. Browser smoke verifies at least gallery, character detail return path, and mobile banner behavior.
