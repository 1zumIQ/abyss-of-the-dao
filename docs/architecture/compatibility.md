# Compatibility matrix

Reviewed **2026-10-19** at `610684b61`; native versions from [MDN BCD 8.1.6][bcd-release].
Versions describe API availability, not completed product acceptance.

## Browser capabilities

A single version covers both named browsers; `/` separates differing versions.
`—` means no native support. The last column describes current product behavior.

| Capability / use | Chrome / Edge | Firefox | Safari / iOS | When unavailable |
| --- | --- | --- | --- | --- |
| [Ed25519][workshop-crypto] · Registry / `.dymod` verification | 137+ | 129+ | 17+ | Verification blocked; no Ed25519 fallback. |
| [`details[name]`][dependency-graph] · graph disclosures | 120+ | 130+ | 17.2+ | Legend and minimap can remain open together. |
| [`AbortSignal.any()`][consumer-preview] · opening-directory preview | 116+ | 124+ | 17.4+ | Preview request errors; no fallback. |
| [`AbortSignal.timeout()`][authoring-api] · Authoring / [Term Widget][term-runtime] requests | 103+ [1] | 100+ | 16+ | No alternate timer on the widget path. |
| [CSS `:has()`][directory-styles] · layout states | 105+ | 121+ | 15.4+ | Affected layout rules do not apply. |
| [CSS `oklch()`][ui-styles] · theme colors | 111+ | 113+ | 15.4+ | Affected color declarations do not apply. |
| [CSS `color-mix()`][ui-styles] · theme colors | 111+ | 113+ | 16.2+ | Affected color declarations do not apply. |
| [`requestStorageAccess()`][auth-adapters] · iframe Cookie access | 119+ / 85+ | 65+ | 11.1+ / 11.3+ | Auth policy selects another permitted path. [2] |
| [`startViewTransition()`][grid-reflow] · grid reordering | 111+ | 144+ | 18+ | Update immediately; also used for reduced motion. |
| [`clipboard.writeText()`][share-button] · copy links | 66+ / 79+ | 63+ | 13.1+ / 13.4+ | Copy fails; migration links remain clickable. [2] |
| [Web Locks][lkg-cache] · Registry persistent cache | 69+ / 79+ | 96+ | 15.4+ | Missing Locks or CacheStorage disables this cache. |
| [CSS `@property`][entrance-styles] · animated custom values | 85+ | 128+ | 16.4+ | Values remain usable; interpolation can differ. |
| [CSS `interpolate-size`][modal-styles] · intrinsic-size animation | 129+ | — | — | Layout remains; intrinsic-size interpolation is lost. |
| [CSS `content-visibility`][portrait-styles] · offscreen rendering | 85+ | 125+ | 18+ | Render normally without this optimization. |
| [`ResizeObserver`][scroll-progress] · UI measurement | 64+ / 79+ | 69+ | 13.1+ / 13.4+ | Initial measurement remains; ongoing tracking varies by component. |
| [`BroadcastChannel`][auth-adapters] · auth/session signals | 54+ / 79+ | 38+ | 15.4+ | Available opener transport and explicit session reads remain. |
| [CSS Custom Highlight][highlight-painter] · streaming terms | 105+ | 140+ | 17.2+ | Use interactive DOM highlighting during streaming. |

1. Chromium 103–123 times out with `AbortError`; 124+ uses `TimeoutError`.
2. Secure context, user activation, permissions and actual storage access still apply.

**Android:** for these capabilities, Chrome Android and Android WebView follow the
Chrome column, except Storage Access: Chrome Android **120+**, WebView **unavailable**.
Safari iOS availability does not establish a particular WKWebView host's permissions.

**Baselines:** Scripts declares Chrome/Edge 111+, Firefox 111+, Safari 16.4+.
Wiki/Workshop's [Tailwind v4 dependency][tailwind-compat] requires Chrome 111+,
Firefox 128+, Safari 16.4+. Wiki/Workshop client builds fail when emitted
JavaScript needs syntax newer than ES2022, the newest syntax all three parse;
older browsers, such as Safari 16.3 with RegExp lookbehind, are unsupported.
Feature-specific requirements above remain additional;
no fully accepted whole-site browser minimum is recorded.

## Host and context capabilities

