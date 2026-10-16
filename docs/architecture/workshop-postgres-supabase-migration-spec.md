# Workshop Production PostgreSQL Migration to Alibaba Cloud RDS Supabase

Status: phase A is implemented and verified locally. The operator has prepared a managed RDS Supabase target and candidate Hyperdrive; phase B local preparation is complete, with remote acceptance still pending. No production cutover has occurred in this work.
Created and last updated: 2026-10-16.

The accepted approach uses PostgreSQL 17 and a planned, short write outage, prioritizing simplicity and reliability. Move Production PostgreSQL from Neon to Alibaba Cloud managed RDS Supabase, reported as PostgreSQL 17.11 with database `supabase_db`. Keep the existing Neon Preview database for Preview and local development. This first phase adopts only PostgreSQL; Supabase Auth is a separate future project.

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
| [Vercel database configuration](../../apps/workshop/src/platform/providers/vercel/database-config.ts) | Requires a Neon `-pooler.` hostname; Node administration tools indirectly use this path |
| [Environment runner](../../apps/workshop/tooling/environment/run-vercel-workshop-command.ts) | `env:run:*` invokes Vercel CLI; production administration must not silently retrieve obsolete Neon credentials |
| [Worker](../../apps/workshop/src/app/cloudflare-worker.ts) | HTTP is only one writer; scheduled handlers, Queues, and validation/publication Workflows also write |
| [Deployment provider](../../apps/workshop/tooling/deployment/providers/cloudflare.ts), [Registry hook](../../apps/workshop/tooling/deployment/registry-metadata-hook.ts) | An active deploy queues `card_manifest_reconciliation`; this must remain controlled during cutover |

## 3. Phase A: code changes

Keep the existing business database layer and Preview operations. Replace only the Neon-specific transport used by migration/preflight tools, and add explicit configuration for a Production candidate. Role provisioning belongs to one deployment SQL file and real behavior tests. One-time drain, queue pause, export, restore, and rollback remain operator procedures; the existing Flagship access policy is the only user admission switch. No new runtime, Cron, or CLI pause control is introduced.

### A1. Standard PostgreSQL tooling

- Replace Neon transport in migration, preflight, and catalog tools with standard `pg`, reusing their existing session/query ports. Keep one business database implementation; do not add provider-specific repositories or a new runtime database abstraction.
- Adapt the existing [pool lifecycle helper](../../apps/workshop/tooling/database/postgres-pool-session.ts). Preserve bounded timeouts, connection cleanup, the original operation error, and cleanup failures without exposing DSNs or passwords.
- Preserve PG17 checks, migration hash/journal reconciliation, per-migration transactions, mutual exclusion, and rollback. Administrative connections use direct endpoints, not Hyperdrive or transaction pooling.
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

Workers continue to receive only the Hyperdrive binding. Database secrets must not enter Worker vars, browser code, or artifacts. Preview keeps its current URL variables and Vercel environment injection, with no new configuration file. Track the Production candidate separately through an explicitly selected file; do not overwrite `.env.local` or active production secrets. Preserve public command names and explicit environment selection.

Current Neon targets retain their existing URL configuration and identity/journal checks. A Production candidate additionally pins endpoint, database, and migration role independently of the URL, with TLS identity verification. Reuse the existing migration identity query for the observed PG17/schema/primary/role checks; do not add a second session-identity implementation. A Neon project label is optional diagnostic metadata, not target proof. The selected managed target database is `supabase_db`; do not infer `postgres` from the administrator role name or retain the source database name `neondb`.

If evidence JSON changes, first identify its producers, storage, and consumers. Apply [schema evolution](./schema-evolution.md) to determine versioning and historical-reader requirements; do not reuse a shipped schema version for new semantics.

Acceptance: missing configuration or a mismatched environment/database/role fails closed, with no cross-environment fallback.

### A3. Provision roles and verify actual behavior

