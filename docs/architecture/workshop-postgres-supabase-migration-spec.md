# Workshop Production PostgreSQL Migration to Alibaba Cloud RDS Supabase

Status: phase A is implemented and verified locally. Phase B has provisioned the independent Production Flagship app and candidate database permissions, and verified direct/Hyperdrive connectivity. Native PostgreSQL log collection and query/lock-error email alerts are enabled and verified. Native backup-failure coverage is blocked under the configuration-only constraint; recovery objectives remain pending. Phase C has a fixed database-rehearsal baseline and a scoped candidate reservation/cleanup plan; operational isolation, a compatible phase A application artifact and the rehearsal remain pending. Native recovery rehearsal is deferred by the operator. Business restoration and production cutover have not occurred.
Created and last updated: 2026-10-16.

The accepted approach uses PostgreSQL 17 and a planned, short write outage, prioritizing simplicity and reliability. Move Production PostgreSQL from Neon to Alibaba Cloud managed RDS Supabase, verified as PostgreSQL 17.11 with database `supabase_db`. Keep the existing Neon Preview database for Preview and local development. This first phase adopts only PostgreSQL; Supabase Auth is a separate future project.

[Project structure](./project-structure.md), [Workshop runtime](./workshop-cloudflare-runtime.md), and [schema evolution](./schema-evolution.md) remain authoritative for application boundaries and shipped contracts. Approval of this plan does not authorize remote provisioning, database writes, production deployment, cutover, or retirement. Prepare and verify each operation before obtaining the applicable authorization.

## 1. Decisions and target topology

| Concern | Decision |
| --- | --- |
| PostgreSQL major | 17; evaluate PG18 as a separate upgrade after migration |
| Production | PostgreSQL in the managed Alibaba Cloud RDS Supabase project, database `supabase_db` |
| Preview | Existing Neon Preview, with its own release and migration progress |
| Local development | Existing Neon Preview configuration; no Production fallback |
| Application access | Existing `pg + Drizzle`, repositories, transactions, and authorization |
| Cloudflare access | Environment-specific `WORKSHOP_DATABASE` Hyperdrive bindings with query caching disabled |
| Business schema history | Existing Drizzle SQL and `drizzle.__workshop_migrations` |
| Data transfer | Rehearsed `pg_dump / pg_restore` after stopping production writes |
| Write authority | Only one database accepts production business writes at a time |
| Platform operations | Alibaba Cloud manages the RDS Supabase infrastructure; operators verify instance configuration, access, backups, recovery, maintenance, and monitoring |

```mermaid
flowchart LR
  P[Production Workshop] --> HP[Production Hyperdrive]
  HP --> S[Alibaba Cloud RDS Supabase PostgreSQL 17]
  V[Preview Workshop] --> HV[Preview Hyperdrive]
  HV --> N[Neon Preview PostgreSQL 17]
  D[Local development] --> N
  M[Migration and backup tools] -->|Explicit target, direct connection| S
  M -->|Explicit target, direct connection| N
```

This diagram describes the completed target state. Production continues to use Neon until cutover. A managed Supabase rehearsal target is separate from the existing Preview environment; it neither replaces Preview nor imports production data into it.

Preserve Discord/Wiki Auth, Cookie/DPoP, Workshop RBAC, identity keys, signing keys, R2 objects, Registry generations, signed artifacts, Redis, Workflows/Queues, URLs, and UI behavior. Do not introduce `supabase-js`, Supabase Auth/Storage/Realtime/Edge Functions, or browser Data API access. Do not rebaseline business schema history, clear production data, dual-write, automatically fall back across databases, or introduce continuous logical replication in this phase.

## 2. Planning evidence and implementation preflight

The following is a read-only planning snapshot collected on 2026-10-16 against the configured Neon databases, with repository baseline `f6d89b6ce65a`. It is not a future cutover preflight or a fixed object-count assertion.

| Observation | Production | Preview |
| --- | --- | --- |
| PostgreSQL | 17.11 | 17.11 |
| Database size, including indexes and other storage | Approximately 909.5 MiB | Approximately 23.9 MiB |
| Workshop tables / functions / business triggers | 44 / 81 / 101 | 44 / 81 / 101 |
| Business tables with RLS enabled | 0 | 0 |
| Extensions | `plpgsql`, `pg_stat_statements` | Same as Production |
| Database collation / character classification | `C.UTF-8` / `C.UTF-8` | Same as Production |
| Migration journal | 15 entries; hashes and timestamps match the repository baseline | Same first 15 entries plus `expand_discord_account_id`, matching the then-current `dev-cf` |

Freeze the actual Production commit, artifact, and applied migration set before implementation rehearsal and again before cutover. Preview may legitimately be ahead. Never roll back Preview to equalize counts or include an unpublished Preview business migration merely to perform this database move.

Original entrypoint inventory used to scope phase A (the operating contract below records the implemented behavior):

| Owner | Current behavior and migration impact |
| --- | --- |
| [Cloudflare database](../../apps/workshop/src/platform/providers/cloudflare/database.ts) | Already uses invocation-scoped `pg.Client + Drizzle`; retain lifecycle and change only the selected production binding |
| [Migration runner](../../apps/workshop/tooling/database/run-migrations.ts), [remote preflight](../../apps/workshop/tooling/database/remote-preflight.ts), [catalog verifier](../../apps/workshop/tooling/database/remote-catalog-verifier.ts) | Use Neon WebSocket pools; preflight/catalog CLI also require Neon project variables |
| [Migration plumbing](../../apps/workshop/tooling/database/migration-plumbing.ts), [safe runner](../../apps/workshop/tooling/database/safe-migration-runner.ts) | Require PG17, `public`, expected database identity, migration privileges, transactions, and a session advisory lock |
| [Database catalog](../../apps/workshop/tooling/testing/database-catalog.ts) | Separates structural comparison from owner/ACL normalization; default-privilege queries can also encounter Supabase platform roles |
| [Node database configuration](../../apps/workshop/src/platform/providers/vercel/database-config.ts) | Preview requires a Neon `-pooler.` hostname; Production accepts the selected direct PostgreSQL URL. Node administration uses this existing adapter without invoking the Vercel CLI |
| [Environment runner](../../apps/workshop/tooling/environment/run-workshop-command.ts) | `env:run:*` reads a local database maintenance file for the selected target; no provider CLI or remote environment fallback |
| [Worker](../../apps/workshop/src/app/cloudflare-worker.ts) | HTTP is only one writer; scheduled handlers, Queues, and validation/publication Workflows also write |
| [Deployment provider](../../apps/workshop/tooling/deployment/providers/cloudflare.ts), [Registry hook](../../apps/workshop/tooling/deployment/registry-metadata-hook.ts) | An active deploy queues `card_manifest_reconciliation`; this must remain controlled during cutover |

## 3. Phase A: code changes

Keep the existing business database layer and Preview operations. Replace only the Neon-specific transport used by migration/preflight tools, and add explicit configuration for a Production candidate. Role provisioning belongs to one deployment SQL file and real behavior tests. One-time drain, queue pause, export, restore, and rollback remain operator procedures; the existing Flagship access policy is the only user admission switch. No new runtime, Cron, or CLI pause control is introduced.

### A1. Standard PostgreSQL tooling

- Replace Neon transport in migration, preflight, and catalog tools with standard `pg`, reusing their existing session/query ports. Keep one business database implementation; do not add provider-specific repositories or a new runtime database abstraction.
- Adapt the existing [pool lifecycle helper](../../apps/workshop/tooling/database/postgres-pool-session.ts). Preserve bounded timeouts, connection cleanup, the original operation error, and cleanup failures without exposing DSNs or passwords.
- Preserve PG17 checks, migration hash/journal reconciliation, per-migration transactions, mutual exclusion, and rollback. Migration tools and candidate administration use direct endpoints, not Hyperdrive or transaction pooling. Existing Preview administrator operations retain their pooled Neon connection.
- Historical `rebaseline*` tools are not the transfer mechanism. Keep their existing restricted purpose and prevent their use against Supabase. Retain Neon dependencies while legitimate consumers remain rather than expanding scope to remove them.

Acceptance: the same tools operate against both PG17 targets; real-session advisory locking, transaction rollback, and repeated migration no-op behavior preserve their existing contracts.

### A2. Explicit targets and environment isolation

| Configuration | Meaning after cutover |
| --- | --- |
| Preview `WORKSHOP_DATABASE` | Existing independent Neon Preview Hyperdrive |
| Production `WORKSHOP_DATABASE` | New independent Supabase Hyperdrive |
| `STORAGE_PREVIEW_DATABASE_URL` | Existing Neon Preview connection for development and applicable Node tooling |
| `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED` | Neon Preview direct administrative connection |
| `STORAGE_PROD_DATABASE_URL` | Production connection for Node consumers that use this variable; accept standard PostgreSQL URLs |
| `STORAGE_PROD_DATABASE_URL_UNPOOLED` | Supabase direct migration and verification connection |

Workers continue to receive only the Hyperdrive binding. Database secrets must not enter Worker vars, browser code, or artifacts. Local database maintenance uses `.env.database.preview` or `.env.database.production` as specified in A4. Local application configuration retains its runtime URL; Cloudflare deployment configuration and the explicitly selected Production candidate remain separate. Public command names and explicit environment selection remain stable.

