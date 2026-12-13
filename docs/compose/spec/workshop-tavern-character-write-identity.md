# Workshop Tavern character write identity

## Capture precondition

From one `SillyTavern.getContext()` read, capture `sessionIndex = context.characterId`, the exact `characters[sessionIndex].avatar`, and the complete raw `regex_scripts` collection. The Scripts adapter decodes this host capture and retains normalized snapshot Regex separately from the exact private write precondition. Controller capture/prepared records carry the original `sessionIndex + avatar + rawRegexes`; do not serialize it into public snapshots, MessagePort messages or durable ledgers.

Avatar identifies the persistent file. Session index proves the same active context position. The raw collection proves unchanged content. None can replace the others.

## Write and durable confirmation

Immediately before writing, reread context and require equal index type/value, exact avatar and deep-equal complete raw Regex. Any mismatch is a mutation conflict before persistence requests. Retain fresh collection uniqueness, merge/replace, removal and managed-order checks.

Post JSON to `/api/characters/merge-attributes`, targeting the captured avatar and changing only `data.extensions.regex_scripts`; require successful HTTP completion. Do not derive filenames from display names or fall back to iframe `writeExtensionField`.

Read `/api/characters/get` using that same avatar as `avatar_url`. Normalize expected values using JSON persistence semantics and compare the entire stored Regex collection exactly. Non-2xx, invalid data or mismatch retains failure/partial-outcome semantics.

Only after confirmed write and readback does `getOneCharacter` load the card into memory. In the task of the identity check that follows, a character form editing this card (`#form_create` in edit mode, `#avatar_url_pole` naming the avatar) takes the loaded card's `json_data` as its hidden `#character_json_data`, as selecting the card does. A native form save sends that JSON as the base of the whole stored card, so it then keeps every stored extension, the new collection, Helper's variables and other extensions alike, however stale or empty the form was. The visible fields, and drafts typed into them, are separate inputs and stay. A form editing another card or creating one is left alone, and a loaded card without `json_data` fails the write as unsynchronized. Without a character form the write is refused before any request. The writer neither reselects the character nor reloads the chat, and nothing re-renders the chat after the apply: SillyTavern's chat reload cancels a pending chat save and reads the chat back from storage, which drops messages it has not saved yet. SillyTavern applies the new Regexes to messages it renders next, and to the whole chat when it next loads it.

## Compatibility and verification

The owner bridge is live across independently loaded Scripts entrypoints; preserve supported mixed-version behavior under [schema evolution](../../architecture/schema-evolution.md). Earlier prelaunch changes are not permission to rebaseline shipped bytes or remove readers.

Regression targets have display names different from avatar filenames. Independently prove rejection before writes for a changed session index, changed avatar and changed raw collection. Verify exact-target merge/readback and all persistence failure classes. Never repair external character files as part of an ordinary implementation change.
