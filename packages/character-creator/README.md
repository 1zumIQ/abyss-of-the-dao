# @daoyuan/character-creator

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Opening behavior

- A successful directory response with `presets: []` is an empty catalog state. Connection, authentication and handshake failures are separate errors. The communication page is `/workshop/embed/opening-presets`; its directory API is `/workshop/api/registry/opening-directory`. The standalone communication page has no list UI: inspect it through the creator or a logged-in API context.
- Local preset imports use the Domain schema's collection count, per-preset size and field limits. There is no separate 4 MiB file cap: valid collections can exceed it, and JSON indentation does not change their eligibility.
- MVU validation reuses the card's `registerMvuSchema` phase `mag_command_parsed_for_zod` on a copy. It does not access private helper stores, intercept registration or duplicate extension schemas. Unaccepted writes and Zod catch/coercion rewrites cannot masquerade as user-supplied values.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Opening chat draft | Envelope v6 at `daoyuan.opening.draft.v1:<encoded avatar>:<encoded chatId>` in Tavern localStorage, down-level v4 or v5 when the creator can round-trip it exactly | Read v1–v6. V6 preserves up to 20 spirit root rolls and the single ten-roll flag. V5 values may keep a fixed first turn that breaks the fixed-opening format rules, which Start and preset export still enforce; a release that reads only v4 shows its newer-version notice for such a draft. The creator bundles its own Zod for directory, preset and draft reads. An older creator that counts UTF-16 units may reject a new draft near a field limit as unreadable, even with a v4 tag. The store preserves the original and blocks overwrites. Reopen with the creator that saved it. New drafts save only editable state with `pending: null`. Writers save steps 0–3; a stored step 4 (the former overview step) opens at step 3. Historical pending is read when no IndexedDB checkpoint exists. V1/v2 normalize mvu to null and retain historical initialization; v3 retains its frozen MVU and single-message semantics |
| Opening recovery | Envelope v2 (v1 when representable) in the Tavern owner's `daoyuan-opening` IndexedDB, store `recovery`, using the existing chat key | Read v1 and v2. V2 carries the extended spirit root roll state. One record per unfinished chat. The transaction commits before any opening write to Tavern. A generated first turn is no longer checkpointed: Tavern's native generation writes it to the chat itself, and its reply receipt proves it. Checkpoints written before that change can hold the generated text, which resuming still appends. Historical pending is checkpointed on resume. Verified completion clears the checkpoint after clearing any historical pending for that chat |
| Historical opening entry ownership | entry.extra.daoyuanOpening shipped v1, no new writer | Read attemptId/avatar/chatId/retainedHash/settingHash solely for old pending recovery; never lock editable body or delete entry by hash |
| Opening book receipt | book.extra.daoyuanOpening independent v1 | attemptId/avatar/chatId proves first save; separate from entry ownership/editable content |
| Opening message completion | initial-message extra.daoyuanOpening independent v2 | Read v1/v2. V2 records single-message or two-message layout; v1 normalizes to single-message. Server readback proves completion and prevents reinitializing or appending to completed openings |
| Opening setup/reply receipts | message.extra.daoyuanOpeningSetup and message.extra.daoyuanOpeningReply, independent v1 lineages | attemptId/worldbookName identifies the exact setup at message 0 and reply at message 1. A generated reply receives its receipt while Tavern still streams it, and a reply that did not finish is removed. Tool-call records that Tavern saves ahead of the reply are skipped when locating it. Creation receipts do not prove native MVU processing or completion |
