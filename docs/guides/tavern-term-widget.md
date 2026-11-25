# Daoyuan Tavern Term Widget

This widget highlights Daoyuan terms in Tavern-style assistant replies, shows a compact popover, and opens the full Daoyuan detail modal in an iframe.

## Streaming Presentation Contract

- While a reply is still streaming, modern browsers use the CSS Custom Highlight API as a transient paint-only layer. This keeps the host's repeatedly replaced message DOM untouched.
- As soon as SillyTavern marks the visible reply complete, the paint layer is cleared and final matches are hydrated into interactive `dao-term` elements with popovers and keyboard focus behavior. Awaited post-response work such as MVU variable analysis may continue afterward without keeping terms non-interactive.
- The transient paint layer is intentionally non-interactive. Hosts without CSS Custom Highlight support automatically fall back to interactive DOM highlighting during the stream.
- `STREAM_TOKEN_RECEIVED` is treated only as a pre-write lifecycle signal and does not guarantee that SillyTavern's FPS gate will write the DOM. The current paint stays visible as a front buffer until the message `MutationObserver` produces the next post-write snapshot, so token arrival neither clears the underline nor causes a redundant pre-write scan.
- `GENERATION_ENDED` payloads are treated as host hints rather than trusted message ids. The runtime first validates a live exact target, then the end-exclusive target used by SillyTavern's current `chat.length` payload. Active-stream recovery is reserved for absent or invalid hints, so a valid unresolved hint cannot hydrate an unrelated mounted message. Tavern Helper's first-priority subscription API is used when available so this interactive commit is not queued behind slow extension work.
- SillyTavern `span.text_segment` leaves are normalized inside the same semantic walker as ordinary content, at any Markdown nesting depth. Whitespace, skip attributes, semantic boundaries, custom scan rules, and safety budgets therefore keep one shared contract instead of using a separate flat-DOM parser.

## Embed Surface Contract

The iframe embed reuses the real Daoyuan modal surface, but it is intentionally not a gallery-style sequential browser.

- It keeps content-level behavior: version switching, image preview, favorites, sharing, markdown term links, and modal-internal back navigation after following a character or lore link.
- While a term popover is open, it warms a hidden `dao-modal-frame` iframe for the active record so the first embed open reuses an already-loading document instead of starting cold.
- Warm-up is skipped when the host reports `navigator.connection.saveData` or a slow effective type (`2g` / `slow-2g`).
- It does not expose previous/next character sequence controls in the iframe.
- It does not auto-prefetch adjacent character thumbnails or adjacent full modal routes after the iframe first opens.
- Host chrome uses English by default. Low-level `dao-modal-frame` consumers can select the Chinese translation with `lang="zh"`; loading and fallback controls use the same locale.
- A real embed gets a 12-second ready-handshake window. `loadTrusted(src, { readyTimeoutMs })` supports bounded per-load overrides for deterministic diagnostics without shortening the production default.
- The fallback states a localized reason in `en` and `zh`: no or untrusted source, a browser load error, an error the embedded page reported, a page that did not respond in time, or a page that sent messages this widget version cannot read. The iframe `load` event does not change the reason, because browsers also fire it for network, CSP and error pages. Undecodable messages from the trusted frame do not fail the frame on their own; they only explain a later timeout. A load, page or timeout fallback also writes its evidence (target, whether `load` fired, timeout, the page's reported message and path, and the undecodable envelope's version and type) to the console with `console.warn`.

### Discord Session and Applause

Character embeds reuse the same Discord-account applause contract as the main site. Lore embeds have no applause control, and no embed exposes the Gallery settings or logout UI.