The [supabase-role-grants.sql](../../apps/workshop/tooling/database/supabase-role-grants.sql) recipe creates a migration owner, a separate runtime role, an owned `drizzle` schema, and scoped default grants on a fresh target. The current managed target already has operator-configured accounts, so inspect existing roles, schemas, and grants first and prepare only the required authorization delta. Do not replay the fresh-target recipe against existing roles or assume that managed `postgres` is an unrestricted superuser. Passwords are assigned separately through secure operator input. The SQL is deployment configuration, not a shipped Drizzle migration, and is never run automatically.

The SQL gives the runtime role the business DML, sequence, function, and type privileges it needs, without ownership, schema creation, or journal mutation. New owner-created objects grant no access to `PUBLIC` or Supabase API roles. Preserve Supabase platform owners and schemas. Use `--no-owner --no-privileges --role=workshop_owner` during the reviewed restore so the target defaults apply.

Reuse existing catalog/journal verification for structure, constraints, indexes, triggers, and expected business ownership. Candidate default ACLs are excluded from structural parity because they belong to target provisioning; the report explicitly requires deployment role tests instead of claiming a complete permission audit. Existing Neon ownership checks remain intact.

Acceptance requires real behavior: the runtime role can insert/read business data, cannot create or alter business tables or mutate the migration journal, and anonymous/API roles cannot read business data. Run these checks against the actual candidate during rehearsal as well as the disposable local PG17 fixture. A general-purpose privilege-policy engine is outside this phase; add one only for a separately established ongoing audit need.

Keep shipped SQL, migration metadata, and frozen references immutable. Any unavoidable business-contract change still needs an independent append-only migration and scope review.

### A4. Candidate administration without changing Preview

Keep Preview's existing `env:run:preview`, administrator commands, pooled runtime URL, and direct migration URL. Current Production operations also retain their existing environment source until a candidate is explicitly selected.

`env:run:production` accepts `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` for the reviewed candidate. The candidate adapter validates its endpoint and performs the existing SQL identity check before administrator commands; it then invokes the existing business operation with the same verified target. Invalid explicit candidate configuration fails closed and never falls back to Neon. With no candidate selected, the existing Vercel injection path remains available.

Acceptance: Preview's command/configuration behavior is unchanged, candidate operations reject mismatched targets, and no new database abstraction or Supabase business-data SDK is introduced.

### A5. Control all writers

Inventory HTTP mutations, reads that lazily update identity/state, manual maintenance APIs, administrator CLIs, Cron, Queue consumers, Workflow dispatch/recovery, active Workflow instances, and the post-deploy Registry hook. Neither an HTTP maintenance page nor `DAOYUAN_WORKSHOP_ZONE_ENABLED=false` alone proves that all writers have stopped.

Prefer existing platform pause, drain, and access-control capabilities. Use the existing Flagship application to close PostgreSQL-dependent user HTTP admission in Production. Keep PostgreSQL-free materialized reads available. Do not add Cron or administrator CLI pause flags. Paused queues retain messages; do not ACK them away or exhaust retries into a DLQ to simulate a pause. Record deployment-hook messages and allow their consumption only after writes officially reopen.

Acceptance: a rehearsal proves no new business writes or R2 publication/cleanup after the freeze, and every controlled entrypoint can resume in order.

### A6. Code delivery gate

Start with focused connection, migration lock/rollback, permission, environment-isolation, and write-freeze checks, then run the gates in section 7. Deliver code changes, explicit configuration instructions, validated operating commands, and verification results. Completion of this phase does not mean Production has migrated.

### Phase A operating contract and module scope

**Candidate configuration.** Copy the [candidate example](../../apps/workshop/.env.database.production.candidate.example) to a gitignored file and explicitly select it with `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE`. It contains the direct URL and `STORAGE_PROD_DATABASE_TARGET` with only `host`, `port`, `database`, and `role`. The target roles/grants are defined in the deployment SQL, not in a configurable audit-policy model. Current Neon/Preview inputs do not require this manifest.

A read-only candidate preflight, after preparing the file, uses:

```sh
DAOYUAN_WORKSHOP_DATABASE_ENV_FILE=/secure/path/production-candidate.env pnpm --filter @daoyuan/workshop env:run:production db:preflight:production
```

