# Workshop Regex and script reference assets

> Status: Native resources and the [EC 4 amendment](#ec-4-replacement-resources)
> are implemented in source.
>
> Date: 2026-11-03.
>
> Decision: [Manage Regex and script content as assets](../../decisions/2026-11-03-workshop-regex-script-assets.md).
>
> Amends the authoring and persistence requirements in
> [Workshop Authoring and Editor](../../architecture/workshop-authoring-editor.md)
> and [Workshop package scripts](./workshop-package-scripts.md). Their earlier
> implementation evidence does not establish delivery of this change.

## Purpose and scope

Treat every Regex and script entry's content as an immutable uploaded resource,
using the same lifecycle as images. Drafts, validation snapshots, submission
candidates and released authoring snapshots retain references and basic metadata
instead of copying the content into PostgreSQL JSONB. Creating a new package
version inherits those references.

This covers all Regex and script entries, including existing persisted content;
there is no size threshold. Worldbook, Character, README and CSS authoring retain
their existing behavior. Published `.dymod`, ReleaseDocument and Tavern
installation content remain complete and use their existing native entry schemas.

## EC 4 replacement resources

This extends the [entry replacement
decision](../../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md#private-storage-of-replacements).
Native file replacement and metadata edits apply only to existing `add`
entries. Replacement PUT updates only an existing `replace` entry and
preserves its `type` and `target`.

### Stored form

Use the existing entry kind's resource flag for both operations, regardless
of size. Worldbook and Character edits stay inline. For Regex and Script,
each entry binds one immutable private object through the existing
`EntryContentSourceV1`. Equal objects can share storage within a package.

| Operation | Stored authoring entry in EC 4 | Canonical private resource |
| --- | --- | --- |
| `add` | Existing type, operation, name, enabled, Regex local ID and source | Existing tagged native body, written at body version 3 |
| `replace` | `type`, `operation`, `target`, `source` | `{ contentVersion: 4, type, patch }` |

Derive the reference and resource from the Domain entry variants, source
schema and ordered JSON Patch schema. Keep the target on the reference.
The replacement shares its target's identity, switch and ordering slot.
The resource holds the complete operation array, including any tests.
Use the existing Draft and submitted patch constraints at their respective
boundaries. Preserve the EC 1–3 native resource readers and body vocabulary.
Use the existing content version tag to distinguish patch resources from
native bodies. Keep the native body vocabulary at version 3.

### Save and read

Keep the existing Replacement POST/PUT contract. After authorization and
revision checks, validate the edits against the exact verified original.
For a resource kind, prepare the canonical patch bytes on the server.
Recheck the actor's current authority under the Profile lock. Look up the
digest within the package before reserving bytes. Reuse an active object
without a new upload intent and verify it again under the Draft lock.
New objects share the native reservation, private write and attachment
machinery. Keep native import parsing and
metadata seeding specific to additions. The browser asset upload v1 stays
unchanged.

Perform object I/O outside the Draft write transaction. In the revision
CAS, bind the prepared object to the validated command through the existing
scope checks and the digest of the validated bytes. Check the stored
object's entry content version as well as its kind. Native attach and
import accept only native bodies, even when replacing an uploaded file.
Replacement commands accept only patch resources. Commit the reference and
settle any new upload together. A failed save leaves the Draft intact and
uses the existing upload expiry and cleanup paths.

Keep references in [all authoring records](#3-references-snapshots-and-new-versions).
Lists and review previews use the reference without fetching the patch.
Summary diffs compare `target` and `source.blobId`. Inheriting the same
object from a release leaves the comparison unchanged.

For editing, detailed review, validation and compilation, use the existing
batched resolver and integrity checks. Finish the Editor database read
before fetching private bytes. Verify the kind and operation, then
join the target and patch on the server. The Editor's initial RSC render,
single-entry GET v4 and WebMCP reads keep the full EC 4 replacement declaration.
Script Review must evaluate that declaration against its verified original
and review the resulting code under the existing owner-version rules.
Published archives and ReleaseDocuments carry the full declaration.
Private locators stay out of public content and Tavern.

Apply the existing resource byte limit to the canonical object. Independently
check the full declaration including its target, the effective entry and
the compiled package against their respective limits. During materialization,
count the canonical `{ target, patch }` bytes of each archive entry against
the existing incremental limits before reading the next batch, even when
entries share one object. Charge and retain objects under the existing
private resource rules.

### Compatibility and acceptance

Fold this into the first production EC 4 release. Keep the existing v4
authoring envelopes and their shipped EC 1–3 branches. The unpublished
inline Regex/Script replacement form needs no reader or production backfill.
The [historical migration](#5-versioning-and-maintenance-window-migration)
applies only to previously shipped inline native bodies.

- Trace a large Regex and Script replacement through the five stored
  locations. Verify that only references persist and that signed patches
  preserve operation order and values. Compare reviewed and installed code.
- Reuse an unchanged object across a new version without another upload
  or charge. Check that removing one reference leaves retained versions readable.
- Check stale saves, mismatched or missing resources and oversized edits.
  Fail the affected operation without losing the previous binding.

## 1. Authoring behavior

The Editor offers upload/import, replace, basic metadata changes, reorder and
remove for these entries. Creation requires a resource rather than an empty
editable content form. Reuse the existing native JSON import preview,
normalization and confirmation flow; an accepted multi-entry import creates one
resource per entry. Every resource is uploaded before the Draft changes; then a
single import command (entry command V3, `resourceAttachments` in file order)
creates the Worldbook/Character entries and attaches every ready upload in one
Draft revision and one transaction. A replacing import therefore clears the old
entries only together with all new ones: one expired, missing or otherwise
unattachable upload refuses the whole command and the Draft is unchanged. An
append skips the resources that failed to upload; the command itself is still
all-or-nothing. Each attached intent records the command fingerprint, so a
retried import replays its saved revision. Replacement accepts one entry of the
same kind.

| Value | Authoring behavior |
| --- | --- |
| Display name | Editable metadata; projects to Regex `scriptName` or script `name`. |
| Default enabled state | Editable metadata; projects to Regex `disabled` (inverted) or script `enabled`. |
| Order | Existing entry ordering operation and order groups. |
| Workshop `entryId` and Regex local ID | Existing managed identities; stable through replacement and new package versions. |
| Regex expression, replacement, trim strings, placement, depth and execution options | Resource content; change by replacing the resource. |
| Script code, `info`, buttons, `data` and export settings | Resource content; change by replacing the resource. |

On creation, seed the editable metadata from the imported native object. On
replacement, preserve the entry's identity, name, default enabled state and
position; changing metadata remains an explicit metadata operation, as with an
image replacement retaining its label/path. A replacement cannot change entry
kind. Script native IDs keep their existing host-locator semantics.

Store the complete normalized native content JSON in the resource. Its original
name, switch and Regex ID are import values, not a second mutable metadata
source. The entry reference owns the effective name, default switch and managed
identity. When materializing a native entry, apply exactly these fields to the
resource value through the owning kind implementation. All other fields come
from the immutable resource. A metadata change never rewrites or reads its body.

Replace the Regex/script field forms with resource details and replacement
controls using the existing asset UI and upload state. Remove their content
editors, field-specific file-to-editor imports and body-patch WebMCP operations.
Readonly source inspection may reuse existing presentation; it is not a second
editor. HTTP and WebMCP mutations enforce the same replacement/metadata contract,
so removing a form does not leave an alternate body-editing path. Worldbook and
Character keep their typed field editors.

Keep the existing script authoring availability flag and permissions; it now
governs script resource authoring actions. This change needs no additional flag.

## 2. Reuse the asset lifecycle

Extend `@daoyuan/assets` with typed Regex/script JSON resources. Reuse its
existing operations and persistence mechanisms rather than copying the image
workflow into a new content service or package.

| Responsibility | Reused implementation and required extension |
| --- | --- |
| Admission, reservations and expiry | Existing upload intent, owner/environment checks, deadlines and reserved-byte accounting; admit the JSON resource kinds. |
| Content preparation | Existing native JSON importer, normalization and entry-content schemas; prepare canonical JSON instead of running image normalization. Existing submission rules retain their authority. |
| Object storage | `@daoyuan/blob/workshop` and its R2 adapter; immutable writes, byte length, SHA-256 and existing repeated-write handling. |
| Attachment/replacement | Existing asset create/replace operation, Draft revision CAS, transaction and mutation coordinator; attach the JSON resource to its entry. |
| Lifecycle and deletion | Existing object/reference bookkeeping, expiry/GC handoff, cleanup queues, compensation, deletion execution and administrator recovery. |

Add the resource's object facts and complete reference relations at the existing
Assets/Database boundary. Share the applicable object identity, lifecycle and
upload fields; keep image dimensions, WebP metadata and image processing specific
to images. Physical table changes should follow that implementation, without
renaming or rebuilding unrelated image history just to obtain generic names.

Use the target environment's private R2 store for authoring source. Objects are
content-addressed within the package, for example
`packages/{packageRecordId}/entry-content/{sha256}.json`. Equal canonical resource
bytes in the same package reuse an object across entries, snapshots and versions.
Other packages retain their own objects. Preserve the existing environment and
package ownership checks when resolving a reference.

A deduplication hit reuses the existing ready resource binding in the same asset
create/replace transaction, without another R2 write or byte allocation. Reuse
an attached resource when possible. The JSON resource adapter must support an
object already referenced by other entries; image first-attachment constraints
(`referenceCount === 0` and one asset per Draft/object) cannot be applied to this
reuse path unchanged. Keep image behavior intact and make the needed adaptation
in existing asset persistence, retaining its authorization, revision CAS, object
locks and quota/reference bookkeeping. Reference changes maintain counts through
that bookkeeping, not through separate manual increments.

As with images, register the upload/planned object before writing bytes, then
attach only a ready object in the Draft transaction. A failed upload or abandoned
replacement leaves the previous reference intact and uses the existing expiry
and compensation path. Object reuse and attachment respect the existing deletion
claim/lease rules; they cannot attach an object while deletion owns it.

Use the existing private-resource reservation and canonical-byte quota machinery
for new uploads. JSON preparation uses its own bounded byte length; it does not
count against image normalization capacity or reserve image-transcoding headroom.
Inherited resources allocate no new upload bytes, and adding snapshot references
does not charge the same bytes again. Keep existing entry and package content
limits at their owning validation/build boundaries; storing a small reference
does not remove the materialized-content limit. This feature adds no separate
storage budget or configurable retention period.

A resource's canonical bytes are charged once per package object to the
owner's private image space (`WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES`, 512 MiB), and
the Draft content quota (16 MiB) counts only the stored reference document.
Regex/script bodies therefore no longer consume the content quota.

A released object stays private, because history reads and next-version
inheritance need it, but the platform retains it rather than its author. The
first successful formal release that references the object records its
`release_retained_at` and credits the owner's ledger once, in the finalization
transaction. Later releases, publication retries and Drafts that inherit or
reuse the object charge nothing; replacing it with distinct content charges the
new object. An object retained only by a Draft, a validation snapshot or a
submission keeps its charge, a failed or incomplete publication credits
nothing, and GC of a retained object releases no quota a second time. The
forward reconciliation `20261210022053_backfill_release_retained_private_quota`
applied this rule to objects released before it (#986).

Because the content quota no longer bounds them, materialization
admits each effective Regex/script body against the archive writer limits as it
is produced, before reading the next resource batch. Apply the reference metadata
before counting bytes, count every entry even when resources are shared, and keep
only a small batch of original resources cached. An oversized snapshot fails as
`runner_input_invalid` without loading the remaining resources. After
materialization, the `archive.payload-limits` rule (ruleset `2026-11-03.v1`)
enforces the complete payload budget over every entry kind, the README and
styles with the compiler's own writer limits:
`measureDymodContentExcess` compiles the submission publication will
compile and measures its files, manifest and archive, as
[release limits](./workshop-content-capacities.md#validation-measures-the-release)
describe, so validated content cannot fail the archive build on size. Validation and publication use the same incremental file
size check and limit owner, `DYMOD_ARCHIVE_WRITER_PROFILE`. Resource rewriting
bounds emitted URL bytes before serialization (shared Markdown definitions count
once), and compilation checks each completed file before retaining the next.

One resource is bounded by `WORKSHOP_ENTRY_CONTENT_MAX_BYTES` (6,291,475 bytes):
the authoring entry budget `WORKSHOP_ENTRY_SOURCE_MAX_BYTES` (6 MiB of canonical
`{ type, content }`) plus the exact 19 bytes the canonical resource adds with
its `"contentVersion":N` member at the widest frozen version. An entry is within
the authoring budget exactly when its resource is within this bound for
native additions. Replacement declarations also include their target. Upload
admission and canonical preparation use the values in
`@daoyuan/domain/entry-content/resource`. PostgreSQL keeps both lengths
positive and exact and binds the reservation to the declared length. Assets
checks the new charge against the locked balance when canonicalization
changes the size.

## 3. References, snapshots and new versions

The persisted authoring representation holds the entry identity, effective
metadata and resource reference. Continue using the existing asset source and
descriptor model for draft-private and inherited-release sources. New-version
creation and rejected-submission revision reuse the existing source inheritance
flows, retaining stable entry identity and resource bindings without fetching or
re-uploading unchanged content. A published authoring source remains available
under the existing release-retention policy; it is not made public merely to
support inheritance.

Replace inline content in every location below. These are storage locations,
not five independent resource-lifecycle owners:

| Persisted location | Content to replace with resource references |
| --- | --- |
| `workshop_authoring_drafts.content_envelope` | Regex/script entries in the Draft base. |
| `workshop_authoring_draft_slices.value_envelope` | Present Regex/script entry slices. |
| `workshop_validation_snapshots.content_envelope` | Regex/script entries in the frozen Draft. |
| `workshop_validation_runs.submission_candidate_envelope` | Validated Regex/script entries. Submissions already reach these through the existing lineage view. |
| `workshop_package_release_authoring_snapshots.snapshot_envelope` | Released authoring entries inherited by later versions. |

Follow the image model: the Draft aggregate owns its current effective resource
bindings, updated atomically by replacement/removal. Base and slices remain
storage details; merge their references before resolving bodies. A shadowed base
or superseded slice does not independently retain an object or need its own
reference ledger. Frozen snapshots, submissions and released authoring history
retain their own bindings under existing retention rules. Use the existing
foreign-key and reference-count patterns; pruning an owner releases its bindings
without releasing those of another owner.

An object becomes disposable only after its upload/execution state and all
references permit it, under the same lifecycle rules as images. Feed that work
into the existing cleanup mechanism. Extend its typed payloads/dispatch only
where needed and keep reachable queued message readers. Do not add another GC
queue, periodic object-list scan, orphan sweeper, retry policy or grace-period
setting for these resources. Package deletion uses the existing deletion
participants and durable cleanup handoff before cascading its records.

## 4. Reads, hashes and execution

Lists, status, metadata changes, ordering and ordinary Draft saves operate on
metadata and references. They do not fetch Regex/script bodies. The Draft's
canonical hash covers its new reference-based representation, just as it covers
image references today; reuse the existing canonical serializer and hash helper.
There is no separate incremental-hashing mechanism or body cache requirement.

Fetch and verify the needed objects for readonly source inspection, content
validation, Script Review, detailed source comparison, preview materialization
and artifact compilation. Reuse already resolved objects within one operation.
Review summaries can show metadata changes and a resource replacement from the
reference/hash without fetching every entry. Use existing blob integrity and
error handling when content is unavailable.

The review raw entry read (`getSubmissionEntry`, served at
`/api/review/submissions/{submissionId}/entries/{entryId}`) is a readonly source
inspection: it reads the reference's resource from the submission's own package,
verifies it, checks a legacy-marked frozen record against its recorded identity
first, and returns the materialized native body. Any integrity failure is
`REVIEW_DATA_INTEGRITY_FAILED`; summaries and section previews stay
reference-only.

Code that reads native bodies (Rules kind checks, Script Review source
analysis, the Dymod content compiler) is typed over materialized entries and
fails with `UnmaterializedWorkshopEntryError` if a reference still reaches it,
instead of reading an absent body.

Execution may materialize complete entries in memory, but saving a validation
snapshot, submission candidate or authoring snapshot writes references again.
Do not reintroduce inline copies at the next persistence boundary. Publication
input/build records that already contain only identities and plans need no
content-storage rewrite.

Compilation applies the metadata projection from section 1 and then uses the
existing native entry schemas, archive writer, signature and installation path.
Internal R2 locators are not added to public native entries or installation
protocols. Deterministic Validation, advisory Script Review and human decisions
keep their current policies; resource upload does not introduce code execution
or a second analysis pipeline.

## 5. Versioning and maintenance-window migration

Follow [schema evolution](../../architecture/schema-evolution.md). Reference-based
authoring/storage and changed authoring HTTP commands get explicit owning schema
versions; do not put references into an old schema's content fields or accept an
old body patch while silently ignoring it. Old Editor pages use the existing
incompatibility/reload behavior. The materialized native EC contracts and public
installation contracts do not change just because internal storage changes.
Use the authored asset descriptor for references; do not redefine a frozen EC
native content schema to mean an object locator.
Assign concrete versions against the Production baseline during implementation,
not from Preview iteration counts.

Migrate all existing storage locations in section 3 during a maintenance window:

1. Pause affected user mutations and new task admission. Let active upload,
   validation, Script Review and publication work settle; pause related cleanup
   while references are being backfilled. Reuse existing maintenance controls
   and quiescence checks; closing the Editor alone is insufficient.
2. Apply forward SQL changes and deploy reference-aware readers. Shipped SQL and
   migration metadata stay immutable. Keep existing backup/recovery procedures.
3. In bounded batches, verify the original record, write/reuse and verify its
   resource objects, then atomically replace its stored content and establish
   all reference relations. Use a resumable, idempotent operation under the
   unified `daoyuan` CLI's existing plan/`--apply` and result-envelope conventions.
   The data-backfill operation is new work, not an already available command.
4. Preserve historical frozen content hashes, lengths, versions, validation and
   review identities. For legacy frozen records, the storage reader must be able
   to reconstruct their original canonical value before the existing historical
   hash check and decoder run when a consumer needs the full historical content.
   Lists, status and metadata reads continue using narrow projections without
   fetching bodies or reconstructing an inline document. Backfill does not
   normalize frozen bytes into today's schema, reissue approvals or rewrite
   signed release objects. New documents use the explicitly versioned reference
   representation and its canonical hash.
5. Verify complete conversion, object/reference agreement and inherited-source
   reads, then enable current writers, resume cleanup and task admission, and
   reopen authoring after focused smoke checks. Record database content-size
   reduction and unique R2 object bytes/counts.

A partially completed run remains in maintenance and resumes from recorded work;
it does not enable concurrent legacy writers. After conversion, a supported
application rollback must understand references. Retain historical readers while
their stored or public bytes remain reachable, without keeping a permanent
duplicate inline-body store for rollback.

## 6. Delivery and acceptance

- [x] Extend existing asset contracts, upload/replace, object/reference persistence,
  quota and cleanup execution for the two JSON resource kinds.
- [x] Replace Regex/script field editing with resource replacement and metadata
  controls; update HTTP/WebMCP and remove superseded forms, helpers and commands.
- [x] Keep Drafts, snapshots and submission candidates reference-based throughout
  inheritance, validation, review and publication; materialize only at consumers
  that need native content.
- [x] Add forward migrations and the maintenance-window data-backfill operation, with
  historical canonical reconstruction. Target conversion evidence is recorded
  with acceptance.
- [ ] Update the affected owning documentation and mark delivery only after the
  relevant local checks and target-environment acceptance.

Extend existing behavior/integration tests for the changed paths. The essential
cases are metadata/order saves without unrelated body reads, replacement keeping
identity and surviving a failed upload/CAS, new-version inheritance without
copies, reuse of an already referenced object, release of shadowed Draft bindings
while frozen owners retain theirs, and legacy migration preserving hashes and
compiled native content. Exercise cleanup through the existing GC. UI coverage
verifies replacement/metadata actions and readonly content instead of the removed
field editors. Keep validation and lifecycle coverage with distinct failure
meaning; do not build a separate test framework for this feature.
