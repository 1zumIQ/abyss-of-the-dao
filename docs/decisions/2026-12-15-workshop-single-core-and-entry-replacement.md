# ADR: One Workshop core and in-place entry replacement

> Status: Accepted and implemented. See the [card core](../architecture/workshop-card-core.md).
>
> Date: 2026-12-15
>
> Contracts and acceptance: [specification](../compose/spec/workshop-single-core-and-entry-replacement.md)
>
> Extended by: [preinstalled DLCs, text patches and pool planning](./2026-12-16-workshop-preinstalled-dlcs-and-text-patches.md)
> The 5.7.0 amendment derives optional DLC nodes from the Manifest and
> extends the independently published pool package with directory injection.

> Amended by [built-in Workshop Injection](./2026-12-19-workshop-builtin-injection.md).
> The later decision governs injection delivery, historical component
> relations and migration of published injection releases.

## Context

In card 5.6.0 the base worldbook component owns 328 entries. An author
changing one entry should not have to replace its siblings. Splitting
components further would tie package compatibility to how the card groups
content.

An enabled EJS template can read a disabled entry by name with `getwi`.
Adding a second entry and disabling the first leaves that lookup pointing
at the original. An in-place edit preserves existing callers.

The card is an immutable upstream release that must also work on its own,
without Workshop.

## Decision

Use one required core and ordinary packages. Keep Entry Groups for browsing
and batch switching without giving them installation state.

Use JSON Patch to edit an existing entry in place. [Merge independent results](../compose/spec/workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry)
against the same owner original so load order only orders appends.

## Private storage of replacements

Amendment accepted 2026-12-19 and implemented in source.

Replacing one string can carry a complete UI or script. Storing that
value inline repeats the source in Drafts and frozen snapshots. Extend
the [existing resource decision](./2026-11-03-workshop-regex-script-assets.md)
to both operations on resource kinds. Store the ordered patch as one
private R2 object and keep the target and existing source reference in
the authoring entry. The [storage contract](../compose/spec/workshop-regex-script-assets.md#ec-4-replacement-resources)
defines the write and read boundaries.

Per-value objects would require multiple bindings per entry. Regenerating
patches from final bodies would lose tests and the author's operation
sequence. Preparing the declared patch on the server preserves both the
existing editing API and the native upload contract. Even small patches
use the same lifecycle and need a resource read for detailed inspection.
This fits the first EC 4 release without a second patch protocol, new
resource kinds, database tables or changes to installation.

## Consequences

- The [historical mapping](../compose/spec/workshop-single-core-and-entry-replacement.md#historical-releases)
  preserves dependency ranges. A legacy component conflict cannot identify
  the intended edits, so it blocks installation of that release.
- Restoring local edits keeps installed patches in effect. Removing a
  provider recomputes content from verified sources and remaining patches.
  Local edits can be lost. We accept this cost to avoid storing backups.
- The [component architecture](../architecture/workshop-card-components.md)
  describes the earlier implementation. Historical readers preserve
  access to shipped data without rebuilding the old selection model.