The candidate adapter supports only migration, preflight/catalog, and administrator commands. It rejects Preview or rebaseline operations. Parent database/provider credentials are not inherited by the selected candidate child. Existing commands with no candidate selected retain the historical environment source. After cutover, every production operator must select the approved Supabase configuration; keep old Neon writers fenced, and retire or explicitly update the legacy operator entrypoint during the authorized cutover rather than allowing stale writes.

**Flagship admission.** The existing `workshop-production-access` flag is the sole user admission control. Production closes the existing protected authoring/administration paths plus artifact GET/HEAD, readiness endpoints, and historical Vercel Workflow HTTP callbacks that access PostgreSQL. Published pages, materialized Registry reads, entry/opening previews, download counters, and discovery use R2/Redis without a PostgreSQL fallback and remain available. Original artifact Cookie/DPoP and readiness-secret authorization still runs after flag admission; flag allowance never grants access by itself. Preview keeps its current flag application, database, route policy, and commands.

Rejected pages load through a minimal access layout without the business shell, notification/history/Tavern providers, or business database access. They distinguish sign-in, access denied, and unavailable checks, with safe retry links to the original URL; Preview denial retains its existing account-switch action. APIs return the existing v1 error-envelope shape and 401/403/503; unavailable replies include `Retry-After: 60`. Only actual check failures are reported through the existing sanitized observability path, with no user identity or provider details. See the [access policy](./workshop-production-access-gate.md).

Production must explicitly supply `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID`, distinct from Preview, before an authorized build/deployment. Source Production configuration contains no shared fallback. Preparing this setting creates no resource and changes no deployed binding; confirm whether the independent app and matching flag already exist, and create only missing resources in a separately authorized platform operation.

Closed Production Vercel Workflow callbacks return JSON 503/Retry-After before their handlers and preserve the signed request body. Their finite delivery retry budget still requires platform drain/pause for prolonged maintenance.

Flagship is not a database write lock. Cloudflare Cron, Queue, Workflow events, existing in-flight requests, and administrator commands retain their existing execution paths. D1 requires manual/platform producer suspension, safe drain, queue-delivery pause, and database credential/connection fencing before transfer. There is no `DAOYUAN_WORKSHOP_ADMISSION_PAUSED` feature or CLI copy of online flag state.

**Evidence lifecycle.** Preflight/catalog reports emit v2 with nullable Neon project metadata, the observed role, and non-secret connection identity. Preflight reports `unobservableClientConnections`; hidden other-role activity cannot establish quiescence. Obtain complete cutover observation through a separately authorized monitoring/administrator session. V1 reports remain historical operator files, with no repository path that reloads them as current target proof. The durable rebaseline control schema is unchanged.

| Retained artifact | Actual problem, existing-tool boundary, and reason to keep it |
| --- | --- |
| `run-workshop-command.ts` | Selects and verifies a Production candidate without changing Preview/Vercel environment retrieval. The old runner owns remote Vercel injection, so this small operator adapter owns only explicit local candidate input and launches existing commands. |
| `supabase-role-grants.sql` | A fresh target needs roles/default grants before restore. The existing managed target requires inventory and a reviewed grant delta instead of replaying role creation. Business migrations remain immutable; retain the small deployment recipe and behavior tests, not an audit service. |
| `postgres-tools.integration.test.ts` | Real `pg` sessions are needed to prove role permissions, transaction rollback, and competing migration locks. PGlite alone cannot prove the network/session behavior. The test is explicit, loopback-only, and uses disposable databases. Fixture migrations run before individual tests; temporary role passwords allow password-authenticated instances and an explicitly supplied administrator name. |
| Existing modules extended or renamed | `drizzle-config.ts` owns the small candidate parser; `migration-plumbing.ts` owns identity checks; the renamed `postgres-pool-session.ts` preserves the existing cleanup implementation. Separate target/session and privilege-audit modules have been removed. |

## 4. Phase B: managed RDS Supabase preparation and acceptance

