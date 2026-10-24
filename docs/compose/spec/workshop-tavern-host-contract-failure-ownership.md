# Tavern host completion and failure ownership

## Host completion

JS-Slash-Runner `saveSettings()` is `() => Promise<void>`. Successful completion does not return a boolean sentinel and does not prove persistence. After `rebindCharWorldbooks`, await it, then use the existing bounded `/api/settings/get` target decoder and exact comparison as durable confirmation. Rejection, malformed/oversized data, missing/duplicate targets and mismatch fail closed. All host writers with durable guarantees rely on their actual event/API readbacks.

## Failure presentation

Provider owns session/prepared/baseline lifecycle. It forwards prepare/apply Tavern action failures to Picker after clearing owned state; it does not reinterpret Controller failures through the Worker/Resolver policy. Picker uses exhaustive Controller code, partial flag and bounded diagnostics. Expected cancellation/staleness/session invalidation is quiet; actionable input/host/write/readback, partial apply and unknown outcomes are reported once. Real Worker/Resolver/Registry failures keep their existing policy.

## One-shot apply

A prepared apply is consumed once confirmation starts, regardless of success, known failure or unexpected outcome. End progress and prepared UI state in every case. Starting a fresh capture first terminates the old prepared capability. Replace baseline only after Controller supplies a complete verified result and Worker imports it successfully.

On failure, invalidate only a baseline still holding that plan's source snapshot and lease, so a late failure cannot clear a newer read even with the same snapshot ID. Without a baseline capability, close the apply gate and require a fresh capture; derive prepared availability directly from that capability. Do not leave an old confirmation action or stuck mutation/verifying indicator.

## Verification boundary

Use the real void success shape, strict persistence failures and Provider/Picker observable behavior. Partial apply must show host write/readback diagnostics and never claim an uncommitted engine failure. Preserve exactly-once reporting, historical schemas and durable rules; this behavior does not change protocol versions.

## Worldbook mutation reads

Worldbook mutation reads stay uncached HTTP reads. Helper/host Worldbook caches and name lists describe only this tab, and `saveWorldInfo` updates its cache before the debounced HTTP save, so they cannot prove a write precondition or persistence; they remain valid for UI refresh and non-durable observation. The `worldinfo_updated` event only selects the committed data that the persisted readback must equal.

One mutation proves its target in the `/api/settings/get` name index once: the adapter snapshot before managed replacement, the owner check before an enabled-state change, and the absence check before creation. SillyTavern answers `/api/worldinfo/get` for a missing file with `{ entries: {} }`, so the owner's last pre-write check and durable confirmation reread only the Worldbook content and reload the index only when comparing with that placeholder. Managed replacement drops from 3 settings + 3 Worldbook reads to 1 + 3, creation from 3 + 1 to 2 + 1, an enabled-state change from 2 + 2 to 1 + 2, and a replacement rejected at the owner's last check from 2 + 2 to 1 + 2.
