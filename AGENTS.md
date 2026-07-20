# Repository boundaries

## Authority

- For answer, review, diagnosis, or planning requests, inspect and report; do not change files unless asked.
- For change, build, or fix requests, make in-scope local edits and run relevant non-destructive checks without pausing for approval.
- Ask before external writes, destructive actions, paid operations, production releases, or material scope expansion.

## Sources of truth

- Before changing workspace, package, route, zone, or deployment boundaries, read `docs/architecture/project-structure.md` and `docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md`. Keep detailed architecture there rather than duplicating it here.
- Before Next.js work, read the relevant documentation under `node_modules/next/dist/docs/`.
- Before changing persisted or cross-process JSON/API contracts, read `docs/architecture/schema-evolution.md`. Treat boundary data as `unknown` and decode it with Zod; writers emit only the current version, readers explicitly migrate supported historical versions, and unknown future versions fail closed.
- Preserve existing URLs, APIs, auth/session behavior, Redis and generated-data contracts, Widget interfaces, DOM/CSS behavior, and public commands unless the request explicitly changes them.

## Architecture

- `apps/wiki`, `apps/workshop`, and `apps/scripts` are independent delivery units; never import app source across apps.
- Put runtime code in `packages/*` only when at least two delivery units consume it. Cross-workspace imports must use explicit `@daoyuan/*` exports; no filesystem deep imports or root barrels.
- `tooling/*` is non-deployed. Catalog inputs and generated data belong to `packages/catalog-data`; Widget runtime and CDN tooling belong to `apps/scripts`.
- Workshop and Scripts fail closed unless their enable flag is exactly `true`. Vercel builds and deployments must never publish CDN assets; only explicit `release:script:*` commands may do so.

## Implementation quality

- Prefer the simplest modern solution consistent with the current architecture and established framework or library best practices. Reuse the owning module, component, layout, and design language; improve structure, reuse, and maintainability with a small cohesive refactor instead of one-off patches, duplicate implementations, speculative abstractions, or over-design. Keep external behavior stable.
- For database access and migrations, schema validation, cryptography, serialization, and dependency or graph analysis, reuse existing repository capabilities or mature maintained dependencies instead of hand-rolling correctness-critical primitives. Do not add a dependency for trivial logic; register new external versions in the root pnpm catalog and declare them only in consuming workspaces.
- Mobile layout bounds must scale with the viewport or root font size: use `dvh`/`vh`, `%`/`vw`/`clamp()`, and `rem`/`em`. Do not use hardcoded `px` for mobile layout width, height, or padding.
- Keep custom CSS selectors semantic and flat, follow the existing BEM vocabulary, avoid Tailwind utility-name collisions, and merge shadcn classes with `cn()`.

## Local verification and release

- Use `pnpm dev` for all zones or `pnpm dev:wiki`, `pnpm dev:workshop`, and `pnpm dev:scripts` for ports 3000, 3001, and 3002. Before starting a server, reuse a matching process identified by `X-Daoyuan-Zone` when available.
- Run the narrowest relevant checks first; use `pnpm check` and `pnpm build` when the change crosses workspace, build, or deployment boundaries. Report what was and was not verified.
- `dev` deploys Vercel Preview; `main` deploys Production. Do not push, deploy, or run release commands unless the user explicitly requests that external action.
