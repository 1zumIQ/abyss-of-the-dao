# ADR: Drop versions from same-build boundaries and retire expired readers

> Status: Accepted.
>
> Date: 2026-11-15
>
> Amends: [schema evolution](../architecture/schema-evolution.md#11-same-build-boundaries)
> and the [versioned-envelope decision](./2026-07-16-versioned-schema-envelopes.md).
>
> Amended 2026-12-25: a large body is validated whole in one realm of the build.
> The other realm decodes the message's own fields from `unknown` and takes the
> body as an object, because repeating the check found nothing and cost each
> preview action several passes over one graph. Current rule:
> [same-build boundaries](../architecture/schema-evolution.md#11-same-build-boundaries).

## Context

The versioned-envelope decision put an Envelope on every JSON boundary and
treated "same-build" as insufficient proof for a current-only lineage. Two
kinds of debt followed:

- Boundaries whose writer and reader always come from one build artifact
  still carried `schemaVersion`, version-numbered names (`…V3`) and version
  changelogs. Examples: the Local Preview, resolver, detail and Tavern apply
  Worker messages, loaded through Vite `?worker` imports with hashed URLs; the
  Workshop deployment manifest, written and read in one tooling run; and the
  built-in entry registry, generated and imported by Card Data alone. No stale
  peer can reach these readers, so their versions detected nothing, and each
  shape change paid for a version bump, frozen-fixture registration and
  history prose.
- Historical readers whose bytes had expired stayed indefinitely because the
  rule named what evidence to record but not that removal should follow it.
  Examples: Applause flat v1 and weekly v2 responses (Runtime Cache, at most
  15 s, v3 written since 2026-08-07), Share v1 (Redis, 30 days, v2 written
  since 2026-07-16), and the Auth `:v1` sign-in channel and session keys.

## Decision

1. A same-build boundary carries no Envelope, `schemaVersion`, version-numbered
   names or version history. It still decodes from `unknown` with its Zod
   schemas and registers no lineage. The proof is that no byte can outlive or
   leave the build artifact; browser or HTTP caches, cross-deployment API
   calls, other-origin frames, Workflow/Queue payloads, stores, CDN releases and
   external consumers all disqualify it.
2. A historical reader is removed once its lineage row records the last
   Production or Scripts writer of the version, the elapsed storage or
   in-flight bound, and the straggler's failure behavior. Durable stores
   without that evidence keep their readers; retirement never rewrites stored
   bytes or shipped migrations.

## Consequences

The same-build Workers, the deployment manifest and the built-in entry registry
drop their envelopes. Expired Applause, Share, Auth, term-summary and review
decision readers are removed, with the evidence in each owning README's
"Wire lineages" row. Boundaries that later gain a durable or cross-release
path start a v1 lineage at that change.
