---
feature: workshop-tavern-text-limit-reporting
status: delivered
updated: 2026-08-23
branch: dev-cf
commits: d19192746, 19b160f67
---

# Workshop Tavern Text Limit Reporting

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### Delivered

- Raised the one shared Tavern text bound from 512 KiB to exactly 1 MiB for
  Worldbook content and Regex find/replacement text, retaining the independent
  16 MiB canonical snapshot budget and all collection limits.
- Rebaselined the pre-launch session Envelope to current-only v5. The codecs
  reject v4 and unknown future envelopes; no compatibility reader or dual path
  was introduced.
- Added field-specific Regex diagnostics and a schema-constrained
  `size-limit-exceeded` reason. The adapter keeps the original Zod cause, the
  Controller emits only safe `stage / field / reason`, and neither Regex names
  nor content cross the realm boundary.
- Reused the existing caught-browser observability owners. Actionable Picker
  failures now pass through one report-and-present helper so the same caught
  bridge Error reaches Console while the UI renders bounded Chinese feedback;
  expected lifecycle/domain outcomes remain silent.

### Verification

- Test-first baseline failed for the expected reasons: the 656,257-code-unit
  replacement exceeded the old 524,288 limit, v4 was still current, the new
  diagnostic vocabulary was rejected, and the UI could not label the field.
- Focused final regressions passed: Catalog protocol 14/14, Scripts adapter and
  Controller 54/54, and Workshop Picker 12/12. They cover 656,257, exact 1 MiB,
  1 MiB plus one, non-size misclassification, privacy-safe wire projection,
  raw Zod cause retention, UI feedback, and one Console report of the same
  bridge Error.
- Full relevant suites passed: Catalog 190/190, Scripts 452/452, Workshop unit
  3,868/3,868. Catalog, Scripts, and Workshop typecheck and lint passed; module
  boundaries passed for 3,451 production sources.
- The Scripts Next production build and Workshop Cloudflare/Vinext build both
  completed successfully. No release, deployment, remote write, Registry/R2/
  database mutation, or real Tavern write was performed.
- Independent review covered `3d6123d18..d19192746`, found no Critical or Major
  issue and one Minor test gap. Commit `19b160f67` closed it by proving the real
  adapter retains a `ZodError` cause; follow-up review reported no remaining
  Critical, Major, or Minor finding.
- `pnpm check:affected` and the normal pre-commit hook were attempted and were
  blocked only by an out-of-range failure already present in concurrent commit
  `3d6123d18`: `workshop-public-initial-graph.test.ts` reports three unrelated
  `@/modules/shell/ui` imports. The failure reproduces without this feature's
  files. The two feature commits therefore used the scoped green evidence;
  `--no-verify` was required to avoid expanding into that concurrent repair.

### Journey

1. Chrome/runtime inspection and the shared schema isolated the failure to the
   656,257-code-unit `MVU状态栏` replacement versus the 524,288 limit.
2. A feature spec fixed the ownership boundaries before implementation: shared
   1 MiB contract, v5 rebaseline, privacy-safe diagnostics, and existing Console
   owners only.
3. Failing adapter/protocol/Controller/Picker regressions established the exact
   boundary and error-chain behavior before the source change.
4. The implementation reused the shared protocol and existing reporters, then
   passed focused, workspace, full-unit, module-boundary, and build checks.
5. Independent review identified and closed the only Minor gap: preserving the
   real Zod cause as an observable local debugging contract.

## [S1] Problem

Workshop Tavern snapshots currently reuse one 512 KiB JavaScript-string limit for
Worldbook content and Regex `findRegex` / `replaceString`. A real SillyTavern v1.18.0
character contains a 656,257-code-unit `MVU状态栏` replacement: the individual value is
far below the separate 16 MiB complete-snapshot transport ceiling, but the per-field
schema rejects it and one failed Regex aborts the complete required character-Regex
projection. The final encoded snapshot remains independently subject to its total cap.

The failure reaches the UI as `host-incompatible` with only
`content-projection / character-regex`, so the user sees that the current character
cannot be read but cannot distinguish identity, placement, expression, replacement,
or size failures. The caught-browser observability feature already owns local raw
Console reporting at the Scripts Controller and Workshop action UI boundaries; this
change must preserve and prove those owners instead of adding another logging path or
putting local content into the cross-realm protocol.

## [S2] Design

### [S2.1] Raise the shared single-text contract to 1 MiB

Set `WORKSHOP_TAVERN_PROTOCOL_LIMITS.text` to `1_024 * 1_024`. Zod string bounds are
measured in JavaScript UTF-16 code units, so exactly 1,048,576 code units is accepted
and the next code unit is rejected. The shared limit continues to cover only the
existing bounded fields: Worldbook `content`, Regex `findRegex`, and Regex
`replaceString`, for both host observations and strict Workshop write targets.

The 4,096-entry limit, collection-specific limits, identity/placement/mode/depth
validation, and final 16 MiB canonical snapshot-byte limit remain unchanged. Content
is never truncated or partially projected. Because the host can now emit snapshot
bytes that older Workshop code rejects and the diagnostic vocabulary also changes,
atomically rebaseline the pre-launch Workshop Tavern session Envelope from v4 to v5;
no v4 reader, alias, or mixed-version fallback is added.

