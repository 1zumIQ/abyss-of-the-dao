# Workshop Flagship access

## Policy

Resolve deployment environment before provider I/O. Unset local/development bypasses the gate without reading sessions or flags. Preview/Production requires a verified session: absent session is `unauthenticated`; non-Discord principal or session failure is `unavailable`. Pass the verified raw Discord subject only to a server-only provider. True allows, false denies; missing/invalid environment, flag/type/configuration, SDK or evaluation failure is unavailable and fails closed. Reevaluate each protected request without per-user result caching.

Retain existing page states and user API 401/403/503 behavior with no-store/noindex. Machine, monitoring, maintenance, explicitly public Registry reads and static exceptions keep their existing classification. Runtime flag state must be established by fresh readback using [the access source of truth](../../architecture/workshop-production-access-gate.md); migration-time defaults do not establish current targeting.

## Provider isolation

`WorkshopAccessFlagProvider` takes only verified Discord ID and server environment and returns `Promise<boolean>`. Build-time `#workshop/provider/production-access` chooses one adapter, with compatible key `workshop-production-access` and no runtime fallback.

Cloudflare uses required `WORKSHOP_ACCESS_FLAGS: Flagship` binding and `getBooleanDetails(key, false, { userId: verifiedDiscordId })`. Any details error becomes a fixed unavailable failure; never log details, ID, rule or variant. Vercel keeps its nonempty `FLAGS` key, sanitized request, `reportValue=false`, no default flag declaration and `{ user: { id } }` targeting. Cloudflare output excludes Vercel flag runtimes; Vercel output excludes Worker/Flagship adapters. Access KV value schemas and SHA-256 key machinery are retired.

Raw IDs may enter only the provider control plane and individual server evaluation, never repository/env files, HTML/RSC/client DTOs, URLs, logs, Analytics, Postgres, Redis/KV or artifacts.

## Configuration and verification

Preview/Production share the configured Flagship app. Wrangler top-level and named environments each explicitly declare the noninherited binding; development may declare remote binding but does not evaluate it. Generated types require Flagship, not legacy access KV. Configured false fallback remains fail closed even when the live flag is broadly enabled.

Verify environment/session/allow/deny/unavailable behavior, errors distinct from legitimate denial, provider isolation, page/API headers and route classification, Wrangler types and both provider builds. Configuration/deployment/resource deletion and real targeting changes require their own authorization; implementation does not authorize them.
