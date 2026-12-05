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
| Opening chat draft | Envelope v5 at `daoyuan.opening.draft.v1:<encoded avatar>:<encoded chatId>` in Tavern localStorage, down-level v4 for every draft v4 holds exactly | Read v1–v5. V5 values may keep a fixed first turn that breaks the fixed-opening format rules, which Start and preset export still enforce; a release that reads only v4 shows its newer-version notice for such a draft and reads every other. New drafts save only editable state with `pending: null`. Writers save steps 0–3; a stored step 4 (the former overview step) opens at step 3. Historical pending is read when no IndexedDB checkpoint exists. V1/v2 normalize mvu to null and retain historical initialization; v3 retains its frozen MVU and single-message semantics |
| Opening recovery | Envelope v1 in the Tavern owner's `daoyuan-opening` IndexedDB, store `recovery`, using the existing chat key | One record per unfinished chat. The transaction commits before any opening write to Tavern and before appending a generated first turn. Historical pending is checkpointed on resume. Verified completion clears the checkpoint after clearing any historical pending for that chat |
| Historical opening entry ownership | entry.extra.daoyuanOpening shipped v1, no new writer | Read attemptId/avatar/chatId/retainedHash/settingHash solely for old pending recovery; never lock editable body or delete entry by hash |
| Opening book receipt | book.extra.daoyuanOpening independent v1 | attemptId/avatar/chatId proves first save; separate from entry ownership/editable content |
| Opening message completion | initial-message extra.daoyuanOpening independent v2 | Read v1/v2. V2 records single-message or two-message layout; v1 normalizes to single-message. Server readback proves completion and prevents reinitializing or appending to completed openings |
| Opening setup/reply receipts | message.extra.daoyuanOpeningSetup and message.extra.daoyuanOpeningReply, independent v1 lineages | attemptId/worldbookName identifies the exact setup at message 0 and reply at message 1. Creation receipts do not prove native MVU processing or completion |
