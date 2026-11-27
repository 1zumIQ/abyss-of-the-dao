# @daoyuan/embed

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

React-free embedding primitives for code that runs in a host page or an iframe: the common iframe message and theme protocol (message codecs, the theme query contract and host theme resolution) and business-free host-embedding mechanisms (capability detection, random IDs, parent-window lookup and the SillyTavern `#chat` page predicate, window-module injection, iframe permissions, abort-signal composition, embed frame copy and diagnostics). It depends on Schema alone, so models and server packages that name a protocol value stay outside the UI and Modal change surface; no frame, status view, React hook or business policy

## Explicit entry examples

`/protocol/messages`, `/protocol/theme`, `/protocol/host-theme`, `/host/capabilities`, `/host/parent-window`, `/host/window-module`, `/host/random-id`, `/host/frame-copy`

Transparent detail embeds share `/host/transparent-canvas.css`. Wiki and Workshop
load it as a stylesheet and the Terms Widget bundles it into its shadow styles
as text. Keep the iframe and embedded document on the same browser color scheme.
The app theme still controls the dialog colors.

The iframe message lineage is recorded with Applause's messages in the [Applause README](../applause/README.md#wire-lineages).
