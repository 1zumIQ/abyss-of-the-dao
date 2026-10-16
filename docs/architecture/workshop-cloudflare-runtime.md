# Workshop Cloudflare Runtime

Workshop is an independent vinext Worker at main-site `/workshop*` and `/workshop-static*`, with Preview/Production isolated resources. Wiki owns Auth issuance/default routes and no Workshop source, bindings, or readiness dependency. Cloudflare Preview/Production compute, R2, Images, Workflows and production domain are implemented. [Schema evolution](./schema-evolution.md) governs all shipped lineages; deployment does not authorize rebaseline. [Workers Builds](./cloudflare-workers-builds-runtime.md) owns remote trigger status.

## Composition and request plane

Narrow ports cover object storage, execution, image, cache, background, access and scheduler. Provider-specific conditional build selects exactly Vercel or Cloudflare adapters with no locator, fallback, dual-write or binding/host autodetection. Domain/UI/HTTP codec does not depend on provider SDK/types. Cloudflare platform leaves alone import cloudflare:workers; historical Vercel leaves own WDK/@vercel SDK. Inputs/returns are decoded from unknown; environment/target is explicit. Global immutable config/adapters may be reused, request/context/principal/client/transaction may not.

src/app remains adapter to concrete owning query/operation/component, never a second business state machine. Zone enable equals true before I/O. Exact public-read classification, session/flag/user denial, administration anti-framing, consumer Cookie/DPoP and cache admission remain [access gate](./workshop-production-access-gate.md) contracts. Independent Workers ingress dispatches paths without changing public URLs or app-source boundaries.

## Object plane

Each environment has public/private R2 buckets. Public immutable objects use canonical HTTPS custom domain, never r2.dev. Public CORS permits same-environment canonical GET, with explicit Preview loopback origins only; private has no public endpoint/browser PUT/CORS upload. WORKSHOP_PUBLIC_OBJECTS and WORKSHOP_PRIVATE_OBJECTS binding I/O preserve canonical pathname/hash/ledger/readback semantics.

Source image admission is authenticated/owner-checked same-origin bounded binary body with three-minute intent. Require identity Content-Encoding and exact safe Content-Length equal intent; bound actual bytes/deadline, cancel short/oversize/disconnect/timeout, and complete EOF plus second atomic claim before normalization/R2. At most 10 MiB exists only in current invocation; no raw upload storage/grant/callback.

Images transforms same bounded source in parallel to complete-frame 4096-edge quality-100 WebP and 10-edge quality-70 LQIP, no upscale, EXIF orientation/metadata stripping and static/profile/container/dimensions/frame/hash checks. Upload does not redundantly re-decode provider output; publication rereads persisted main/LQIP and requires full provider decoding. Both outputs must meet actual full-frame projections. static-lossless-webp-v3 is profile identity, not provider-byte equality; SHA-256/dimensions/MIME/decode determine actual object identity. Missing LQIP fails the whole attach path.

Canonical allocations are plan-owned with exact conditional put/readback and Neon ledger. Pointer CAS is private current-object authority with exact ETag/version; no distributed transaction is assumed. Public discovery preserves canonical bytes, strong ETag and descriptor trust chain. Private artifact GET creates exact GET-only 300-second presigned URL after resource authority, returned 200 Envelope; independent client request omits Cookie/Auth/DPoP/referrer. HEAD neither signs nor counts; no client path/TTL/Store selection.

## Durable execution and database

WORKSHOP_VALIDATION_WORKFLOW and WORKSHOP_PUBLICATION_WORKFLOW dispatch their respective classes with Neon-created run ID as instance ID. Duplicate/create-response-lost resolves same instance rather than duplicate result. Zod validates event input despite generic typing. Stable deterministic step.do names contain no timestamp/random/deploy hash; side effects occur inside durable steps; transient classifier sets retry, schema/input/fence terminal failure is NonRetryableError.

One business implementation owns validation claim/report and publication claim/seal/assets/artifact/Registry/fence/CAS/finalization. Neutral orchestration adapts Cloudflare step/event/error/reporting; WDK retains compiler-visible named calls/directives/metadata and invokes same operations rather than generic callback hiding graph. workflow-dispatch owns claim/ack/fail lease; providers own actual instance lifecycle only.

Neon owns attempts/generation/lease/failure/terminal state; Workflows owns transient scheduling/status. R2 existence/hash/version crosschecks ledger. Signed descriptor/private pointer/Neon finalization determine current generation. Provider retention/status uncertainty cannot erase business history or imply success.

