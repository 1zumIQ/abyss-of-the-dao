# Workshop single core and entry replacement

> Status: Single core and replacement implemented. The [built-in injection amendment](../../decisions/2026-12-19-workshop-builtin-injection.md)
> includes per-card historical relations and a deployment gate. The implementation is in the current tree.
> See the [card core](../../architecture/workshop-card-core.md) for current behavior.
>
> Decision: [One Workshop core and in-place entry replacement](../../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md).
>
> Extended by: [preinstalled DLCs, text patches and pool planning](./workshop-preinstalled-dlcs-and-text-patches.md),
> with EC 4 line edits and cross-version three-way merge.

## Installation model

Each card version is an immutable upstream release that runs without
Workshop. Workshop represents it as one required, non-removable `daoyuan.core`
that owns built-in entries except those assigned to preinstalled DLCs. Each entry has one owner.
Resolution includes core, optional [Manifest-backed DLCs](./workshop-preinstalled-dlcs-and-text-patches.md#preinstalled-dlcs),
[on-demand injection](#official-character-pool-dlc) and [external packages](../../architecture/workshop-dymod-format.md).
Core and preinstalled DLCs use Manifest entry IDs. External releases use Workshop IDs.

Remove CardComponent from the active model, including authoring, Registry,
resolution, preview, apply and saved selections. Ignore historical
component selections and stop writing the selection sidecar.

## Entry Groups

Card data lists built-in entry IDs by group for browsing and batch edits.
Groups have no ownership, dependency role or saved switch. An entry in
multiple groups shares one switch. Show enabled and total counts and
identify unavailable members.

Use the ordinary switch preview and confirmation flow. **Turn all on**
skips the [static directories](./workshop-preinstalled-dlcs-and-text-patches.md#runtime-directories)
that controllers read. It preserves their current switches and enables
every other editable member, including ordinary default-off resources.
**Turn all off** and **Restore defaults** still cover every editable member.
The latter applies each member's effective default.

## Historical releases

Keep the signed Index, ReleaseDocument and artifact intact. For each
candidate core, interpret direct and transitive relations against the exact
verified card version and Manifest hash. Use the same projection for
authoring, frozen validation, publication, Registry maintenance, Preview,
migration and Tavern preflight. Never cache a card-specific verdict by
release alone.

| Historical target | Dependency | Conflict |
| --- | --- | --- |
| `daoyuan.regex.workshop_character_injection` | Require [Workshop Injection](#official-character-pool-dlc). | Exclude matching injection versions. |
| Component with a proven optional owner on this card | Require that DLC when it is the only owner. | Exclude matching versions of every owner. |
| Component retained in required core | Require `daoyuan.core`. | Reject this core if its version matches. |
| Explicit core, DLC or Mod ID | Keep the declared dependency. | Keep the declared conflict. |

Apply the injection rule first. For other historical components, look up
the component's member entry IDs in the candidate card's component or
corresponding Entry Group data. Resolve each member through the existing
[entry ownership lookup](../../../packages/content/src/workshop-identity/bundles.ts).
Use the common owner only when all members exist and agree. Groups confer
no ownership. Keep no separate mapping table. For unknown components or
missing members, retain the legacy fallback: dependencies constrain core and
conflicts block that candidate with a diagnostic. When members have multiple
owners, a conflict names every owner on the exact card instead of marking
the component ineligible. A dependency cannot require every alternative, so
it constrains `daoyuan.core` with its range. The [shared interpretation](../../../packages/domain/src/resolution/historical-relations.ts)
owns these rules for every consumer.

Preserve each original range, including when several declarations converge
on one ID. Require all dependencies and honor every matching conflict.
A required and excluded DLC makes that combination unsatisfiable. A disabled
entry switch does not remove its owner. Offer removal of a selected optional
owner in the same Preview and require confirmation. Respect exclusions and
pins. Report the declaring release, dependency path, original component,
interpreted target, range and candidate core when blocked.

For example, the historical component `daoyuan.character_creator` contains
the entry `daoyuan.regex.开局创造人物2`. On 5.7.0 its owner is
`dlc:daoyuan.character_creator`. A matching conflict allows the replacement
creator and its dependents when that DLC is absent. On a card where core
owns the entry, the conflict blocks that card.

Preview and Registry details show each signed declaration beside what the
chosen card reads it as. Without a card, they keep the general reading. The
editor never rewrites a saved component relation on its own. It reads the
relation on every registered card the Draft's `daoyuan.core` dependency
admits, or on every registered card without one. It offers a one-step
replacement only when one target states the same constraint on all of them,
keeping the range. Otherwise it lists what the relation means there and
leaves the edit to the author.

Use the [resolver's per-card attempts](../../../packages/domain/src/resolution/pre-publication-candidate.ts)
for eligibility and diagnostics. Recognize built-in targets without an
external release. Use the same interpreted relations for target checks,
solving and the selected graph. Keep withdrawn history in drift checks.
Only exempt a release when unavoidable component conflicts make it
ineligible on every supported card. It cannot satisfy dependents.
Missing dependencies and indirect failures grant no exemption.
On import, allow removal or upgrade of an incompatible installation.

## Workshop deployment gate

Before activating a new Workshop build through Workers Builds or manual
deployment, run [Registry maintenance's integrity and drift checks](../../../packages/registry/src/server/publication/maintenance.ts)
read-only with the candidate's Card Data and resolver. Use the target's
current signed Index and [classify historical injection releases](./workshop-preinstalled-dlcs-and-text-patches.md#migrating-published-workshop-injection)
when building the catalog. Check each environment independently, even
when Manifest hashes are unchanged. Only a confirmed empty Registry may
bootstrap without packages.

Each [eligible release](#historical-releases) needs a solution on at least
one supported card. An older card suffices. On failure or incomplete
verification, leave traffic unchanged and report the failed input or the
release, dependency path and unsatisfied constraint to the operator.

Check the head immediately before issuing the activation command. Repeat
the proof if the build or head changed. Publication can still race with
the traffic switch. Retain the existing queued Manifest revalidation,
Registry pointer checks and [post-deploy reconciliation](./workshop-registry-metadata-queue.md).
This gate covers new builds. Rollback to a retained Worker version keeps
its existing compatibility review.

## Package entries

These operations describe independently published packages.

Use one `entries` collection keyed by the declaring package's entry ID.
Worldbook, Character, Regex and Script share their existing editors,
review, resource handling and version diff across both operations.

| Operation | Fields besides `type` and `operation` | Effect |
| --- | --- | --- |
| `add` | `content` | Supply a package-owned entry. |
| `replace` | `target` and `patch`, [`textPatch`](./workshop-preinstalled-dlcs-and-text-patches.md#text-patches) or both | Modify the existing target in place. |

A replacement's ID identifies the declaration in reviews and release
diffs. Replacements share the target's physical record, ordering slot
and native switch. Both operations count for runtime eligibility. A
patch-only package still has a ledger identity with zero physical
additions. Opening presets alone remain data-only.

## Authoring and resolution

1. Select an exact source version by `target.packageId` and `target.entryId`.
   The editor locks identity fields, generates edits and shows their diff.
   Require a direct SemVer dependency on the target owner, either
   `daoyuan.core` or another package.
2. At publication, apply the normal submission and review rules, including
   executable content review. Sign the operation, target, patches and
   referenced resources with the release.
3. Resolve packages with their declared dependencies.
   Check that the exact selected owner provides a
   built-in or added entry of the declared type. A missing or incompatible
   target blocks apply. Never create a substitute or switch versions silently.
4. Group all declarations by target ID pair. Evaluate each independently
   against the same published original, then [merge their results](#merging-changes-to-one-entry).
   Content conflicts stay outside the dependency graph.

Use the verified owner original before any replacements for authoring,
validation, preview, preflight and restoration.

## JSON Patch and resources

The [EC 4 private storage amendment](./workshop-regex-script-assets.md#ec-4-replacement-resources)
is implemented in source. A single operation can contain
the entire HTML or script string. Keep Regex and Script patches in private
entry resources, then restore the exact declaration for evaluation and
signing. Worldbook and Character edits stay inline.

Use [fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch)
for standard [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html)
generation and validated application. Apply the nonempty `patch` in order
to a copy of the resolved [Entry Content](./workshop-entry-content-contract.md).
A failed operation rejects the declaration.

Pin a Script replacement to the exact owner version when its resulting
code depends on the original. A final literal assignment of the entire code
may use a range because Script Review sees the same code at every version.
Decode each original at its published version. Check the effective result
against the replacement vocabulary, even for an older original.

Check identity on the resulting content. Preserve IDs and identifying
names, including worldbook lookup comments, Regex script names and Script
names. Ownership, bindings, host UIDs and ledger metadata stay outside the
patchable document. Other valid fields are editable. A patched `enabled`
or `disabled` changes the default used for initialization and explicit
switch resets. Preserve existing live switches.

Resolve assets introduced by a patch through the declaring package's
normal publication and URL verification. Merge the published values
directly. Project the final image list into installation metadata and the
runtime image index.

For example, an art Mod appends an outfit to a dependency's Character
with `add` at `/images/-`. The Mod supplies the outfit asset.

## Merging changes to one entry

Compare each independent result with the resolved original. Merge actual
value changes, including changes within a replaced object. Never replay
one provider's operations on another provider's result.

1. Ignore unchanged values. Apply identical changes or deletions once,
   retaining all contributor IDs. Distinguish missing values from JSON `null`.
2. Merge objects recursively by member, including additions to a previously
   absent object. Deletion or a type change conflicts with a different
   edit to that value or its descendants.
3. Treat scalars, including whole bodies, as indivisible. Divergent values
   conflict.
4. For `/images`, `/worldbook/keys` and `/worldbook/secondary_keys`, combine
   pure appends when every result keeps the original prefix intact. Keep
   that prefix once and concatenate distinct suffixes in
   [resolver load order](../../../packages/domain/src/resolution/graph.ts),
   breaking ties within a package by binary entry ID. Preserve order
   within each suffix.
5. Treat all other array changes as whole values. Divergent results
   conflict, including a deletion and a different index edit.

Validate each declaration's result and the final merged content for
identity, schema, cross-field constraints, resource closure and limits.
Preview and Tavern preflight verify external signatures and agree on the
merged result before writing. Installation does not repeat submission review.

Report invalid patches and provider conflicts with the target, field,
package versions and entry IDs. Block the plan before writing. Never drop a
contributor.

## Official character-pool DLC

Workshop Injection (创意工坊注入) keeps the ID
`dlc:daoyuan.workshop_character_pool`. Offer one optional candidate at the
selected core version with an exact dependency on that core whenever the
[Card Data generator](../../../packages/card-data/src/character-pool-dlc/index.ts)
supports it. Unsupported cards offer none. Surface generation errors
without falling back to another version or an external release.

Use the generated replacements in the ordinary merge and validation
pipeline. Injection owns no entries and has no override priority. It
requires no submission, review, publication or download. The generator
patches only `findRegex` and `replaceString` on each original pool Regex.
On 5.7.0 it also supplies one EC 4 Worldbook `textPatch` per
[directory controller](./workshop-preinstalled-dlcs-and-text-patches.md#runtime-directories).
Preview and Tavern check the merged slot templates and directory reads
before writing. Permit independent edits elsewhere. See
[selection](./workshop-preinstalled-dlcs-and-text-patches.md#character-management)
and [migration](./workshop-preinstalled-dlcs-and-text-patches.md#migrating-published-workshop-injection).

## In-place writes and restoration

Write each changed target once in its original location. A disabled
worldbook entry remains accessible to existing `getwi` callers by name.

### Restoring local edits

Entry and package restore compare observed controlled content with the
expected result of all installed contributions. Ignore native switches and
unmanaged host metadata. Preserve providers and switches. Restoring a
locally edited entry with installed patches writes the merged result.
For [scripts](./workshop-package-scripts.md), differences confined to
`data`, `info` and `button.buttons` leave the installed status unchanged.
An explicit reset writes those values from the merged result. The reset
appears in the proposed changes and can be undone before applying it.

### Changing the installation

Build the [source-target plan](../../architecture/workshop-tavern-integration-v2.md#source-target-apply)
from the final package set, independently of action order. Preview identifies
providers and warns that content changes can discard local edits. Keep no
backup of the overwritten body, edit history or merge state.

| Transition | Behavior |
| --- | --- |
| Same expected content, target version and binding | Preserve local edits. Update changed provider membership without a content write. |
| Providers change | Recompute from the final owner's original and remaining patches. Removing the last restores that original. |
| Owner version or card changes | Verify the new binding and recompute against the new original. |
| External owner removed | Delete its additions and exclude them from the installed inventory. |
| Preinstalled DLC removed | [Disable its native entries in place](./workshop-preinstalled-dlcs-and-text-patches.md#bindings). |

Verify unique physical bindings and required sources before any mutation,
including removal-only plans. If withdrawal prevents rebuilding a retained
target, block the change. Keep stale-plan checks and durable readback.
After partial failure, recapture and show drift from the verified
installation. Matching content alone never establishes ownership.

## Cutover

Keep historical readers and signed bytes intact. Follow
[schema evolution](../../architecture/schema-evolution.md) for changed
contracts and record each lineage with its owner. Clients must reject
unsupported edits. Never drop them during down-level encoding or replay.

Follow [character management](./workshop-preinstalled-dlcs-and-text-patches.md#character-management).
Preserve observed Regexes on import.
Preview migration against verified bodies even when the old card already
contains Workshop templates.

## Acceptance

- With unchanged Manifest hashes, break a transitive dependency in the
  candidate resolver. Both deployment paths must refuse activation and
  identify the affected release. Restore compatibility on an older core
  and verify the gate passes. A failed Index read must block activation.
- Change the Registry head after a passing check. Verify the new release
  participates in the repeated proof before the activation command.
- With no external injection releases, resolve the historical exact 5.5.5
  dependency and the 5.5.4 core pin with injection range `^5.4.2`. Reject
  a mismatched exact range. Verify maintenance and installation agree.
- Resolve a dependent through the replacement creator with the optional
  creator excluded. Check a matching core-owned conflict, a nonmatching
  range, ambiguous ownership and a second dependency requiring the
  excluded creator. Preserve signed relations and explicit user choices.
- Resolve a replacement-only DLC and allow removal of
  a blocked historical release. Verify all slot switches survive.
- Combine a description edit and two outfit appends in different selection
  orders. Preview and preflight must agree. Reimport without duplicates,
  restore a local edit, remove one provider, then remove the last after
  an owner upgrade. Verify the remaining image and final original list.
- Verify a disabled resource through its original EJS lookup.
