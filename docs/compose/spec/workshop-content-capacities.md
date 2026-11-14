# Workshop content capacities

Source ownership follows the [capability-package specification](../../architecture/capability-package-boundaries.md): Domain owns the shared content contracts/constants, Rules owns deterministic scenario judgments, and complete Editor, Validation, Publication, Registry, Previewer and Tavern Runtime capabilities consume them. Database owns matching schema constraints; feature repositories stay with their capabilities. This target ownership does not change the capacities or claim every package extraction is complete.

Issue #250 raised content validation limits that rejected otherwise readable Tavern and Workshop content. One long Worldbook comment, such as AutoCardUpdater metadata appended to SillyTavern's `comment`, previously made a whole character snapshot unreadable. This document records the supported capacities and their owners. Account quotas, package/draft counts, private-blob quotas and rate limits are unchanged.

## Supported capacities

Lengths count UTF-16 code units, matching Zod string bounds.

| Content | Capacity | Owner |
| --- | ---: | --- |
| Entry, Regex, card and active preset names (authored, installed, observed, projected) | 65,536 | `WORKSHOP_CONTENT_LIMITS.name` |
| Worldbook content and Regex find/replace text (installed and observed) | 4,194,304 | `WORKSHOP_CONTENT_LIMITS.text` |
| Worldbook keywords and Regex trim strings (installability, install, observation, runtime entry index) | 1,024 items × 16,384 | `WORKSHOP_CONTENT_LIMITS.keywords` / `keyword` |
| Packages / logical entries in one installation closure (install plan, preview profile, runtime entry index) | 768 / 10,240 | `WORKSHOP_CONTENT_LIMITS.packages` / `entries` |
| Worldbook `comment`, `outlet_name`, `group`, `automation_id`; Regex `scriptName`; authoring, release and preview entry titles/labels | 65,536 | `WORKSHOP_CONTENT_LIMITS.name` (`WORKSHOP_CONTENT_NAME_MAX_LENGTH`, Workshop `WORKSHOP_ENTRY_TEXT_MAX_LENGTH`) |
| Workshop description text | 16,384 | `WORKSHOP_DESCRIPTION_MAX_LENGTH` |
| Entity, image theme and tag names | 256 | `IMAGE_NAME_MAX_LENGTH` |
| Image comments | 4,096 | `IMAGE_COMMENT_MAX_LENGTH` |
| Opening names / single-line fields / paragraphs / opening text | 256 / 2,048 / 32,768 / 65,536 | `OPENING_*_MAX_LENGTH` |
| One opening preset | 256 KiB | `OPENING_PRESET_MAX_BYTES` |
| Tavern Helper script code (`content`) and `info` | 4,194,304, inside the 3 MiB canonical authoring entry budget (1 MiB before the [writer step](#script-capacity-rollout)) | `WORKSHOP_CONTENT_LIMITS.text`; `WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES` |
| Tavern Helper script code bracket nesting checked by the syntax rule | 256 levels | `WORKSHOP_SCRIPT_CODE_MAX_NESTING` (Rules `entry/script-code`) |
| Tavern Helper script `data` structural depth | 32 | `WORKSHOP_SCRIPT_DATA_MAX_DEPTH` |

Editor `maxLength`, Tavern JSON import, drafts, validation, publication, signed DYM verification, Registry/ReleaseDocument readers, the Character Creator and Tavern read/write contracts reuse these owners instead of repeating numbers.

## Markdown parsing memory

A whole-document micromark parse costs far more heap than its source, enough to
exceed the Worker memory limit well inside these capacities. Markdown above
`MARKDOWN_SEGMENT_TARGET_LENGTH` is parsed in bounded segments
(`@daoyuan/domain/dymod/markdown-segments`) by the inspector and the transformer.
Output must stay byte-identical to a whole-document parse, because compiler
profiles freeze it and sealed builds replay it; a differential test enforces this,
and a heap-limited test builds long entries under 128 MiB.

These stay as one parse, so their memory still grows with their length: a document
containing a CR, a duplicate `[label]:` or a definition whose label appears in
another bracket pair; a paragraph with a delimiter that does not pair within its
own line (such as `_`, `<`, an unmatched `*`, or `好*“标点”*好`, whose flanking is
context-dependent); and a fence or HTML block that really is open across the blank
lines. No capacity bounds that parse separately.

## One owner, no forks

`workshop-content-text.ts` exports `WORKSHOP_CONTENT_LIMITS`, the only definition
of per-field content constraints and installation closure counts. Tavern read
limits, Tavern protocol (install/write) limits, the Scripts runtime entry index
and the Workshop editor derive from it; no stage declares its own number. The
upload gate is the Tavern installability rule run by authoring validation and
publication, which parses the same Tavern write schemas, so content accepted for
upload is always installable, readable after installation and indexable at
runtime. Content beyond a limit is rejected at upload, not after installation.

Signed DYM and ReleaseDocument readers keep their historical acceptance for
keyword lists because shipped publication did not run the installability gate;
those historical bytes fail installation exactly as before. Drafts keep
accepting unfinished input; validation reports the shared limit.

`workshop-content-text.ts` also owns the common content text schemas.
Tavern observations, write names and display projections use the same bounded
string schema. Authored entry text and labels add the existing Unicode, NFC, LF,
nonempty and trimmed-label rules as appropriate, without defining another
capacity. Projections that copy source text preserve it in full; interaction
titles retain their existing empty-to-null mapping. These schemas admit every
source of an entry title, including the ReleaseDocument fallback.

Canonical text and label primitives have no hidden length ceiling. Entity names
reuse the same DYM entity schema in Workshop, derived once from the image-name
capacity. Database-backed package and asset labels keep their own hard bounds.
No new field registry, schema version, or normalization of historical bytes is
introduced.

Script entries reuse the existing entry text and authoring entry budgets; the
whole canonical script body, including `data`, counts toward the entry section
limit. Besides the `data` depth that bounds JSON recursion, the only
script-specific bound is the syntax rule's nesting depth: the JavaScript parser
recurses per bracket level, so deeper code is reported as
`script_nesting_exceeded` at its location instead of depending on the
validator's stack size. It is a parser-capacity bound, not a host limit, and it
is part of the validation ruleset (`2026-10-27.v1`). Ruleset `2026-11-03.v1`
adds `archive.payload-limits`, which measures the complete materialized payload
with the content compiler's writer limits; see
[Regex/script assets](./workshop-regex-script-assets.md).

## Script, package and installation budgets

Issue #313: Tavern Helper scripts are much larger than ordinary Worldbook entries,
and raising only the authoring entry budget would move the rejection to
publication or installation. One chain of budgets, each with a single owner, is
therefore widened together. A stage never admits less than the stage before it
releases.

| Stage | Before | Now | Owner |
| --- | ---: | ---: | --- |
| Authoring: one canonical entry, writer step | 1 MiB | 3 MiB | `WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES` (Editor, from `WORKSHOP_ENTRY_SOURCE_MAX_BYTES` in Domain) |
| Regex/script resource: authoring entry plus its 19-byte version tag | — | 3 MiB + 19 B | `WORKSHOP_ENTRY_CONTENT_MAX_BYTES` (Domain) |
| Archive: one entry document, hard bound | 1 MiB | 8 MiB | `WORKSHOP_DYMOD_LIMITS.entryDocumentBytes` |
| Archive `payload.files` total | 8 MiB | 16 MiB | `WORKSHOP_DYMOD_LIMITS.payloadBytes` |
| Archive total uncompressed (payload + 2 MiB manifest) | 10 MiB | 18 MiB | `WORKSHOP_DYMOD_LIMITS.totalUncompressedBytes` |
| Archive artifact (stored ZIP) | 16 MiB | 20 MiB | `WORKSHOP_DYMOD_LIMITS.artifactBytes` |
| ReleaseDocument canonical bytes (restates the payload) | 12 MiB | 18 MiB | `RELEASE_DOCUMENT_MAX_CANONICAL_BYTES` |
| Apply/preview artifact aggregate (declared and transferred) | 128 MiB | 160 MiB | `WORKSHOP_TAVERN_PROTOCOL_LIMITS.artifactAggregateBytes` |
| Complete Tavern snapshot (canonical UTF-8, encode/transfer/decode) | 64 MiB | 160 MiB | `WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes` |
| Accumulated verified ReleaseDocuments in Preview | 64 MiB | 160 MiB | `REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES` |

`WORKSHOP_DYMOD_LIMITS` (Domain) owns the archive rows, recorded as archive
profile v2, for every reader (archive reader, closure, Scripts transport verifier,
container I/O and the archive builder's own checks); Registry readers, the
Previewer worker protocol and the consumer session derive their ReleaseDocument
bound from the single constant. Writers are gated separately: the content
compiler enforces, and new Publication plans freeze, `DYMOD_ARCHIVE_WRITER_PROFILE`,
which is profile v1 until the [writer step](#script-capacity-rollout) and profile
v2 after it. The archive rows are hard bounds for reading and verifying; a MOD
package stays near its 8 MiB quota, at least twice below them, so a later quota
decision does not need another reader release. The Tavern aggregate keeps the shipped
multiplicity of eight maximal artifacts. Script code remains bounded by
`WORKSHOP_CONTENT_LIMITS.text` (4,194,304 UTF-16 units), so the 3 MiB authoring
entry budget is the effective script limit and also covers `info`, `data`,
buttons and JSON escaping. The retained script-specific
bounds (`data` depth 32, bracket nesting 256, JavaScript and JSON validity,
`script_nesting_exceeded`) are not relaxed.

Why these numbers and not larger:

- **Browser response contract.** Every authoring read, including one entry,
  shares the 3,500,000-byte browser JSON ceiling
  (`MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES`, sized under the retired Vercel
  response limit and still the browser contract). An entry the editor could not
  read back must not be savable, so the authoring entry budget is 3 MiB
  (3,145,728 bytes plus the read envelope is below that ceiling), although the
  quota and the archive bound would admit more. A larger script needs that
  contract and the editor's memory use decided first.
- **Account quota.** A Workshop author's unpublished MOD Drafts total at most
  8 MiB (`WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES`, mirrored by a database
  CHECK). The quota is unchanged here, so a MOD package stays near 8 MiB. The
  archive and transfer budgets are reader hard bounds with twofold headroom over
  that, so a later quota decision is a writer-only change. Admin-managed DLC
  Drafts have no such quota; the 16 MiB validation snapshot
  (`WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES`) bounds them, so only the writer
  profile's payload row limits a DLC package.
- **Worker memory.** Cloudflare Workers allow 128 MB per isolate. Publication
  compiles, assembles and then verifies the archive with the hostile reader in
  one isolate, and each copy of the payload exists several times (instrumenting
  buffer copies of a 16 MiB package counted about eight payload-sized
  allocations across build and self-verification). A payload budget beyond
  16 MiB would let a package pass the format bounds and then exhaust the
  isolate; larger packages need a streaming or single-copy publication design
  first.
- **Not constraints.** Worker request bodies are 100 MB or more by plan (an
  authoring command is at most the entry budget plus 64 KiB, and downloads are
  response bodies), R2 objects and single uploads are far above 20 MiB, and the
  database is PostgreSQL through Hyperdrive. Transferred artifacts move to the
  Scripts frame as transferable `ArrayBuffer`s without a copy, so the 160 MiB
  aggregate bounds transferred browser content rather than postMessage. The
  complete host snapshot and accumulated ReleaseDocument preview budget are
  their own 160 MiB limits, sized like the aggregate but counting other bytes.
  These are serialized-content budgets, not bounds on total browser memory: parsed objects, canonical strings and buffers can coexist.

### Installation and readback admission

Issue #421 demonstrated four individually admitted packages whose artifacts total
66,845,345 bytes, but whose complete character snapshot exceeds the former 64 MiB
ceiling. The snapshot includes retained primary Worldbook entries, character
Regex, disabled scripts and installation metadata as well as managed content.
Artifact evidence counts only releases transferred for this apply; it is not the
sum of every installed artifact, and its bytes do not bound the complete snapshot.

Preparation projects the complete required target through the existing snapshot
projection and capture's admission, measuring canonical bytes without encoding
them. It rejects excess canonical bytes or combined records before offering
confirmation. After the durable preflight and ownership
checks, repeat this check with the fresh capture before the first write: unrelated
local content and Helper runtime data/info/buttons may grow without changing the
plan's owned read set. Preserve that fresh runtime state for script switches and
`preserve-current`; only a signed content replacement replaces it. Optional global
and preset Regex scopes keep their existing whole-scope admission after required
content; they do not make an otherwise readable target unwritable.

The byte ceiling changes in place without changing snapshot, host-message,
Ledger or artifact schemas. Keep confirmed-but-unverified outcomes and the single
read-only recovery attempt for failures that still occur after writing. Verify four sequential package
installs, final capture and a new explicit read, plus target overflow before writes.

Two 16 MiB budgets are not snapshot limits. The shipped V1-V4 snapshot writers
enforced 16 MiB; only their historical fixture writers in Domain keep it, and
every reader admits the read limit. Tavern Runtime bounds the JSON `extra` of one
Workshop control entry (Binding, Ledger and component selection) at 16 MiB before
writing or decoding it; that budget lives with the control-entry codecs.

Frozen history: the shipped ZIP archive profile v1 recorded 16 MiB / 1 MiB /
8 MiB / 10 MiB as literals, and its bytes are persisted and hashed inside
Publication plans and builds. Profile v1 stays a frozen literal; the current
limits are recorded as archive profile v2, also literals, which new Plan v3
approvals freeze from the writer step. Plan v3 reads both, so no plan, build,
release or signed artifact is rewritten, and no ZIP bytes change. Changing
`WORKSHOP_DYMOD_LIMITS` again needs archive profile v3.

### Script capacity rollout

Workshop (writer and validator) and Scripts (Tavern runtime reader) deploy
independently, so the readers widen before any writer can produce a larger
artifact ([schema lifecycle](../../architecture/schema-evolution.md)). No flag is
added; the writer step changes two constants: the authoring entry budget (what
authors can save) and `DYMOD_ARCHIVE_WRITER_PROFILE` (what the content compiler
admits, the only package bound for DLC, and what new plans freeze).

The two steps below describe the original isolated capacity rollout within the
selected environment. The planned combined release contains both steps: Workshop
must precede the new Scripts runtime because it first needs to read its host
messages and snapshots. Hold
all new release approvals and publication retries before deploying Workshop, and
let in-flight publications settle; release and verify Scripts with the widened
reader before resuming scriptless approvals and retries. A previously failed
build can become publishable under the wider limits, so the hold also covers
already-approved historical attempts. Keep script-bearing
approvals held until their separate enablement. Follow the full
[combined order](./workshop-package-scripts.md#deployment-order-and-rollback);
it is planned, not evidence of a completed release.

1. **Reader step.** Archive profile v2 limits, the ReleaseDocument bound and the
   apply aggregate widen in the existing schema versions. Release Scripts
   for the selected channel (`--channel preview` or `--channel prod`) and deploy
   Workshop in that environment.
   The authoring entry budget is still 1 MiB and the compiler and new plans still
   use profile v1, so no artifact above the shipped limits exists yet.
2. **Writer step.** Raise the authoring entry budget to 3 MiB and move the
   writer profile to v2 (the second commit) only after the Scripts release that
   contains step 1 is live in that environment.
   Browsers loaded before still enforce 1 MiB in the editor until reloaded.

Minimum Scripts reader for a package above the shipped limits: the Scripts
release built from the reader-step commit or later (release identifiers are
`<UTC timestamp>-<short SHA>`). Script support itself is not deployed yet, so
the first Scripts release that adds it must be built from a commit that contains
the reader step.

Older Scripts runtimes fail closed: they
reject an entry above 1 MiB, a payload above 8 MiB, an artifact above 16 MiB or a
closure above 128 MiB at archive verification or in the plan schema, without
changing the Tavern host. A ReleaseDocument above 12 MiB can make their
whole Registry Index unreadable; a 16 MiB artifact also caused the older
`registry-snapshot` to reject and block a small package in the
[release acceptance](https://github.com/1zumIQ/abyss-of-the-dao/issues/391#issuecomment-6542402218).
The 8 MiB quota keeps every MOD ReleaseDocument
below that; a DLC package above it is possible after the writer step, so step 1
must be live before then.

Rollback limitations: rolling Scripts back below the reader step leaves each
package published above the shipped limits uninstallable on that runtime, and
after a ReleaseDocument above 12 MiB is published, every installation there,
until Scripts returns; no stored content is touched. Rolling Workshop back from
the writer step to the reader step keeps every plan readable, but compiling
content above profile v1 (a new or retried build, sealed replay or
ReleaseDocument projection) fails closed until it rolls forward. Rolling Workshop
below the reader step makes Plans, Builds and Releases frozen with archive
profile v2 unreadable to it (fail closed, never rewritten), so roll forward
instead.

## Retained limits

Fields bounded by database checks keep those checks and the Workshop schemas match them: package display name 120, package summary 120, review-queue summary display name 120 within 1,024 bytes, and release asset label 120 (`WORKSHOP_ASSET_LABEL_MAX_LENGTH`). The asset label editor and upload command enforce 120; drafts and historical readers keep accepting their existing labels.

Aggregate memory and archive protections other than the script, package and installation budgets above are unchanged: 16 MiB local JSON documents, 4 MiB JSON strings and 4,096 local entries (`WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS` and `WORKSHOP_LOCAL_JSON_MAX_ENTRIES` in Domain, shared by the Previewer card admission and the Editor Tavern JSON import), 20 MiB import commands, the DYM manifest, README, CSS and path budgets, the 2 MiB opening-preset collection and 64 presets per package. The archive-expansion defenses stay: stored-only ZIP, 512 records, per-file and total byte counting before parsing, canonical metadata and signed file inventory. Account allowances are unchanged too, including the 8 MiB unpublished-content quota. A single opening preset cannot fill every field at capacity; its byte budget still applies.

## Derived values

Tavern JSON import keeps a Worldbook memo verbatim in `comment`. The separate Workshop entity display name is derived from the trimmed memo; a memo longer than the entity name capacity contributes its leading whole code points, with a compatibility warning. Extension metadata markers are not special-cased.

## Rollout

Bounds are widened in the existing schema versions; no protocol version, migration or quota changes. Readers that predate this change fail closed on the longer values, as they did before. Widen the Scripts reader before publishing longer content; when Workshop deploys first in the combined release, apply the [approval hold](#script-capacity-rollout). Workshop pages that predate the change reject snapshots with longer names until reloaded.

The producer is Workshop authoring (or an observed Tavern host); bytes can
survive in signed DYM/ReleaseDocument artifacts, Registry history, Tavern state
and cached browser/Worker clients. Current readers widen acceptance and retain
all previously supported text. Deploy updated readers before enabling the
wider writers; an older cached preview or release browser must reload to accept
the expanded titles. Field normalization, signatures, identities and aggregate
byte budgets retain their existing behavior.
