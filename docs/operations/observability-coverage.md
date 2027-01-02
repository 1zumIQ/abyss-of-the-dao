# Observability coverage matrix

Companion to [application and platform observability](./observability.md). The
inventory follows the Worker entry points (`fetch`, `scheduled`, `queue`,
Workflow `run`, Durable Object RPC/Alarm/WebSocket) and their current source modules.
The [capability specification](../architecture/capability-package-boundaries.md) defines
the ownership rule: feature diagnostics/readiness and their tests stay with the
complete App feature or capability; Monitoring keeps common telemetry mechanisms.
Wiki and Workshop observability retain their capability boundaries. Apps own
deployment configuration, framework registration and configured sinks. Wiki owns
catalog browsing and preferences; Check IP's badge remains in `@daoyuan/ip-badge`.
Paths in this inventory identify evidence rather than deciding ownership by name.
"Platform" means native Cloudflare spans/invocation logs; it needs no code.

Legend: **span** = application `traceOperation`/`runFailurePhase` name;
**record** = structured failure log (Workshop `workshop.failure`, Wiki JSON event).

## Producer families

One row per kind of operation owner, for what the workflow tables below repeat:
how a failure leaves Effect, how it is classified and what joins its records.
Work leaves Effect through `runPromise`, `fork` or `Lifetime.await`, which record
the failure's kind, its companion failures and the names of the
`Effect.fn('<owner>.<operation>')` spans it passed
([failure run](./observability.md#diagnostic-ownership-at-error-boundaries)).
Lint enforces the exits, and keeps no baseline for a swallowed failure or a
defect turned into a failure.

| Family | Owner and reporter | Classification | Local span evidence | Across the boundary | Falls back to | Effect-free entries |
| --- | --- | --- | --- | --- | --- | --- |
| Tavern host, scripts and widgets | `tavern-runtime`, `embed`, `terms-widget`, `character-creator`; the controller's consented reporter, or the console | Host outcomes keep the reason; unrecognized values stay defects | Stage from `HostOperationScope`, not a span | No trace context: host messages carry evidence and `actionId` | `workshop.action_id`, `daoyuan.failure_id` | The loaders and bridge clients in [`effect-free-files.json`](../../tooling/verification/module-boundaries/effect-free-files.json), for their bundle size |
| Browser Apps and Workers | `previewer`, `editor`, `registry`, `workshop-client`, `applause`, `notifications`, `search`; the App's consented reporter | Typed failures are shown; `failWithRaisedDefects` also raises a bug to the page | Named spans in `editor`, `registry`, `search` and `applause`. `previewer`, `workshop-client` and `notifications` name few: their reporter call states `operation` and `stage` itself, so a span would repeat it | None sent: `tracePropagationTargets` is empty, and Worker channels carry no trace | The server's failure ID and Ray ID, or the preview Worker's record ID | The Applause widget, the snapshot byte reader and the start of the preview Workers |
| Cloudflare Workers and routes | `apps/{workshop,wiki,notification-worker,og-worker,check-ip}`; Workers Logs, and Sentry for Workshop and Wiki | A dependency that is down is a reported 503; a rejected request keeps an internal reason | `withFailurePhase` copies each phase to the native span | Native traces inside one Worker invocation and its bindings; RPC results carry no failure ID | `X-DaoYuan-Failure-Id`, `cf-ray` | None |
| Workflows, Queues, Durable Objects and Script Review | `validation`, `publication`, `script-review`, `workshop`; the step or delivery that settles the run | `readFailureKind` decides the retry: a defect is terminal | Phase and span names on each step record | Not carried: a new invocation starts a new trace | `executionId`, `workItemId`, `attempt` | `script-review/src/sandbox/runner.ts`, copied verbatim into an image |
| Storage, auth, HTTP and cache adapters | `redis`, `database`, `r2`, `cache`, `auth`, `http`; the operation that called them reports | A tagged error with a bounded `reason`; the cause stays local | Spans such as `workshop.redis.*`, `cache.read-runtime`, `http.read-body`, `database.run-transaction` | Same invocation as the caller | The caller's record | None |
| Operations CLI and builds | `daoyuan-ops-cli`, `cli`, `workers-builds`; the redacted run log and one JSON envelope | `CommandFailed` tells a missing executable, a timeout, a signal and an exit code apart; a bug keeps its stack in the run log | Operation steps in the run log | Not carried | A provider's failure ID or Ray ID, when its answer has one | None |

Verified locally, by tests: a browser read that fails keeps the server's failure
ID and Ray ID (`workshop-client/src/data/http.test.ts`,
`monitoring/src/failure-reference.test.ts`), and a Workflow run reports a
terminal step failure once under its run's identity
(`workflows/validation.workers.test.ts` in workerd). Not verified: that any of
these spans reach an exported, sampled trace. That needs a deployed release, as
[diagnostic acceptance](./observability.md#diagnostic-acceptance) describes.

## Workshop (Worker `daoyuan-workshop[-preview]`)

| Workflow | Remaining gaps |
| --- | --- |
| Session, identity | — |
| Authoring reads/mutations | Returned rejections carry a check rather than a phase; package create/delete and next-version paths keep their existing phases |
| Validation request | — |
| Workflow start and settlement | — |
| Validation Workflow | Workflow instance status and replay counts stay in the Workflows platform |
| Publication Workflow | — |
| Script Review admission | — |
| Script Review analysis view | — |
| Script Review analysis Workflow | Records outside steps repeat when Workflows replays the run; Agent RPC failures surface through the dispatch record; tool failures are recorded stage failures in the report, and the Sandbox discards tool stderr, which may quote submitted code |
| Script Review Agent sandbox | — |
| Maintenance (`10 */2` Cron) | Other overdue items are listed only in cleanup administration |
| Wiki publication requests | A created instance that never runs shows only in the Workflows dashboard |
| Wiki publication Workflow | The run record repeats if Workflows replays a finished run. [Runbook](./wiki-datasets.md#signals) |
| Wiki generation Workflow | Lane results are logged, not stored; Agent rounds show only as Workflow steps |
| Cleanup Queues | Asset expiry has no provider step to report; [redelivery policy](./observability.md#repeated-attempts) |
| Registry metadata Queue | A redelivery that fails differently is a warning until the last delivery; an unknown dependency target reads `catalog_invalid`, and the target is only in the cause |
| Registry reads, current/Index | — |
| Downloads, counters | — |
| Asset upload/normalization | Upload intent, attachment and preview paths keep their existing phases |
| Share creation and landing | An expired share's landing writes no record |
| Notification administration | — |
| Readiness | — |
| Unhandled render/route errors | Errors a client component throws only during SSR carry no digest here; the browser renders them again and reports its own failure. An error that stops the HTML shell reaches a route `error.tsx` (such as `admin`) without its digest, so that screen shows a browser ID |
| Runtime terminations (`exceededMemory`, `exceededCpu`, `exceededWallTime`) | workerd exposes no heap figure; fetch invocations write no start record and are found through `invocation.coResident` and their shared end time |
| Browser mutation actions (administration, review decision, publication retry, authoring, notification administration) | Local Preview actions keep their own presenters, which copy the reason, subject and evidence their notice states after the canonical block (see Browser and Tavern). Every copied report is the [canonical block](./observability.md#copied-report-and-per-failure-send), and each failed action or data read its transport reports offers the per-failure send under its reference (a 4xx rejection or revision conflict stays copy-only); the Entry image picker's add tile, the Dismiss/Undo notification toasts and a locally detected moderation outcome mismatch offer only the copy action |

## Notifications (Worker `daoyuan-notifications[-preview]`)

| Workflow | Entry → owner | Stages | Terminal records | Remaining gaps |
| --- | --- | --- | --- | --- |
| Notification ticket | `POST /api/notifications/v1/ticket` in the notification Worker | Session read and ticket issue spans | `notification_failure` with `operation: ticket` and `rayId` on an unexpected failure; the 503 carries `X-DaoYuan-Failure-Id` | No Sentry SDK in this Worker, to keep its bundle thin; records stay in Workers Logs and Issues |
| Notification WebSocket upgrade | Notification Worker `fetch` → Durable Object `fetch` | Session read or ticket verification and socket accept spans | `notification_failure` with `operation: connect`, `channel` and `rayId` | Close and error frames are not logged (client-driven, high volume) |
| Notification socket request | `NotificationFeed` or `NotificationUser` `webSocketMessage` | Platform invocation spans | `notification_failure` with `operation: socket_request`, `op`, `channel` and the upgrade's `rayId`; the failed response frame carries `failureId`. A send that fails on an open socket is `socket_send` | Domain rejections are ordinary response codes and are not logged |

## Social images (Worker `daoyuan-og[-preview]`)

| Workflow | Entry → owner | Stages | Terminal records | Remaining gaps |
| --- | --- | --- | --- | --- |
| Image request | `/api/og*` in the OG Worker's `fetch` → `serve.ts` | Named read and render steps | [OG Worker records](./observability.md#og-worker-records): `og_failure` with the ID its 500 carries, `og_rejected`, `og_share_unreadable`, `og_image_cache_failure`, `og_ingress_unavailable` | A missing or hidden subject writes no record |

## Wiki (Worker `daoyuan-wiki[-preview]`)

| Workflow | Entry → owner | Stages | Terminal records | Remaining gaps |
| --- | --- | --- | --- | --- |
| Applause read/write | `api/applause/**` | `wiki.applause.*`, `wiki.redis.*` | `applause_api_failure` with its operation (`apply_applause`, `read_applause_quota`, `read_applause_rankings`, `read_applause_weekly_rankings`); each record names its `stage` and `reason`, where a storage failure says whether the store timed out, refused or answered unreadably, and a script's refusal keeps its own reason; identical 503 records are limited to one per 30 s and the next one counts the skipped ones in `suppressedRecords`; the global write fuse is a warning; 1% sampled rate-limit records carry `sampleRate` | Applause 503 responses carry no failure ID, because the matching record may be suppressed |
| Weekly Cron revalidation | `scheduled` → `cron-revalidate` | `dispatch`, `response` | `[applause-cron]` info; `applause_cron_failure` + Sentry with `scheduledAt`, route status, redirect pathname and `revalidation` (`unknown` after a dispatch exception, `not_confirmed` after a rejected response); the error is rethrown, so the scheduled invocation still fails | The run is not retried. Since the [Response Store purge patch](../../patches/README.md#workers-response-store-purge-acknowledgement), a rejected response is expected while refused edge purges, including other purges' work, are still queued on the Wiki's store; the store's alarm still completes them |
| Image optimization | native `fetch` → `WikiImageBinding` | `wiki.image.source_fetch`, `wiki.image.source_body`, `wiki.image.transform` | `wiki_image_failure` (non-404), operation `optimize_image`, with `stage` (`config`, `source_response`, `transform_response` or the failed phase, such as `wiki.image.source_body`), provider status/code and `rejection` (`status`, `content_type`, `missing_body`); source transport failures add fetch-to-header and first-byte durations beside the existing phase duration, bytes read and safe response metadata (content type/length/encoding, cache status/age/colo); 5xx responses carry `X-DaoYuan-Failure-Id`; a configuration failure names its `invalidVariables`; repeated refusals of one kind are recorded once per 30 s with `suppressedRecords`; discarding a rejected body cannot replace the rejection. A 400 warns `wiki_image_rejected` with its `reason` (`parameters`, `quality`, `source`, `width`, or `encoding` for a published image spelled differently), never the URL | — |
| Share image, [rollback route](../architecture/og-image-worker.md#rollback) | `api/og` → `platform/sharing/og` | platform | `wiki_share_og_failure`, operation `render_share_og`, with the failed read as its `stage`; the 500 carries its failure ID. A 400 warns `share_og_rejected` with its `reason` (`missing_version`, `invalid_version`, `missing_name`), never the query | — |
| Discord OAuth callback | `api/auth/discord/callback` | stage variable | `oauth_callback_failure` + `providerRequest/Reason/Status`, runtime facts | — |
| Other Auth routes (session, logout, avatar, embed, OAuth start, DPoP and external attempts) | `api/auth/**` except the callback, through `defineAuthRoute` in `platform/auth/server` | Fixed operation and actual route stage | `auth_request_failure` with original exception and a correlated 503. A signing key or replay store that fails is `DpopServiceUnavailable` with its `stage` (`auth-token-key`, `auth-proof-key`, `auth-replay-store`), and a request body this server cannot read is `RequestBodyReadFailed`; neither is answered as a client error. Normal 4xx/pending responses and a client that disconnects while its body is read stay silent | The check that rejected a token or proof is only the `daoyuan.reason` of a sampled `dpop_*` span; the response never names it |
| Catalog/search, pages | vinext | platform | Workers Issues (5xx, uncaught) | No application spans; static data reads |
| Optional Applause content (homepage top, rankings board) | `orReducedView` in `platform/applause/optional-read` | `ranking_read` | `wiki_applause_content_unavailable`, once per 30 s: a warning for an unavailable store, an error for a bug; the reduced page stays out of the response cache | A prerender without the store's configuration records the warning too |
| Agent Knowledge search | `api/v2/catalog/agent/search` → `platform/publishing/server/agent-knowledge` | Named search steps | `wiki_agent_knowledge_failure` with the ID its 503 carries (a stale search resource is a warning); `wiki_agent_knowledge_degraded` warning when the fallback answered; `wiki_agent_knowledge_config_invalid` when the switch cannot be read, which serves no Agent output | A request its client aborted writes no record |
| Sharing | `api/og`, share pages → `platform/sharing` | `sharing.og.*` | `wiki_share_og_failure` with the ID its 500 carries; `wiki_share_unreadable`, once per 30 s and without the share's ID, for a stored share that does not decode and so opens as expired | The missing stored share of an expired link writes no record |
| Rate-limited routes, zone proxy and feature flags | `platform/providers/cloudflare` | `rate_limit` | `wiki_ingress_unavailable` (`limiter-unbound`, `limiter-failed`), an error once per 30 s, because the route then refuses every request with 503. Warnings: `wiki_zone_proxy_failure`, `wiki_feature_flag_unavailable` with its `flag` (`flags-unbound`, `flag-unreadable`, once per 30 s and flag) | A request over its limit writes no record |
| Catalog pointer Durable Object | `WikiCatalogPointer` | `wiki_catalog_pointer_*` | `wiki_catalog_pointer_load_failure`, once per 30 s: `copy-missing` or `copy-unreadable` with a `state` of `absent` or `unreadable`. Its reads then fail and it stores nothing until a published copy is readable | — |
| Unhandled render/route errors | native `fetch` → vinext `onRequestError` → `@daoyuan/wiki-observability/server` | Recorded phase of the failed operation (for example `wiki.redis.hmget`) | `wiki_request_failure` + Sentry exception with concrete `path`, `routePath`, `renderSource`, `rsc`, `prefetch`, `rayId`, the `renderDigest` of a Server Component error (`daoyuan.render_digest`) and `responseStage` (`pending` before the Response, `responded` after its status was sent, `completed`, `canceled`); `wiki_request_canceled` warning without Sentry only for the renderer's abort raised inside a downstream cancel of the render stream (`cancelInitiator: downstream`, serialized `cancelReason`) | Native invocation outcome and final status stay in Workers Logs; correlate by `rayId`. SSR-only errors carry no digest, and an error that stops the HTML shell reaches `share` and `embed` `error.tsx` without it, as in Workshop |
| Runtime terminations | Every export of `cloudflare-worker.ts` through `platform/providers/cloudflare/entry` → `@daoyuan/monitoring/entry` and `/invocation`: `fetch`, `scheduled`, `WikiImageBinding`, `WikiSubjectBinding`, `WikiCatalogPointerBinding`, `WikiPageRefresh.refresh` and every `WikiCatalogPointer` method and its alarm | `traceOperation` lists the running operation | A `daoyuan.invocation.start` record for the Cron pass, page refresh and catalog pointer alarm; every record that spreads `readRuntimeFailureFacts` and every Sentry event carries the isolate ID and in-flight invocations. [Query](./observability.md#runtime-terminations) | As for Workshop |
| Unusable published Datasets | native `fetch` → `serveCatalogRequest` in `platform/catalog/unavailable` | — | One `wiki_dataset_unavailable` warning per 503 answered: `method`, `path`, `resource` (`pointer`, `catalog`, `dataset`, `entry`, `resource`, `search` or `unknown`), `key` and the `failureId` of the failure's own `wiki_request_failure` record and Sentry event; the response carries the same ID in `X-DaoYuan-Failure-Id`. Their count over the Worker's requests is the 503 rate | A read that fails inside a Suspense boundary streams a 200 and writes only `wiki_request_failure`. [Runbook](./wiki-datasets.md#signals) |

## Operational tooling (CLI and Workers Builds)

These commands write to stdout/stderr and exit non-zero on failure; they have no
Sentry client. `formatCliFailure` (`@daoyuan/cli/failure`) prints the final
failure with every `AggregateError` member and cause, bounded to five levels and
ten members, with URL queries, bearer tokens and `*_TOKEN=`/`*_SECRET=`-style
assignments redacted. Wiki, Workshop and Check IP build and deployment steps run
through `runCommand` (`@daoyuan/cli/command`): the step's output is inherited,
and a startup failure, nonzero exit or signal names the step only by tool and
first subcommand.

The [operations CLI](../compose/spec/workshop-cli-operator-authority.md)
(`pnpm -s daoyuan …`) runs the owner operations below
and reports failures as one redacted JSON envelope on stdout: `status`
(`failed`, `blocked` or `manual_required`, with exit codes 1, 2 and 3), the
`failedStep`, its `reason`, the `missing` inputs and the granular
`debugCommand` to inspect or retry that step. The operation's own output,
including the reports listed here, goes to the redacted `logPath` under
`.daoyuan/runs/<id>/`. The table names the CLI command beside each legacy command
it replaces.

| Command | Owner | Failure report | Remaining gaps |
| --- | --- | --- | --- |
| `daoyuan db migrate` | `apps/workshop/tooling/database/run-migrations` → `safe-migration-runner` | Failure code and fixed message; journal entries before the run, migrations this run committed, the interrupted migration as `not committed` or COMMIT sent without acknowledgement (rerun reconciles), a lock release failure after the primary failure, and driver causes as class name plus SQLSTATE/errno only. A connection cleanup failure after a completed run still lists what it committed | Driver messages are withheld because they can quote SQL values |
| `daoyuan scripts release` | `apps/scripts/tooling/release/release-script-assets` | Failed step, completed steps and the remote state that step implies; the publish failure is the cause | — |
| `daoyuan scripts publish` | `apps/scripts/tooling/release/publish-script-assets` | `ScriptPublishError`: failed phase (`release_upload`, `release_verify`, `promote_read`, `latest_upload`, `cdn_purge`, `latest_verify`), confirmed release/latest object counts, the upload whose outcome is unknown, and whether `latest` is unchanged, possibly mixed, unpurged or unverified; provider error as cause | — |
| Workshop `deploy:*`, Workers Builds | `apps/workshop/tooling/deployment` | Failed step named by tool and subcommand; "Worker was deployed, but …" for Sentry release or Registry Queue handoff failures, with each member and cause | Wrangler's own output is inherited, not summarized |
| Wiki `cf:*`, Workers Builds, `daoyuan deploy check\|rollback --worker wiki`, `daoyuan sentry reconcile` | `apps/wiki/tooling/build`, `tooling/daoyuan-ops-cli/src/domains/deploy` | Failed step named by tool and subcommand; full cause chain; "Wiki Worker version … was deployed, but Sentry release tracking failed" names the version to reconcile | — |
| Check IP Workers Builds | `apps/check-ip/tooling/build` | Failed step named by tool and subcommand; artifact read failures keep their cause | — |
| Notification and OG Worker `cf:*`, Workers Builds, `daoyuan deploy check --worker <notifications\|og>` | `apps/{notification-worker,og-worker}/tooling/build` → `tooling/workers-builds` | Failed step named by tool and subcommand; invalid deployment input names only the variable | — |
| Database rebaseline, remote preflight/verification, identity grants (`daoyuan db preflight\|verify-remote\|bootstrap-admin\|grant-role`); root `tooling/**` verification runners | `apps/workshop/tooling/{database,identity}`, `tooling/**` | Existing reports | Not audited against this matrix; their messages and exit codes are unchanged |

## Browser and Tavern

Workshop browser and Tavern Sentry clients (consented) report exceptions with
client context; Local Preview Worker replies carry the Worker's exception chain
as bounded text that the page rebuilds (see
[cross-boundary continuity](#cross-boundary-diagnostic-continuity)). Browser
errors correlate to the server through the response's failure ID
(`X-DaoYuan-Failure-Id`, or the original `X-Workshop-Failure-Id`) and Ray ID,
which the browser event carries as `daoyuan.failure_id` and
`daoyuan.request_id`; no trace propagation is enabled.
Worker runtime failures reject all pending main/detail/Tavern requests with the
same original error; deliberate session disposal remains a normal termination.
For `workshop.reason:host-json-invalid`, filter by `workshop.classification`
and inspect `contexts.WorkshopTavernBridgeActionError.evidence.hostRequest`
on the page event or `contexts.host_evidence.request` on the host event.
A user who opts in from the failure notice sends only that page failure.
Host v13 carries the failing endpoint and response separately from any
other requests cancelled with it. Check `bodyKind`, `reader`, `ownText` and
`ownJson` to distinguish a null stream with instance readers from a stream
that delivered zero bytes. A missing byte count means the stream was not
measured. `unexpected-end` describes the JSON syntax. It cannot establish
network truncation. The diagnosis excludes response text, arbitrary headers
and parser messages. `settings-json-invalid` instead identifies invalid
JSON inside the decoded settings document.

Tavern read failures before a write remain not-submitted and are reported without
being mistaken for a confirmed write conflict; an acknowledged Worldbook save
stays unknown until the final comparison proves it. Local Preview
apply-plan rejections carry their package/entry subject and bounded comparison
evidence (Ledger, signed and observed Regex IDs by scope; inventory differences;
unavailable inputs) as explicit Worker reply fields, so the action notice,
copied report and Sentry error context agree; diagnostics stay copyable with
remote reporting off. The action notice uses the preflight overlay's reason and
subject text and offers a new check only for evidence that was not yet loaded.
Copied Tavern reports and both events state one outcome (a possibly partial
apply is `unknown`, not a known partial change); the copied `Tavern change` line
adds the finer state (`not-modified`, `partially-written`, `possibly-partial`,
`written-unverified`, `written` or `unknown`); a session that
ends while an apply awaits its result is presented and copied as unknown
completion. The preflight finding shows the reason and the entry's name with the
bounded comparison evidence (four IDs per fact, the rest counted); the copied
report and event carry the code and the full bounded evidence. Inventory evidence names
entries whose kind differs, and evidence that fails its schema is reported as
omitted with its kind, issue count and schema paths. Remaining gaps: a
Ledger/physical inventory difference that is not a membership, kind or order
difference (for example a physical source outside the capture) still has no
entry-level evidence, and omitted evidence is not partially shown. Both live protocol
decoders retain Zod causes without copying rejected messages. Wiki Auth reports
unexpected terminal transport/decode/5xx failures through the existing consented
browser reporter, including token-exchange failures projected to a safe response.

### Tavern surfaces

The controller's consented client reports for every Tavern surface; the others
forward to it (see [Tavern surfaces without an SDK](./observability.md#tavern-surfaces-without-an-sdk)).

| Surface | Entry → owner | Stages | Terminal records | Remaining gaps |
| --- | --- | --- | --- | --- |
| Workshop connection | `installWorkshopTavernHost` → `runtime/host.ts` connection scope | `frame loading`, `frame startup`, `session offer delivery` and other connection stages | Console `[trace=<id>]`, consented event with `daoyuan.failure_id` = trace; the modal shows the ID and copies stage, reason and code | A connection failure before consent arrives is never sent (consent travels over that connection) |
| Workshop bootstrap | `runWorkshopTavernBootstrap` → `entrypoint/bootstrap.ts` | `bootstrap` with its admission or bootstrap reason as `code` | Console line, forwarded event; the notice names the ID and copies the facts | No controller on the page (load failed) leaves the failure local |
| Character Creator | `createCharacterCreatorHost` scopes and `creatorFailureOf` → `diagnostics.ts` | Creator operation (`opening start`, `load-draft`, …) | Console line, forwarded `character_creator_*` event with `creatorBuildId`; the panel shows the failure ID | Reported only while a Workshop session has granted consent on the same Tavern page |
| Term Widget | `loadTermWidget` and `install`/`autoInstall` → `terms-widget/src/entrypoint` | `term widget loader`, `term widget install` (index `fetch`, `timeout`, `http-status`, `json`, `schema`) | Console line with trace, forwarded event | Content-frame load failures in the popover stay Console-only; same consent condition as the Creator |

## Check IP (Worker `daoyuan-check-ip`)

| Workflow | Entry → owner | Stages | Terminal records | Remaining gaps |
| --- | --- | --- | --- | --- |
| IP badge | vinext route `GET /` → `modules/ip-badge/server` | platform | `check_ip_detection_failure` (`resolve_client_network`) when no valid client address exists, with `provider` and each consulted header's `missing`/`invalid` state, never its value; `check_ip_request_failure` (`render_badge`) with the original exception before the platform 500. Every record is the shared server failure record (`app: "check-ip"`) and carries a `failureId`; the failed-detection badge answers with it in `X-DaoYuan-Failure-Id`. Cloudflare requests (`rayId`) are errors; other providers warn | No Sentry client; Workers Logs/Issues are the destination. Unknown and CN countries are normal warning badges and stay silent |

Tavern controller reports, correlated by `workshop.action_id`, state whether the
Installation Ledger was read, absent or never obtained; each apply write's
outcome (`confirmed`, `not-submitted`, `conflict-not-applied`, or `unknown` while
an acknowledged Worldbook save awaits final comparison or after a lost response)
with the overall completion; and the final verification status with its readback
slot. Successful optimized saves remain unknown until the final full-target
comparison proves them confirmed; a failed or unverified final capture never
promotes them. A final capture that fails on a read after every write was
acknowledged is reported at once as operation `final capture` and read once
more; a second failure is reported as the `prepared apply` failure. Regex identity
rejections in target materialization carry the Ledger and compared Regex IDs,
and the workload snapshot always lists the failed entry and those IDs by scope.
Host reads that fail before their
deadline name the operation, elapsed time and the owned request phases, as
timeouts do. Host message v8 carries these facts to the Workshop page as the
failure's evidence, so its notice, copied report and Sentry
event state the same completion: a known partial change (`partial-confirmed`) is
reported as partial with re-read-and-preview guidance, and an unknown completion
asks for verification before applying again. Remaining gaps: a page connected to
a v7 Scripts host still sees only the v7 diagnostic and reports the evidence as
unavailable; the
Workshop event does not carry the Tavern runtime's workload sample or Regex
identity focus, which stay in the Tavern event correlated by
`workshop.action_id`.

### Browser and Scripts failure UI

| Surface | Failure evidence kept for the user | Remote destination | Remaining gaps |
| --- | --- | --- | --- |
| Wiki favorites storage | A stored favorites list that cannot be read (malformed JSON, an invalid value, or a newer `schemaVersion` from a newer build) or a blocked read is kept unchanged, including bytes another tab (possibly a newer build) writes after hydration, which every write and import re-reads first: the page works on an in-memory list, a persistent en/zh notice explains it, and only **Replace saved favorites** (not offered for a newer version, which offers a reload) writes over it. Import from a migration code refuses to merge into such a list. A failed write keeps the change in the tab and says it was not saved. The copied report names the operation, `storage.unavailable` or `storage.unreadable.<reason>`, the stored version and byte length, never the content | None: expected browser state | Display settings (version, portrait, images) still replace an unreadable value with their default |
| Workshop package favorites storage | Unreadable bytes (malformed, invalid package IDs, or a newer `schemaVersion`) and blocked storage are kept unchanged; every write re-reads storage first. Favorite controls are disabled and their en/zh title names the cause (unreadable or unavailable storage); a failed write shows an en/zh error toast | None | No Replace or copy-diagnostics action yet: only clearing this site's data recovers unreadable bytes. Only this code writes the key, so this is not expected outside a downgrade |
| Character Creator draft storage and actions | Operation, stable reason (`storage.<code>`, `rule.<code>`, `creator`, `unexpected`), known chat/draft outcome (`chat-unchanged`, `draft-not-saved`, `draft-unconfirmed`, `opening-pending`), the build identity (`build.id`, a content hash of the shipped Regex artifact (bundle, CSS, loader and metadata) that the build prints and writes to `authoring-notes.md`, and `build.workshopOrigin`) and the original cause chain in copyable English diagnostics; unexpected errors also reach the local console with their stack | None: the creator runs in a Tavern message iframe without a Sentry client | The build ID identifies the Regex artifact, not the Workshop package version or installation that carried it; a 503 without a failure record (no reporter installed, or a reporter failure) still omits the forwarded failure ID |
| Notification center (`@daoyuan/notifications/ui`, Wiki and Workshop) | `NotificationRequestError` keeps the operation (`read_*`, `vote`, `acknowledge`, `dismiss`, `restore`), the stage (`transport`, `response` for an undecodable body or result, `rejected` for a decoded code), the status mapped from the code, the server record's failure ID, a refused ticket's Ray ID and the original cause. Its `reason` tells an open timeout, a closed or unopened socket and an unanswered request apart. A failed write is `not_applied` only for a decoded 4xx rejection; a lost or undecodable response or a 5xx is `unconfirmed`: a vote rereads the poll and resets its draft to the saved choices, saying so only when that read succeeded; if it failed too, the vote says the choices may be out of date and offers **Reload poll**, and dismiss/Undo say the refreshed list decides. A lost connection reads as a connection failure. List, detail, vote and dismiss/Undo failures offer copyable diagnostics with operation, stage, code, status, diagnostic ID and write outcome | Each app's consented browser reporter, passed as `reporting`, receives undecodable responses, 5xx and lost write responses under the server's failure ID when present; background read failures are reported once per kind per account scope, and offline reads and business rejections stay local | A socket close with no request in flight is not reported; a pending request keeps its close code as the cause |
| Creator ↔ Workshop opening-directory iframe | Bridge error replies add optional `reason`, `httpStatus`, `failureId` and `retryAfterSeconds`; the creator records whether its own timeout happened before or after the bridge handshake | Server records only | Older bridges report only the code, which the creator shows as unavailable evidence |
| Applause Widget (`<daoyuan-applause>` runtime and `/embed/applause` iframe) | `daoyuan-applause-error` keeps `scope`, `code`, `message` and `retryable`, and runtime errors add optional `evidence`: `ready-timeout` says whether the iframe fired `load` (`loadEventFired`, which browsers also fire for network, CSP and error pages), `protocol-error` names the undecodable message's version and type and whether it arrived before ready, `unsupported-top-layer` its stage. Runtime errors are written once to the local console, and so is a failed prewarm, which raises no event (`prewarm: true`; a denied region stays quiet); attribute errors (`missing-character-id`, `invalid-*`) stay quiet. Messages for other channels, owners or revisions are ignored as before. The Wiki `/embed/applause` page relays applause it did not complete as action errors (`applause-failed`, `applause-unconfirmed`, `rate-limited`, `quota-exhausted`) with an optional `retryable`, once per failed write and addressed to the interaction that applauded, which the host still accepts for its last eight released interactions; a write whose response was lost, unreadable or a 5xx is `applause-unconfirmed` and not retryable, here and in the Wiki's own notice ("may not have been counted"), while a 4xx rejection stays "Applause failed" | None: the Widget has no Sentry client; hosts receive the public event | `iframe-load-failed` covers a browser iframe `error` and a confirmed regional denial during an active attempt. Regional denial reports `Applause is unavailable in this region.` and allows `retry()`. Cross-origin failures rarely fire `error`, so most network or CSP failures arrive as `ready-timeout`, which can also mean the page arrived but never answered. An older applause page sends no action errors, and the host keeps `retryable: true` for one that omits the field. Read and write failures leave one `[applause]` line on the iframe's own console, with the status, error code and Ray ID of a response it could not use; ranking read failures otherwise stay inside the iframe, but applause that a read's service cooldown discards or stops tracking is still relayed. The relay is best effort at the edges: long-press applause trimmed by a quota update, or a new interaction's single tap that completes a 100-applause batch, is not reported to that interaction. Events carry no Scripts release ID |
| Term Widget embed frame (`dao-modal-frame`) | The fallback states a localized en/zh reason in its `role="status"` region: untrusted or missing source, browser load error, an `error` the page reported, no response in time, or undecodable messages from the trusted frame. Undecodable messages do not fail the frame; they explain a later timeout. Load, page and timeout fallbacks write their evidence (target, whether `load` fired, timeout, the page's reported message and path, the undecodable envelope's version and type, never its payload) to the console | None | No public event carries this evidence. A timeout cannot tell a network or CSP failure from a page that arrived without answering. Source rejections stay off the console as integration errors |
| Term Widget term index | A rejected `install()` keeps `stage` (`fetch`, `timeout`, `http-status`, `json`, `schema`), `url`, `httpStatus` and the original `cause`; Preview diagnostics copy the message with a bounded cause chain. `autoInstall()` still resolves `undefined` on failure, but writes the staged error once to the console with `console.warn` without `debug`, and passes it to an optional `onInstallFailure`; the loader turns it into an `install-failed` event, so the Preview panel concludes with the runtime's own reason (and reports it as `autoInstall failure`) instead of suggesting host detection | None | The Preview panel still probes the index separately for its HTTP status and record count. An older runtime ignores `onInstallFailure`, so its panel keeps the previous conclusion |
| Tavern external Auth host bridge | A host opener that throws for the external Auth or Workshop recovery URL is logged to the local console. For the Auth URL the host also sends `external-auth-open-failed` (bridge ID only, never the reason), and the frame ends the attempt at once as `navigation-unavailable` instead of waiting for its deadline | None | An opener that returns `null` is not treated as a failure: TauriTavern hands the URL to the system browser, so `null` does not show that nothing opened. A Workshop recovery opener failure still relies on the recovery UI's copyable URL. Frames released before the message keep their bounded timeout |

#### Browser and Script failure audit

A pass over the surfaces in #167 against its acceptance requirements, beyond
the rows above:

| Surface | Outcome |
| --- | --- |
| Workshop and Wiki route and root error screens | One shared `@daoyuan/ui/route-error` screen (#68): reason copy, retry, diagnostics with the reported failure ID and operation (the render digest instead for a server-rendered failure that arrives with it, whose server record holds it; such a failure sends no browser event and its upload reports `recorded`. A route `error.tsx` that vinext renders for an error that stopped the HTML shell gets no digest and keeps a browser ID), and an upload switch whose outcome reports the delivery evidence (`sent`, `recorded`, `failed`, `unavailable`, `unconfirmed`) rather than an SDK event ID. Local diagnostics stay available with reporting off |
| Copied reports and per-failure send (Workshop, Wiki) | Every Workshop and Wiki surface copies the canonical block from `formatFailureReport`: reference, app, runtime, build ID, UTC time, operation, stage, reason, code, outcome, HTTP status, server diagnostic ID and Ray ID when known, surface facts and the cause chain by names, codes and Zod issue paths. Blocking surfaces offer `FailureUploadSwitch`, which sends through the consented channel under the copied reference: mutation, authoring and administration actions, data-read panels, the Registry snapshot panel, the notification center's list and detail failures and notification administration, the Local Preview failure and Tavern apply warnings and the Tavern migration notice. A server-rendered failure's block names its render digest (`Render digest`) as the reference instead of a browser ID. Only failures their owner reports offer the send; 4xx rejections, revision conflicts, image normalize upload failures, notification failures the server recorded and server-rendered failures recorded under their render digest stay copy-only. Copy only as well: the favorites storage notice (a browser state with no error to send), Script Review's recorded analysis failure (a server record), Local Preview checks that are not reported (`stale`, `busy`, cancelled) and the small surfaces above. The Tavern runtime, Character Creator and Term Widget keep their own formatters for now |
| Wiki catalog, gallery and search data reads | Failures are reported as `catalog_data_read` with path and identity; a search that fell back to its second index reports `degraded: true`, and one with no index left is reported once per loader; an interrupted read reports nothing; gallery and search state views keep their localized retry copy without a copy action |
| Local Preview | Failure notices, the preflight overlay and copied reports share one disposition (code, reason, subject, bounded evidence, outcome); see Browser and Tavern |
| Browser DPoP state | Current-only by design: unreadable or old IndexedDB state becomes a new anonymous generation and asks for sign-in again; no user content is held there. A store the browser refuses is reported only by the login, consumer check or logout that needs it, as `DpopStorageError` with its stage, reason and exception name; a bug in the store or the signing code is reported as itself |
| Character Creator, Widgets, notification center, favorites, Applause | See the rows above |

Remaining uncertainty is stated rather than inferred: an iframe timeout cannot
tell a network or CSP failure from a page that never answered; the Creator build
ID identifies the Regex artifact, not the package release; a v7 Scripts host
reports newer Tavern evidence as unavailable; and a host opener that returns
normally is not proof that the system browser opened.

## Cross-boundary diagnostic continuity

What a failure carries across each runtime boundary, how the records on either
side correlate, and what verified it. Compatibility follows each boundary's own
lifecycle in [schema evolution](../architecture/schema-evolution.md).

| Boundary | Lifecycle | Carried across | Correlation | Verification | Remaining limits |
| --- | --- | --- | --- | --- | --- |
| Local Preview main, selected-detail and apply-plan Worker channels | Current-only, one build and session: v4, v3, apply reply v3 | Failure code, stage, reason, subject, bounded evidence or `evidenceOmission`, and the exception as bounded name/message/stack text with up to five causes | An unexpected failure's reply, and a state whose check the solver refused, carry the `failureId` of the Worker's Console record, which the page reuses | `preview-worker-failure-report.test.ts` (real Worker responders and codecs, structured clone, session, serialized Sentry envelope, copied report); built-dist Chromium and WebKit test of the emitted Worker | Error own properties and trace context are not carried; an unavailable optional document or card original is recorded only in the Worker Console, and its ID shows in the page |
| Nested resolver Worker | Current-only, same build: v2 | Solver failure stage, exception text, known Worker error source locations and retained omission counts when forwarded to the page | The preview Worker wraps the resolver failure as the cause of its own; the page reports it once | `resolver-channel.test.ts` (both realms, structured clone, browser-shaped `ErrorEvent`) | A solver rejection reaches the page's report through the main channel; the check stays incomplete |
| Worker `error` events | Browser platform | Message, file, line and column; `error` is null in Chromium and WebKit | — | Chromium and WebKit probe; `worker-exception.test.ts`, `worker-channel.test.ts` | `ErrorEvent` covers parsing, evaluation and runtime errors and is read as `worker-runtime`; a plain Event stays `worker-load` without detailed script error information |
| Workshop page and Tavern host MessagePort | Independent Scripts release; host messages v1–v13 | Failure `evidence`: Ledger, writes, completion, verification, failed host read (v8), requested changes, guard and host checkpoints, numeric download progress, failed response shape, global reset writes and the first final-readback difference (v13) | `workshop.action_id` and `daoyuan.action_id` in both runtimes' events | Host message codec fixtures, bridge tests and `response-diagnostics.spec.ts` | A v7 host or a lost terminal leaves the evidence unavailable |
| Creator and Workshop opening-directory iframe | Independent bridge v1 | `reason`, `httpStatus`, `failureId`, `retryAfterSeconds` | The forwarded server failure ID, read from either header | Bridge and route tests | Older bridges send only the code |
| Workshop, Wiki and Check IP HTTP responses | Additive headers; historical responses may omit them | `X-DaoYuan-Failure-Id` (Workshop also sends the original `X-Workshop-Failure-Id`); public bodies keep their code-only envelopes | The browser event reuses the server record's ID and keeps the response's Ray ID; a response mapped from an error an inner owner already logged carries that record's ID | Route and client tests, `failure-reference.test.ts` | Applause 503 responses carry no ID |
| Workshop to notification Worker RPC | Service binding | Result codes; an RPC exception as the Workshop record's `cause` | Notification ID (`workItemId`) and time | Handler tests with stubs and a real binding in the workerd suite | The Worker's own record ID does not cross the RPC |
| Queue deliveries and Workflow steps | Durable messages and payloads | Failed stage, `attempt`, `workItemId`, `executionId`, classified step failure | `workItemId` across deliveries and dispatches, `executionId` across step attempts | Consumer and Workflow tests with Cloudflare stubs | Workflows hands `run()` a serialized copy of a step error |
| Cron and Durable Object Alarms | Platform | Phase, retry count and outcome | The record's `failureId` | Wiki and Workshop scheduled-handler tests | — |

Local tests use Node structured clone, jsdom, Cloudflare runtime stubs and the
installed Sentry SDK's serialized envelope. They do not prove native Workers RPC,
Queue or Workflow serialization, remote Workers Logs collection or Sentry
ingestion; those need a new event after an authorized release, read back as
described in [diagnostic acceptance](./observability.md#diagnostic-acceptance).

## Investigation queries

Workers Logs (Query Builder or `wrangler`):

- From a response header: filter `failureId = "<X-DaoYuan-Failure-Id>"`, then open
  the record's `$workers.requestId` invocation and, when sampled, its trace.
- From a browser event: its `daoyuan.request_id` tag is the Ray ID; filter
  `$metadata.requestId` (or a record's `requestId`) by it to find the invocation
  even when the server wrote no failure record.
- From a Sentry event: take tag `daoyuan.failure_id`; `release` is the Worker
  version (`$workers.scriptVersion.id`); `workshop.execution_id`/`workshop.attempt`
  identify background executions.
- A publication incident: filter `executionId = "publication-<attemptId>"` to list
  every `retry_*`, `fail_*`, terminal and `recover_*` record across attempts and
  invocations, ordered by `attempt`.
- A validation run across dispatches: filter `workItemId = "<validationRunId>"`.
- A Script Review attempt: filter `actionId = "<attemptId>"` for its admission
  dispatch, Workflow, Sandbox and report-read records, or `executionId =
  "script-review-<attemptId>"` for the run; the same identities are
  `daoyuan.action_id`/`daoyuan.execution_id` attributes on its `script_review.*` spans.
- For Script Review and Wiki Summary, match `agent.turn` and `agent.answer` by
  `executionId` and `stepName` to compare [usage, forced answers and quality](../../packages/agent-runtime/README.md#agent-turn-measurements).
- A deleted package's Script Review reports: filter
  `operation = "consume_script_review_report_cleanup" AND workItemId = "<packageRecordId>"`.
- Queue retries: filter `operation = "consume_asset_gc"` and group by `attempt`.
- Notifications: on the `daoyuan-notifications` Worker, `event = "notification_failure"`,
  group by `operation`, `retryable`, `overloaded`. Filter `account` and compare with
  that user object's `$workers.durableObjectId` invocations.
- R2 failures: use the actionable view in
  [expected Response Store misses](./observability.md#expected-response-store-misses-in-r2-spans).
  It excludes only `r2_get` spans with entrypoint `ResponseStoreBinding`, code `10007`
  and a `runtime-cache/` key. Count those misses with the expected-miss view as a
  cache-efficiency signal.

Unsampled traces: Production traces are head-sampled at 10%, so a failure record
can exist without a trace. The record's own `exception`, `phase`, `durationMs`,
`classification` and attempt plus invocation `wallTimeMs`/`cpuTimeMs` remain the
evidence; do not infer causality from neighbouring timestamps.
