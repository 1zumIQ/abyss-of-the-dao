# @daoyuan/character-creator

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Vue character creator: preset selection, Draft state/persistence, random draws and selection, undo history, localized opening messages, startup preflight/failure presentation and creation-specific Host orchestration

## Explicit entry examples

`/app`, `/startup`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Opening chat Draft/pending | Envelope v4 at `daoyuan.opening.draft.v1:<encoded avatar>:<encoded chatId>` | Read v1–v4, no write on read. V4 distinguishes single-message recovery from two-message openings; freeze settingEntries, setupText, verified mvu and the generated firstText when available. V1/v2 normalize mvu to null and retain historical initialization; v3 retains its frozen MVU and single-message semantics |
| Historical opening entry ownership | entry.extra.daoyuanOpening shipped v1, no new writer | Read attemptId/avatar/chatId/retainedHash/settingHash solely for old pending recovery; never lock editable body or delete entry by hash |
| Opening book receipt | book.extra.daoyuanOpening independent v1 | attemptId/avatar/chatId proves first save; separate from entry ownership/editable content |
| Opening message completion | initial-message extra.daoyuanOpening independent v2 | Read v1/v2. V2 records single-message or two-message layout; v1 normalizes to single-message. Server readback proves completion and prevents reinitializing or appending to completed openings |
| Opening setup/reply receipts | message.extra.daoyuanOpeningSetup and message.extra.daoyuanOpeningReply, independent v1 lineages | attemptId/worldbookName identifies the exact setup at message 0 and reply at message 1. Creation receipts do not prove native MVU processing or completion |