Current Neon targets retain their existing URL configuration and identity/journal checks. A Production candidate additionally pins endpoint, database, and migration role independently of the URL, with TLS identity verification. Reuse the existing migration identity query for the observed PG17/schema/primary/role checks; do not add a second session-identity implementation. A Neon project label is optional diagnostic metadata, not target proof. The selected managed target database is `supabase_db`; do not infer `postgres` from the administrator role name or retain the source database name `neondb`.

If evidence JSON changes, first identify its producers, storage, and consumers. Apply [schema evolution](./schema-evolution.md) to determine versioning and historical-reader requirements; do not reuse a shipped schema version for new semantics.

Acceptance: missing configuration or a mismatched environment/database/role fails closed, with no cross-environment fallback.

### A3. Provision roles and verify actual behavior

The [supabase-role-grants.sql](../../apps/workshop/tooling/database/supabase-role-grants.sql) recipe creates a migration owner, a separate runtime role, an owned `drizzle` schema, and scoped default grants on a fresh target. The current managed target already has operator-configured accounts, so inspect existing roles, schemas, and grants first and prepare only the required authorization delta. Do not replay the fresh-target recipe against existing roles or assume that managed `postgres` is an unrestricted superuser. Passwords are assigned separately through secure operator input. The SQL is deployment configuration, not a shipped Drizzle migration, and is never run automatically.

The SQL gives the runtime role the business DML, sequence, function, and type privileges it needs, without ownership, schema creation, or journal mutation. New owner-created objects grant no access to `PUBLIC` or Supabase API roles. Preserve Supabase platform owners and schemas. Use `--no-owner --no-privileges --role=workshop_owner` during the reviewed restore so the target defaults apply.

Reuse existing catalog/journal verification for structure, constraints, indexes, triggers, and expected business ownership. Candidate default ACLs are excluded from structural parity because they belong to target provisioning; the report explicitly requires deployment role tests instead of claiming a complete permission audit. Existing Neon ownership checks remain intact.

Acceptance requires real behavior: the runtime role can insert/read business data, cannot create or alter business tables or mutate the migration journal, and anonymous/API roles cannot read business data. Run these checks against the actual candidate during rehearsal as well as the disposable local PG17 fixture. A general-purpose privilege-policy engine is outside this phase; add one only for a separately established ongoing audit need.

Keep shipped SQL, migration metadata, and frozen references immutable. Any unavoidable business-contract change still needs an independent append-only migration and scope review.

### A4. Database maintenance environments

Both `env:run:preview` and `env:run:production` use one local PostgreSQL command runner. They never invoke `vercel env run`, retrieve remote environment variables, or fall back to another source when a file is missing or invalid.

| Operation | Configuration source | Target before cutover |
| --- | --- | --- |
| Preview maintenance | `.env.database.preview` by default | Existing Neon Preview |
| Production maintenance | `.env.database.production` by default | Existing Neon Production |
| Production candidate maintenance | Explicit `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` selection of `.env.database.production.candidate` | Managed RDS candidate |

Each maintenance file contains one `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED` or `STORAGE_PROD_DATABASE_URL_UNPOOLED`. Preview Node tools receive a pooled URL derived from that same Neon endpoint, with credentials, database, and TLS options preserved. Production administration uses the selected direct URL. A non-Neon Production target additionally requires `STORAGE_PROD_DATABASE_TARGET` with `host`, `port`, `database`, and `role`; its connection enforces TLS identity verification. The existing SQL identity check runs before administrator commands. Only operating-system process settings and explicitly selected operation inputs reach the child; parent database/provider credentials are discarded.

Supported commands are preflight, catalog verification, migration, administrator operations, historical Neon rebaseline, and legacy Registry history adoption. Rebaseline retains its existing destructive-operation gates, uses the local maintenance file's Neon project metadata, and reads Cloudflare/R2 configuration through its existing target-specific loader. Rebaseline and legacy Registry adoption reject a Production candidate.

`registry:adopt-current:*` retains its Vercel Blob source and uses the selected local file for the target's public/private Blob tokens, `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN`, and `DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY`. The token variables are `BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN` / `BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN` for Production and their `WORKSHOP_PREVIEW` counterparts for Preview. Missing inputs fail before execution; they are never inherited or remotely fetched. Use `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` to select a reviewed file containing both the direct database URL and these legacy source inputs. This preserves the existing command without treating Vercel Blob as the current R2 source or enabling adoption into the RDS candidate.

Acceptance: both environments use the same local configuration rules, existing Neon targets and command names are preserved, missing files and mismatched targets fail closed, and candidate preparation never implicitly changes the active Production target.

### A5. Control all writers

Inventory HTTP mutations, reads that lazily update identity/state, manual maintenance APIs, administrator CLIs, Cron, Queue consumers, Workflow dispatch/recovery, active Workflow instances, and the post-deploy Registry hook. Neither an HTTP maintenance page nor `DAOYUAN_WORKSHOP_ZONE_ENABLED=false` alone proves that all writers have stopped.

Prefer existing platform pause, drain, and access-control capabilities. Use the existing Flagship application to close PostgreSQL-dependent user HTTP admission in Production. Keep PostgreSQL-free materialized reads available. Do not add Cron or administrator CLI pause flags. Paused queues retain messages; do not ACK them away or exhaust retries into a DLQ to simulate a pause. Record deployment-hook messages and allow their consumption only after writes officially reopen.

Acceptance: a rehearsal proves no new business writes or R2 publication/cleanup after the freeze, and every controlled entrypoint can resume in order.

### A6. Code delivery gate

Start with focused connection, migration lock/rollback, permission, environment-isolation, and write-freeze checks, then run the gates in section 7. Deliver code changes, explicit configuration instructions, validated operating commands, and verification results. Completion of this phase does not mean Production has migrated.

### Phase A operating contract and module scope

**Maintenance configuration.** Populate the gitignored files from the [Preview example](../../apps/workshop/.env.database.preview.example), [active Production example](../../apps/workshop/.env.database.production.example), and [candidate example](../../apps/workshop/.env.database.production.candidate.example). Their selection rules are owned by A4. `.worktreeinclude` lists the local files explicitly. Keep maintenance-only direct credentials out of `.env.local`, while retaining local application runtime credentials. Role grants remain deployment SQL and real behavior checks, not an environment-configured policy model.

Read-only verification uses:

```sh
pnpm --filter @daoyuan/workshop env:run:preview db:preflight:preview
pnpm --filter @daoyuan/workshop env:run:production db:preflight:production
DAOYUAN_WORKSHOP_DATABASE_ENV_FILE=/secure/path/production-candidate.env pnpm --filter @daoyuan/workshop env:run:production db:preflight:production
```

During the authorized cutover, update `.env.database.production` to the accepted RDS identity and fence old Neon writers. Preparing the candidate file alone never changes this active maintenance configuration.

**Flagship admission.** The existing `workshop-production-access` flag is the sole user admission control. Production closes the existing protected authoring/administration paths plus artifact GET/HEAD, readiness endpoints, and historical Vercel Workflow HTTP callbacks that access PostgreSQL. Published pages, materialized Registry reads, entry/opening previews, download counters, and discovery use R2/Redis without a PostgreSQL fallback and remain available. Original artifact Cookie/DPoP and readiness-secret authorization still runs after flag admission; flag allowance never grants access by itself. Preview keeps its current flag application, database, route policy, and commands.

Rejected pages load through a minimal access layout without the business shell, notification/history/Tavern providers, or business database access. They distinguish sign-in, access denied, and unavailable checks, with safe retry links to the original URL; Preview denial retains its existing account-switch action. APIs return the existing v1 error-envelope shape and 401/403/503; unavailable replies include `Retry-After: 60`. Only actual check failures are reported through the existing sanitized observability path, with no user identity or provider details. See the [access policy](./workshop-production-access-gate.md).

Production must explicitly supply `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID`, distinct from Preview, before an authorized build/deployment. Source Production configuration contains no shared fallback. B5 records the provisioned app and build input; the currently deployed Worker still uses its previous binding until an authorized deployment.

Closed Production Vercel Workflow callbacks return JSON 503/Retry-After before their handlers and preserve the signed request body. Their finite delivery retry budget still requires platform drain/pause for prolonged maintenance.

Flagship is not a database write lock. Cloudflare Cron, Queue, Workflow events, existing in-flight requests, and administrator commands retain their existing execution paths. D1 requires manual/platform producer suspension, safe drain, queue-delivery pause, and database credential/connection fencing before transfer. There is no `DAOYUAN_WORKSHOP_ADMISSION_PAUSED` feature or CLI copy of online flag state.

**Evidence lifecycle.** Preflight/catalog reports emit v2 with nullable Neon project metadata, the observed role, and non-secret connection identity. Preflight reports `unobservableClientConnections`; hidden other-role activity cannot establish quiescence. Obtain complete cutover observation through a separately authorized monitoring/administrator session. V1 reports remain historical operator files, with no repository path that reloads them as current target proof. The durable rebaseline control schema is unchanged.

