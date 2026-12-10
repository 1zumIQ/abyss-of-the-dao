# Workshop Regex/script resource backfill

This runbook moves existing inline Regex and script bodies into entry-content
resources during one maintenance window, as the
[Regex and script reference assets](../compose/spec/workshop-regex-script-assets.md)
specification requires. Run it only for the selected target; each environment
has its own data, maintenance window and conversion evidence.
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
   package owner's private-blob space, an upload-response integrity check and
   activation. An equal active object of the package is reused. Synthetic
   intents stay open for 24 hours instead of the interactive hour, so their
   expiry cannot race a slow package's conversion.
3. In one transaction, converts Draft bases and entry slices to Draft v4
   references and reseals the Draft identity; replaces the bodies of frozen
   validation snapshots, submission candidates and release authoring snapshots
   with markers, keeping their version, hash and length; and records every
   owner's references. Objects that only a shadowed Draft base or slice held
   enter the existing GC handoff.

Packages and R2 uploads remain serial. Within each package, object planning
shares one transaction and live-object lookup, and activation shares another
transaction; synthetic uploads are attached with one update. GC selects only
unreferenced active objects in one lookup. The Cloudflare object API's single
PUT response supplies the ETag, which is compared with the uploaded bytes' MD5;
there is no full-object GET after uploading. SHA-256 remains the resource's
content-addressed identity. See the [upload API](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/objects/methods/upload/)
and [R2 ETags](https://developers.cloudflare.com/r2/objects/upload-objects/#etags).

An apply run reads each selected package's bodies once during capacity
preflight and retains its checked rows, resource identities, metadata and first
entry IDs for conversion. Before updating, it locks the Drafts and compares row
IDs, revisions, recorded hashes and lengths, including all Draft slices, without
fetching or serializing the envelopes again. Frozen records keep their existing
immutability guards outside maintenance. The maintenance window still requires
other writers and cleanup to be stopped as described below.

## Private-blob accounting and capacity preflight

Regex/script resources count only toward the owner's 128 MiB private-blob
space (`WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES`, enforced by
`workshop_profile_usage_private_blob_total_range` on
`unpublished_private_blob_bytes + private_blob_reserved_bytes`), never toward
the 8 MiB content quota. A historical resource is charged exactly like a new
upload: its canonical byte length, once per package and canonical body. A body
that the package already stores as an active object is reused without a
charge, and an object planned by an interrupted run was charged when it was
planned. A DLC's resources are charged to its creator. Objects that a formal
release references later left the owner's space once, through the forward
reconciliation `20261210022053_backfill_release_retained_private_quota`.

The plan step (without `--apply`) runs a read-only capacity preflight over
every package that still holds inline bodies. Per owner it adds the bytes
already charged (unpublished plus reserved) to the bytes of the distinct new
objects the conversion would create, and lists every owner whose projection
exceeds 134,217,728 bytes in `capacity.overCapacityOwners` with
`chargedBytes`, `newObjectCount`, `newObjectBytes`, `projectedBytes` and the
packages involved. Packages whose rows fail their checks are listed in
`capacity.unreadablePackages`; conversion fails them without storing anything.
A failed preflight makes the plan result `failed`.

`--apply` selects at most `--max-packages` packages first, then preflights only
that batch and refuses to start when it fails: the result is `failed`, the
receipt carries the batch's `capacity` report, and no
object, intent or row is written. This receipt's capacity report covers the
selected batch; use the full plan for the complete remaining projection. Later
packages are checked when selected by a subsequent run. Only package IDs are
inventoried across the remaining corpus, so resuming a bounded run does not read
every remaining package's bodies. Checked bodies are retained only for the
selected batch and released after each package; use a smaller batch to reduce
peak memory. Resolve each listed owner (for example by
removing unused private images) and plan again. During a run, a charge that
would still exceed the allowance fails its package with
`EntryContentBackfillCapacityError`, naming the owner and the bytes, instead
of a database range violation.

The command prints live, redacted progress to stderr and `output.log`: opening
the target, starting the plan or bounded apply, each completed package preflight,
each committed or failed package conversion, and the final summary. Package
lines include the package ID, completed/total count, elapsed milliseconds and a
failure reason when applicable. For example:

```text
[info] Opening Workshop preview entry-content backfill
[info] Preflighting and converting up to 100 package(s)
[info] Backfill preflight 1/2: <package-id> checked (42 ms)
[info] Backfill package 1/2: <package-id> converted (120 ms)
[error] Backfill package 2/2: <package-id> failed (80 ms): Upload failed
[info] Backfill finished: 1 converted, 1 failed, 1 remaining; capacity passed
```

Stdout still contains exactly one final JSON envelope, so redirecting stdout
to a result file keeps progress visible in the terminal.

## Resuming after a failed write

A package whose object write or activation failed keeps its rows unchanged and
leaves its newly planned objects with their synthetic uploads still processing.
Rerun the backfill; there is no need to wait for the 24-hour expiry or for cleanup.
The rerun resumes those objects under the same synthetic uploads' leases: it
repeats the serial content-addressed writes, activates the objects and readies the uploads,
without charging the bytes again. A planned object whose source is not a
processing backfill upload of the same owner and package before its deadline
is still reported as busy; it is released by the `asset_expiry` handoff once
cleanup resumes.

## Maintenance guards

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

Use the selected `preview` or `production` value for `<target>` throughout.

1. Announce the window. Existing Drafts receive a new content hash, so a
   passed validation that was not yet submitted becomes stale and must be run
   again.
2. Close authoring and new task admission through the Flagship flags, and let
   active uploads, validation runs, Script Review and publication settle. Pause
   cleanup consumers while references are backfilled. Closing the Editor alone
   is not sufficient.
3. Apply the forward migrations and deploy the reference-aware build:

   ```bash
   pnpm -s daoyuan db migrate --target <target> --apply
   ```

4. Plan, confirm `capacity.passed` is true, then convert in bounded runs
   until nothing remains:

   ```bash
   pnpm -s daoyuan db entry-content-backfill --target <target>
   ```

   ```bash
   pnpm -s daoyuan db entry-content-backfill --target <target> --max-packages 100 --apply
   ```

   Each run writes a receipt with converted and failed packages, rows and
   bytes per location, and created/reused objects and bytes.
5. Verify complete conversion and reference agreement. This checks every Draft
   and every marked validation snapshot, submission and release against its
   references:

   ```bash
   pnpm -s daoyuan db entry-content-verify --target <target>
   ```

6. Resume cleanup and task admission, reopen authoring after focused smoke
   checks (open a converted Draft, replace a Regex resource, validate and
   inspect a script source), and record the database size reduction and the
   unique object bytes and counts from the receipts with the acceptance
   evidence.

A failed verification keeps the window closed; rerun the backfill and verify
again. After conversion, a supported rollback must understand references; the
historical readers stay in place for marked frozen rows.
