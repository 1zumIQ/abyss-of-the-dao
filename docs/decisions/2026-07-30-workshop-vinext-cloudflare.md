# ADR: Adopt vinext, R2, and Cloudflare Workflows for Workshop

> Status: Accepted; remote execution and Preview/Production acceptance completed on 2026-08-02/03, recorded in [runtime sections 15/16](../architecture/workshop-cloudflare-runtime.md).
>
> Date: 2026-07-30.
>
> [Git deployment](./2026-08-01-cloudflare-workers-builds-github.md) · [migration specification](../architecture/workshop-vinext-cloudflare-migration-spec.md) · [target runtime](../architecture/workshop-cloudflare-runtime.md).
>
> Amendment (2026-08-10): Flagship replaced Production access KV and extended gating to Preview. The neutral port, raw Discord-ID targeting, default deny, and fail-closed rules are owned by the [access gate architecture](../architecture/workshop-production-access-gate.md); KV below is historical context.
>
> Amendment (2026-08-14): The section 5 frozen/no-new-migration baseline was superseded by [database consolidation](./2026-08-13-workshop-database-consolidation-rebaseline.md). Freeze continued until remote cutover under that decision.
>
> Amendment (2026-10-20): [Retiring the Workshop Vercel target](./2026-10-20-retire-workshop-vercel-target.md) supersedes the retained Vercel provider in section 0 and the historical WDK adapters, routes, and tests in section 4. Cloudflare is Workshop's only provider; the rest of this decision stands.

## Context

Wiki's local Workers migration had completed on `dev-cf`; independent Workshop still used Next/Vercel. Dependencies included public/private Blob, direct uploads/signed downloads/pointer CAS; Workflow DevKit build transforms/machine routes/steps/retries/runs/status/tests; Runtime Cache, `after()`, Flags, Cron, Preview Protection, Firewall, platform headers/IDs/environment.

Publication correctness is owned by database fencing, identity, signatures, readback, failure records, recovery, and pointer CAS. A returned provider request is not completed business publication. The selected target is vinext/Worker with R2, Images, Workflows, Cache/Cron/security. Pipelines is event/SQL/sink ETL rather than durable business orchestration.

Vercel remains a buildable historical provider/reference, not a concurrent serving environment. Downtime replacement is permitted; no dual writes/parallel traffic/gradual cutover/in-flight Workflow transfer/runtime Vercel fallback. Local dual-provider composition/tooling was implemented before separately authorized remote provisioning/deployment/acceptance, whose completion is recorded above.

## Decision drivers

Preserve independent fail-closed delivery, URLs/APIs/Cookie/Auth/RBAC/DPoP/Registry/lineage/identity/fencing/DOM/CSS/public commands. Build-select native adapters without hidden cross-cloud runtime dependencies. Separate platform replacement from Neon/Upstash data evolution; existing business state machines constrain retry/concurrency/recovery. Remote writes remain separately authorized.

## Considered options

### 1. Retain Next.js and Vercel

Lowest initial risk but does not meet the selected platform target.

### 2. Use a Worker while remotely calling Vercel Blob and Workflow

Rejected: leaves critical writes coupled to Vercel tokens/world/handlers/protection/lifecycle.

### 3. Use vinext, R2, and Cloudflare Pipelines

Rejected: ETL lacks equivalent durable steps/retries/permanent failure/instance recovery.

### 4. Use vinext, R2, and Cloudflare Workflows

Accepted: R2 strong consistency/conditional operations/multipart/presigning and durable workflow steps/retry/identity/status fit injectable Workshop capabilities.

## Decision

### 0. Use capability-specific providers for platform migrations

Define minimal ports per storage, durable execution, images, cache, background work, access, and scheduler; retain both provider implementations. No universal PlatformProvider/locator. Build entries explicitly select one closure; artifacts exclude the other provider. Business code cannot infer selection from host/token/binding/environment/error or dual-write/read-fallback/failover.

### 1. Keep Workshop independently deployed

`apps/workshop` builds via vinext/Vite to its own Worker, without Wiki imports/routes. More-specific Worker Routes on the same environment hostname handle `/workshop*` and `/workshop-static*` over the Wiki Custom Domain origin, preserving pathname/canonical semantics. Exact application classifiers still reject lookalike nonzone paths.

### 2. Replace Vercel Blob with R2

Each environment owns separate public/private buckets, four total, with isolated credentials/data. Public exposure uses environment-specific custom domains with `r2.dev` disabled; private buckets have no public endpoint. Neutral ports cover immutable public objects, private source/artifacts, mutable pointer conditional create/CAS, fresh readiness, browser grant/completion, and download capability. Only composition decodes bindings; domains depend on no R2/S3/Wrangler credentials/types.

Server I/O uses bindings. `aws4fetch` plus bucket-scoped credentials creates short-lived exact-path S3 PUT capabilities signing Content-Type and `If-None-Match: *`. Authenticated completion HEAD validates ETag/size/type/database intent. Private artifact second-hop uses exact-object short-lived S3 GET. Presigned URLs use S3 hostname, are bearer capabilities, and never enter logs.

Public/private upload/artifact keys are write-once. If conditional delete is unavailable, verify expected ETag then delete only the exact never-overwritable key. Mutable pointer separately uses conditional binding put.

### 3. Replace runtime Sharp with Cloudflare Images

Exclude native Sharp from the Worker. Workshop validates signatures/static-image restrictions/bytes/pixels/edges before streaming private R2 bytes into Images for primary/LQIP WebP. Verify output bounds/dimensions/MIME/full decode/SHA-256/readback.