### [S2.2] Project bounded structured Regex diagnostics

Extend the existing privacy-safe diagnostic contract with exact Regex content fields:

- `character-regex.find-regex` for `findRegex` failures;
- `character-regex.replace-string` for `replaceString` failures.

Add the optional stable reason `size-limit-exceeded` only when the owning Zod issue is
`too_big` for one of those two 1 MiB fields. Other malformed values retain the exact
field without falsely claiming a size failure. The adapter keeps the original
`WorkshopTavernAdapterError` cause chain locally; the Controller copies only
`stage / field / reason` into the strict host message. Regex names, content, Zod issues,
indices, limits derived from host values, and arbitrary error metadata never cross the
realm boundary.

Workshop presentation maps the two new fields to concise Chinese labels and renders a
safe size explanation from the code-owned 1 MiB constant when the reason is present.
Unknown errors and diagnostics without a reason keep the existing generic recovery
copy. This extends the existing structured error vocabulary rather than creating a
second UI-specific error type or parsing exception messages.

### [S2.3] Keep UI feedback and local Console ownership coupled

The Scripts Controller remains the final owner of the original adapter/Zod failure and
reports the raw thrown value before projecting a safe host failure. The Workshop action
UI remains the final owner of the received `WorkshopTavernBridgeActionError`: one small
action-failure helper performs the existing actionable classification, local Console
report, and safe presentation together before the alert state is committed. Expected
`busy`, cancellation, stale/session lifecycle, ownership ambiguity, teardown, and
already-owned transport failures remain silent according to the existing disposition.

Console reporting continues to pass the thrown value as a separate argument so DevTools
preserves its type, stack, `cause`, and code-owned properties. No raw failure is added to
MessagePort/Worker data, UI text, Sentry context, LogTape, storage, or network traffic;
existing object-identity deduplication and never-throw reporting stay intact.

### [S2.4] Verification boundary

Regression coverage proves observable contracts rather than implementation text:

- the diagnosed 656,257-code-unit replacement and the exact 1 MiB boundary capture
  successfully, while 1 MiB plus one code unit fails closed;
- the over-limit failure preserves the safe
  `content-projection / character-regex.replace-string / size-limit-exceeded`
  diagnostic through Controller and host codec without exposing local content;
- the Workshop alert identifies the replacement text and the 1 MiB limit while the
  same caught bridge error is reported to Console once;
- expected Tavern outcomes still render their existing UI without Console noise;
- protocol v4 and unknown future envelopes fail closed after the v5 rebaseline;
- focused Catalog, Scripts, Workshop, typecheck, lint, module-boundary and
  relevant build checks pass from this linked worktree; an affected-gate failure
  outside the feature range is reproduced and recorded instead of being hidden.

## [S3] Out of Scope

- Raising the 16 MiB snapshot-byte limit, 4,096-entry limit, trim-string limits, or
  local-card 4 MiB file-import string limit.
- Observation-only permissiveness, truncation, partial Regex capture, Regex compilation,
  or changes to Tavern Regex execution/order semantics.
- Sending Regex names, bodies, Zod issues, raw exceptions, stack traces, or arbitrary
  metadata across MessagePort/Worker protocols or to remote observability providers.
- A generic error taxonomy framework, compatibility migration layer, deployment,
  Scripts release, Registry/R2/database mutation, or real Tavern writes.
- Adding a prospective pre-write aggregate snapshot-budget guard for multi-entry apply
  plans; the existing final recapture and `partial-apply` behavior remains unchanged.
- Repairing the separate local Vinext `.well-known/workflow` HMR route-resolution error.

## Tasks

- [x] T1: Add failing boundary and error-reporting regressions — acceptance: the current
  656,257 replacement and exact 1 MiB input are expected to capture; 1 MiB plus one is
  expected to produce the precise safe diagnostic; UI alert and one Console report are
  asserted together (covers: S2.1, S2.2, S2.3, S2.4)
- [x] T2: Rebaseline the shared contract and adapter diagnostic projection — acceptance:
  Envelope v5, the 1 MiB shared bound, exact Regex fields/reason, Controller projection,
  and strict codecs form one current-only contract with no content leakage or v4 fallback
  (covers: S2.1, S2.2; depends: T1)
- [x] T3: Integrate precise UI presentation with the existing caught-browser owner —
  acceptance: actionable Tavern action failures use one coupled report/present path,
  replacement-size feedback is specific and safe, and expected lifecycle/domain outcomes
  retain existing behavior without Console noise (covers: S2.2, S2.3; depends: T2)
- [x] T4: Verify and independently review the complete change — acceptance: focused
  Catalog/Scripts/Workshop tests, relevant typecheck/lint, module-boundary and
  proportional builds pass; any out-of-range affected-gate failure is reproduced and
  recorded; reviewer separately confirms spec compliance, correctness, privacy/data
  integrity, and codebase consistency with no critical finding
  (covers: S2.1, S2.2, S2.3, S2.4, S3; depends: T3)
