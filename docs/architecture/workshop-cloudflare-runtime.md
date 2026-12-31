# Workshop Cloudflare Runtime

Source ownership follows the accepted [capability-package specification](./capability-package-boundaries.md). App code owns configured HTTP/page, Worker, Workflow, Queue and Cron entrypoints, environment/provider binding and deployment. Complete business operations, state, UI, repositories and tests belong to their capability packages; entrypoints invoke them without retaining orchestration. `@daoyuan/database` owns the one schema/migration/transaction implementation. Capability repositories receive the same transaction where atomic work crosses owners.

Workshop is an independent vinext Worker at main-site `/workshop*` and `/workshop-static*`, with Preview/Production isolated resources. Wiki owns Auth issuance/default routes and no Workshop source, bindings, or readiness dependency. Cloudflare Preview/Production compute, R2, Images, Workflows and production domain are implemented. [Schema evolution](./schema-evolution.md) governs all shipped lineages; deployment does not authorize rebaseline. [Workers Builds](./cloudflare-workers-builds-runtime.md) owns remote trigger status.

## Composition and request plane

Narrow ports cover object storage, execution, image, cache, background, access and scheduler. Every `#workshop/provider/*` import resolves to its Cloudflare leaf, with no locator, fallback, dual-write or binding/host autodetection: one `imports` pattern maps `#workshop/provider/<path>` to `platform/providers/cloudflare/<path>.ts`, and exact keys name only the client leaves and the condition-selected ones; `cloudflare-development` selects the local Queue leaves, and Node-hosted operator tooling opts into a `workshop-node` database leaf. The Vercel target and its Workflow DevKit path are [retired](../decisions/2026-10-20-retire-workshop-vercel-target.md). Domain/UI/HTTP codec does not depend on provider SDK/types. Cloudflare platform leaves alone import cloudflare:workers. Inputs/returns are decoded from unknown; environment/target is explicit. Global immutable config/adapters may be reused, request/context/principal/client/transaction may not.

src/app remains adapter to concrete owning query/operation/component, never a second business state machine. Zone enable equals true before I/O. Exact public-read classification, session/flag/user denial, administration anti-framing, consumer Cookie/DPoP and cache admission remain [access gate](./workshop-production-access-gate.md) contracts. Independent Workers ingress dispatches paths without changing public URLs or app-source boundaries.

## Object plane

Each environment has public/private R2 buckets. Public immutable objects use canonical HTTPS custom domain, never r2.dev. Public CORS permits same-environment canonical GET, with explicit Preview loopback origins only; private has no public endpoint/browser PUT/CORS upload. WORKSHOP_PUBLIC_OBJECTS and WORKSHOP_PRIVATE_OBJECTS binding I/O preserve canonical pathname/hash/ledger/readback semantics.

Source image admission is authenticated/owner-checked same-origin bounded binary body with three-minute intent. The claim admits at most two image normalizations per environment and one per owner: holding the owner's usage row and one fixed transaction advisory lock, it counts the image uploads still processing before their deadline. A settled or expired upload frees its place; there is no permit or lease row. Require identity Content-Encoding and exact safe Content-Length equal intent; bound actual bytes/deadline, cancel short/oversize/disconnect/timeout, and complete EOF plus second atomic claim before normalization/R2. At most 10 MiB exists only in current invocation; no raw upload storage/grant/callback.

Images transforms same bounded source in parallel to complete-frame 4096-edge quality-100 WebP and 10-edge quality-70 LQIP, no upscale, EXIF orientation/metadata stripping and static/profile/container/dimensions/frame/hash checks. Hosted Images applies EXIF rotation and colour profiles to the pixels, but under its default `metadata=copyright` mode it still writes EXIF and XMP chunks for a source that carries them, and the binding cannot turn that off, so the adapter removes EXIF/XMP chunks from both outputs before the profile check. Each output's byte cap applies to the stripped bytes; the provider read stops at that cap plus the two 64 KB metadata chunks hosted Images can add; ICC profiles, lossy payloads and other violations still fail. A profile failure names its invariant and the output's RIFF chunk FourCCs in the log projection. Miniflare's local Images emulator ignores quality and is no evidence of hosted output. Upload does not redundantly re-decode provider output; publication rereads persisted main/LQIP and requires full provider decoding. Both outputs must meet actual full-frame projections. static-lossless-webp-v3 is profile identity, not provider-byte equality; SHA-256/dimensions/MIME/decode determine actual object identity. Missing LQIP fails the whole attach path.

