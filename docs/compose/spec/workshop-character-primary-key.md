---
feature: workshop-character-primary-key
status: delivered
updated: 2026-09-10
branch: preview-cf
commits: 8497f85b19aca235fac3337dadf0fae26db46a4f..410e9310ec28bcf729a44d7e5be4bf8a558afffe
---

# Workshop Character Primary Key

## Report

**What was built** — Character creation, conversion and completed name editing
default the current nonempty name into primary worldbook keys through one shared
Authoring helper. Exact duplicates are removed in existing order. Existing keys
are preserved; there is no previous-name tracking or deletion policy. The editor
uses its existing blur and save flow, and subsequent manual key editing remains
available. No schema, dependencies, migrations or save-state APIs were added.

**Verification** — Final focused Vitest command:
`pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/authoring/domain/entry-mutations.test.ts src/modules/authoring/ui/editor/entries/EntryWorkspace.test.tsx`
passed 2 files / 53 tests. `pnpm --filter @daoyuan/workshop typecheck` and focused
ESLint on the four edited TS/TSX files passed. `pnpm validate:module-boundaries`
passed for 3,984 production sources; subsequent corrections did not change
imports. The final implementation commit's `pnpm check:affected` hook passed
42/42 tasks (37 cached), including fresh Workshop typecheck, lint, 548 unit-test
files / 4,561 tests, and Workflow suites. `git diff --check` passed. Independent
re-review passed user/spec compliance, correctness, consistency and complexity
with no remaining findings. Browser E2E and full builds were not run.

**Journey log**

1. Kept default key insertion in the existing Authoring mutation owner, avoiding
   schema changes or a generic normalization/save-recovery mechanism.
2. Name completion uses blur so partial input does not become extra keywords.
3. Independent review removed an unrequested previous-name replacement policy;
   the final operation preserves existing user-authored keys and adds only the
   current name, with exact deduplication.

## [S1] Problem

Authors can forget to include the current character name in primary worldbook
keys, preventing a name mention from activating the entry.

## [S2] Design

- Default the current nonempty, trimmed character name into primary keys on
  creation, conversion to character, and completion of name editing. Deduplicate
  exact strings in first-occurrence order, preserving other keys and all other
  fields. Ordinary worldbook and regex entries do not receive name keys.
- On completed renames, only add the current name and deduplicate. Do not track
  previous names or infer which existing keys to delete. The existing input's
  blur event completes editing, so partial keystrokes are never added as keys.
- Reuse one small Authoring-domain helper and the existing editor/controller.
  This is default authoring assistance: users may subsequently edit/remove keys.
  Do not enforce a new invariant on every save or extend save recovery/state APIs.
- Add an explanation to the existing character-name help. Existing validation
  limits continue to apply without silently truncating other keywords.
- Draft/API schemas and decoders, frozen submissions, published artifacts and
  independently released Scripts consumers keep their current contracts. Merely
  opening an older draft does not write data; no bulk backfill is performed.

## [S3] Out of Scope

No name history, prior-name replacement policy, generic normalization framework,
new validation rule, schema migration, runtime matching change, push or deployment.

## Tasks

- [x] T1: Add regressions — acceptance: creation, conversion and completed rename tests expose missing/current-name or duplicate-key behavior (covers: S2).
- [x] T2: Implement the default — acceptance: current name appears once; completed renames preserve existing keys without tracking previous names or adding partial names; ordinary entries and subsequent manual key edits retain existing behavior (covers: S2; depends: T1).
- [x] T3: Verify and independently review — acceptance: focused tests and applicable checks pass; independent review confirms correctness, consistency and proportionate complexity (covers: S2; depends: T2).
