# Workshop Production PostgreSQL Migration to Alibaba Cloud RDS

> **Historical plan:** The target and migration counts below describe the
> 2026-10-16 preparation, not current Production. The 2026-10-31
> [release runbook](https://github.com/1zumIQ/abyss-of-the-dao/issues/393)
> records RDS as the Production maintenance target; the
> [release acceptance](https://github.com/1zumIQ/abyss-of-the-dao/issues/391#issuecomment-6542402218)
> reports five migrations pending at its checked commit, and the repository now
> contains later migrations beyond the historical 16-entry plan. The
> [2026-10-22 cutover record](#2026-10-22-production-cutover-record) below owns
> the authorized transfer and cutover evidence; verify the current target and
> journal through the authorized release procedure before using any commands below.

Status: Production data was transferred and verified on 2026-10-22. The stable Production Hyperdrive targets the existing plain RDS PostgreSQL 17 instance; native Hyperdrive, production HTTP, and Queue checks passed, and Flagship, Cron, and Queue processing were restored. Preview and local development retain Neon. All 16 migrations and business history were preserved. Native backup-failure coverage and native recovery acceptance remain open; the historical provisioning and cleanup evidence below is retained.
Created: 2026-10-16. Last updated: 2026-11-01.

The accepted approach uses PostgreSQL 17 and a planned, short write outage, prioritizing simplicity and reliability. Move Production PostgreSQL from Neon to the existing Alibaba Cloud RDS PostgreSQL instance, verified as PostgreSQL 17.11 with database `supabase_db`. Keep the existing Neon Preview database for Preview and local development. Supabase services are no longer part of the target; do not rebuild or self-host them for this migration. Retain the database name and this document's existing path to avoid unnecessary configuration and link changes.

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

This diagram describes the completed target state. Production continues to use Neon until cutover. The RDS rehearsal target is separate from the existing Preview environment; it neither replaces Preview nor imports production data into it.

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

This 15-entry snapshot is historical. After the normal Production release completes migration 16 on Neon, record its actual commit/artifact and reconcile all journal hashes/timestamps with that release. Use the same baseline for rehearsal and recheck it before cutover; a later application/schema change requires updating the baseline. Preview retains its independent release progress.

Original entrypoint inventory used to scope phase A (the operating contract below records the implemented behavior):

| Owner | Current behavior and migration impact |
| --- | --- |
| [Cloudflare database](../../apps/workshop/src/platform/providers/cloudflare/database.ts) | Already uses invocation-scoped `pg.Client + Drizzle`; retain lifecycle and change only the selected production binding |
| [Migration runner](../../apps/workshop/tooling/database/run-migrations.ts), [remote preflight](../../apps/workshop/tooling/database/remote-preflight.ts), [catalog verifier](../../apps/workshop/tooling/database/remote-catalog-verifier.ts) | Use Neon WebSocket pools; preflight/catalog CLI also require Neon project variables |
| [Migration plumbing](../../packages/database/tooling/workshop/migration-plumbing.ts), [safe runner](../../packages/database/tooling/workshop/safe-migration-runner.ts) | Require PG17, `public`, expected database identity, migration privileges, transactions, and a session advisory lock |
| [Database catalog](../../packages/database/tooling/workshop/database-catalog.ts) | Separates structural comparison from owner/ACL normalization; default-privilege queries can also encounter Supabase platform roles |
| [Node database configuration](../../apps/workshop/tooling/database/node-database.ts) | Preview requires a Neon `-pooler.` hostname; Production accepts the selected direct PostgreSQL URL. Node administration selects this tooling leaf with `--conditions=workshop-node` instead of a Worker binding |
| [Environment runner](../../apps/workshop/tooling/environment/run-workshop-command.ts) | `env:run:*` reads a local database maintenance file for the selected target; no provider CLI or remote environment fallback |
| [Worker](../../apps/workshop/src/app/cloudflare-worker.ts) | HTTP is only one writer; scheduled handlers, Queues, and validation/publication Workflows also write |
| [Deployment provider](../../apps/workshop/tooling/deployment/providers/cloudflare.ts), [Registry hook](../../apps/workshop/tooling/deployment/registry-metadata-hook.ts) | An active deploy queues `card_manifest_reconciliation`; this must remain controlled during cutover |

## 3. Phase A: code changes

Keep the existing business database layer and Preview operations. Replace only the Neon-specific transport used by migration/preflight tools, and add explicit configuration for a Production candidate. Role provisioning belongs to one deployment SQL file and real behavior tests. One-time drain, queue pause, export, restore, and rollback remain operator procedures; the existing Flagship access policy is the only user admission switch. No new runtime, Cron, or CLI pause control is introduced.

### A1. Standard PostgreSQL tooling

- Replace Neon transport in migration, preflight, and catalog tools with standard `pg`, reusing their existing session/query ports. Keep one business database implementation; do not add provider-specific repositories or a new runtime database abstraction.
- Adapt the existing [pool lifecycle helper](../../packages/database/tooling/workshop/postgres-pool-session.ts). Preserve bounded timeouts, connection cleanup, the original operation error, and cleanup failures without exposing DSNs or passwords.
- Preserve PG17 checks, migration hash/journal reconciliation, per-migration transactions, mutual exclusion, and rollback. Migration tools and candidate administration use direct endpoints, not Hyperdrive or transaction pooling. Existing Preview administrator operations retain their pooled Neon connection.
- Historical `rebaseline*` tools are not the transfer mechanism. Keep their existing restricted purpose and prevent their use against the RDS candidate. Retain Neon dependencies while legitimate consumers remain rather than expanding scope to remove them.

Acceptance: the same tools operate against both PG17 targets; real-session advisory locking, transaction rollback, and repeated migration no-op behavior preserve their existing contracts.

### A2. Explicit targets and environment isolation

| Configuration | Meaning after cutover |
| --- | --- |
| Preview `WORKSHOP_DATABASE` | Existing independent Neon Preview Hyperdrive |
| Production `WORKSHOP_DATABASE` | Existing independent RDS candidate Hyperdrive |
| `STORAGE_PREVIEW_DATABASE_URL` | Existing Neon Preview connection for development and applicable Node tooling |
| `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED` | Neon Preview direct administrative connection |
| `STORAGE_PROD_DATABASE_URL` | Production connection for Node consumers that use this variable; accept standard PostgreSQL URLs |
| `STORAGE_PROD_DATABASE_URL_UNPOOLED` | RDS direct migration and verification connection |

Workers continue to receive only the Hyperdrive binding. Database secrets must not enter Worker vars, browser code, or artifacts. Local database maintenance uses `.env.database.preview` or `.env.database.production` as specified in A4. Local application configuration retains its runtime URL; Cloudflare deployment configuration and the explicitly selected Production candidate remain separate. Public command names and explicit environment selection remain stable.

Current Neon targets retain their existing URL configuration and identity/journal checks. A Production candidate additionally pins endpoint, database, and migration role independently of the URL, with TLS identity verification. Reuse the existing migration identity query for the observed PG17/schema/primary/role checks; do not add a second session-identity implementation. A Neon project label is optional diagnostic metadata, not target proof. The selected managed target database is `supabase_db`; do not infer `postgres` from the administrator role name or retain the source database name `neondb`.

If evidence JSON changes, first identify its producers, storage, and consumers. Apply [schema evolution](./schema-evolution.md) to determine versioning and historical-reader requirements; do not reuse a shipped schema version for new semantics.

Acceptance: missing configuration or a mismatched environment/database/role fails closed, with no cross-environment fallback.

### A3. Provision roles and verify actual behavior

The [supabase-role-grants.sql](../../apps/workshop/tooling/database/supabase-role-grants.sql) recipe records the original migration-owner/runtime-role separation, owned `drizzle` schema, and scoped default grants. It assumes the original Supabase API roles exist. The current target already has the required Workshop accounts and grants; inspect them and prepare only a necessary delta. Do not replay this fresh-target recipe after cleanup or assume that managed `postgres` is an unrestricted superuser. Passwords are assigned separately through secure operator input. The SQL is deployment configuration, not a shipped Drizzle migration, and is never run automatically.

The SQL gives the runtime role the business DML, sequence, function, and type privileges it needs, without ownership, schema creation, or journal mutation. New owner-created objects grant no access to `PUBLIC` or any retained Supabase API roles. Keep legacy platform cleanup separate from business restoration and preserve the current retained-object baseline in B11. Use `--no-owner --no-privileges --role=workshop_owner` during the reviewed restore so the target defaults apply.

Reuse existing catalog/journal verification for structure, constraints, indexes, triggers, and expected business ownership. Candidate default ACLs are excluded from structural parity because they belong to target provisioning; the report explicitly requires deployment role tests instead of claiming a complete permission audit. Existing Neon ownership checks remain intact.

Acceptance requires real behavior: the runtime role can insert/read business data, cannot create or alter business tables or mutate the migration journal, and any retained anonymous/API roles cannot read business data. Run these checks against the actual candidate during rehearsal as well as the disposable local PG17 fixture. Record retired service logins as `NOLOGIN` and verify absent API exposure instead of recreating Supabase to test it; any surviving Data API still requires a real access-denial test. Preserve B11's retained service-role isolation before cutover. A general-purpose privilege-policy engine is outside this phase.

Keep shipped SQL, migration metadata, and frozen references immutable. Any unavoidable business-contract change still needs an independent append-only migration and scope review.

### A4. Database maintenance environments

`daoyuan db … --target <target>` and the remaining `env:run:preview|production` package scripts read one local PostgreSQL environment per target. They never invoke `vercel env run`, retrieve remote environment variables, or fall back to another source when a file is missing or invalid.

| Operation | Configuration source | Target before cutover |
| --- | --- | --- |
| Preview maintenance | `.env.database.preview` by default | Existing Neon Preview |
| Production maintenance | `.env.database.production` by default | Existing Neon Production |
| Production candidate maintenance | Explicit `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` selection of `.env.database.production.candidate` | Managed RDS candidate |

Each maintenance file contains one `STORAGE_PREVIEW_DATABASE_URL_UNPOOLED` or `STORAGE_PROD_DATABASE_URL_UNPOOLED`. Preview Node tools receive a pooled URL derived from that same Neon endpoint, with credentials, database, and TLS options preserved. Production administration uses the selected direct URL. A non-Neon Production target additionally requires `STORAGE_PROD_DATABASE_TARGET` with `host`, `port`, `database`, and `role`; its connection enforces TLS identity verification. The existing SQL identity check runs before administrator commands. Only operating-system process settings and explicitly selected operation inputs reach the child; parent database/provider credentials are discarded.

`daoyuan db preflight|verify-remote|migrate|bootstrap-admin|grant-role` cover preflight, catalog verification, migration and administrator operations; `env:run:*` remains only for historical Neon rebaseline and legacy Registry history adoption. Rebaseline retains its existing destructive-operation gates, uses the local maintenance file's Neon project metadata, and reads Cloudflare/R2 configuration through its existing target-specific loader. Rebaseline and legacy Registry adoption reject a Production candidate.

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
pnpm -s daoyuan db preflight --target preview
pnpm -s daoyuan db preflight --target production
DAOYUAN_WORKSHOP_DATABASE_ENV_FILE=/secure/path/production-candidate.env pnpm -s daoyuan db preflight --target production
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

## 4. Phase B: managed RDS PostgreSQL preparation and acceptance

The operator originally provisioned **Alibaba Cloud RDS Supabase**, then removed its application project and chose to continue with the surviving RDS PostgreSQL instance. The [project-deletion API](https://help.aliyun.com/en/rds/apsaradb-rds-for-mysql/api-rdsai-2025-05-07-deleteappinstance-mysql) distinguishes application deletion from database deletion; the live observations in B8 establish which resources remain here. Keep the existing instance, database, accounts, certificates and Hyperdrive. Supabase project creation, Docker hosting and platform initialization are not migration prerequisites.

Existing Wiki/Discord authentication remains authoritative. No Supabase anon key, service-role key, Auth SDK or Data API is required by the application. Retired Supabase credentials are not PostgreSQL or Hyperdrive credentials; do not remove Workshop database users or certificates when inventorying the platform leftovers.

### B0. Historical remote acceptance record, 2026-10-16

The operator authorized phase B resource provisioning. The following facts were read back through authenticated Alibaba/Cloudflare control planes and bounded PostgreSQL sessions before Supabase removal. They record candidate role/schema preparation, dedicated Flagship/build configuration, and alert resources. B8 supersedes the project/service state and identifies current gaps; do not interpret this historical record as proof that deleted services or alert coverage remain available.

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
| **B1 — Managed instance** | Original configuration above; B8 confirms the surviving RDS instance after application-project deletion | Basic edition has no standby failover. Owner must set recovery objectives for this availability model; do not infer an HA guarantee or silently purchase an upgrade |
| **B2 — Compatibility / ownership** | At inspection, source and target PG17.11/UTF8; 15 source migrations match the checked-in plan prefix. Candidate roles/default grants inspected and corrected | Complete `20261015081248_expand_discord_account_id` through the normal Neon Production release, then record its 16-entry journal for C. Restore/parity remains unverified |
| **B3 — Network / Hyperdrive** | Direct/Hyperdrive connectivity passes; scoped HBA repair closes the Workshop-role authentication gap, with 11 fresh-connection checks passing | Post-HBA Hyperdrive pool-restart verification also passed; representative load and failure recovery remain C evidence |
| **B4 — Permissions / exposure** | Restricted Workshop roles, creator-specific defaults and isolated `drizzle` schema pass catalog checks; B9 disabled seven retired service logins; B11 removes six unused roles and preserves the disabled provider-dependent roles | Target has no business tables/journal yet. Actual DML success and DDL/journal denial remain C tests. Retained API roles must be denied business access; do not re-enable retired service logins |
| **B5 — Production Flagship** | Independent app/flag created, on/off and empty/user contexts tested, native binding missing-key fallback tested, local/build input populated; Preview untouched | Deploy only in an authorized later step. Opening the new app and changing active bindings are separate operations |
| **B6 — Recovery** | Snapshot and PITR settings read back; a completed full snapshot and a concrete restore time range are available | Operator **deferred** the quoted isolated restore on 2026-10-16. No instance/order was created. RPO/RTO and a timed restore remain unaccepted |
| **B7 — Operations** | Original notification/real-error acceptance is recorded below; B8 confirms retained rules, target selection and continuing log ingestion. B9 retires the obsolete analytics job | Native snapshot/log-backup failure coverage remains blocked. Database error-log monitoring does not cover backup-service failures |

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

At the original inspection, managed Supabase REST/GraphQL services were enabled and Studio listed zero business tables; this was not a passing HTTP data-isolation test. The project has since been removed. Use B8's current service inventory and A3's retained-role/exposure checks; restoring Supabase is not required for C.

### Flagship provisioning and deployment input

The new flag has `variations={on:true, off:false}`, `default_variation=off`, and one unconditional rule (`priority=1`, `conditions=[]`, `serve_variation=on`). It has no user targeting or rollout. Flagship serves the default even when disabled: an empty rule set with default `on` would **not** close access. The unconditional rule makes enabled mean open to all contexts and disabled mean closed to all contexts. See [Flagship management semantics](https://developers.cloudflare.com/flagship/reference/wrangler-commands/).

Remote API evaluation returned false/DISABLED while closed and true/TARGETING_MATCH while open, both with `{}` and a synthetic user context. The flag was then closed again. Native Worker binding evaluation returned false for both contexts; an absent key returned false with `FLAG_NOT_FOUND`, which the existing application adapter treats as unavailable. The existing focused provider/access/deployment suite passed 34 tests.

The actual ID is saved in ignored `.env.cloudflare.production` and in the existing Production Workers Builds trigger `928c1263-35f8-4a84-974e-619280249c58` as `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID`. That trigger targets only `main-cf`; its commands and other inputs were preserved, and no build was triggered. The next authorized deployment using this phase A code will bind the new app and deny database-dependent HTTP access while its flag stays closed. Plan that deployment/opening sequence explicitly; adding the build variable alone did not change the live Worker.

At inspection, both live Workers still bound the previous app `8e5d3f69-8436-4373-8fe5-d87c714ee576`. Its flag/rules and Preview build configuration were not modified. Verify Production's independent binding during the normal release; do not close the shared app as the Production maintenance mechanism.

### Deferred recovery and operations

At inspection, the completed full snapshot ran 2026-10-16 09:30:39–09:32:40 and the available PITR range was 09:32:40–13:05:14 in console-local UTC-7. These are time-specific observations, not future recovery promises. An isolated same-specification RDS restore was quoted at CNY 0.91/hour (CNY 21.84 for 24 hours, excluding additional usage-dependent services). The operator chose not to create it yet; recheck the quote and recoverable range before an authorized restore. No restore duration/RPO/RTO is claimed. This deferred native recovery exercise is separate from C's logical migration rehearsal.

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

The native backup-alert gap and deferred native recovery exercise stay open; they do not prevent C's logical migration rehearsal. Target permissions, data isolation and migration recovery checks remain required. B9–B11 address the obsolete job, retired service access and reviewed platform leftovers; include outstanding backup/recovery risks in D1. Further legacy-object cleanup is not a prerequisite for C.

### B8. Supabase removal: impact and retained objects, 2026-10-17

This is the pre-cleanup inventory. B9–B11 record the later authorized actions; do not repeat completed retirement work from this table.

The operator selected pure PostgreSQL and requested a read-only impact/cleanup inventory. No objects, users, jobs, credentials or resources were changed. Evidence was collected on 2026-10-17 around 12:54–13:05 America/Los_Angeles (UTC-7), using authenticated provider reads and bounded read-only PostgreSQL transactions. Raw catalog/count evidence stays under ignored `scratch/workshop-postgres-rehearsal/2026-10-17/post-supabase-removal/`; no passwords, keys or user-row contents were collected. This inventory is not permission to execute the cleanup candidates below.

| Surface | Current evidence and impact |
| --- | --- |
| Supabase application | Hong Kong's RDS AI Application Platform list contains zero projects. The former Auth health endpoint resets the connection. No PostgREST/Kong/Storage/Realtime client sessions were observed; this is a session sample, not proof against all external clients. The former project is not a migration dependency |
| RDS / direct connection | The same `pgm-j6c52vtm8j1pm48n` remains Running, Basic 2 CPU / 4 GiB / 100 GB, kernel `rds_postgres_1700_20260915`. Fresh owner/runtime/bootstrap sessions reach `supabase_db`, PG17.11 primary, with verified TLS1.3. Dedicated Workshop role attributes/default grants and `drizzle` isolation remain intact |
| Candidate Hyperdrive | `a83f13d5e8c142d69c6897c914bbc506` still targets the same direct PG host/database and `workshop_runtime`; cache off, limit 32, `verify-full`, unchanged CA/client certificate IDs. Client certificate expires 2027-10-16 UTC. Configuration was last modified on 2026-10-16. This readback does not rerun a Worker-to-Hyperdrive probe or restart its pool |
| Live environments | Production still binds Neon `730ee51c44634c32842d9e398dd52d5b`; Preview still binds Neon `6b1b4100c5ed44729f85372639074d42`. Both still bind the legacy Flagship app. The normal release/independent Production binding in C1 remains pending; no Neon SQL session was opened in this inspection |
| Native backups | Daily full snapshots and log backups remain enabled, each with 7-day retention. Latest listed full snapshot completed 2026-10-17 06:24:32–06:27:08 PDT; listed WAL archives extend through 12:29:39 PDT. Cross-region backup and retain-after-instance-release remain off. These records are not a timed restore or a new PITR acceptance |
| Metric / event / certificate alerts | All six exact-instance metric rules remain Normal with their recorded thresholds and contact group. The RDS subscription remains enabled for the same four events and exact instance, routing to the same group. Cloudflare certificate-expiry policy remains enabled with one email recipient. No test message or fault was generated |
| PostgreSQL log alerts | Collection policy `policy-3990a823ab274bb5b632561711ffd3dc` still selects the same RDS by `workshop-log-alerts`; entity preview returns exactly one instance. The RDS tag is present in the collapsed tag list. `slow_error_log` contains fresh records through 13:02 PDT. Alert `alert-1792188744-160992` remains enabled at one-minute intervals and recent evaluations succeed; mailbox delivery was not retested |
| Backup-failure coverage / recovery | The original native backup-failure alert gap remains open. No new monitor, DBS plan, recovery instance or restore test was created. Native recovery rehearsal remains deferred |

**Protect users and business access.** `supabase_db.public` and `drizzle` currently contain no business relations or migration journal. Existing application identities use the shipped Workshop/Wiki model, including `workshop_publisher_profiles`, rather than Supabase `auth.users`; retain every Workshop object if any appears before cleanup. Supabase Auth's users, identities, sessions and other non-migration tables all have zero rows in this snapshot. However, `oneconsole.users` has **one row**, and Kong has three consumers plus stored gateway credentials. Their purpose was not established by reading personal or credential values, so they are **not approved for deletion**. PostgreSQL login roles are distinct from application-user rows.

| Object group | Disposition and necessary boundary |
| --- | --- |
| RDS instance, `supabase_db`, `public`, `drizzle`, all `workshop_*` objects and roles | **Keep.** They are the migration target, business namespace/history and application access. Preserve Workshop default grants, TLS/HBA, certificates, Hyperdrive, Flagship, backups and monitoring |
| `postgres`, `rdsadmin`, template databases; `postgres`, `aurora`, `alicloud_rds_admin`, `pg_*` and existing DMS operator roles | **Keep.** These provide administration or managed PostgreSQL functions; a Supabase association is not evidence that they are disposable |
| `cron.job` ID 1, `minutely:update_analytics_users_id1` | **First retirement candidate.** It runs every minute against `_supabase` as `postgres`; the command fingerprint still matches B0/C1. All 1,643 retained runs at 12:55 PDT failed, most recently because `_analytics.users` does not exist. Failures already began on 2026-10-16, so they cannot all be attributed to project deletion. Retire this exact job separately before considering its target database; do not remove unrelated jobs or the entire `cron` schema |
| `auth`, `storage`, `realtime`, `_realtime`, `supabase_functions` | **Feature-retirement candidates.** Auth business/user tables, Storage buckets/objects/uploads, Realtime messages/subscriptions and function hooks are empty. Migration records and Realtime tenant configuration remain. Verify the application services are retired and preserve any newly found user/data rows before preparing exact object removal |
| `_supabase` database | **Conditional retirement candidate.** `_analytics`, `_supavisor` and `public` have no ordinary/partitioned tables. The still-active analytics job references this database. Review its complete object/connection inventory after retiring that dependency; never confuse it with the required `supabase_db` |
| Legacy service login roles | **Retirement or isolation required before cutover.** `supabase_admin` still inherits `pg_rds_superuser`; `authenticator` inherits `supabase_admin`, and `supabase_storage_admin` inherits `authenticator`. Other `supabase_*` logins and `pgbouncer` also remain. Project deletion did not revoke these SQL identities. Inspect memberships, owned objects, grants/defaults and consumers before disabling/removing them; preserve Workshop, bootstrap and DMS accounts |
| `anon`, `authenticated`, `service_role`, `dashboard_user` | **Conditional role-cleanup candidates.** They still occur in grants/default privileges and event-helper bodies. They are not Workshop user records. Remove only after their feature objects/dependencies are retired; retain the business-access denial checks for any roles left behind |
| PostgREST/GraphQL helper event triggers and functions | **Feature-retirement candidates.** Eight enabled event triggers remain. Six standalone helpers live in `extensions`; two triggers belong to `pg_graphql`. Review helper bodies as well as catalog dependencies, since role/schema names in function strings are not fully represented by dependency rows |
| `pg_graphql`, `pg_net`, `pgjwt`, `supabase_vault` | **Conditional extension candidates.** Remove only with their identified feature consumers and extension-managed objects. `pg_net` and `pg_cron` are preloaded; deleting an extension is not proof that its background worker/configuration disappeared. Do not bundle parameter changes or a restart into schema cleanup |
| `extensions`, `plpgsql`, `pg_stat_statements` | **Keep.** `extensions` also holds the required monitoring extension and shared helpers. Never drop the whole schema. Leave `pgcrypto` and `uuid-ossp` until their exact remaining consumers are checked |
| `oneconsole`, `kong`, `pgbouncer`; `mem0`, `mem0_graph`, `ag_catalog`, `vector` | **Hold for scoped review.** Console/gateway user/configuration data remain. AI-memory and graph data are empty, but they are distinct features and have dependencies: `mem0` uses `public.vector`, and `mem0_graph` uses `ag_catalog`. The 125 existing public functions belong to `vector`, not Workshop. No blanket schema or `DROP OWNED` cleanup is justified |

For a later cleanup, first agree the exact object list and preserve any nonempty user/configuration data; then retire the obsolete job and service access, remove reviewed feature objects in dependency order, and consider unused roles/extensions last. Protect the keep-list throughout. Do not use broad schema drops, whole-database cleanup or unreviewed `CASCADE`. Recheck Workshop connection/permissions, required extensions and operational signals afterward. No persistent audit framework or cleanup automation is added.

Remaining work is limited to a separately authorized retirement/isolation of obsolete jobs and privileged service access, decisions on the nonempty/ambiguous platform records, C1's normal release/baseline, and the existing migration rehearsal. No currently observed RDS connection, Hyperdrive configuration, backup or log-ingestion failure requires recreating Supabase. Native backup-failure coverage, Basic-edition recovery objectives and the deferred native recovery test remain unresolved.

### B9. Scoped cleanup completed, 2026-10-17

After the operator authorized committing the plan and cleaning the database, the plan was committed locally as `f887e01b0`. Fresh target/data/dependency checks and an independent execution review narrowed cleanup to the objects below. PG17 custom-format archives of `supabase_db` and `_supabase` were saved privately with mode `0600`; checksums and archive table-of-contents listings passed verification. This is a logical safety copy, not a completed native recovery rehearsal.

Cleanup ran at 13:38:16–13:38:21 PDT (20:38:16–20:38:21 UTC). The exact analytics job was retired through `cron.unschedule(1)` in a short transaction. A second transaction disabled the legacy event triggers, applied the explicit object list with `RESTRICT`, compared protected data/definitions, and committed. No `CASCADE`, `DROP OWNED`, database drop, session termination, role deletion, instance restart or business migration was used.

| Scope | Completed result |
| --- | --- |
| Obsolete job | Job 1 removed after matching its name, database, role, schedule and command fingerprint. `cron.job` is now empty; cleanup did not delete run-history rows |
| Feature objects | Removed 45 tables, 34 feature functions and 15 explicit types from `auth`, `storage`, `realtime`, `_realtime` and `supabase_functions`, then removed the empty schemas. Non-migration Auth/Storage/message data remained empty before deletion; archived Realtime tenant configuration and platform migration records were retired with the deleted application |
| API integration | Removed six standalone event triggers and their six `extensions` helpers; removed `pg_graphql` and `pgjwt` with their extension-owned objects, including the other two event triggers. Removed the empty `supabase_realtime` publication and the empty `graphql` / `graphql_public` schemas |
| Service access | Set only `authenticator`, `supabase_admin`, `supabase_auth_admin`, `supabase_functions_admin`, `supabase_read_only_user`, `supabase_replication_admin` and `supabase_storage_admin` to `NOLOGIN`. Other role attributes, memberships and retained-object ownership were preserved |
| Protected state | All 54 protected tables retained identical row counts/content digests. Protected schema owners/ACLs, relation identities/owners/ACLs, function definitions, other roles and Workshop default grants matched before commit. Fresh sessions reconfirmed data digests, including `oneconsole.users=1`, unchanged role memberships and successful owner/runtime TLS1.3 access |
| Environment isolation | Cloudflare readback at 13:39 PDT confirms both live Workers still bind their separate Neon Hyperdrives. Candidate origin, role, cache setting and certificate IDs remain unchanged. No remaining inspection sessions were observed |

At B9, `_supabase`, `oneconsole`, Kong, `pgbouncer`, Vault and AI-memory/graph/vector objects were retained pending further dependency review. B10 subsequently resolves the first five groups. Legacy roles remain as non-login ownership/grant records where applicable. B9 preserved `public`, `drizzle`, Workshop/operator/RDS accounts and all extensions except `pg_graphql`/`pgjwt`. Preload parameters, provider backup/alert configuration and certificates were not changed; no restore or new alert-delivery test was performed.

The exact manifest, SQL, backup receipts and committed/fresh-session verification remain ignored under `scratch/workshop-postgres-rehearsal/2026-10-17/pure-postgres-cleanup/`. Further deletion is optional and requires a separately reviewed exact scope. Continue with C1's release/baseline and the migration rehearsal; Preview stays on Neon, native backup-failure coverage remains open, and native recovery rehearsal remains deferred.

### B10. Remaining platform objects retired, 2026-10-17

The operator authorized investigating and removing `_supabase`, `oneconsole`, Kong, `pgbouncer` and Vault where no Workshop or necessary-account dependency remained. Repository consumers, fresh metadata/content classification, cross-database role dependencies and provider configuration were checked before deletion. New private PG17 custom-format archives, including database creation metadata, passed SHA-256 and TOC checks and remain mode `0600` under ignored `scratch/workshop-postgres-rehearsal/2026-10-17/residual-platform-cleanup/`. These archives have not been restored; checksum and TOC checks do not establish restore or PITR readiness.

| Object | Evidence and completed action |
| --- | --- |
| `oneconsole` | The sole default-name account matches Kong's Dashboard basic-auth identity; its only audit entry is a platform login, and its eight module entries describe the Supabase/Agent console. It is unrelated to `workshop_publisher_profiles` or PostgreSQL operator accounts. Archived and removed four platform tables, including that obsolete console account |
| Kong | Consumers are exactly `DASHBOARD`, `anon` and `service_role`, with no custom identities. Its 27 service definitions route Supabase/Agent platform endpoints; no Workshop consumers or external schema/function-body dependencies were found. Archived and removed 38 gateway tables and two helper functions |
| `pgbouncer` | The database helper matches the [Supabase PG17 bootstrap](https://github.com/supabase/postgres/blob/develop/migrations/schema-17.sql). Alibaba's [native PgBouncer](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/use-pgbouncer-to-enable-or-disable-connection-pooling) is separately controlled; its console switch is off and `postgres` contains neither `pgbouncer_fdw` nor `dblink`. Hyperdrive uses direct port 5432. Removed the `get_auth(text)` function and schema; after all global object dependencies disappeared, revoked only `postgres`'s membership in `pgbouncer` and removed that unused role |
| Vault | `vault.secrets` is empty; no repository, retained-function or gateway configuration reference was found. Removed `supabase_vault` with `RESTRICT`, then its empty schema; retained `pgcrypto` |
| `_supabase` | Full inventory found only empty `_analytics`, `_supavisor`, `public` schemas and `plpgsql`: no relations, functions, user-defined types, default ACLs, publications/subscriptions, foreign servers, event triggers, large objects or clients. The old job was already absent. Deleted only database `_supabase`, OID 16394, owned by `postgres`; the business candidate `supabase_db`, OID 16395, is preserved |

The schema/role transaction committed at 13:54:17 PDT (20:54:17 UTC). It used an exact 42-table/3-function manifest, table locks, target-content fingerprints and `RESTRICT`; no `CASCADE` or `DROP OWNED` was used. An earlier attempt rolled back completely when duplicate role-membership rows returned in a different order. Canonical ordering fixed that comparison while preserving exact membership-content equality; the only removed membership is the reviewed `postgres → pgbouncer` grant.

The separate database deletion completed at 13:54:32 PDT. An existing read-only inspector verified exact identity and empty state while new connections to `_supabase` alone were disabled; after closing it and confirming zero sessions, `DROP DATABASE "_supabase"` succeeded without `FORCE` or session termination. Failure handling was prepared to restore connections through a fresh exact-target administrator session; it was not needed.

Before the schema transaction committed, all 13 retained table counts/content digests, protected schema/relation metadata, function definitions, Workshop defaults and other role attributes matched. Fresh sessions at 13:54:35 PDT reconfirmed table digests, retained roles/memberships, all target objects' absence, eight retained extensions and successful owner/runtime TLS1.3 access. No inspection sessions remained. Cloudflare GET readback at 13:55 PDT reconfirmed both live Workers' separate Neon bindings and the unchanged RDS candidate origin/port, runtime role, TLS certificates and cache setting.

At B10, the retained baseline was `supabase_db`, `public`, `drizzle`, Workshop and RDS/DMS operator accounts, and the existing `extensions`, `cron`, `net`, `mem0`, `mem0_graph`, `ag_catalog` and `vector` objects. B11 subsequently retires the unused AI objects and six service roles. `plpgsql` and `pg_stat_statements` support PostgreSQL/monitoring; shared `pgcrypto`/`uuid-ossp` and the AI/vector dependencies were outside that five-group cleanup. `pg_cron`/`pg_net` still appear in preload configuration, which was not changed or restarted. Seven previously retired Supabase service accounts remained `NOLOGIN` at B10; removing those roles was outside that five-group cleanup. No Workshop user data was read or modified, no Neon SQL session was opened, and no resource creation, business migration, deployment or push occurred. Native backup-failure coverage remains open and native recovery rehearsal remains deferred.

### B11. AI objects and independent service roles retired, 2026-10-17

The operator authorized removing the remaining unused Supabase/AI objects while preserving Workshop data and necessary accounts. Repository consumers, current catalog dependencies across the cluster, role comments and membership authority were reviewed. No Workshop runtime or shipped migration consumes Mem0, AGE or vector. The candidate still contains no Workshop business relations in `public`/`drizzle`; Workshop user data remains on Neon, which this operation never connected to.

A fresh PG17 custom-format database archive and a role-definition export without passwords remain ignored under `scratch/workshop-postgres-rehearsal/2026-10-17/remaining-roles-ai-cleanup/`, with private file permissions. Archive checksum and TOC checks passed. No archive restoration or native recovery/PITR exercise was performed.

| Retired scope | Evidence and action |
| --- | --- |
| Mem0 | All four data tables were empty. Removed the statistics view, exact four tables and four helper functions, then the schema, with `RESTRICT` |
| AGE | The only graph was `mem0_graph`, ID 17709, with exactly two empty default vertex/edge tables. Its 24-object dependency closure contained only the graph and its internal storage. Used AGE's [scoped graph deletion API](https://age.apache.org/age-manual/master/intro/graphs.html), `drop_graph('mem0_graph', true)`, and verified its graph/label/schema removal before dropping `age` and the empty `ag_catalog` schema with `RESTRICT` |
| vector | Mem0 was the only table consumer of the vector type. The installed extension's membership includes the separate `vector` schema and empty `vector.rabitq_info` table. Dropped `vector` with `RESTRICT`, including its extension-owned objects in `public`; preserved `public` itself |
| Six service roles | Removed `dashboard_user`, `supabase_auth_admin`, `supabase_functions_admin`, `supabase_read_only_user`, `supabase_replication_admin` and `supabase_storage_admin`. All were `NOLOGIN`, had no protected provider comment and had existing `postgres` administration authority. Their only object dependencies were 48 exact function/schema ACL entries granted by `postgres`; revoked those entries and dropped the roles. No default ACL, unrelated grant or protected provider account was changed |

The AI transaction committed at 14:36:34 PDT (21:36:34 UTC), and the separate six-role transaction at 14:37:50 PDT (21:37:50 UTC). Both required exact target identity/OID, reviewed object/SQL manifests, no other candidate clients, target/protected table locks and unchanged protected state before commit. No broad schema cascade, `DROP OWNED`, `REASSIGN OWNED`, privilege escalation, preload change or restart was used. AGE's internal cascade was limited to the reviewed empty graph. An initial read-only plan rejected graph column-default metadata before resolving its owning table; no cleanup SQL ran during that rejected plan.

| Retained scope | Reason |
| --- | --- |
| `supabase_admin` | Its provider comment identifies it as an RDS AI system account that must not be modified or deleted. It owns six default-privilege records and provider-controlled memberships. Retained unchanged as `NOLOGIN` |
| `supabase_realtime_admin` | Its administration authority belongs to the reserved `supabase_admin`; the operator has no admin option. Retained unchanged as `NOLOGIN`, without granting additional authority |
| `anon`, `authenticated`, `service_role`, `authenticator` | The first three occur in default ACLs owned by reserved `supabase_admin`; `authenticator` has a provider-granted membership in that account. Retained unchanged as `NOLOGIN` rather than changing the reserved account's authorization chain. Removal needs a supported provider path; these are PostgreSQL roles, not Workshop user records |
| Core/operational objects | Preserve `supabase_db`, `public`, `drizzle`, Workshop roles/default grants and PostgreSQL/RDS/DMS accounts. `plpgsql` and `pg_stat_statements` support PostgreSQL and monitoring. `pg_cron`/`pg_net` remain in preload configuration; the existing 1,686 Cron job-run records are preserved. Shared `pgcrypto`/`uuid-ossp` functions and their remaining provider grants are outside this AI/service-role cleanup; their presence is not a claim that Workshop requires Supabase |

Fresh sessions at 14:38 PDT confirmed owner/runtime TLS1.3 connections and core `pg_catalog.gen_random_uuid()` execution, all retired AI schemas/extensions and six roles absent, the retained six service roles still `NOLOGIN`, and no inspection sessions. All four retained Cron/network tables had unchanged counts/content digests; retained definitions, owners, nontarget ACLs, default grants, accounts, memberships and role settings matched the committed expected state. Workshop runtime still lacks schema/database creation rights. Cloudflare GET readback reconfirmed both live Workers' separate Neon bindings and unchanged RDS candidate origin, runtime role, TLS configuration and disabled query cache.

B11 is the current retained-object baseline for rehearsal cleanup. No business migration, deployment, resource creation or push occurred. Native backup-failure coverage remains open, native recovery rehearsal remains deferred, and the release-first 16-migration plan is unchanged.

## 5. Phase C: migration rehearsal

First complete the normal new-version release on Neon Production, including migration 16, and confirm healthy operation. Then use one rehearsal to cover export/restore, focused verification and the cutover/rollback procedure in C2–C4; C5 records its results rather than creating another acceptance round. This documentation update authorizes none of those remote operations.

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

These local inputs remain preparation evidence, not the post-release baseline. Refresh changed inputs before use. The private libpq files support one-time operator commands; their read-only defaults do not stop other writers. Current prerequisites and the restore/cleanup scope are recorded once in C1 below.

### C1. Confirm the released version and candidate

Use the existing RDS candidate for the database rehearsal. Restore, data checks and SQL permission tests do not require a complete copy of the application infrastructure. For application smoke tests, isolate every resource the selected path can mutate, including any R2/Registry, Redis, Queue, Workflow or Actor dependency; never point mutating fixtures at live Production or Preview. Existing deploy helpers support only `preview` and `production`, so neither environment is an isolated rehearsal target by default.

#### Read-only C1 record, 2026-10-16

This record predates the planned new-version release and is retained as history, not the selected migration baseline. Authenticated Cloudflare GET requests resolved active versions through their successful Workers Builds. Database inspections used bounded `REPEATABLE READ READ ONLY` transactions and the existing identity/journal helpers at 20:41–20:45 PDT (2026-10-17 03:41–03:45 UTC). No business HTTP flow, export, migration, restore, binding/flag change or resource creation was performed.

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
| Local reference | The deployed commit's 15 SQL files and journal were copied into the ignored C1 workspace and validated by the existing migration-plan reader. The additional `20261015081248_expand_discord_account_id` was pending on Production at inspection. No checked-in SQL or metadata was edited |
| Candidate business namespace | RDS `supabase_db` is PG17.11 with libc `C/en_US.utf8`. `public` and owner-owned `drizzle` have zero relations; no Workshop tables/functions or migration journal exist. Owner/runtime roles exist, with no observed sessions using either role |
| Candidate managed state | The database has 20 non-system schemas, 11 extensions and 125 public functions. Exact counts show zero Auth users/identities/sessions, Storage buckets/objects, Edge functions, Mem0 memory/task rows and graph vertices/edges in the inspected tables. Platform migrations, templates and secret records are present; no row contents or secret values were read |
| Existing services/jobs | Two snapshots show only managed-role client sessions in `supabase_db` (13–14 clients), plus platform workers. `pg_read_all_stats` is available and no client states were hidden. One existing active pg_cron job, `minutely:update_analytics_users_id1`, targets `_supabase`; no logical subscriptions were found in `supabase_db`. Nothing was paused, disabled or removed |
| Application references | All 9 current account Workers were checked for Hyperdrive bindings: zero reference candidate `a83f13d5e8c142d69c6897c914bbc506`. Production still uses Neon `730ee51c44634c32842d9e398dd52d5b`; Preview still uses Neon `6b1b4100c5ed44729f85372639074d42`. Both still bind legacy Flagship app `8e5d3f69-8436-4373-8fe5-d87c714ee576` |

This historical readback supported using the existing candidate for Workshop rehearsal. B8 records the pre-cleanup inventory; B9–B11 record the authorized cleanup and current retained-object baseline. Ignored evidence under `scratch/workshop-postgres-rehearsal/2026-10-16/c1/` includes sanitized provider metadata, database observations and historical 15-entry `production-lineage/`. Inspection sessions were closed; those receipts contain no passwords, private keys, business row contents or job commands. Keep them unchanged as historical records.

#### C1 release and target checklist

The accepted release-first order supersedes the earlier 15-entry rehearsal selection. Use the normal new application release and its database tools; no separate compatibility release is required.

| Prerequisite | Required result |
| --- | --- |
| Normal Production release | Complete migration 16 (`20261015081248_expand_discord_account_id`) on Neon before publishing the application that needs it. Confirm healthy operation on Neon and the independent Production Flagship binding, including its intended open state; Preview's app and database remain unchanged |
| Rehearsal baseline | Record the actual deployed commit/artifact and reconcile all 16 journal rows, including hashes/timestamps, against that release's unchanged SQL. Use the same release checkout for application and database tools. These values remain pending until the release is complete; neither the old 15-entry receipt nor the C0 local copy establishes them |
| Existing candidate | Use RDS `pgm-j6c52vtm8j1pm48n` / `supabase_db` and Hyperdrive `a83f13d5e8c142d69c6897c914bbc506`. The operator confirms no other business clients/jobs use the Workshop scope and checks relevant connections/bindings before writes. Only rehearsal operations may use its business objects until the operator releases the scope |
| Connection and object scope | Use existing identity/TLS checks with explicit source/candidate inputs; preserve Preview isolation. Capture the candidate's pre-restore object inventory. After export, review C2's archive to produce one business-object list for both restore and later cleanup |

The shared object list must include the business tables/data, enums, functions with signatures, dependent indexes/constraints/triggers, sequences and `drizzle.__workshop_migrations`. Stop on an existing-object collision. Later cleanup requires authorization for this target/run and may remove only listed rehearsal-created objects, absent from the pre-restore baseline and owned by `workshop_owner`; a name prefix or ownership alone is insufficient.

Preserve `public`, the provisioned `drizzle` schema, Workshop roles/grants, TLS/HBA inputs, Hyperdrive and Flagship. Rehearsal cleanup must also preserve B11's retained platform objects and other databases; any further platform retirement is a separate operation. Do not rerun role provisioning, use whole-database `--clean/--create`, drop schemas/owned objects broadly, or use unreviewed `CASCADE`. Save evidence, clean in dependency order, and verify business-object removal and retained configuration; unexpected dependencies stop cleanup.

The remaining C1 work is the normal Production release/baseline and candidate-use confirmation. C2 produces the reviewed object list before restoration; C2–C4 form one authorized rehearsal with a C5 operating record. Before cutover, recheck the deployed version/journal and pause competing releases or migrations for the cutover window. If the baseline changes, update it and repeat only affected checks.

### C2. Export and restore the complete business dependency set

1. Use PG17 client tools matching the source through its direct endpoint to create a custom/directory archive. Record tool versions, archive SHA-256, object inventory, timing, and final exit status.
2. Confirm inclusion of business tables/data, enums, functions, triggers, constraints, indexes, sequence state, and `drizzle.__workshop_migrations`. A `--table=workshop_*` filter does not automatically capture all required dependencies.
3. Restore into the reviewed RDS target with Workshop roles/grants ready and no business data. Review the archive table of contents and dependencies to avoid overwriting retained platform schemas, extensions, roles or database settings. The target already has `public` and the provisioned `drizzle` schema: omit their schema-creation entries from the restore list while retaining the journal table, its sequence, and all history rows. Do not resolve conflicts by dropping `public` or using an unrestricted whole-database `--clean`.
4. Explicitly map business owners/ACLs rather than copying Neon administrator roles. `--no-owner --no-privileges` is acceptable only when followed by the reviewed permission setup and verification.
5. Respect pre-data/data/post-data dependencies and fail on restoration errors. Resolve expected conflicts in the reviewed restore inventory beforehand; do not ignore errors or leave triggers/constraints disabled.
6. Update statistics and run the release's read-only checks, including sequence state and the complete 16-entry journal. Restore the existing history with the data; do not replay migrations before restoring the same DDL or reapply migration 16 afterward.

Use the [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) and [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) contracts. Final operating commands are a rehearsal output. Supply secrets through controlled credential files or secret injection, never Git, shell history, or evidence logs.

### C3. Verify structure, data, and behavior

| Verification | Passing condition |
| --- | --- |
| Structure / history | All 16 `id/hash/created_at` rows match the selected release/source, the journal sequence is correct and no migration is pending. Business catalog, constraints/indexes/triggers and foreign keys match; differences are limited to reviewed ownership/ACLs and platform objects. Retain the locale-sensitive checks identified in B2 |
| Data / references | Exact per-table counts and required key/state/content checks match the archive's snapshot. Preserve sequence values, historical JSON and signed bytes; verify database publication/ledger references against Registry/R2. Estimated `n_live_tup` counts are insufficient |
| Target permissions | Run A3's real checks once on restored business objects: runtime DML succeeds, DDL/journal mutation fails, and retained anonymous/API-role access fails through SQL. Confirm retired API exposure remains absent; test any surviving API rather than assuming project deletion revokes database credentials |
| Application smoke / operation | Use the released application and real Hyperdrive for representative identity, draft read/write and artifact-read paths. Verify transaction rollback, record latency/connection/lock errors and reconnection behavior. Add a broader flow only for a changed behavior, failure or unexplained difference; any external writes require the isolated resources described in C1 |

An initial online dump establishes restore feasibility and timing. Final data parity must use the stopped source or the same controlled snapshot as the archive. Do not regenerate published records or signed artifacts to hide differences.

### C4. Rehearse stopping writers, cutover, and rollback

Use the same rehearsal to validate D's writer controls and pre-write rollback on isolated resources: stop new work, drain/pause background writers, block old connections, verify target selection and resume in order. Reuse C2's restore and C3's evidence rather than requiring another full transfer for this section. Confirm that old configurations cannot continue writing; after target writes begin, follow D2's data-preservation boundary instead of blindly switching back.

Use verified runtime credential/connection controls to stop database writes, preserve a dedicated export identity, and handle existing connections. Setting `default_transaction_read_only` alone does not prove that existing sessions and privileged writers are blocked. Unfinished work, continuing source writes, or an insufficient restore window stops the rehearsal cutover.

### C5. Complete the operating record

Keep one private run record containing the C1 release/journal and connection identities, reviewed export/restore/cleanup commands and object list, archive checksum, C2–C4 timings/results, and operator. Reference the existing B evidence for unchanged infrastructure and TLS/backup settings instead of duplicating it. Evidence, credentials and archives remain ignored; do not put secrets in the run record.

Before scheduling Production, agree on recovery objectives (RPO/RTO), the maximum write outage, rollback allowance, latest abort time, old-Neon retention and authorized operations. RPO/RTO are currently unset; native recovery capability and restore duration remain unverified under B6. Assess those outstanding risks in D1 without treating a successful logical migration rehearsal as native backup/PITR proof.

The window includes draining, final export/transfer, restore, verification, switching, and rollback allowance. Database size alone does not establish it. If rehearsal exceeds the acceptable window, adjust the process/window first; logical replication requires a separate reviewed plan rather than an improvised cutover change.

## 2026-10-22 Production cutover record

The authorized transfer preserved all 45 tables (44 business tables plus the migration journal), 78,697 rows, four sequence states, and all 16 migration records. Exact per-table content hashes and the business catalog matched. Ownership was mapped to `workshop_owner`; existing defaults grant the application only its prepared `workshop_runtime` rights. A real runtime update rolled back successfully, while runtime DDL and journal mutations were rejected. The custom archive SHA-256 is `e700eb37c2f3a8e4e8da971dbababccd351d8f9560d8bfd0e0a9454456f67f8d`.

The stable Production Hyperdrive `730ee51c44634c32842d9e398dd52d5b` was retargeted to the existing plain RDS PostgreSQL endpoint, database `supabase_db`, role `workshop_runtime`, with query caching disabled, a 32-connection origin limit, `verify-full`, and the prepared CA/client certificate. Keeping this ID preserves both the live binding and the repository/Workers Builds configuration. The prepared candidate Hyperdrive `a83f13d5e8c142d69c6897c914bbc506` remains a separate connection configuration for the same database; it is not the live Worker binding. Preview remains on `6b1b4100c5ed44729f85372639074d42` and Neon.

Production maintenance now reads the RDS owner connection and explicit TLS/target identity from `.env.database.production`. The runtime connection metadata identifies the active Production Hyperdrive. The obsolete direct `STORAGE_PROD_DATABASE_URL` was removed from the Worker and the local Cloudflare deployment file; Workers Builds has no separate database connection variable. Authentication/session/HMAC/signing configuration, R2, Redis, queues, Workflows, and the active application code version were preserved.

After the Production pool restart at 17:02:49 UTC, native Cloudflare checks opened fresh RDS backend sessions as `workshop_runtime` with TLS 1.3 and the matching client CN, reading 144 profiles and 265 packages in read-only transactions. All three Production readiness endpoints returned 204, public browsing returned 200, and the authenticated creation dashboard loaded. Flagship reopened at 17:06:05 UTC; all four Queue deliveries and both original Cron expressions were restored at 17:08:21 UTC. One standard `card_manifest_reconciliation` message completed with Queue outcome `ok`; the main Queue returned to zero backlog. The restored ten-minute Cron executed at 17:20 UTC with outcome `ok`. The 12 pre-existing metadata DLQ messages remain retained and were not replayed. A source readback after reopening found unchanged Neon write counters and no other source clients.

Private operator receipts, configuration backups, and the archive remain outside Git under the operator's protected task directories. Full `pnpm check`, the Cloudflare build, and the active Production maintenance preflight passed. Native backup-failure coverage and native recovery acceptance remain the existing recorded limitations; this cutover does not replace those acceptance results.

## 6. Phase D: production cutover and rollback

### D1. Ordered cutover

Begin only after A, B1–B5 and C's migration checks pass, the operating record is ready, and the specific remote operations are authorized. The cutover decision must resolve or explicitly accept the remaining native backup-alert/recovery risks in B6/B7; this plan does not accept them on the operator's behalf. Use the healthy new Production release and its 16-entry schema, with no further business migration, Auth change or key rotation during the database move.

This order targets the current Cloudflare deployment, whose existing Workflow events can drain independently of HTTP admission. On the preserved Vercel runtime, PostgreSQL-backed Workflow callbacks are HTTP requests and cannot drain behind a closed Flagship gate. Drain or pause their platform delivery before closing the flag; a Vercel cutover requires its own rehearsed platform order. HTTP 503 retries are not a lossless delivery pause.

| Order | Operation | Gate before proceeding |
| --- | --- | --- |
| 1. Freeze releases | Recheck the recorded release and 16-entry journal; pause automatic deploys, manual migrations and administrative writes for the cutover window; save old bindings/configuration | Observed Production matches the rehearsed baseline; Preview configuration is independently recorded |
| 2. Stop new work | Close Production Flagship admission; suspend manual migrations/administration and background producers through the rehearsed platform operations | No new business work; HTTP method alone does not determine read-only safety |
| 3. Drain and pause background work | Resolve active publication/validation, stop Cron/recovery, drain or safely pause Queues, and inspect instances from old deployments | No old task can mutate database/R2/Registry; queued work is retained; unresolved work aborts cutover |
| 4. Block source writes | Apply rehearsed credential/connection controls, remove existing write connections, retain export access | Old runtime/CLI/tasks cannot write; no active write transaction remains |
| 5. Final export | Record journal, exact counts/content checks, publication/lease state, Registry pointer/generation, and R2 references; create final archive | Complete successful export, source remains frozen, evidence and archive describe one frozen state |
| 6. Restore final target | Restore into the empty business target and apply reviewed permissions | No unexplained restore errors; C3 data/structure/permission checks pass |
| 7. Switch production configuration | Point Production at the prepared candidate Hyperdrive, switch administrative secrets, and publish the same application release with the candidate configuration | All production entrypoints select the same new target; background work remains paused; Preview is unchanged |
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

Migration, preflight, and catalog tools share standard PostgreSQL transport. Candidate commands require explicit configuration and the appropriate roles. Reuse recorded checks for unchanged code and historical evidence; rerun relevant checks after changes/failures or at the actual operation's preflight. Documentation-only edits need a diff/secret review and valid links, not repeated database, build or browser suites. Section 8 records prior results.

After focused tests, run the local gates needed for shared runtime/build changes:

```sh
pnpm --filter @daoyuan/database db:check
pnpm --filter @daoyuan/database db:verify-current-lineage:pg17
pnpm check
pnpm build:cloudflare
```

For planned changes to preserved Vercel/Node provider paths, explicitly verify `pnpm build:vercel` as well. Otherwise follow the repository's `DAOYUAN_VERIFY_VERCEL` verification policy. Route wiring, barrels, runtime composition, or public-entry policy changes also require `pnpm validate:module-boundaries` and focused graph checks. Reuse applicable browser suites only with isolated rehearsal resources; never point mutating fixtures at Production.

The focused native-session suite supplements the existing pinned-Docker lineage check. Set `WORKSHOP_POSTGRES_TEST_URL` to a dedicated disposable PG17 server at `127.0.0.1` with a superuser administrator capable of creating databases and roles. The supplied administrator name/password is respected, and fixture roles receive random temporary passwords. Fixed deployment role names must not already exist on this disposable instance. Then run:

```sh
pnpm --filter @daoyuan/workshop exec vitest run tooling/database/postgres-tools.integration.test.ts
```

It creates and removes its own databases and roles, applies the unchanged lineage, and executes the provisioning SQL and actual permission/transaction/lock checks. It does not read application connection files. Without that explicit test URL, these three tests are skipped by the ordinary unit suite. It is not an actual RDS or Hyperdrive rehearsal.

| Existing entrypoint | Purpose and prerequisite |
| --- | --- |
| `pnpm -s daoyuan db preflight --target preview` | Read-only Preview identity/state check using the existing Neon configuration |
| `pnpm -s daoyuan db preflight --target production` | Read-only check using explicitly injected current production-target configuration |
| `pnpm -s daoyuan db verify-remote --target preview` | Verify journal/catalog/permissions against Preview's matching release |
| `pnpm -s daoyuan db verify-remote --target production` | Verify the restore target against the frozen production release; pin configuration first |
| `pnpm -s daoyuan db migrate --target preview --apply` | Remote write; only execute in an authorized Preview migration/rehearsal (without `--apply` it reports pending migrations) |
| `pnpm -s daoyuan db migrate --target production --apply` | Remote write during the normal Neon release to complete migration 16. The later RDS restore carries all 16 history rows and must have no pending migration |
| `pnpm workshop:deploy:prepare:cloudflare:production` | Prepare the frozen production artifact/configuration through existing orchestration |
| `pnpm -s daoyuan deploy check --target production --app workshop` | Check deployment preparation; does not replace database or real-runtime acceptance |
| `pnpm workshop:deploy:publish:cloudflare:production` | External deployment; include D1 write controls and Registry hook handling |

Preview and active Production maintenance use their local database files. RDS candidate operations require explicit file selection; neither missing configuration nor an unselected candidate triggers provider environment retrieval. Wait for final exits/totals, record uncovered checks, and do not treat truncated logs or one HTTP 200 as completion.

## 8. Progress and completion evidence

- [x] Confirm PG17, planned write outage, existing Alibaba Cloud RDS PostgreSQL Production candidate, and retained Neon Preview; Supabase services are no longer required.
- [x] Record planning-time database observations, code entrypoints, and the four implementation phases.
- [x] A: standard PG tooling, candidate administration, deployment grants, and Flagship access refinements pass local verification; the Docker-specific limitation is recorded below.
- [x] B provisioning/connectivity: record actual managed settings, provision candidate roles/schema and independent Flagship, and verify direct/Hyperdrive sessions without changing live database bindings.
- [x] B8: select pure RDS PostgreSQL, verify the deletion's impact read-only, and separate cleanup candidates from protected users/objects; no cleanup executed.
- [x] B9: complete the authorized scoped Supabase cleanup, preserve user/operator data, and verify fresh connections and protected data after commit.
- [x] B10: establish the remaining five platform groups' purpose and dependencies, archive and retire them, and verify preserved Workshop/operator access and Neon isolation.
- [x] B11: retire empty Mem0/AGE/vector objects and six independent service roles; retain disabled provider-dependent roles and verify protected state and Neon isolation.
- [ ] B acceptance: managed PG17, networking, candidate Hyperdrive, independent Production Flagship, permissions, backup/recovery and monitoring pass B1-B7.
- [x] C local preparation: PG17.11 clients, isolated local operator inputs, a local lineage copy and prerequisite/blocker record are ready; no database operation or remote provisioning occurred.
- [x] C1 historical inventory: pre-release Production provenance and its 15-entry journal recorded; candidate usage inspected. The release-first order supersedes that baseline selection.
- [ ] C1 current prerequisites: normal new-version release on Neon with all 16 migrations is healthy; actual commit/artifact/journal, independent Flagship binding and candidate-use confirmation are recorded.
- [ ] C: one logical migration rehearsal passes restore/data/permission checks, representative application paths and writer-control/rollback checks; C5 records the results and window.
- [x] D: authorized production cutover completed on 2026-10-22; only the new database accepts production writes and Preview remains on its original Neon database. The [cutover record](#2026-10-22-production-cutover-record) owns the transfer, connection, and observation evidence.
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

Phase A local work performed no remote provisioning, database writes, deployment, or production cutover. Phase B subsequently provisioned candidate permissions and Flagship and verified direct TLS/Hyperdrive sessions; B8 later inspected the surviving RDS and operational resources without writes. C's target-role/exposure, representative application, logical restore and writer/rollback checks remain outstanding; native recovery remains deferred under B6. The native fixture is disposable local test data, not a production-data rehearsal. Record new release/run evidence without repeating unchanged checks or committing secrets/data archives.

Supabase adoption is no longer planned. Any later authentication change is a separate project covering Discord identity, publisherId, sessions, RBAC and existing-user migration; it does not require replacing Drizzle/pg. This migration adds neither `auth.users` foreign keys nor business RLS tied to Supabase JWTs.
