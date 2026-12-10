# Application and platform observability

Sentry owns application errors. Cloudflare Workers owns runtime logs, invocation
metrics, platform traces and Workers Issues. Keep these destinations separate:
the Workshop and Wiki server, Workshop and Wiki browser, and Tavern Sentry
clients disable Sentry Logs, transactions and trace propagation. Browser and Tavern
reporting keeps its existing user opt-in. Do not add a second tracing SDK or export Workers logs
and traces to Sentry.

## Failure reporting contract

A user's blocking failure must be pinpointable from its report alone: the Sentry
event, the Workers Logs record or the diagnostics the user copies. Every
producer follows the [failure reporting contract](../decisions/2026-12-08-failure-reporting-contract.md):

- **One reference.** `@daoyuan/monitoring/failure-reference` owns the failure ID
  (`createFailureId`, `parseFailureId`), the `X-DaoYuan-Failure-Id` response
  header and its reader (`readFailureIdHeader`, which also accepts Workshop's
  original `X-Workshop-Failure-Id`), the Ray ID reader (`readRayIdHeader`) and
  the shared Sentry tags (`daoyuanFailureTags`). Workshop failure responses send
  both headers while shipped Scripts releases and open pages read the original.
- **Every ID resolves.** A failure response carries the ID of the record that
  describes it, also when an inner owner logged the same error first
  (`recordedWorkshopFailureId`). When no Workshop reporter is installed in the
  isolate, `reportWorkshopFailure` still writes the `workshop.failure` record
  itself, at error level with `reporter: "unregistered"`, and returns its ID;
  operators find entries that bypassed their wrapper by that field. A browser failure after a response keeps that
  response's failure ID and Ray ID.
