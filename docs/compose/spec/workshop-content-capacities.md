# Workshop content capacities

Issue #250 raised content validation limits that rejected otherwise readable Tavern and Workshop content. One long Worldbook comment, such as AutoCardUpdater metadata appended to SillyTavern's `comment`, previously made a whole character snapshot unreadable. This document records the supported capacities and their owners. Account quotas, package/draft counts, private-blob quotas and rate limits are unchanged.

## Supported capacities

Lengths count UTF-16 code units, matching Zod string bounds.

| Content | Capacity | Owner |
| --- | ---: | --- |
| Observed Tavern Worldbook entry, Regex, card and active preset names | 65,536 | `WORKSHOP_TAVERN_READ_LIMITS.name` |
| Tavern write entry and Regex names (managed entry markers) | 4,096 | `WORKSHOP_TAVERN_PROTOCOL_LIMITS.name` |
| Tavern write keywords and Regex trim strings | 1,024 items × 16,384 | `WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords` / `keyword` (equal to read) |
| Worldbook `comment`, `outlet_name`, `group`, `automation_id`; Regex `scriptName` | 16,384 | `WORKSHOP_DYMOD_ENTRY_TEXT_MAX_LENGTH` (Workshop `WORKSHOP_ENTRY_TEXT_MAX_LENGTH`) |
| Workshop description text | 16,384 | `WORKSHOP_DESCRIPTION_MAX_LENGTH` |
| Entity, image theme and tag names | 256 | `IMAGE_NAME_MAX_LENGTH` |
| Image comments | 4,096 | `IMAGE_COMMENT_MAX_LENGTH` |
| Opening names / single-line fields / paragraphs / opening text | 256 / 2,048 / 32,768 / 65,536 | `OPENING_*_MAX_LENGTH` |
| One opening preset | 256 KiB | `OPENING_PRESET_MAX_BYTES` |

Editor `maxLength`, Tavern JSON import, drafts, validation, publication, signed DYM verification, Registry/ReleaseDocument readers, the Character Creator and Tavern read/write contracts reuse these owners instead of repeating numbers.

## Retained limits

Fields bounded by database checks keep those checks and the Workshop schemas match them: package display name 120, package summary 120, review-queue summary display name 120 within 1,024 bytes, and release asset label 120 (`WORKSHOP_ASSET_LABEL_MAX_LENGTH`). The asset label editor and upload command enforce 120; drafts and historical readers keep accepting their existing labels.

Aggregate memory and archive protections are unchanged: the 64 MiB snapshot, 16 MiB local JSON documents, 4 MiB JSON strings, 4,096 local entries, 20 MiB import commands, DYM artifact/payload/manifest/file budgets, the 2 MiB opening-preset collection and 64 presets per package. A single opening preset cannot fill every field at capacity; its byte budget still applies.

## Derived values

Tavern JSON import keeps a Worldbook memo verbatim in `comment`. The separate Workshop entity display name is derived from the trimmed memo; a memo longer than the entity name capacity contributes its leading whole code points, with a compatibility warning. Extension metadata markers are not special-cased.

## Rollout

Bounds are widened in the existing schema versions; no protocol version, migration or quota changes. Readers that predate this change fail closed on the longer values, as they did before. Release Scripts with the widened readers before the Workshop release that lets authors write longer content, so a published package is not rejected by a supported Scripts release. Workshop pages that predate the change reject snapshots with longer names until reloaded.