| Retained artifact | Actual problem, existing-tool boundary, and reason to keep it |
| --- | --- |
| `run-workshop-command.ts` | Owns local maintenance-file selection, target validation, process isolation, and invocation of existing database commands for both environments. Explicit candidate selection uses the same runner; the former Vercel environment runner has been removed. |
| `supabase-role-grants.sql` | A fresh target needs roles/default grants before restore. The existing managed target requires inventory and a reviewed grant delta instead of replaying role creation. Business migrations remain immutable; retain the small deployment recipe and behavior tests, not an audit service. |
| `postgres-tools.integration.test.ts` | Real `pg` sessions are needed to prove role permissions, transaction rollback, and competing migration locks. PGlite alone cannot prove the network/session behavior. The test is explicit, loopback-only, and uses disposable databases. Fixture migrations run before individual tests; temporary role passwords allow password-authenticated instances and an explicitly supplied administrator name. |
| Existing modules extended or renamed | `drizzle-config.ts` owns the small candidate parser; `migration-plumbing.ts` owns identity checks; the renamed `postgres-pool-session.ts` preserves the existing cleanup implementation. Separate target/session and privilege-audit modules have been removed. |

## 4. Phase B: managed RDS Supabase preparation and acceptance

The operator confirmed **Alibaba Cloud RDS Supabase**, not a self-managed Docker Compose installation. Follow the [managed product documentation](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/supabase/) and the [managed Supabase migration guidance](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/supabase-migration-tool). Record the actual project/instance, engine and AliPG kernel versions, and platform configuration. Self-managed host provisioning, container image pinning, Compose volumes, and container-restart checks are superseded by managed-service acceptance below. Do not recreate the operator's existing database or candidate Hyperdrive.

This phase adopts only PostgreSQL. Existing Wiki/Discord authentication remains authoritative. No Supabase anon key, service-role key, Auth SDK, or Data API is required by the application. If a later Data API exposure check needs an anon key, keep it in separately selected operator input; never use it as a database or Hyperdrive credential.

### B0. Remote acceptance record, 2026-10-16

The operator authorized phase B resource provisioning. The following facts were read back through authenticated Alibaba/Cloudflare control planes and bounded PostgreSQL sessions. Changes cover candidate role/schema preparation, dedicated Flagship/build configuration, and alert resources. Production and Preview application deployments, database bindings, and business data remain unchanged.

| Item | Verified configuration / result |
| --- | --- |
| Managed project | `ra-1mdkygp7xflergk` (`abyss-of-the-dao-db`), app kernel `20260917`; Supabase enabled, latest component status Running |
| RDS instance | `pgm-j6c52vtm8j1pm48n`, Hong Kong zone D, Basic edition without standby; `pg.n2.2c.1m`, 2 CPU / 4 GiB, 100 GB high-performance disk, 0.79 GB used at inspection, maximum IOPS 7,550 |
| Engine / network | SQL reports PostgreSQL 17.11, UTF8, primary/read-write; RDS kernel `rds_postgres_1700_20260915`. VPC `vpc-j6c8pj65risbrfaafj0ts`, subnet `vsw-j6coddyj404wgefg6pj5m`. Direct PG host `pgm-j6c52vtm8j1pm48nyo.pg.cnhk.rds.aliyuncs.com:5432`; the Supabase HTTP host is not a PostgreSQL endpoint |
| Direct TLS / authentication | Fresh owner/runtime/bootstrap connections validate CA and hostname and negotiate TLS 1.3. After the scoped HBA repair below, Workshop owner/runtime require both their password and a matching client certificate. Bootstrap retains its verified TLS/password path without a client certificate |
| Certificates | Hyperdrive CA `eee7667c-792e-4553-afc0-f6c87172c0e6`, expires 2039-01-25 UTC; dedicated client certificate `f759af14-fbd2-480d-9799-86b4d0922719`, CN `workshop_runtime`, expires 2027-10-16 UTC. Owner certificate also expires 2027-10-16. Actual environment files and private keys remain ignored |
| Candidate Hyperdrive | Existing `a83f13d5e8c142d69c6897c914bbc506`, `daoyuan-workshop-production-database-v2`, `supabase_db` / `workshop_runtime`, `verify-full`, query caching disabled. API reports `origin_connection_limit=32`, superseding the earlier operator-provided value 20; it was not changed in this operation |
| Actual Worker connection | Isolated `wrangler dev --remote` probe passed before and after HBA hardening. After restarting only the candidate Hyperdrive pool, two fresh clients passed read-only transactions and parameterized queries at 20:23:14 UTC, with UTC sessions and source-observed TLS 1.3 / client CN `workshop_runtime`. Both temporary sessions were cleaned up. This proves fresh connections, not failover under an injected outage |
| Live database bindings | Production remains `730ee51c44634c32842d9e398dd52d5b`; Preview remains `6b1b4100c5ed44729f85372639074d42`, both still Neon. Local Production Node input also remains Neon |
| Production Flagship | Created `daoyuan-workshop-production`, app `162451b6-2231-48d6-aab1-6e7a9d833586`, with flag `workshop-production-access`; final state disabled. Details and build wiring below |
| Backups / maintenance | Daily full snapshots and log backups, both retained 7 days; cross-region backups off, retain-after-instance-release off. Automatic minor upgrades; maintenance 11:00–15:00 and backup window 06:00–07:00 in the inspected console's America/Los_Angeles UTC-7 timezone. Storage auto-expansion and subscription auto-renewal are off |

Candidate/bootstrap/runtime files remain explicit ignored operator inputs. Their metadata does not override a Worker binding; bootstrap is not the business migration identity. Candidate administration requires explicit `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` selection; default maintenance uses the active files in A4. The obsolete `DAOYUAN_WORKSHOP_ADMISSION_PAUSED` assignment has been removed from candidate and bootstrap input.

### B1-B7. Acceptance and remaining gates

| Gate | Completed evidence | Remaining requirement |
| --- | --- | --- |
| **B1 — Managed instance** | Actual project, instance, network, capacity, versions and maintenance recorded above | Basic edition has no standby failover. Owner must set recovery objectives for this availability model; do not infer an HA guarantee or silently purchase an upgrade |
| **B2 — Compatibility / ownership** | Source and target PG17.11/UTF8; source 15 applied migrations match the checked-in plan prefix. Candidate roles/default grants inspected and corrected | Restore/parity belongs to C. Migration 16 (`20261015081248_expand_discord_account_id`) is pending on the source and was not applied. Freeze the deployed commit and its journal again for C |
| **B3 — Network / Hyperdrive** | Direct/Hyperdrive connectivity passes; scoped HBA repair closes the Workshop-role authentication gap, with 11 fresh-connection checks passing | Post-HBA Hyperdrive pool-restart verification also passed; representative load and failure recovery remain C evidence |
| **B4 — Permissions / API** | Restricted roles, creator-specific defaults and isolated `drizzle` schema pass catalog checks on fresh sessions | Target has no business tables/journal yet. Actual DML success, DDL/journal denial, and API-role business-data denial remain isolated C tests; an empty target cannot prove them |
| **B5 — Production Flagship** | Independent app/flag created, on/off and empty/user contexts tested, native binding missing-key fallback tested, local/build input populated; Preview untouched | Deploy only in an authorized later step. Opening the new app and changing active bindings are separate operations |
| **B6 — Recovery** | Snapshot and PITR settings read back; a completed full snapshot and a concrete restore time range are available | Operator **deferred** the quoted isolated restore on 2026-10-16. No instance/order was created. RPO/RTO and a timed restore remain unaccepted |
| **B7 — Operations** | Six instance metric rules, four RDS event types, native PostgreSQL error-log alerts and Cloudflare certificate-expiry policy are saved. Metric/API-event, scheduled log-error and Cloudflare test emails arrived. Real query-error, deadlock and lock-timeout logs were collected | Native snapshot/log-backup failure coverage is blocked: the inspected RDS configuration exposes no failure signal, and DBS event mapping is unverified. Database error-log monitoring does not cover backup-service failures |

**Compatibility exceptions.** Source uses builtin `C.UTF-8/C.UTF-8`; target uses libc `C/en_US.utf8` (glibc 2.17). Multilingual C-ordering samples matched, but newer Unicode case conversion/classification differs. Current business SQL has no `lower`/`upper`/`ILIKE`/Unicode-alpha use; retain locale-sensitive coverage in C rather than claiming locale equivalence or recreating the managed database. The source has 122 `timestamptz` columns and no timestamp-without-zone columns; Workshop roles now use UTC. Both required extensions are available at the same versions (`plpgsql` 1.0, `pg_stat_statements` 1.11), but `pg_stat_statements` lives in `extensions` on the target. Exclude managed extension objects from business restore/parity.

**Network authentication repair.** Initial inspection found RDS whitelist group `all` allowing `0.0.0.0/0`, a general `host all all ... md5` rule and SSL ACL/ReplicationACL `prefer`. On 2026-10-16 at 20:19:35 UTC, two highest-priority HBA rules were submitted through the managed console:

```text
hostssl supabase_db workshop_owner,workshop_runtime 0.0.0.0/0 md5 clientcert=verify-full
host    all         workshop_owner,workshop_runtime 0.0.0.0/0 reject
```

