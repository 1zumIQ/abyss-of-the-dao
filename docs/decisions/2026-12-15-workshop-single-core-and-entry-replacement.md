# ADR: One Workshop core and in-place entry replacement

**Accepted on 2026-12-15.** Implemented; the
[card core](../architecture/workshop-card-core.md) page describes the
implementation. The
[specification](../compose/spec/workshop-single-core-and-entry-replacement.md)
defines installation, migration and recovery behavior.

## Context

Changing one built-in entry currently forces an author to reason about its
entire component. In card 5.6.0 the base worldbook component owns 328 entries.
Splitting it further would make content organization part of the public
dependency contract every time the card changes.

A native switch controls automatic activation. An enabled EJS template can
still call `getwi` by name on a disabled entry. Disabling that entry and
adding a copy elsewhere leaves the original lookup intact. Even an entry-level
conflict would only express mutual exclusion. It would never redirect the read.

## Decision

Remove CardComponent entirely from the active model. The exact card supplies
one required, fixed root, `daoyuan.core`, which owns all built-in entries.
Mod and DLC releases retain their package identities. Only core and packages
participate in dependency resolution. Stable entry IDs, source bindings and
native switches survive.

Keep **Entry Groups** for browsing and batch switch edits. A group lists
entries. It owns no content, carries no version or selection state and
cannot appear in a dependency or conflict. Players can turn all editable
members on or off. Restoring individual defaults is a separate action that
keeps default-off EJS resources off.

Keep a single package `entries` collection. Each entry has a content `type`
and an `operation` of `add` or `replace`. Both share the same editor, review,
resource and release workflow. An addition creates a physical entry. A
replacement has its own package entry ID for authoring and version history,
but updates an existing target in place without allocating a second UID.

Require a direct dependency on the target owner. Resolve packages first.
Several Mods and DLCs may patch the same entry. For example, one author
can revise a character's description while two others each add an outfit.
Rejecting all three on target identity alone would prevent compatible edits.

Use [fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch) to
generate, validate and apply [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902.html).
Evaluate each declaration independently against the same exact published
Entry Content. Workshop merges the resulting changes by field. Disjoint
edits, identical results and compatible image or keyword appends coexist.
Incompatible changes block installation with the field and contributors
identified. Load order determines append order and never decides a winner.
The [merge rules](../compose/spec/workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry)
also govern preview, installation and recovery.

Preserve target identity and ownership. Authors can edit other content,
including images supplied by a patch package. Native switch defaults can
change without overriding a player's current selection.

Deliver Workshop character-pool injection as **one official DLC**,
`dlc:daoyuan.workshop_character_pool`. Each release requires one exact core
version and carries eight Regex entries with `operation: "replace"`.
Every participating Mod must depend directly on the DLC. The two former
injection components and their special candidate selection disappear.

Map the historical `daoyuan.regex.workshop_character_injection` dependency
directly to the DLC, preserving its version range. The DLC supplies the
core dependency. Map other component dependencies to core. A historical
release declaring any card component conflict is ineligible for installation.
All historical package entries remain additions. A component conflict carries
no evidence of which entries an author intended to overwrite. Guessing targets
could destroy unrelated content, while ignoring the conflict could enable
incompatible content together.

## Consequences

- Authors can change one entry without copying its siblings. Rearranging
  Entry Groups cannot invalidate a Mod or change the dependency graph.
- Core compatibility establishes the card version. It guarantees neither an
  active script nor a particular optional feature selection. A player can
  turn off any of the eight Regex switches without removing the DLC.
- Authors of blocked releases must publish a compatible release. Other
  releases of the same package remain independently eligible.
- Restore compares observed content with the content expected from the
  installed releases. Matching entries require no write. Restoring local
  edits keeps installed patches in effect.
- Removing a provider recomputes the result from the target's resolved
  original and all remaining patches. Only removal of the last patch
  restores the original. Local edits can be lost. We accept that trade-off
  and store no backup of the overwritten body. Rebuilding requires access
  to the verified sources.
- Historical readers remain at the data boundary under
  [schema evolution](../architecture/schema-evolution.md). They do not
  reconstruct a legacy component graph. The
  [component architecture](../architecture/workshop-card-components.md)
  describes the implementation before this change.
