# Workshop content capacities

Source ownership follows the [capability-package specification](../../architecture/capability-package-boundaries.md): Domain owns the shared content contracts/constants, Rules owns deterministic scenario judgments, and complete Editor, Validation, Publication, Registry, Previewer and Tavern Runtime capabilities consume them. Database owns durable integrity checks and accounting triggers; feature repositories stay with their capabilities. This target ownership does not change the capacities or claim every package extraction is complete.

Issue #250 raised content validation limits that rejected otherwise readable Tavern and Workshop content. One long Worldbook comment, such as AutoCardUpdater metadata appended to SillyTavern's `comment`, previously made a whole character snapshot unreadable. This document records the supported capacities and their owners. Draft counts and rate limits are unchanged. Issue #1556 then replaced count limits that no longer matched a resource with the budgets they stood for; see [release and Registry limits](#release-and-registry-limits).

## Supported capacities

String limits count Unicode code points, matching Zod 4.6.6. Byte budgets remain independent.
Previously valid strings still fit. Older Scripts that count UTF-16 units may reject
new content containing supplementary characters near a field limit.

| Content | Capacity | Owner |
| --- | ---: | --- |
| Worldbook `comment`, `outlet_name`, `group`, `automation_id`; Regex `scriptName`; authoring, release and preview entry titles/labels | 65,536 | `WORKSHOP_CONTENT_LIMITS.name` (`WORKSHOP_CONTENT_NAME_MAX_LENGTH`) |
| Worldbook body, Regex find/replace, Tavern Helper script code (`content`) and `info` | 6,291,456, inside the 6 MiB canonical authoring entry budget | `WORKSHOP_CONTENT_LIMITS.text`; `WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES` |

The other capacities are the constants in `packages/domain/src/dymod/content-text.ts`
(`WORKSHOP_CONTENT_LIMITS`), `packages/domain/src/mod-content/primitives.ts`,
`packages/content/src/images/limits.ts`, `packages/domain/src/opening/contracts.ts`,
`packages/rules/src/entry/kinds/script-code.ts` and
`packages/domain/src/entry-content/kind-content/index.ts`.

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

`packages/domain/src/dymod/content-text.ts` exports `WORKSHOP_CONTENT_LIMITS`, the only definition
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

`packages/domain/src/dymod/content-text.ts` also owns the common content text schemas.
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
[Regex/script assets](./workshop-regex-script-assets.md). Ruleset `2026-12-31.v1`
extends it to the manifest and the whole archive, and reports each exceeded
budget with its measured size.

## Release images and private storage

One version may reference 1,024 managed images totaling 1 GiB of distinct
normalized WebP data, including the cover. These are separate objects. Only
their metadata and references enter the archive, so they do not consume ZIP
file slots individually. The manifest, rewritten README, styles and entry
documents must still fit their own budgets. A single source remains limited
to 10 MiB and its normalized output to 8 MiB. Publication processes four
images at a time. Each image can take a Workflow step, so a full release
requires more than the Free plan's 1,024 steps including orchestration.

The count keeps its value. Beyond the step, each image costs publication
statements while it holds the Registry head lock, so images are the one
release count whose cost does not shrink with their bytes. Two uploads with the
same normalized bytes are one asset (`asset_blob_duplicate`), and repeated
references to an asset add text to the documents that hold them, not images.

The private account allowance is 512 MiB across unpublished images, Regex and
script resources and outstanding reservations. Authors above the limit keep
their existing resources. New uploads require enough free space for the
reservation. The separate 16 MiB
unpublished MOD Draft allowance counts stored reference documents instead of
duplicating the bodies. Neither allowance measures browser heap usage.

### Admission and accounting