The operator confirmed **Alibaba Cloud RDS Supabase**, not a self-managed Docker Compose installation. Follow the [managed product documentation](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/supabase/) and the [managed Supabase migration guidance](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/supabase-migration-tool). Record the actual project/instance, engine and AliPG kernel versions, and platform configuration. Self-managed host provisioning, container image pinning, Compose volumes, and container-restart checks are superseded by managed-service acceptance below. Do not recreate the operator's existing database or candidate Hyperdrive.

This phase adopts only PostgreSQL. Existing Wiki/Discord authentication remains authoritative. No Supabase anon key, service-role key, Auth SDK, or Data API is required by the application. If a later Data API exposure check needs an anon key, keep it in separately selected operator input; never use it as a database or Hyperdrive credential.

### B0. Current preparation record

Evidence as of 2026-10-16 has three distinct levels: operator-provided remote configuration, locally inspected files, and pending remote acceptance. Local parsing and certificate checks do not establish remote role privileges, actual TLS negotiation, or successful Worker queries.

| Item | Current evidence | Remaining boundary |
| --- | --- | --- |
| Managed target | Operator confirms RDS Supabase, PostgreSQL 17.11, database `supabase_db`; service host `ra-1mdkygp7xflergk-pb.rds.cn-hongkong.apsaradb.com` | Record project/instance IDs and verify actual engine/kernel, region, availability and storage. The service host differs from the PG endpoint and must not replace it in a connection URL |
| Direct credentials | Local candidate/bootstrap/runtime files pin the same endpoint/database, with distinct `workshop_owner`, `postgres`, and `workshop_runtime` credentials. All three pass existing candidate configuration validation with `verify-full` | Check actual identity/privileges and direct reachability; filenames do not grant authority or prove that a role exists |
| Client TLS | Local owner/runtime certificates have matching private keys, valid client chains/purpose, and CNs `workshop_owner`/`workshop_runtime`; both expire 2027-10-16 UTC. Environment files and private keys have mode `600` and remain ignored | Confirm source-side client-certificate verification and renewal ownership. Bootstrap currently supplies a server CA but no client certificate; verify that this admin authentication path is intentionally supported |
| Server CA | `server-ca.hyperdrive.pem` contains one Alibaba CA, valid until 2039-01-25 UTC; it is included in the operator's 81-certificate `server-ca.pem` bundle | Hyperdrive uses the single CA. Direct tools use the configured bundle; actual hostname/chain validation still needs a connection check |
| Candidate Hyperdrive | Operator-provided name `daoyuan-workshop-production-database-v2`, ID `a83f13d5e8c142d69c6897c914bbc506`, runtime role, `verify-full`, dedicated client certificate, caching disabled, `max_size=20`. The local runtime file records the same name/ID and certificate IDs; its Cloudflare account matches Production input | Read back the remote configuration and test the candidate connection. The local metadata keys are not consumed as a Worker binding override |
| Current database bindings | Checked-in Production `WORKSHOP_DATABASE` remains `730ee51c44634c32842d9e398dd52d5b`; Preview/local remain `6b1b4100c5ed44729f85372639074d42`. Current Production Node configuration still points to Neon | Preserve these until the authorized cutover. Saving candidate files does not switch either environment |
| Production Flagship | `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID` is absent from the inspected production file/process; the production parser rejects it. Other required production inputs pass offline validation when an in-memory test ID is supplied | Confirm/select an existing independent app or create it later, then record its real ID. No test ID was written to a file |
| Local cleanup | Removed the obsolete `DAOYUAN_WORKSHOP_ADMISSION_PAUSED` assignment from candidate and bootstrap files; all other values and file modes are preserved | No local pause variable controls production admission; use the existing Flagship policy and phase D procedures |

The runtime file records candidate connection/Hyperdrive metadata. The bootstrap file records an administrative connection. Neither is automatically loaded by the application. Administrative tools require explicit `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE` selection; the bootstrap connection is not the business migration identity. The production Worker uses only its configured Hyperdrive binding.

### B1-B7. Remaining acceptance checklist

