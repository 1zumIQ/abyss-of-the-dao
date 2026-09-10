---
feature: workshop-tavern-admission-simplification
status: delivered
updated: 2026-09-10
branch: ui
commits: eff1a0e79598a6440a188a8cfc62a11a0c82dbac..32cfe225a3beacb08354846b1005f9f01cbec0ea
---

# Workshop Tavern admission simplification

## Report

**What was built** — Tavern admission now relies on the existing executable owner bridge and
operation data. Scripts no longer probes helper installation directories, extension types, or version
strings. Missing optional preset APIs preserve content capture with explicitly unknown execution
scope. Historical snapshot metadata remains decodable but does not generate admission findings or
artificially reduce content coverage.

Unselected optional builtin locator failures are advisory. Removed optional components no longer
carry obsolete blockers into the proposed verdict, and unavailable, unselected Regex implementation
groups do not prevent unrelated package plans. Joint UID/name matching, required/selected target
checks, signed artifacts, ownership, CAS and durable write confirmation remain intact. Production
TypeScript has 27 added lines and 151 deleted lines; no dependency, schema version, framework or
parallel checker was added. Independent review passed spec compliance, correctness, codebase
consistency and complexity, with no unresolved finding.

**Verification** — All commands finished before independent review:

- `pnpm check`: PASS, 56/56 tasks (51 cached on final run). Fresh Workshop suite: 552 files,
  4615 tests; workflow suites: 8 files/9 tests and Cloudflare 7 files/41 tests. The initial full run
  verified Scripts 63 files/736 tests, Wiki 246 files/1715 tests, Catalog Data 36 files/379 tests
  and module boundaries for 3985 production sources. Its two obsolete UI expectations were corrected
  before the final full PASS. Typecheck, lint and resolver WASM checks are included in the root gate.
- `pnpm --filter @daoyuan/catalog test:unit -- src/embed/protocol/workshop-tavern.test.ts`: PASS;
  this invocation ran the full Catalog suite, 48 files/335 tests.
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts src/modules/local-preview/ui/view-model/projection.test.ts`:
  PASS, 2 files/21 tests, including warning presentation and an available Tavern apply capability.
- `pnpm build:cloudflare`: PASS, 5/5 tasks (1 cached). Vinext reported non-fatal chunk-size and
  route-classification notices. `pnpm build:vercel`: PASS, 5/5 tasks (3 cached).
- `git diff --check`: PASS. Implementation commit's `pnpm check:affected` hook: PASS, 42/42 cached tasks.
- Independent review of the recorded commit range: PASS in all four required dimensions.

No real user Tavern/browser, live mixed-deployment E2E, remote writes, push or release was performed.
Deploy Workshop before Scripts; historical pages still need to load the updated consumer policy.
User worldbook files were not changed. Selected/required unavailable components remain blockers;
this delivery removes unrelated optional blockers without guessing identity or repairing user data.

**Journey log**

1. The running helper was contradicted by a directory-based installation probe; adjacent version
   predicates and metadata coverage amplified the same redundant admission model.
2. Tracing the actual owner bridge found that an optional preset read API was also required globally.
   Its existing operation-local failure handling already supported partial capture without a fallback.
3. Architecture §4.3 already specified target-scoped locator failure. Reusing component availability,
   proposal scoping and plan validation restored that behavior without a second matching algorithm.
4. Test-first failures isolated coverage, global diagnostic severity and the unavailable Regex-group
   materializer. Full verification then caught two UI fixtures still asserting the retired severity.
5. Review confirmed the bounded scope and net reduction; true write targets retain their original
   identity, ownership and persistence checks.

## [S1] Problem

Workshop already runs through the Tavern Helper owner bridge, but separately probes its installation
directory and environment version strings. A renamed installation or unavailable metadata can reject
an otherwise working host. The preview also promotes locator ambiguity in an unused optional builtin
component to a global blocker, even though component availability and mutation preflight already
protect the actual write targets.

## [S2] Design

This supersedes the global locator-blocking and environment-probe policy in
`local-preview-actionable-diagnostics.md`; its bounded evidence presentation and write-safety rules
remain applicable. The target-scoped behavior restores architecture §4.3 of
`docs/architecture/workshop-local-configuration-preview.md`.

- Admit the host through its existing executable bridge capabilities and decoded operation data.
  Remove optional helper installation/type and runtime-version probes and their preview diagnostic
  production. Do not replace them with inferred versions, installation aliases, a capability registry,
  or another admission framework. Keep actual Regex execution observations. Optional preset read
  capability is checked when reading it; its absence yields partial inspection scope rather than
  preventing bridge creation. Required mutation capabilities remain checked before use.
- Snapshot/host codecs and their historical readers remain unchanged. Scripts emits the existing
  unknown metadata values (`runtime: null`, `extensions: []`, corresponding coverage flags false).
  Workshop ignores historical runtime/extension metadata for admission and coverage presentation.
  Content and Regex execution coverage still describe the real inspection scope. Old Scripts snapshots
  remain readable by new Workshop; deploy Workshop first, then Scripts. No remote release is in scope.
- A builtin locator ambiguity is a warning about that component, not a global admission failure.
  Keep UID/name/content identity rules; do not guess ownership or strip third-party metadata.
  Preserve selected/required unavailable-component blockers and per-target identity checks. Scope
  selected-component diagnostics to the proposed selection so removing an optional unavailable
  component can recover. Unselected unavailable Regex implementation groups do not prevent unrelated
  package plans; selecting an unavailable group still fails before writing.
- Retain signature/artifact validation, controlled-resource ownership, resource bounds, supported wire
  version decoding, exact target checks, stale-source/CAS checks, and durable write confirmation.
  Their evidence protects a real operation or trust boundary and is not replaced by optimistic reads.
- Use regression tests at the existing adapter, actual-state, verdict, and plan owners. Prove that
  metadata mismatch and unrelated unavailable components no longer block valid operations, while
  actual missing host capabilities and unsafe selected/write targets remain rejected. Review the
  complete diff independently, including explicit complexity and duplication assessment.

## [S3] Out of Scope

Publication/moderation rules, authentication, deployment gates, production releases, new schemas,
user-file edits, automatic worldbook repair, UID-only binding, new dependencies, and unrelated UI
redesign are excluded. This work changes local Tavern admission and target-scoped preview checks.

## Tasks

- [x] T1: Remove redundant host metadata probes and admission — acceptance: working bridge captures and previews succeed with missing/renamed/old helper metadata; legacy snapshot codecs and actual execution checks remain valid (covers: S2).
- [x] T2: Scope builtin failures to the affected selection — acceptance: unrelated package plans tolerate unavailable unselected builtins; selected/required unsafe targets still fail before writes (covers: S2).
- [x] T3: Verify and independently review the integrated change — acceptance: focused tests, relevant checks/builds and complexity review have recorded outcomes, with no unresolved critical finding (covers: S2; depends: T1, T2).
