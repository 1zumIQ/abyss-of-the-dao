# Compatibility matrix

Reviewed **2026-10-19** at `3e8d26223`; native versions from [MDN BCD 8.1.6][bcd-release].
Versions describe API availability, not completed product acceptance.

## Browser capabilities

A single version covers both named browsers; `/` separates differing versions.
`—` means no native support. The last column describes current product behavior.

| Capability / use | Chrome / Edge | Firefox | Safari / iOS | When unavailable |
| --- | --- | --- | --- | --- |
| [Ed25519][crypto-ed25519] · Registry / `.dymod` verification | 137+ | 129+ | 17+ | Strict `@noble/curves` verification loads on demand. A fallback load failure or native execution fault stays a visible crypto failure, never an invalid signature. |
| [`AbortSignal.any()`][abort-signal] · opening-directory preview, [ReleaseDocument loading][release-document-fetch] | 116+ | 124+ | 17.4+ | `anyAbortSignal()` composes the signals itself. |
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
| [CSS `round()`][portrait-styles] · whole portrait numbers | 125+ | 118+ | 15.4+ | The number strip fills the space left and can cut a number at its end. |
| [CSS `content-visibility`][portrait-styles] · offscreen rendering | 85+ | 125+ | 18+ | Render normally without this optimization. |
| [`ResizeObserver`][scroll-progress] · UI measurement | 64+ / 79+ | 69+ | 13.1+ / 13.4+ | Initial measurement remains; ongoing tracking varies by component. |
| [`BroadcastChannel`][auth-adapters] · auth/session signals | 54+ / 79+ | 38+ | 15.4+ | Explicit session reads remain, on the next visible page. |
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

## Startup capability checks

[`@daoyuan/embed/host/capabilities`][embed-capabilities] is the one probe for
engine features and their public API names. A surface declares the features it
uses without a fallback, checks them with `listMissingEmbedCapabilities()` when
it starts, and names the missing ones in its notice and diagnostics. A feature
with a fallback is not a requirement. Add a feature to the probe and to the
requirement list in the same change that starts using it without a fallback.

| Surface | Required features | Checked when | When unavailable |
| --- | --- | --- | --- |
| [Tavern Workshop host][tavern-requirements] | `structuredClone`, `signal.reason`, `MessageChannel`, `crypto.getRandomValues` | Tavern loads the bootstrap script | A Tavern notice names the missing features; the controller does not load. Connection failures list the ones still missing. |
| [Workshop preview][preview-requirements] | `Worker`, `WebAssembly`, `fetch`, `AbortController`, `signal.reason`, `signal.throwIfAborted`, `crypto.getRandomValues` | The preview panel starts, before session modules load | A non-retryable notice names the missing features; the copyable diagnostic and the report carry them as `BROWSER_CAPABILITIES_MISSING`. |
| [Term Widget][term-requirements] | `customElements`, `ShadowRoot`, `attachShadow`, `MutationObserver` | Before installation | The Widget does not install; preview diagnostics name the missing features. |

`crypto.randomUUID()` needs a secure context, which an HTTPS frame beneath an
HTTP Tavern host does not have. Code that can run in that frame uses
[`createEmbedRandomId()`][random-id] for identifiers that need only uniqueness.

## Host and context capabilities

| Capability / surface | Requirement and current behavior |
| --- | --- |
| [Workshop host][tavern-spec] | Declared SillyTavern range **≥1.17.0**; bootstrap checks Helper/native APIs. Metadata round trips and prompt isolation are required before writes. Incompatible parent-owned runtimes require a full Tavern-page reload. |
| [Creator libraries and cards][creator-release] | Helper provides **Vue 3.x ≥3.5**. The creator bundles **Zod v4**. Exact cards: **5.2.0 / 5.3.0 / 5.4.0 / 5.4.2**, original starting world and supported initial single-character chat. |
| [Creator persistence / HTTP][creator-readme] | Opening recovery must commit in the Tavern owner's IndexedDB before host writes. Editable drafts use best-effort localStorage. LAN HTTP uses the shared [SHA-256][crypto-sha256] fallback; DPoP uses [its Ed25519 fallback][dpop-spec]. |
| [Iframe login][auth-spec] | Requires appropriate iframe/CSP permissions and bound source/origin. Cookie usability is probed in the actual partition; Storage Access denial can select another permitted auth path. |
| [DPoP][dpop-spec] | Registered applause/artifact-download consumers only, after an explicit Cookie miss. Uses [native P-256 WebCrypto][crypto-p256] where available, otherwise a JavaScript-managed [Ed25519 key][crypto-ed25519-keys] with weaker protection. Requires secure randomness and durable IndexedDB; no memory credential fallback or full Workshop session. |
| [Tauri external auth][external-auth-host] | Requires ABI **≥1**, `invoke.safeInvoke` and a verified frame-bound bridge. No universal TauriTavern release-version minimum is established. |
| [Logout][auth-spec] | Clears visible primary/current-partition Cookies. Inaccessible partitions can retain sessions until expiry or explicit logout there; no immediate all-device logout guarantee. |
| [Local Preview][local-preview] | Requires its Worker/WASM and permitted resources. A graph-layout fallback does not replace the resolver Worker. |
| [WebMCP][webmcp] | Tools register on one host per document: `window.toolManager`, else Chrome's trial `document.modelContext`, which Chromium proposes to remove four milestones after the new API ships. A tool the host refuses is not offered to the other one. Without a host nothing loads, and the normal UI remains available either way. Checked by hand on the trial host of Chromium **159** (`--enable-experimental-web-platform-features`), where the Draft tools register, run and withdraw, and `getTools()` returns each tool's result description. No tested browser has `window.toolManager` yet, so only the shared test host covers it. |
| [Preferences][locale-browser] | Blocked Cookie/localStorage leaves applicable language/preferences in current-page memory without persistence; this does not apply to credentials. |