- [ ] **B1 — Managed instance record.** Record Supabase project and RDS instance IDs, region/VPC, edition/HA, CPU/RAM, storage/free space/IOPS, actual PostgreSQL and AliPG kernel versions, connection limit and maintenance window. Confirm the supported failover/restart behavior. Do not assume platform-managed means a particular HA or recovery guarantee is enabled.
- [ ] **B2 — Database compatibility and ownership.** Through an authorized read-only session, verify `supabase_db`, primary/read-write status, encoding, collation and extensions against a recorded Neon source snapshot. Inventory existing `public`, `drizzle` and platform objects, keeping managed Supabase accounts and schemas intact. Business lineage/catalog parity is checked after restoration in phase C and excludes managed platform objects. Inventory owner/runtime attributes, memberships and default grants before preparing any minimal grant delta; do not execute the fresh-role recipe blindly.
- [ ] **B3 — Network, TLS and Hyperdrive.** Read back the existing candidate's origin, database, runtime role, CA/mTLS certificate IDs, `verify-full`, disabled query cache and connection setting. Verify the administrative direct path separately from Hyperdrive, including hostname verification and actual client-certificate acceptance. Record a connection budget covering Hyperdrive, operators and Supabase services. Use an authorized isolated Worker/target rehearsal to exercise queries, transactions and reconnection.
- [ ] **B4 — Business permissions and API exposure.** Verify migration ownership of the business objects/journal and runtime DML privileges without business DDL or journal mutation. Confirm `PUBLIC`, `anon`, `authenticated` and `service_role` cannot read business data through SQL or exposed Data API paths. Inspect actual managed-platform grants and Studio/API exposure rather than assuming the local fixture represents them. Run positive-write and denied-write behavior checks only on an explicitly authorized isolated target during phase C.
- [ ] **B5 — Production Flagship.** Record an app ID distinct from Preview and the actual boolean flag `workshop-production-access`. Verify on/off/default semantics, permitted user targeting, no-userId artifact/readiness/Workflow contexts, and unavailable-check failure behavior. Keep Preview app/key/rules unchanged. Source/artifact binding validation alone does not prove the remote app or flag exists.
- [ ] **B6 — Backup and recovery.** Record backup/PITR enablement, retention and recoverable time range, recovery permissions/credentials, RPO/RTO, and an isolated restore destination. Retain the configuration and secrets needed outside the database. Complete and time a platform restore exercise in the authorized rehearsal; a successful backup status alone is insufficient evidence of recoverability.
- [ ] **B7 — Operations and monitoring.** Assign alert recipients and verify coverage for connection saturation, query/lock failures, storage/WAL growth, backup failures and certificate expiry. Record credential/certificate rotation, managed upgrade/maintenance procedures, and the final configuration changes required at cutover.

