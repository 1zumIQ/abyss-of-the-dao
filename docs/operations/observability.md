# Application and platform observability

Sentry owns application errors. Cloudflare Workers owns runtime logs, invocation
metrics, platform traces and Workers Issues. Keep these destinations separate:
the Workshop server, browser and Tavern Sentry clients disable Sentry Logs,
transactions and trace propagation. Browser and Tavern reporting keeps its
existing user opt-in. Do not add a second tracing SDK or export Workers logs
and traces to Sentry.

## Consented Sentry diagnostics

Sentry error events preserve the SDK's exception chain, complete stack frames,
source context, Debug IDs, error properties, contexts and attached diagnostic
files. The Workshop failure projection adds correlation tags and grouping; it
does not replace the original error or act as an event-field whitelist.

Browser and Tavern events share client context: user agent, reported engine
version, viewport, secure/embedded state and relevant runtime capabilities.
Android WebView reports its Chromium version when the user agent exposes it.
Other hosts retain their reported engine and user agent rather than inventing a
WebView version. Tavern additionally reads the public
`TavernHelper.getTavernVersion()` and `getTavernHelperVersion()` APIs. The latter
is the JS-Slash-Runner version. Missing version APIs leave the value unavailable.

Use the SDK's ExtraErrorData and LinkedErrors integrations for error properties
and causes. Failed Tavern entry/regex projections retain that specific input;
failed applies include their scope and relevant environment settings. Do not
traverse all chats, characters, worldbooks, local storage or unrelated settings.
SDK normalization depth is 8 and exception message length is 16 KiB. The browser
keeps at most 30 request/navigation breadcrumbs; DOM and console breadcrumb
collection are disabled. Default automatic PII collection remains disabled.

The local Preview and nested resolver Worker channels preserve `Error` objects
through structured clone, so the browser can report the original Worker stack
and cause. They do not publish those exceptions through the Tavern wire protocol
or persist them in exported configurations.

Consent is checked at capture and delivery. Attachments accompany an approved
error event; standalone SDK telemetry and replayed envelopes remain blocked.
Revoking consent also blocks queued diagnostic attachments. This richer Sentry
path does not widen the safe operational format used by Workers Logs.

## Workers configuration

The Wiki, Workshop and Check IP Wrangler files own the deployed settings:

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

Tracing automatically covers handler, fetch, binding and RPC calls. Each Workshop
failure log runs inside a child span named
`workshop.failure: <subsystem>.<operation>`. This is a short diagnostic span; its
duration is not the failed operation's duration. The observed operation duration,
when available, is `workshop.failure.duration_ms`.

Abbreviated attributes beginning with `.` below use the `workshop.failure` prefix.

| Trace display fields | Attributes |
| --- | --- |
| Summary and severity | `workshop.failure.summary`, `workshop.failure.level` |
| Correlation | `workshop.failure_id`, `workshop.action_id`, `workshop.request_id` |
| Application context | `workshop.environment`, `workshop.boundary`, `workshop.subsystem`, `workshop.operation` |
| Failure details | `workshop.failure.kind`, `.phase`, `.classification`, `.code`, `.reason`, `.field` |
| Timing and recovery | `workshop.failure.duration_ms`, `.provider_status`, `.retryable` |
| HTTP context | `workshop.failure.http_status`, `.http_code`, `.method`, `.route_type` |

Optional attributes are omitted when absent. Each log has its own span so a
later failure cannot inherit an earlier failure's optional fields: Cloudflare
ignores `undefined` attribute values rather than clearing them. Native HTTP/RPC
span names and statuses stay owned by the platform. Attributes contain no raw
exception, SQL, headers, request body or user identity. Trace failures neither
suppress nor duplicate the diagnostic log or change application control flow.

Workshop console records retain the existing strict `workshop.failure` format.
Filter by its structured subsystem, operation, phase and failure ID. Warning-level
records remain warnings; error/fatal records use `console.error`. Sentry still
receives only the existing filtered application-error events, with the same
failure ID.

Workers Issues detects uncaught exceptions, failed invocations, HTTP 5xx responses
and error logs. Detection does not require trace sampling, but related logs and
traces are only available when captured. Issues begins with new traffic and does
not backfill historical failures. Its Worker-level issue lifecycle is separate
from Sentry's application-error lifecycle.

## Source maps and release behavior

All three Cloudflare apps generate private RSC/SSR source maps and set
`upload_source_maps: true`, so Workers Logs and Issues can resolve original server
frames after the next deployment. Browser source maps are not part of public
assets. Workshop and Scripts Sentry uploads retain the separate
[release source-map pipeline](./sentry-source-maps.md).

Script-level observability settings can be changed through the Cloudflare API
without creating a deployment. Always mirror them in Wrangler: dashboard-only
Issues settings can be overwritten by the next release. Code changes, safe span
attributes and new source maps require the next authorized deployment.

## Investigation and verification

1. Start with a Sentry application error or the reported
   `X-Workshop-Failure-Id`. Find the matching `failureId` in Workers Logs.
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

References: [Workers Issues](https://developers.cloudflare.com/workers/observability/issues/),
[issue context](https://developers.cloudflare.com/workers/observability/issues/investigate/),
[native tracing](https://developers.cloudflare.com/workers/observability/traces/),
and [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/).
