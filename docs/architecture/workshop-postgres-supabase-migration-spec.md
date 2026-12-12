# Workshop Production PostgreSQL Migration to Alibaba Cloud RDS

Status: Production Workshop runs on the existing Alibaba Cloud RDS PostgreSQL 17 instance, database `supabase_db`, through the stable Production Hyperdrive since the [2026-10-22 cutover](#2026-10-22-production-cutover-record). Preview and local development retain Neon. Supabase services are no longer part of the target; do not rebuild or self-host them. Native backup-failure coverage and native recovery acceptance remain open. Verify the current target and journal through the authorized release procedure before using any commands below.

[Project structure](./project-structure.md), [Workshop runtime](./workshop-cloudflare-runtime.md), and [schema evolution](./schema-evolution.md) remain authoritative for application boundaries and shipped contracts. Approval of this plan does not authorize remote provisioning, database writes, production deployment, cutover, or retirement. Prepare and verify each operation before obtaining the applicable authorization.

## 1. Decisions and target topology

| Concern | Decision |
| --- | --- |
| PostgreSQL major | 17; evaluate PG18 as a separate upgrade after migration |
| Production | Existing Alibaba Cloud RDS PostgreSQL instance, database `supabase_db`; no Supabase application dependency |
| Preview | Existing Neon Preview, with its own release and migration progress |
| Local development | Existing Neon Preview configuration; no Production fallback |
| Application access | Existing `pg + Drizzle`, repositories, transactions, and authorization |
| Cloudflare access | Environment-specific `WORKSHOP_DATABASE` Hyperdrive bindings with query caching disabled |
| Business schema history | Existing Drizzle SQL and `drizzle.__workshop_migrations` |
| Release order | Complete the new release and migration 16 on Neon Production first; use that healthy release and its full journal for rehearsal and cutover |
| Data transfer | Rehearsed `pg_dump / pg_restore` after stopping production writes |
| Write authority | Only one database accepts production business writes at a time |
| Platform operations | Alibaba Cloud manages RDS; operators verify instance configuration, access, backups, recovery, maintenance, and monitoring |

```mermaid
flowchart LR
  P[Production Workshop] --> HP[Production Hyperdrive]
  HP --> S[Alibaba Cloud RDS PostgreSQL 17]
  V[Preview Workshop] --> HV[Preview Hyperdrive]
  HV --> N[Neon Preview PostgreSQL 17]
  D[Local development] --> N
  M[Migration and backup tools] -->|Explicit target, direct connection| S
  M -->|Explicit target, direct connection| N
```

This diagram describes the completed target state. The RDS rehearsal target is separate from the existing Preview environment; it neither replaces Preview nor imports production data into it.

Preserve Discord/Wiki Auth, Cookie/DPoP, Workshop RBAC, identity keys, signing keys, R2 objects, Registry generations, signed artifacts, Redis, Workflows/Queues, URLs, and UI behavior. Do not introduce `supabase-js`, Supabase Auth/Storage/Realtime/Edge Functions, or browser Data API access. Do not rebaseline business schema history, clear production data, dual-write, automatically fall back across databases, or introduce continuous logical replication in this phase.

Any later authentication change is a separate project covering Discord identity, publisherId, sessions, RBAC and existing-user migration; it does not require replacing Drizzle/pg.

## 3. Phase A: code changes

Keep the existing business database layer and Preview operations. Replace only the Neon-specific transport used by migration/preflight tools, and add explicit configuration for a Production candidate. Role provisioning belongs to one deployment SQL file and real behavior tests. One-time drain, queue pause, export, restore, and rollback remain operator procedures; the existing Flagship access policy is the only user admission switch. No new runtime, Cron, or CLI pause control is introduced.

### A2. Explicit targets and environment isolation

| Configuration | Meaning after cutover |
| --- | --- |
| Preview `WORKSHOP_DATABASE` | Existing independent Neon Preview Hyperdrive |
| Production `WORKSHOP_DATABASE` | Stable Production Hyperdrive `730ee51c44634c32842d9e398dd52d5b`, retargeted to RDS at the cutover |
| `STORAGE_PREVIEW_DATABASE_URL` | Existing Neon Preview connection for development and applicable Node tooling |
| `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED` | Neon Preview direct administrative connection |
| `STORAGE_PROD_DATABASE_URL` | Production connection for Node consumers that use this variable; accept standard PostgreSQL URLs |
| `STORAGE_PROD_DATABASE_URL_UNPOOLED` | RDS direct migration and verification connection |

Workers continue to receive only the Hyperdrive binding. Database secrets must not enter Worker vars, browser code, or artifacts. Local database maintenance uses `.env.database.preview` or `.env.database.production` as specified in A4. Local application configuration retains its runtime URL; Cloudflare deployment configuration and the explicitly selected Production candidate remain separate. Public command names and explicit environment selection remain stable.

Current Neon targets retain their existing URL configuration and identity/journal checks. A Production candidate additionally pins endpoint, database, and migration role independently of the URL, with TLS identity verification. Reuse the existing migration identity query for the observed PG17/schema/primary/role checks; do not add a second session-identity implementation. A Neon project label is optional diagnostic metadata, not target proof. The selected managed target database is `supabase_db`; do not infer `postgres` from the administrator role name or retain the source database name `neondb`.

If evidence JSON changes, first identify its producers, storage, and consumers. Apply [schema evolution](./schema-evolution.md) to determine versioning and historical-reader requirements; do not reuse a shipped schema version for new semantics.

Acceptance: missing configuration or a mismatched environment/database/role fails closed, with no cross-environment fallback.

### A3. Provision roles and verify actual behavior

The [supabase-role-grants.sql](../../apps/workshop/tooling/database/supabase-role-grants.sql) recipe records the original migration-owner/runtime-role separation, owned `drizzle` schema, and scoped default grants. The SQL is deployment configuration, not a shipped Drizzle migration, and is never run automatically.

### A4. Database maintenance environments

`daoyuan db … --target <target>` reads one local PostgreSQL environment per target. They never invoke `vercel env run`, retrieve remote environment variables, or fall back to another source when a file is missing or invalid.

| Operation | Configuration source | Target |
| --- | --- | --- |
| Preview maintenance | `.env.database.preview` by default | Existing Neon Preview |
| Production maintenance | `.env.database.production` by default | Alibaba Cloud RDS PostgreSQL `supabase_db` |
| Production candidate maintenance | Explicit `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` selection of `.env.database.production.candidate` | Managed RDS candidate |

Each maintenance file contains one `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED` or `STORAGE_PROD_DATABASE_URL_UNPOOLED`. Preview Node tools receive a pooled URL derived from that same Neon endpoint, with credentials, database, and TLS options preserved. Production administration uses the selected direct URL. A non-Neon Production target additionally requires `STORAGE_PROD_DATABASE_TARGET` with `host`, `port`, `database`, and `role`; its connection enforces TLS identity verification. The existing SQL identity check runs before administrator commands. Only operating-system process settings and explicitly selected operation inputs reach the child; parent database/provider credentials are discarded.

`daoyuan db preflight|verify-remote|migrate|bootstrap-admin|grant-role` cover preflight, catalog verification, migration and administrator operations. The historical Neon rebaseline and legacy Registry history adoption operators, and their `env:run:*` wrapper, were deleted after use.


Acceptance: both environments use the same local configuration rules, existing Neon targets and command names are preserved, missing files and mismatched targets fail closed, and candidate preparation never implicitly changes the active Production target.

### A5. Control all writers

Inventory HTTP mutations, reads that lazily update identity/state, manual maintenance APIs, administrator CLIs, Cron, Queue consumers, Workflow dispatch/recovery, active Workflow instances, and the post-deploy Registry hook. Neither an HTTP maintenance page nor `DAOYUAN_WORKSHOP_ZONE_ENABLED=false` alone proves that all writers have stopped.

Prefer existing platform pause, drain, and access-control capabilities. Use the existing Flagship application to close PostgreSQL-dependent user HTTP admission in Production. Keep PostgreSQL-free materialized reads available. Do not add Cron or administrator CLI pause flags. Paused queues retain messages; do not ACK them away or exhaust retries into a DLQ to simulate a pause. Record deployment-hook messages and allow their consumption only after writes officially reopen.

Acceptance: a rehearsal proves no new business writes or R2 publication/cleanup after the freeze, and every controlled entrypoint can resume in order.

### Phase A operating contract and module scope

**Maintenance configuration.** Populate the gitignored files from the [Preview example](../../apps/workshop/.env.database.preview.example), [active Production example](../../apps/workshop/.env.database.production.example), and [candidate example](../../apps/workshop/.env.database.production.candidate.example). Their selection rules are owned by A4. `.worktreeinclude` lists the local files explicitly. Keep maintenance-only direct credentials out of `.env.local`, while retaining local application runtime credentials. Role grants remain deployment SQL and real behavior checks, not an environment-configured policy model.

Read-only verification uses:

```sh
pnpm -s daoyuan db preflight --target preview
pnpm -s daoyuan db preflight --target production
DAOYUAN_WORKSHOP_DATABASE_ENV_FILE=/secure/path/production-candidate.env pnpm -s daoyuan db preflight --target production
```

`.env.database.production` holds the accepted RDS identity since the cutover. Preparing the candidate file alone never changes this active maintenance configuration.

**Evidence lifecycle.** Preflight/catalog reports emit v2 with nullable Neon project metadata, the observed role, and non-secret connection identity. Preflight reports `unobservableClientConnections`; hidden other-role activity cannot establish quiescence. Obtain complete cutover observation through a separately authorized monitoring/administrator session. V1 reports remain historical operator files, with no repository path that reloads them as current target proof. The durable rebaseline control schema is unchanged.

| Retained artifact | Actual problem, existing-tool boundary, and reason to keep it |
| --- | --- |
| `workshop-command-environment.ts` | Owns local maintenance-file selection, target validation, and process isolation for database commands in both environments. Explicit candidate selection uses the same path; the former Vercel environment runner has been removed. |
| `supabase-role-grants.sql` | A fresh target needs roles/default grants before restore. The existing managed target requires inventory and a reviewed grant delta instead of replaying role creation. Business migrations remain immutable; retain the small deployment recipe and behavior tests, not an audit service. |
| `postgres-tools.integration.test.ts` | Real `pg` sessions are needed to prove role permissions, transaction rollback, and competing migration locks. PGlite alone cannot prove the network/session behavior. The test is explicit, loopback-only, and uses disposable databases. Fixture migrations run before individual tests; temporary role passwords allow password-authenticated instances and an explicitly supplied administrator name. |
| Existing modules extended or renamed | `drizzle-config.ts` owns the small candidate parser; `migration-plumbing.ts` owns identity checks; the renamed `postgres-pool-session.ts` preserves the existing cleanup implementation. Separate target/session and privilege-audit modules have been removed. |

## 4. Phase B: managed RDS PostgreSQL preparation and acceptance

### B1-B7. Acceptance and remaining gates

B1–B5 are complete. B6 (recovery) and B7 (operations) remain open: the Basic edition has no standby failover, RPO/RTO and a timed native restore are unaccepted, and native snapshot/log-backup failure coverage is blocked.

**Compatibility exceptions.** Source uses builtin `C.UTF-8/C.UTF-8`; target uses libc `C/en_US.utf8` (glibc 2.17). Multilingual C-ordering samples matched, but newer Unicode case conversion/classification differs. Current business SQL has no `lower`/`upper`/`ILIKE`/Unicode-alpha use; retain locale-sensitive coverage rather than claiming locale equivalence or recreating the managed database. The source has 122 `timestamptz` columns and no timestamp-without-zone columns; Workshop roles now use UTC. Both required extensions are available at the same versions (`plpgsql` 1.0, `pg_stat_statements` 1.11), but `pg_stat_statements` lives in `extensions` on the target. Exclude managed extension objects from business restore/parity.

**Network authentication repair.** Initial inspection found RDS whitelist group `all` allowing `0.0.0.0/0`, a general `host all all ... md5` rule and SSL ACL/ReplicationACL `prefer`. On 2026-10-16 at 20:19:35 UTC, two highest-priority HBA rules were submitted through the managed console:

```text
hostssl supabase_db workshop_owner,workshop_runtime 0.0.0.0/0 md5 clientcert=verify-full
host    all         workshop_owner,workshop_runtime 0.0.0.0/0 reject
```

The existing general and replication rules were preserved below these rules. Global whitelist/ACL and managed platform credentials were not changed. This secures normal database connections for the two dedicated Workshop identities on the existing IPv4 endpoint; it does not claim every managed role requires a certificate. The existing owner/runtime roles also retain NOREPLICATION. See [RDS SSL enforcement](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/forcefully-enable-ssl-connections-on-the-client) and [PG17 HBA rules](https://www.postgresql.org/docs/17/auth-pg-hba-conf.html).

The instance returned to Running. The console account panel then failed to render its history; applied behavior was independently verified at 20:21–20:23 UTC through 11 fresh connections: correct owner/runtime certificates succeeded, both certificate omissions failed, a mismatched CN failed, a correct runtime certificate with an incorrect password failed, and both identities were rejected from the existing `postgres` database. Two plaintext StartupMessage-only probes were rejected before any authentication request; no plaintext password messages were sent. Bootstrap still connected over verified TLS without a client certificate. Global TLS minimum/password defaults remain separate platform settings; the original optional-certificate observation is superseded for these two Workshop roles.

**Connection budget.** SQL reports `max_connections=420` with 20 superuser-reserved slots, consistent with the console's 400 ordinary connections. Reserve 64 ordinary slots for the candidate Hyperdrive (32 configured plus 32 burst headroom), 20 for operators and 80 for managed services, leaving 236 unallocated. The observed 13 service sessions are only a sample; verify peak usage and alert at 80% utilization. Hyperdrive's limit is soft, so this allocation is planning headroom, not enforcement. Keep direct migration sessions and avoid an extra Supavisor/PgBouncer pool. See [TLS certificates](https://developers.cloudflare.com/hyperdrive/configuration/tls-ssl-certificates-for-hyperdrive/) and [connection pooling](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/).

### Flagship provisioning and deployment input

The new flag has `variations={on:true, off:false}`, `default_variation=off`, and one unconditional rule (`priority=1`, `conditions=[]`, `serve_variation=on`). It has no user targeting or rollout. Flagship serves the default even when disabled: an empty rule set with default `on` would **not** close access. The unconditional rule makes enabled mean open to all contexts and disabled mean closed to all contexts. See [Flagship management semantics](https://developers.cloudflare.com/flagship/reference/wrangler-commands/).

### Deferred recovery and operations

The operator completed contact creation and email activation. Dedicated group `daoyuan-workshop-production` contains that one contact; the address stays in provider configuration rather than Git. Six independent exact-instance rules are saved, each using 60-second averages for five consecutive periods, 24/7 coverage, a 60-minute repeat interval, recovery notifications and KEEP_LAST_STATE on missing data. Notifications use email only, with no Webhook, SMS or phone notification:

| Rule name | Trigger |
| --- | --- |
| `workshop-production-connections` | Connection usage >= 80% |
| `workshop-production-disk` | Disk usage >= 80% |
| `workshop-production-cpu` | CPU usage >= 90% |
| `workshop-production-iops` | IOPS usage >= 80% |
| `workshop-production-wal-slot` | Maximum replication-slot backlog >= 1024 MiB |
| `workshop-production-long-transaction` | Longest transaction >= 300 seconds |

Notification configuration `9a97d52f4c9249de97fc5ffeaa27f9ed` (`workshop-production-email`) routes to that group. Enabled subscription `b940e032e9904e90b82dabf086332568` (`workshop-production-rds-events`) matches the RDS product, any of four events (fault start/end and disk-full lock/unlock), and resource ID `pgm-j6c52vtm8j1pm48n`. Reopened provider forms retain those exact filters and email-only delivery. It uses immediate dispatch without event merging or suppression.

**Native PostgreSQL log alerts** use CloudMonitor 2.0 **Batch cloud-service logs → RDS error/slow logs**. See [RDS log integration](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/cloud-database-rds-access).

| Item | Applied configuration |
| --- | --- |
| Workspace | `default-cms-1982418369312397-cn-hongkong`; its resource/metadata stores are provider-managed |
| Collection policy | `workshop-production-rds-errors`, ID `policy-3990a823ab274bb5b632561711ffd3dc`; component `workshop-rds-slow-error` (batch logs v1.0.3) |
| Scope | Current account, Hong Kong, RDS only; tag `workshop-log-alerts=pgm-j6c52vtm8j1pm48n` was added to the candidate. Entity preview returns exactly that one PostgreSQL instance |
| Storage | `aliyun-product-data-1982418369312397-cn-hongkong / slow_error_log`, Standard Logstore, 30-day retention. Error and slow logs share this provider-defined stream; SLS usage remains metered |
| Alert | `workshop-production-postgres-errors`, ID `alert-1792188744-160992`; enabled at 22:12:25 UTC |
| Evaluation | Every minute, rolling previous 15 minutes, ungrouped, `error_count > 0`, one matching evaluation; no-data alert off |
| Notification | SLS email only to the operator's separately created SLS contact `daoyuan_workshop_operator`, built-in content template, all hours, 15-minute repeat wait; contact SMS/voice disabled |
| Recovery | Enabled when the rolling window contains no matching errors; this is not a database availability or restore-success assertion |

**Native backup-failure coverage is blocked.** The RDS snapshot/log-backup settings and the automatically synchronized DBS native source have no failure-notification control, and the live CloudMonitor RDS event catalog has no backup-failure or generic task-failure event. Keep B7 open until the provider exposes or demonstrates a failure signal for **both existing native snapshot and log backups**, followed by scoped notification verification. A synthetic DBS event, a separate DBS plan or the PostgreSQL error-log alert would not prove native-backup coverage.

Cloudflare certificate-expiry policy `3acfca0da78542c7818e1fb9d46264d1` (`daoyuan-mtls-certificate-expiry`) is enabled with the operator-selected email recipient and no webhook/PagerDuty target. The provider offers no per-certificate filter: it covers the account's uploaded custom mTLS certificates, currently only the two candidate certificates. Notifications are scheduled by the provider 30 and 14 days before expiry. One native policy test was recorded at 20:35:11 UTC and its email arrived in the selected Gmail inbox at 20:35:17 UTC. The test template says "expiring in 45 days" and uses dummy certificate/account values; it does not change the actual certificate expiry. It does not cover the local-only owner certificate, so keep its renewal paired with the runtime certificate. See [Cloudflare certificate notifications](https://developers.cloudflare.com/notifications/notification-available/).

Operational ownership remains with the project operator represented by contact `daoyuan_workshop_operator`: review backup/alert health, manage recovery and credential changes, and renew owner/runtime client certificates before 2027-09-16 (30 days before expiry). Replace and verify the Hyperdrive client certificate before retiring the old one; preserve CA/hostname validation. Rotate database credentials one role at a time, update their explicit operator/Hyperdrive inputs, and verify new connections before retiring old credentials. Workshop accounts require both password and certificate after the scoped HBA repair; bootstrap and managed platform accounts retain their separate authentication policies. Managed defaults currently report `password_encryption=md5` and minimum TLSv1, while observed sessions use TLS1.3; assess supported parameter/credential changes separately instead of claiming stronger minimums from negotiated connections. Rehearse managed minor upgrades and Basic-edition restart interruption on the isolated target before scheduling production maintenance.

### B11. AI objects and independent service roles retired, 2026-10-17

| Retained scope | Reason |
| --- | --- |
| `supabase_admin` | Its provider comment identifies it as an RDS AI system account that must not be modified or deleted. It owns six default-privilege records and provider-controlled memberships. Retained unchanged as `NOLOGIN` |
| `supabase_realtime_admin` | Its administration authority belongs to the reserved `supabase_admin`; the operator has no admin option. Retained unchanged as `NOLOGIN`, without granting additional authority |
| `anon`, `authenticated`, `service_role`, `authenticator` | The first three occur in default ACLs owned by reserved `supabase_admin`; `authenticator` has a provider-granted membership in that account. Retained unchanged as `NOLOGIN` rather than changing the reserved account's authorization chain. Removal needs a supported provider path; these are PostgreSQL roles, not Workshop user records |
| Core/operational objects | Preserve `supabase_db`, `public`, `drizzle`, Workshop roles/default grants and PostgreSQL/RDS/DMS accounts. `plpgsql` and `pg_stat_statements` support PostgreSQL and monitoring. `pg_cron`/`pg_net` remain in preload configuration; the existing 1,686 Cron job-run records are preserved. Shared `pgcrypto`/`uuid-ossp` functions and their remaining provider grants are outside this AI/service-role cleanup; their presence is not a claim that Workshop requires Supabase |

## 2026-10-22 Production cutover record

The authorized transfer preserved all 45 tables (44 business tables plus the migration journal), 78,697 rows, four sequence states, and all 16 migration records. Exact per-table content hashes and the business catalog matched. Ownership was mapped to `workshop_owner`; existing defaults grant the application only its prepared `workshop_runtime` rights. A real runtime update rolled back successfully, while runtime DDL and journal mutations were rejected. The custom archive SHA-256 is `e700eb37c2f3a8e4e8da971dbababccd351d8f9560d8bfd0e0a9454456f67f8d`.

The stable Production Hyperdrive `730ee51c44634c32842d9e398dd52d5b` was retargeted to the existing plain RDS PostgreSQL endpoint, database `supabase_db`, role `workshop_runtime`, with query caching disabled, a 32-connection origin limit, `verify-full`, and the prepared CA/client certificate. Keeping this ID preserves both the live binding and the repository/Workers Builds configuration. The prepared candidate Hyperdrive `a83f13d5e8c142d69c6897c914bbc506` remains a separate connection configuration for the same database; it is not the live Worker binding. Preview remains on `6b1b4100c5ed44729f85372639074d42` and Neon.

Production maintenance now reads the RDS owner connection and explicit TLS/target identity from `.env.database.production`. The runtime connection metadata identifies the active Production Hyperdrive. The obsolete direct `STORAGE_PROD_DATABASE_URL` was removed from the Worker and the local Cloudflare deployment file; Workers Builds has no separate database connection variable. Authentication/session/HMAC/signing configuration, R2, Redis, queues, Workflows, and the active application code version were preserved.

After the Production pool restart at 17:02:49 UTC, native Cloudflare checks opened fresh RDS backend sessions as `workshop_runtime` with TLS 1.3 and the matching client CN, reading 144 profiles and 265 packages in read-only transactions. All three Production readiness endpoints returned 204, public browsing returned 200, and the authenticated creation dashboard loaded. Flagship reopened at 17:06:05 UTC; all four Queue deliveries and both original Cron expressions were restored at 17:08:21 UTC. One standard `card_manifest_reconciliation` message completed with Queue outcome `ok`; the main Queue returned to zero backlog. The restored ten-minute Cron executed at 17:20 UTC with outcome `ok`. The 12 pre-existing metadata DLQ messages remain retained and were not replayed. A source readback after reopening found unchanged Neon write counters and no other source clients.

Private operator receipts, configuration backups, and the archive remain outside Git under the operator's protected task directories. Full `pnpm check`, the Cloudflare build, and the active Production maintenance preflight passed. Native backup-failure coverage and native recovery acceptance remain the existing recorded limitations; this cutover does not replace those acceptance results.

## 6. Phase D: production cutover and rollback

### D1. Ordered cutover

| Order | Operation | Gate before proceeding |
| --- | --- | --- |
| 1. Freeze releases | Recheck the recorded release and 16-entry journal; pause automatic deploys, manual migrations and administrative writes for the cutover window; save old bindings/configuration | Observed Production matches the rehearsed baseline; Preview configuration is independently recorded |
| 2. Stop new work | Close Production Flagship admission; suspend manual migrations/administration and background producers through the rehearsed platform operations | No new business work; HTTP method alone does not determine read-only safety |
| 3. Drain and pause background work | Resolve active publication/validation, stop Cron/recovery, drain or safely pause Queues, and inspect instances from old deployments | No old task can mutate database/R2/Registry; queued work is retained; unresolved work aborts cutover |
| 4. Block source writes | Apply rehearsed credential/connection controls, remove existing write connections, retain export access | Old runtime/CLI/tasks cannot write; no active write transaction remains |

Specific boundaries to verify:

- Drain in-flight uploads, image normalization/attachment, and any actual completion paths alongside publication. Keep related GC paused until the ledger and objects agree; do not assume HTTP admission alone stops an already-running operation.
- `deploy:publish` queues Registry metadata work. Deployment success alone does not prove a read-only target. Retain the message under the paused consumer and process it only after business writes reopen.
- Login, identity initialization, counters, lease claims, and recovery can write. Use only confirmed read-only acceptance paths. Any committed business write or non-discardable business side effect crosses the rollback boundary, even if it came from a probe or background task.
- Changing a binding does not constitute migration of active Workflows. Step 3 must establish that old instances have ended or been safely resolved; old and new instances cannot write different databases.
- Keep R2, Registry, and Redis intact, preserve historical signatures, and never invoke `db:rebaseline:*` for this transfer.

### D3. Observation and retirement

Keep old Neon Production unavailable to business writers. A suggested retention period is 7–14 days. Before retirement, verify restoration from new backups, healthy monitoring, and migration of every production client/CLI. Remove remaining business use of old credentials. Deletion requires separate authorization and exact resource identity; Neon Preview is retained independently.

## 7. Verification commands and gates

The focused native-session suite supplements the existing pinned-Docker lineage check. Set `WORKSHOP_POSTGRES_TEST_URL` to a dedicated disposable PG17 server at `127.0.0.1` with a superuser administrator capable of creating databases and roles. The supplied administrator name/password is respected, and fixture roles receive random temporary passwords. Fixed deployment role names must not already exist on this disposable instance. Then run:

```sh
pnpm --filter @daoyuan/workshop exec vitest run tooling/database/postgres-tools.integration.test.ts
```

It creates and removes its own databases and roles, applies the unchanged lineage, and executes the provisioning SQL and actual permission/transaction/lock checks. It does not read application connection files. Without that explicit test URL, these three tests are skipped by the ordinary unit suite. It is not an actual RDS or Hyperdrive rehearsal.
