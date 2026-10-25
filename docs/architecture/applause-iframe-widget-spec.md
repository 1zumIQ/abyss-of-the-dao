# Third-Party Applause Iframe Widget

Integration instructions are in [the public guide](../guides/daoyuan-applause.md). This specification owns shared iframe architecture and message/security/runtime contracts. Real macOS/iOS Tauri acceptance remains separate from local implementation evidence.

`<daoyuan-applause>` is a headless host-styled native-button control. DaoYuan owns Auth, quota, writes, feedback and login. One surface runtime/iframe belongs to its owner Document, with one active instance at a time; an accessible SillyTavern child frame installs that runtime in the host realm. The full-viewport top-layer iframe cannot be clipped by child overflow/transform/stacking. Unsupported top-layer engines fail closed. This V2 contract has no old route/attribute/event/frame-part facade.

## Ownership and configuration

Applause owns both sides of its feature interaction: host elements and coordinator, iframe client state/UI, diagnostics, retries and teardown, with their tests. Wiki keeps the configured `/embed/applause` route, page composition and Auth/provider/origin bindings. Scripts keeps the configured loader entrypoint and artifact/release assembly. Lifecycle code does not remain App-owned merely because its file is named `entrypoint`, `bootstrap` or a route component. Auth owns the shared external-auth bridge; the Applause host adapter supplies concrete host discovery/navigation. These are the [accepted package boundaries](./capability-package-boundaries.md), not a claim that every current App-local implementation has moved.

Each element validates character-id, optional version/aria-label, disabled; owns Shadow DOM button with surface/visual parts and visual-only slot; normalizes input and mirrors runtime state. Never nest interactive slot content. A Document coordinator registers instances/revisions, prewarms near viewport, captures pointer/key arbitration, converts anchors, and dispatches public events. Owner-realm runtime owns one iframe, deadlines/retry/disposal, coordinates, focus restoration, scroll/resize, exact origin/source/channel/owner/revision validation and constrained external-auth host adapter.

Iframe route is `/embed/applause`, with no URL target/version/instance identity. Validated messages set target; its React owner alone generates deltas/hold timing and runs Auth/quota/write/feedback. Hidden prewarm becomes top layer only for feedback/auth; full viewport is 100vw/100dvh and both element/document use color-scheme normal.

Immutable script-level data-app-origin cannot be overridden by elements; conflicting repeated load rejects later configuration. data-local-mode registers the element in the current document and still promotes surface to accessible Tavern host. Required character-id is numeric, absent version uses default, explicitly invalid version fails, aria-label is localized accessible name, disabled neither loads nor steals events. Changing target/version increments revision, cancels gestures, closes owned surface, rejects late old messages, then validates new configuration.

## Input and lifecycle

First valid gesture owns the lock. Other instances are runtime-blocked without pretending exhausted/host-disabled. Visible hit-tested element input wins over card bubbling/decorative layers; real unrelated overlay wins. Disabled/offscreen instances do not arbitrate. Native Space/Enter/Escape retain keyboard semantics.

While feedback covers the host, the iframe renders a transparent non-tabstop native continuation trigger at owner anchor using the same hold handlers. Inside it continues applause; outside is close surface. Never synthesize/pass clicks into host. Host sends pointer-start/move/end/cancel and key-start/end, never delta counts.

Before ready, queue at most one complete active-owner gesture sequence in order. A finished press replays once; held press uses elapsed threshold without generating network-wait catch-up. Loading does not accumulate additional clicks; cancel/bounds/revision/removal discards it.

Surface is mutually exclusive closed/feedback/auth. Owner lock releases on settle/cancel/error/disconnect. Feedback, quota viewing, login replacement, outside/Escape close, focus return, host visibility, target switch and late messages follow owning handshake/state codecs. A user write is never repeated by iframe retry. Load/handshake failures remain finite public errors; internal payload/credentials/exception text do not leak.

## Security and verification

All final postMessage sends execute in surface-owner realm so event.source equals iframe.parent; nested compatibility must not relax source checks. Pin exact DaoYuan origin and frame Window, channel, instance owner/revision and current connection. External navigation permits only the registered Auth URL/attempt shape, not arbitrary URL/credential transport. Sandbox/storage/popup permissions preserve Auth contract. Destroy listeners, captures, timers, iframe and host subscriptions when no owner remains; stale responses cannot revive disposed runtime.

Verify singleton ownership across host/child instances, complete viewport and top-layer behavior, conflict/configuration revisions, pointer/key cancellation and exactly-once queue replay, login/feedback mutual exclusion, focus/escape/accessibility, strict message rejection, host-scoped Auth relay, and no leaked runtime after disposal. Use real Tavern fixtures for realm/source/sandbox/Storage Access semantics.
