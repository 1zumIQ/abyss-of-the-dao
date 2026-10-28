# ADR: Decouple Workshop lineages from entry kinds

> Status: Accepted (Option A, chosen by the user) and implemented.
> Date: 2026-10-27.
>
> Specification: [Workshop entry-content contract and kind ownership](../compose/spec/workshop-entry-content-contract.md).
>
> Evidence: `git diff 9ff6facc7 f21bef889` (native Tavern Helper script entries,
> local and undeployed) and a TypeScript AST count over both trees, recorded in
> the specification's measured baseline.
>
> Amends: [schema evolution](../architecture/schema-evolution.md#24-entry-content-tag-and-down-level-emission)
> (an open nested reference through an in-band version tag, and registered
> down-level emission), the `CONTRIBUTING.md` writer rule and the
> [capability boundaries](../architecture/capability-package-boundaries.md#entry-kind-behavior). Builds on [workspace-owned boundary registries](./2026-10-25-workspace-owned-boundary-registries.md)
> and [capability packages](./2026-10-24-capability-packages-and-domain-consolidation.md).

## Context

Adding the `script` entry kind gave 29 versioned lineages a new version. Each
restates a closed `worldbook | character | regex | script` union, a kind enum, a
per-kind count or order field, or pins a nested lineage that did. Only three of
them (host snapshot, host messages, Installation Ledger) interpret entries
differently per kind. The change touched 227 production source files: 65 only to
rename version-suffixed types, 30 to define new contract versions. It added 102
narrowing sites and 65 restatements of `'script'` in production code and 118
references to the per-kind field `scriptOrder`.

Facts about entries are restated across owners: the entry label in four
capabilities, archive path prefixes in four places, the kind-to-order-group map
in four, the "no scripts" legacy normalizer in at least nine, and the `.dymod`
Manifest v1 and ReleaseDocument entry schemas twice inside Domain. Four frozen
wire versions read the live `WORKSHOP_ENTRY_KINDS` list, so a fifth kind would
silently widen them.

Because writers emit only the current version, a kind addition became a
deployment event for content without that kind. Two one-off writers followed:
frame v1/v2 chosen by "plan names a script" and Index v4/v5 chosen by "a release
counts scripts". Manifest/ReleaseDocument and the Ledger have no such writer, so
the script deployment holds every approval and cannot roll Scripts back after
installations.

## Decision

1. **One versioned entry-content contract (EC)** in
   `packages/domain/src/entry-content/` owns the kind vocabulary, each kind's
   released and Draft content schemas, and per-kind contract facts (order group,
   archive path, label, local ID, default switch, resource class). Each EC
   version is frozen. EC v1 is the shipped vocabulary; EC v2 adds script. A new
   kind or a field change in one kind is a new EC version and nothing else.
2. **Lineages carry an in-band EC tag** (`contentVersion`) beside an EC-owned
   collection fragment (`entries`, `entryOrder` keyed by order group) or per-entry
   kind references, and never restate kinds. The tag is canonical: the lowest EC
   version that represents the collection exactly, computed by EC. Readers verify
   hashes and signatures first, then EC normalizes once; unknown tags fail closed
   with a finite reason. This is the only open nested reference frozen schemas may
   make, and schema evolution records it with EC's reader range.
3. **Aggregates isolate members.** The Registry Index, publication source and
   Registry HTTP key counts by kind and carry a per-release tag, so a reader that
   does not know a release's tag marks only that release unsupported.
4. **Per-kind behavior lives with the capability that implements it**, in one
   typed table per capability keyed by the kinds it supports (`satisfies
   Record<…>`), with each kind's implementation in its own module. EC facts
   replace restated facts. There is no cross-capability registry object, runtime
   registration or plugin system. Script Review stays a sibling; nothing here
   depends on it.
5. **One older-version emission policy.** A lineage may register a shipped
   version for a supported reader that cannot read the current one; the writer
   emits the lowest registered version that round-trips exactly through the
   lineage's own reader. One mechanism in `@daoyuan/schema/versioned-envelope`
   replaces the frame and Index one-offs and also registers Manifest and
   ReleaseDocument v2 and Ledger v2. Sealed replay never re-chooses.
6. **A blocking validator for registered entry-kind surfaces**, built on
   existing tooling: entry
   relations in the module-boundary graph (only registered kind-behavior areas
   may import the live vocabulary or per-kind entries; each workspace registers
   its own areas), a type-aware lint rule confining kind narrowing to those areas,
   typecheck exhaustiveness of behavior tables, a Database schema test that its
   kind constraints equal EC facts, and a forbidden edge to Script Review. The
   lint rule does not claim to detect an independently restated union or a carrier
   field declared outside EC; those remain explicit review gaps in the
   specification.
7. **Target change surface.** Simulating a dummy kind touches zero production
   files outside EC, Database and registered kind-behavior areas, modifies at most
   one existing EC file and adds no carrier lineage version. Pre- and
   post-refactor measurements are recorded with `pnpm report:change-surface` on an
   unpushed scratch branch.

### Unshipped script versions: Option A chosen

- **Option A (chosen): reshape before the script deployment.** Keep the
  script feature's version numbers and redefine their unshipped shapes in the
  tagged form, then deploy. Carriers bump for kinds for the last time;
  scriptless releases stay installable on earlier Scripts runtimes, so only
  script-bearing approvals wait; Scripts rollback stays safe for scriptless
  installations. Cost: script deployment waits for milestones M1–M3 and the
  real-host evidence for changed bytes is re-run.
- **Option B: layer on top after the script feature ships.** Deploy as designed,
  then add an EC-tagged version to each of 26 lineages with another Database
  version-gate migration and deployment sequence, keeping readers for the
  script-era shapes as long as their signed artifacts and Index history are
  reachable. Byte-neutral milestones land the same way.

### Implementation deviations

The implementation (milestones M0–M5, see the specification's §8) follows the
decision with these deviations, each recorded in the specification:

- Orderings stay flattened in each carrier's `ordering` as `<group>Order` keys
  instead of an `entryOrder` map; the tag fixes which keys a document may hold.
- The tag is not one canonical value everywhere: same-deployment carriers write
  the writer's current EC version, independent-reader lineages reach the lowest
  representable version through down-level emission, the trusted catalog tags
  the lowest version of its entries, and a verified ReleaseDocument keeps its
  signed tag.
- Host messages register no down-level version (v9 is always written).
- EC is one directory per entry (`kinds`, `kind-content`, `draft-content`,
  `facts`, index) rather than one file per kind and version, so a new kind
  modifies existing EC files.
- The validator is two exclusive Domain families (`entry-kind-behavior`,
  `entry-kind-host-abi`), a forbidden-import rule for Script Review and a blocking
  kind-narrowing lint calibrated to the exact live kind set; there is no report
  command.
- The post-refactor dummy-kind measurement missed the change-surface targets; the
  specification's §5.1 records the numbers and the causes.

## Consequences

Adding a kind changes EC, Database (when release-entry enum values change) and
the capabilities whose behavior changes, which the compiler lists. A new
installable kind still gives the Tavern host lineages new versions, because their
host semantics change; down-level emission keeps older pages and runtimes working
when the kind is absent. A Workshop rollback after a later kind leaves only
content using that kind unreadable.

Concurrent work separates: different kinds or capabilities touch different
modules and lineages. Concurrent kind changes serialize on the next EC version
number, by design.

Earlier Scripts runtimes still fail on the whole Index after the first
script-bearing release, because their v4 reader cannot isolate a release. That
cost is paid once, by this deployment. No reader is removed and no shipped byte,
migration, immutable release or frozen job is rewritten.

## Rejected alternatives

- **Status quo (each lineage pins the entry union).** Every kind or field change
  versions about 26 lineages, and frozen versions drift toward the live list.
- **Open string kinds without a version.** Bytes would change meaning as the
  vocabulary grows, and readers could not tell an unknown kind from corrupt data.
- **A central kind registry object or plugin system.** Creates the central file
  every change edits and a framework without a second implementation.
- **Capability negotiation instead of down-level emission.** Shipped runtimes
  cannot announce capabilities, so older bytes are still needed for them; it would
  add a protocol without removing the one-off writers.
- **Per-lineage content predicates for older versions.** They decide by kind
  presence instead of exact representability and miss cases such as snapshot
  v6's known-empty coverage, which v5 cannot express.