| Capability / surface | Requirement and current behavior |
| --- | --- |
| [Workshop host][tavern-spec] | Declared SillyTavern range **≥1.17.0**; bootstrap checks Helper/native APIs. Metadata round trips and prompt isolation are required before writes. Incompatible parent-owned runtimes require a full Tavern-page reload. |
| [Creator libraries and cards][creator-release] | Helper provides **Vue 3.x ≥3.5** and **Zod v4**. Exact cards: **5.2.0 / 5.3.0 / 5.4.0 / 5.4.2**, original starting world and supported initial single-character chat. |
| [Creator persistence / HTTP][creator-release] | Pending state must persist in owner-window localStorage before host writes. LAN HTTP hashing has a SHA-256 fallback; Ed25519 and DPoP do not gain that fallback. |
| [Iframe login][auth-spec] | Requires appropriate iframe/CSP permissions and bound source/origin. Cookie usability is probed in the actual partition; Storage Access denial can select another permitted auth path. |
| [DPoP][dpop-spec] | Registered applause/artifact-download consumers only, after an explicit Cookie miss. Requires native P-256 WebCrypto, secure randomness/UUID and durable IndexedDB; no memory credential fallback or full Workshop session. |
| [Tauri external auth][external-auth-host] | Requires ABI **≥1**, `invoke.safeInvoke` and a verified frame-bound bridge. No universal TauriTavern release-version minimum is established. |
| [Logout][auth-spec] | Clears visible primary/current-partition Cookies. Inaccessible partitions can retain sessions until expiry or explicit logout there; no immediate all-device logout guarantee. |
| [Local Preview][local-preview] | Requires its Worker/WASM and permitted resources. A graph-layout fallback does not replace the resolver Worker. |
| [WebMCP][webmcp] | Missing `document.modelContext.registerTool` skips tool registration; normal UI remains available. |
| [Preferences][locale-browser] | Blocked Cookie/localStorage leaves applicable language/preferences in current-page memory without persistence; this does not apply to credentials. |

**Verification scope:** Workshop preview-panel tablet/desktop target is **800×800+**;
phone scope is unchanged. Existing suites cover selected Chromium/WebKit flows,
not Firefox/version-floor acceptance or real Tauri/iOS device certification.
See [browser configuration][cloudflare-browser-config] and [open device acceptance][native-auth-todo].

Runtime pins and exact historical-reader ranges remain with their owners:
[toolchain][root-package] · [platform runtime][structure] · [schema evolution][schema].

[bcd-release]: https://github.com/mdn/browser-compat-data/releases/tag/v8.1.6
[workshop-crypto]: ../../packages/domain/src/crypto/index.ts
[dependency-graph]: ../../packages/previewer/src/ui/components/dependency-graph/DependencyGraph.tsx
[consumer-preview]: ../../packages/registry/src/ui/client/WorkshopConsumerPreview.tsx
[authoring-api]: ../../packages/editor/src/authoring/ui/api
[term-runtime]: ../../packages/terms-widget/src/entrypoint/runtime.ts
[directory-styles]: ../../packages/registry/src/ui/directory.css
[ui-styles]: ../../packages/ui/src/styles
[auth-adapters]: ../../packages/auth/src/browser/default-adapters.ts
[grid-reflow]: ../../packages/ui/src/lib/grid-reflow.ts
[share-button]: ../../packages/sharing/src/ui/ShareButton.tsx
[lkg-cache]: ../../packages/registry/src/client/lkg-cache.ts
[entrance-styles]: ../../packages/ui/src/styles/app-entrance.css
[modal-styles]: ../../packages/modal/src/styles.css
[portrait-styles]: ../../packages/modal/src/portrait-controls/styles.css
[scroll-progress]: ../../packages/ui/src/components/page-scroll-progress.tsx
[highlight-painter]: ../../packages/terms-widget/src/highlighting/streaming-painter.ts
[tailwind-compat]: https://tailwindcss.com/docs/compatibility#browser-support
[tavern-spec]: ./workshop-tavern-integration-v2.md
[creator-release]: ../operations/character-creator-release.md
[auth-spec]: ./discord-auth-spec.md
[dpop-spec]: ./auth-dpop-v2.md
[external-auth-host]: ../../packages/auth/src/external-auth-host/index.ts
[local-preview]: ./workshop-local-configuration-preview.md
[webmcp]: ../../packages/webmcp/src/index.ts
[locale-browser]: ../../packages/i18n/src/browser.ts
[cloudflare-browser-config]: ../../apps/workshop/tooling/browser-fixtures/cloudflare-preview/playwright.config.ts
[native-auth-todo]: ../todos/2026-07-21-tauri-external-embed-auth.md
[root-package]: ../../package.json
[structure]: ./project-structure.md
[schema]: ./schema-evolution.md
