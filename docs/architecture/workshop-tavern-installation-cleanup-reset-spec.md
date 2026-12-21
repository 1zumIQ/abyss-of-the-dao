# Workshop Tavern Installation Cleanup and Reset

Status: accepted; implemented as recorded in §10

This specification defines how Workshop removes an installation from
SillyTavern and how a user can reset the current character when the normal
resolver cannot be used. It covers the Workshop worldbook, Installation
Ledger, in-place replacements, character Regexes and Tavern Helper Scripts.

The specification follows [data modeling](./data-modeling.md),
[Workshop Tavern integration](./workshop-tavern-integration-v2.md), and the
[Registry and preview decision](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md).

## 1. Problem

A Workshop installation is rooted in a generated Workshop worldbook. The book
contains the Installation Ledger that identifies package releases, entry
ownership, Regex IDs, Script IDs and in-place replacement records. Regexes and
Scripts are stored separately in the character data. Core replacements can also
change entries in the character's primary worldbook.

Deleting only the generated worldbook removes the Ledger while leaving some of
the installed state behind. The remaining objects have no authoritative
installation record and can continue to execute. They can also conflict with a
later installation of the same package.

Two operations are required.

1. Normal deletion must restore the effects of the removed installation and
   remove objects that are no longer referenced.
2. Reset must remain available when normal resolution, Registry lookup or
   replacement planning is unavailable. It must restore the character card's
   core from the Card Manifest and then remove Workshop installation state.

Reset is a recovery operation. It does not attempt to preserve Workshop
customization or reconstruct a new package resolution. Reset is deliberately
decoupled from the Installation Ledger, Registry versions and package release
parsing. A damaged or missing Ledger must not prevent reset.

## 2. Terms and ownership

### 2.1 Installation unit

An installation unit is one readable Workshop worldbook with one valid
Installation Ledger. The Ledger is the authority for the packages and entries
installed by that unit.

### 2.2 Managed extension

A character Regex or Script is managed when its current host identity is the
identity recorded by an Installation Ledger. Names, source text and matching
IDs alone do not establish ownership.

### 2.3 Replacement

A replacement is an in-place change recorded in the Ledger. Its target is an
entry owned by a core card or by another package. Its declarations identify the
signed patch providers used to produce the effective body.

### 2.4 Shared reference

An extension or replacement provider is shared when another retained Workshop
Ledger references it. Removing one installation must preserve shared state.

## 3. Normal installation deletion

Normal deletion is part of the existing Registry-backed apply pipeline. It
must reuse the existing `resolvePlanReplacements` implementation and the
existing ReleaseDocument verifier. It must not implement a second replacement
merger in Tavern maintenance.

### 3.1 Inputs

The Previewer builds a deletion plan from the current Local Snapshot and the
pinned Registry generation. The plan carries the exact release evidence needed
by the verifier.

The plan includes the following data.

- source snapshot identity
- pinned Registry identity
- source and target package release identities
- verified ReleaseDocument evidence
- replacement targets to restore or reconcile
- Regex removals with exact captured identities
- Script removals with exact captured identities
- Workshop worldbooks to delete
- expected source Ledger identity and revision

The plan is immutable after preparation. Its hash covers every identity that
can affect the writes.

### 3.2 Preparation

Preparation performs the following steps in order.

1. Capture the current character once.
2. Verify the Registry snapshot and every ReleaseDocument once.
3. Confirm that the source Ledger still matches the captured installation.
4. Call `resolvePlanReplacements` with the existing `CaptureRecord`, verified
   evidence and `coreCardSource`.
5. Materialize core Worldbook, Regex and Script targets through the existing
   mutation builders.
6. Build a reference index over retained Ledgers.
7. Mark only unreferenced managed Regexes and Scripts for removal.
8. Compute the final plan hash and transfer only the evidence required by the
   prepared plan.

The preparation path fails before any write when a required ReleaseDocument,
Card Manifest original, managed object or exact source identity is unavailable.

### 3.3 Apply order

The apply order is fixed.

1. Preflight the current Ledger, core targets, Regexes, Scripts and touched
   worldbooks.
2. Restore or reconcile in-place replacement targets using the materialized
   `coreTargets` from `resolvePlanReplacements`.
3. Remove Regexes that are managed by the deleted installation and unreferenced
   by retained Ledgers.
4. Remove Scripts that are managed by the deleted installation and unreferenced
   by retained Ledgers.
5. Update character worldbook bindings.
6. Delete the generated Workshop worldbooks.
7. Perform a durable final read.

A write uses the existing mutation fence and write deadline. A failed or
unknown write stops the remaining plan and reports a partial apply. The plan
never deletes the Ledger before all required restoration writes have been
submitted and verified.

### 3.4 Normal deletion final readback

