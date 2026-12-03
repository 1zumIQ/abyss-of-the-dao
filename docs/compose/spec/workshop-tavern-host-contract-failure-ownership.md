# Tavern host completion and failure ownership

## Host completion

JS-Slash-Runner `saveSettings()` is `() => Promise<void>`. Successful completion does not return a boolean sentinel and does not prove persistence: native saveSettings returns without saving while settings are loading or a response-length override is active (it reschedules its debounced save) and after a request it caught as failed. A binding write therefore subscribes to SillyTavern's `settings_updated`, which only a successful save emits, before it changes the bindings. Each event then selects a read with the existing bounded `/api/settings/get` target decoder and exact comparison. A save whose payload predates the change emits the event too, so a mismatch waits for the next one until the host read deadline. Rejection, malformed/oversized data, missing/duplicate targets and a mismatch at the deadline fail closed. A decodable readback without the target reports the existing host v7 `readback-mismatch` reason; `settings-response-invalid` stays limited to undecodable settings structure. All host writers with durable guarantees rely on their actual event/API readbacks, except that an apply Worldbook write defers its verification to the apply's single final capture as described below.

Helper's `setCurrentCharLorebooks({ additional })` (JS-Slash-Runner 4.9-4.11) changes `world_info.charLore` in memory and always schedules both `saveSettingsDebounced` and `saveCharacterDebounced`. The binding write schedules the same public `getContext().saveSettingsDebounced` (SillyTavern 1.18 and 1.19) instead of calling saveSettings, so the one debounced timer submits settings once whatever the setter does. The character save stays: neither host exposes `cancelDebounce`, `saveCharacterDebounced` or a settings-only charLore setter, and the binding writer leaves the host’s shared timers alone. Removing it needs a JS-Slash-Runner setter that skips the character save for an additional-only change, or a cancellable or settings-only binding setter.

## Failure presentation

Provider owns session/prepared/baseline lifecycle. It forwards prepare/apply Tavern action failures to Picker after clearing owned state; it does not reinterpret Controller failures through the Worker/Resolver policy. Picker uses exhaustive Controller code, partial flag and bounded diagnostics. Expected cancellation/staleness/session invalidation is quiet; actionable input/host/write/readback, partial apply and unknown outcomes are reported once. Real Worker/Resolver/Registry failures keep their existing policy.

## One-shot apply

A prepared apply is consumed once confirmation starts, regardless of success, known failure or unexpected outcome. End progress and prepared UI state in every case. Starting a fresh capture first terminates the old prepared capability. Replace baseline only after Controller supplies a complete verified result and Worker imports it successfully.

On failure, invalidate only a baseline still holding that plan's source snapshot and lease, so a late failure cannot clear a newer read even with the same snapshot ID. Without a baseline capability, close the apply gate and require a fresh capture; derive prepared availability directly from that capability. Do not leave an old confirmation action or stuck mutation/verifying indicator.

## Verification boundary

Use the real void success shape, strict persistence failures and Provider/Picker observable behavior. Partial apply must show host write/readback diagnostics and never claim an uncommitted engine failure. Preserve exactly-once reporting, historical schemas and durable rules; this behavior does not change protocol versions.

## Worldbook mutation reads

Worldbook capture reads use the existing [read scopes](./workshop-tavern-capture-read-scope.md#freshness). The captured raw book supplies the write precondition and the host fields to preserve. The durable preflight determines whether the managed book already exists.

On SillyTavern and TauriTavern, the parent Tavern page checks the active `worldInfoCache` against preflight. A conflicting cached edit blocks submission. The page posts the complete document once to `/api/worldinfo/edit` and requires an HTTP acknowledgement of `{ ok: true }`. It then reconciles the cache, preserving any newer local edit, and emits `worldinfo_updated`. Apply independently verifies persistence in its final capture.

On TauriTavern, the page checks for a cached conflict, drains pending debounced native saves with `flushWorldInfoSaves` under the pre-submission read deadline, then rechecks the cache before submission. Workshop never stages its document in `dirtyWorldInfos`, so a later native flush cannot retry a failed Workshop edit. An already in-flight immediate save on TauriTavern 2.3 (outside its flush queue) or a concurrent editor save during the POST remains outside Workshop's fence.

On SillyTavern, the direct edit leaves other books' debounced saves pending. A native editor save already queued for the same book can match the bytes on disk, pass the cache check and later overwrite the Workshop edit, even after final readback. This upstream limitation is tracked in [#795](https://github.com/1zumIQ/abyss-of-the-dao/issues/795).

For managed replacements submitted through the historical bridge methods, the last pre-write check reloads the `/api/settings/get` name index, so a target that disappeared, appeared or became ambiguous after the adapter snapshot is rejected before the write. After saving, the owner compares the persisted file with the submitted document. SillyTavern answers `/api/worldinfo/get` for a missing file with `{ entries: {} }`, so content equal to anything else proves the file exists; confirmation rereads only that content and reloads the index only when comparing with the placeholder.

The current `applyWorldbookWrites` methods use the preflight capture for primary switches and managed replacement. Creation also checks the durable name index before submission. First binding uses its bounded event-driven settings confirmation because an uncorrelated `settings_updated` can be stale. Normally that adds one settings confirmation read beyond the two full captures. An ordinary existing managed plus separate-primary apply therefore reads settings 2 and Worldbook 4 (primary 2 + managed 2), excluding previews, unrelated candidate books, fallback, first binding and retries. Character Regex and script writes keep their dedicated durable activation checks. Successful optimized saves are recorded `unknown` until the final full-target comparison proves them `confirmed`; a failure never promotes them, and the latch holds unsettled writes. The final capture retries a read failure once and never retries a write. An index change after the write is left to that final verification, whose full capture rejects an ambiguous target.
