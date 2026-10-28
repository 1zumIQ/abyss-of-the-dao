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
| Tavern Helper script code (`content`) and `info` | 4,194,304, inside the 1 MiB canonical authoring entry budget | `WORKSHOP_CONTENT_LIMITS.text`; `WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES` |
| Tavern Helper script code bracket nesting checked by the syntax rule | 256 levels | `WORKSHOP_SCRIPT_CODE_MAX_NESTING` (Rules `entry/script-code`) |
| Tavern Helper script `data` structural depth | 32 | `WORKSHOP_SCRIPT_DATA_MAX_DEPTH` |

Editor `maxLength`, Tavern JSON import, drafts, validation, publication, signed DYM verification, Registry/ReleaseDocument readers, the Character Creator and Tavern read/write contracts reuse these owners instead of repeating numbers.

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
whole canonical script body, including `data`, counts toward the 1 MiB entry
section limit. Besides the `data` depth that bounds JSON recursion, the only
script-specific bound is the syntax rule's nesting depth: the JavaScript parser
recurses per bracket level, so deeper code is reported as
`script_nesting_exceeded` at its location instead of depending on the
validator's stack size. It is a parser-capacity bound, not a host limit, and it
is part of the validation ruleset (`2026-10-27.v1`).

## Retained limits

Fields bounded by database checks keep those checks and the Workshop schemas match them: package display name 120, package summary 120, review-queue summary display name 120 within 1,024 bytes, and release asset label 120 (`WORKSHOP_ASSET_LABEL_MAX_LENGTH`). The asset label editor and upload command enforce 120; drafts and historical readers keep accepting their existing labels.

Aggregate memory and archive protections are unchanged: the 64 MiB snapshot, 16 MiB local JSON documents, 4 MiB JSON strings, 4,096 local entries, 20 MiB import commands, DYM artifact/payload/manifest/file budgets, the 2 MiB opening-preset collection and 64 presets per package. A single opening preset cannot fill every field at capacity; its byte budget still applies.

## Derived values

Tavern JSON import keeps a Worldbook memo verbatim in `comment`. The separate Workshop entity display name is derived from the trimmed memo; a memo longer than the entity name capacity contributes its leading whole code points, with a compatibility warning. Extension metadata markers are not special-cased.

## Rollout

Bounds are widened in the existing schema versions; no protocol version, migration or quota changes. Readers that predate this change fail closed on the longer values, as they did before. Release Scripts with the widened readers before the Workshop release that lets authors write longer content, so a published package is not rejected by a supported Scripts release. Workshop pages that predate the change reject snapshots with longer names until reloaded.

The producer is Workshop authoring (or an observed Tavern host); bytes can
survive in signed DYM/ReleaseDocument artifacts, Registry history, Tavern state
and cached browser/Worker clients. Current readers widen acceptance and retain
all previously supported text. Deploy updated readers before enabling the
wider writers; an older cached preview or release browser must reload to accept
the expanded titles. Field normalization, signatures, identities and aggregate
byte budgets retain their existing behavior.
