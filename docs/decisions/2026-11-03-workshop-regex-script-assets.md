# ADR: Manage Regex and script content as assets

> Status: Accepted.
>
> Date: 2026-11-03.
>
> Implementation: In source; not deployed. Delivery follows the maintenance-window
> backfill and target-environment acceptance.
>
> Specification: [Workshop Regex and script reference assets](../compose/spec/workshop-regex-script-assets.md).
>
> Amends: the authoring decision in
> [native package scripts](./2026-10-19-workshop-package-scripts.md) and the
> Regex/script editing and persistence requirements in
> [Workshop Authoring and Editor](../architecture/workshop-authoring-editor.md).
>
> Evidence: checkout `bf36c49c5`; implementation pointers are recorded in the specification.

## Context

Regex and script content currently lives inside Draft JSON and entry slices,
then appears again in validation snapshots, submission candidates and released
authoring snapshots. Large expressions, replacement text, code and script data
consume PostgreSQL space across these retained copies.

Images already have the required model: immutable object bytes, small authored
references, upload reservations and attachment, new-version inheritance, quota
accounting, reference retention, and durable cleanup. Assets owns this lifecycle;
Database owns its schema/transactions; Blob owns provider access. A separate
content-storage and cleanup implementation would duplicate those owners.

The agreed product behavior is also simpler than a code editor: authors upload
or replace complete Regex/script resources and edit only basic metadata. This
removes the need to load and rewrite large content during ordinary Draft saves.

## Decision

1. **Use the image resource model for every Regex and script.** Store complete
   normalized native content JSON in R2, with typed object records and complete
   owning references. Reuse the existing Assets upload, attach/replace,
   inheritance, quota and lifecycle infrastructure. Keep JSON preparation and
   image normalization as their respective kind-specific work; JSON uploads use
   neither image normalization capacity nor image-transcoding quota headroom.
2. **Make authoring replacement-only for content.** Editor and WebMCP offer
   resource import/replacement, display-name/default-switch metadata changes,
   existing ordering and removal. Regex configuration and script code, notes,
   buttons, data and export settings change only by replacing the resource.
   Remove the corresponding field editors and alternate body-patch mutations.
   Replacement retains stable entry/local identity, metadata and order.
3. **Keep metadata on the entry reference.** Imported name/switch values seed a
   new entry. Existing metadata remains authoritative on replacement; projecting
   the name, switch and managed identity onto the immutable source produces the
   effective native entry. Metadata edits neither fetch nor rewrite resource
   bytes. Draft saves hash the reference-based document with the existing
   canonical serializer, without a new incremental-hash system.
4. **Reuse objects within one package.** Content-addressed private source objects
   are shared across that package's Drafts, snapshots, submissions and authoring
   releases. A new package version inherits references without copying unchanged
   content. Deduplication hits reuse a ready binding through existing asset
   persistence, adapting image first-attachment constraints only where JSON
   sharing requires it. There is no size threshold or cross-package registry.
5. **Extend existing cleanup, rather than introduce another collector.** Maintain
   the object's upload state and all owning reference relations transactionally.
   Reuse current expiry/GC scheduling, outbox, queues, compensation, deletion
   execution and recovery. Retained snapshots/releases keep their content alive;
   the image lifecycle determines when unreferenced objects may be removed.
   Draft references describe the effective aggregate; shadowed bases and slices
   are storage details, not additional retention owners.
6. **Keep full content at execution/export boundaries.** Validation, source
   inspection, Script Review, preview and compilation resolve the resources they
   need. Persisted results retain references rather than embedding bodies again.
   Public native entry schemas, `.dymod` contents, signatures and Tavern
   installation retain their existing semantics.
7. **Migrate existing data in a maintenance window.** Pause affected writers and
   background execution, backfill objects and references in resumable batches,
   verify them, and switch to current writers before reopening. Use forward SQL
   migrations and the existing operator CLI conventions. Historical frozen
   canonical identities remain verifiable through versioned storage readers;
   full reconstruction happens only when full historical content is requested.
   Metadata/status reads remain narrow. Moving bytes does not rewrite approvals
   or signed releases.

## Alternatives and tradeoffs

- **Keep inline content or move only large entries:** retains repeated database
  bodies or a permanent size-dependent storage branch. Uniform resources reuse
  the model already needed for images.
- **Keep in-browser content editing:** requires additional editor/save behavior
  and large body transfers. Authors give up field-level Regex/script editing and
  prepare replacement files outside Workshop; name and enablement remain easy
  to change without replacing content.
- **Build a separate content store/GC or global deduplication layer:** adds object
  ownership, scheduling and deletion coordination that the current asset
  capability already supplies. Package-scoped sharing is sufficient here.
- **Perform an online backfill:** reduces downtime but adds concurrent migration
  handling. A maintenance window was explicitly chosen for this one-time move.

R2 becomes the source dependency for content consumers, as it already is for
images. The implementation must preserve inherited-source reads and use the
existing missing-object and upload-failure behavior. It does not gain a new
cache, retention knob, execution engine or service boundary.

## Acceptance

The specification owns delivery tasks and focused acceptance cases. Completion
requires replacement/metadata-only authoring, no unrelated content reads during
ordinary saves, reference-only persistence across all five storage locations,
new-version inheritance without copies, cleanup through the existing machinery,
and migration evidence preserving historical identities and exported content.