Canonical allocations are plan-owned with exact conditional put/readback and PostgreSQL ledger. Pointer CAS is private current-object authority with exact ETag/version; no distributed transaction is assumed. Public discovery preserves canonical bytes, strong ETag and descriptor trust chain. Private artifact GET creates exact GET-only 300-second presigned URL after resource authority, returned 200 Envelope; independent client request omits Cookie/Auth/DPoP/referrer. HEAD neither signs nor counts; no client path/TTL/Store selection.

## Durable execution and database

Validation and Publication commit the business execution before starting the
existing Workflow. Instance IDs are derived from the Validation run ID or
Publication attempt ID, and PostgreSQL stores no copy: start, a lost start
response, reconciliation and cleanup all derive the same one instance, and the
Workflow rejects an instance whose ID does not match its input. If create
fails, resolve that same instance; a terminal instance is never restarted. A
manual retry uses a new execution ID.
The [Cloudflare API](https://developers.cloudflare.com/workflows/build/workers-api/)
retains instance IDs only within its retention window, so start requires a
current pending execution in PostgreSQL. Workshop checks for unsettled Workflows
every 30 minutes in Preview and every 10 minutes in Production. It redrives
committed pending starts and records a failure when a terminal Workflow left
no result. Workshop reads each listed execution's Workflow status, and each
capability owns its listing, settlement and start. PostgreSQL changes the
result only if the execution is still current. Validation's three-minute
deadline is a rule of the validation run: Validation settles a run past it
before Workshop reads its Workflow status. Each scheduled pass, this one and
the two-hour maintenance with its Wiki publication and retention starts,
starts no step after five minutes and stops waiting for a Workflows status
read then. It warns about work it listed but left, and the next pass
continues from PostgreSQL. A step already started finishes: a database
operation within the client timeouts below, a Workflows, Agent or Queue call
when it returns. Starts resolve the derived instance and settlement checks
the current execution, so two passes that meet stay correct.

Approval, manual retry, and scheduled redrive use the same Publication start
operation. Approval addresses the initial attempt; retry and redrive name the
exact attempt. Publication finalization runs through the Registry Queue's
single post-CAS transaction.

Retry follows only a retryable failure. A reviewer recovers an approved
version whose latest attempt failed for good, such as an integrity failure
whose cause was since removed, with the same command naming that failed
attempt. The new attempt re-runs the frozen plan with every verification, the
failed attempt stays on record, and a package audit event records the restart.
The approved version's work item stays the package's one active work until
that version publishes.

Workflow steps have stable names, because Workflows persists each step's
result under its name, and use provider retries and timeouts. Publication's
orchestration names each of its steps and the operation it runs, and
Publication owns their retry policy; Workshop binds them to the Workflow step
and the loopback step entrypoint once. The step's retry configuration is the
only retry budget: a step attempt is final when its context attempt exceeds
that limit, and only then does a retryable Publication failure settle the
attempt as failed or a retryable Validation failure finalize the run as
failed. Zod validates event inputs; fences compare the execution's identity
and status, so a stale execution cannot commit its result or write a
publication object through the guarded path. Each failure is reported once,
by the step attempt, step or run that observes it. The Registry Queue takes
over once the publication input is committed for Registry.

WIKI_PUBLICATION_WORKFLOW projects current Wiki selections into the WIKI_DATASETS KV namespace and is the only writer of its `wiki:current` pointer: its Wrangler binding sets `concurrency.limit: 1`. An instance takes a `publish` or `retain` task and no selection, gets a random instance ID, and does its whole task in one `step.do`, because a waiting instance releases its slot. The two-hour cron starts one run of each task, and only in an environment that binds the namespace; without the binding an instance fails before its step. It reports failures under the `publication` subsystem. See [Wiki Datasets](./wiki-datasets-and-workshop-publishing.md#kv-layout-and-publication).

WORKSHOP_WIKI_GENERATION_WORKFLOW runs one lane of a Wiki generation run as a `ThinkWorkflow` whose instance ID is `wiki-generation-<runId>-<lane>`. WORKSHOP_WIKI_SUMMARY_AGENT addresses one SQLite Durable Object Agent per lane, named `<runId>-<lane>`, which holds the settings the run fixed and starts that Workflow; the lane sequences its groups, gates each answer, selects accepted documents in PostgreSQL and starts WIKI_PUBLICATION_WORKFLOW after each group. The binding has no Workflow concurrency setting: a lane waiting for its Agent's turn is in `waiting` and gives up such a slot. Instead a run has at most four lanes, at most four lanes across all runs write at a time, admitted in run start order before each prepares its Agent and failed after a day of waiting, and each group's conversation has a cumulative step and token budget ([spend bounds](./wiki-datasets-and-workshop-publishing.md#spend-bounds)); the sole-writer limit stays on publication. The Agent shares the attempt lifecycle, model adapter, SDK loader and sandbox image with Script Review and has its own settings object (WORKSHOP_WIKI_AGENT_SETTINGS, singleton `agent`, read-only at `GET /workshop/api/admin/wiki/agent-settings`), key dictionary (`WIKI_AGENT_KEYS`), AI Gateway (`<worker>-wiki`) and SDK prefix (`wiki/sdk/<commit>/` in the private bucket). Runs start only for a package the `workshop-wiki-generation` flag admits. A committed release publication and an applied yank, withdrawal or restoration start one publication run and the package's generation runs; neither start can fail its event. It reports failures under the `publication` subsystem. See [Wiki Datasets](./wiki-datasets-and-workshop-publishing.md#parallel-summarization-and-automatic-publication).

WORKSHOP_SCRIPT_REVIEW_WORKFLOW runs Script Review's analysis core as a `ThinkWorkflow` whose instance ID is `script-review-<attemptId>`. Workshop starts it through its Agent: WORKSHOP_SCRIPT_REVIEW_AGENT addresses one SQLite Durable Object Agent per attempt, whose `runWorkflow()` injects the Agent context `ThinkWorkflow` needs, and a redelivered start returns the run it created. The Agents SDK wraps only a `run` declared by the Workflow class itself and adds `step.prompt()` to its step, so that class is not Sentry-instrumented; its failures reach Cloudflare observability through the Workshop reporter. The attempt ID identifies the execution. The Workflow must still own that attempt to settle it. A `step.prompt()` turn runs in the attempt Agent: since Think 0.25 ([cloudflare/agents#2699](https://github.com/cloudflare/agents/issues/2699)) the turn is a Tasks run, and the alarm that starts it returns once the run is handed off, so the turn continues across the Agent's short keepAlive alarms instead of holding one invocation's CPU and time limits, as the Wiki summary Agent's turns do. Each task Agent keeps a running turn recoverable for its longest prompt wait, and a turn answers before that wait ends.

Local, Preview and Production bind `WORKSHOP_AGENT_LOADER` for both Agents.
Think's `exec` tool runs JavaScript in a Dynamic Worker with no outbound
network or application bindings. Its read-only filesystem root is empty.
The module `codemode:tools` exposes only the task's permitted readers and
searches. The host checks permissions and input schemas on every call.
Commands, classification, answer checks and final answers remain direct
tools. `run_command` still uses the attempt's container.

The [Code Mode backend](../../packages/agent-runtime/src/code-mode.ts) uses the
SDK's default execution limits. A step may call `exec` multiple times until
the turn must answer or reaches its answer reserve.
The existing conversation budget counts all model requests and reported
tokens, including the requests that consume Code Mode results.

WORKSHOP_SCRIPT_REVIEW_SANDBOX addresses one SQLite Durable Object per analysis stage run (`<attemptId>/<stage>`), linked to a `durable_object`-scheduled Container that every environment declares itself because Wrangler does not inherit containers. Its image, built from the tested Script Review runner and the pinned Docker inputs in `apps/workshop/containers/script-review`, runs the pinned JS-X-Ray and webcrack with internet access disabled; each job reaches it on standard input and the stage destroys the container once its results are captured. Each attempt's Agent also has one instance, `<attemptId>/agent`, on the same image for its whole review turn, holding a working copy of the review SDK and the materials; internet access stays disabled and every HTTP and HTTPS request passes through the exported `WorkshopScriptReviewOutbound` entrypoint, which logs it and allows only what the published SDK lists ([Agent sandbox](../compose/spec/workshop-script-security-review.md#agent-sandbox)). Derived code stays in the attempt Agent's workspace, never in step output. Local development disables containers unless `DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS=true`, and the deployment artifact checks require each environment's Sandbox container and image sources.

The `AI` binding runs Script Review's classifier, `openai/decisions` on `gpt-6-luna`, inside the analysis Workflow's classification step and the Agent's `classify_risk` tool when classification was left to it because a script exceeded the request budget. Both use the same request policy and decoder through the environment's own AI Gateway (`<worker>-script-review`, chosen by `DAOYUAN_ENVIRONMENT`), which supplies the provider credentials. Wrangler does not inherit the binding, so Preview and Production declare it and the deployment artifact checks require it. Local development has none, so classification is unavailable, unless `DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI=true` adds a remote binding billed to the account.

WORKSHOP_SCRIPT_REVIEW_SETTINGS addresses the singleton SQLite Durable Object named `agent` that holds the Script Review Agent's settings: a `providers` table (`provider`, `access`, `base_url`, `api_key_secret`, `gateway`) and one `agent` row (`id = 1`, `provider`, `model`, `effort`, `max_steps` default 100, `prompt_timeout_minutes` default 30, `sdk_revision` the [published review SDK](../development/third-party.md#script-reviews-sdk) commit). Operators edit those rows only through the Cloudflare dashboard's Durable Object data studio or API; Workshop reads them and offers only `GET /workshop/api/admin/script-review/agent-settings` to administrators. A provider reaches its model as OpenAI-compatible chat completions, OpenAI Responses, Anthropic Messages or a catalog model through the environment's Script Review AI Gateway (the `AI` binding, so local development needs the same opt-in as classification). Direct providers use the environment's Script Review key dictionary. Each attempt's Agent runs on the review SDK commit `sdk_revision` names, published under the private bucket prefix `script-review/references/<commit>/`: `pnpm -s daoyuan storage review-sdk publish --target <preview|production> --commit <commit> [--apply]` publishes a commit of `third-party/daoyuan-review-sdk` that is on its `main`, writing `MANIFEST.json` last. Without settings, credentials, a publication of that commit under this Worker's contract, or a container runtime, the Agent stage fails retryably and the attempt settles failed. Once an attempt is settled, its Agent destroys its own storage on its alarm.

**Direct provider credentials**

Each environment binds two Secrets Store JSON objects. The DO's full
`providers.api_key_secret` is the dictionary key. Keep the existing prefix and
the 1–40 uppercase letters, digits or underscores that follow it.

| Worker binding | Preview secret | Production secret | Example value |
| --- | --- | --- | --- |
| `SCRIPT_REVIEW_AGENT_KEYS` | `SCRIPT_REVIEW_AGENT_KEYS_PREVIEW` | `SCRIPT_REVIEW_AGENT_KEYS_PRODUCTION` | `{"SCRIPT_REVIEW_AGENT_KEY_PRIMARY":"example"}` |
| `WIKI_AGENT_KEYS` | `WIKI_AGENT_KEYS_PREVIEW` | `WIKI_AGENT_KEYS_PRODUCTION` | `{"WIKI_AGENT_KEY_PRIMARY":"example"}` |

For a new direct provider using an existing transport, update the complete
dictionary first, preserving other entries, then set the DO row. Keep the
complete values in a secure credential manager outside Git. No deployment
is needed. Removing or rotating an entry replaces the entire JSON object.

An absent or empty entry is unconfigured. Invalid JSON or a non-string value
fails the dictionary read. Only environments without the dictionary binding
can resolve individual secrets by name, including local development.


A Workflow invocation runs every step it reaches until the instance completes or the platform terminates it; `step.sleep` does not end it, and `limits.cpu_ms` applies to the whole invocation. Production publications of 14–76 images therefore ended in `exceededCpu` and resumed only by replay. Each publication step attempt instead calls `WorkshopPublicationStepEntrypoint.runStep` through the `ctx.exports` loopback. That call is a separate invocation, and Workers Observability records its CPU time apart from the Workflow invocation's; whether `cpu_ms` is also enforced per loopback invocation awaits Preview evidence. `ctx.exports` discovers the exported `WorkerEntrypoint` without Wrangler `exports` configuration, and its custom RPC method bypasses Workers Caching. The Workflow invocation only replays, dispatches and decodes. The step outcome crosses that RPC boundary as plain data, so retry delays, `NonRetryableError` and terminal reporting keep their meaning. A failed step invocation, including a CPU-limit kill, is an ordinary retryable step failure that is reported once its retries are exhausted.

PostgreSQL owns approvals, active attempts, frozen inputs, object identity and business outcomes. Workflows owns execution status. R2 existence, hash and version checks corroborate object identity.

Cloudflare WORKSHOP_DATABASE is environment-isolated, cache-disabled Hyperdrive to a direct PostgreSQL endpoint. Production uses the managed RDS PostgreSQL 17 instance through the stable Production Hyperdrive binding; its origin configuration owns the Production database credentials and mTLS configuration. Preview retains its independent Neon database. Each request/scheduled invocation/Workflow operation creates fresh pg.Client/request Drizzle and connects; no module Pool/Client/Promise/transaction or cross-step connection. Hyperdrive opens origin connections within 15 seconds and terminates statements after 60; the client fails a handshake after 15 seconds and a query after 75, so a Worker egress socket that dies without closing fails the call instead of waiting for the runtime to sever it. Runtime cleans edge connection, so application does not call client.end; Hyperdrive owns origin pooling. There is no layered serverless driver or pooled origin endpoint in this path. Node-hosted operator tooling uses a bounded `pg` Pool through its `workshop-node` leaf; Workers never do. Existing migration schema was frozen for platform switch; post-launch evolution is append-only.

The [Production PostgreSQL migration record](./workshop-postgres-supabase-migration-spec.md) records the 2026-10-22 logical transfer and cutover from Neon to the existing plain RDS PostgreSQL instance, preserving the stable Production Hyperdrive binding. The 2026-10-31 [release runbook](https://github.com/1zumIQ/abyss-of-the-dao/issues/393) records RDS as the Production maintenance target; verify the actual target and journal before operations. Neon remains the documented Preview target. Authentication, R2, Redis, and Workflow contracts are unchanged; native backup-failure coverage and native recovery acceptance remain recorded limitations.

The existing Flagship access policy is the only user admission switch; there is no CLI or Cron pause flag. Feature keys in the same Flagship App gate features, not users: `workshop-editor-scripts` the Editor's script entrypoints and `workshop-script-review` Script Review's admission, review-page analysis and retry, each off when missing or unevaluable. Production requires an explicitly configured Flagship app separate from unchanged Preview. PostgreSQL-dependent artifact/readiness requests join existing protected user routes behind admission; R2/Redis-only public projections remain available. See the [access policy](./workshop-production-access-gate.md) for exact behavior. Cron/Queue/Workflow drain and database writer fencing remain operator procedures. PostgreSQL maintenance runs through `daoyuan db preflight|migrate|verify-remote|bootstrap-admin|grant-role --target <target>`, which reads `.env.database.preview` or `.env.database.production`. Production maintenance uses the configured RDS owner identity and explicit TLS/target configuration; Preview maintenance retains Neon. `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` explicitly selects another reviewed file; missing configuration never falls back to Vercel. The [migration plan](./workshop-postgres-supabase-migration-spec.md#a4-database-maintenance-environments) records the selection rules and historical target setup.

Upstash retains REST/keyspace/TTL/Lua/environment, never TCP. Cross-provider correctness uses immutable identity, conditional version/readback, database fence/idempotency, signatures, pointer CAS, finalization and retry/reconciliation.

## 8. Cache and background plane

Vinext 1.4.8 uses the self-contained adapter in `@vinext/cloudflare@1.5.1`. Its Response Store 1.2.1 uses independent CACHE_BODIES R2 and CACHE_METADATA SQLite Durable Object. Default Worker executes gate/routes each request with Workers Cache disabled; generated binding entry alone enables cache. Whole streamed successful public bodies are admitted after EOF; credential/dynamic/private/Set-Cookie/failure/final-no-store vetoes remain. Provider TTL/tag public routes keep URL/query/Vary semantics. Stored pages answer If-None-Match (304) and failed If-Match/If-Unmodified-Since (412) from their stored validator. Fresh successful Route Handler responses with store-generated ETags answer If-None-Match from the stored representation: 304 on a match, otherwise the full response. Application-owned validators, other handler preconditions and GET Range reach the handler; 304/206 never populate the full key. ETag ownership is recorded at admission in an internal header and stripped from public responses; older unmarked entries retain handler validation.

On the local 1.4.7 Preview artifact, Back from a package page restores the
directory's selected sort on its first render and its previous scroll offset.
The signed Registry fixture also exercises the public HTTP and conditional
response contracts. [Patch hashes and verification](../development/vinext-patch-regression-tracking.md#vinext-147-upgrade)

Pointer ordinary GET keeps 60-second shared policy/browser revalidation, strong ETag/no-transform. Registry public tags/TTL and concrete page invalidation follow the [complete cache inventory and scope contract](./workshop-cache-invalidation.md). Ordinary release/profile/moderation mutations invalidate their persisted effect scope. Production entry embeds share their exact preview’s tags. Configuration, opening-presets and nonproduction entry shells and unrelated publishers/packages retain their entries. Explicit operator reconciliation and legacy/unknown recovery retain a full mutable-Registry fallback. Invalidation updates durable store and edge through the same data adapter; unaccepted edge invalidation throws for existing Queue/Workflow retry, never premature ack. Browser vs internal TTL is separate and storage headers are hidden. Current Response Store diagnostics use X-Vinext-Cache; the revalidation smoke requires it. Historical CF-Cache-Status is only outer-cache evidence.

Public package cards, publisher identities, release history, public-detail back-link fallbacks and recovery links to the directory use full intent prefetch. Their public URLs omit the locale segment, so automatic client classification can choose a contextual loading shell or skip prefetch even when the internal localized route is static. Hover, focus and touch still control eligibility; complete prefetches reuse the canonical ISR response and preserve locale, credential and private-route admission rules.

`pnpm -s daoyuan verify smoke-revalidation --target preview` (or `production`) warms HTML and full-navigation RSC before one shared Registry Queue trigger. Each representation must establish a same-colo `HIT -> MISS|EXPIRED -> HIT` transition after that trigger; the RSC probe uses `?_rsc`, `Accept: text/x-component` and `RSC: 1`, and rejects an HTML response even if its cache header reports a hit. Without options the trigger is a forced full reconciliation of `/workshop`. With `--request <id> --page <path> --control <path>` it wakes the consumer for one committed Registry request and also requires the control page to stay cached, proving scoped page invalidation; see the [scoped smoke contract](./workshop-cache-invalidation.md#refresh-failure-and-mixed-version-behavior).

The existing Registry Queue consumer is the only writer of Registry
`current` in each environment. Registry owns how it handles each message;
Workshop routes its environment's queue to it and binds the writer,
maintenance, consumer page refresh, redrive send and Wiki start. Publication
prepares and hands off its input; metadata updates and descriptor renewal
enter the same Queue. The consumer
checks source revision, verifies the frozen signed snapshot and switches
`current` with an ETag condition before finalizing in PostgreSQL. If the
pointer is already at that snapshot on redelivery, the consumer commits the
same result. [Queues delivers at least once](https://developers.cloudflare.com/queues/reference/delivery-guarantees/);
the business request, revision and snapshot identity make redelivery safe.

The existing Cleanup Queues own expiry, asset GC, publication object cleanup
and Script Review report cleanup. Business transactions retain the exact
objects eligible for deletion and the outbox until Queue accepts the
handoff. The consumer checks references and object identity before deletion
and records the result and any quota release atomically. Queue owns retries,
delays and dead letters. Maintenance reconciles unsent handoffs.

Preview cache readback on 2026-10-12 proved public directory/configuration/API HIT→MISS→HIT, query identity isolation and pointer conditional 304/BYPASS followed by 200/HIT. Production cache buckets were precreated without production rollout. This is verification evidence, not standing deployment authority.

## Security, deployment, and recovery

Session/flag access remains provider-neutral narrow capability, flags errors unavailable rather than denied. The Workers binding caps artifact network bursts at 50 requests per 10 seconds per location. WAF retains the exact method filter and environment emergency stop. Authenticated requests use the shared Wiki/Workshop user quota in Redis.

Administration keeps 401 for unauthenticated, 403 for authenticated callers without capability and 404 for genuinely missing resources; banned-profile concealment retains its existing policy. Render 403 as an explicit account-permission notice with creation-center/public-directory navigation, never a public-content not-found page.

Root prepare/publish/check commands name the `cloudflare` provider and target explicitly; dependency-aware vinext builds and generated Wrangler deploy/dry-run are separate steps. Artifact records provider/target/build fingerprint; mismatched publish rejects. Build/deploy never independently publishes CDN or runs database migrations; the [activation check](../../apps/workshop/README.md) only refuses a version whose tables or columns the target database lacks. Runtime env uses dotenv with explicit precedence, never shell source/eval; credentials/keyrings remain ignored operator inputs. Remote writes/deploy/resources/reset need explicit authorization. Public-bucket CORS synchronization derives bucket and canonical origin from an explicit Preview/Production target, defaults to a read-only plan, and permits only the exact desired GET policy; explicit apply requires exact remote readback.

Local dev uses official CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_WORKSHOP_DATABASE process input for Preview pooled local connection, not deployment/.dev.vars/artifact; it does not validate remote Hyperdrive. The development origin file sets canonical loopback Auth/site origins to Wiki at 127.0.0.1:3000. Wiki's native Vite proxy forwards Workshop pages, APIs, `/workshop-static/` development modules and HMR to port 3001 while preserving browser request identity. Workshop's Vite asset base keeps its source modules separate from Wiki without changing application paths; built assets and deployed routes are unchanged. The existing artifact auth preview remains available for build-output checks. See [notification management local testing](../development/notification-management-testing.md) for the focused Preview-backed workflow. Remote Images binding is mandatory if normalized outputs persist to Preview R2; low-fidelity local Images is only for isolated nonpersisted tests.

Historical offline cutover/rebaseline evidence belongs to immutable ADRs. The Neon-specific Production rebaseline target is historical recovery tooling, not a reset procedure for the current RDS database. Current Production recovery uses an explicitly scoped PostgreSQL restore or managed RDS recovery, with exact target readback, quiescence, and database/Registry/R2 consistency checks. Native recovery acceptance remains limited as recorded in the migration record. Current shipped rows, migrations, and artifacts must survive normal evolution.

Verify Cloudflare builds and emitted graphs, actual SSR/RSC routes, headers and ASSETS, real Workflows/Images/PostgreSQL/R2 behavior, ownership, fencing, CAS, retry and response loss, conditional byte readback, access/consumer/anti-frame/WAF entitlement, public cache/query/invalidation, cleanup/metadata handoff and safe failure telemetry. Remote control-plane/binding/probes and real browser flows require their own evidence.