The existing general and replication rules were preserved below these rules. Global whitelist/ACL and managed platform credentials were not changed. This secures normal database connections for the two dedicated Workshop identities on the existing IPv4 endpoint; it does not claim every managed role requires a certificate. The existing owner/runtime roles also retain NOREPLICATION. See [RDS SSL enforcement](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/forcefully-enable-ssl-connections-on-the-client) and [PG17 HBA rules](https://www.postgresql.org/docs/17/auth-pg-hba-conf.html).

The instance returned to Running. The console account panel then failed to render its history; applied behavior was independently verified at 20:21–20:23 UTC through 11 fresh connections: correct owner/runtime certificates succeeded, both certificate omissions failed, a mismatched CN failed, a correct runtime certificate with an incorrect password failed, and both identities were rejected from the existing `postgres` database. Two plaintext StartupMessage-only probes were rejected before any authentication request; no plaintext password messages were sent. Bootstrap still connected over verified TLS without a client certificate. Global TLS minimum/password defaults remain separate platform settings; the original optional-certificate observation is superseded for these two Workshop roles.

**Connection budget.** SQL reports `max_connections=420` with 20 superuser-reserved slots, consistent with the console's 400 ordinary connections. Reserve 64 ordinary slots for the candidate Hyperdrive (32 configured plus 32 burst headroom), 20 for operators and 80 for managed services, leaving 236 unallocated. The observed 13 service sessions are only a sample; verify peak usage in C and alert at 80% utilization. Hyperdrive's limit is soft, so this allocation is planning headroom, not enforcement. Keep direct migration sessions and avoid an extra Supavisor/PgBouncer pool. See [TLS certificates](https://developers.cloudflare.com/hyperdrive/configuration/tls-ssl-certificates-for-hyperdrive/) and [connection pooling](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/).

### Applied candidate permission delta

The existing `workshop_owner` unexpectedly inherited `pg_rds_superuser` and had elevated role attributes; it owned no database/platform objects. At 20:06:29 UTC the following reviewed delta committed atomically as bootstrap `postgres`, after verifying the unused target and absence of business objects. This is provisioning evidence, not an idempotent script to rerun:

```sql
REVOKE pg_rds_superuser FROM workshop_owner;
ALTER ROLE workshop_owner
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA drizzle AUTHORIZATION workshop_owner;
REVOKE CREATE ON DATABASE supabase_db FROM workshop_owner;
REVOKE ALL ON SCHEMA drizzle
  FROM PUBLIC, anon, authenticated, service_role, workshop_runtime;
ALTER ROLE workshop_owner IN DATABASE supabase_db SET timezone = 'UTC';
ALTER ROLE workshop_runtime IN DATABASE supabase_db SET timezone = 'UTC';
```

Fresh owner/runtime/bootstrap sessions confirmed restricted attributes and memberships, owner CREATE on `public`/`drizzle`, runtime USAGE without CREATE on `public`, and no runtime/API access to `drizzle`. Existing owner defaults grant runtime DML/sequence/function/type privileges and no PUBLIC/API access. Managed `postgres`/`supabase_admin` defaults do grant API privileges, so restoration must really create business objects as `workshop_owner`. Managed role translation emitted warnings; explicit postconditions passed before SQL COMMIT and again on fresh sessions. No passwords, platform objects, business tables, migration history or source data were changed.

The managed Supabase REST/GraphQL services remain enabled. Studio currently lists zero business tables; its API settings link redirects to the overview, so UI inspection did not establish exposed-schema settings. Do not treat this as a passing HTTP data-isolation test. Preserve platform schemas and test restored business objects through SQL and the actual API in C.

### Flagship provisioning and deployment input

The new flag has `variations={on:true, off:false}`, `default_variation=off`, and one unconditional rule (`priority=1`, `conditions=[]`, `serve_variation=on`). It has no user targeting or rollout. Flagship serves the default even when disabled: an empty rule set with default `on` would **not** close access. The unconditional rule makes enabled mean open to all contexts and disabled mean closed to all contexts. See [Flagship management semantics](https://developers.cloudflare.com/flagship/reference/wrangler-commands/).

Remote API evaluation returned false/DISABLED while closed and true/TARGETING_MATCH while open, both with `{}` and a synthetic user context. The flag was then closed again. Native Worker binding evaluation returned false for both contexts; an absent key returned false with `FLAG_NOT_FOUND`, which the existing application adapter treats as unavailable. The existing focused provider/access/deployment suite passed 34 tests.

The actual ID is saved in ignored `.env.cloudflare.production` and in the existing Production Workers Builds trigger `928c1263-35f8-4a84-974e-619280249c58` as `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID`. That trigger targets only `main-cf`; its commands and other inputs were preserved, and no build was triggered. The next authorized deployment using this phase A code will bind the new app and deny database-dependent HTTP access while its flag stays closed. Plan that deployment/opening sequence explicitly; adding the build variable alone did not change the live Worker.

Both live Workers still bind the previous app `8e5d3f69-8436-4373-8fe5-d87c714ee576`. Its flag/rules and Preview build configuration were not modified. Do not close that shared app as the new Production maintenance mechanism.

### Deferred recovery and operations

At inspection, the completed full snapshot ran 2026-10-16 09:30:39–09:32:40 and the available PITR range was 09:32:40–13:05:14 in console-local UTC-7. These are time-specific observations, not future recovery promises. An isolated same-specification RDS restore was quoted at CNY 0.91/hour (CNY 21.84 for 24 hours, excluding additional usage-dependent services). The operator chose not to create it yet; recheck the quote and recoverable range before an authorized restore. No restore duration/RPO/RTO is claimed. An RDS-only restore also does not reproduce all Supabase/R2/Queue/Registry services needed for the full C rehearsal.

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

**Notification acceptance, 2026-10-16 UTC.** API readback confirmed contact mail state `OK`, the intended group membership and exact-instance routing. The notification blacklist is empty. Email is enabled for all event severities, with no merge or suppression policy.

| Probe | Observed outcome |
| --- | --- |
| Console system-event debug, 20:35:51 | Test `daoyuan-phase-b-20261016203544052`, `RDS / Instance_Failure_End`, was accepted. No notification history or matching email appeared |
| Public system-event API, 20:57:24 | `SendDryRunSystemEvent` accepted the same instance/region and event with `200 / Success=true`; request `01A14681-5B80-5D72-8621-06B6AF25C89F`. Its recovery email was sent at 20:57:28 and accepted by Gmail at 20:57:32, with the matching instance and minute; it was classified as SPAM. The newer subscription notification history remained empty |
| Metric delivery control | Temporary rule `phase-b-mail-check-20261016` used the same instance/contact group and existing CPU telemetry, with a test-only threshold of `Average >= 0`. It triggered at 21:20:25; the email arrived in the selected inbox at 21:20:30. Provider history also records successful mail dispatch |
| Cleanup | The temporary metric rule was deleted successfully; `DescribeMetricRuleList` returned zero matches afterward. The six operational metric thresholds were unchanged. No database fault or load was injected |

**Metric delivery to the inbox passes; the API-generated event email was found in spam.** This supersedes the earlier report that no system-event email arrived. The event template omitted the custom test title, so earlier title-based searches missed it. Future acceptance searches must include spam and use recipient, instance ID and time rather than relying on a test title. Gmail reports SPF, DKIM and DMARC passing; the reason for its spam classification is not exposed. The received event email proves provider-to-mailbox transport, although its exact subscription attribution is not established by the empty history page. No mailbox filter was created.

**Native PostgreSQL log alerts, 2026-10-16.** The operator authorized enabling provider-native log alerts and stopped the support-ticket path; no ticket was submitted. The CloudMonitor 2.0 log-only integration supports PostgreSQL error/slow logs independently of the older SQL-audit-only CloudLens entry. The combined RDS integration requests Enterprise CloudMonitor for metrics, so use **Batch cloud-service logs → RDS error/slow logs** for this scope. No custom collector, application deployment, Enterprise CloudMonitor/Prometheus purchase, or full SQL audit was added. See [RDS log integration](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/cloud-database-rds-access).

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

The retained alert query counts only primary error lines, excluding routine `LOG` records and the `DETAIL`/`HINT`/`STATEMENT` lines belonging to the same error:

```sql
instance_id:pgm-j6c52vtm8j1pm48n
| SELECT count(*) AS error_count
  FROM log
  WHERE regexp_like(content, '^(ERROR|FATAL|PANIC):')
```

Real runtime-role sessions generated one division-by-zero error (`22012`), one lock timeout (`55P03`), and one deadlock (`40P01`) at 21:59:23–24 UTC. Both lock tests used unique transaction-scoped advisory locks inside read-only transactions; there were no business writes or DDL. All three primary error records arrived in SLS and the retained query returned `error_count=3`. A fresh read at 22:12:51 confirmed zero remaining probe sessions. The first scheduled alert evaluation succeeded at 22:12:28 with `Condition:[3] > 0`; its SLS email arrived in the operator's inbox at 22:14:03. Once those records left the rolling window, the 22:14:28 evaluation recovered and its recovery email arrived at 22:14:34. The database error, collection, scheduled evaluation, email delivery and recovery-notification path is therefore verified, rather than inferred from a saved rule.

**Native backup-failure coverage — blocked, 2026-10-16.** Read-only inspection of the existing services found the following:

| Surface | Observed result |
| --- | --- |
| RDS native backups | The target's snapshot/log-backup settings have no failure-notification control |
| DBS native source | Automatically synchronized source `ds-pgm-j6c52vtm8j1pm48n_cn-hongkong` mirrors the RDS backup strategy, with no notification control. The Hong Kong backup-plan list contains zero plans; this native source is not evidence of a separately configured DBS plan |
| Live CloudMonitor event catalog | RDS has 26 event types, none for backup failure or generic task failure. DBS has 9, including `FullBackupFail` and `ContBackupFail`, but their mapping to this native PostgreSQL source remains unconfirmed |
| Message Center | Basic reception management offers general database fault/maintenance notifications, with no separate native backup-failure topic |

The [RDS monitoring FAQ](https://help.aliyun.com/zh/rds/apsaradb-rds-for-mysql/configure-an-alert-rule-for-an-apsaradb-rds-for-mysql-instance) also states that direct backup-failure alerts and corresponding RDS metrics are unavailable. That FAQ is filed under MySQL; the PostgreSQL acceptance decision here relies on the inspected target and [live event catalog](https://cms.console.aliyun.com/metric-meta/event/RDS), not assumed engine parity. [DBS alarm documentation](https://help.aliyun.com/zh/dms/alarm-rule-description) describes full/incremental backup failures without establishing that this native RDS source emits those events.

Keep B7 open until the provider exposes or demonstrates a failure signal for **both existing native snapshot and log backups**, followed by scoped notification verification. A synthetic DBS event would prove transport only; a separate DBS plan or the PostgreSQL error-log alert would not prove native-backup coverage. No speculative subscription, new backup plan, monitoring task, support ticket, or backup fault injection was added. Recovery rehearsal remains deferred.

Cloudflare certificate-expiry policy `3acfca0da78542c7818e1fb9d46264d1` (`daoyuan-mtls-certificate-expiry`) is enabled with the operator-selected email recipient and no webhook/PagerDuty target. The provider offers no per-certificate filter: it covers the account's uploaded custom mTLS certificates, currently only the two candidate certificates. Notifications are scheduled by the provider 30 and 14 days before expiry. One native policy test was recorded at 20:35:11 UTC and its email arrived in the selected Gmail inbox at 20:35:17 UTC. The test template says "expiring in 45 days" and uses dummy certificate/account values; it does not change the actual certificate expiry. It does not cover the local-only owner certificate, so keep its renewal paired with the runtime certificate. See [Cloudflare certificate notifications](https://developers.cloudflare.com/notifications/notification-available/).

Operational ownership remains with the project operator represented by contact `daoyuan_workshop_operator`: review backup/alert health, manage recovery and credential changes, and renew owner/runtime client certificates before 2027-09-16 (30 days before expiry). Replace and verify the Hyperdrive client certificate before retiring the old one; preserve CA/hostname validation. Rotate database credentials one role at a time, update their explicit operator/Hyperdrive inputs, and verify new connections before retiring old credentials. Workshop accounts require both password and certificate after the scoped HBA repair; bootstrap and managed platform accounts retain their separate authentication policies. Managed defaults currently report `password_encryption=md5` and minimum TLSv1, while observed sessions use TLS1.3; assess supported parameter/credential changes separately instead of claiming stronger minimums from negotiated connections. Rehearse managed minor upgrades and Basic-edition restart interruption on the isolated target before scheduling production maintenance.

All B/C acceptance must pass before D. The deferred restore, business permission behavior, API exposure, load/recovery checks and remaining monitoring coverage/delivery remain explicit gates; resource creation alone does not complete them.

## 5. Phase C: migration rehearsal

### C0. Local preparation record, 2026-10-16

The operator authorized prerequisite review and local preparation only. No remote control-plane or database session was opened in this pass, and no business export, migration, restore, deployment, Flagship change, or resource creation occurred. The native backup-failure gap remains open and the native backup/PITR restore rehearsal remains deferred. C1–C5 are not complete.

| Local preparation | Verified result |
| --- | --- |
| PG17 client tools | Installed Homebrew `libpq@17` 17.11; `pg_dump`, `pg_restore` and `psql` report 17.11 under `/opt/homebrew/opt/libpq@17/bin`. Use these absolute paths; the default PG18 clients and shell profile are unchanged |
| Existing maintenance inputs | All five active/candidate role files pass the existing configuration parser. Production and Preview select different Neon direct endpoints. Candidate owner/runtime/bootstrap select the recorded RDS endpoint and `supabase_db`; no environment file was changed |
| TLS material | Referenced files exist; candidate owner/runtime certificates match their role CNs and private keys and are unexpired. Maintenance files and private keys are `0600`. This offline check does not reverify server TLS or database privileges |
| Local lineage copy | Existing `freezeWorkshopMigrationLineage` copied all 16 local migrations and the journal without applying them. Preparation commit `9c26e1bf1e62`; copied journal SHA-256 `359a6a36739e2a46d10bbbba702a073c856fbbddbd3a4c54985069a37d7e4609`. This is not the deployed Production freeze |
| Operator workspace | Ignored `scratch/workshop-postgres-rehearsal/2026-10-16/` contains the local inventory, lineage copy, operator checklist and libpq service/password files. Directory mode `0700`; private files `0600`. No business archive exists |
| libpq inputs | Only `source-production-readonly` and `candidate-owner-readonly` services are prepared, with direct endpoints, `verify-full`, an exact-target password file and read-only session defaults. No Preview or restore service is prepared. See PostgreSQL [service-file](https://www.postgresql.org/docs/17/libpq-pgservice.html) and [password-file](https://www.postgresql.org/docs/17/libpq-pgpass.html) formats; regenerate after credential/configuration changes |
| Local checks | `db:check` passes for 16 entries; existing configuration, command-isolation and migration-contract suites pass 3 files / 44 tests. Input/Wrangler fingerprints are unchanged and operator files are ignored. No native/PGlite lineage-application check was run because this pass excludes executing migrations |

The following prerequisites remain open:

| Prerequisite | Remaining work / blocker |
| --- | --- |
| Frozen Production inputs | C1 selects the recorded Production commit/artifact and its 15-entry journal for database transfer rehearsal, with a separate fixed tooling commit. Before export, recheck deployment/journal identity and arrange a release hold. Source drift requires a reviewed replacement freeze; do not apply the pending migration or truncate shipped metadata to make the check pass |
| Rehearsal database and reset boundary | C1 designates the existing candidate for exclusive Workshop business rehearsal and defines the cleanup boundary below. Before any target write, confirm that other operators/direct/API clients honor the reservation and refresh the baseline inventory. The exact restore/cleanup object list still depends on the C2 archive; no cleanup is authorized |
| Application isolation and artifact | The selected source artifact predates phase A. A source-compatible phase A application commit/artifact is still required for full maintenance/cutover rehearsal. Checked-in environments point to live Production or Preview: three R2 buckets including Registry/cache objects, four queues plus DLQs, two workflows, cache Durable Objects and Wiki-owned feed/notification Actors. Review isolated bindings, Redis keyspace, test identity/origins and Flagship before mutating flows. Existing deploy helpers accept only `preview` and `production`; an extra Wrangler environment alone is not a rehearsal integration |
| Transfer and parity evidence | No archive, reviewed object inventory/restore list, same-snapshot exact data baseline or timing exists. Refresh target schema/extension/ACL state before restoration. C2–C4 export/restore, permission/API behavior, cross-store checks, writer drain and rollback require a separately authorized isolated run |
| Operating limits | RPO/RTO, maximum write outage, latest abort time and old-Neon retention remain unset or unmeasured. Complete C5 with the responsible operator before scheduling Production |
| Existing B gates | Keep native backup-failure coverage open and the native recovery rehearsal deferred. C1 confirms that live Production still uses the legacy Flagship app shared with Preview; the independent Production app is not bound. Never toggle the legacy shared app to rehearse maintenance |

The private libpq files are one-time operator inputs because the existing environment runner intentionally permits only established database commands. They do not grant restore authorization or stop other database writers. Business export and reviewed restore commands remain C2 rehearsal outputs.

### C1. Isolate resources and freeze inputs

Prepare an isolated managed rehearsal target with matching PostgreSQL major/kernel compatibility, Supabase platform behavior, configuration, and reviewed role grants. Application write tests need isolated R2, Registry, Queue, Workflow, and cache resources. Rehearsal publication/cleanup must never access production resources. Use controlled copies of representative objects where necessary, with restricted access and a retention deadline.

Record the production commit, migration set, database/connection identity, version, extensions, encoding, and collation. Reconcile the source journal against its corresponding source code first; stop on unexplained drift. An online initial rehearsal may use a consistent snapshot, but comparison with a changing live source does not prove snapshot parity.

#### Read-only C1 record, 2026-10-16

Authenticated Cloudflare GET requests identified the latest active deployments, then resolved each active version through its associated successful Workers Build. Database inspections used bounded `REPEATABLE READ READ ONLY` transactions and the existing target identity, journal reconciliation and journal-fingerprint helpers. Database observations at 20:41–20:45 PDT (2026-10-17 03:41–03:45 UTC) are inventory snapshots, not a release hold or a business-data freeze. No business HTTP flow, export, migration, restore, binding/flag change or resource creation was performed.

| Delivery unit | Actual source commit / branch | Successful build | Active artifact |
| --- | --- | --- | --- |
| Workshop Production | `1db8bd12db3997346d141f223809b90fc233dce6` / `main-cf` | `43a59f9c-11e3-4c09-b8b8-5af51bc406e5` | Version 68, `7ad18113-347d-44d9-abd4-1f5294f25416`, 100% traffic |
| Wiki Production | `1939c9028dceb6c15c53b08cc0f87bc4b2dd132d` / `main-cf` | `c2aab5e9-c6e5-4931-b234-5ebd7304752d` | Version 52, `f22b4f09-fa89-468d-aa94-c4c761a15a02`, 100% traffic |

- Workshop deployment: `6e173bf9-3ba9-4836-a6e1-873459df9421`, created 2026-10-13 09:54:28 PDT. Provider artifact ETag: `a3c792fe97c1747408ae96094dc3f737bf90cf8a391c337960d3df8007090d57`. Its tag `workshop-db-cbdf0b0bdd5090d529dee7e1702a3362` matches the catalog compatibility constant at the actual source commit.
- Wiki deployment: `9f227a36-d132-46b6-97b5-dac44ced68c2`, created 2026-10-13 06:54:20 PDT. Provider artifact ETag: `72260b9358b8100ab202824bc5342c42dde10311787207a61a042b2134983409`.

These are provider version/artifact identities; no local rebuild or downloaded-bundle checksum was verified. The independent units have different deployed commits. Final readback confirmed that both Production deployments and Workshop Preview's deployment/bindings remained unchanged during this inspection.

| Database / use check | Observed result |
| --- | --- |
| Production identity | The active Hyperdrive origin matches `.env.database.production`: direct Neon endpoint `ep-purple-brook-az8nf721.c-3.ap-southeast-1.aws.neon.tech`, `neondb` / `neondb_owner`; PG17.11, UTF8, builtin `C.UTF-8` collation/ctype; 44 Workshop tables. Only read-only transactions were opened |
| Production journal | All 15 rows exactly match the deployed Workshop commit's migration plan. Waterline: ID `15`, `created_at=1791832123747`, tag `20261012190845_contract_trusted_catalog_identity`. Ordered `id/hash/createdAt` journal SHA-256: `ae98275334bbaa2a703e2685486dc1dd772ddb383c635a481525deccbd914206`. Final readback returned the same digest |
| Local reference | The deployed commit's 15 SQL files and journal are copied into the ignored C1 workspace and validated by the existing migration-plan reader. The checkout's additional `20261015081248_expand_discord_account_id` remains pending on Production. No checked-in SQL or metadata was edited |
| Candidate business namespace | RDS `supabase_db` is PG17.11 with libc `C/en_US.utf8`. `public` and owner-owned `drizzle` have zero relations; no Workshop tables/functions or migration journal exist. Owner/runtime roles exist, with no observed sessions using either role |
| Candidate managed state | The database has 20 non-system schemas, 11 extensions and 125 public functions. Exact counts show zero Auth users/identities/sessions, Storage buckets/objects, Edge functions, Mem0 memory/task rows and graph vertices/edges in the inspected tables. Platform migrations, templates and secret records are present; no row contents or secret values were read |
| Existing services/jobs | Two snapshots show only managed-role client sessions in `supabase_db` (13–14 clients), plus platform workers. `pg_read_all_stats` is available and no client states were hidden. One existing active pg_cron job, `minutely:update_analytics_users_id1`, targets `_supabase`; no logical subscriptions were found in `supabase_db`. Nothing was paused, disabled or removed |
| Application references | All 9 current account Workers were checked for Hyperdrive bindings: zero reference candidate `a83f13d5e8c142d69c6897c914bbc506`. Production still uses Neon `730ee51c44634c32842d9e398dd52d5b`; Preview still uses Neon `6b1b4100c5ed44729f85372639074d42`. Both still bind legacy Flagship app `8e5d3f69-8436-4373-8fe5-d87c714ee576` |

**Target assessment:** the readback supports using the existing candidate for Workshop business migration rehearsal while preserving its managed Supabase state. It found no current Workshop workload or active account Worker reference, but does not prove exclusive access against other direct/API clients or future use. The local designation and cleanup policy below resolve the planning choice; they do not establish an operational fence or authorize database changes.

Ignored evidence is under `scratch/workshop-postgres-rehearsal/2026-10-16/c1/`: sanitized Cloudflare metadata, source journal/target inventory, candidate counts/job metadata, final readbacks and `production-lineage/`. Session cleanup checks returned zero other inspection sessions; pools were closed. No passwords, private keys, business row contents or job commands are included. These receipts remain the dated read-only observations; the following decisions do not represent another remote inspection.

#### C1 rehearsal decisions, 2026-10-16

Use the existing Production release as the database transfer rehearsal baseline. This keeps the PostgreSQL move separate from the pending Discord identity migration. The native backup/PITR restore rehearsal remains deferred; the selection below prepares a logical business-data rehearsal only.

| Input | Fixed selection and permitted use |
| --- | --- |
| Source application reference | Workshop commit `1db8bd12db3997346d141f223809b90fc233dce6`, successful build `43a59f9c-11e3-4c09-b8b8-5af51bc406e5`, version 68 `7ad18113-347d-44d9-abd4-1f5294f25416`; retain the provider ETag recorded above as provenance, not a locally verified bundle checksum |
| Database reference | Exactly that commit's 15 migrations, ending at `20261012190845_contract_trusted_catalog_identity`, and the source journal digest recorded above. Use `c1/production-lineage/`; the C0 16-entry copy is not this reference |
| Operator tooling | Commit `b72070553dc74ebd33370700fa4f22ebc250a2b3` supplies the existing standard-PG configuration, session, journal and catalog helpers. Select the candidate explicitly and supply the frozen 15-entry plan/reference to the existing verification functions; do not run the checkout's full 16-entry catalog CLI or migration runner against this restore |
| Full application rehearsal | No deployable rehearsal artifact is accepted yet. Version 68 is the source behavior/provenance reference and lacks phase A's Production admission changes. Prepare a narrow phase A backport from the frozen source commit, preserving its 15-entry lineage, then build and verify it with isolated bindings before C3 application flows/C4. Record its exact commit, artifact/configuration checksums and validation; never republish the old artifact with its live bindings or use a later 16-entry build against the 15-entry restore |

The Discord identity change `abf4f117d` precedes the phase A database/Flagship commits `1025b1d53` and `d5fbba18e`; those existing revisions therefore do not provide a phase A/15-entry application artifact. Preparing the backport is separate local implementation work; do not remove migration 16 from the current branch, change shipped SQL/journal entries, or deploy as part of this documentation step. The final Production cutover release is not selected by this database-rehearsal freeze. Before export, stop on a changed source version/journal; keep the selected snapshot as historical evidence and record any replacement selection explicitly.

Designate RDS instance `pgm-j6c52vtm8j1pm48n`, database `supabase_db`, and candidate Hyperdrive `a83f13d5e8c142d69c6897c914bbc506` as the planned Workshop logical-rehearsal target. The project's migration operator owns this reservation from this decision until an explicit release for Production preparation or another reviewed use. Exclusivity applies to Workshop business objects and their writers; managed Supabase services continue running. No new instance is required by this decision.

| Boundary | Reservation / cleanup rule |
| --- | --- |
| Workshop use | Reserve the restored business objects in `public` and `drizzle.__workshop_migrations` with its sequence for this rehearsal. Once separately authorized, only the migration operator's restore/verification sessions and the isolated rehearsal application's `workshop_runtime` clients may use them. Other applications, ad hoc Studio/API mutations and competing migration jobs must not share this scope |
| Required confirmation | Before a target write, the operator must confirm other direct/API clients and operators honor the reservation; refresh roles, business-object inventory, sessions, Worker bindings and subscriptions/jobs that could touch the scope. An idle-session snapshot cannot prove absence of scheduled/future writers. No remote access restriction or reservation enforcement was performed in this documentation pass |
| Exact cleanup membership | Derive one reviewed object list from the frozen source, the C2 archive/restore list and the target's pre-restore inventory. Identify each object by kind, schema/name and function signature where applicable. Only rehearsal-created business objects absent from the target baseline and owned by `workshop_owner`, including the restored journal/sequence and dependent indexes/constraints/triggers, may enter that list. A name prefix or ownership alone is insufficient; a collision with an existing object stops restoration |
| Retained configuration | Keep `public` and the provisioned `drizzle` schema, both Workshop roles, their reviewed grants/default privileges, TLS/HBA material, Hyperdrive and the independent Flagship app. Reset business contents only through the separately reviewed object list; do not rerun role provisioning on an existing installation |
| Managed state | Preserve all non-business objects, including existing public functions and extension members, platform schemas/records, all other databases (including `_supabase`), and the existing analytics pg_cron job. Do not pause platform services, clear their logs/secrets/templates/migration records, or treat managed session/count changes as rehearsal data to reset |
| Cleanup execution | No cleanup is authorized now. A later authorization must name this target, the run and exact object list. Save evidence first; use reviewed dependency ordering, with no whole-database restore `--clean/--create`, schema drops, `DROP OWNED` or unreviewed `CASCADE`. Unexpected dependencies stop cleanup. Verify business-object removal and retained platform object/configuration identity afterward; leave evidence private and ignored |

Planning decisions are now fixed; write readiness is not. Remaining gates are operational reservation confirmation, an archive-derived restore/cleanup list, a compatible phase A application artifact with isolated dependencies, an actual source release hold, and C2–C5 transfer/parity/permission/rollback evidence and operating limits. Native backup-failure coverage remains open, native recovery rehearsal stays deferred, and Preview remains on its existing Neon database and configuration.

### C2. Export and restore the complete business dependency set

1. Use PG17 client tools matching the source through its direct endpoint to create a custom/directory archive. Record tool versions, archive SHA-256, object inventory, timing, and final exit status.
2. Confirm inclusion of business tables/data, enums, functions, triggers, constraints, indexes, sequence state, and `drizzle.__workshop_migrations`. A `--table=workshop_*` filter does not automatically capture all required dependencies.
3. Restore into a target with Supabase platform initialization complete and no business data. Review the archive table of contents and dependencies to avoid overwriting platform schemas, extensions, roles, or database settings. The target already has `public` and the provisioned `drizzle` schema: omit their schema-creation entries from the restore list while retaining the journal table, its sequence, and all history rows. Do not resolve conflicts by dropping `public` or using an unrestricted whole-database `--clean`.
4. Explicitly map business owners/ACLs rather than copying Neon administrator roles. `--no-owner --no-privileges` is acceptable only when followed by the reviewed permission setup and verification.
5. Respect pre-data/data/post-data dependencies and fail on restoration errors. Resolve expected conflicts in the reviewed restore inventory beforehand; do not ignore errors or leave triggers/constraints disabled.
6. Update statistics, verify sequences/journal, and run the adapted read-only checks. Do not replay all migrations before restoring the same DDL, or reapply restored historical migrations.

Use the [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) and [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) contracts. Final operating commands are a rehearsal output. Supply secrets through controlled credential files or secret injection, never Git, shell history, or evidence logs.

### C3. Verify structure, data, and behavior

| Verification | Passing condition |
| --- | --- |
| Migration lineage | `id/hash/created_at` matches the frozen source, journal sequence is correct, and a repeated migration adds no history |
| Catalog | Business structure matches frozen source/code; differences are limited to approved target ownership/ACLs and platform objects |
| Data | Exact per-table counts and required key/state/content checks match the same frozen input; estimated `n_live_tup` counts are insufficient |
| Integrity | Constraints/indexes/triggers are valid; sequences, foreign keys, historical JSON, and hash/signature-sensitive bytes are preserved |
| Cross-store state | Publication state, Registry pointer/generation, R2 identities, and database ledger agree |
| Application flow | Real Hyperdrive exercises identity/permissions, drafts, validation, review, publication, download, and background recovery; unauthorized actions fail |
| Performance/recovery | Representative latency, connection/lock waits, reconnection, and backlog are measured against the source baseline; differences are explained |

An initial online dump establishes restore feasibility and timing. Final data parity must use the stopped source or the same controlled snapshot as the archive. Do not regenerate published records or signed artifacts to hide differences.

### C4. Rehearse stopping writers, cutover, and rollback

Run phase D against isolated resources: stop new work, drain active work, block source writers, take the final dump, restore, change bindings, perform read-only acceptance, and reopen writes. Prove old configurations cannot keep writing the old database. Exercise rollback before reopening writes and the preservation of new data after reopening.

Use verified runtime credential/connection controls to stop database writes, preserve a dedicated export identity, and handle existing connections. Setting `default_transaction_read_only` alone does not prove that existing sessions and privileged writers are blocked. Unfinished work, continuing source writes, or an insufficient restore window stops the rehearsal cutover.

### C5. Complete the operating record

Before scheduling Production, fill in these values and retain their evidence:

| Record | Required contents |
| --- | --- |
| Target infrastructure | Managed project/instance IDs, region/specification/HA/storage, network path, actual PostgreSQL/AliPG kernel versions, and platform maintenance settings |
| Identity/configuration | Old/new Hyperdrive IDs, endpoints/database/roles, configuration fingerprints, certificate verification; no secrets |
| Source version | Production commit, artifact, migration set, journal digest |
| Restore procedure | Export/restore parameters, archive object inventory, owner/ACL mapping, special-object handling |
| Verification | Catalog/data/journal/permission/application/cross-store results and log locations |
| Recovery objectives | Acceptable data-loss interval (RPO), recovery duration (RTO), backup retention |
| Maintenance window | Maximum write outage, measured stage durations, rollback allowance, latest abort time |
| Operations | Responsible operators, recovery commands, old-database retention, applicable authorizations |

The window includes draining, final export/transfer, restore, verification, switching, and rollback allowance. Database size alone does not establish it. If rehearsal exceeds the acceptable window, adjust the process/window first; logical replication requires a separate reviewed plan rather than an improvised cutover change.

## 6. Phase D: production cutover and rollback

### D1. Ordered cutover

Begin only after A/B/C pass, the operating record is complete, and the specific remote operations are authorized. Use the rehearsed production version without unrelated business migrations, Auth changes, or key rotation.

This order targets the current Cloudflare deployment, whose existing Workflow events can drain independently of HTTP admission. On the preserved Vercel runtime, PostgreSQL-backed Workflow callbacks are HTTP requests and cannot drain behind a closed Flagship gate. Drain or pause their platform delivery before closing the flag; a Vercel cutover requires its own rehearsed platform order. HTTP 503 retries are not a lossless delivery pause.

| Order | Operation | Gate before proceeding |
| --- | --- | --- |
| 1. Freeze releases | Pin commit/artifact/migrations; pause automatic deploys, manual migrations, and administrative writes; save old bindings/configuration | Observed Production matches the approved record; Preview configuration is independently recorded |
| 2. Stop new work | Close Production Flagship admission; suspend manual migrations/administration and background producers through the rehearsed platform operations | No new business work; HTTP method alone does not determine read-only safety |
| 3. Drain and pause background work | Resolve active publication/validation, stop Cron/recovery, drain or safely pause Queues, and inspect instances from old deployments | No old task can mutate database/R2/Registry; queued work is retained; unresolved work aborts cutover |
| 4. Block source writes | Apply rehearsed credential/connection controls, remove existing write connections, retain export access | Old runtime/CLI/tasks cannot write; no active write transaction remains |
| 5. Final export | Record journal, exact counts/content checks, publication/lease state, Registry pointer/generation, and R2 references; create final archive | Complete successful export, source remains frozen, evidence and archive describe one frozen state |
| 6. Restore final target | Restore into the empty business target and apply reviewed permissions | No unexplained restore errors; C3 data/structure/permission checks pass |
| 7. Switch production configuration | Point Production at the prepared candidate Hyperdrive, switch administrative secrets, and deploy the frozen artifact/configuration | All production entrypoints select the same new target; background work remains paused; Preview is unchanged |
| 8. Read-only acceptance | Use proven read-only SQL/endpoints to check new database, authorized reads, and Registry/R2 consistency | No business writes; logs/connections/critical reads are healthy; otherwise follow D2 |
| 9. Reopen business writes | Record the reopening time, resume user writes and controlled Queue/Workflow/recovery/Cron processing, then run write smoke checks | New database is the sole production write authority; old database stays blocked |
| 10. Observe and close window | Check errors, latency, connections, locks, Queue/DLQ backlog, publication/cleanup, and Preview | All intended entrypoints resume correctly; anomalies are explained; backup/archiving remains healthy |

Specific boundaries to verify:

- Drain in-flight uploads, image normalization/attachment, and any actual completion paths alongside publication. Keep related GC paused until the ledger and objects agree; do not assume HTTP admission alone stops an already-running operation.
- `deploy:publish` queues Registry metadata work. Deployment success alone does not prove a read-only target. Retain the message under the paused consumer and process it only at step 9.
- Login, identity initialization, counters, lease claims, and recovery can write. Use only confirmed read-only acceptance paths. Any committed business write or non-discardable business side effect crosses the rollback boundary, even if it came from a probe or background task.
- Changing a binding does not constitute migration of active Workflows. Step 3 must establish that old instances have ended or been safely resolved; old and new instances cannot write different databases.
- Keep R2, Registry, and Redis intact, preserve historical signatures, and never invoke `db:rebaseline:*` for this transfer.

### D2. Failure and rollback

| Failure point | Response |
| --- | --- |
| Before write freeze | Keep Neon Production active; fix prerequisites and reschedule |
| Source frozen, before target business writes | Stop candidate access; restore old binding/administrative configuration; prove candidate writers are stopped before reopening Neon writes/background processing |
| Target has accepted business writes or side effects | Stop writes again and preserve new data; prefer repairing the new target. If returning to Neon is required, use the rehearsed reverse-restore procedure into an isolated production target, reconcile R2/Registry/Queue/Workflow state, verify, then switch |
| After the observation period | Use the new Production backup/PITR recovery procedure; the old Neon copy is no longer current authority |

After writes reopen, rollback cannot consist only of changing a connection string or dropping new drafts, permission changes, publication records, or cleanup state. Never use the existing Neon Preview as a reverse-restore target. Before enabling the old database, prove that all new-database business writers are stopped.

### D3. Observation and retirement

Keep old Neon Production unavailable to business writers. A suggested retention period is 7–14 days; fix the actual period in C5. Before retirement, verify restoration from new backups, healthy monitoring, and migration of every production client/CLI. Remove remaining business use of old credentials. Deletion requires separate authorization and exact resource identity; Neon Preview is retained independently.

## 7. Verification commands and gates

Migration, preflight, and catalog tools now share standard PostgreSQL transport. Supabase commands still require explicit candidate configuration and the appropriate role provisioning. The commands below describe verification gates; section 8 records which checks actually ran.

After focused tests, run the local gates needed for shared runtime/build changes:

```sh
pnpm --filter @daoyuan/workshop db:check
pnpm --filter @daoyuan/workshop db:verify-current-lineage:pg17
pnpm check
pnpm build:cloudflare
```

For planned changes to preserved Vercel/Node provider paths, explicitly verify `pnpm build:vercel` as well. Otherwise follow the repository's `DAOYUAN_VERIFY_VERCEL` verification policy. Route wiring, barrels, runtime composition, or public-entry policy changes also require `pnpm validate:module-boundaries` and focused graph checks. Reuse applicable browser suites only with isolated rehearsal resources; never point mutating fixtures at Production.

The focused native-session suite supplements the existing pinned-Docker lineage check. Set `WORKSHOP_POSTGRES_TEST_URL` to a dedicated disposable PG17 server at `127.0.0.1` with a superuser administrator capable of creating databases and roles. The supplied administrator name/password is respected, and fixture roles receive random temporary passwords. Fixed deployment role names must not already exist on this disposable instance. Then run:

```sh
pnpm --filter @daoyuan/workshop exec vitest run tooling/database/postgres-tools.integration.test.ts
```

It creates and removes its own databases and roles, applies the unchanged lineage, and executes the provisioning SQL and actual permission/transaction/lock checks. It does not read application connection files. Without that explicit test URL, these three tests are skipped by the ordinary unit suite. It is not an actual Supabase or Hyperdrive rehearsal.

| Existing entrypoint | Purpose and prerequisite |
| --- | --- |
| `pnpm --filter @daoyuan/workshop db:preflight:preview` | Read-only Preview identity/state check using the existing Neon configuration |
| `pnpm --filter @daoyuan/workshop db:preflight:production` | Read-only check using explicitly injected current production-target configuration |
| `pnpm --filter @daoyuan/workshop db:verify-remote:preview` | Verify journal/catalog/permissions against Preview's matching release |
| `pnpm --filter @daoyuan/workshop db:verify-remote:production` | Verify the restore target against the frozen production release; pin configuration first |
| `pnpm --filter @daoyuan/workshop db:migrate:preview` | Remote write; only execute in an authorized Preview migration/rehearsal |
| `pnpm --filter @daoyuan/workshop db:migrate:production` | Remote write; restored history should already be complete, with no unrelated migration added |
| `pnpm workshop:deploy:prepare:cloudflare:production` | Prepare the frozen production artifact/configuration through existing orchestration |
| `pnpm workshop:deploy:check:cloudflare:production` | Check deployment preparation; does not replace database or real-runtime acceptance |
| `pnpm workshop:deploy:publish:cloudflare:production` | External deployment; include D1 write controls and Registry hook handling |

Preview and active Production maintenance use their local database files. Supabase candidate operations require explicit file selection; neither missing configuration nor an unselected candidate triggers provider environment retrieval. Wait for final exits/totals, record uncovered checks, and do not treat truncated logs or one HTTP 200 as completion.

## 8. Progress and completion evidence

- [x] Confirm PG17, planned write outage, managed Alibaba Cloud RDS Supabase Production, and retained Neon Preview.
- [x] Record planning-time database observations, code entrypoints, and the four implementation phases.
- [x] A: standard PG tooling, candidate administration, deployment grants, and Flagship access refinements pass local verification; the Docker-specific limitation is recorded below.
- [x] B provisioning/connectivity: record actual managed settings, provision candidate roles/schema and independent Flagship, and verify direct/Hyperdrive sessions without changing live database bindings.
- [ ] B acceptance: managed PG17, networking, candidate Hyperdrive, independent Production Flagship, permissions, backup/recovery and monitoring pass B1-B7.
- [x] C local preparation: PG17.11 clients, isolated local operator inputs, a local lineage copy and prerequisite/blocker record are ready; no database operation or remote provisioning occurred.
- [x] C1 read-only inventory and local decisions: actual Production provenance and matching 15-entry journal recorded; database-rehearsal source/tool versions and the candidate's Workshop reservation/cleanup policy fixed. Operational exclusivity, a compatible phase A application artifact, the exact restore/cleanup list and release hold remain open.
- [ ] C: isolated restore, application flow, write-freeze/rollback rehearsal pass; C5 operating record is complete.
- [ ] D: authorized production cutover succeeds; only the new database accepts production writes; Preview remains on its original Neon database.
- [ ] Observation completes; architecture documents describe the verified deployed state; any old-production retirement is recorded separately.

Phase A and its scope refinement were verified on 2026-10-16 in the local working tree based on `c7279000eaa3`:

| Check | Result |
| --- | --- |
| `pnpm --filter @daoyuan/workshop db:check` | Passed; 16 migration entries remain valid, with no shipped SQL or metadata changes |
| `pnpm check` | Passed; 43/43 check tasks and 36/36 test tasks. Workshop: 5,628 unit tests, 53 Cloudflare tests, and 9 Workflow tests passed. Three opt-in native tests are skipped by this ordinary run |
| Final error presentation checks | 35 focused authoring/shell HTTP tests passed after mapping admission denial to temporary-unavailable copy; ordinary permission errors and uncertain mutation outcomes remain distinct |
| Native PostgreSQL 17.10 | All 3 native tests passed under SCRAM authentication with administrator `phase_a_admin`; the permission test also passed alone. Both fixtures apply the unchanged lineage, repeat as a no-op, and prove real-session rollback/lock exclusion. All test databases/roles and the temporary server were removed |
| Deployment SQL behavior | Runtime inserts, updates, and reads migrated profiles through their existing types/functions/constraints/triggers. Table creation/alteration, journal mutation, platform-table reads, and API-role business reads fail |
| Flagship/route checks | The second audit traced 148 page/layout/route entries, including 89 with PostgreSQL dependency paths, and closed the separate generated Vercel Workflow HTTP callback gap. Production callback rejection is JSON 503 without consuming the body. One Cloudflare-provider integration scenario proves DAOYUAN_ENVIRONMENT selection, handler rejection/delegation, and unchanged Preview behavior. Existing deployment isolation/artifact checks pass |
| Gate UI/browser | 11 focused gate UI tests passed in the second audit. Fresh Cloudflare artifact: 12 desktop/mobile en/zh gate renders and 4 actual unauthenticated rewrites passed, with 401, original URL/query recovery, no overflow/page errors, and no business-shell requests. The second audit also verified 4 mobile Preview cases (en/zh, standalone/embed): the account-switch action is enabled after existing consent, retry preserves returnTo, and there is no overflow, page error, or business request. Real Discord OAuth and remote Flagship were not exercised. Local browser fixtures had no DB binding and blocked server outbound access |
| Builds | Root Cloudflare and Vercel builds passed again after the second audit (5/5 tasks each) |
| Configuration/hygiene | Preview Wrangler environment and daily command, both Hyperdrive bindings, and existing Cron configuration remain unchanged. Module boundaries, focused lint, document links, and `git diff --check` passed. No dependency, lockfile, or business migration changes |

The pinned-Docker `db:verify-current-lineage:pg17` check could not complete because the local registry/proxy failed to fetch its image. The native PG17 suite provided real-server lineage and behavior evidence; this does not claim that the Docker-specific gate passed. Retain that reproducibility check for an environment with the pinned image available.

Follow-up simplification removes the CLI/Cron pause feature, merges command rejection and catalog-manifest processing, and fixes native fixture initialization/authentication. The existing Flagship policy now owns user admission and maintenance presentation. The second audit also restores Preview denied-account switching without changing Production maintenance presentation. The independent Production Flagship app is now provisioned in B; phase A itself did not create resources or change live bindings. Actual managed target and candidate Hyperdrive acceptance is recorded separately in B0–B7.

Phase A local work performed no remote provisioning, database writes, deployment, or production cutover. Phase B subsequently provisioned the candidate permissions and dedicated Flagship and verified direct TLS/Hyperdrive sessions, as recorded above. Actual business-role/API behavior, complete business flows, backup/restore, and freeze/rollback remain B/C acceptance work. The native fixture is disposable local test data, not a production-data rehearsal. Attach commit/configuration fingerprints, timestamps, and verification/evidence locations as later phases finish. Never commit secrets or production data archives.

Future Supabase Auth adoption can use the Supabase SDK for authentication while business data access continues through Drizzle/pg. These choices are independent. Separately design Discord identity, publisherId, sessions, RBAC, and existing-user migration. Preview business data may remain on Neon, but test Auth must be isolated from production identities. This phase adds neither `auth.users` foreign keys nor business RLS tied to Supabase JWTs.
