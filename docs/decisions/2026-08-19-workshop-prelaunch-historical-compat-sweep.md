# ADR: Retire unreachable pre-launch Workshop compatibility paths

> Status: Implemented. Date: 2026-08-19.
>
> Workshop launched on 2026-08-30. [Post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md) supersedes this policy. This historical cleanup does not authorize deletion of shipped readers, reuse of schema versions, or Production rebaseline.
>
> Sources: [schema evolution](../architecture/schema-evolution.md), [database canonicalization](./2026-08-13-workshop-database-consolidation-rebaseline.md), [Local Preview retirement](./2026-08-18-rebaseline-local-preview-worker-protocol.md), and [orphan integrity functions](./2026-08-19-workshop-integrity-orphan-functions.md).
>
> The final database identity is owned by [single baseline](../compose/spec/workshop-database-single-baseline.md). D6's maintenance HTTP control plane was later removed completely by the [Registry metadata queue](./2026-08-27-workshop-registry-metadata-queue.md).

## Context

The pre-launch audit classified wire, persistence, preview/Tavern, route/provider, and tooling readers by actual producers and consumers. Only Workshop-owned historical paths with no supported remaining byte source were retired.

Concrete evidence at the time was:

- Preview completed database recreation, exact R2 purge, and empty Registry rebuild on 2026-08-14.
- The current runner rejected Production's old 15-entry lineage and old local databases as `legacy-lineage-rebuild-required`; their separately authorized cutover required R2 purge before recreation, so new readers could not read old rows.
- Workshop had not launched, its access gate failed closed, and same-deployment HTTP/SWR/RSC boundaries had no supported old clients or third-party consumers.
- Historical Workflow v1 instances from before 2026-07-27 were terminal; provider run-state leases were 15 minutes.
- Git inspection placed last historical writers between 2026-07-20 and 2026-08-14, before Preview reset. Historical constructors remained only in fixtures.

These facts ended the old byte paths before launch. They are not a general proof that session-scoped or app-local contracts are current-only after launch.

## Decision

The atomic local change retained current writers, current strict readers, unknown/future-version rejection, byte limits, and domain invariants. It removed only the following historical acceptance/migration/dead-command surfaces.

### D1: Moderation v1 family

Retire v1 commands, HTTP reads, audit/governance readers, persisted input unions, migrations, and decode-then-classify rejection branches. Current decoding uses the existing generic 4xx/conflict failure for invalid input. The last writer was `ad9ac21c4` on 2026-07-21.

### D2: Publication historical Workflow and finalize paths

Retire unversioned v0 step tuples, v1 failure records, v0 outcomes/results, `legacy_publication`, deprecated finalize schema/codec/port/service/persistence wrappers, and the temporary pre-Registry finalization path. Cloudflare/Vercel persisted-step inputs use the current codec only. The last writer was `b6157dea9` on 2026-07-27. Dispatch metadata/claims/acknowledgements remain live facts; keeping them never required the retired v0 step reader.

### D3: Publication historical envelopes and public artifacts

Remove object-ledger v1, package-release v1/v2 and `legacy_public`, cleanup batch v1/item v1–v2, and their migrations. Current private v3 release validates its own closure without inventing historical public locators. Preserve reusable data schemas still used by current `.shape` composition.

Remove unused release-publication input v1 codec/re-export chains and historical public-artifact redirect/projection tolerance. Preview R2 had been purged and the Production reset path also purged first. The removed stored formats lost their targets during consolidation. This decision removed historical acceptance only; determining whether an entire unused codec could be deleted was separate work.

### D4: TrustedCatalogSnapshot v1 lineage

Narrow persisted/input/port types and nested Validation/build-plan envelopes to v2, remove v1 migration and parallel decode/normalize entry points, and narrow database trusted-catalog checks from versions `1 | 2` to `2`. The last v1 writer was `bc7161439` on 2026-07-20.

The `.dymod` verification context v1 was an unpersisted internal parameter with only a current v2 writer; retire its union/migration/exports without changing signed `.dymod` artifacts. Update fixtures to real current v2. These checks were folded into the final pre-launch baseline with reviewed catalog evidence, not an in-place remote migration.

### D5: CardManifest administration flat response

