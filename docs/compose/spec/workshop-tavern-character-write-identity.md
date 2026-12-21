# Workshop Tavern character write identity

## Capture precondition

From one `SillyTavern.getContext()` read, capture `sessionIndex = context.characterId`, the exact `characters[sessionIndex].avatar`, and the complete raw `regex_scripts` collection. The Scripts adapter decodes this host capture and retains normalized snapshot Regex separately from the exact private write precondition. Controller capture/prepared records carry the original `sessionIndex + avatar + rawRegexes`; do not serialize it into public snapshots, MessagePort messages or durable ledgers.

Avatar identifies the persistent file. Session index proves the same active context position. The raw collection proves unchanged content. None can replace the others.

## Write and durable confirmation

Immediately before writing, reread context and require equal index type/value, exact avatar and deep-equal complete raw Regex. Any mismatch is a mutation conflict before persistence requests. Retain fresh collection uniqueness, merge/replace, removal and managed-order checks.

Post JSON to `/api/characters/merge-attributes`, targeting the captured avatar and changing only `data.extensions.regex_scripts`; require successful HTTP completion. Do not derive filenames from display names or fall back to iframe `writeExtensionField`.

Read `/api/characters/get` using that same avatar as `avatar_url`. Normalize expected values using JSON persistence semantics and compare the entire stored Regex collection exactly. Non-2xx, invalid data or mismatch retains failure/partial-outcome semantics.

The Tavern page orders observed character form saves and Workshop merges per avatar. It registers a form save at dispatch even when no Workshop action is active. A pending or indeterminate write blocks a new Workshop submission even if the loaded settings have returned to their stored value. An edit made while a merge is in flight keeps its original payload and follows that merge. Different avatars proceed independently. This ordering covers requests through the page observer. Stock Tavern has no server-side character revision check for writes from another tab or an external client.

A single overlapping Helper save can restore the reviewed Regex array during a merge or reload. Wait for its successful HTTP response within the read deadline. Read the card again and check the avatar, session, loaded collection, posted and stored source Regexes and changed Helper settings before allowing one narrow Regex merge. Recheck submission authority, storage and loaded state. A full editor save, a different Regex array, an unconfirmed save or further concurrent changes cannot authorize recovery. The script writer never replays a stale script collection over Helper edits.

A confirmed script write that lands after its deadline still updates the matching form's hidden JSON before the activation guard. The next apply can then activate the stored scripts without a second write, and a later native form save keeps the switch.

Only after confirmed write and readback does `getOneCharacter` load the card into memory. In the task of the identity check that follows, a character form editing this card (`#form_create` in edit mode, `#avatar_url_pole` naming the avatar) takes the loaded card's `json_data` as its hidden `#character_json_data`, as selecting the card does. A native form save sends that JSON as the base of the whole stored card, so it then keeps every stored extension, the new collection, Helper's variables and other extensions alike, however stale or empty the form was. The visible fields, and drafts typed into them, are separate inputs and stay. A form editing another card or creating one is left alone, and a loaded card without `json_data` fails the write as unsynchronized. Without a character form the write is refused before any request. The writer neither reselects the character nor reloads the chat. Once the whole apply is verified and its outcome recorded, the controller asks the owner's `reloadWorkshopChat` to re-render the chat once, as the apply's last step, only if this apply wrote the Regex collection and neither the captured card nor the chat changed meanwhile.

For a card whose Regexes are already authorized, the active SillyTavern script can repaint the displayed slice of the in-memory chat with `redisplayChat`. The owner emits `chat_id_changed` for that same chat to refresh the native Regex panel, as Tavern Helper does. This avoids reselecting the character and broadcasting `CHAT_LOADED`, both of which schedule a full settings save.

First-use consent and hosts without the renderer keep the native chat reload. If the user grants consent while that reload holds the host lock, the owner runs the follow-up reload SillyTavern skipped. Both refresh paths wait up to 60 seconds for an in-flight chat save and recheck the card and chat. A failed refresh or a stalled save leaves the verified result intact and offers a manual refresh. No-op, refused, failed and replayed applies never refresh the chat.

For a PNG placed directly in the characters directory, SillyTavern can supply a new timestamped chat name on every read when the raw card has no `chat`. A Regex or script refresh keeps the previous name in memory only when the same character form still selects it and the refreshed raw card has no stored name. The hidden card JSON keeps the exact refreshed bytes. No extra character or chat save is requested.

## Compatibility and verification

The owner bridge is live across independently loaded Scripts entrypoints; preserve supported mixed-version behavior under [schema evolution](../../architecture/schema-evolution.md). Earlier prelaunch changes are not permission to rebaseline shipped bytes or remove readers.

Regression targets have display names different from avatar filenames. Independently prove rejection before writes for a changed session index, changed avatar and changed raw collection. Verify exact-target merge/readback and all persistence failure classes. Never repair external character files as part of an ordinary implementation change.
