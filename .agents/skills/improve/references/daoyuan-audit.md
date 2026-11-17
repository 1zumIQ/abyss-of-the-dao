# DaoYuan audit guide

Use the owning docs for [current workspace ownership](../../../../docs/architecture/project-structure.md),
[package boundaries](../../../../docs/architecture/capability-package-boundaries.md#package-boundaries),
[test contracts](../../../../CONTRIBUTING.md#test-contracts), and
[schema evolution](../../../../docs/architecture/schema-evolution.md).

## Change surface and architecture

- Start with a representative routine change. When comparable PRs exist, their
  historical `Check` job change-surface summaries can point to recurring co-edits.
  Use the PR purpose, diff and current code to identify what actually forces those
  edits. A large PR or a frequently edited file is a lead, not a finding.
- Name the dependency, shared contract or duplicated rule that makes one change
  span owners, including any tests, tooling or registrations it pulls in. Show
  which edits would disappear with clearer ownership or a simpler path, and which
  are inherent to a shared contract. Compare removing or folding a layer with
  moving it; favor the option that reduces the next change's work.
- For database work, trace the path through the capability repository, transaction,
  storage schema and affected readers. Look for capability behavior that leaks into
  shared infrastructure. Use the owning docs to distinguish that coupling from
  required shared changes and preserve the existing transaction boundary.
- If claiming CI or hook savings, check Turbo task dependencies and inputs. Name
  which tasks should stay cached and which must rerun; verify the prediction when
  the refactor is implemented.

## Repeated validation

- Trace one value across the relevant path, including HTTP, cache, database and
  in-process handoffs where applicable. Name the authoritative schema, constant or
  rule, where it is applied, and what new guarantee each later check adds. Flag
  repeated parsing, serialization, reads or validation that adds no guarantee.
  State the observed cost or label the expected impact as unmeasured.
- For database checks, use the [schema boundary rules](../../../../docs/architecture/schema-evolution.md#1-boundary-inputs)
  to distinguish codec checks from SQL guarantees. Trace other writers, durable
  readers and shipped versions before recommending removal.

## Regression value and verification cost

- Tie each removal or consolidation to the CI or hook task that pays for the
  test. Compare failure modes and keep the cheapest check that still catches each
  real regression, including distinct integration or database behavior. Record
  the surviving checks and any remaining gap in the plan's test section.
