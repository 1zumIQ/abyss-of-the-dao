# Documentation

[Contributing](../CONTRIBUTING.md) · [Local setup](./development/local-development.md) · [Verification](./development/verification.md) · [Releases](./operations/releases.md) · [Game versions](./operations/maintenance.md)

Start with [project structure](./architecture/project-structure.md) for
workspace ownership and [schema evolution](./architecture/schema-evolution.md)
for shipped contracts and historical readers.

## Workshop and Scripts

- [Author a mod](../apps/workshop/public/workshop/authoring-guide.md) or [import and validate entries with the CLI](./operations/workshop-cli-authoring.md)
- [Review character scripts](./compose/spec/workshop-script-security-review.md) and [verify signed modules](./architecture/workshop-dymod-format.md)
- [Tavern integration](./architecture/workshop-tavern-integration-v2.md) and [host compatibility](./architecture/compatibility.md)
- [Release client scripts](./operations/releases.md#scripts-cdn) or [publish Character Creator](./operations/character-creator-release.md)

## Architecture and contracts

<details>
<summary>Project structure and engineering decisions</summary>

- [Project structure and module boundaries](./architecture/project-structure.md)
- [Compatibility matrix and verification limits](./architecture/compatibility.md)
- [Schema evolution and historical readers](./architecture/schema-evolution.md)
- [Route-owned App Router boundaries](./decisions/2026-07-28-route-owned-app-router-boundaries.md)
- [Monorepo, Turborepo and Multi-Zone ADR](./decisions/2026-07-16-monorepo-turborepo-multi-zone.md)
- [Historical modular-monolith ADR](./decisions/2026-07-15-modular-monolith.md)
- [Effect for time, lifecycle and failure ADR](./decisions/2026-12-09-effect-for-time-lifecycle-and-failure.md) and [writing code with Effect](./development/effect.md)

</details>

<details>
<summary>Runtime, identity and notifications</summary>

- [Wiki Cloudflare runtime](./architecture/wiki-cloudflare-runtime.md)
- [Workshop Cloudflare runtime](./architecture/workshop-cloudflare-runtime.md)
- [Workers Builds runtime](./architecture/cloudflare-workers-builds-runtime.md)
- [Discord authentication](./architecture/discord-auth-spec.md)
- [Capability-driven authentication ADR](./decisions/2026-07-23-capability-driven-auth-flow.md)
- [Site notifications and polls](./architecture/site-notifications-and-polls.md)
- [Social images](./architecture/og-image-worker.md)

</details>

<details>
<summary>Wiki content and Workshop publishing</summary>

- [Unified Wiki Datasets and Workshop publishing](./architecture/wiki-datasets-and-workshop-publishing.md)
- [Workshop content platform](./architecture/workshop-content-platform.md)
- [Local configuration preview](./architecture/workshop-local-configuration-preview.md)
- [Local preview and Registry Index ADR](./decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
- [Gallery ordering](./architecture/gallery-ordering-architecture.md)
- [Wiki Dataset operations](./operations/wiki-datasets.md)

</details>

<details>
<summary>Applause integration and operations</summary>

- [Applause integration](./guides/daoyuan-applause.md)
- [Applause iframe Widget contract](./architecture/applause-iframe-widget-spec.md)
- [Applause contract](./architecture/applause-counter-spec.md)
- [Applause operations](./operations/applause-counter-operations.md)

</details>

<details>
<summary>Monitoring, errors and retention</summary>

- [Production status monitoring](./operations/status-monitoring.md)
- [Sentry source maps for Workers Builds and Scripts releases](./operations/sentry-source-maps.md)
- [Application errors and Workers logs, traces and issues](./operations/observability.md)
- [Response Store retention](./operations/response-store-retention.md)

</details>

## Documentation by topic

| Location | Purpose |
| --- | --- |
| [Architecture](./architecture) | Current system specifications and contracts |
| [Integration guides](./guides) | Public API and Widget usage |
| [Continuous integration](./operations/ci.md) | Pull request checks and test selection |
| [Operations](./operations) | Release, monitoring and maintenance procedures. Recheck recorded remote state before acting |
| [Automated PR review and merge](./automation/pr-review.md) | Shared workflow for parallel review and serial merging |
| [Development](./development) | Repeatable local and Preview testing workflows |
| [Feature specifications](./compose/spec) | Retained feature contracts and acceptance boundaries, including completed features |
| [Decisions](./decisions) | Design rationale, alternatives and amendments. Read each status and successor link before applying an older decision |

- **Check the current contract.** Older specifications may still describe shipped
  behavior. Superseded decisions point to their successors.
  [Post-launch compatibility](./decisions/2026-08-30-workshop-post-launch-compatibility.md)
  supersedes the pre-launch reset and reader-removal allowances.
- **Retire old checklists** once the owning document records the requirements,
  rationale and verification evidence. Keep unresolved acceptance gaps visible.
  Local checks alone cannot establish deployment or device acceptance.
- **Check moved references.** `test:repo-docs` and `test:repo-references` catch
  broken links, heading anchors and source references.
