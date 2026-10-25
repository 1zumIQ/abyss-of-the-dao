# ADR: Define capability packages and shared rule ownership

> Status: Accepted
>
> Date: 2026-10-24
>
> Amended: 2026-10-25 to give shared business rules an independent package.
>
> Specification: [Capability package boundaries](../architecture/capability-package-boundaries.md).
>
> Amends the package admission and ownership decisions in the [monorepo ADR](./2026-07-16-monorepo-turborepo-multi-zone.md).

## Context

Catalog combines game content with applause, Workshop artifacts, Tavern
protocols and opening presets. Wiki, Workshop and Scripts also contain cohesive
business capabilities whose ownership is broader than their delivery concerns.
The former requirement for two consuming applications makes consumer count a
constraint on architecture even when a single-app capability has a clear boundary.

Base-card components and Mod/DLC share models, composition operations and Tavern
interoperability contracts. These belong to one Domain package, including Mod
Content. Their business rules need a distinct owner: editing, import, publication,
preview, data generation and installation must share judgments while retaining
explicit differences in applicability, severity and historical compatibility.
Sharing an execution engine alone does not prevent consumers from duplicating
judgments or independently redefining their rulesets.

## Decision

A package may serve a single application. Package boundaries follow cohesive
business or infrastructure responsibility, explicit dependencies and independent
development ownership. Each package owns its implementation and relevant tests.
Application-specific capabilities do not need speculative generalization.

Name the game-content package `@daoyuan/content` and the source-data package
`@daoyuan/data`, replacing `@daoyuan/catalog` and `@daoyuan/catalog-data`
respectively. Alongside Content and Data, define seven capability packages:

- `@daoyuan/domain`
- `@daoyuan/rules`
- `@daoyuan/applause`
- `@daoyuan/previewer`
- `@daoyuan/editor`
- `@daoyuan/tavern-runtime`
- `@daoyuan/character-creator`

Domain owns models, protocols and foundational operations for base-card components
and Mod/DLC. It includes Mod Content, CardManifest definitions, Draft/Entry/Manifest
models, decoding, canonicalization, deterministic transformations, dependency
solving, resource analysis, compilation and archive operations. Draft and signed
release models retain distinct semantics. Schema-owned contract constraints and
historical decoding remain authoritative; shared rules reuse them.

Rules owns shared business judgments, structured diagnostics, scenario rulesets
and complete verification operations for this domain. This includes component
membership and integrity, dependency/conflict policies, publication constraints,
Tavern installability, artifact trust and closure, and opening/apply policies.
Rulesets own rule selection, order and severity. Consumers adapt facts and result
presentation without redefining judgments. Rules does not own unrelated applause,
authentication or notification policies.

Rules depends on Domain and the existing `@daoyuan/rule-engine`. Domain and Rule
Engine are independent foundations and do not depend on Rules or each other.
Rule Engine owns generic rule definitions/bindings, ordered execution and result
aggregation; it has no business-model dependency. Data owns original inputs,
actual CardManifest data, generators, generated artifacts and loaders, consuming
Domain definitions and the Rules entries needed for generation and validation.

Rules receives explicit inputs and preserves each trust boundary. Editor results
do not replace publication verification; publication verification does not replace
installation verification. Runtime adapters retain data acquisition, deadlines,
leases, persistence, localization, signing configuration and actual Host writes.

Content owns game content and its content-specific semantics. UI owns neutral
presentation primitives. Apps own delivery, environment/provider binding and
cross-capability composition. The [specification](../architecture/capability-package-boundaries.md)
defines the complete target responsibilities and dependency constraints.

## Goals

- Give each capability a clear owner and one source of truth for its state and rules.
- Prevent rule drift through shared judgments and explicit scenario policies,
  preserving the distinction between partial checks and complete verification.
- Keep application delivery concerns separate from business capabilities, without
  requiring multiple consumers or a package for every internal module.
- Support independent development and verification through explicit, acyclic
  package boundaries and runtime-specific entries.
- Preserve existing delivery units and [shipped contracts](../architecture/schema-evolution.md).
