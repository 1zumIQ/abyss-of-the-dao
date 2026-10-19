# ADR: Standardize versioned JSON envelopes and Zod codecs

> Status: Accepted
>
> Date: 2026-07-16
>
> Amendment, 2026-08-30: The blanket pre-launch breakage authorization in decision 7 was revoked by [Workshop post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md). The stable specification owns current compatibility rules.
>
> Stable specification: [Schema evolution](../architecture/schema-evolution.md)

## Context

HTTP, Auth, Redis, browser storage, and Widget artifacts used inconsistent handwritten schemas, exact-field readers, current-only readers, and TypeScript assertions over remote JSON. Historical decoding, extensibility, failure policy, and migration tests lacked a common model.

## Decision

1. Versioned JSON crossing trust boundaries uses `{ schemaVersion, data }`.
2. The pure runtime package `@daoyuan/schema` exposes generic codecs at `@daoyuan/schema/versioned-envelope` and well-formed Unicode at `@daoyuan/schema/text`; it owns no business schemas.
3. Business schemas follow domain/adapter ownership. Historical unions and migrations live beside the current schema.
4. Decoders accept supported history and return the current envelope. Encoders emit only the current version.
5. Zod objects allow compatible extra fields and strip unknown fields rather than requiring exact keys by default.
6. Redis Lua and TypeScript Zod decoders share fixtures and behavior.
7. The original pre-launch decision allowed breaking old readers without mandatory rollback compatibility. This authorization is revoked; shipped history now follows the stable post-launch lifecycle rules.
8. Architecture gates cover production app/package source and track boundary-value data flow. Only actual Zod schemas or versioned codecs remove untrusted status.

## Consequences

Evolution, defaults, and compatibility become explicit and testable. HTTP, Redis, Auth, browser storage, and Widgets share a version model. Wire/persistence migrations require codec and fixture maintenance. Lua needs an equivalent decoder, constrained by parity tests.
