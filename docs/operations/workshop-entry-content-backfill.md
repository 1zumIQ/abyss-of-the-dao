# Workshop Regex/script resource backfill

This runbook moves existing inline Regex and script bodies into entry-content
resources during one maintenance window, as the
[Regex and script reference assets](../compose/spec/workshop-regex-script-assets.md)
specification requires. Run it once per target, Preview before Production.
Every remote write needs explicit operator authorization and `--apply`.

## What the operation does

`daoyuan db entry-content-backfill` selects only rows that still hold inline
bodies, one package at a time, so an interrupted run resumes by running it
again. For each package it:

1. Checks every row against its recorded hash and length.
2. Stores each distinct canonical body once per package at
   `packages/{packageRecordId}/entry-content/{sha256}.json` in the private
   bucket, through the Assets upload lifecycle: a synthetic upload intent
   owned by the package's newest Draft, a planned object charged to the
   package owner without a quota check, a read-back SHA-256 check and
   activation. An equal live object is reused. Synthetic intents stay open
   for 24 hours instead of the interactive 3 minutes, so their expiry cannot
   race a slow package's conversion.
3. In one transaction, converts Draft bases and entry slices to Draft v4
   references and reseals the Draft identity; replaces the bodies of frozen
   validation snapshots, submission candidates and release authoring snapshots
   with markers, keeping their version, hash and length; and records every
   owner's references. Objects that only a shadowed Draft base or slice held
   enter the existing GC handoff.

Storage and conversion transactions set
`daoyuan.workshop_entry_content_backfill` locally; no application writer sets
it. While it is on, these guards are skipped for that transaction only:

| Guard | Normally prevents |
| --- | --- |
| `workshop_authoring_drafts_guard_update` | Rewriting a Draft's base envelope and identity outside a Draft save, including frozen Drafts. |
| `workshop_authoring_draft_slices_guard_write` | Rewriting entry slices outside a Draft save. |
| `workshop_validation_snapshots_update_guard` | Updating a sealed validation snapshot. |
| `workshop_validation_runs_evidence_update_guard` | Updating a finished run's evidence, including its submission candidate. |
| `workshop_validation_runs_execution_guard` | Changing a run outside the validation execution lifecycle. |
| `workshop_package_release_authoring_snapshots_guard` | Updating a release authoring snapshot. |
| `workshop_image_upload_intents_validate_insert` | Inserting an upload intent whose Draft is not in a live package, such as a soft-deleted one, or whose owner does not own the MOD. |
| Draft reference count trigger | Binding Draft references to a frozen Draft or one without its current editable allocation. |
| Validation snapshot reference guard | Binding references to a snapshot that already has runs. |

Check constraints and every other trigger stay in force. The backfill itself
checks each frozen row against its recorded hash and length before marking it
and keeps both columns unchanged.

A package that fails keeps its rows unchanged and is listed in the receipt
with its database cause. A body whose canonical resource exceeds the
entry-content limit (`WORKSHOP_ENTRY_CONTENT_MAX_BYTES`, 3,145,747 bytes: the
3 MiB authoring entry budget plus the resource's version tag) fails its package
before any object is stored, with a reason naming the entry, its kind and its
resource size. Authoring never admitted such a body, so it indicates a row
written outside the authoring gate; resolve it before rerunning. A synthetic upload whose conversion never committed
expires through the existing `asset_expiry` handoff once its 24 hours pass.

## Window procedure

1. Announce the window. Existing Drafts receive a new content hash, so a
   passed validation that was not yet submitted becomes stale and must be run
   again.
2. Close authoring and new task admission through the Flagship flags, and let
   active uploads, validation runs, Script Review and publication settle. Pause
   cleanup consumers while references are backfilled. Closing the Editor alone
   is not sufficient.
3. Apply the forward migrations and deploy the reference-aware build:

   ```bash
   pnpm -s daoyuan db migrate --target preview --apply
   ```

4. Plan, then convert in bounded runs until nothing remains:

   ```bash
   pnpm -s daoyuan db entry-content-backfill --target preview
   ```

   ```bash
   pnpm -s daoyuan db entry-content-backfill --target preview --max-packages 100 --apply
   ```

   Each run writes a receipt with converted and failed packages, rows and
   bytes per location, and created/reused objects and bytes.
5. Verify complete conversion and reference agreement:

   ```bash
   pnpm -s daoyuan db entry-content-verify --target preview
   ```

6. Resume cleanup and task admission, reopen authoring after focused smoke
   checks (open a converted Draft, replace a Regex resource, validate and
   inspect a script source), and record the database size reduction and the
   unique object bytes and counts from the receipts with the acceptance
   evidence.

A failed verification keeps the window closed; rerun the backfill and verify
again. After conversion, a supported rollback must understand references; the
historical readers stay in place for marked frozen rows.