The final read must prove all of the following.

- Every replacement target equals the body derived by
  `resolvePlanReplacements`.
- Core Worldbook entries match the materialized replacement records.
- Core Regexes match their materialized records, including enabled state.
- Core Scripts match their materialized records, including enabled state.
- Every planned Regex removal is absent.
- Every planned Script removal is absent.
- Every deleted Workshop worldbook is absent.
- Every retained installation still has its expected Ledger identity.
- No retained installation lost a shared extension.

## 4. Current-character reset

Reset is an independent recovery operation. It does not use the normal package
resolver and it does not attempt to restore replacement declarations from
Registry releases.

The reset source of truth for the character core is the Card Manifest already
registered for the current card. The reset operation restores the card's core
records to that manifest before it removes Workshop installation state.

### 4.1 Scope

Reset includes only Workshop installations owned by or linked to the current
character. Other characters' Workshop worldbooks are excluded.

Reset removes the following.

- current-character Workshop worldbooks
- current-character Workshop Ledger records
- Regexes exclusively owned by those Ledgers
- Scripts exclusively owned by those Ledgers
- in-place replacement effects in the card core
- Workshop bindings to removed worldbooks

Reset preserves the following, unconditionally.

- chat messages and chat history
- user variables and Tavern Helper variable storage
- user-authored non-Workshop worldbooks
- third-party Regexes and Scripts without a Workshop marker
- non-Workshop character data
- files and storage owned by chat, user settings or unrelated extensions

A malformed object with no bounded Workshop marker is preserved. Reset may be
permissive about the contents of a recognized Workshop object, but it is never
permissive about the deletion boundary.

### 4.2 Reset preparation

Reset preparation is intentionally small and bounded. It does not wait for a
complete Ledger or a valid package parse.

1. Read the current character, its worldbook links and the bounded lists of
   character Regexes and Scripts once.
2. Resolve the current Card Manifest from the registered card identity when it
   is available.
3. Detect Workshop worldbooks, Regexes and Scripts using the marker rules.
4. Build one deletion set from those detected objects.
5. Derive Card Manifest restore mutations for core records when the manifest
   supplies an original.
6. Derive worldbook binding changes and worldbook deletions.
7. Hash only the character identity, bounded object fingerprints and deletion
   set needed for write preconditions.

A missing Card Manifest does not block artifact cleanup. It only means that
Card Manifest restoration is omitted and the result reports that core restore
was unavailable. A malformed optional marker field does not block deletion of
its containing Workshop object.

### 4.3 Reset apply order

1. Durable preflight of the character, bounded artifact collections and
   Workshop worldbook links.
2. Restore Card Manifest-owned core Worldbook entries, Regexes and Scripts
   when originals are available.
3. Remove detected Workshop Regexes.
4. Remove detected Workshop Scripts.
5. Remove current-character Workshop worldbook bindings.
6. Delete detected Workshop worldbooks.
7. Durable final readback of the deletion boundary.

The reset plan uses the same adapter mutation primitives as normal apply, but
it is a separate plan type with a separate operation name and confirmation
surface. Reset does not call the package resolver or import package content.

### 4.4 Reset final readback

The final read must prove all of the following.

- Card Manifest-owned core Worldbook entries equal their manifest originals
  when a manifest original was available.
- Card Manifest-owned Regexes equal their manifest originals when available.
- Card Manifest-owned Scripts equal their manifest originals when available.
- Every detected Workshop Regex in the reset set is absent.
- Every detected Workshop Script in the reset set is absent.
- Every detected Workshop worldbook is absent.
- Current-character Workshop links no longer name deleted books.
- Chat history, chat messages, user variables and unrelated user storage remain
  untouched.
- Non-Workshop objects captured outside the reset set remain present.

## 5. Preview and user interface

The maintenance UI has a separate Reset tab.

The Reset tab shows counts for:

- Workshop worldbooks
- core Worldbook entries to restore
- core Regexes to restore
- core Scripts to restore
- exclusive Regexes to remove
- exclusive Scripts to remove
- replacements to restore as part of Card Manifest reset

The normal Delete action shows the replacement restore count and the
exclusive extension removal count in its confirmation summary.

Reset uses a high-risk confirmation. The confirmation states that the current
character's card core will be restored to the Card Manifest and Workshop
installation state will be removed. It does not offer a package selection or a
replacement-preservation option.

## 6. Memory and performance requirements

The implementation must keep one bounded capture per operation. It must not
serialize the same worldbook, Regex collection or Script collection into
multiple intermediate objects.

Required constraints are as follows.

- Capture the character once per prepare or apply preflight.
- Reuse the captured raw values for mutation preconditions and final readback
  where the host contract permits it.
- Build ownership indexes with `Set` and `Map` in linear time over Ledger
  entries.
