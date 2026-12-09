# ADR: One failure reporting contract across DaoYuan runtimes

> Status: Accepted. Rules 1–4 and 6 are implemented; rule 5's checks and the
> open gaps under "Follow-up" are tracked there. The Tavern surfaces without a
> remote channel are resolved under "Tavern surfaces reuse the controller's
> reporter". Platform terminations were addressed on 2026-12-08.
>
> Date: 2026-12-08
>
> Amends: [application and platform observability](../operations/observability.md)
> and the [coverage matrix](../operations/observability-coverage.md).

## Context

The goal of error reporting is that a user's blocking failure can be
pinpointed from the report alone: the Sentry event, the Workers Logs record or
the diagnostics the user copies. A review of issues #400–#907, their fixing PRs,
185 live Sentry issues and the reporting code (December 2026) measured how far
the current design is from that goal.

- **Most bugs were not pinpointed from telemetry.** Of 38 tagged incidents in
  #400–#699, two were resolved from the first event (#534 and #419). Of about
  130 issues in #730–#907, about 25 were found through telemetry; about 95 were
  found by code audit or reproduction, most of which would never have produced
  an event. About 60% of live Sentry issues were actionable from the event.
- **The ID a user holds often resolves to nothing.** Copied IDs matched no Sentry
  event (#624, #876). The Workshop session 503 sent `X-Workshop-Failure-Id`
  while the Auth adapters read only `X-DaoYuan-Failure-Id`. The Wiki catalog,
  notification ticket and Discord callback clients dropped the server ID. A
  Workshop 5xx went out without an ID when an inner owner had already logged the
  error, because the reporter returned no record for a duplicate. Tavern events
  carried no failure ID (0 of 154), and browser events never carried the Ray ID
  of the response (0 of 465).
- **Correlation was rebuilt by hand** in at least 30 incidents: browser ↔
  Worker ↔ Workflow instance ↔ Durable Object ↔ Queue message ↔ database row.
  Each app used its own tag namespace (`workshop.*`, `wiki.*`; Tavern reused
  `workshop.*` with different meanings), so no single search found a failure.
- **Reports named the reporter, not the failure.** Every Workshop mutation was
  reported as `observability/send_mutation` and every data read as
  `observability/request_data`, with no endpoint or status. 115 production
  events carried `subsystem=observability`.
- **Generic fallbacks replaced typed causes at boundaries** (31 LOST_CAUSE cases
  in #730–#907): `unexpected-error` (#830), `response-not-json` for a transport
  failure (#786), `(root): Invalid input` for three different host faults
  (#907), one message for six WebP invariants (#702), one `connection-timeout`
  for three startup failures (#804). The cause lint saw only `catch (error)`
  clauses with a binding, so parameterless `catch {}` and promise `.catch()`
  handlers dropped causes unnoticed (30 production sites).
- **Noise from local development:** 609 of 994 Preview-project events came from
  `environment=development`; one carried a workstation path and full source.

Earlier rounds (#58, #162, #164, #166, #268, #309) added strong mechanisms:
cause chains, failure phases, bounded workload, outcome vocabulary, per-owner
evidence. They were added per capability and per protocol, so each new boundary
had to forward facts by hand, and nothing failed when one was forgotten.

## Decision

Every producer — Workshop and Wiki Workers and browsers, the Tavern runtime,
the Notification Worker and Check IP — follows one contract:

1. **One failure reference.** `@daoyuan/monitoring/failure-reference` owns the
   failure ID generator and schema, the response header `X-DaoYuan-Failure-Id`,
   the Ray ID reader and the shared Sentry tags. Workshop also keeps sending
   `X-Workshop-Failure-Id` for shipped Scripts releases and open pages; every
   reader accepts both, preferring the shared header. An invalid or placeholder
   ID is never trusted.
2. **The ID a response carries always resolves to a record.** A failure response
   carries the failure ID of the record that describes it, including when an
   inner owner logged the same error first. A browser failure that received a
   response keeps that response's server failure ID and Ray ID, so the browser
   event, the server event and the Workers Logs invocation share pivots.
3. **One tag vocabulary.** Every Sentry event sets the shared `daoyuan.*` tags
   with the same meaning in every app: `daoyuan.failure_id`, `.action_id`,
   `.request_id` (Ray ID), `.work_item_id`, `.execution_id`, `.operation`,
   `.stage`, `.reason`, `.outcome` and `.render_digest` (the React digest of a
   server-rendered error). Values must be single-token labels; free
   text is dropped rather than truncated. App-specific tags remain for existing
   searches and alerts.
4. **Reports name the failed action, not the reporter.** A shared transport
   reports under the owner's subsystem and fixed operation name, which the
   caller supplies (`sendWorkshopMutation` requires `report`), plus the
   query-free endpoint, HTTP status and Ray ID. A browser record carries the
   endpoint in its context; it never becomes a tag or fingerprint component.
5. **Causes survive every boundary.** Lint requires the caught value as `cause`
   for errors thrown from parameterless `catch` clauses and promise rejection
   handlers, as it already did for bound `catch` clauses. Composite checks and
   fallback codes name the specific check, field or reason that failed and keep
   the original as `cause`; a mapping never replaces a typed cause with a
   generic code. Writes state their outcome (`not_submitted`, `committed`,
   `partial`, `unknown`).
6. **Only deployed environments report.** Server and browser Sentry clients stay
   disabled when the environment is `development` or `test`, even with a DSN.

Rules 1–4 and 6 are enforced in shared code and covered by tests. Rule 5 is
enforced by lint for causes; naming the specific check is a review rule, listed
in the [new failure path checklist](../operations/observability.md#new-failure-path-checklist).

## Consequences

- Searching Sentry for `daoyuan.failure_id:<id>` or `daoyuan.action_id:<id>`
  finds every event of a failure, whichever app or runtime produced it. Searching
  `daoyuan.request_id:<ray>` finds the browser and Worker events of one request;
  Workers Logs finds its invocation by the same Ray ID.
- Workshop failure responses carry two headers until no supported reader needs
  the original one. Retire `X-Workshop-Failure-Id` with the last shipped Scripts
  release that reads it, following the
  [reader retirement rule](../architecture/schema-evolution.md#25-retiring-historical-readers).
- Mutations previously grouped under `observability/send_mutation` move to their
  owners' subsystems and operations, which opens new Sentry groups for those
  failures; old groups remain historical evidence. Shared data reads keep
  `request_data`, whose ~30 callers do not yet name an operation; their events
  now carry the endpoint, status and Ray ID that identify the read.
- The `workshop.failure` record gains an optional `endpoint` field. The record is
  produced and read by the same build (Workers Logs and Sentry context), so its
  schema version is unchanged.

## Tavern surfaces reuse the controller's reporter

Character Creator and the Term Widget logged only to the Console and copied
text; the Tavern connection-failure modal and the bootstrap notice showed no ID
or copy action. Two channels were possible:

- **Reuse the controller's client** through its global bridge,
  `Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1')`, which the
  controller installs on the Tavern page and the bootstrap already calls.
- **Load the SDK lazily** from each bundle, as the controller does.

We reuse the controller's client. Consent is the deciding fact: it arrives only
from the authenticated Workshop iframe, at the controller, while a session is
connected. A bundle with its own SDK would need its own verifiable consent
source, and it has none; borrowing the controller's flag would be the same
bridge with an SDK added. The lazy chunk also costs about 60 KB minified (21 KB
gzip) per surface to host, release and keep in the Scripts build tests' SDK
isolation checks, while the bridge client is about 1.4 KB and stays inside the
Term Widget's zod-free `host-operations` closure. One client also means one
sanitizer, one consent epoch and one envelope gate.

The bridge's call shape stays v1. A surface adds the host trace it printed as
`diagnostics.failureId`; a controller that reads it reports under that trace,
so the event's `daoyuan.failure_id` equals the ID the surface shows. An older
controller ignores the field, reports under its own trace and keeps the ID in
the event's `diagnostics` context. The bootstrap now looks the bridge up on its
Tavern page rather than on its own script frame, so its failures reach the
controller too. Without a controller or consent, nothing is sent, and every
surface still shows its ID: the modal's Failure ID field and **Copy details**,
the bootstrap notice (click to copy), the Creator panel's Failure ID and copied
`trace`, and the Term Widget's Console `[trace=<id>]`.

The cost is reach: a surface reports only when the Workshop controller is
installed on the same page and a session has granted consent. The per-failure
"send this report" switch under Follow-up would widen that for every surface at
once.

## Follow-up

These gaps remain and are out of this change's scope:

- **Consent:** browser and Tavern reporting stays opt-in and off by default, so a
  blocking browser-only failure without consent leaves only the copied report.
  Every blocking surface should offer the per-failure "send this report" switch
  that route error screens already have. *Done for Workshop and Wiki:* their
  blocking surfaces with copyable diagnostics offer `FailureUploadSwitch`,
  which sends under the copied report's ID through the consented channel; see
  [copied report and per-failure send](../operations/observability.md#copied-report-and-per-failure-send).
  The Tavern runtime, Character Creator and Term Widget follow under the next item.
- ~~**Surfaces without a remote channel:**~~ Done: see
  [Tavern surfaces reuse the controller's reporter](#tavern-surfaces-reuse-the-controllers-reporter).
- **Server-rendered errors** (partly resolved): vinext gives a Server Component
  error a digest it computes itself (a hash of message and stack) and that the
  app cannot choose; the same error carries it in `onRequestError`. Both apps
  record it as `renderDigest` (`daoyuan.render_digest`). An error streamed
  inside a Suspense boundary, or one `global-error` shows, reaches the screen
  with the digest, which the screen shows instead of a browser ID, and the
  browser sends no event. The digest identifies the failure rather than the
  occurrence; see
  [server-rendered errors](../operations/observability.md#server-rendered-errors).
  **Remaining gap:** when an error stops the HTML shell, vinext passes it to a
  route `error.tsx` as a plain prop and React's production Flight server drops
  the digest, so Workshop `admin` and Wiki `share` and `embed` show a browser ID
  that matches no server record.
- **Platform terminations** (`exceededMemory`, `exceededCpu`, cross-request
  promises): addressed. Background entry points and Workflow steps log a
  `daoyuan.invocation.start` record that stays with an invocation the runtime
  ends; every failure record and Worker Sentry event carries the isolate ID and
  the isolate's other in-flight invocations; lint rejects a Promise stored at
  isolate scope. See [runtime terminations](../operations/observability.md#runtime-terminations).
  What remains is platform-bound: workerd exposes no heap figure, and fetch
  invocations, which write no start record, are found as co-resident only
  through those lists and their shared end time.
- **Copied reports** use about eleven formatters with different labels; they
  should share one canonical block with the reference, release and cause chain.
  *Done:* `formatFailureReport` (`@daoyuan/monitoring/failure-report`) is that
  block, and Workshop and Wiki surfaces copy it. It has no dependencies, so the
  Tavern runtime, Character Creator and Term Widget formatters can adopt it with
  the item above.