- **Server-rendered errors resolve by render digest.** A Server Component
  error streamed inside a Suspense boundary, or one that `global-error`
  shows, reaches the browser's error screen with only a `digest`, which the
  same error carries when vinext calls `onRequestError`. Both apps record it as
  `renderDigest` (`daoyuan.render_digest`), and `readRenderDigest` decides on
  both sides: an error that carries one was recorded by the server, so the
  screen shows the digest instead of a browser ID and the browser sends no
  event (its upload reports `recorded`). An error that stops the HTML shell and
  lands on a route `error.tsx` arrives without its digest and still shows a
  browser ID. See [server-rendered errors](#server-rendered-errors).
- **One tag vocabulary.** Workshop, Wiki and Tavern events all set
  `daoyuan.failure_id`, `daoyuan.action_id`, `daoyuan.request_id` (Ray ID),
  `daoyuan.work_item_id`, `daoyuan.execution_id`, `daoyuan.operation`,
  `daoyuan.stage`, `daoyuan.reason`, `daoyuan.outcome` and
  `daoyuan.render_digest` when known, beside
  their existing `workshop.*` and `wiki.*` tags. Tavern events set
  `daoyuan.failure_id` to the host trace that the Console line and the failing
  surface print (the connection modal, the bootstrap notice, the Character
  Creator panel and its copied report, the Term Widget's Console line), and
  `daoyuan.action_id` to the Workshop action. See
  [Tavern surfaces without an SDK](#tavern-surfaces-without-an-sdk).
- **The owner names the operation.** Shared transports report under the
  caller's subsystem and fixed operation (`sendWorkshopMutation` requires
  `report`) and record the query-free `endpoint`, status and Ray ID.
- **Causes survive boundaries** (see the lint below), and writes state their
  outcome.
- **Every Worker entry is observed by structure.** Each app exports its
  default handler, Workflows, Durable Objects, Agents and RPC entrypoints only
  through one wrapper per entry kind (`platform/providers/cloudflare/observed-entry`
  in Workshop, `platform/providers/cloudflare/entry` in Wiki, over
  `@daoyuan/monitoring/entry`). The wrapper installs the app's reporter, runs the
  invocation record and applies the app's Sentry options; a Cron pass, Queue batch
  or alarm that throws is reported once (an error an owner already recorded is not
  recorded again). An RPC entrypoint's method or fetch failure goes back to its
  caller, which owns the operation and reports it: the entrypoint marks it
  (`isReturnedToCaller`) and its Sentry options drop the `handled: false` event the
  SDK captures for every rejected entrypoint method, which would carry no record or
  failure ID. Each app's Worker test enumerates `cloudflare-worker.ts` and fails
  on an export that bypassed its wrapper.
- **Effect failures keep their structure.** Server Effect code leaves Effect through
  `@daoyuan/monitoring/effect` (`runServerEffect`, `runInvocationEffect`), which
  keeps the failure as raised, records whether it was declared (`failureKind:
  failure`) or a defect (`defect`), and attaches the run's other failures, which
  the record's `exception.related` lists. When the owner names no stage, the
  innermost Effect span is the stage (`readFailureStage`), and the outermost the
  operation of a shared server record.
  Workshop route handlers run their cores through `respondWorkshopRoute` or
  `runWorkshopRoute` (`src/app/workshop/api/_lib/http-effect.ts`): a failure the
  area's projection answers with a client status, or an upstream outage or
  timeout behind its 503, is a declared `WorkshopRouteFailure` reported under
  its original error with `failureKind: failure`; anything else is a defect.
  Both keep the area's response and `X-DaoYuan-Failure-Id`, and the core's
  `<owner>.<operation>` span names the stage when the owner recorded none.
  A span stage is the Workshop record's `stage` field and `daoyuan.stage`
  only: an owner-recorded phase alone enters `errorProjection.phase` and the
  Sentry fingerprint, so migrating code under a span regroups no issue.
- **Only deployed environments report.** `cloudflareServerSentryOptions` and
  `initializeConsentedBrowserSentry` stay disabled for `development` and
  `test` (`isReportingEnvironment`), even with a DSN, because local development
  shares the Preview DSN and its events carry workstation paths.

### Copied report and per-failure send

Every report a user copies from a Workshop or Wiki failure is one canonical
block from `formatFailureReport` (`@daoyuan/monitoring/failure-report`). It is
browser-safe, dependency-free and small, so the Tavern runtime, Character
Creator and Term Widget bundles can use it too. Its fixed English labels are a
copy contract; support reads them in this order, and a field that is unknown or
fails its format check is left out, never truncated:

```text
Diagnostic ID: <failure ID: the browser event, if sent, carries the same one>
Render digest: <render digest, in place of Diagnostic ID for a server-rendered failure>
App: workshop | wiki
Runtime: browser
Release: <build ID>
Time (UTC): 2026-12-08T09:30:15Z
Operation: <owner's fixed operation>
Stage: <deepest known stage>
Reason: <owner's specific reason>
Code: <stable error code>
Outcome: not_sent | rejected | committed | partial | unconfirmed
HTTP status: <status of the failed response>
Server diagnostic ID: <server failure ID, only when it differs from the reference>
Ray ID: <cf-ray of the failed response>
Action ID: <one user action across runtimes>
<surface facts, such as Package, Entry, Field, Duration (ms)>
Error: <name [code] (Zod issue paths and codes)>
Cause 1: <the same for each cause, at most five>
```

Values are single-token labels, IDs and non-negative integers. The cause chain
names each error, its `code` property and the first three Zod issue paths and
codes; record keys that are not identifiers show as `[<key>]`. Error messages,
response bodies and user content never enter the block. A surface whose report
already carried a reviewed free-text line keeps it after the block: Local
Preview's comparison and host evidence and Script Review's safe failure
message. Workshop surfaces format through `formatWorkshopFailureDetails`, Wiki
surfaces through `formatWikiFailureReport`; both fill the app, runtime and the
build ID Vinext defines. Several failures shown together are joined with
`joinFailureReports`.

Browser reporting stays opt-in. A blocking failure surface that shows copyable
diagnostics also offers the error screen's upload switch
(`FailureUploadSwitch` in `@daoyuan/ui/diagnostics-upload`), which turns on the
same origin-wide opt-in and sends the failure in view. Only a failure its
owner reports can be sent: a 4xx rejection, a revision conflict or a
notification the server already recorded stays copy-only, because the switch
sends on arrival while the opt-in is on. The app declares once whether its
deployment can report (`DiagnosticsUploadAvailability`, provided by
`WorkshopShell`, `WorkshopSiteNotifications` for the notification center beside
it, and Wiki's `CatalogClientComposition`), so embeds and deployments without a
DSN show no switch. The send reuses the consented channel, under the ID the
copied report shows: `workshopClientFailureHandle` and
`withWorkshopFailureUpload` (Workshop) and `wikiClientFailureHandle` (Wiki)
keep one reference, time and upload per error, preferring the response's
server failure ID. A Workshop handle offers its upload only once
`reportWorkshopClientFailure` has reported the error, so
`workshopMutationFailureDetails` and `workshopDataFailureDetails` attach the
send exactly to the failures their transports report. A server-rendered failure, which the server
recorded under its render digest, is never offered. In a toast the switch
goes in the actions: an urgent toast's description is also mounted in a hidden
announcement.

### New failure path checklist

Before merging code that can show a user a failure or fail a background run:

1. The failure is reported once, by the owner that knows what failed, with a
   fixed operation name and the deepest known stage (`runFailurePhase`). A
   wrapper's phase, such as a transaction callback, is not the stage.
2. The original error is the `cause` of every mapped error. A composite check or
   a fallback code names the specific check, field or reason that failed and the
   differing facts (IDs, counts, sizes, expected and observed values), never
   only a generic code such as `unexpected-error` or `(root): Invalid input`.
3. A write states its outcome: `not_submitted`, `committed`, `partial` or
   `unknown`. A lost acknowledgement is `unknown`.
4. A failure response carries `X-DaoYuan-Failure-Id` (through
   `mapAndReportWorkshopHttpFailure`, `setFailureIdHeaders` or the app's
   failure logger), and its client keeps the ID and the Ray ID
   (`readFailureIdHeader`, `readRayIdHeader`) and shows the ID in the copied
   diagnostics.
7. A surface that shows the failure copies the
   [canonical report](#copied-report-and-per-failure-send) and, when it blocks
   the user, offers the per-failure send under the same ID.
5. Expected outcomes (cancellation, domain rejections, cache misses, user
   permission) stay out of error-level reports and spans.
6. A test proves the record, the header and, where the path reports to Sentry,
   the serialized event's `daoyuan.*` tags. Workshop test configurations run
   with the capturing reporter of `@daoyuan/workshop-observability/testing`
   installed, as production installs one on every entry: it writes nothing to
   the console, returns a real failure ID, and `capturedWorkshopFailures()`
   gives what was reported, so a test asserts the ID its response carries.

**Effect code** adds:

8. Every failure a caller can act on is a tagged error (`Data.TaggedError`)
   with a single-token `reason`, the `outcome` when a write is involved, and
   the original as `cause`. A tagged error the owner does not project is
   reported under its tag and reason, not `UnknownFailure`.
9. Operations are `Effect.fn('<owner>.<operation>')`, and a stage that must
   appear in traces and failure phases is `withFailurePhase('<stage>')`, which
   records the phase and its duration on the Effect clock.
10. The code leaves Effect through `runServerEffect` (a caller that awaits) or
    `runInvocationEffect` (a Worker invocation: background work goes through
    `WorkerBackground`, which ties it to `ctx.waitUntil` and reports its
    failures). A declared failure is mapped by `onFailure`, never treated as a
    defect; interruption is never reported.
11. A new Worker export goes through its app's entry wrapper; the export test
    names its kind. After `pnpm build:cloudflare`,
    `pnpm --filter @daoyuan/workshop test:worker-entries` boots both built
    Workers in workerd and constructs every Durable Object and Agent, starts
    every Workflow and calls every entrypoint; add a new entrypoint to its list
    and a new Workflow to its expected reports. A Workflow started with an empty
    payload must report the rejection once, under its operation and a named
    kind; an Agent Workflow is rejected by the Agents SDK before its run. The
    Workers' output stays captured unless the probe fails.
    `pnpm verify:local` runs it after the build.

## Capability and delivery ownership

`@daoyuan/monitoring` owns telemetry mechanisms and shared consent/reporting
infrastructure. Each complete capability owns its operation spans, failure semantics,
diagnostic projections and read-only readiness queries with the behavior they assess.
Apps bind configured SDKs/sinks, deployment identity and readiness routes; endpoint
composition does not make domain queries or business failure classification App-owned.
The [capability specification](../architecture/capability-package-boundaries.md) defines
the target. Source paths and coverage records below describe current implementations
and remain valid migration evidence, without claiming those moves are complete.

## Consented Sentry diagnostics

Sentry error events preserve the SDK's exception chain, complete stack frames,
source context, Debug IDs, error properties, contexts and attached diagnostic
files. The Workshop failure projection adds correlation tags and grouping; it
does not replace the original error or act as an event-field whitelist.

Workshop and the Wiki share one browser reporter in `@daoyuan/monitoring`:
`browser-sentry-loader` keeps the SDK out of the entry and starts it only after
opt-in, `browser-sentry` owns the error-only SDK configuration and the consent
checks in `beforeSend` and the transport, and `error-reporting-preference` stores
the single opt-in. `browser-failure-channel` owns the state around caught
failures: the reporter slot the consented bootstrap installs and the wait for
it, sending each error at most once, and the `sent`/`recorded`/`failed` outcome
of an error screen's upload. `createConsentedSentryFailureReporter` captures each
failure in its own scope and confirms delivery. An upload's status follows
the delivery evidence rather than the SDK event ID: `sent` needs a 2xx
response; a consent or sanitizer drop, a refused response or a failed request
is `failed`; no response before the timeout is `unconfirmed`, because
nothing shows whether the event left the browser or may still arrive; and `unavailable` means no reporter
captured it, for example when the SDK chunk did not load. Capability owners retain
failure meaning and diagnostic projections; App bindings supply deployment identity,
console/sink configuration and route correlation. Current Wiki/Workshop records,
diagnostic IDs and scope tags remain compatible as their implementations move.
Workshop capacity checks belong to their capability owners, and failures with a
render digest remain reported by the server in both apps.
The route error screen in `@daoyuan/ui/route-error` reports through a
`RouteFailureReporting` interface, which each app implements once: Workshop in
Workshop Client (`shell/route-failure-reporting.ts`, over Workshop
Observability's reporters) and Wiki in its observability layer
(`route-failure.ts`); the screen offers the upload switch
only when that implementation can upload. Client code asks the observability
layer whether browser reporting is available (`isWorkshopBrowserReportingAvailable`,
`isWikiBrowserReportingAvailable`) instead of reading the public variables
itself. Both apps share an origin, so one choice in Settings >
Diagnostics (`@daoyuan/ui/error-reporting-settings`) applies to both. Each app
passes its own `@sentry/nextjs` module and event processing: Workshop adds its
failure projection; Wiki events carry `daoyuan.app: wiki`, and Wiki route error
pages add `wiki.failure_id` and `wiki.operation`. The Wiki uses the Workshop
Sentry project and DSN with its own build flag,
`NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED`.

Both Workers build their server SDK options with `cloudflareServerSentryOptions`
from `@daoyuan/monitoring/cloudflare-sentry`: errors only, with LinkedErrors and
ExtraErrorData, no default integrations (so no request headers or cookies) and
default PII off. Each app gates it on its own Worker variable plus `SENTRY_DSN`:
`DAOYUAN_WORKSHOP_SENTRY_ENABLED` or `DAOYUAN_WIKI_SENTRY_ENABLED`, which must be
exactly `true` with a valid DSN, in an environment other than `development` or
`test`. See [Wiki server failures](#wiki-server-failures).

Browser and Tavern events share client context: user agent, reported engine
version, viewport, secure/embedded state and relevant runtime capabilities.
The page origin, referrer origin, browser-provided ancestor origins and document
visibility distinguish insecure embedding and background-tab timing. A missing
referrer or unsupported ancestor-origin API does not prove the absence of an
embedding host; paths and queries from the referrer are not collected.
Android WebView reports its Chromium version when the user agent exposes it.
Other hosts retain their reported engine and user agent rather than inventing a
WebView version. Tavern additionally reads the public
`TavernHelper.getTavernVersion()` and `getTavernHelperVersion()` APIs. The latter
is the JS-Slash-Runner version. Missing version APIs leave the value unavailable.

Use the SDK's ExtraErrorData and LinkedErrors integrations for error properties
and causes. ExtraErrorData only extracts the root error and its direct cause;
the shared adapter also applies that SDK extractor to deeper causes and bounded
AggregateError children. It visits at most the root plus five related Error
objects, with identity-based cycle handling. Linear properties retain
`cause_<depth>_<name>` contexts; aggregate paths also include `errors_<index>` so
siblings with the same Error name do not overwrite each other. All contexts pass
through the same final credential redaction.
Lint keeps those causes attached in production code. ESLint's
`preserve-caught-error` covers built-in errors thrown from a `catch` block, and
the `daoyuan-errors` plugin (`tooling/verification/error-causes`) applies the
same rule to custom `*Error` classes (`caught-error-cause`). That rule also
covers promise rejection handlers (`.catch(fn)` and `.then(onFulfilled, fn)`),
and reports a catch clause or handler that throws a new error without binding
the caught value. The plugin also requires custom error
constructors to accept `ErrorOptions` or a cause and pass it to `super()`
(`error-options`). An intentional exception, such as a cause that could carry
secrets, uses an inline disable with its reason; Sentry redaction still applies
to causes.
Failed Tavern entry/regex projections retain that specific input;
failed applies include their scope and relevant environment settings. Do not
traverse all chats, characters, worldbooks, local storage or unrelated settings.
SDK normalization depth is 8, exception message length is 16 KiB and LinkedErrors
keeps five causes. These are `REPORTED_FAILURE_LIMITS` from
`@daoyuan/monitoring/failure-limits`, which every Sentry client passes explicitly
and every other reporter of a failure chain uses too. The browser
keeps at most 30 request/navigation breadcrumbs; DOM and console breadcrumb
collection are disabled. Default automatic PII collection remains disabled.

### Tavern surfaces without an SDK

Only the Workshop controller holds a Tavern Sentry client, and only it receives
consent, from the authenticated Workshop iframe while a session is connected.
The bootstrap, Character Creator and Term Widget bundles carry no SDK and no
consent source. They hand reportable failures to the controller through its
shipped v1 bridge, `Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1')`
on the Tavern page (`@daoyuan/tavern-runtime/host-operations`:
`createSurfaceFailureReporter`, `forwardToWorkshopFailureReporter`). The call
shape stays `(operation, error, actionId?, diagnostics?)`; the surface adds the
host trace it printed as `diagnostics.failureId`, and a controller that reads it
reports under that trace, so `daoyuan.failure_id` equals the ID the surface
shows. An older controller ignores the field, reports under its own trace and
keeps the surface's ID in the `diagnostics` context. Without a controller, or
without consent, nothing leaves the page; the surface still shows its ID and its
Console line still prints `[trace=<id>]`.

| Surface | Reported | Shown to the user | Operation tag |
| --- | --- | --- | --- |
| Connection-failure modal | The connection scope's failure (Console + event) | Failure ID field and **Copy details**: failure ID, stage, reason, code, release, capabilities, browser, cause chain | `connection` stage names, such as `frame_startup` |
| Bootstrap notice | The `bootstrap` failure, forwarded from the script frame | The failure ID in the notice; clicking it copies the same facts and closes it, and a denied clipboard leaves a persistent warning that repeats the ID | `bootstrap` |
| Character Creator | `isReportableCreatorFailure` failures: host failures and unexpected errors; expected checks, rules and storage outcomes stay local | **Failure ID** beside the outcome; the copied report's `trace` line | `character_creator_<operation>`; `diagnostics.creatorBuildId` names the Creator build |
| Term Widget | `term widget install` (term index fetch, status, JSON, schema, timeout) and `term widget loader` (runtime load or registration) failures; cancellations are not failures | The Console line's trace | `term_widget_install`, `term_widget_loader` |

The event's `release` is the controller's Scripts release, which can differ from
the surface's build; the Creator's `creatorBuildId` and copied `build.id` name
its own.

### Bounded workload context

Report the scale of the operation, not a copy of every input. Owners reuse values
already available to the failing operation: counts, declared/received bytes,
completed/total items, configured limits and elapsed time. Unknown values remain
absent or `null`; zero means the collection was read and was empty. Diagnostics do
not trigger another database query, host request, download or full serialization.

Tavern reports a `tavern_workload` snapshot from synchronous host memory at the
time of capture, after consent and before lazy SDK loading. It covers global,
current-character and active-preset regex/script collections independently. Each
available source contains the exact count, configured-enabled count, source enable
state, source-text character total, invalid-item count and at most the five largest
items' IDs/names/sizes. Script counts include folder enable state; they do not claim
to count running iframes. Labels are limited to 120 characters and `omittedItems`
records the rest of the collection. Loaded chat message count is also available.
Unread or unsupported host settings are `null`. Other inactive presets or unloaded
characters are outside this snapshot. Source text, script variables and chat bodies
are not copied into this inventory. Prepared apply scope carries counts rather than
duplicating its regex identity list.

All Sentry error reporters share the existing final context scrubber. In `extra`,
contexts and breadcrumb data, each text excerpt is at most 4,096 characters. Values
share a 32,768-character retained-text budget per event, with 4,096 reserved for
labels of at most 256 characters. Traversal shares a 512-node budget and field names
are at most 128 characters; nested short-string collections cannot bypass these
limits. Small owner, browser client and Tavern host contexts precede raw Error
input and incidental extra data, so large excerpts cannot consume their budget.
Collections
retain at most 50 items/fields plus a marker stating the totals visible before
this scrubber and the omitted counts. SDK normalization may already have bounded
raw inputs; business workload totals are therefore computed by their owners before
capture. Text truncation states the pre-truncation character count. This bounds
excerpts, not the whole event: SDK exception messages, stack/source frames, tags and
correlation IDs keep their own contracts. No automatic diagnostic attachments are
created. Workshop keeps one canonical failure record in `contexts.workshop`, removing
the identical LogTape `extra.failure` copy.

Workload context also covers Preview Worker inputs and known projections, batched
ReleaseDocument downloads, Registry/artifact streams, Validation rules and snapshot
counts, cleanup queue batches, Wiki catalog payloads, notification pagination/RPC
progress, applause Redis batches and shared search resources. A pending Worker
request captures input byte counts before transfer can detach its buffers; known
projection counts are not represented as the solver's internal search progress.
Validation reports retryable attempts as warnings and terminal execution failures
as errors using the service's existing retry decision. Normal cache fallback,
expected unavailability, user cancellation and successful work do not gain new
error events merely to collect workload information.

The local Preview and nested resolver Worker channels do not rely on cloning
`Error` objects. Browser structured clone keeps an Error's message and stack but
replaces its class name with `Error`; WebKit also drops its `cause`, and Chromium
refuses the whole message when any cause cannot be cloned (verified in
Chromium and WebKit). A failure reply therefore carries its `exception` as
bounded text (`worker/worker-exception.ts`): the name, message and stack of the
error and of up to five causes, each truncated at 16 KiB with its original
length stated, plus `omittedCauseCount`. Forwarding a restored exception keeps
the earlier omission count and adds any newly omitted causes, up to the existing
counting limit. Known Worker error source locations travel in the exception's
stack instead of the owner's error-handler frames. A non-Error object
cause keeps only the fact that it was an object, never its content. The receiving
realm rebuilds the chain as `Error` objects, so LinkedErrors and the Console show
the Worker's own names, messages and stacks. Own properties are not carried:
other facts a reader needs travel as explicit reply fields. These exceptions never enter the Tavern wire
protocol or exported configurations.

A Worker script error reaches its owner as an `ErrorEvent` whose `error`
is null in both engines: only its message and source location cross. This includes
syntax errors during parsing, errors during evaluation and later runtime errors;
an `ErrorEvent` does not prove the script ran. The session and the resolver parent
read it as `worker-runtime`, with a `WorkshopWorkerUncaughtError` cause holding the
message, file, line and column. A plain `error` Event remains `worker-load`, with
no detailed script error available. A dedicated Worker hears only its owner, so a
message it cannot decode is part of a request the owner is waiting for. The
resolver answers such a request, when its ID is readable, with a
`worker-communication` failure whose cause holds the decoder issues. Otherwise it raises the failure with
`reportError`. The preview Worker does the same for a message that matches none of
its three protocols, and both Workers do so for a reply they cannot send. The owner's
`error` listener then ends the session explicitly instead of leaving the request
pending. Decoder failures on the receiving side keep their Zod issues as the
protocol error's cause. A solver that rejects input the adapter's own schema
accepted (`invalid-input`, `unsupported-schema`) still leaves the check
`incomplete` with `RESOLUTION_RESULT_INVALID`. The Worker records a
`LocalPreviewSolverRejectionError` naming the reason in its Console
(`local-preview.resolver input rejected`). No remote event is sent, because no
action failed.

Signed URLs carry credentials in their query string. Before delivery, the
Workshop and Wiki server/browser and Tavern `beforeSend` hooks replace the query of every `http(s)`
URL with `?[Redacted]` in the event message, exception values (including
LinkedErrors causes), breadcrumb messages and data, extra data and contexts
(where ExtraErrorData puts error properties). The origin and path stay intact,
as do stack frames, which hold code locations rather than error text.
Credential-valued properties such as authorization, access tokens and private keys
are also redacted; counters such as `tokenCount` are retained. Cyclic diagnostic
references become `[Circular]` rather than restoring unredacted input. The
shared step is `redactSentryEventUrlQueries` from `@daoyuan/monitoring/sentry`,
built on `redactUrlQueries` from the browser-safe `@daoyuan/monitoring/redaction`,
which Workers Logs and failed spans also use.

Consent is checked at capture and delivery. Attachments accompany an approved
error event; standalone SDK telemetry and replayed envelopes remain blocked.
Revoking consent also blocks queued diagnostic attachments. Workers Logs records
carry the same original exception; see [exceptions in Workers Logs](#exceptions-in-workers-logs).

## Diagnostic ownership at error boundaries

Public error codes and messages are presentation contracts. When an owner maps a
caught exception to one of those errors, retain the original value as `cause`.
Publication, validation, authoring and review persistence results carry an optional
in-memory cause through their existing unwrap functions. Neither that cause nor its
stack enters a persisted failure envelope or an HTTP response.
Validation, Authoring and Moderation projection failures also retain known target
IDs and fixed invariant reasons when no decoder exception was thrown. A rejected
Draft write comparison keeps both operands on the thrown `WorkshopAuthoringError`
as `check` (`reason`, `expected`, `observed`): revisions, byte counts, item counts
and content hashes, never content or profile IDs. An operand the check did not read
is absent; for example, a conditional write that matched no row has no observed
revision. The HTTP failure record projects the reason and integer operands as
`counters`; hashes remain in the exception record. Frozen
Registry recovery reports at most three candidate root causes only after every
representation fails; redundant composition wrappers are removed so LinkedErrors
can retain all three within its normal exception budget. A successful historical
fallback remains silent.

Registry metadata drain outcomes also carry an in-memory cause to the Queue
consumer, which reports it before acknowledging or retrying. Durable Queue
messages and Registry failure records retain their existing schemas. DPoP replay
and rate-limit storage failures carry their cause to the Wiki or Workshop HTTP
owner; invalid proofs remain ordinary authentication rejections. Request headers,
proofs and tokens are not diagnostic context.

Notification administration (`notifications_<op>`) reports service binding RPC
failures with the failed stage as `phase`: `notification_access`,
`notification_rpc`, or `notification_result_decode` when an older or newer Worker
peer answers with a result this build cannot decode. The original RPC or decoder
exception remains the `cause`, and the notification ID is the `workItemId`. A
create, edit or delete that failed before the RPC is `outcome: not_submitted`;
after the RPC was sent it is `outcome: unknown`, because a lost or unreadable
answer does not prove that nothing was written. The Worker returns expected domain
rejections as results, which are not failures, and throws everything else after
writing its own `notification_failure` record; correlate the two by operation and
time, and by notification ID on an edit or delete.

Workflow start uses the committed business execution ID. A lost start response
is uncertain until the existing instance is read; maintenance redrives the
same ID for a pending execution. Validation and Publication Workflow input
decode failures retain the Zod issues as the error cause without copying the
persisted value. Cleanup reports its operation and original failure; Queue
owns redelivery and dead letters.

Caught browser network and response-decoding errors use the existing consented
reporters, including their transport Error or Zod validation issues. Expected
HTTP access and domain rejections keep their response behavior. The lightweight
Workshop emitter is `@daoyuan/workshop-observability/browser-reporter`; it imports
no SDK and can be used by browser-safe Registry code. Workshop's
`platform/observability/client` loader still owns lazy SDK initialization. HTTP adapters forward diagnostics without adding console
output. A rejected Workshop data fetch keeps its original error and records the
path without its query, milliseconds until rejection and whether `pagehide`
fired while it was pending. Production download-count rejections matched
client-canceled invocations: reloads during a pending read, and reads still
pending on the server after about 15 s. A later UI report reuses the same diagnostic ID and logs once; remote
capture and local logging are deduplicated separately. Wiki modal asset failures
belong to the existing UI diagnostic hook, which includes the resource identity;
the HTTP reader preserves the cause without reporting ahead of that owner.
Browser Auth adapters likewise retain only in-memory error/stage/status diagnostics;
the facade delivers them to Wiki's existing consented reporter at the final failure
boundary. A rejected fetch also records its endpoint (the fixed path without its
`/api/auth` segment, which Sentry scrubs), milliseconds until rejection and whether
`pagehide` fired while it was pending; it never records queries, bodies or cookies.
Production rejections reached the Worker and got 200 while the embedding host was
replacing the iframe, so these facts separate teardown from transport loss. Both
adapters take the timing and `pagehide` facts from `@daoyuan/monitoring/request-lifetime`
and keep their own endpoint form, cancellation and failure classification. A diagnostic callback cannot alter authentication state or its response.
Cancellation, permission rejection and successful cookie/DPoP fallback stay silent.
Wiki Auth 503 responses carry the server's diagnostic UUID in
`X-DaoYuan-Failure-Id`. Fixed same-origin Auth fetch adapters validate that UUID and
reject it after a cross-origin redirect; the Wiki browser event reuses it as
`wiki.failure_id`. Old responses without the header still get a local ID. Navigation
and popup responses do not gain a synthetic cross-window correlation channel.

Workshop HTTP failures can produce both server and browser events. Failure
responses carry the record's ID in `X-DaoYuan-Failure-Id` and the original
`X-Workshop-Failure-Id`. The browser reuses it as `workshop.failure_id` and
`daoyuan.failure_id`, and records the response's Ray ID as `requestId`
(`daoyuan.request_id`) and the query-free `endpoint` in its context; the
`daoyuan.runtime` tag distinguishes the two contexts. Mutations report under the
subsystem and operation their caller names; shared data reads report as
`request_data` with their endpoint. Notification requests use
the same correlation path. Generic `UnknownFailure` projections and the fallback
`PUBLICATION_WORKFLOW_RUNTIME_FAILED` code retain Sentry's default exception
grouping through `{{ default }}` in every runtime. App, runtime, subsystem,
operation and available phase/code scope that grouping; a fallback label must not
merge different underlying exceptions. The two evidenced runtime messages
`Network connection lost.` and `The render was aborted by the server without a reason.`
receive fixed, distinct categories because they can share a renderer stack;
arbitrary exception text never becomes a fingerprint component.
Specific domain reasons retain their
existing reason/phase/field/provider-status grouping.
An existing server failure ID never suppresses a Registry browser report. Private
Artifact authorization, permission, missing-release and rate-limit outcomes remain
UI-only before they reach the SDK; actual service/transport/verification failures
still report with the existing ID. ReleaseDocument load exceptions retain their
batch workload through the Session and UI owner into the error event, while profile
limits, cancellation and superseded actions keep their existing handling.
`daoyuan.app` and `daoyuan.runtime` distinguish Workshop, Wiki, and Tavern events,
including unhandled exceptions. Workshop also indexes boundary, HTTP status/code,
request ID, action ID and work item ID as tags when present. Request, action,
failure, release and resource identities are never fingerprint components.
Publication status failures reuse
the release publication ID as `workshop.work_item_id`, matching Workflow reports.

Artifact download failures retain package/version and phase. A site quota
failure retains the provider cause and the `limiter` phase without the consumer
identifier. Exhausted quota is an expected 429 rather than a provider failure.
Registry read failures retain the verified-cache state and decoded snapshot
identity (generation, index hash, expiry), trust domain and content base URL.
Provider errors reach the failing span unchanged, with their original type,
message and stack; the owner report retains their properties and cause chain.
These details never enter the
public HTTP failure envelope.

Tavern host timeouts retain the host method, configured timeout and measured elapsed
time. A host read or write that fails before its deadline keeps its original error
and gains the same host method, `hostPhase: settled-with-error`, deadline and
elapsed time, plus the owned bridge requests (`reads`: endpoint and phase
`awaiting-response`, `downloading-body`, `reading-body`, `settled` or `failed`) that a
timeout already records. A streamed body also reports its declared size,
encoding, SillyTavern's `X-Response-Time` (`serverMs`), the bytes received and the times its last chunk arrived, its download
finished and its parse finished; a timeout adds `timerLagMs`, how late its timer
fired, which separates a blocked page from a stalled host. The Workshop page's
host-read rows keep their earlier shape and report a streamed body as `reading-body`;
the full rows reach the Scripts-side report. Controller reports name the Installation Ledger as `read` (with
installation ID, revision and counts), `no-installation` or `not-read`, so a
Ledger that was never obtained is not reported as an empty installation. Apply
reports list each write with `confirmed`, `not-submitted`,
`conflict-not-applied` or `unknown`, plus a completion of `not-submitted`,
`confirmed`, `partial-confirmed`, `partial-unknown` or `unknown`; a timeout or
lost response after submission is `unknown`, never "not written". `confirmed`
needs every planned write submitted; confirmed writes followed by a stop before
the rest (for example a session close) are `partial-confirmed`. Final
verification is `not-reached`, `unreadable`, `mismatch`, `uncomparable` or
`session-invalidated`, with the readback slot when one was compared. Readback
differences of two strings also give the first differing UTF-16 index, so equal
lengths are not read as equal content. Target-materialization Regex identity
rejections carry Console/Sentry-only evidence: the check, the Ledger's recorded
ID, the compared ID and every captured character Regex with those IDs, and the
field names that differ for a local collision. Those IDs and the failed entry's
marker are listed in `tavern_workload` under `focused` for each Regex scope,
whatever their size: up to 16 per scope, ID matches ahead of marker-only
matches, with an omitted count. `focus.regexIdsNotFound` names IDs absent from
every readable scope, counted before that cap. The same Ledger, write, completion,
verification and failed-host-read facts reach the Workshop page in host message
v8, as the failure's `evidence` (writes and owned requests
capped at 16 with omitted counts; a section that fails its schema is sent as
`omitted` with its issue count). The page's notice, copied report (`Tavern …`
lines) and Sentry error context use them: a `partial-confirmed` completion is the
`partially-written` outcome and the `partial` `workshop.outcome` tag, while
`partial-unknown` and `unknown` stay `unknown`. A v7 host or a lost terminal
leaves the evidence unavailable, never empty. Host HTTP failures retain the method, pathname, elapsed time and response
status when available. Controller reports use the same final stage/field/reason
as the iframe failure, and include `partial` and capture coverage. Coverage explains
which environment values were not read; an empty list or `null` must not be treated
as proof that the host has no extensions or runtime. Both events keep the same
`workshop.action_id` and their own exception stacks.

Selected-detail and Tavern apply-planning Worker replies carry the originating
exception as that bounded text, within the same build/session; it stays in the
private Worker reply and is never sent in a Tavern apply plan. The browser maps
it to the displayed failure through `cause`. An unexpected failure is recorded
once in the Worker's Console (`local-preview.worker detail projection` or
`tavern.worker apply planning`), and its reply carries that record's
`failureId`. The page reuses it for its own Console record and the Sentry
`workshop.failure_id` tag, and an apply action's copied report states it, so the
two runtimes' records share one ID. The selected-detail failure panel offers no
copied report. An expected plan rejection is recorded only by the page. Structured
clone keeps none of an Error's own fields, so a plan-invalid
reply also carries the rejected package/entry `subject` and bounded `evidence` as
explicit fields. `WorkshopTavernApplyPlanError` holds them as its own properties,
so the event's error context, the action notice and the copied report show the
same reason, subject and evidence. The notice renders the reason and subject with
the preflight overlay's own messages, states that SillyTavern was not modified,
and is retryable only when the rejection reflects release evidence or body state
that a new check can load; other rejections direct the user to read the
character again. Copied Tavern action reports add an `Outcome` line that
follows the same facts as the displayed guidance; a plan rejection is recorded
with `outcome: not_submitted`. Regex identity evidence names the check, the
Installation Ledger's recorded ID, the signed release's preferred ID, every
captured candidate with its position and Workshop claims, and where else the
recorded ID appears by scope, with omitted counts. It compares a single
candidate's body with the signed body field by field and never by length.
Inventory evidence lists missing, unexpected and duplicated entry IDs, and the
entries whose kind differs, so an inventory with equal IDs and counts is still
explained entry by entry; inputs that were never obtained are named as
unavailable, not empty. Evidence stays within 8 observations and 16 entry IDs
per list, and IDs are cut at 128 characters. Evidence that fails its schema is
never sent partially: the rejection still arrives with `evidenceOmission` (the
evidence kind, issue count and failing schema paths, never values), which the
error context and the copied report (`Evidence: … omitted`) state. The preflight
overlay shows the same comparison beside the reason in en and zh: Ledger,
signed and observed Regex IDs, expected and found entry counts, missing,
unexpected, duplicated and kind-differing entries (four IDs per fact, the rest
counted), order differences and inputs not yet loaded. Wiki framework
request errors produce the same original exception in Workers Logs and Sentry,
with the route pattern and method as context. Every Wiki server failure also
carries one `failureId` in its log and the matching `wiki.failure_id` Sentry tag,
so it can be correlated without relying on sampled traces.

## Workers configuration

The Wiki, Workshop, Check IP and notification Wrangler files own the deployed settings:

| Signal | Production | Preview |
| --- | --- | --- |
| Workers Logs, including invocation logs | Enabled, head sampling 100% | Enabled, head sampling 100% |
| Native Workers traces | Enabled, head sampling 10% | Enabled, head sampling 100% |
| Workers Issues | Enabled | Enabled |
| Query strings in platform URLs | Redacted | Redacted |

Check IP has only Production. Logs and traces persist in Cloudflare; no external
OTLP destination is configured. Platform sampling can still reduce retained
events. Native request, CPU, duration and outcome metrics remain owned by
Cloudflare; application code does not duplicate these counters.

Tracing automatically covers handler, fetch, binding and RPC calls. Wiki and
Workshop use the same `@daoyuan/monitoring/tracing` entry for application operations.
`traceOperation(name, operation)` accepts a fixed business name, waits until the
promise settles and preserves its result or original rejection. Package-internal
conditional imports select Cloudflare's native `tracing.enterSpan()` under the
`workerd` condition. Vercel and Node tooling use the default implementation;
selecting Cloudflare app adapters alone does not load Worker-only APIs into Node.
Business modules do not import providers or native Span types.
Unexpected Cloudflare operation failures set span status to `error` and record the
exception's name, message and stack with the native `recordException`; tracing
does not log, classify exceptions or install another SDK.
Next.js navigation control flow (`redirect()`, `notFound()`, `forbidden()`,
`unauthorized()` and dynamic-rendering bailouts, recognised by their stable
`digest`) is not a failure: it leaves the span status unset and records no
failure phase. Workshop producers use `@daoyuan/monitoring/expected-rejection`
for known business rejections. Their spans keep an unset status and record no
exception. The original rejection still triggers rollback and reaches the HTTP
reporter with its warning, failure ID and phase diagnostics. A separate storage
or rollback error still marks its own span as failed. Vinext also excludes valid
navigation signals from framework spans around operations such as metadata lookup.

An optional third argument sets fixed attributes known before the
operation starts: `daoyuan.attempt` for Queue deliveries and publication step
attempts, and for Script Review stage steps the correlation identities its
failure records also carry, `daoyuan.action_id` (the analysis attempt),
`daoyuan.execution_id` (its Workflow run) and, once started, `daoyuan.work_item_id`
(the submission). Attributes never carry request, user, package or provider
payload values.

`@daoyuan/monitoring/failure-phase` composes tracing with optional failure-phase
diagnostics: first/deepest phase, bounded elapsed time, safe cause traversal and
transfer through an owner's error mapping. It preserves the originating error for
application classifiers while exposing only phase/time through `readFailurePhase`.
The synchronous helper records diagnostics without creating spans for small
synchronous operations. The phase and the facts below are read from the error
and the five causes its report covers. `readRuntimeFailureFacts` reports the
original failure's error type, the documented Workers/Durable Object exception
flags `retryable`, `overloaded` and `remote`, and the serialized `exception`; `serializeFailure`
produces that exception on its own.
Workshop uses the flags as the fallback classification (`cancelled`, `network_timeout`,
`provider_capacity`, `provider_transient`) when no allowlisted code matches. Workshop retains its allowlisted error classification and
report projection; those business rules are not part of the shared tracker.

### Exceptions in Workers Logs

Every structured failure record carries the `exception` that caused it: `name`,
`message`, `stack`, own `properties` and the `cause` chain, and, for a failure
that left Effect through the reporting bridge, up to four other failures of the
same run as `related`; runtime facts then add `failureKind`. When an owner mapping
replaced the error and transferred its failure phase, `origin` is the original
failure, so a public-boundary mapping no longer hides the provider error from
logs. Errors received over Workers RPC keep the remote name, message, own
properties and cause; their stack is the caller's. Serialization is bounded to
depth 8, 16 KiB strings and 50 keys or items per object, and marks circular
references. It reads data properties and the engine accessors for V8 `stack` and
DOMException `message`, never an application getter.

A Zod error contributes its issues once: `properties.issues` lists each issue's
`path`, `code`, `expected` type and Zod `message`, and the error's `message` (and
its stack header) is the issue count. Zod's own `_zod` internals and the issues'
other fields, which can carry the parsed input (`input`, `received`, `keys`,
`params`), are left out. The projection is Zod-specific on purpose: no general
key rule marks library internals, since an underscore also starts Effect's
`_tag` and Zod's useful `issues` are as non-enumerable as `_zod`. Sentry needs
no counterpart: ExtraErrorData reads enumerable properties only, and a Zod 4
error has none beside its name and message, so nothing of `_zod` reaches an
event and the issues arrive as the linked exception's value.

Credentials stay out of telemetry. Properties whose names contain
authorization, cookie, password, secret, token, API key, credential, private key,
session key or signature are recorded as `[Redacted]`, and the query of any
`http(s)` URL in a message, stack or string property, and in a failed span's
recorded exception, becomes `?[Redacted]`, since signed URLs carry credentials
there. Parameterized query errors keep the statement and driver cause while
omitting bound values from serialized properties, messages and stacks. Other
messages are recorded as thrown, so code must not put credentials into them. OAuth codes and
state, provider tokens and session cookies are never logged; configuration errors
name invalid variables, never their values; a rejected Discord response keeps up
to 4 KiB of its body, an accepted one never. Workers Logs stores the request
`cookie` header as `REDACTED`; client IP headers are retained.

The operation names contain no request, package, draft, Redis key or asset IDs:

- Workshop keeps existing diagnostic phases such as `registry_read`,
  `registry_current_read`, `registry_current_body_read`, `registry_index_read`,
  `download_counts_snapshot`, database, identity, draft, validation and
  submission phases.
- Publication uses `publication.register_attempt`, `publication.publish_assets`,
  `publication.build_artifact`, `publication.prepare_registry_publication` and
  `publication.publish_registry_snapshot`. These wrap actual operation attempts;
  durable waits, retry delays and replayed steps are outside the spans. They call
  `traceOperation` directly without adding a failure-phase enum or classification.
- Script Review uses `script_review.start`, `.precheck`, `.agent_settings`,
  `.original_scan`, `.deobfuscation`, `.derived_scan`, `.classification`,
  `.agent_review` (each Agent `step.do`, not the `step.prompt` wait), `.save_report`,
  `.settle`, `.discard_report` and `.release_agent`. Each opens inside its
  Workflow step callback, so a replayed step returning its recorded output opens
  none. Think's own model and tool spans record messages and tool content in
  Preview and Production for session replay in the Agents dashboard, so sampled
  traces carry submitted source and are visible to anyone who can read the
  account's Workers observability.
- Wiki traces its applause read/write operations as `wiki.applause.*` and records
  Redis diagnostics as `wiki.redis.get`, `.getdel`, `.set`, `.hmget`, `.script` and
  `.ping`. EVALSHA and its existing NOSCRIPT fallback remain one logical script
  operation. Existing applause/readiness failure logs include phase/time when
  present; their sampling, rate limiting and response contracts are unchanged.

Platform fetch, R2, Hyperdrive and framework spans still own individual platform
calls. The application spans identify business work across those calls. R2
binding spans already record `cloudflare.r2.error.code` and `.message`, so the
Registry adds no span around `get`. The object body streams after that call
settles; `registry_current_body_read` covers its bounded read as a child of
`registry_current_read`.

There is no separate `workshop.failure` span around console writes. Such a span
measured logging time, not the failed operation. Failure IDs, safe classifications
and the deepest failed phase's `error.durationMs` remain in the existing structured
log. Correlate that log with operation spans using its invocation and trace IDs.

### Runtime terminations

When Cloudflare ends an invocation for its memory, CPU or wall-time limit, no
application code runs: no `catch`, `finally` or failure record. The record has
to exist before the termination. Findings from the Production terminations of
December 2026 and a local workerd check:

**What the platform keeps.**

- The invocation event: `$workers.outcome` (`exceededMemory`, `exceededCpu`,
  `exceededWallTime`, `canceled`), `$workers.cpuTimeMs`, `$workers.wallTimeMs`,
  `$workers.entrypoint`, `$workers.eventType`, `$workers.scriptVersion.id`,
  `$metadata.requestId` and `$metadata.traceId`. Its trigger identity is the
  request URL, the Workflow `$workers.instanceId`, the Durable Object
  `$workers.durableObjectId`, or the Queue `$workers.event.queue` and
  `$workers.event.batchSize`. RPC invocations list only method names
  (`$workers.event.rpcMethods.*`, such as `run`, `runStep` and `do`), never a
  step name or argument.
- A native `Worker exceeded memory limit.` log and a Workers Issue with the same
  `$metadata.requestId`.
- **Every log the invocation wrote before it ended.** A Script Review Workflow
  invocation that ended with `exceededMemory` on December 3 still carries its
  earlier `script_review.classifier_call` record.
- **Co-residence only by timing.** No log, Tail Worker event or trace names the
  isolate. Ending an isolate ends all of its invocations at once: on December 3
  at 06:53:57.822 UTC a publication Workflow `run` ended with `exceededMemory`
  and its in-flight `WorkshopPublicationStepEntrypoint.runStep` (12 s CPU) ended
  `canceled` at the same millisecond. A shared end time is strong evidence but
  not proof, and work that finished earlier, for example a request that filled
  an isolate cache, leaves no such trace. `exceededCpu` and `exceededWallTime`
  end only the one invocation; the rest of the isolate keeps running.
- **No heap figure.** In workerd `process.memoryUsage()` returns zeros, and
  `performance.memory` and `measureUserAgentSpecificMemory()` do not exist, so a
  heap watermark cannot be recorded. Memory per operation is measured offline,
  as #705 and #707 did.
- Traces fill the gap only when sampled: Production samples 10%, and the
  December 3 publication termination has no spans.

**Entry wrappers.** Every Worker export runs its invocations through the app's
entry wrapper (see the [contract](#failure-reporting-contract)), so a Durable
Object method, an Agent alarm, an RPC entrypoint call and a Workflow run are all
listed and named: `<label>.<method>` for an object method (the object's name is
its work item), the alarm operations `script_review_agent_alarm`,
`wiki_summary_agent_alarm` and `purge_wiki_catalog_pages`, and the run
operations of each Workflow. Alarms, Cron passes, Queue batches, Workflow runs
and the announced RPC methods (`runStep`, `refresh`) write a start record; other
methods and fetches do not. A synchronous object method stays synchronous.

What Sentry's Durable Object instrumentation costs on the objects with an
alarm (`@sentry/cloudflare` 10.76.2; `WikiCatalogPointer` and the two Agents):
each alarm starts a new trace and initialises a Sentry client
for that call, as every Worker invocation does, and after the alarm, and after
every `setAlarm` through the instrumented storage, it writes the alarm span's
context to the object's synchronous KV storage under `__SENTRY_TRACE_LINK__alarm`,
so the next alarm's trace links to it. The SDK has no option to turn this off.
That is one stored row per object, one row write per alarm and per `setAlarm`,
and a key that `ctx.storage.list()` without a prefix returns; no object here
lists its storage without one (the Agents SDK lists under its own prefixes).
RPC methods of Durable Objects are not instrumented
(`enableRpcTracePropagation` is off).

**Platform deadlines** run on Effect's clock: the R2 operation (30 s) and body
deadlines, the Script Review job and Agent sandbox command deadlines (each
process and its output reader are held in one scope, so a deadline releases
both and never aborts a process that already exited), the Workflow status read
under the scheduled pass budget, and the Wiki image source deadline (10 s),
whose `wiki.image.source_fetch` and `wiki.image.source_body` phase durations are
measured on the same clock. Sandbox failures are tagged: `SandboxProcessFailed`
(`reason` `exec_rejected`, `output_missing`, `output_read_failed`,
`exit_unknown`), `SandboxSetupFailed` (`step`, `reason` `exited` or `timed_out`,
`exitCode`), `SandboxDocumentOperationFailed` and `SandboxUnavailable`
(`image_not_configured`, `archive_missing`, `container_stopped`).

**What the Workers now record.** `@daoyuan/monitoring/invocation` gives each
isolate a random `isolateId` on its first observed invocation and lists the
invocations it is running:

- Background entry points announce themselves with one
  `daoyuan.invocation.start` record: Workflow `run` replays (`trigger:
  workflow`), every Workflow step callback (`workflow_step`, with the step
  name, Workflow instance, work item and attempt), publication step RPCs
  (`rpc`), Queue batches (the queue, the message when the batch has one, and
  the batch size), Cron passes, Agent alarms (the attempt the Agent is
  addressed by) and the Wiki catalog pointer alarm and page refresh. A step
  callback reaches the Worker over RPC, outside the async context of the `run`
  that declared it (checked in workerd), so each step binds its identity with
  `markWorkflowStep`.
- Fetch invocations write no start record: Workers Logs already has their URL,
  and one record per request would add about 2.8 million Workers Logs events a
  week across the Wiki and Workshop. They are still listed as in flight until
  their Response is returned. The week to December 8 had about 5,000 background
  invocations, plus one start record per executed Workflow step.
- `traceOperation`, and through it `runFailurePhase`, lists the application
  operation each invocation is running. No log is written for it.
- Every failure record carries `invocation`: the isolate ID and age, the
  invocation's trigger, operation, work item and running operations, and up to
  eight other invocations in flight in the isolate with their path or
  operation, work item and age. Workshop's `workshop.failure` records add it
  beside `exception`; records that spread `readRuntimeFailureFacts` (Wiki,
  notifications, applause, auth, IP badge) include it. A Redis deadline missed
  because another request held the CPU (#695) now names that request.
- Worker Sentry events carry the `daoyuan.isolate_id` tag and the same
  `invocation` context.

An invocation the runtime canceled never runs its cleanup, so the list drops an
entry once it has run longer than its trigger allows (5 minutes for a fetch, 15
for RPC, Queue, Cron and alarms, 30 for Workflow runs and steps) and keeps at
most 256. Records list the most recently started invocations first, so a
leftover entry never crowds out the ones running alongside.

**Finding the operation of a terminated invocation.**

1. Find the terminations: `$workers.outcome` starts with `exceeded`, with
   `$metadata.requestId`, `$workers.entrypoint` and the timestamp.
2. Its operation: events with that `$metadata.requestId` and `event =
   daoyuan.invocation.start`. `invocation.operation`, `.workItemId`,
   `.executionId` and `.attempt` name the work; `invocation.coResident` lists
   what else the isolate was running when it started.
3. Its isolate: events with the same `invocation.isolateId` in the minutes
   before the termination, which are the other invocations' start and failure
   records. Fetch invocations write no record unless they fail; find them as
   invocation events ending at the termination's timestamp with outcome
   `canceled`, and in the `invocation.coResident` lists of the records above.
4. Sentry: `daoyuan.isolate_id:<id>`.

A Workflow invocation that has a start record but none for a step ended in its
`run` code or in platform bookkeeping between steps (#861).

### Expected Response Store misses in R2 spans

Wiki and Workshop use Vinext's self-contained Response Store. Each binding read
calls `CACHE_BODIES.get()` for
`runtime-cache/<version-id>/r2-v2/[shards-<count>/]<digest>/active`. For an
absent object, workerd resolves `get()` to `null`. The store then returns `404` with
[`X-Workers-Response-Store: MISS`](https://github.com/cloudflare/vinext/blob/5e84aeaeb96ca2d11cb74c0183ac173fbe2a49b5/packages/workers-response-store/README.md#response-headers),
and the `@vinext/cloudflare` adapter treats that response as an ordinary miss.
The native `r2_get` span is still recorded at level `error`, with
`cloudflare.r2.response.success: false` and `cloudflare.r2.error.code: 10007`.
These records are cache-efficiency signals: they do not report an application
exception, broken ISR or an R2 outage.

A `r2_get` span is an expected miss only when **all** of these hold:

| Field | Value |
| --- | --- |
| `name` | `r2_get` |
| `cloudflare.entrypoint` | `ResponseStoreBinding` |
| `cloudflare.r2.error.code` | `10007` |
| `cloudflare.r2.request.key` | starts with `runtime-cache/` |

Any other combination remains a potential failure. This includes a missing field,
another error code, another operation (`r2_head` and `r2_put` stay actionable even
under `runtime-cache/`), another entrypoint, and a business key such as a Registry
or draft object. Raw traces keep every span; the classification only selects
what an actionable R2-failure view shows.

Use these filters with the Workers Observability
[telemetry query API](https://developers.cloudflare.com/api/resources/workers/subresources/observability/)
(`POST /accounts/{account_id}/workers/observability/telemetry/query`, with
`parameters.filterCombination: "and"`). The expected-miss view:

```json
[
  { "key": "name", "operation": "eq", "type": "string", "value": "r2_get" },
  { "key": "$metadata.level", "operation": "eq", "type": "string", "value": "error" },
  { "key": "cloudflare.entrypoint", "operation": "eq", "type": "string", "value": "ResponseStoreBinding" },
  { "key": "cloudflare.r2.error.code", "operation": "eq", "type": "number", "value": 10007 },
  { "key": "cloudflare.r2.request.key", "operation": "starts_with", "type": "string", "value": "runtime-cache/" }
]
```

The actionable R2-failure view covers every failed R2 binding span (`r2_get`,
`r2_head`, `r2_put` and the other `r2_*` operations) except that exact combination:

```json
[
  { "key": "name", "operation": "starts_with", "type": "string", "value": "r2_" },
  { "key": "$metadata.level", "operation": "eq", "type": "string", "value": "error" },
  {
    "kind": "group",
    "filterCombination": "or",
    "filters": [
      { "key": "name", "operation": "neq", "type": "string", "value": "r2_get" },
      { "key": "cloudflare.entrypoint", "operation": "is_null", "type": "string" },
      { "key": "cloudflare.entrypoint", "operation": "neq", "type": "string", "value": "ResponseStoreBinding" },
      { "key": "cloudflare.r2.error.code", "operation": "is_null", "type": "number" },
      { "key": "cloudflare.r2.error.code", "operation": "neq", "type": "number", "value": 10007 },
      { "key": "cloudflare.r2.request.key", "operation": "is_null", "type": "string" },
      {
        "key": "cloudflare.r2.request.key",
        "operation": "regex",
        "type": "string",
        "value": "(?s)^(?:.{0,13}$|[^r]|r[^u]|ru[^n]|run[^t]|runt[^i]|runti[^m]|runtim[^e]|runtime[^-]|runtime-[^c]|runtime-c[^a]|runtime-ca[^c]|runtime-cac[^h]|runtime-cach[^e]|runtime-cache[^/])"
      }
    ]
  }
]
```

The query API's behavior shaped both filters (read back on 2026-10-24):

- `neq` does not match events without the field, so each `neq` is paired with
  `is_null`.
- There is no negated `starts_with`. The regex matches exactly the keys that do
  not start with `runtime-cache/`, including keys shorter than the prefix.
- Groups use `kind: "group"` and nest up to four levels. The string operators
  `eq`, `neq`, `includes`, `not_includes`, `starts_with`, `ends_with`, `regex`,
  `exists` and `is_null` were accepted; `not_starts_with`, `not_regex` and
  `not_exists` were rejected.
- `groupBys` omit events that lack a grouped field. Compare an ungrouped count
  before concluding that a category is empty: grouping the actionable view by
  `cloudflare.entrypoint` hides Registry draft `r2_head` misses, whose spans have
  no entrypoint.

The dashboard query language documents `NOT` and `startsWith()`. Its handling of
missing fields under `NOT` has not been verified, so use the filter tree above for
alerts and saved views.

Keep three statuses apart:

| Signal | Where it appears | Meaning |
| --- | --- | --- |
| Internal `404` + `MISS` | `ResponseStoreBinding` invocation (`$workers.entrypoint`), usually with outcome `ok`; its `r2_get` child span is classified above | The Response Store had no object. The adapter renders and fills the entry. |
| Final HTTP status | The outer `fetch` invocation of the same request (`$workers.event.response.status`, Ray ID, trace) | What the visitor received. A binding `404` does not establish the final status. |
| Regeneration or admission failure | `Workers Response Store SWR regeneration failed` logs, failed `CacheMetadata` RPC spans and `ResponseStoreBinding` invocations with outcome `exception` | Cache refill or lookup failed. These remain actionable and are tracked separately ([#123](https://github.com/1zumIQ/abyss-of-the-dao/issues/123)). |

The exclusion applies only to `r2_get` span events. Invocation views (failed
`$workers.outcome`, 5xx responses), Workers Issues and regeneration logs never
filter on these fields. A classified child miss therefore cannot hide a failed
parent invocation. Storage timeouts and authentication or provider errors carry
another code or none, so they remain actionable.

The span's error status is set by the platform, not by application code. In workerd,
[`objectNotFound()`](https://github.com/cloudflare/workerd/blob/f1e6e3435dd697b556b17f41a333cf9f97268362/src/workerd/api/r2-rpc.h#L80-L90)
is `404` with code `10007`, and `get()` returns `null` for it. However,
[`addR2ResponseSpanTags`](https://github.com/cloudflare/workerd/blob/f1e6e3435dd697b556b17f41a333cf9f97268362/src/workerd/api/r2-bucket.c%2B%2B#L341-L350)
records `success()` (status below 400) together with the error code and message.
Nothing is thrown, so no application `catch`, logging change or Sentry filter can
rewrite that span. Changing it requires an upstream Cloudflare change. The minimal
reproduction, derived from that source and the production spans but not run in
isolation, is a deployed Worker with traces enabled and an R2 binding that runs
`await env.BUCKET.get('absent')`: the call returns `null`, and its `r2_get` span is
an error with code `10007`. Do not add a HEAD before GET, retries or suppression of
all `r2_get` spans to quiet this view. Do not disable tracing for that purpose
either. See Vinext's
[tracing guide](https://vinext.dev/docs/guides/tracing#cloudflare-workers-traces)
and Cloudflare's [R2 span attributes](https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/#r2).

### Interpreting missing or zero durations

- Logs and Issues can exist without a persisted trace. Production trace sampling
  is 10%; Preview is 100%. Head sampling happens before the outcome is known, so
  adding a span cannot recover a previously unsampled failure. Invocation logs
  still provide `wallTimeMs` and `cpuTimeMs` when the runtime records them.
- Workers does not advance its observable clock until I/O occurs. Synchronous
  computation and some platform operations can therefore report `0 ms`. Do not
  add timers, dummy I/O or a minimum duration to fabricate timing precision.
- An Issue's trail is a snapshot taken at the failure, not a completed waterfall.
  An `ongoing` trail entry does not by itself prove a leaked span. CPU termination
  can also prevent application cleanup from completing. The trail is recorded
  without trace sampling and names the last spans, including the RPC method
  (`unreadState`, `fetch`), so it identifies which binding call failed.
- Durable Object invocation events are not guaranteed for every call that ran:
  a minority of successful RPCs have no matching event. A missing event does not
  prove that a request never reached the object; the caller's `exception` and
  the object's own Issue are the evidence.
- Native span duration and invocation wall/CPU time describe different scopes.
  `error.durationMs` describes only the deepest annotated failed phase. None is a
  substitute for the others.

Workshop console records keep the strict `workshop.failure` projection and add
the serialized `exception` that produced it, including on warnings. A projection
that fails validation is not dropped: `workshop.observability.internal_failure`
records its boundary, subsystem, operation and exception. The Registry reader,
Registry readiness, download-count snapshot and artifact download step mappings
keep the original error as `cause` behind their fixed public message, so the
chain, and Sentry's LinkedErrors, show the provider failure while HTTP responses
stay unchanged.

Profile transactions retain a callback failure's phase and original exception
when Drizzle replaces it with a failed rollback. Workers Logs keeps that error in
`exception.origin`; the Sentry event keeps the bounded, credential-redacted
original in `extra.failureOrigin`. The thrown rollback error remains the captured
exception. This does not recover a COMMIT error replaced inside Drizzle after the
callback has returned.

Registry readiness comparison failures carry `registryState` on the exception:
the expected environment/trust domain/Index URL and both observed durable and
pointer metadata, including generations, hashes, ETags and descriptor equality.
Signature values and raw descriptor envelopes are excluded. A mismatch does not
identify data corruption or a failed download: pointer CAS and database
finalization are separate operations. Readiness now samples a durable lower
bound before the pointer, then pins the pointer's exact generation if it has
advanced. It does not compare two independently sampled latest heads; the
selected generation must still have finalized and match the pointer and Index.

Asset normalization runs each lifecycle stage as a failure phase, so the record
names the stage that failed. When terminalizing the upload intent also fails, the
settlement error becomes the HTTP failure, as before. The original failure is then
kept as a `normalize_upload_superseded` warning with the same request ID. A
retryable private image GC returns its R2 delete or verification failure in memory
to the cleanup Queue consumer. The consumer reports it as a warning before the
service's retry. An uncertain GC completion marks the deletion as confirmed on the
thrown error. Cleanup Queue records separate an undecodable message
(`decode_message`) from a failed follow-up send after the service settled its work
(`queue_handoff`); the retry reruns that work idempotently.

The framework request-error hook adds Sentry's `next_request` context with the
query-free request path, framework route/render/revalidation context, selected
RSC/prefetch negotiation headers and the response progress (`responseStage`,
`responseStatus`, `elapsedMs`).

The Worker observes every HTML and RSC response body with the shared
`@daoyuan/monitoring/response-lifecycle` observer, which the Wiki also uses. When
the runtime cancels such a body because the browser abandoned the request (for
example vinext aborting a superseded segment prefetch), the Worker writes one
`workshop.request_canceled` warning without Sentry. It carries the query-free
`path`, the Ray ID as `requestId`, the RSC/prefetch headers, `responseStage:
canceled`, `responseStatus`, `cancelInitiator: downstream`, the serialized
`cancelReason` and `cancelAfterMs`. The runtime cancels either without a reason
(invocation outcome `canceled`) or with its own `Network connection lost.` error
(outcome `ok`), which it also records as a native exception in Workers Logs and
Issues. The warning is written even when the render keeps running to complete a
Response Store fill and the renderer never reports the cancel. The request-error
hook skips only the renderer's abort raised inside that cancel: the cancel reason
itself, or React's reasonless abort after a reasonless cancel. The same messages
raised outside a downstream cancel stay `handle_next_request` failures with a
Sentry exception.

The `workshop.failure` identity fields are not interchangeable:

| Field | Meaning |
| --- | --- |
| `failureId` | Application report identity; also `X-DaoYuan-Failure-Id` (and the original `X-Workshop-Failure-Id`) and the Sentry `daoyuan.failure_id` and `workshop.failure_id` tags |
| `requestId` | Cloudflare Ray ID of the HTTP request only; a browser record takes it from the response's `cf-ray` |
| `endpoint` | Query-free path of the request a browser failure belongs to; context only, never a tag or fingerprint component |
| `renderDigest` | React render digest of a server-rendered error, which its route error screen shows; also the Sentry `daoyuan.render_digest` tag. The same failure has the same digest on every request |
| `executionId` | Provider execution: the Workflow instance ID |
| `workItemId` | Durable application work item: publication/registry request, validation run, administered notification or the submission a Script Review attempt analyses |
| `attempt` | 1-based Workflow step attempt or Queue delivery attempt |
| `outcome` | Known state effect of the reported operation: `not_submitted`, `committed`, `partial` or `unknown`; absent when the owner does not classify it |

Workers Logs adds the invocation (`$workers.requestId`), script version
(`$workers.scriptVersion.id`) and, for sampled invocations, trace and span IDs.
The Sentry `release` is the same Worker version ID (`CF_VERSION_METADATA.id`).
Background records written before this format used `requestId` for business IDs.
Filter by its structured subsystem, operation, phase and failure ID. Warning-level
records remain warnings; error/fatal records use `console.error`. Sentry still
receives only the existing filtered application-error events, with the same
failure ID.

Sentry's `user.ip` is not a request correlation key. Cloudflare uses the fixed
`2a06:98c0:3600::103` address for cross-zone Worker subrequests; the same address
on multiple server events cannot establish a shared visitor, location or user
count. See [Cloudflare's header behavior](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip-in-worker-subrequests).

Workers Issues detects uncaught exceptions, failed invocations, HTTP 5xx responses
and error logs. Detection does not require trace sampling, but related logs and
traces are only available when captured. Issues begins with new traffic and does
not backfill historical failures. Its Worker-level issue lifecycle is separate
from Sentry's application-error lifecycle.

Publication step attempts report the original exception inside the attempt that
observed it (`retry_<phase>` warning, `fail_<phase>` or `classify_<phase>`
error), because only the classified failure survives the durable step boundary.
The workflow-level `run_publication_workflow` record for a classified terminal
outcome is therefore a warning. Every other failure is reported once, at error,
by the code that observes it, and never again by the run: the step attempt that
caught it with its original exception, the Workflow step whose invocation
failed or returned an invalid result, the Queue handoff step, or the run itself
for an invalid payload, instance or durable boundary. A step reports only when
its attempt is final, that is its context attempt exceeds the step's retry
limit, or when the failure cannot be retried. The Validation Workflow reports a
step failure the same way inside the step, and its run reports only an invalid
payload or instance. The Script Review analysis Workflow
settles every stage failure itself, so its run-level record is reserved for a
run that ends with its attempt unsettled. A
`fail_<phase>` error remains when later failure recording reconciles the run to
success (for example an ambiguous Registry pointer result): the dependency did
fail, and the run's successful outcome shows the recovery.
Workflow recovery records each restart as a `recover_*_restarted` warning.

### Wiki server failures

The Wiki's unexpected server failures are single JSON console records in
the shared server failure record of `@daoyuan/monitoring/failure-record`
(`app: "wiki"`, `failureId`, `event`, `operation`, `stage`, optional `reason`
and `outcome`, and, with an error, the runtime facts, `exception` and failure
phase), for example
(`wiki_image_failure`, `oauth_callback_failure`, `auth_request_failure`,
`applause_api_failure`, `applause_cron_failure`, `wiki_readiness_failure`) with stage/operation labels,
runtime facts including the `exception`, and failure phase. Image records add `assetPath` and
`width`. Source transport failures also add bounded fetch-to-header and
first-byte durations beside the existing phase duration, bytes read, and safe
response content/cache metadata. Image 5xx responses carry the
record's `failureId` in `X-DaoYuan-Failure-Id`, the header Auth already uses.
Applause 503 responses carry none, because repeated identical records are
limited to one per 30 seconds; the next record states the skipped count in
`suppressedRecords`. The weekly Cron writes `applause_cron_failure` before its
scheduled invocation fails. Expected domain rejections and missing
images write nothing; client cancellation and recovered work are `console.warn`
so Workers Issues tracks only `console.error` failures.

Since the reporting-core change of December 2026 every record written with an
error carries `exception` and `invocation` even when its owner spread no
runtime facts, a record without an owner stage takes the error's recorded phase
or innermost Effect span, and the field `app` is new. A Cron pass, alarm or RPC
call that throws an error no owner recorded writes `wiki_entry_failure` with the
entry's `operation` and `trigger`. The catalog pointer, its binding and the page
refresh entrypoint now run under the Wiki Sentry options too; a page refresh
the framework answers with another status than 204 rejects with
`WikiPageRefreshRejected` (`reason: unexpected_status`, `status`).

`logWikiServerFailure` writes each `console.error` record. On Cloudflare, with
the server reporter enabled, it also sends the record's original error to
Sentry. The event carries `daoyuan.app: wiki`, `wiki.event`, and
`wiki.stage`/`wiki.operation` tags, plus the record (minus its serialized
`exception`) as the `wiki` context. Records without an exception (rate-limit
samples, provider status without a thrown error) and warnings stay in Workers
Logs only. The Worker's `fetch` and `scheduled` handlers and the `WikiImageBinding`
entrypoint run under `withSentry`, so uncaught exceptions are captured. The
`onRequestError` hook in `src/instrumentation.ts` captures render and route-handler
errors that the framework turns into 500 responses, with the method and route
pattern (never the concrete path, whose query can carry OAuth codes) as context
and, for a Server Component error, the render digest its route error screen
shows (see [server-rendered errors](#server-rendered-errors)). On Vercel no server Sentry client is initialized, so capture is a no-op there.

`logWikiServerWarning` writes each `console.warn` record. One of them is a
count rather than a failure: every 503 the Wiki answers for unusable published
Datasets writes one `wiki_dataset_unavailable` warning with the kind of value
that was unusable, while the failure itself is the `wiki_request_failure`
record with the same `failureId`.

### Wiki Dataset publication signals

Publication lag, Workflow failure and the Wiki's 503 rate use the records
above and no further destination. The Workshop publication Workflow writes one
`wiki.publication_run` info record per finished run, with the time from the
run's request to its end as `lagMs`, and `workshop.failure` warnings for a run
an operator should look at: `observe_wiki_publication_lag` when the scheduled
reconciliation had to publish or a requested run took longer than the Wiki's
360-second freshness bound, and `observe_wiki_publication_without_search`. A
failed run is a `workshop.failure` error named after its task; a run that
could not be created is `start_wiki_publication`. The Wiki counts its 503s
with `wiki_dataset_unavailable`. The
[Wiki Dataset runbook](./wiki-datasets.md#signals) lists each record's fields,
the filters to read them with and what to do, and the
[coverage inventory](./observability-coverage.md) their owners.

### Notification Worker failures

The `daoyuan-notifications` Worker writes one `notification_failure` JSON console
record per unexpected failure, with `failureId`, `operation` (`connect`, `ticket`,
`socket_request` or `admin_<op>`), the opaque `account` key when known, and runtime
facts. It is the shared server failure record of `@daoyuan/monitoring/failure-record`
(`app: "notifications"`), the one Wiki and Check IP write, so it carries the same
`exception`, `invocation` and Effect `stage` fields. It runs no Sentry SDK, to keep its bundle thin, so these records stay in
Workers Logs and Issues. Expected domain rejections write nothing. A failed upgrade or
ticket response carries the ID in `X-DaoYuan-Failure-Id`, and a failed socket request
carries it as `failureId` in its response frame.

Wiki owner reports preserve default exception grouping and add app/runtime,
event, operation and stage. Identical transport messages from rendering,
notification sockets and Auth therefore retain their separate owners. The
October 25 dashboard fingerprint rule for the exact `Network connection lost.`
message predates this code-owned policy. When deploying it, read back and remove
that redundant rule if it overrides the SDK fingerprint, preserving unrelated
rules; this is a separate authorized settings change. Historical mixed groups
remain historical evidence, and a group created by the new fingerprint is not
by itself a new regression. Attribute each retained event by its owner and
producer release before resolving it.

See the [workflow coverage matrix](./observability-coverage.md) for per-workflow
stages, remaining gaps and query examples.

## Source maps and release behavior

All three Cloudflare apps generate private RSC/SSR source maps and set
`upload_source_maps: true`, so Workers Logs and Issues can resolve original server
frames after the next deployment. Browser source maps are not part of public
assets. Workshop, Wiki and Scripts Sentry uploads retain the separate
[release source-map pipeline](./sentry-source-maps.md).

Cloudflare browser reporters use the Vinext build ID compiled into that bundle as
Sentry `release`; it matches that app's `dist/server/BUILD_ID`. This remains the old
build's identity when an existing tab survives a deployment. Worker events keep
the SDK's Cloudflare version UUID, and Tavern keeps its independent Scripts release
ID. These three release identifiers have different owners and need not be equal.

Script-level observability settings can be changed through the Cloudflare API
without creating a deployment. Always mirror them in Wrangler: dashboard-only
Issues settings can be overwritten by the next release. Code changes, safe span
attributes and new source maps require the next authorized deployment.

## Investigation and verification

### Failure ownership index

Use the producer's `daoyuan.app` / `daoyuan.runtime`, native Worker service and
actual invocation path to select an owner. The shared Sentry project's name is
not an ownership boundary. Preserve the underlying mechanism and final public
or business outcome separately: a rendered fallback, HTTP 503 or successful
retry does not identify the original cause. Exception/log duplicates and retained
group totals are not independent incidents or user counts.

This maintained index carries the references from
[#309](https://github.com/1zumIQ/abyss-of-the-dao/issues/309). The linked issues
retain dated event IDs, native groups, hypotheses and acceptance evidence; their
historical provider observations are not assertions about the current deployment.

| Failure boundary | Owning records and interpretation |
| --- | --- |
| Notification Actor overload, SQLite memory, storage and instance failures | [#266](https://github.com/1zumIQ/abyss-of-the-dao/issues/266). Historical Wiki Actor failures remain distinct from the current dedicated Notification Worker and its socket path. Match Actor and public-request evidence before attributing recovery. |
| Notification RPC compatibility | [#310](https://github.com/1zumIQ/abyss-of-the-dao/issues/310) owns historical `SharedFeedActor.unreadTargets`; that RPC is retired. Its disposition does not resolve Actor storage or overload. |
| Wiki browser/catalog, Auth and RSC transport | [#264](https://github.com/1zumIQ/abyss-of-the-dao/issues/264), [#121](https://github.com/1zumIQ/abyss-of-the-dao/issues/121), [#122](https://github.com/1zumIQ/abyss-of-the-dao/issues/122), [#87](https://github.com/1zumIQ/abyss-of-the-dao/issues/87) and [#119](https://github.com/1zumIQ/abyss-of-the-dao/issues/119). Preserve teardown/cancellation separately from a server or upstream failure. |
| Wiki Redis and image sources/transformations | [#118](https://github.com/1zumIQ/abyss-of-the-dao/issues/118), [#321](https://github.com/1zumIQ/abyss-of-the-dao/issues/321) and [#322](https://github.com/1zumIQ/abyss-of-the-dao/issues/322). Rankings/readiness, source headers/body and image transformations have separate failure phases. |
| Response Store regeneration, lookup and storage | [#123](https://github.com/1zumIQ/abyss-of-the-dao/issues/123) owns historical Workshop failures; [#325](https://github.com/1zumIQ/abyss-of-the-dao/issues/325) owns Wiki Preview R2 publication. Neither implies the same root cause. [#81](https://github.com/1zumIQ/abyss-of-the-dao/issues/81) covers expected cold misses and [#80](https://github.com/1zumIQ/abyss-of-the-dao/issues/80) retention; neither suppresses genuine store failures. |
| Registry artifact/current-snapshot storage | [#311](https://github.com/1zumIQ/abyss-of-the-dao/issues/311), with historical user report [#31](https://github.com/1zumIQ/abyss-of-the-dao/issues/31). Preserve upstream unavailable/500 and deadline as distinct mechanisms. Browser descriptor transport belongs to [#265](https://github.com/1zumIQ/abyss-of-the-dao/issues/265); batched ReleaseDocument capture belongs to [#324](https://github.com/1zumIQ/abyss-of-the-dao/issues/324). |
| Registry metadata maintenance and publication recovery | [#326](https://github.com/1zumIQ/abyss-of-the-dao/issues/326) owns the historical maintenance blockage. Publication fixes and scoped Preview recovery evidence are [#407](https://github.com/1zumIQ/abyss-of-the-dao/issues/407), [#408](https://github.com/1zumIQ/abyss-of-the-dao/issues/408) and [#410](https://github.com/1zumIQ/abyss-of-the-dao/issues/410). A blocked wrapper is not its provider/publication cause. Inspect Queue depth through metrics; never use Queue preview, peek or pull for diagnosis. |
| Tavern host reads, persistence and apply outcomes | [#35](https://github.com/1zumIQ/abyss-of-the-dao/issues/35), [#318](https://github.com/1zumIQ/abyss-of-the-dao/issues/318), [#319](https://github.com/1zumIQ/abyss-of-the-dao/issues/319), [#306](https://github.com/1zumIQ/abyss-of-the-dao/issues/306), [#26](https://github.com/1zumIQ/abyss-of-the-dao/issues/26), [#30](https://github.com/1zumIQ/abyss-of-the-dao/issues/30) and [#320](https://github.com/1zumIQ/abyss-of-the-dao/issues/320). Host body stalls, JSON/marker compatibility and recovery after a confirmed write remain separate. Scripts controller/materialization rejection is not a Worker storage failure. |
| Wiki browser compatibility and rendering | [#314](https://github.com/1zumIQ/abyss-of-the-dao/issues/314) and [#316](https://github.com/1zumIQ/abyss-of-the-dao/issues/316). Recursion and DOM insertion failures have no established common cause; a normal Chromium run does not prove the historical incident fixed. |
| Preview database constraints | [#312](https://github.com/1zumIQ/abyss-of-the-dao/issues/312) records a completed Preview migration. Keep schema drift separate from Response Store R2 failures. |
| Managed Data Studio SQL | [#88](https://github.com/1zumIQ/abyss-of-the-dao/issues/88) records the `_cf_METADATA.key` / `SQLITE_AUTH` provider limitation, not notification workload failure. |
| Expected authoring, policy, routing and scan outcomes | Stale revisions, package-work/upload conflicts, managed identity rejection and handled security probes keep their specific response contracts. A high-risk scan classification is not evidence of a vulnerability; change the classification only when its actual contract is wrong. |
| Diagnostic completeness and producer releases | [#162](https://github.com/1zumIQ/abyss-of-the-dao/issues/162) owns cross-boundary diagnostic outcomes; [#270](https://github.com/1zumIQ/abyss-of-the-dao/issues/270) owns event release/commit/deploy attribution and resolution. [#268](https://github.com/1zumIQ/abyss-of-the-dao/issues/268) and [#269](https://github.com/1zumIQ/abyss-of-the-dao/issues/269) retain cause grouping and duplicate-report ownership. |

Route new telemetry to the existing functional issue when producer, mechanism and
call path match. Group duplicate native records by those facts rather than wrapper
message or build hash; preserve distinct causes until evidence joins them. Record
the request/trace, failure ID, producer release, public outcome and remaining
uncertainty on the owning issue. Resolve a Sentry group only against that producer's
fixing release, using the [release procedure](./sentry-source-maps.md); an old
cached page or Scripts runtime keeps its old release identity. If automatic release
binding is unavailable, record the operator's explicit disposition and evidence.
Closing the index-maintenance task does not resolve any linked functional incident.

### Server-rendered errors

In production React omits a Server Component error's message from the RSC
payload and sends only its digest. vinext 1.4.7 computes that digest itself, as
Next.js does: a djb2 hash of the error's message and stack, written as an
unsigned decimal (`3985550598`). It stamps the digest on the error before it
calls `onRequestError`. For an error streamed inside a Suspense boundary, the
RSC payload of a navigation, the payload inlined in the initial HTML (and the
HTML's `data-dgst`) and the error the browser's route boundary receives all
carry the same value. The HTML render rethrows the Server Component error under
that digest without reporting it again.
`apps/wiki/tooling/build/vinext/render-digest.test.ts` runs this contract
against the installed vinext and React production builds.

When the error stops the HTML shell instead (a page or layout that throws
outside any Suspense boundary), vinext renders the error page itself
(`renderAppPageErrorBoundary`). `global-error` receives a serialized copy that
keeps the digest. A route `error.tsx` receives the sanitized error as a plain
`error` prop, which React's production Flight server sends as a bare `$Z`: the
browser gets the generic Server Components message with no digest. That screen
shows a browser diagnostic ID and reports a browser event that matches no server
record; find the server record by time and route. This applies to route
boundaries with no `loading.tsx` (or other Suspense boundary) around the failing
segment, such as Workshop `admin` and Wiki `share` and `embed`. The same test
file pins this behaviour.

The app cannot choose the digest: vinext ignores what `onRequestError` returns
or changes on the error, so the digest cannot be the failure ID without a
vinext patch. Each server record therefore stores the digest beside its own
`failureId`:

- Workshop `handle_next_request` records and Wiki `wiki_request_failure`
  records carry `renderDigest`, and their Sentry events the
  `daoyuan.render_digest` tag.
- When an inner Workshop owner reported the error before it reached the
  renderer, that owner's record is the only one and has no digest. The
  framework callback then writes one `workshop.render_digest` line to Workers
  Logs with the digest, that record's `failureId` and the Ray ID as
  `requestId`.
- A route error screen whose error carries the digest shows
  `Render digest: <digest>` instead of a browser diagnostic ID, and the browser
  sends no event for the error.

A digest identifies the failure, not the occurrence: the same error at the same
code path has the same digest on every request. Search Sentry for
`daoyuan.render_digest:<digest>` and pick the event at the time the user saw the
screen; if no event matches, search Workers Logs for the digest to find the
`workshop.render_digest` line and follow its `failureId`. Errors a client
component throws only while the server renders HTML get a digest that
`onRequestError` does not see; React then renders that part again in the
browser, and an error there reaches the route screen without a digest, as a
browser failure with its own ID.

### Investigation sequence

1. Start with a Sentry application error or the ID the user reported. Search
   Sentry for `daoyuan.failure_id:<id>` (or `daoyuan.action_id:<id>` for a
   Tavern action), which matches every app and runtime, and Workers Logs for the
   same `failureId`. A browser event's `daoyuan.request_id` is the Ray ID of its
   Worker invocation. A route error screen's render digest is searched as
   `daoyuan.render_digest:<digest>`; see
   [server-rendered errors](#server-rendered-errors).
2. Open its invocation and trace. Compare the safe operation/phase with native
   fetch, binding and RPC spans, CPU time, wall time and invocation outcome.
   A handled HTTP failure can belong to an invocation whose outcome is `ok`.
3. Use Workers Issues for recurring Worker failures and their occurrences. Do not
   infer that an empty or sampled query proves no failures occurred. Prefer a
   narrow time window and inspect adaptive sampling before comparing counts.
4. After configuration changes, read back all five Workers' settings and confirm
   deployment versions were preserved. Verify a normal read-only request in
   native traces; do not inject production errors merely to seed an issue.
5. After the next code release, verify the shared failure ID and application
   attributes on a new failure, and check original source locations. Configuration
   readback alone does not prove deployed application instrumentation.

### Diagnostic acceptance

Use synthetic failures through the owning code paths locally. SDK acceptance tests
use the installed Sentry integrations and `createTransport` serialization, then
inspect the request with `parseEnvelope`; they do not merely inspect an Error or
the object passed to `captureException`. The `*.workers.test.ts` configuration uses
Node with Cloudflare runtime stubs, not workerd. It establishes application behavior,
serialized SDK events, console JSON and calls to the trace stub; it does not prove
real RPC exception serialization, native trace export, remote Workers Logs/Issues
collection, Sentry ingestion or source-map processing.
After an authorized release, repeat the relevant case in Preview and read its new
event back from Sentry. Old events cannot acquire context from a later code change.

| Case | Required evidence in the received event |
| --- | --- |
| Browser error or rejected promise | Original exception/cause and mapped frames; `release` equals the shipping app's build ID; `daoyuan.app` and `daoyuan.runtime` identify the source. |
| HTTP 503 seen on both sides | Both events retain their own exception; `workshop.failure_id` matches the response header; server `workshop.request_id` locates the Cloudflare invocation even without a sampled trace. |
| Wiki Auth 503 | Server log, HTTP `X-DaoYuan-Failure-Id`, server SDK event and consented browser SDK event carry the same `wiki.failure_id`; invalid IDs are not trusted. |
| Expected Artifact outcomes followed by 503 | 401/403/404/429 produce no error events; the subsequent 503 still produces one event in the same SDK client, with its server failure ID. |
| Aggregate failure | Every retained candidate's Error attributes, including crypto reason/algorithm/operation/code, survive the final serialized event, alongside exception messages and stacks. |
| Publication status decode failure | Decoder cause/validation issues plus `workshop.work_item_id`; compare the same ID with publication Workflow events and the persisted publication. |
| Artifact site quota failure | Package/version, `limiter` phase and provider cause; no consumer credential or identifier. |
| Registry read failure | Original provider error in the failed span and owner exception chain; trust domain/content base URL, cache facts and snapshot identity when decoding reached that stage. |
| Profile callback and rollback both fail | Captured rollback exception plus original callback message/code/stack in `extra.failureOrigin`; phase and classification follow the original callback failure. |
| Registry durable/pointer mismatch | `registryState` contains both observed generations/hashes/ETags and the relevant durable status/Index metadata; no Index read is implied after the comparison failed. |
| Framework RSC render failure | `next_request` includes the query-free request path, route pattern, render source, revalidation reason and available RSC/prefetch negotiation headers; the generic hook still captures the exception once. |
| Tavern timeout | Search `workshop.action_id` for both runtimes; host method, timeout/elapsed time, final stage/field/reason, `partial`, capture coverage and host versions. `tavern_workload` includes all loaded applicable regex/script source counts even if ownership scanning timed out early. |
| Large input or batch failure | Owner counts, browser client and Tavern version contexts remain visible; oversized input excerpts/collections have explicit truncation totals, with no duplicate full input or automatic attachment. |
| Consent revoked before delivery | No browser/Tavern event or attachment leaves the transport, including an already queued report. |
| Tavern surface failure (modal, bootstrap, Creator, Term Widget) | `daoyuan.failure_id` equals the ID the surface shows and its Console `trace`; `daoyuan.operation` names the surface; a malformed forwarded ID is replaced by the controller's own trace. |

For example, filter by `daoyuan.failure_id:<uuid>`,
`daoyuan.action_id:<action-id>` or `daoyuan.work_item_id:<publication-id>`
(the older `workshop.*` and `wiki.*` tags remain for existing searches);
then compare `release`, `environment`, `daoyuan.runtime` and occurrence times.
Contexts retain richer diagnostic facts; searchable tags provide the pivots.
Sentry's received/dropped-event statistics help detect ingestion rejection, but
cannot prove delivery of errors suppressed before transport: client reports remain
disabled, and lack of a new event alone is not successful regression acceptance.

References: [Workers Issues](https://developers.cloudflare.com/workers/observability/issues/),
[issue context](https://developers.cloudflare.com/workers/observability/issues/investigate/),
[native tracing](https://developers.cloudflare.com/workers/observability/traces/),
and [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/).
