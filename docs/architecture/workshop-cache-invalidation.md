# Workshop cache invalidation

This document inventories every Workshop App Router page and API, the data that
makes a cached response change, and the boundary that invalidates it. Registry
owns published read projections and invalidation effects; the Workshop App binds
those effects to page routes, response headers and the Cloudflare Response Store.
Publication and governance commit their authoritative mutation before requesting
refresh. Authorization, grants and personal draft/review data keep their existing
private response policies.

See [Workshop Cloudflare runtime](./workshop-cloudflare-runtime.md),
[the access contract](./workshop-production-access-gate.md),
[Registry Index](./workshop-registry-index-v4.md) and
[schema evolution](./schema-evolution.md) for their owning boundaries. Public URLs
omit the internal `[locale]` route segment. Both `en` and `zh`, HTML, full RSC and
cacheable loading shells belong to the same invalidation scope for a page. Only a
page with a route loading boundary, such as Configurations, has a cacheable loading
shell. A loading-shell prefetch of any other page, such as the directory, carries the
requesting router state, so it is never stored and skips the Response Store lookup
([vinext patch V17](../development/vinext-patch-regression-tracking.md#v17--contextual-loading-shell-cache-bypass)).

## Cache policy vocabulary

| Policy | Shared storage and lifetime | Browser and invalidation behavior |
| --- | --- | --- |
| Published projection | Response Store; maximum 31,536,000 seconds. | Browser revalidation; refresh the data scopes below after a committed mutation. All admitted query/cursor variants carry the same relevant scope tags. |
| Public page ISR | Route `revalidate = 31_536_000`; completed-response admission. | Refresh the relevant page scope across locales and representations. A streamed first MISS can temporarily be `no-store` while its clean completed body fills in the background. |
| Independent shell | The same page ISR lifetime. | Deployment/version identity changes the shell; Registry generation changes do not. Browser-owned state is not stored in the page cache. |
| Private | No shared response admission; browser `private, no-store`. | Fresh authorization and owning data access on each request; no public Registry invalidation tag. |
| Private immutable preview | No shared response admission; browser `private, max-age=31536000, immutable`. | Authorization still gates the URL; immutable blob/content-version identity prevents stale byte substitution. |
| Short-lived public read | Current pointer and Wiki publication status 60 seconds; download projections at most 11 seconds. | Their own authority and TTL rules, separate from long-lived published-projection invalidation. |
| Immutable public object | Content-addressed R2/CDN bytes with immutable cache policy. | A new object has a new path/hash. Publishing a release does not evict existing bytes. |

## Pages

Every `page.tsx` under `apps/workshop/src/app` is covered below. The route groups
are delivery structure, not public URL segments. Access-gate responses, unknown
routes and protected pages do not acquire public Registry scope tags.

| Public page | Server-rendered dependency | Policy / refresh scope | Owner |
| --- | --- | --- | --- |
| `/workshop` | Directory and all latest package summaries; publisher summaries; first page. | Public page ISR; Directory. | Registry UI; Workshop page assembly |
| `/workshop/packages/[packageId]` | One package, its latest available release, publisher and complete version history. | Public page ISR; Package + publisher family. | Registry UI; Workshop page assembly |
| `/workshop/packages/[packageId]/releases/[version]` | One exact release, same-package latest summary/history and publisher. | Public page ISR; Package + publisher family. | Registry UI; Workshop page assembly |
| `/workshop/publishers/[publisherId]` | One publisher and its package aggregate, ordering and pagination. | Public page ISR; Publisher. | Registry UI; Workshop page assembly |
| `/workshop/configurations` | Static local-preview workspace; verified Index, personal data and solving are browser-owned. | Independent shell; no Registry invalidation. | Registry UI; Workshop page assembly |
| `/workshop/embed/opening-presets` | Static opening-preview bridge; browser loads the published directory and grants. | Independent shell; no Registry invalidation. | Registry UI; Workshop page assembly |
| `/workshop/embed/packages/[packageId]/releases/[version]/entries/[entryId]` | Static entry-preview bridge with canonical locator; browser loads entry data. | Independent shell; no Registry invalidation. | Registry UI; Workshop page assembly |

| Other page | Policy / reason excluded from public invalidation | Owner |
| --- | --- | --- |
| `/workshop/[...catchAll]` | Unknown route: notFound; no successful public projection to invalidate. | Workshop route boundary |
| `/workshop/access-gate/denied` | Dynamic recovery/access display; `returnTo` and gate state are request-specific; private/no-store. | Workshop governance access |
| `/workshop/access-gate/preparing` | Dynamic recovery/access display; `returnTo` and gate state are request-specific; private/no-store. | Workshop governance access |
| `/workshop/access-gate/unavailable` | Dynamic recovery/access display; `returnTo` and gate state are request-specific; private/no-store. | Workshop governance access |
| `/workshop/admin/card-manifests` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/cleanup` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/notifications` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/packages` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/packages/[packageRecordId]` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/packages/[packageRecordId]/wiki` | Private; administration layout and actor-scoped Wiki publication data. | Wiki administration |
| `/workshop/admin/publishers` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/publishers/[publisherId]` | Private; administration layout is force-dynamic, force-no-store, revalidate 0. | Workshop governance / administration |
| `/workshop/admin/wiki` | Private; administration layout and actor-scoped Wiki queue data. | Wiki administration |
| `/workshop/admin/wiki/entries/[entryId]` | Private; administration layout and actor-scoped Wiki revision data. | Wiki administration |
| `/workshop/admin/wiki/runs` | Private; administration layout and actor-scoped generation run data. | Wiki administration |
| `/workshop/admin/wiki/packages/[packageId]` | Private; redirects, after access is granted, to the work's Wiki entries tab by record ID. | Wiki administration |
| `/workshop/create` | Private; force-dynamic creation permissions and mutation flow. | Editor |
| `/workshop/create/character` | Private; force-dynamic creation permissions and mutation flow. | Editor |
| `/workshop/create/dlc` | Private; force-dynamic creation permissions and mutation flow. | Editor |
| `/workshop/dashboard` | Private; actor-scoped authoring dashboard data. | Editor |
| `/workshop/drafts/[draftId]` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/assets` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/basic` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/entries` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/opening-presets` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/readme` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/relations` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/drafts/[draftId]/release` | Private; draft layout is force-dynamic; owner-authorized current draft data. | Editor |
| `/workshop/embed/access-gate/[state]` | Dynamic recovery/access display; `returnTo` and gate state are request-specific; private/no-store. | Workshop governance access |
| `/workshop/review` | Private; review layout is force-dynamic; fresh reviewer/publication authorization. | Review / Publication |
| `/workshop/review/publications/[releasePublicationId]` | Private; review layout is force-dynamic; fresh reviewer/publication authorization. | Review / Publication |
| `/workshop/review/submissions/[submissionId]` | Private; review layout is force-dynamic; fresh reviewer/publication authorization. | Review / Publication |

The package and exact-release projections contain only that package's published
facts and its publisher. Dependency panels show declared target IDs and ranges;
they do not resolve another package's current version into SSR. A new version
therefore does not invalidate every reverse-dependent package page. The global
Targets API does compute dependency paths and remains a separate affected scope.

A release publication can also converge its incoming publisher name/avatar onto
all packages owned by that publisher. The publisher-family page scope covers
those siblings. Historical release pages of the changed package must refresh:
they include the package's latest version and history even when their own release
content is unchanged. Other publishers' pages and independent shells remain warm.

## Published projection APIs

All successful reads below use the published-projection policy. Repeated query
values, unknown parameters, noncanonical locators, unavailable content and failed
reads keep their existing rejection/no-store policy. A version in a route does
not make availability, publisher projection or download eligibility immutable.
Opening-directory and entry-preview success is publicly cacheable in Production;
Preview keeps consumer authentication and private/no-store responses.

| API route | Dependency | Refresh scope | Owner |
| --- | --- | --- | --- |
| `/workshop/api/registry/packages` | Package list queries, filters, ordering and cursors. | Directory | Registry query |
| `/workshop/api/registry/packages/[packageId]` | One package latest-release and publisher projection. | Package, package summary, publisher profile | Registry public reader |
| `/workshop/api/registry/packages/[packageId]/releases` | Version history for one package. | Package, package history | Registry public reader |
| `/workshop/api/registry/packages/[packageId]/releases/[version]` | One exact release overview without publisher/history; availability remains mutable. | Package + release availability | Registry public reader |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/readme` | README preview partition of one exact release in an available package. | Package | Registry query / release content |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/readme/raw` | Raw README bytes of one exact release in an available package. | Package | Registry query / release content |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/entries` | Published entry summaries of one exact release in an available package. | Package | Registry query / release content |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/assets` | Published assets of one exact release in an available package. | Package | Registry query / release content |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/relations` | Declared relations and current availability/download locator. | Package, release availability | Registry public reader |
| `/workshop/api/registry/publishers/[publisherId]` | One public publisher projection and current visibility. | Publisher profile | Registry query |
| `/workshop/api/registry/publishers/[publisherId]/packages` | One publisher package-list queries and pagination. | Publisher profile, publisher packages | Registry query |
| `/workshop/api/registry/targets` | All candidate versions and CardManifest/core dependency paths. | Targets | Registry query |
| `/workshop/api/registry/opening-directory` | Published global opening directory; package/release visibility and presets. | Openings | Registry opening directory |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/entries/[entryId]/preview` | One published ModalAsset from the exact available release; no cross-package resolution. | Package, release availability | Registry entry preview |

## Other APIs

This table explicitly covers every remaining `route.ts`/`route.tsx`. Unless a
row says otherwise, private policies also cover mutation replies and failures;
there is no public invalidation tag. `GET, HEAD` describe the supported read
representation when both are exported; unsupported methods retain their own
method rejection contract.

| API route | Methods | Policy / independent lifetime | Owner |
| --- | --- | --- | --- |
| `/workshop-static/registry/v1/current.json` | GET, HEAD | Public 60-second shared TTL; canonical strong ETag, browser revalidation/no-transform; no long-lived projection tag. | Registry current-pointer adapter |
| `/workshop/api/registry/packages/[packageId]/wiki` | GET, HEAD | Public 60-second shared TTL on success; the Wiki's catalog is the source of publication status. | Wiki publication read |
| `/workshop/api/admin/card-manifests` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | CardManifest administration |
| `/workshop/api/admin/navigation` | GET | Private; no-store; fresh actor capability read for the management rail, embedded session included. | Workshop governance / administration |
| `/workshop/api/admin/notifications` | GET, POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Notifications administration |
| `/workshop/api/admin/notifications/[notificationId]` | GET, PUT, DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Notifications administration |
| `/workshop/api/admin/packages` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/packages/[packageRecordId]` | DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/packages/[packageRecordId]/releases` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/packages/[packageRecordId]/releases/[releaseId]` | DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/packages/[packageRecordId]/releases/[releaseId]/restore` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/packages/[packageRecordId]/restore` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/private-objects` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication / Assets cleanup |
| `/workshop/api/admin/private-objects/[privateObjectId]/reprocess` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication / Assets cleanup |
| `/workshop/api/admin/publication-cleanups` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication / Assets cleanup |
| `/workshop/api/admin/publication-cleanups/[cleanupBatchId]/reprocess` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication / Assets cleanup |
| `/workshop/api/admin/publishers` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/publishers/[publisherId]` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/publishers/[publisherId]/punishments` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/publishers/[publisherId]/status` | PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/publishers/[publisherId]/works` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/roles/[publisherId]` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/roles/[publisherId]/[role]` | PUT, DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop governance |
| `/workshop/api/admin/script-review-report-cleanups` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Script Review cleanup |
| `/workshop/api/admin/script-review-report-cleanups/[packageRecordId]/reprocess` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Script Review cleanup |
| `/workshop/api/admin/script-review/agent-settings` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Script Review administration |
| `/workshop/api/admin/uploads` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication / Assets cleanup |
| `/workshop/api/admin/uploads/[uploadIntentId]/reprocess` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication / Assets cleanup |
| `/workshop/api/admin/wiki/agent-settings` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/entries/[entryId]` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/entries/[entryId]/revisions` | POST | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/entries/[entryId]/revisions/[revisionId]` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/generation` | POST | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/packages/[packageRecordId]/entries` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/queue` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/queue/bulk` | POST | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/runs` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/runs/[runId]` | GET | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/runs/[runId]/retry` | POST | Private; no-store. | Wiki administration |
| `/workshop/api/admin/wiki/release-images` | POST | Private; no-store. | Wiki administration |
| `/workshop/api/assets/entry-content/upload-intents` | POST | Private; no-store. | Editor / Assets |
| `/workshop/api/assets/entry-content/upload-intents/[uploadIntentId]/attach` | POST | Private; no-store. | Editor / Assets |
| `/workshop/api/assets/entry-content/upload-intents/[uploadIntentId]/content` | PUT | Private; no-store. | Editor / Assets |
| `/workshop/api/assets/private/[privateObjectId]` | GET | Private immutable preview in browser; shared no-store. Blob/content-version identity in URL. | Assets / Blob |
| `/workshop/api/assets/upload-intents` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Assets / Blob |
| `/workshop/api/assets/upload-intents/[uploadIntentId]/attach` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Assets / Blob |
| `/workshop/api/assets/upload-intents/[uploadIntentId]/cancel` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Assets / Blob |
| `/workshop/api/assets/upload-intents/[uploadIntentId]/normalize` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Assets / Blob |
| `/workshop/api/auth/session` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Workshop session adapter / Auth |
| `/workshop/api/authoring/characters` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/authoring/dashboard/packages` | GET | Private; no-store; actor-scoped package list. | Editor |
| `/workshop/api/authoring/dlcs` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/authoring/mods` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/authoring/packages/[packageRecordId]` | DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/authoring/packages/[packageRecordId]/next-version` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/authoring/submissions/[submissionId]/rejection` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/authoring/submissions/[submissionId]/revision` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/configurations` | GET, HEAD, POST | Retired: 410 private/no-store when enabled; disabled zone 404. No legacy configuration storage or execution. | Retired configurations transport |
| `/workshop/api/configurations/[configurationId]` | GET, HEAD, PATCH, DELETE | Retired: 410 private/no-store when enabled; disabled zone 404. No legacy configuration storage or execution. | Retired configurations transport |
| `/workshop/api/configurations/[configurationId]/upgrade-plans` | POST | Retired: 410 private/no-store when enabled; disabled zone 404. No legacy configuration storage or execution. | Retired configurations transport |
| `/workshop/api/configurations/[configurationId]/upgrades` | POST | Retired: 410 private/no-store when enabled; disabled zone 404. No legacy configuration storage or execution. | Retired configurations transport |
| `/workshop/api/configurations/bootstrap` | POST | Retired: 410 private/no-store when enabled; disabled zone 404. No legacy configuration storage or execution. | Retired configurations transport |
| `/workshop/api/drafts/[draftId]/assets` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/assets/[assetId]` | PATCH, DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/assets/[assetId]/preview/[contentVersion]` | GET | Private immutable preview in browser; shared no-store. Blob/content-version identity in URL. | Assets / Blob |
| `/workshop/api/drafts/[draftId]/basic` | GET, PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/cover` | DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/diff` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/editor` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/entries` | GET, POST, DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/entries/[entryId]` | GET, PUT, DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/entries/[entryId]/conversion` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/entries/[entryId]/metadata` | PATCH | Private; no-store. | Editor |
| `/workshop/api/drafts/[draftId]/entries/[entryId]/source` | GET | Private; no-store. | Editor |
| `/workshop/api/drafts/[draftId]/entries/import` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/entries/recursion` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/entry-order` | PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/opening-presets` | GET, PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/readme` | GET, PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/relations` | GET, PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/reset` | POST | Private; no-store. | Editor |
| `/workshop/api/drafts/[draftId]/resolution-preview` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/style-order` | PUT | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/styles` | GET, POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/styles/[styleName]` | GET, PUT, DELETE | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/submissions` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/validation-findings` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/drafts/[draftId]/validation-runs` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Editor |
| `/workshop/api/healthz` | GET | Operational liveness; no-store; excluded from public Registry invalidation. | Monitoring |
| `/workshop/api/internal/maintenance/consumer-cache` | GET | Bearer-authenticated maintenance; no-store. Acknowledges refresh only after page/API invalidation completes. | Registry invalidation adapter |
| `/workshop/api/operator/whoami` | GET | Private; no-store. | Operator authentication |
| `/workshop/api/readyz/authoring` | GET | Authenticated operational readiness; no-store; excluded from public Registry invalidation. | Owning readiness component |
| `/workshop/api/readyz/downloads` | GET | Authenticated operational readiness; no-store; excluded from public Registry invalidation. | Download-metrics readiness |
| `/workshop/api/readyz/registry` | GET | Authenticated operational readiness; no-store; excluded from public Registry invalidation. | Owning readiness component |
| `/workshop/api/registry/downloads/counts` | GET, HEAD | Public at most 11 seconds; authority-age/as-of headers, snapshot key includes environment and verified Index identity; independent download-ranking tag. | Registry download metrics |
| `/workshop/api/registry/downloads/rankings` | GET, HEAD | Public at most 11 seconds; authority-age/as-of headers, snapshot key includes environment and verified Index identity; independent download-ranking tag. | Registry download metrics |
| `/workshop/api/registry/dymod-keys` | GET, HEAD, OPTIONS | GET/HEAD: shared no-store, private browser revalidation and ETag; re-run published-key subset preflight. OPTIONS: CORS preflight/cache lifetime 86,400 seconds. | Registry key-admission adapter |
| `/workshop/api/registry/packages/[packageId]/downloads` | GET, HEAD | Public at most 11 seconds; authority-age/as-of headers, snapshot key includes environment and verified Index identity; independent download-ranking tag. | Registry download metrics |
| `/workshop/api/registry/packages/[packageId]/releases/[version]/artifact` | GET, HEAD | Private no-store; GET-only 300-second capability URL after consumer authorization; HEAD neither signs nor counts. | Registry artifact consumer |
| `/workshop/api/review/publications` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication |
| `/workshop/api/review/publications/[releasePublicationId]` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication |
| `/workshop/api/review/publications/[releasePublicationId]/attempts` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Publication |
| `/workshop/api/review/submissions` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/assets/[assetId]/preview` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/decisions` | POST | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/diff` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/entries/[entryId]` | GET, HEAD | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/readme` | GET, HEAD | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/script-review` | GET | Private; no-store; fresh reviewer authorization through Review's submission visibility; the client polls while analysis is pending or running. | Script Review |
| `/workshop/api/review/submissions/[submissionId]/script-review/attempts` | POST | Private; no-store; primary-session administrator (`manage_script_review`) retry or bypass. | Script Review |
| `/workshop/api/review/submissions/[submissionId]/section` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/review/submissions/[submissionId]/styles/[...stylePath]` | GET, HEAD | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Review |
| `/workshop/api/validation-runs/[runId]` | GET | Private; no-store; fresh actor/owner/reviewer/administrator or session authorization. | Validation |

## Non-route assets and retained stores

Download counts and rankings share a single projection keyed by cache schema,
environment and verified Registry Index. The v2 Runtime Cache entry stores one
count map and ordered ranking IDs. Each Worker revision reads and writes only
its own schema key; old entries expire within 11 seconds, and a miss rebuilds
from the verified Index and Redis. The public response schemas stay at v1.
Concurrent misses share the result while the cache write runs in the background.
Every endpoint first authenticates the current descriptor and loads the Index
only on a miss. The isolate keeps the last snapshot it validated from the
Runtime Cache or projected, and serves it under the same freshness rule without
reading or validating the entry again.
The directory, publisher and package detail views reuse fresh package counts
inside the same verified browser Registry session. The R2 response
policy remains in place until the
[request and cache comparison](../decisions/2026-11-11-unify-request-rate-limiting.md#cut-repeat-reads-before-changing-cache-topology)
establishes the effect of removing it.

| Surface | Policy / identity | Registry mutation behavior | Owner |
| --- | --- | --- | --- |
| `/workshop/authoring-guide.md`, `/workshop/mvu-fields.md` | Published Markdown references; no-store. | Unaffected; source/deployment owns content. | Workshop static reference tooling |
| `/workshop-static/**` build chunks, CSS, fonts and fixed public assets | Build/content identity and asset policy. | Unaffected; do not purge as Registry projections. | Workshop build/ASSETS |
| Public Registry Index, ReleaseDocument, opening-directory and normalized image objects at authenticated public content origin | Content-addressed immutable R2/CDN bytes. | New content uses a new locator; no broad eviction of historic bytes. Current availability is enforced by mutable projections and consumer admission. | Registry / Blob |
| Signed `.dymod` artifact bytes and temporary private download URL | Immutable artifact hash; private grant/capability expiry. | No public page-cache storage of capabilities or user-specific grants. | Publication / Registry artifact consumer |
| Server verified Registry snapshot cache | Per-runtime reader, descriptor/Index identity; bounded verified entries. Current pointer is read per SSR request. | A changed descriptor selects new verified facts; page/API tags do not clear this identity-safe cache. | Registry materialized reader |
| Browser verified Registry session/Cache Storage and preview Worker | Pinned, verified generation and explicit retry/freshness contract. Personal cards/diffs/configuration state stay local. | Server HTTP invalidation neither mutates a pinned browser session nor stores private previews. | Registry / Previewer |
| Response Store R2 `runtime-cache/<worker-version>/...` and metadata | Version-scoped response entries and invalidation fences. | Hard purge writes tombstones and clears matching edge entries; later requests refill. Old-version storage retirement is a separate operation. | Vinext / Workers Response Store |

## Scope contract and tags

`packages/registry/src/domain/public-cache-policy.ts` owns the shared lifetime and
API tag constructor. Write `R = workshop-registry-public:v1:<environment>` in the
table below. Each published API response retains `R` for an explicit full refresh
and also carries only the applicable scoped tags. For scoped pages, the operation
expands each canonical public path to both internal locale paths, including every
affected historical release. The installed framework already stores each raw
localized pathname as a tag on HTML, full RSC and cacheable loading shells.
The Workshop locale proxy normalizes consumer-page segment encoding in its
internal rewrite. Accepted spellings such as a package ID's literal `:`, `%3a`
and canonical `%3A` therefore reach the same canonical localized pathname and
cache tag, without changing the public URL or its locale preference.
The Response Store may keep distinct outer entries for those public URL spellings;
the common tag makes one scoped purge invalidate all of them.
Those existing page tags and API scope tags are submitted in one awaited provider
purge, avoiding a separate metadata-shard fanout per locale/history entry. No new
page tagging mechanism or framework patch is added. A full/unknown-scope fallback
uses route-pattern `revalidatePath` for directory, package and publisher branches,
so independent configuration/embed shells remain cached.

| API scope | Tag | Meaning |
| --- | --- | --- |
| All published projections | `R` | Explicit force refresh and compatibility fallback. |
| Directory | `R:directory` | All package-list query/filter/cursor variants. |
| Targets | `R:targets` | Global candidate versions and known core dependency paths. |
| Openings | `R:opening-directory` | Published global opening directory. |
| Package | `R:package:<packageId>` | All mutable reads whose visibility depends on that package. |
| Package summary | `R:package-summary:<packageId>` | Latest-package projection. |
| Package history | `R:package-history:<packageId>` | Package release-history projection. |
| Release availability | `R:release-availability:<packageId>:<version>` | Exact overview, relations and preview that change when that release is yanked/restored. |
| Publisher profile | `R:publisher-profile:<publisherId>` | Current publisher detail and responses embedding that profile. |
| Publisher packages | `R:publisher-packages:<publisherId>` | Publisher package-list queries and pagination. |

The exact-release **HTTP API** projects its overview through
`server/materialized/public-reader.ts:projectOverview` and omits publisher and
latest-package/history facts. Its cache therefore survives a publisher-profile
change or another version's publication. The exact-release **SSR page** uses
`domain/public-index-query.ts:getConsumerExactReleasePage` and includes those
facts; it must refresh with its package/publisher family. These are different
projections, not interchangeable names for one query.

## Mutation effects

Scope comes from the persisted Registry request plus the package and release
rows committed with the Registry head, not from an untrusted caller's list of
arbitrary URLs or tags. The planner reads identities and versions only; it
neither decodes the frozen source nor loads the signed Index. Stored facts that
fail validation leave the scope unknown, which means a full refresh. A retry
rebuilds the plan from the same durable identity. Mutation identity, not a
`changed` boolean, establishes which previously committed content needs refresh.

| Trigger | Affected pages | Affected API dependencies | Retained caches |
| --- | --- | --- | --- |
| Release published | Directory; changed package and all its exact-release pages; owning publisher and its package/release family for converged publisher facts. | Directory, targets, opening directory, latest summary/history of the package and owning publisher projections. Existing exact-release HTTP bodies are independent of a newer version. | Unrelated publisher/package pages and APIs; independent shells; immutable objects; TTL-managed reads. |
| Publisher profile changed | Directory, publisher page and all package/exact-release pages embedding that publisher. | Directory/targets search and summaries containing publisher facts; publisher detail/package lists and latest-package bodies. | Historical exact-release HTTP overview and content partitions; opening directory; entry preview; other publishers. |
| Package withdrawn/restored | Directory, affected package/exact-release pages and owning publisher aggregate. | Package visibility, directory, targets, opening directory and publisher visibility/package list. | Other package content and unrelated publisher pages; independent shells. |
| Release yanked/restored | Directory, affected package and its exact-release pages, owning publisher aggregate. | Latest summary/history, target candidates, opening directory, exact availability/relations/entry preview and owner package list. | Other exact-release HTTP content partitions when their bytes and visibility are unchanged; unrelated packages. |
| CardManifest content changed in an ordinary Registry request | None: page projections do not embed CardManifest or resolved target graphs. | Targets only. | Directory, package/publisher pages and other APIs, including opening directory. |
| Descriptor-only snapshot renewal | None. | None of the long-lived published projections. Current-pointer TTL/ETag remains independent. | All published projection caches; renewed descriptor references the same Index bytes. |
| Explicit `card_manifest_reconciliation` deployment/operator request | All mutable Registry pages: directory, package/exact-release pages and publisher pages. | All `R`-tagged published projections, even when reconciliation finds no content drift. | Configuration and embed shells, private APIs/pages, immutable objects and independent TTL reads. |
| Unknown scope: a maintenance GET without scope header, an undecodable header (400), a missing, unsucceeded or foreign request, invalid stored scope facts, or a scoped refresh still refused from the sixth delivery | Same explicit mutable Registry full refresh. | All `R`-tagged published projections. | The same independent surfaces above. |

The explicit reconciliation message intentionally combines drift reconciliation
with an operator full refresh. It is used after active deployment and by the
cache smoke. Ordinary `card_manifests_changed` mutation handling remains scoped
to Targets; these two intents are distinct even if they share a publication
service. Scheduled deliveries that find no content changes or only renew a
descriptor retain caches.

A same-package new version changes historical **pages** through latest/history,
but not older exact **HTTP API** content. A publisher change updates display and
search facts, but cannot justify evicting README/entry/image bytes of every
release. README, raw README, entries and assets remain readable for an existing
yanked release while its package is available; they carry package-visibility
tags without release-availability tags. Package withdrawal changes visibility of
all its release APIs; release yank changes only the projections that expose availability or require an
installable release. All admitted variants of an affected API are invalidated
through tags, so pagination and query differences cannot leave stale siblings.

## Refresh, failure and mixed-version behavior

The Registry Queue consumer commits a request before refreshing its affected
pages and acknowledges the message after refresh. A pointer already switched
in R2 is finalized in PostgreSQL on redelivery, then refreshed by the same
consumer. The authenticated internal maintenance GET returns 204 after
backing-store and edge invalidation. Only a receiver that cannot decode the
scope (400) makes the transport report `refresh_scoped_consumer_cache` and fall
back to one full refresh. Any other refusal, whether a dispatch failure, a 5xx,
a redirect or a refused purge, redelivers after a minute with the same scope.
From the sixth delivery (`REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT`), a refused
scoped refresh reports `consume_registry_metadata_scoped_refresh` and falls back
to one full refresh in that delivery. If the full refresh fails, Queue
redelivers.

The optional `X-DaoYuan-Registry-Cache-Refresh` header carries strict plain
JSON, without an Envelope, with bounded Registry request IDs. The consumer uses those IDs for releases
and metadata alike. The bearer check runs first; malformed scope returns 400.
A headerless request performs the existing full refresh.

All new public API responses retain the unscoped tag alongside narrower tags, so
legacy full refresh remains effective. Worker response-store data is scoped to
the deployed Worker version: new workers do not inherit old-version entries
without the scoped tags. Published Registry and R2 history is unchanged. The maintenance cutover drains old Workflow and Queue requests before retiring their refresh scope.

This compatibility is a wire contract, not cross-version cache coherence.
The current [Workers cache configuration](https://developers.cloudflare.com/workers/cache/configuration/)
isolates cache entries by Worker version, and the installed Response Store also
names metadata by version. A refresh affects the receiving version's namespace;
the optional header does not fan it out to other active versions. Starting a new
version cold does not cover a later commit by an older execution. If versions
overlap while content mutations are still running, release operations must
reconcile the active serving version after those commits; the post-deployment
forced reconciliation remains available for that purpose. Changing namespace
sharing or adding cross-version mutation delivery requires its own coherence
design, beyond this dependency-scope change.

The refresh plan is rebuilt for repeated terminal-success, recovered-commit and
redelivered empty-queue cases. `changed: false` can mean that the pointer/ledger
already committed, while the prior cache acknowledgement was lost. The owning
recovery path must still finish refresh. Publication retries retain their durable
publication/attempt or committed request identity and can rebuild the same narrow
scope. A delivery starts only its named request, after finalizing any snapshot
an earlier delivery left `ready`. First deliveries scope the refresh to the
recovered and the named request, deduplicated. A redelivery rebuilds the named
request's scope: once its ledger has finalized, the writer answers with its
`refreshRequestId`. A request another delivery recovered still has its own
unacknowledged wake-up, because a snapshot becomes `ready` only inside a delivery
that addresses its request, and that delivery acknowledges only after
finalizing; that wake-up rebuilds its scope on redelivery. Maintenance snapshots
are covered by the explicit full reconciliation or need no refresh. Only a
dead-lettered wake-up whose recovering delivery's refresh also failed loses its
scope; the post-deployment forced reconciliation or an operator full refresh
covers it.

The HTML/RSC operational smoke warms both representations, each in its own
baseline POP, publishes one forced reconciliation message, and observes each
representation's `HIT -> MISS|EXPIRED -> HIT` transition after that shared
trigger. A second publication is unnecessary to prove the same invalidation
reaches both caches. Acceptance requires the Response Store's `X-Vinext-Cache`
status on every probe; an outer `CF-Cache-Status` transition alone cannot
establish that this path ran. Authorization for a production smoke is still a
production-operation decision; local adapter tests do not establish a live
Cloudflare HIT or purge.

The forced reconciliation proves only the full route-pattern refresh. Scoped
page invalidation depends on concrete localized pathname tags that the installed
framework derives from the locale proxy's rewrite, and a purge whose tags match
no stored entry still reports success. Its scoped mode is therefore the only
live evidence for that path:

```sh
pnpm -s daoyuan verify smoke-revalidation --target preview --request <request-id> --page <invalidated page> --control <retained page>
```

`<request-id>` is a succeeded `workshop_registry_publication_requests` row in
the same environment whose effect covers the invalidated page, such as the
`release_published` request for that package. The control page must lie outside
that effect, for example another publisher's page. The smoke sends the existing
`request_committed` wake-up; an empty FIFO makes the consumer refresh exactly
that request's scope. Both pages are warmed in HTML and RSC; the invalidated
page must show `HIT -> MISS|EXPIRED -> HIT`, and the control page must keep a
same-POP HIT after that purge. A full or fallback refresh invalidates the
control page and fails the smoke rather than passing. Pending FIFO work can widen
the refresh scope to another request; use an empty FIFO to isolate the scoped smoke.
Run the scoped mode in the environment under acceptance when verifying a change
to page scope, tags, the locale proxy, or the installed vinext, adapter or
Response Store versions.

## Ownership and matching

`@daoyuan/registry` owns data dependencies and the invalidation request contract.
The App maps those requests to its configured routes and cache headers.
`@daoyuan/publication` preserves commit -> refresh -> workflow completion;
metadata Queue consumption preserves commit/recovery -> refresh -> acknowledge.
The Cloudflare provider awaits the Response Store's backing-store and edge
purge; the patched store acknowledges only after its shard's queued tombstones,
including those of an earlier refused refresh, are accepted, and adds no retry
owner.
The provider must not add a second cache, purge retry loop or independent edge
purge owner.

Implicit page tags include route ancestors and isolate page branches. Published
API scope tags cover all admitted variants of the same logical read. Tag matching
is equality against entry tags; it is not an unconstrained URL substring match.
A hard purge does not pre-render replacements. Mutation scope should cover data
that changed while leaving independent cached responses available.

## Owning sources

| Responsibility | Source |
| --- | --- |
| Public API lifetime/tag vocabulary and refresh header | [`public-cache-policy.ts`](../../packages/registry/src/domain/public-cache-policy.ts), [`consumer-cache-invalidation.ts`](../../packages/registry/src/domain/consumer-cache-invalidation.ts) |
| SSR package/publisher/directory projection dependencies | [`public-index-query.ts`](../../packages/registry/src/domain/public-index-query.ts), [request-owned page reads](../../apps/workshop/src/app/workshop/_lib/public-registry.ts) |
| Exact HTTP overview/content projection dependencies | [`public-reader.ts`](../../packages/registry/src/server/materialized/public-reader.ts) |
| Release mutation and publisher-family convergence | [`index-composer.ts`](../../packages/registry/src/server/publication/index-composer.ts) |
| Canonical localized page invalidation tags | [Workshop locale proxy](../../apps/workshop/src/proxy.ts) |
| Page/provider invalidation and API headers | [`consumer-cache.ts`](../../apps/workshop/src/platform/registry/consumer-cache.ts), [`public-cache-policy.ts`](../../apps/workshop/src/platform/registry/public-cache-policy.ts) |
| Publication completion and recovery | [`orchestration.ts`](../../packages/publication/src/workflow/orchestration.ts), [Cloudflare Workflow entry](../../apps/workshop/src/platform/providers/cloudflare/workflows/publication.ts) |
| Metadata drain/maintenance and acknowledgement | [`metadata-queue-consumer.ts`](../../packages/registry/src/server/publication/metadata-queue-consumer.ts), [`maintenance.ts`](../../packages/registry/src/server/publication/maintenance.ts), [Workshop Queue routing](../../apps/workshop/src/platform/providers/cloudflare/registry-metadata-consumer.ts) |
| Authenticated refresh transport | [`maintenance-request.ts`](../../apps/workshop/src/platform/providers/cloudflare/maintenance-request.ts), [maintenance handler](../../apps/workshop/src/app/workshop/api/internal/maintenance/consumer-cache/_lib/handler.ts) |
| Full and scoped HTML/RSC verification | [`consumer-revalidation-smoke.ts`](../../apps/workshop/tooling/maintenance/consumer-revalidation-smoke.ts) |

Existing adapter/lifecycle tests retain the failure cases for backing-store/edge
purge acknowledgement, post-commit refresh failure, empty redelivery and recovered
publication. Scope tests must also retain unrelated warm responses and the
independent shells while clearing every affected historical page and API variant.
