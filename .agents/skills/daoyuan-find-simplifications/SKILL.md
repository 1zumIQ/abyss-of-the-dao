---
name: daoyuan-find-simplifications
description: 'Use when working in the daoyuan monorepo to find non-obvious simplification candidates, write proposed ADRs under docs/decisions or update docs/architecture specs, add inline TODO/FIXME notes, audit or coalesce superseded decision/spec docs, or fold worthwhile simplification ideas from another PR or branch; especially for dead, duplicated, speculative, over-built, added-then-removed, or hand-rolled-where-a-dependency-exists surfaces.'
---

# Finding DaoYuan Simplifications

This skill helps turn a broad "find things to simplify" request into evidence-backed proposals recorded in `docs/decisions/` or `docs/architecture/`, removing or collapsing existing surface area. It is guidance, not a checklist: follow the code, keep judgment active, and prefer a few well-proven candidates over a pile of thin guesses.

## Start With Repo Context

- Read `AGENTS.md` first: authority, sources of truth, the delivery-unit and package rules, Workshop post-launch compatibility, implementation quality, testing quality, and local verification.
- Skim [docs/architecture/project-structure.md](../../../docs/architecture/project-structure.md) before judging anything under `apps/`, `packages/`, or `tooling/`. Simplifications that fight delivery-unit separation, zone/runtime boundaries, `@daoyuan/*` export rules, or generated-data contracts need extra evidence.
- Before touching persisted or cross-process JSON/API contracts, read [docs/architecture/schema-evolution.md](../../../docs/architecture/schema-evolution.md) and the ADR [2026-07-16-versioned-schema-envelopes.md](../../../docs/decisions/2026-07-16-versioned-schema-envelopes.md). Boundary data is treated as `unknown` and decoded with Zod; writers emit only the current version, readers explicitly migrate supported historical versions, and unknown future versions fail closed. A simplification must not weaken these gates.
- Workshop is released. Follow [post-launch compatibility](../../../docs/decisions/2026-08-30-workshop-post-launch-compatibility.md): keep shipped SQL and migration metadata immutable and append forward migrations; retain historical readers while durable bytes or independently released clients can reach them. Outside the first-party page refresh policy below, removing a reader requires its owner to record byte/reference reachability, retention or cleanup, deployment ordering, and failure behavior proving those bytes no longer reach a supported reader. Session scope, content hashes, or same-repository updates alone do not prove this.
- Apply the [first-party page refresh policy](../../../docs/architecture/schema-evolution.md#21-classify-lifecycle-before-compatibility) to transient page reads: old open pages and short deployment overlap alone do not justify duplicate endpoints or historical response readers. Trace persistence and independent consumers before applying this exception.
- Scan `docs/decisions/` and `docs/architecture/` for an owning ADR or spec before proposing anything that fights a recorded decision. Simplification precedent: [non-production-overdesign-trim](../../../docs/compose/spec/non-production-overdesign-trim.md) (11 hand-rolled CLI parsers collapsed onto `tooling/cli`/cac, shared test harnesses). [2026-08-13-workshop-database-consolidation-rebaseline](../../../docs/decisions/2026-08-13-workshop-database-consolidation-rebaseline.md) records an authorized pre-release cleanup, not permission to rebaseline shipped data or migrations.
- Treat these as intentional by default. Do not propose collapsing them as "low effort" unless the user explicitly overrides the constraint or new evidence beats the recorded rationale:
  - The five independent delivery units `apps/wiki`, `apps/workshop`, `apps/scripts`, `apps/check-ip`, `apps/notification-worker`, and the rule that app source is never imported across apps.
  - Apps may completely own their exclusive pages and features, with cohesive components, state, queries, styles and tests. Independent packages own shared capabilities or boundaries with concrete dependency, runtime, verification or maintenance benefits; consumer count alone is not an extraction or deletion criterion. Follow the [capability-package decision](../../../docs/decisions/2026-10-24-capability-packages-and-domain-consolidation.md). Keep each responsibility with its implementation and tests, without mechanically packaging pages or directories or splitting one owner across App and package. Preserve acyclic dependencies: packages never import App source, and cross-workspace imports use explicit `@daoyuan/*` exports rather than filesystem deep imports or root barrels.
  - The documented Cloudflare/Vercel platform forks and zone/runtime boundaries, including the fail-closed Workshop/Scripts enable flags (exactly `true`) and the rule that builds and deployments never publish CDN assets except an explicit `daoyuan scripts release --channel <preview|prod> --apply` or `daoyuan scripts publish --channel <preview|prod> --apply`.
  - Shipped schema, migration, and compatibility boundaries for Workshop, Scripts, Tavern, Wiki, and other released surfaces; preserve only the historical readers required by their actual lifecycle.
  - Removing an unused method, hook, or export inside a protected seam is still valid if it does not collapse the protected design.

## What Counts As A Strong Candidate

A strong simplification removes, folds, or demotes something real and has clear evidence that the current design costs more than it buys:

- A public `@daoyuan/*` export, route, API, config key, CLI flag, catalog field, Redis key, generated registry/manifest entry, or wire field has no production consumer.
- Tests or docs are the only consumers, and the behavior they pin is not load-bearing.
- Two representations mirror the same fact, especially across `packages/schema` envelopes, `packages/data` generated files, runtime config, Redis values, or database columns — doubly so when read-time cross-validation or triggers exist only to prove the copies equal.
- A seam has methods every implementation must support but no consumer uses.
- A package adds dependency or task overhead without a cohesive responsibility or a useful dependency, verification, or development-ownership boundary. A single consumer is not evidence of redundancy; inspect the production and tooling callers before proposing removal or consolidation.
- A feature implements speculative product generality: unused generalized hooks or config knobs, duplicated lifecycle/defensive machinery, state machines with unreachable states, or rollback paths for APIs nobody calls.
- An invariant, rollback path, set of expected outputs, or special-case test exists only to protect an unused API.
- Hand-rolled code reimplements what a well-maintained external package or a Node builtin at the engine floor already provides, and the swap would delete the implementation plus its dedicated tests.
- The simplified behavior may differ slightly, but the new behavior is still reasonable and easier to explain.

Thin candidates are usually not enough for an ADR: deleting one typo, running `knip` once, removing a documented platform fork or intentional package boundary, or flagging "this looks complex" without call-site proof.

## Survey Broadly

Use parallel subagents when the user asks for breadth or many candidates. Give each agent a domain and require evidence, not guesses. Useful domains for this repo:

- `apps/wiki`: auth/session/DPoP, catalog search provider, gallery and modal routes, applause, Cloudflare runtime, Redis scripts, route shells.
- `apps/workshop`: authoring, content and content-diff, client data plane, registry/resolution, review/publication, validation, moderation, identity, administration, workflows and cleanup queues, local preview/resolver, production access gate, database schema and migrations.
- `apps/scripts`: widget runtime, CDN tooling, release metadata, workshop registry wire.
- `apps/check-ip`: ip-badge module and WAF sync surfaces.
- `packages/*`: `auth`, `card-data`, `cloudflare-waf`, `config`, `content`, `data`, `domain`, `monitoring`, `rules`, `schema`, `search`, `ui` — exported seams, decoders, generators, and registries.
- `tooling/*`: non-deployed CLIs, dev scripts, verification (including `module-boundaries`) — anything duplicated with app/package code or an existing shared helper.
- Test and harness surface: vitest setups, provider harnesses, workflow step doubles, e2e fixtures, snapshots and generated expected outputs, duplicated helpers across `apps/wiki`, `apps/workshop`, and `packages/*`.

If subagents are unavailable, simulate the same breadth yourself. Do not let the first good candidate stop the survey.

Start with the largest production-code deltas. A broad simplification audit that stops after obvious unused symbols can miss the files where duplicated lifecycle or defensive machinery carries most of the cost.

## Audit Trust And Lifecycle Boundaries

For every defensive copy, freeze, validator, and callback capture, name where the value came from and who owns it next. Same-process typed service/provider calls ordinarily borrow readonly values; route parsers, config loaders, queues, registry or widget wire JSON, durable files, Workers, and Redis readers own or validate their data through the Zod boundary defined by `docs/architecture/schema-evolution.md`. Tests built around hostile getters, fake typed objects, callback replacement, or mutation after a same-process handoff are evidence of a potentially speculative contract, not automatic justification for keeping it.

For complex asynchronous code, draw the ownership graph and map each sentinel, readiness promise, cancellation path, disposer, and state flag to a distinct owner or transition. When several mechanisms mirror the same liveness or settlement fact, propose one transaction or lifecycle controller instead. Preserve separate machinery where it protects synchronous publication and rollback, callback containment, first-terminal-outcome arbitration, worker/process ownership, or dispose-to-quiescence.

## Hand-Rolled Code Versus A Dependency

Introducing a dependency is a valid simplification move, not a policy exception: `AGENTS.md` owns the bar (reuse mature maintained dependencies; do not add a dependency for trivial logic; register new external versions in the root pnpm catalog and declare them only in consuming workspaces). When surveying, ask of protocol parsers, framers, retry/backoff loops, glob matchers, diff engines, and similar infrastructure: does a well-maintained npm package or a Node builtin at the repo's engine floor already do this?

Prove a dependency-swap candidate like any other, plus:

- Read the hand-rolled implementation and name the exact surface the package covers; residual semantics the package does not cover count against the swap and stay in the proposal.
- Check the package's health honestly (maintenance, adoption, transitive footprint) and prefer builtins when the engine floor has them.
- Check `docs/decisions/` and `docs/architecture/` first: the `daoyuan` CLI layering (kernel and domains in `tooling/daoyuan-ops-cli`, the operation SDK in `tooling/cli`, the App declaration contract in `tooling/app-manifest`), the versioned envelope schema, the shared search provider, and the documented platform forks are settled — a swap that collapses one needs to beat the recorded rationale, not just cite the policy.
- Weigh net deletion: implementation plus dedicated tests plus docs, minus the glue that remains. A wrapper that relocates the same complexity is not a win.

## Prove Or Reject Each Candidate

For every symbol or behavior, classify consumers before writing:

- Production corpus: `apps/*/src`, `packages/*/src`, runtime scripts, loader/config paths, generated-catalog pipelines, and deployment configuration.
- Non-production corpus: tests, docs (including `docs/compose/spec` and `docs/todos`), e2e specs, snapshots, generated expected outputs, and comments.
- Ambiguous corpus: `tooling/*` (non-deployed by rule) and any example/smoke paths. Inspect usage before classifying.

Use `rg` first. Good searches include the exact symbol, export name, config key, route or wire string, method name with both `.name(` and `name(`, and generated file names. Then read the call sites. `pnpm validate:module-boundaries` proves cross-workspace import violations and `pnpm typecheck` catches removal breakage, but neither proves public-interface deadness; `rg` plus call-site reading is the primary evidence.

Reject or downgrade a candidate when:

- A production caller exists and the simplification would be a feature decision rather than a cleanup.
- The API is explicitly justified by `AGENTS.md`, a decision doc, or a hard-won defensive pattern, and the new evidence does not beat that reason.
- The removal would force unrelated churn without actually reducing the public API or required behavior.
- The idea is correct but tiny. Add a targeted TODO/FIXME instead of a decision doc.

## Coalesce Superseded Docs

Audit `docs/decisions/` and `docs/architecture/` when the user asks to reduce or coalesce docs, or when the simplification being implemented makes an owning doc obsolete. Do not expand every code-simplification survey into a repository-wide doc audit.

Retention follows the repo's own mechanics: ADRs stay in `docs/decisions/` and are marked `Superseded` or amended in place with a pointer to the current owner (see the `Superseded`/`Amended` statuses in existing ADRs); retain only useful operational or compatibility evidence from superseded implementation history in its current owning document. Do not create new development-log archives. Do not delete decision docs as part of a simplification unless the user explicitly asked for that housekeeping.

For each candidate chain:

1. Identify the current owner from shipped code, configuration, generated catalogs, package docs, newer ADRs and specs, and inbound links; dates and titles are discovery hints, not proof.
2. Classify the old doc as fully or partially superseded. Any surviving behavior, current contract, durable format, compatibility obligation, or independently current rejected alternative makes it partial. Rationale that can be transferred to the current owner does not by itself make supersession partial.
3. For full supersession, move every unique rationale, alternative, consequence, shipped verification evidence, and named coverage gap into the current owner. An inventory that only describes deleted implementation mechanics is not one of those decision facts.
4. Repair every inbound link, then mark the old ADR `Superseded` with a pointer (or archive stale implementation-history material) following the repo conventions above.
5. Search exact filenames, symbols, config keys, route strings, and wire strings after the edit. Keep partial supersessions cross-linked and current.

An added-then-removed feature is a common full-supersession case. Let the removal doc own the history only when the feature is absent from production code, configuration, schemas, durable or wire formats, migration, and compatibility behavior; no current documentation presents it as available; and no test exercises it as supported behavior. Removal rationale and tests that enforce absence may remain. Preserve why the feature originally existed, why that motivation no longer justified it, alternatives to full removal, the capability given up, conditions for reintroduction, and evidence that removal is complete. Old tests and implementation mechanics that verified only the deleted behavior are not current verification evidence.

Reject consolidation when the removal is only one transport, default, implementation, or presentation of a feature; when persisted data or compatibility handling survives; or when the removal doc does not yet carry enough rationale to prevent accidental reintroduction. A current negative design decision may legitimately need its own doc even though the removed implementation is gone.

## Write The Proposal Doc

Create one English file per durable proposal under `docs/decisions/yyyy-mm-dd-topic.md`, following the existing ADR format: `# ADR: <action-oriented title>`, then a blockquote with `> Status: Proposed` and Date/Evidence/Supersedes pointers, followed by `## Context` / `## Decision` sections. English is the repository development language; Chinese belongs only to explicitly localized user-facing content or original business data.

Prefer this structure, adjusting when the idea needs it:

- `## Problem` or `## Context`: name the current API, cite the relevant files, and state the consumer evidence. Separate production callers from tests/docs.
- `## Decision` / proposal: say exactly what to remove, fold, demote, or rehome. Include tests, docs, snapshots, generated-file cleanup, and schema or wire changes when relevant.
- `## What we give up` or the rejected-alternatives subsection: make the strongest counterargument legible.
- `## Acceptance criteria`: observable end state and gates.
- `## Risks`: public API changes, behavior changes, future product wants, and why the tradeoff is still reasonable.

When a proposal changes an architecture fact (workspace/package/zone/runtime boundaries, schema or contract rules), keep an unaccepted proposal in its ADR. Once accepted, the owning target specification may define the decision before implementation when explicitly requested, but must distinguish target ownership from actual workspaces and source layout. Update current implementation inventories only when the code has moved. Use `project-structure.md` for actual boundaries, `capability-package-boundaries.md` for accepted target ownership, `schema-evolution.md` for contract rules and the per-feature spec otherwise. Amend conflicting live ownership rules in related documents rather than adding a banner while leaving the contradictory rule operative.

Be concrete enough that an implementing PR can follow the trail. Avoid vague "simplify this package" ADRs. When a proposal overlaps an existing ADR or spec, consolidate the useful details into the existing one rather than creating a duplicate.

## Inline TODO Notes

Use inline TODO/FIXME only for small, local cleanups that are clearly useful but not durable design decisions. Durable cross-cutting TODOs belong in `docs/todos/` following that folder's existing status-metadata format.

- Name the smell with a stable tag, e.g. `TODO(double-default)` or `FIXME(unused-default)`, and keep the note short and actionable.
- Explain why it is safe to revisit and what action would simplify it.
- Do not add TODOs for speculative complaints or for behavior that needs an ADR-level decision.

## When Folding Another PR Or Branch

Diff the sibling branch against its base branch (the branch that PR targets, typically `origin/dev` or `origin/dev-cf`; confirm from the PR), not against the current PR branch, so you see its independent contribution. For each item:

- Port non-overlapping decision docs or TODOs that meet the quality bar.
- Consolidate overlapping material into the existing ADR or spec that owns the topic.
- Do not port duplicate or lower-confidence proposals just to preserve the count.
- Update the PR body so reviewers see the true candidate count and scope.
- Close the duplicate PR only when the user asked you to, or when you clearly own that housekeeping.

## Validation And PR Hygiene

For docs-only decision/spec work, run at least `git diff --check` and verify every relative link target exists. `pnpm lint` only lints TS/JS and e2e tooling here, not Markdown, so it is not a docs gate; run the narrowest relevant checks instead when a proposal touches code (per-filter typecheck/lint/test, and `pnpm validate:module-boundaries` when imports or boundaries move). There is no repo validator for `.agents/skills/` files: check the frontmatter, relative paths, and symbols in an edited skill by hand or with `rg`.

When opening or updating a PR, summarize:

- How many decision docs and architecture updates were added, consolidated, retained as partial supersessions, or marked `Superseded`/archived.
- How many inline notes were added.
- The main areas surveyed.
- What was intentionally excluded.
- Which checks passed.

For each consolidation group, name the old and current owners, state the evidence for full supersession, and explain why marking superseded or archiving is safe. If an added-then-removed scan finds no qualifying doc, report that result and the representative partial cases retained.

Use a draft PR while the survey is still expanding; mark ready only when the candidate set, review responses, and validation are settled.
