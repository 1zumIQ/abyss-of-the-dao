# ADR: Define capability packages and Domain ownership

> Status: Accepted
>
> Date: 2026-10-24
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

Base-card components and Mod/DLC participate in the same composition, validation
and Tavern interoperability rules. Their models, dependency resolution,
compilation and artifact verification require internal responsibility and runtime
boundaries, but not separate workspaces for Domain and Mod Content.

## Decision

A package may serve a single application. Package boundaries follow cohesive
business or infrastructure responsibility, explicit dependencies and independent
development ownership. Each package owns its implementation and relevant tests.
Application-specific capabilities do not need speculative generalization.

Name the game-content package `@daoyuan/content` and the source-data package
`@daoyuan/data`, replacing `@daoyuan/catalog` and `@daoyuan/catalog-data`
respectively. Alongside Content and Data, define six capability packages:

- `@daoyuan/domain`
- `@daoyuan/applause`
- `@daoyuan/previewer`
- `@daoyuan/editor`
- `@daoyuan/tavern-runtime`
- `@daoyuan/character-creator`

Domain owns the composition, validation and Tavern interoperability contracts
for base-card components and Mod/DLC. It includes Mod Content and owns
CardManifest definitions and rules: component identity and membership,
dependencies/conflicts, source bindings and integrity. Draft and signed release
models retain their distinct semantics within this package. Original inputs,
actual CardManifest data, generators, generated artifacts and loaders belong to
Data.

Content owns game content and its content-specific semantics. UI owns neutral
presentation primitives. Apps own delivery, environment/provider binding and
cross-capability composition. The [specification](../architecture/capability-package-boundaries.md)
defines the complete target responsibilities and dependency constraints.

## Goals

- Give each capability a clear owner and one source of truth for its state and rules.
- Keep application delivery concerns separate from business capabilities, without
  requiring multiple consumers or a package for every internal module.
- Support independent development and verification through explicit, acyclic
  package boundaries and runtime-specific entries.
- Preserve existing delivery units and [shipped contracts](../architecture/schema-evolution.md).