Retire the flat v1 envelope branch; retain current `cardManifestAdministrationViewSchemaV1` as a data schema. Its last writer was `672d706eb` on 2026-07-24. The only browser reader was the SWR client; the old RSC path and supported cached flat responses did not exist before launch.

### D6: Registry maintenance transport v1

Retire v1 action/execution/summary schemas and migration in favor of current Envelope v2. All consumers were Workshop and non-deployed relay/CLI tooling; summaries were computed HTTP responses, not durable records. The old writers were deployments from 2026-07-21–27. The entire HTTP/relay/CLI surface was subsequently retired by the Registry metadata queue ADR.

### D7: Registry public query response v1

Narrow package list, release history, exact release detail, release relations, package detail, and consumer directory/publisher page projection codecs to v2. Remove the deprecated internal exact-release alias. Their old writers were unlaunched deployments. This did not remove signed Registry artifact compatibility or decide whether response decoders with no in-repository production readers should survive.

### D8: Identity audit and unused RBAC mutations

Retire legacy `workshop.profile_status_changed`, `role_granted`, and `role_revoked` read branches (last writers `ad9ac21c4`/`94aec9246`, 2026-07-21/22), plus test-only `grantRole`, `revokeRole`, and `setProfileStatus` service/persistence paths. Actual administration and operator role grants retain their own owners.

Keep `workshop.bootstrap_admin` legacy read/write: the bootstrap CLI still writes that shape, and Production had not yet bootstrapped. Shared bootstrap persistence and its behavior tests must remain. A name containing legacy does not establish deadness.

### D9: Workflow dispatch historical failure values

Narrow codes to `provider_temporarily_unavailable | provider_contract_invalid` and classification to `transient_provider | terminal_contract`. Last old writer: `9f0094070`, 2026-08-14. The claim that Preview could hold old failure envelopes ended with its reset. Old-code input fails closed; current dispatch authority and fencing remain.

### D10: Migration residue

Remove unused submission diff/revision aliases and atomically move the rejection UI caller to `/workshop/api/authoring/submissions/[submissionId]/rejection`. Remove unreachable `persistedSchemaVersion/migrated` draft metadata (the codec accepted only v1), unused worker analysis schema, zero-caller identity migration helpers, internal deprecated aliases/constants, and the pre-launch 307 configuration bookmark route/probe. The explicit `/workshop/api/configurations/**` retired-response contract remains.

## Documentation synchronization

The owning schema register was updated for administration and maintenance current-only boundaries. Content-platform descriptions were corrected to remove nonexistent retention version columns, retired public writers, and the removed configurations table. Historical Asset timing in this record is superseded by the current owning cleanup specification.

## Contract boundary

Preserve all current wire/persistence shapes, URL/request/response semantics and failure mappings except the explicitly retired pre-launch aliases and generic old-shape rejection above. Preserve:

- signed RegistrySnapshot, Registry Index v1/v2→v3 readers, ReleaseDocument, and `.dymod` strict signed formats;
- Tavern session/durable ledger/Worldbook Image contracts;
- shared shipped Auth legacy session channels;
- upload-grant compatibility route/client fallback and deployment-manifest v1 stale detection;
- explicit retired configuration responses;
- provider forks, access gate, and live reset/verify/adoption tooling.

This ADR authorized no remote write, disposal, deployment, or release. Changing local pre-launch migration identities required separately authorized fixed-target cutover; it no longer permits rewriting shipped identities.

## Implementation and verification

Each group first audited non-test call sites, then removed historical-only assertions while retaining current round trips, malformed/oversized/future rejection, security, and domain behavior at one owning layer. Database checks proved the reviewed final catalog, fresh/current/second apply, and PostgreSQL 17 parity. Workshop typecheck/lint/tests, module boundaries, root check, and both builds covered route/export changes. Final searches checked retired production/test names and relative documentation links.

## Consequences

Ten unreachable contract families no longer impose pre-launch migration state. Inputs with unsupported manually constructed history fail closed. The scope deliberately excluded publicly retained formats and live bootstrap paths. Deferring cleanup until launch, retaining classification for nonexistent bytes, or using the sweep to remove shipped compatibility were rejected. New reader retirement requires the launched-system reachability, retention, cleanup, deployment-ordering, and failure evidence.