| Decision | Owner and enforcement |
| --- | --- |
| New release | Rules checks the reference count and distinct bytes against Domain's `WORKSHOP_DYMOD_LIMITS.imageCount` and `releaseImageBytes`. Publication derives the maximum asset inventory from the same count and adds one artifact. Sealing checks ordered ordinals and binds the objects to the build. |
| Private storage | Assets locks the resource owner's usage row. It compares used bytes plus all outstanding reservations and the new request with Domain's `WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES`. Converting an image consumes at most its reserved output. Entry preparation checks the replacement charge against the remaining reservations. Reuse releases the reservation without a second charge. |
| Unpublished content | Editor and Validation lock the MOD owner's usage row. Creation, new versions, saves, submission and rejected revision recovery charge the new encoded size less any allocation being replaced against Governance's `WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES`. The SQL allocation trigger applies the delta in the same transaction. |
| Release and cleanup | Finalization retires the unpublished allocation. Retained entry resources, expired intents and deleted objects release their respective charges once. An unpublished package deletion hands off every locked publication object and Registry document. Cleanup reads bounded pages ordered by source ordinal and item ID. The Registry ordinal 101 is a historical sort key pinned by the deletion guard. It can coincide with an image ordinal. |

The SQL checks keep positive resource sizes, nonnegative counters and an
exact private total up to `Number.MAX_SAFE_INTEGER`. PostgreSQL integers
represent counts and ordinals. No per-release allowance bounds a cleanup
batch. The upload command, HTTP framing check before body reads and
normalizer enforce Domain's source image limit. SQL retains the normalized
WebP profile, including dimensions and output size. The output size is the
reservation unit in shipped intents and transition guards. Changing that
unit requires a compatibility plan for outstanding uploads.

After the migration below, changing a release or account quota alone needs
no further SQL change. Check reader compatibility, validation ruleset
invalidation, archive metadata, Workflow steps and statement sizes before
raising admission. Preserve readers for earlier inventories if admission
later shrinks.

## Release and Registry limits

A limit is a byte budget wherever bytes are what a stage runs out of. A count
stays only where each item costs something its bytes do not show. Every
measurement here ran in Node on synthetic content, except the rows marked
Production, which read the published Registry of 2026-12-31. They compare
growth, not Worker or browser timings.

