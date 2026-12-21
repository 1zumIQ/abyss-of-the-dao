# Workshop Tavern Cleanup and Current-Character Reset

Status: accepted
Date: 2026-12-20

## Context

Workshop installs extensions through a generated worldbook and its
Installation Ledger. The Ledger records package releases, entry ownership,
Regex IDs, Script IDs and in-place replacement records. Regexes and Scripts
live in separate character collections. Some replacements modify the card's
core Worldbook entries.

The existing worldbook deletion operation removes the generated worldbook and
therefore the Ledger, but it does not by itself remove every extension or
restore every core replacement. The result can be an installation with no
remaining ownership record while its Script, Regex or core replacement still
affects the character.

Normal package removal already has a trusted replacement path. It verifies
Registry material and ReleaseDocuments, calls `resolvePlanReplacements`, and
materializes core Worldbook, Regex and Script writes. Maintenance must reuse
that path when the required evidence exists.

That path is unsuitable as the only recovery mechanism. Registry evidence,
package releases and replacement declarations can be unavailable or a bug in
normal planning can block the user from reaching it. A reset needs a minimal
recovery path with a smaller dependency surface.

## Decision

We will have two explicit operations.

### Normal installation deletion

Normal deletion remains Registry-backed. The Previewer supplies the pinned
Registry identity and exact verified ReleaseDocument evidence. Tavern Runtime
reuses `resolvePlanReplacements` and its existing materialization and mutation
rules. It restores replacement targets before deleting the installation's
exclusive extensions and worldbooks.

Normal deletion retains shared objects by indexing all retained Ledgers before
it constructs removals. It fails closed when required evidence or exact host
identity is unavailable.

### Current-character reset

Reset is an independent recovery operation. It does not use package
resolution, ReleaseDocument patch reconstruction or replacement declarations.
It restores the current character's core from the Card Manifest when that
source is available, then removes recognized Workshop artifacts.

Reset is deliberately decoupled from the Installation Ledger, package version
parsing, Registry generations and release files. A missing or malformed Ledger
does not block reset. The reset detector uses only bounded Workshop namespace
markers and managed JSON markers. It does not need to know whether an artifact
belongs to version 5.7 or any other version.

Reset is intentionally destructive inside that boundary. Its UI must use a
separate Reset tab and a high-risk confirmation. The preview reports the Card
Manifest restore counts when available, recognized artifact removal counts and
worldbook removal count.

Reset never operates on another character's Workshop installation and never
deletes chat history, chat messages, user variables, unrelated user storage or
objects without a bounded Workshop marker.

## Data flow

### Normal deletion

```text
Local Snapshot
  → pinned Registry generation
  → ReleaseDocument verifier
  → resolvePlanReplacements
  → coreTargets + extension removals
  → fenced writes
  → durable final readback
```

### Reset

```text
current character capture
  → optional registered Card Manifest
  → bounded Workshop marker detection
  → core restore mutation when available
  → Regex/Script/worldbook removals
  → durable final readback of the deletion boundary
```

The two flows share adapter primitives, identity codecs, mutation fencing and
final readback conventions. They do not share a replacement resolver or a
single mutable plan type.

## Alternatives rejected

### Delete only the worldbook

Rejected because it destroys the Ledger while leaving separately stored
extensions and core effects behind.

### Use normal replacement resolution for reset

Rejected because reset must remain usable when Registry, ReleaseDocument or
Installation Ledger resolution is unavailable. It also makes a recovery action
depend on the package graph it is intended to remove.

### Reimplement replacement merging inside maintenance

Rejected because it creates a second owner for patch merge, historical Card
Manifest lookup, ReleaseDocument verification and replacement content hashes.

### Delete Regexes and Scripts by name

Rejected for normal deletion because names and source text do not prove exact
package ownership. Reset has a separate bounded marker detector. A generated
Workshop namespace or managed marker is sufficient for reset's coarse recovery
classification. Reset does not parse the package version.

### Block reset on malformed JSON or a missing Ledger

Rejected because reset exists for precisely those damaged states. Reset may
continue after an optional marker field fails to parse when the containing object
has a recognized Workshop marker. The deletion boundary remains strict, and
objects without a bounded Workshop marker are preserved.

### Treat all character storage as resettable

Rejected because chat history, chat messages, user variables and unrelated user
storage are user data and are outside the Workshop artifact boundary.

### Keep a single plan type for delete and reset

Rejected because normal deletion has signed evidence and replacement
reconciliation, while reset has Card Manifest restoration and intentionally
skips package resolution. Combining them would create optional fields and
lifecycle branches that make stale-input and memory behavior harder to reason
about.

## Consequences

Positive consequences include the following.

- Normal deletion preserves the existing verified replacement semantics.
- Reset has a small dependency surface and remains available during Registry
  or package-resolution failures.
- Shared Regexes and Scripts are protected by one ownership index.
- Core restoration is explicit and verifiable.
- The UI can explain destructive reset separately from ordinary deletion.

Costs include the following.

- Two prepared operation types and two final-readback paths must be tested.
- The maintenance protocol needs a reset plan contract in addition to the
  Registry-backed delete plan.
- Card Manifest restoration must support core Worldbook, Regex and Script
  mutation readback.
- Normal deletion retains ReleaseDocument transfer and verifier costs.

## Lifecycle and performance constraints

Each operation owns one read scope and one bounded prepared plan. A prepared
operation releases its read scope, evidence closure and transferable buffers at
terminal state. ReleaseDocuments are deduplicated by package coordinate and
are hydrated once per operation.

Reset does not hydrate ReleaseDocuments. Normal deletion does not perform a
second replacement analysis after `resolvePlanReplacements` returns
`coreTargets`. Both operations build Ledger reference sets in linear time and
avoid duplicating full card or collection payloads for the UI.

## Verification requirements

Before implementation is considered complete, tests must prove final readback
for all three core storage kinds in both relevant paths.

- normal deletion restores core Worldbook content
- normal deletion restores Regex content and switch
- normal deletion restores Script content and switch
- reset restores Card Manifest Worldbook content
- reset restores Card Manifest Regex content and switch
- reset restores Card Manifest Script content and switch
- reset deletes exclusive Workshop extensions and worldbooks
- shared extensions survive deletion and reset when another retained Ledger
  references them
- stale or unavailable evidence produces no writes
- final readback mismatch is reported as incomplete rather than retried with a
  different source

## Implementation choices

- Normal deletion runs through Local Preview. Delete hands the current card's
  installation to it, Local Preview removes every package and built-in DLC,
  and the saved plan carries `retire: true`. The host deletes the Workshop
  worldbook only after the empty installation is verified.
- Scripts does not ship card manifests, and the Settings dialog has no Registry
  session of its own. Reset therefore reads the current card's manifest from
  the pinned Registry Index on demand. The host pins it to the registered card
  hash, so a missing or failed read only omits core restoration.

The [specification](../architecture/workshop-tavern-installation-cleanup-reset-spec.md#10-implementation)
records the details.