- The widget iframe sandbox includes `allow-storage-access-by-user-activation` alongside scripts, same-origin, forms, popups, and popup escape, and its `allow` policy includes `storage-access`. Together these let a user gesture request access to an existing `daoyuan.mayuworld.com` session where the browser permits it.
- Authentication is lazy. Opening or warming an iframe never requests Storage Access and never opens Discord. The first applause click checks the current embed session and may request Storage Access within that user activation.
- If Storage Access reveals an existing DaoYuan session, the original applause click continues exactly once.
- If no session is available, the original click is discarded and a lightweight login dialog appears. A second explicit click on “Sign in with Discord” opens a separate authorization window or external browser.
- The embed never navigates the SillyTavern top-level page. If a popup cannot be opened, it keeps a user-activated login link instead.
- OAuth success returns an opaque, single-use grant to the iframe with exact `event.origin` and `event.source` checks. The iframe redeems it to create a `Partitioned` HttpOnly session for the current top-level site. Messages never use `*`.
- OAuth success closes the lightweight dialog and shows “Discord connected”; it does not replay the discarded applause click. Cancel and failure remain inline and require an explicit retry.
- Modern Storage Access API and CHIPS implementations are supported. Older WebViews, `file:` hosts, opaque origins, and external browsers that discard `window.opener` are best-effort only; compatibility never weakens origin checks.
- When the official runtime detects the stable TauriTavern host ABI, both warmed and visible character frames receive the same capability-only Auth bridge. Warm-up never creates an attempt or opens a browser. The second explicit login click creates a five-minute relay and asks the top-level runtime to open the server-generated URL with `window.open(url, '_blank')`, without popup features; returning to TauriTavern completes the original partitioned embed session by bounded polling.
- Relay creation or bridge rejection stays inline and never falls back to a sized WebView popup. The bridge carries no polling secret, grant, session, or account data and accepts only the exact Daoyuan external Auth URL policy.

The Tauri relay was released with Wiki V5.2-0726. Future changes require both a Wiki deployment and an explicit term-widget Scripts release. Installed macOS TauriTavern and a real iOS device still require release validation.