| Limit | Value | Why it holds | Measured |
| --- | ---: | --- | --- |
| Archive files | 4,608 | The largest Tavern JSON import (4,096 entries) with a manifest, README and 510 stylesheets. ReleaseDocument admits the same number of entries | 4,090 entries of 1 KB: build 1.7 s, verify 0.9 s, both within a 128 MiB heap; all validation rules together 0.8 s, where each may take 5 s; a simulated Tavern prepares, writes and reads 4,096 back in 1.0 s. All grow linearly |
| Archive manifest | 4 MiB | It lists every file and stores the 2 MiB opening-preset collection. The 18 MiB total did not grow, so a larger manifest leaves less payload | 1.5 MB for 4,090 entries |
| Patch operations | 4,096 | Every keyword of a full list edited one by one, beside the other fields. The operations themselves are cheap: a move clones nothing | 4,096 appends 2 ms, 4,096 replacements of a full list 5 ms, 4,096 moves past a 270 KB item 63 ms. fast-json-patch, which cloned the document for every move and copy, needed about 7 s for those moves and 3 minutes beside 100,000 rows |
| Bytes one patch copies | 8 MiB | `copy` duplicates a value, so 20 copies of a document into itself reached 154 MiB. This, not the operation count, stops them. A patch signed earlier keeps its result unless its copies exceed this | 20 self-copies took 1.0 s without it. Production: 94 patches, none with a `copy` or `move` |
| Opening presets | none | The 2 MiB Draft collection, 256 KiB per preset, the manifest and the 8 MiB directory bound them | Production: 13 presets, at most 5 in one release, about 1.5 KB each |
| Registry Index | 16 MiB | One signed document, checked before parsing. It alone bounds packages, releases per package, releases and CardManifests | 13,398 releases in 15.1 MiB: compose 1.0 s, verify 0.6 s, 26 MiB retained; 10,001 releases of one package in 11.6 MiB cost less |
| Index relations | 100,000 | One Previewer solve admits this many | Production: 1,374 in 970 releases |
| Release images | 1,024 | One Workflow step and at least two statements under the Registry head lock each | See [release images](#release-images-and-private-storage) |

Editing an array far beyond the content limits remains slow: 4,096 insertions at
the head of a list of 2.9 million items took 4.2 s, and 4,096 moves there 7.6 s
(about 5 minutes in fast-json-patch). The entry document budget bounds that
list, and validation rejects a result with more than 1,024 keywords.

### Validation measures the release

`archive.payload-limits` compiles the submission with the publication compiler
and `measureDymodContentExcess`, so it lists the complete manifest (inventory,
hashes, relations, presets and signature envelope), counts every file and adds
up the archive. Images are not published yet, so each link is measured at the
longest origin a release store may be configured with
(`WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES`, 267 bytes) and its fixed-length
pathname. A measured release can therefore be slightly larger than the
published one, never smaller. The archive builder keeps its own check before
signing. A finding carries the measured size and the limit. The Tavern import
review and the version check show the files a Draft still has room for; neither
blocks an unfinished Draft or a partial import.

One case stays with publication. A ReleaseDocument restates the payload as JSON
with image previews, so a payload at its 16 MiB budget made of heavily escaped
text can exceed the document's 18 MiB. Finalization rejects it before anything
becomes public.

### When to split Registry documents

The directory and the Index stay single documents: every reader pins one
snapshot, and splitting either adds requests and a consistency rule.

- **Opening directory (8 MiB).** Production uses 20 KB. Load presets on demand
  when the published directory passes 4 MiB.
- **Registry Index (16 MiB).** Production uses 3.6 MB, of which 18
  CardManifests take 2.7 MB (100–200 KB each); a release takes about 0.9 KB. The
  publication Worker reaches its memory before the byte budget: one delivery
  needs a 50 MiB heap at 3.6 MB, under 70 MiB at 7.4 MB, 100 MiB at 11 MB and
  120 MiB at 15.8 MB, in an isolate of 128 MB. Move CardManifests and withdrawn or
  yanked history out of the Index when it passes 8 MiB. Removed counts admitted
  10,000 releases, about 12 MB, so they did not protect that Worker either.

`index-composer.bench.ts` in Registry reads the published Index and prints its
size. A change that takes either document over its budget fails as
`REGISTRY_CONTENT_PROJECTION_INVALID` and leaves the current snapshot in place.

### Release and Registry limit rollout

Release Scripts before the Workshop Production deployment. Workshop then writes
archive profile v3, patches of more than 512 operations, releases of more than
64 presets and Indexes beyond the removed counts. Older Scripts reject a larger
archive or patch when installing that release. They reject a whole Registry
Index, and with it every installation, once it holds a release of more than 64
presets, a package of more than 256 releases, more than 10,000 packages or
releases, or more than 64 CardManifests. Workshop's own readers and writers
deploy together. Ruleset `2026-12-31.v1` retires earlier validations, so a
submission is measured again before approval.

Rolling Scripts back restores those rejections and changes no stored content.
An earlier Workshop cannot read plans and builds with archive profile v3,
validation reports with a `measurement`, or an Index beyond the removed counts,
so roll Workshop forward instead of back.

## Script, package and installation budgets

Issue #313: Tavern Helper scripts are much larger than ordinary Worldbook entries,
and raising only the authoring entry budget would move the rejection to
publication or installation. One chain of budgets, each with a single owner, is
therefore widened together. A stage never admits less than the stage before it
releases.

| Stage | Now | Owner |
| --- | ---: | --- |
| Authoring: one canonical entry, writer step | 6 MiB | `WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES` (Editor, from `WORKSHOP_ENTRY_SOURCE_MAX_BYTES` in Domain) |
| Regex/script resource: authoring entry plus its 19-byte version tag | 6 MiB + 19 B | `WORKSHOP_ENTRY_CONTENT_MAX_BYTES` (Domain) |
| Archive: one entry document, hard bound | 8 MiB | `WORKSHOP_DYMOD_LIMITS.entryDocumentBytes` |
| Archive `payload.files` total | 16 MiB | `WORKSHOP_DYMOD_LIMITS.payloadBytes` |
| Archive manifest | 4 MiB | `WORKSHOP_DYMOD_LIMITS.manifestBytes` |
| Archive files, including the manifest | 4,608 | `WORKSHOP_DYMOD_LIMITS.archiveEntries` (`RELEASE_DOCUMENT_MAX_ENTRIES`) |
| Archive total uncompressed (payload and manifest together) | 18 MiB | `WORKSHOP_DYMOD_LIMITS.totalUncompressedBytes` |
| Archive artifact (stored ZIP) | 20 MiB | `WORKSHOP_DYMOD_LIMITS.artifactBytes` |
| ReleaseDocument canonical bytes (restates the payload) | 18 MiB | `RELEASE_DOCUMENT_MAX_CANONICAL_BYTES` |
| Apply/preview artifact aggregate (declared and transferred) | 160 MiB | `WORKSHOP_TAVERN_PROTOCOL_LIMITS.artifactAggregateBytes` |
| Complete Tavern snapshot (canonical UTF-8, encode/transfer/decode) | 160 MiB | `WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes` |
| Accumulated verified ReleaseDocuments in Preview | 160 MiB | `REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES` |

`WORKSHOP_DYMOD_LIMITS` (Domain) owns the archive rows, recorded as archive
profile v3, for every reader (archive reader, closure, Scripts transport verifier,
container I/O and the archive builder's own checks); Registry readers, the
Previewer worker protocol and the consumer session derive their ReleaseDocument
bound from the single constant. The writer uses archive profile v3.
The Tavern aggregate keeps the shipped multiplicity of eight maximal artifacts.
The 6 MiB canonical entry budget includes metadata, JSON escaping, script
`data`, buttons and `info`. Text fields admit 6,291,456 Unicode code points each.
Script-specific bounds on data depth (32), bracket nesting (256) and syntax
checks are unchanged.

- **Browser response contract.** One 6 MiB entry and its read envelope must
  fit the 8 MiB browser JSON ceiling (`MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES`).
  The previous 3,500,000-byte ceiling came from the retired Vercel deployment.
- **Aggregate limits.** The 16 MiB validation snapshot includes metadata.
  The compiler separately checks 16 MiB of materialized payload, including
  Regex and script resources. Neither a remaining account balance nor passing
  the individual entry check guarantees that the whole package fits.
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
Publication plans and builds. Profiles v1 and v2 (512 files and a 2 MiB
manifest) stay frozen literals; the current limits are recorded as archive
profile v3, also literals, which new approvals freeze. Plan readers admit every
profile, so no plan, build, release or signed artifact is rewritten, and no ZIP
bytes change. Changing a frozen ZIP limit needs archive profile v4. Image counts
and external bytes are admission limits outside the frozen ZIP profile.

### Script capacity rollout

Workshop and Scripts deploy independently. Release Scripts with the wider
image and text readers before enabling larger publications in Workshop.
Drain older Workshop writers before applying the one-time migration
`20261213135535_contract_workshop_content_capacities`. Enable the updated
writer with its locked recovery check after the migration. Refresh open editors. The new ruleset `2026-12-13.v1`
uses `resources.references` v2 so validations made under the old quotas
cannot be reused. Readers still admit old bytes and signatures. Older clients
may reject a larger release or fail to read a character containing larger
fields. Roll forward the readers in that case.

### Historical archive profile v2 rollout

The original reader step raised the archive, ReleaseDocument and aggregate
limits. Its writer step enabled profile v2 and 3 MiB entries after those
readers were live.

Older Scripts runtimes fail closed: they
reject an entry above 1 MiB, a payload above 8 MiB, an artifact above 16 MiB or a
closure above 128 MiB at archive verification or in the plan schema, without
changing the Tavern host. A ReleaseDocument above 12 MiB can make their
whole Registry Index unreadable; a 16 MiB artifact also caused the older
`registry-snapshot` to reject and block a small package in the
[release acceptance](https://github.com/1zumIQ/abyss-of-the-dao/issues/391#issuecomment-6542402218).
The Draft quota does not bound ReleaseDocument size because Regex and script
resources are materialized during publication.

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

Aggregate memory and archive protections other than the script, package and installation budgets above are unchanged: 16 MiB local JSON documents, 6 MiB JSON strings and 4,096 local entries (`WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS` and `WORKSHOP_LOCAL_JSON_MAX_ENTRIES` in Domain, shared by the Previewer card admission and the Editor Tavern JSON import), 20 MiB import commands, the README, CSS and path budgets and the 2 MiB opening-preset collection. The archive-expansion defenses stay: stored-only ZIP, a bounded record count, per-file and total byte counting before parsing, canonical metadata and signed file inventory. A single opening preset cannot fill every field at capacity; its byte budget still applies.

## Derived values

Tavern JSON import keeps a Worldbook memo verbatim in `comment`. The separate Workshop entity display name is derived from the trimmed memo; a memo longer than the entity name capacity contributes its leading whole code points, with a compatibility warning. Extension metadata markers are not special-cased.