For B3, keep Hyperdrive connected directly to PostgreSQL without adding Supavisor/PgBouncer in series. Migration/dump/restore connections stay direct for session semantics. Hyperdrive requires a single appropriate CA certificate, and `verify-full` checks the origin hostname. Its `max_size=20` is a **soft limit**, so reserve capacity for temporary excursions and other clients. See [TLS certificates](https://developers.cloudflare.com/hyperdrive/configuration/tls-ssl-certificates-for-hyperdrive/) and [connection pooling](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/).

### Deferred resource creation and configuration sheet

This is a local preparation sheet, not an executed provisioning script. All remote creates, updates, grant changes, test writes, and deployments require a separately authorized operation. Check for existing suitable resources first.

| Resource | Prepared specification | Next authorized action / acceptance |
| --- | --- | --- |
| Production Flagship app | Proposed display name `daoyuan-workshop-production`; dedicated to Production; never reuse Preview app `8e5d3f69-8436-4373-8fe5-d87c714ee576` | Select an existing independent app or create only if missing. Store the real returned ID in production deployment input as `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID`; keep it out of Preview |
| Production access flag | Existing key `workshop-production-access`; boolean default-on=`true`, off=`false`, no targeting rules initially; begin disabled until acceptance and an approved opening step | Create only if absent; do not copy Preview's targeting rules automatically. Confirm closing the flag blocks every audience, including no-userId machine contexts, and verify fail-closed errors before use |
| Candidate Hyperdrive | Existing `a83f13d5e8c142d69c6897c914bbc506` with the operator-provided settings in B0 | Inspect and accept this resource; do not create a duplicate. Prepare the exact Production binding change for phase D, without modifying current bindings now |
| Isolated rehearsal/restore target | Managed PG17/Supabase behavior matching the final target; independent business data and R2/Registry/Queue/Workflow/cache resources where write flows require them | Inventory reusable isolated resources, then authorize only missing resources and their cost before phase C. Never repurpose Neon Preview or point write fixtures at current Production |

B preparation and read-only inventory precede phase C; write-behavior and recovery evidence referenced above may be completed during its authorized isolated rehearsal. All B/C acceptance must pass before phase D. The current local-only work neither creates these resources nor performs the remote checks. Real connection and permission evidence is still pending; configuration cleanup does not imply database migration or cutover.

## 5. Phase C: migration rehearsal

### C1. Isolate resources and freeze inputs

Prepare an isolated managed rehearsal target with matching PostgreSQL major/kernel compatibility, Supabase platform behavior, configuration, and reviewed role grants. Application write tests need isolated R2, Registry, Queue, Workflow, and cache resources. Rehearsal publication/cleanup must never access production resources. Use controlled copies of representative objects where necessary, with restricted access and a retention deadline.

Record the production commit, migration set, database/connection identity, version, extensions, encoding, and collation. Reconcile the source journal against its corresponding source code first; stop on unexplained drift. An online initial rehearsal may use a consistent snapshot, but comparison with a changing live source does not prove snapshot parity.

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

Preview environment injection remains unchanged. Production commands require an explicit candidate file when operating on Supabase; an unselected candidate does not change the current Neon/Vercel command path. Wait for final exits/totals, record uncovered checks, and do not treat truncated logs or one HTTP 200 as completion.

## 8. Progress and completion evidence

- [x] Confirm PG17, planned write outage, managed Alibaba Cloud RDS Supabase Production, and retained Neon Preview.
- [x] Record planning-time database observations, code entrypoints, and the four implementation phases.
- [x] A: standard PG tooling, candidate administration, deployment grants, and Flagship access refinements pass local verification; the Docker-specific limitation is recorded below.
- [x] B local preparation: record the managed target, local connection/certificate checks, retired-variable cleanup, and deferred resource creation sheet.
- [ ] B acceptance: managed PG17, networking, candidate Hyperdrive, independent Production Flagship, permissions, backup/recovery and monitoring pass B1-B7.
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

Follow-up simplification removes the CLI/Cron pause feature, merges command rejection and catalog-manifest processing, and fixes native fixture initialization/authentication. The existing Flagship policy now owns user admission and maintenance presentation. The second audit also restores Preview denied-account switching without changing Production maintenance presentation. The independent Production Flagship app remains a required configuration step; phase A did not create resources or change live bindings. The operator-provided managed target and candidate Hyperdrive are recorded separately in B0.

This local work performed no remote provisioning, database writes, deployment, or production cutover. The operator has separately reported the existing managed target and Hyperdrive; their remote acceptance remains pending. Actual Supabase platform roles/Data API exposure, direct TLS, Hyperdrive transactions, complete business flows, backup/restore, and freeze/rollback remain B/C acceptance work. The native fixture is disposable local test data, not a production-data rehearsal. Attach commit/configuration fingerprints, timestamps, and verification/evidence locations as later phases finish. Never commit secrets or production data archives.

Future Supabase Auth adoption can use the Supabase SDK for authentication while business data access continues through Drizzle/pg. These choices are independent. Separately design Discord identity, publisherId, sessions, RBAC, and existing-user migration. Preview business data may remain on Neon, but test Auth must be isolated from production identities. This phase adds neither `auth.users` foreign keys nor business RLS tied to Supabase JWTs.