The complete authentication, cookie, privacy, and fallback contract lives in [`docs/architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md).

## Diagnostic Fixture

`/scripts/fixture.html` is a no-store automation surface of the enabled Scripts zone, which local development serves behind the Wiki at `http://127.0.0.1:3000/scripts/fixture.html`. It stays available in production-shaped builds so the same public loader, embed routes, and failure states can be verified together. Search indexing is disabled with `X-Robots-Tag`.

The fixed `/api/fixture/status/403` and `/api/fixture/status/503` endpoints exist only to exercise documents that load without sending the embed ready handshake. They are no-store, no-index, same-origin frame constrained, and accept no arbitrary status values. The fixture declares a 2.5-second ready timeout for these manual hard-failure controls; normal widget embeds retain the 12-second default.

## Preview Diagnostics

Every Term Widget loader built for the `preview` channel includes the Preview diagnostic surface. Production loaders never include it; both channels reuse the same runtime implementation.

- The diagnostic launcher button is mounted in the accessible Tavern parent document, including when the loader starts in a JS-Slash-Runner / Tavern Helper hidden iframe.
- Tap the button to open the panel. Drag the button itself or the panel header to reposition them; the button position is restored on the same origin.
- The panel reports target realm, captured Tavern bridge APIs, runtime loading mode, `autoInstall` result, public term-index status, eligible message roots, highlight count, relevant WebView capabilities, and configuration-helper coexistence.
- `Rerun` reruns the official loader flow. `Refresh highlights` reuses the installed runtime instance. `Copy diagnostics` first supports older WebView copy behavior and then falls back to the Clipboard API.
- The diagnostic button starts on the right. Its button and panel stay below the known configuration-assistant layers, and diagnostic events do not bubble into that helper's document-level close handler.
- Diagnostics read the visible page locally and fetch only the public term-index. Chat text is not uploaded; copying the report is an explicit local user action.

Use the Preview channel on the Scripts CDN for Tavern testing:

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-term-widget.min.js');
```

The Scripts fixture can exercise the same channel with `/scripts/fixture.html?widget-channel=preview`.

## Injection Snippet

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

That single import is the standard JS-Slash-Runner / Tavern Helper integration. The loader auto-installs into the real Tavern page. When the script runs inside JS-Slash-Runner's hidden iframe, it captures the Tavern APIs from that iframe and injects the runtime into the parent Tavern page so the widget installs in the correct browser realm.

The Production snippet above intentionally has no diagnostic button.

For local development, import the same path from the local server:

```js
await import('http://127.0.0.1:3000/scripts/prod/latest/daoyuan-term-widget.min.js');
await import('http://localhost:3000/scripts/prod/latest/daoyuan-term-widget.min.js');
await import('http://127.0.0.1:3000/scripts/preview/latest/daoyuan-term-widget.min.js');
```

When loaded from localhost or `127.0.0.1`, the widget uses local term indexes and local embed pages by default. Use the local `preview` path when the diagnostic surface is required.

## Options

- `root`: DOM root to observe. Defaults to `document.body`.
- `version`: Daoyuan data version. Defaults to the published default version (`catalogPolicy.default` in the version definitions).
- `indexUrl`: custom term-index URL. When omitted, the runtime resolves it relative to the loader package.
- `origin`: optional script asset origin override used to derive the default `indexUrl`. Defaults to the loader script URL origin.
- `maxMatchesPerRoot`: maximum replacements per scanned message root.
- `debug`: enables concise console warnings. A rejected `install()` keeps the failed term-index step as `error.stage` (`fetch`, `timeout`, `http-status`, `json` or `schema`), with `error.url`, `error.httpStatus` when a response arrived, and the original exception as `cause`.
- `scanRules`: declarative DOM scan contract for manual `install()`. It defines both:
  - `roots`: which elements are scan roots
  - `skip`: which elements or ancestor regions must be ignored during text scanning
- `tavernBridge`: optional Tavern Helper bridge override for advanced embedding or tests.

`install()` now requires a full `scanRules` object. `autoInstall()` is still called by the public loader and may omit `scanRules`; when omitted it uses the built-in defaults:

- `#chat > .mes .mes_text` with Tavern assistant-message eligibility

The default skip rules still protect interactive elements, editable regions, hidden regions, and existing `dao-*` widget DOM.

`install()` and `autoInstall()` both resolve to an instance with `uninstall()` for repeated injection or hot reload cleanup.

`install()` rejects when the term index cannot be loaded. `autoInstall()` instead resolves `undefined`, writes the error once with `console.warn`, and passes it to the optional `onInstallFailure(error)` callback. The error keeps its `stage` (`fetch`, `timeout`, `http-status`, `json` or `schema`), `url`, `httpStatus` and `cause`. A call made while another install is pending shares that install, and its own callback also receives the failure.

## Origin Model

- `assetOrigin` is where the loader, runtime bundle, and default term-index JSON are loaded from. By default this comes from the loader script URL, or from the explicit `origin` override.
- `appOrigin` is read from the loaded term index and is used for Daoyuan detail links and `/embed/...` iframe pages.
- In local development, both origins may point at `127.0.0.1` or `localhost`.
- In CDN releases, static assets can load from `https://cdn.daoyuan.mayuworld.com` while embed pages open from `https://daoyuan.mayuworld.com`.

## Privacy

Term matching runs in the browser. Chat text is not sent to Daoyuan for matching. The widget fetches public term-index JSON. When a term popover opens, the widget may warm a hidden embed iframe for the active record (skipped under Data Saver / slow-2g) so the first modal open is faster; the full-screen embed chrome is shown only when the user activates the detail action. Embed iframes use `referrerpolicy="no-referrer"` and a restrictive sandbox. Authentication does not store Discord guild lists, applause event history, or long-term per-character history; the quota service keeps only daily expiring aggregates, and the widget never receives a Discord user id or OAuth token.