- Hydrate each ReleaseDocument at most once per Registry coordinate.
- Reuse the existing `resolvePlanReplacements` evidence closure and its
  `WeakMap` caches.
- Keep only the prepared mutation data and evidence required for the current
  operation. Release the read scope and transferred byte buffers as soon as
  the operation reaches a terminal state.
- Do not build a second full card or a second full replacement graph merely for
  UI preview. The UI receives bounded counts and identities.
- Keep reset independent of ReleaseDocument hydration so it remains usable
  when Registry evidence is unavailable.
- Do not perform a second semantic replacement analysis after
  `resolvePlanReplacements` has already produced `coreTargets`.

## 7. Failure and recovery rules

- Normal deletion performs no write when source identity, Card Manifest
  identity, Registry evidence or a required capture is unavailable. Reset has
  its separate recovery rule below.
- A mutation conflict stops the operation before the next write.
- An unknown host result is treated as a partial apply until final readback
  proves the result.
- A failed final readback leaves the operation in an explicit incomplete state
  and retains the failure diagnostic. It does not silently rebind or retry with
  a different source.
- Reset does not fall back to normal deletion when Card Manifest restoration
  is unavailable. It continues with bounded Workshop artifact cleanup and
  reports that core restoration was unavailable.
- Reset never deletes an object solely because its JSON failed to parse. A
  recognized Workshop container may be deleted despite malformed optional
  fields, while an object without a bounded Workshop marker is preserved.
- Reset never reads from or writes to chat history, chat messages, user
  variables or unrelated user storage.

## 8. Verification matrix

The implementation must include tests for these independent failure modes.

### Normal deletion

- restores a modified core Worldbook entry from verified ReleaseDocument data
- restores a modified core Regex and preserves its switch
- restores a modified core Script and preserves its switch
- removes an exclusive Regex
- removes an exclusive Script
- retains a Regex shared by another Ledger
- retains a Script shared by another Ledger
- rejects stale ReleaseDocument evidence before any write
- rejects a final Worldbook, Regex or Script readback mismatch

### Reset

- restores core Worldbook, Regex and Script bodies from Card Manifest originals
- removes every current-character Workshop worldbook
- removes exclusive managed Regexes and Scripts
- preserves third-party Regexes and Scripts
- preserves shared objects referenced by a retained installation
- continues artifact cleanup when the Card Manifest is unavailable
- continues artifact cleanup when a Ledger is missing or malformed
- deletes a recognized Workshop object with malformed optional marker JSON
- preserves chat history, chat messages and user variables
- preserves a non-Workshop worldbook, Regex and Script with similar names
- rejects a final core readback mismatch when core restoration was attempted
- keeps other characters' Workshop worldbooks outside the reset set

## 9. Non-goals

This feature does not provide a generic Tavern cleanup tool. It does not delete
third-party objects by name, infer ownership from display text, or repair an
unreadable installation by silently creating a new one.

## 10. Implementation

The following choices complete the specification where the code base needed one.

### 10.1 Normal deletion

- Delete on the current card's own installation hands off to Local Preview,
  which removes every installed package and built-in DLC with the ordinary
  package intents. The saved plan carries `retire: true` when its target
  installs nothing; plan V3 rejects `retire` on any other target.
- The host runs the ordinary apply: `resolvePlanReplacements` restores
  replacement targets, the target materialization removes the installation's
  Regexes and Scripts, and the final readback verifies the empty Ledger. Only
  then does the host unlink the Workshop worldbook, delete it and verify from a
  fresh capture that it is gone. The Ledger therefore outlives every write it
  records. A host that cannot delete worldbooks refuses the plan before any
  write.
- Maintenance Delete of any other Workshop worldbook deletes the book and the
  Regexes and Scripts that only its Ledger records. One Ledger reference index
  (`ledgerExtensionReferences`) serves this and reset.

### 10.2 Reset

- Wire: frame v3 `prepare-reset` names the inspection and may carry the card's
  published manifest; host v12 `reset-prepared` returns the counts of §5 and
  whether core restoration is available. `apply-maintenance` applies it and
  ends with `maintenance-result`.
- The Settings dialog reads the manifest from the pinned Registry Index
  through a loader the app shell injects. A failed read only omits core
  restoration. The host decodes the manifest and uses it only when it hashes to
  the card Scripts registers; core originals come from the card originals
  document.
- The deletion set is every Workshop worldbook that maintenance may delete and
  that the current card claims, or links while no other card claims it. Reset
  unlinks exactly those books. Regexes are recognized by a Ledger of the set or
  by the Workshop marker namespace; Scripts carry no marker and are recognized
  only through a readable Ledger. IDs recorded by any retained Ledger stay.
- The final readback also requires every Regex and Script captured outside the
  reset set to remain.
