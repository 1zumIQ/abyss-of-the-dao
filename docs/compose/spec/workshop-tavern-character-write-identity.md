# Workshop Tavern character write identity

## Capture precondition

From one `SillyTavern.getContext()` read, capture `sessionIndex = context.characterId`, the exact `characters[sessionIndex].avatar`, and the complete raw `regex_scripts` collection. The Scripts adapter decodes this host capture and retains normalized snapshot Regex separately from the exact private write precondition. Controller capture/prepared records carry the original `sessionIndex + avatar + rawRegexes`; do not serialize it into public snapshots, MessagePort messages or durable ledgers.

Avatar identifies the persistent file. Session index proves the same active context position. The raw collection proves unchanged content. None can replace the others.

## Write and durable confirmation

Immediately before writing, reread context and require equal index type/value, exact avatar and deep-equal complete raw Regex. Any mismatch is a mutation conflict before persistence requests. Retain fresh collection uniqueness, merge/replace, removal and managed-order checks.

Post JSON to `/api/characters/merge-attributes`, targeting the captured avatar and changing only `data.extensions.regex_scripts`; require successful HTTP completion. Do not derive filenames from display names or fall back to iframe `writeExtensionField`.

Read `/api/characters/get` using that same avatar as `avatar_url`. Normalize expected values using JSON persistence semantics and compare the entire stored Regex collection exactly. Non-2xx, invalid data or mismatch retains failure/partial-outcome semantics.

Only after confirmed write and readback does `getOneCharacter` load the card into memory, and the writer then puts the confirmed collection into the editor form's hidden `#character_json_data` card JSON, as SillyTavern's own `writeExtensionField` does, so a later native form save cannot restore the replaced collection. Only `regex_scripts` changes; the form's other fields and drafts stay. Immediately before submission the writer checks that the form can take the collection: an unreadable form, or an empty one for a non-empty collection, refuses the write before any request. The writer neither reselects the character nor reloads the chat. Once the whole apply is verified, the controller asks the owner's `reloadWorkshopChat` to re-render the current chat once, only if this apply wrote the Regex collection and the captured card is still current; a reload failure leaves the verified result as it is.

## Compatibility and verification

The owner bridge is live across independently loaded Scripts entrypoints; preserve supported mixed-version behavior under [schema evolution](../../architecture/schema-evolution.md). Earlier prelaunch changes are not permission to rebaseline shipped bytes or remove readers.

Regression targets have display names different from avatar filenames. Independently prove rejection before writes for a changed session index, changed avatar and changed raw collection. Verify exact-target merge/readback and all persistence failure classes. Never repair external character files as part of an ordinary implementation change.