Cloudflare WORKSHOP_DATABASE is environment-isolated cache-disabled Hyperdrive to Neon unpooled endpoint. Each request/scheduled invocation/Workflow operation creates fresh pg.Client/request Drizzle and connects; no module Pool/Client/Promise/transaction or cross-step connection. Runtime cleans edge connection, so application does not call client.end; Hyperdrive owns origin pooling. No Neon pooled endpoint or layered serverless driver. Historical Vercel leaf may use bounded Pool. Existing migration schema was frozen for platform switch; post-launch evolution is append-only.

Upstash retains REST/keyspace/TTL/Lua/environment, never TCP. Cross-provider correctness uses immutable identity, conditional version/readback, database fence/idempotency, signatures, pointer CAS, finalization and retry/reconciliation.

## 8. Cache and background plane

vinext 1.1.0 official self-contained Response Store uses independent CACHE_BODIES R2 and CACHE_METADATA SQLite Durable Object. Default Worker executes gate/routes each request with Workers Cache disabled; generated binding entry alone enables cache. Whole streamed successful public bodies are admitted after EOF; credential/dynamic/private/Set-Cookie/failure/final-no-store vetoes remain. Provider TTL/tag public routes keep URL/query/Vary semantics. Conditional/Range bypass before storage lookup and 304/206 never populate full key.

Pointer ordinary GET keeps 60-second shared policy/browser revalidation, strong ETag/no-transform. Registry public tags/TTL follow owning cache spec. Invalidation updates durable store and edge through the same data adapter; unaccepted edge invalidation throws for existing Queue/Workflow retry, never premature ack. Browser vs internal TTL is separate and storage headers are hidden; use X-Vinext-Cache with historical CF-Cache-Status fallback.

Three cleanup queues cover asset expiry, asset GC and publication cleanup; fourth Registry metadata queue owns publication wake-up. Business ledger commits precede send. Normal drain immediately continues through queue; Cron repairs outbox/overdue/renewal, not a parallel state store. Ten-minute recovery only handles stopped expired executions under fence/cooldown/attempt bounds. Scheduled/workflow/background tasks retain typed error/privacy boundaries and never rely on request lifetime for durable result.

Preview cache readback on 2026-10-12 proved public directory/configuration/API HIT→MISS→HIT, query identity isolation and pointer conditional 304/BYPASS followed by 200/HIT. Production cache buckets were precreated without production rollout. This is verification evidence, not standing deployment authority.

## Security, deployment, and recovery

Session/flag access remains provider-neutral narrow capability, flags errors unavailable rather than denied. WAF exact method/network/50-per-10-second artifact rules and emergency stop are independent of resource subject authority and actual plan entitlement. Free-plan unavailable rules remain explicit limitations, not silent simulation.

Root prepare/publish/check target explicit provider/environment. Vercel pull/build/deploy-prebuilt and CF dependency-aware vinext/generated Wrangler deploy/dry-run are separate. Artifact records provider/target/build fingerprint; mismatched publish rejects. Build/deploy never independently publishes CDN or runs Neon migration. Runtime env uses dotenv with explicit precedence, never shell source/eval; credentials/keyrings remain ignored operator inputs. Remote writes/deploy/resources/reset need explicit authorization.

Local dev uses official CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_WORKSHOP_DATABASE process input for Preview pooled local connection, not deployment/.dev.vars/artifact; it does not validate remote Hyperdrive. The development origin file sets canonical loopback Auth/site origins to Wiki at 127.0.0.1:3000. Wiki's native Vite proxy forwards Workshop pages, APIs, `/workshop-static/` development modules and HMR to port 3001 while preserving browser request identity. Workshop's Vite asset base keeps its source modules separate from Wiki without changing application paths; built assets and deployed routes are unchanged. The existing artifact auth preview remains available for build-output checks. See [notification management local testing](../development/notification-management-testing.md) for the focused Preview-backed workflow. Remote Images binding is mandatory if normalized outputs persist to Preview R2; low-fidelity local Images is only for isolated nonpersisted tests.

Historical offline cutover/rebaseline evidence belongs to immutable ADRs; current recovery uses exact target readback, persistent read-only database fence/control record/advisory lock, quiescence, paginated object purge/readback, checkpointed compatible Worker, authorized migration, unique Registry rebuild/probes and fence release. Never infer permission or old-byte retirement from prior empty-storage migration. Current shipped rows/migration/artifacts must survive normal evolution.

Verify Cloudflare builds/provider-exclusive graphs (append Vercel artifact checks only with `DAOYUAN_VERIFY_VERCEL=true` or an explicit Vercel validation task), real Workflows/Images/Neon/R2 behavior, owner/lease/fence/CAS/retry/response-loss, conditional byte readback, access/consumer/anti-frame, public cache/query/invalidation, cleanup/metadata handoff and safe failure telemetry. Remote control-plane/binding/probes and real browser flows require their own evidence.