Images/Sharp need not produce equal bytes. Initially frozen Neon constraints required retaining purpose-specific `sharp-*` compatibility tokens without interpreting them as provider engines; reject unknown tokens and identify outputs by content/dimensions/MIME/decode. Subsequent pre-launch D-030 rebased managed images to `static-lossless-webp-v3`, replacing those tokens.

### 4. Replace Workflow DevKit with Cloudflare Workflows

Keep validation and publication execution independent. Cloudflare uses explicit WorkflowEntrypoint, dispatcher, and `step.do()`, excluding WDK transforms/API/directives/tests/machine routes from its runtime. Vercel retains historical adapters/generated routes/proxy classification/tests; Cloudflare does not classify `/.well-known/workflow/**` as machine routes.

Domain codecs/attempt identity/generation/run fencing/failure classification/recovery/database terminal state remain authority; instance state/retention is execution only. Use the validated database run ID as instance ID; duplicate creation or lost response queries the same ID and obeys the database fence, never creates another business run.

Decode entry events from unknown with current Zod codecs; side effects run only inside stable named steps. Map transient failures to explicit retry, permanent schema/fence/input failures to NonRetryableError. Versioned step codecs/database state own compatibility, not rollback. Pipelines may be separately evaluated later for independent telemetry, never publication correctness.

### 5. Retain Neon and Upstash in v1

Neon retains transactions/leases/fences/ledgers/business state/lineage; the original platform migration froze schema/rows/constraints/indexes/history, adding no provider discriminator/status table. That baseline is amended by the consolidation ADR above. Upstash retains download counts/limits/short-lived authority; no simultaneous business migration to D1/DO/Queues/KV. Historical allowlist KV was nonauthoritative and is superseded by Flagship.

Verify real workerd behavior of Neon serverless/Drizzle/Upstash HTTP, not Node-only clients. Preserve deadlines/transactions/fail-closed rules.

### 6. Replace the remaining platform capabilities

- Cache API owns rebuildable rankings under canonical synthetic keys, with versioned bodies and Cache-Tag.
- waitUntil replaces `after()` only for existing best-effort refresh, never finalization/security audit.
- Historical beta KV used versioned subject digests and denied missing/invalid/read failure; WAF owned emergency shutdown. Flagship now owns the amended gate.
- Each environment has Cron Triggers invoking three maintenance services directly; remove Production-to-Preview relay/Protection bypass.
- Keep manual routes/commands with separate per-environment application credentials and explicit targets.
- WAF Rulesets own exact artifact route/method, 50 requests/10 seconds, and normally disabled emergency stop. Characteristics are `cf.colo.id + ip.src`; add JA4 only with confirmed Bot Management entitlement and separate review. Application subject limits remain authoritative.
- Use Cloudflare cache headers/tags, validated CF-Ray, and neutral environment instead of Vercel equivalents. Workers Logs, structured events, and Better Stack retain separate runtime/application/external monitoring roles.

Local provider-aware WAF tooling retained Vercel draft/publish and added Cloudflare plan/apply/readback/stable-ref emergency updates; readiness of tooling alone was not evidence of remote changes.

### 7. Use neutral platform identity

Strict composition supplies `development | preview | production`, not VERCEL_ENV in domain code. Unknown environment fails closed without host/bucket/token/branch/provider-URL inference.

### 8. Authorize remote changes separately

This ADR/local implementation does not authorize resources, workflows, buckets/domains/routes/WAF/Cron/secrets/DNS/data/deployment writes. After local gates, execute/verify separately by environment. An explicit provider/environment command is not authorization; build/prepare/dry run never writes remotely.

### 9. Replace during downtime

Stop historical Vercel Workshop, resolve or explicitly discard unfinished work, start empty R2 buckets, regenerate required objects from current authoritative inputs, then deploy Cloudflare. Do not inventory/copy historical Blob or provide Vercel runtime rollback. Retain the new runtime's own retry/idempotency/fencing/recovery/fail-closed obligations.

## Consequences

### Positive

Compute/storage/durable execution/edge security align on Cloudflare through existing capability/fencing boundaries; Neon/Upstash avoid simultaneous authority rewrites. Cloudflare route inventory excludes WDK handlers while the historical Vercel build still supports/classifies them.

### Costs and risks

R2 upload/download protocols need real adapter/transport changes. Workflow retry/metadata/lifecycle/test differences require state-machine equivalence evidence. Cache/access/Cron/protection/WAF broaden migration scope. vinext's handlers/large bundles/Images/assets need real Workers acceptance.

## Closed subordinate decisions

No historical Blob preservation: empty R2 with regeneration. Original Neon freeze is subject to the explicit consolidation amendment. Both implementations remain available but each build/deploy selects one.

## Validation

Require reviewed `vinext check`, both production builds, local Workers, route inventory, boundaries/typecheck/lint/unit/integration/budgets. R2 must prove create/CAS/fresh/bounded/readback/expected-ETag immutable delete/upload completion/private downloads. Workflows prove retry/fatal/duplicate/lost response/recovery/parallel assets/cleanup status. Images prove static bounds/profile/LQIP/decode/hash/current identifier. Verify remote routes/WAF/resources per environment and deterministic rebuilding from empty buckets without historical copying.

## External basis

- [vinext](https://github.com/cloudflare/vinext)
- [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
- [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [Images binding](https://developers.cloudflare.com/images/optimization/binding/)
- [Workflows](https://developers.cloudflare.com/workflows/)
- [Workflow limits](https://developers.cloudflare.com/workflows/reference/limits/)
- [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Workers KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
- [Worker Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)
- [WAF rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- [Pipelines](https://developers.cloudflare.com/pipelines/)