**Verification scope:** Workshop preview-panel tablet/desktop target is **800×800+**;
phone scope is unchanged. Existing suites cover selected Chromium/WebKit flows,
not Firefox/version-floor acceptance or real Tauri/iOS device certification.
See [browser configuration][cloudflare-browser-config] and [open device acceptance][native-auth-acceptance].

## Cryptography ownership

`@daoyuan/crypto` owns reusable operations and their native or fallback selection across browsers,
Workers and servers. ESLint rejects any other `subtle` access, including a computed `['subtle']` key,
in application, package, tooling and E2E source.

| Operation | Native absent or algorithm unsupported | Native execution fault |
| --- | --- | --- |
| [SHA-256][crypto-sha256] | `@noble/hashes`, bundled with the operation | `CryptoOperationError`; no fallback |
| [Ed25519 verification][crypto-ed25519] | `@noble/curves`, loaded on demand and stricter than WebCrypto | `CryptoOperationError`; no fallback |
| [P-256 key generation, signing and verification][crypto-p256] | `CRYPTO_UNAVAILABLE`; no fallback, because a nonextractable key has no JavaScript equivalent | `CryptoOperationError` |
| [Ed25519 key generation and signing][crypto-ed25519-keys] | Always `@noble/curves`, loaded on demand; there is no native selection | `CryptoOperationError` |

Deliberate exceptions to that owner:

- **Independent tests.** Test fixtures that sign or digest independently of the code under test, and
  native fault injection, use the [recorded test boundary][crypto-test-boundary]. The Character
  Creator HTTP acceptance reads `crypto.subtle` inside the page to prove the capability is absent.
  Domain's validation fixtures stay browser-safe and synchronous, so they hash with `@noble/hashes`
  directly.
- **Server and tooling `node:crypto`.** Synchronous hashes, HMAC, HKDF, Ed25519 signing, timing-safe
  comparison and random bytes stay on `node:crypto`, including the Node-only Registry fixtures and
  CPU profiler. They are not SubtleCrypto, have no compatibility selection and cannot reach a
  browser bundle.
- **Randomness.** `getRandomValues` and `randomUUID` remain direct. Secure-context limits for
  `randomUUID` are handled by each caller, and `@daoyuan/crypto/native` only reports them.

Monitoring reports `cryptoSubtle` through `hasNativeSubtleCrypto`, so the value describes the
runtime even when a fallback makes the operation succeed.

A native fault during a Worker action crosses to the page as an explicit `crypto` failure fact, so
it shows the verification message and keeps its `reason` in reports instead of becoming a generic
check-engine failure.

[The HTTP host acceptance](../../packages/previewer/e2e/http-host-crypto.spec.ts) runs a real Worker
in an HTTPS frame beneath an HTTP parent, in local Chromium, with a fixture Registry and no resolver
run. It is integration evidence, not a Production delivery or real-device receipt.

Runtime pins and exact historical-reader ranges remain with their owners:
[toolchain][root-package] · [platform runtime][structure] · [schema evolution][schema].

[bcd-release]: https://github.com/mdn/browser-compat-data/releases/tag/v8.1.6
[crypto-ed25519]: ../../packages/crypto/src/ed25519.ts
[crypto-sha256]: ../../packages/crypto/src/sha256.ts
[crypto-p256]: ../../packages/crypto/src/p256.ts
[crypto-ed25519-keys]: ../../packages/crypto/src/ed25519-keys.ts
[crypto-test-boundary]: ../../packages/crypto/testing/native-subtle.ts
[abort-signal]: ../../packages/embed/src/host/abort-signal.ts
[release-document-fetch]: ../../packages/previewer/src/workshop/client/release-document-fetch.ts
[embed-capabilities]: ../../packages/embed/src/host/capabilities.ts
[random-id]: ../../packages/embed/src/host/random-id.ts
[tavern-requirements]: ../../packages/tavern-runtime/src/runtime/browser-requirements.ts
[preview-requirements]: ../../packages/previewer/src/workshop/session/load-session.ts
[term-requirements]: ../../packages/terms-widget/src/entrypoint/browser-requirements.ts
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
[creator-readme]: ../../packages/character-creator/README.md
[auth-spec]: ./discord-auth-spec.md
[dpop-spec]: ./auth-dpop-v2.md
[external-auth-host]: ../../packages/auth/src/external-auth-host/index.ts
[local-preview]: ./workshop-local-configuration-preview.md
[webmcp]: ../../packages/webmcp/src/registration.ts
[locale-browser]: ../../packages/i18n/src/browser.ts
[cloudflare-browser-config]: ../../apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/playwright.config.ts
[native-auth-acceptance]: ./discord-auth-spec.md#routes-failure-privacy-and-verification
[root-package]: ../../package.json
[structure]: ./project-structure.md
[schema]: ./schema-evolution.md
