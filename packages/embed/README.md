# @daoyuan/embed

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

React-free embedding primitives for code that runs in a host page or an iframe: the common iframe message and theme protocol (message codecs, the theme query contract and host theme resolution) and business-free host-embedding mechanisms (capability detection, random IDs, parent-window lookup and the SillyTavern `#chat` page predicate, window-module injection, iframe permissions, abort-signal composition, embed frame copy and diagnostics). It depends on Schema alone, so models and server packages that name a protocol value stay outside the UI and Modal change surface; no frame, status view, React hook or business policy

## Explicit entry examples

`/protocol/messages`, `/protocol/theme`, `/protocol/host-theme`, `/host/capabilities`, `/host/parent-window`, `/host/window-module`, `/host/random-id`, `/host/frame-copy`

Wiki and Workshop embed documents share `/host/transparent-canvas.css`. Their
iframe hosts use a transparent background and `color-scheme: normal` to match
the embedded document. The app theme controls the dialog colors.

The iframe message lineage is recorded with Applause's messages in the [Applause README](../applause/README.md#wire-lineages).

## Regional availability

`/host/regional-availability` probes the Scripts CDN marker with an 800 ms default
deadline. Frames share a pending probe and its result on the accessible Tavern
host window, keyed by target app origin. A recognized result or an explicit
iframe denial lives for 60 seconds. An unknown response lives for 15 seconds.
Network changes clear both. Only the Production and Preview app origins use
the CDN marker. Other origins open directly unless an iframe has reported a denial.
The marker reflects the CDN request's egress, so its `restricted` lets passive
work skip but never ends an explicit attempt: `isRegionalDenialConfirmed` is
true only for a denial the target origin's own iframe reported, and a forced
recheck replaces it.

## Wire lineages

`/protocol/regional-denial` owns the v1 pre-ready denial envelope. Wiki and
Workshop edge documents send it to independently released Tavern hosts.
Its data contains the source `daoyuan-embed-unavailable`, type
`region-unavailable`, and the route. Applause also requires its fresh channel
ID from the iframe fragment. Consumers validate the sending origin, frame,
expected route and applicable channel before recording a denial. The v1
reader is retained while independent clients and edge documents can exchange it.
