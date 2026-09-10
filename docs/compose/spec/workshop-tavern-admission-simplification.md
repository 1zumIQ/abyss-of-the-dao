---
feature: workshop-tavern-admission-simplification
status: in-progress
updated: 2026-09-10
branch: ui
---

# Workshop Tavern admission simplification

## Report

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

- [ ] T1: Remove redundant host metadata probes and admission — acceptance: working bridge captures and previews succeed with missing/renamed/old helper metadata; legacy snapshot codecs and actual execution checks remain valid (covers: S2).
- [ ] T2: Scope builtin failures to the affected selection — acceptance: unrelated package plans tolerate unavailable unselected builtins; selected/required unsafe targets still fail before writes (covers: S2).
- [ ] T3: Verify and independently review the integrated change — acceptance: focused tests, relevant checks/builds and complexity review have recorded outcomes, with no unresolved critical finding (covers: S2; depends: T1, T2).
