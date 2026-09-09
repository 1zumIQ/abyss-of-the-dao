---
feature: workshop-character-primary-key
status: in-progress
updated: 2026-09-10
branch: preview-cf
---

# Workshop Character Primary Key

## Report

## [S1] Problem

Authors can forget to include the current character name in primary worldbook
keys, preventing a name mention from activating the entry.

## [S2] Design

- Default the current nonempty, trimmed character name into primary keys on
  creation, conversion to character, and completion of name editing. Deduplicate
  exact strings in first-occurrence order, preserving other keys and all other
  fields. Ordinary worldbook and regex entries do not receive name keys.
- On completed renames, replace the prior name key with the current name. Do not
  accumulate old names or partial keystrokes. The existing name input's focus and
  blur events delimit editing; no name history is persisted.
- Reuse one small Authoring-domain helper and the existing editor/controller.
  This is default authoring assistance: users may subsequently edit/remove keys.
  Do not enforce a new invariant on every save or extend save recovery/state APIs.
- Add an explanation to the existing character-name help. Existing validation
  limits continue to apply without silently truncating other keywords.
- Draft/API schemas and decoders, frozen submissions, published artifacts and
  independently released Scripts consumers keep their current contracts. Merely
  opening an older draft does not write data; no bulk backfill is performed.

## [S3] Out of Scope

No name history, automatic alias retention, generic normalization framework,
new validation rule, schema migration, runtime matching change, push or deployment.

## Tasks

- [ ] T1: Add regressions — acceptance: creation, conversion and completed rename tests expose missing/current-name or duplicate-key behavior (covers: S2).
- [ ] T2: Implement the default — acceptance: current name appears once; completed renames replace the prior name without losing unrelated keys or adding partial names; ordinary entries and subsequent manual key edits retain existing behavior (covers: S2; depends: T1).
- [ ] T3: Verify and independently review — acceptance: focused tests and applicable checks pass; independent review confirms correctness, consistency and proportionate complexity (covers: S2; depends: T2).
