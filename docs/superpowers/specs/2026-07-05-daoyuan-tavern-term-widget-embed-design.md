# Daoyuan Tavern term widget and embed modal design

Status: locked for implementation
Date: 2026-07-05
Updated: 2026-07-06

This spec is the source of truth for adding a Daoyuan widget that can be injected into Tavern-style chat pages. If implementation details conflict with this document, update the spec first or stop for product clarification.

Publishing update: `docs/superpowers/specs/2026-07-07-daoyuan-term-widget-script-release-design.md` supersedes this document's public widget publishing path details. The widget is now published under `/scripts`, not `/widgets`; this document still owns the product architecture and embed/modal behavior.

Streaming incremental scan behavior is now owned by `docs/superpowers/specs/2026-07-09-daoyuan-streaming-incremental-scan-design.md`. This document still owns the product architecture, host/embed split, and modal behavior.

## Background

The current site already has two related pieces of behavior:

- Markdown detail text can automatically link known character and lore terms.
- Character and lore detail modals already provide the rich user experience the widget should reuse: version switching, image preview, favorites, sharing, markdown internal links, mobile folding behavior, keyboard close, and modal-internal history.

The new target environment is different from the Daoyuan site itself. The widget will be loaded into a third-party Tavern assistant page and should enhance assistant responses by highlighting Daoyuan terms. Third-party pages must not maintain the term dictionary, reimplement Daoyuan modal UI, or import project source code.

The product decision is:

- The Tavern-facing entry must be a native Web Component / userscript-friendly widget.
- The lightweight term popover can be rendered natively by the widget.
- The full modal must match the Daoyuan site exactly and must keep all current client logic.
- Full modal content, text, images, and scripts may load online from the widget asset origin.

Therefore the full modal must be served by the Daoyuan app origin that provided the widget script, not rewritten as a native DOM clone inside the userscript.

### Current embed surface contract

- The iframe embed keeps content-level modal behavior: version switching, image preview, favorites, sharing, markdown internal links, and modal-internal back navigation after following those links.
- The iframe embed does not expose gallery-style previous/next character sequence navigation.
- The iframe embed does not auto-prefetch adjacent character thumbnails or adjacent modal routes on first open.
- The host widget may warm a hidden `dao-modal-frame` iframe while a term popover is open so the first embed open reuses an already-loading document. Warm-up is skipped under `navigator.connection.saveData` or slow effective types (`2g` / `slow-2g`).

## Goals

1. Provide a native browser widget that can be loaded from a Tavern injection script with a single `import()` call.
2. Automatically recognize Daoyuan terms in assistant reply text without the Tavern user maintaining a dictionary.
3. Render recognized terms as visually highlighted, button-like inline controls.
4. Open a lightweight native popover on term activation.
5. Show short term metadata in the popover, for example a character identity such as `广寒宫圣女`.
6. Let the popover open the complete Daoyuan detail modal inside the Tavern page.
7. Keep the complete modal visually and behaviorally consistent with the Daoyuan site by running the real Daoyuan embed page in an iframe.
8. Support character and lore terms.
9. Only enhance AI/character reply body content, never user messages, system messages, hidden messages, input fields, or non-message page chrome.
10. Keep the widget safe for third-party pages: isolated styles, no global CSS pollution, no mutation of user input fields, and bounded DOM work.
11. Keep generated term data owned by the Daoyuan build pipeline.
12. Support local development from `http://127.0.0.1:*` and `http://localhost:*` without changing widget source code or hardcoding the production origin.

## Non-Goals

- Do not reimplement `CharacterModalShell`, `LoreModalShell`, `CharacterDetailContent`, `MarkdownSection`, or modal history logic in native DOM.
- Do not hydrate a Next/React HTML fragment inside a third-party page's Shadow DOM as the primary implementation.
- Do not require Tavern users to hand-maintain character names, aliases, lore titles, or keywords.
- Do not make the first version offline-capable. The widget, term index, images, and modal may all load from the widget asset origin.
- Do not inject Daoyuan global CSS into the Tavern document.
- Do not change canonical public detail routes for normal Daoyuan pages.
- Do not expose private or user-specific state from the Tavern page to Daoyuan.
- Do not require Tavern users to write an explicit `install()` call for the default integration.
- Do not treat the production domain as the default origin when the script is loaded from local development.

## Chosen Approach

Use a three-part architecture:

1. **Stable auto-install loader**
   - The public `daoyuan-term-widget.js` URL is the only script Tavern users need to import.
   - When loaded in the real Tavern page, it installs the runtime in the current window.
   - When loaded inside a JS-Slash-Runner / Tavern Helper hidden script iframe, it detects `window.parent` and injects the runtime into the parent Tavern page so custom elements are registered in the correct browser realm.
   - Repeated imports are idempotent. They reuse or refresh the existing default instance instead of wrapping terms twice.

2. **Native widget runtime layer in the Tavern page**
   - Defines Web Components and a small install API.
   - Loads a generated term index from Daoyuan.
   - Uses Tavern Helper events and APIs when available to find changed AI/character message bodies.
   - Uses a bounded `MutationObserver` only as a fallback for streaming updates, delayed DOM updates, or non-Tavern-Helper environments.
   - Rewrites safe text nodes into term controls.
   - Renders native popovers using Shadow DOM.
   - Opens and manages an iframe-backed modal overlay.

3. **Daoyuan embed modal layer inside an iframe**
   - Served from Daoyuan routes under `/embed`.
   - Runs the real Next/React modal code.
   - Uses Daoyuan data, CSS, image URLs, storage, sharing helpers, and modal navigation code.
   - Communicates lifecycle events to the parent widget with `postMessage`.

This keeps the Tavern integration native and lightweight while preserving exact modal behavior through the real app.

## Public Surfaces

### Widget script

The site exposes a browser script:

```text
/scripts/prod/latest/daoyuan-term-widget.min.js
```

The script must be usable from a userscript manager or Tavern injection area:

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

That import is the default complete integration. Tavern users should not need to call `install()` manually for the standard SillyTavern / JS-Slash-Runner case.

The same one-line contract must work in local development:

```js
await import('http://127.0.0.1:3000/scripts/prod/latest/daoyuan-term-widget.min.js');
await import('http://localhost:3000/scripts/prod/latest/daoyuan-term-widget.min.js');
```

The static script asset origin is inferred with `new URL(import.meta.url).origin`. Production app origin must not be written as the default runtime origin. When the script is loaded from `127.0.0.1` or `localhost`, the default term index and embed URLs may point at that same local origin. CDN releases must read `appOrigin` from the term index so static assets can load from CDN while embed pages load from the Daoyuan app origin.

The script defines:

- `window.DaoYuanTermWidget.install(options)`
- `window.DaoYuanTermWidget.autoInstall(options?)`
- `window.DaoYuanTermWidget.uninstall(instanceId?)`
- `<dao-term-widget>`
- `<dao-term>`
- `<dao-term-popover>`
- `<dao-modal-frame>`

The auto-install behavior is the primary interface for Tavern. The explicit install API remains available for debugging and advanced overrides.

Default auto-install options:

```ts
type AutoInstallDefaults = {
  root: ParentDocumentBody;
  version: 'latest';
  messageSelector: '#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text';
  target: 'tavern-assistant-messages';
};
```

The implementation should not depend on this selector alone. It must prefer Tavern Helper API metadata when available and use the selector only to locate the displayed message body.

### Term index

The site exposes generated JSON:

```text
${assetOrigin}/scripts/prod/latest/term-index/v52.json
${assetOrigin}/scripts/prod/latest/term-index/latest.json
https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/term-index/v52.json
https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/term-index/latest.json
```

`latest.json` points at the default public version and may have a short cache lifetime. Versioned indexes are immutable and may use long-lived cache headers.

Schema:

```ts
type TermIndex = {
  schemaVersion: 2;
  sourceVersion: 'v49' | 'v50' | 'v51' | 'v52';
  generatedAt: string;
  canonicalOrigin: 'https://daoyuan.mayuworld.com';
  assetOrigin: string;
  appOrigin: string;
  records: TermRecord[];
};

type TermRecord = {
  id: string;
  kind: 'character' | 'lore';
  title: string;
  terms: string[];
  summary: string;
  href: string;
  embedHref: string;
  imageThumb?: string;
  imageThumbSize?: { width: number; height: number };
  category?: string;
  priority?: number;
};
```

Character records:

- `id`: `character:<canonical name>`
- `title`: canonical character name
- `terms`: character name plus aliases
- `summary`: first available concise identity, using `identity`, `position`, `description`, affiliation/realm fallback, then an empty string only when no useful data exists
- `href`: canonical detail URL such as `/v52/characters/<encoded name>`
- `embedHref`: embed URL such as `/embed/v52/characters/<encoded name>`
- `imageThumb`: current thumbnail URL when available

Lore records:

- `id`: `lore:<category>:<entry id>`
- `title`: lore entry title
- `terms`: title plus keys
- `summary`: a short text derived from category and the first meaningful line of raw text
- `href`: canonical lore URL
- `embedHref`: embed lore URL
- `category`: lore category

The index is generated from the same generated datasets that power the site. It must not be hand-authored.

Runtime URL resolution rules:

1. `assetOrigin` defaults to `new URL(import.meta.url).origin`.
2. `indexUrl` defaults to a package-relative `/term-index/latest.json` path for auto-install.
3. Versioned manual installs may use the package-relative `/term-index/${version}.json` path.
4. Relative `href` and `embedHref` values resolve against `appOrigin`.
5. Absolute URLs whose origin equals `canonicalOrigin` are rebased to `appOrigin` when they point at same-site Daoyuan routes.
6. The production origin may remain an allowlisted canonical origin for security checks, but it must not be the default fetch or iframe origin when the widget script was loaded locally.

This contract lets development use local widget assets, local term indexes, and local embed pages without production deployment.

## Tavern Helper Integration

The default auto-install target is JS-Slash-Runner / Tavern Helper in SillyTavern.

JS-Slash-Runner runs global and character scripts in hidden iframes. Loading the runtime directly inside that iframe would register `customElements`, `HTMLElement`, and `document` in the wrong realm. The public loader must therefore:

1. Detect whether it is running in a script iframe with an accessible `window.parent`.
2. Detect whether the parent document contains a SillyTavern chat surface such as `#chat`.
3. Inject or import the runtime in the parent page, not the script iframe.
4. Store the default instance on a parent-window key so repeated imports can refresh or reuse it.

When Tavern Helper APIs are available, the runtime should use them:

- `eventOn(tavern_events.CHARACTER_MESSAGE_RENDERED, messageId => enhanceMessage(messageId))`
- `eventOn(tavern_events.MESSAGE_UPDATED, messageId => enhanceMessage(messageId))`
- `eventOn(tavern_events.MESSAGE_SWIPED, messageId => enhanceMessage(messageId))`
- `eventOn(tavern_events.MORE_MESSAGES_LOADED, enhanceVisibleAssistantMessages)`
- `eventOn(tavern_events.STREAM_TOKEN_RECEIVED, enhanceCurrentStreamingAssistantMessage)`
- `retrieveDisplayedMessage(messageId)` to get the displayed `.mes_text` body when callable
- `getChatMessages(messageId, { role: 'assistant', hide_state: 'unhidden' })` or equivalent parent `chat[messageId]` metadata to filter message ownership

These APIs are optional capabilities. If they are missing, incompatible, or inaccessible from the parent runtime, the widget falls back to DOM-based message discovery and mutation observation.

The widget must never write transformed HTML back into `getChatMessages()` / `setChatMessages()` data. It enhances only the currently displayed DOM.

## Term Matching

The widget scans only text nodes inside eligible AI/character message body roots.

Eligibility rules:

1. The message is an assistant/character message.
2. The message is not a user message.
3. The message is not a system message.
4. The message is not hidden.
5. The displayed `.mes_text` body exists in the current page.

When Tavern Helper metadata is available, metadata decides eligibility. DOM attributes and selectors are fallback signals only.

It must skip:

- `script`, `style`, `noscript`, `textarea`, `input`, `select`, `option`
- `pre`, `code`, `kbd`, `samp`
- existing `a`, `button`, and custom `dao-*` elements
- elements marked with `data-daoyuan-term-ignore`
- hidden nodes where `aria-hidden="true"` is present on the node or an ancestor

Matching rules:

1. Normalize duplicate records and empty terms out of the generated index.
2. Prefer the longest term when matches overlap.
3. If two records have the same matched term, use lower `priority` first when present.
4. If priority is equal, keep current Daoyuan markdown behavior by preferring character records over lore records.
5. Match plain Unicode text without requiring word boundaries, because Chinese terms do not have reliable whitespace boundaries.
6. Do not recursively process a node that the widget has already processed.

The scanner must be incremental. Tavern Helper events should schedule work for the affected message ID whenever possible. A `MutationObserver` may watch the chat root as a fallback and should only schedule work for changed eligible message bodies, not the whole document. Large messages should be processed in chunks so the chat UI remains responsive.

## Native Popover

`<dao-term>` renders the highlighted inline control. It owns only the term control, not the complete modal.

Default behavior:

- Renders a button-like inline element.
- Uses Shadow DOM for internal styling.
- Exposes CSS custom properties for host customization:
  - `--dao-term-accent`
  - `--dao-term-bg`
  - `--dao-term-fg`
  - `--dao-term-radius`
  - `--dao-term-font`
- Uses `rem`, `%`, and `dvh`/`dvw`-safe sizing. Hardcoded mobile layout `px` values are not allowed.

On click or keyboard activation, `<dao-term>` opens `<dao-term-popover>`.

Popover content:

- title
- kind badge: character or lore
- short summary
- optional thumbnail
- canonical text link for accessibility
- icon button to open the complete embed modal

Popover behavior:

- Close on Escape.
- Close on outside pointer down.
- Return focus to the activating term on close.
- Reposition on scroll and resize.
- Keep itself within the viewport.
- Use a maximum width in `rem` and viewport-relative bounds.

The popover remains native because it is small, independent, and does not need Daoyuan React behavior.

## Embed Modal

The complete modal is shown by `<dao-modal-frame>`.

The parent widget creates an overlay in the Tavern page:

```html
<dao-modal-frame>
  <iframe
    src="${assetOrigin}/embed/v52/characters/%E6%9E%97%E9%9B%AA"
    title="Daoyuan character detail"
    allow="clipboard-write; fullscreen; web-share"
  ></iframe>
</dao-modal-frame>
```

The overlay is native and owned by the widget:

- fixed full-screen layer
- backdrop
- fallback close button outside the iframe
- focus transfer into iframe when opened
- focus restoration to the popover trigger when closed
- Escape closes the overlay when focus is outside the iframe
- iframe close messages close the overlay when focus is inside the iframe

The iframe document is owned by Daoyuan:

- renders only the embedded detail modal experience, not the gallery background
- loads Daoyuan CSS and client bundles normally
- uses the real modal shell and detail components
- uses the embed page origin storage for favorites and preferences
- uses Daoyuan image URLs and sharing helpers

This is the only supported way to achieve complete parity with the site modal.

## Embed Routes

Add embed routes:

```text
/embed/[version]/characters/[name]
/embed/[version]/lore/[category]/[entry]
```

These are normal App Router pages with dynamic segments. Route params must be validated the same way canonical detail pages are validated.

Embed pages must:

- reuse existing generated-data loaders
- reuse existing canonical route encoders/decoders
- call `notFound()` for invalid version, missing character, missing lore, or non-canonical route data
- render a minimal document shell suitable for an iframe
- include the same modal content and client behavior as the first-party modal
- avoid rendering gallery, wiki route header, or standalone page chrome
- expose canonical links in metadata where appropriate
- explicitly choose an embed-only modal surface preset instead of inferring behavior from iframe context

The initial implementation may introduce small adapter components around the current modal shells, but it must not fork modal UI. Acceptable adapter responsibilities:

- provide `ModalInteractionProvider` initial state for embed mode
- initialize close target behavior for iframe usage
- bridge close events to `window.parent.postMessage`
- bridge route changes to the parent when useful
- avoid first-party background route assumptions that do not exist inside the iframe
- apply the embed surface policy that disables gallery-style sequential character navigation while preserving content-level modal navigation

The embed adapter may add optional props or hook inputs to the existing modal shell path when needed, but normal site modal behavior must remain unchanged.

## Message Protocol

Iframe and parent communicate with `postMessage`.

Every message must include:

```ts
type DaoyuanEmbedMessage = {
  source: 'daoyuan-embed';
  type: string;
  version: 1;
  payload?: unknown;
};
```

Messages from iframe to parent:

- `ready`: iframe loaded enough for the parent to remove loading chrome
- `close`: user requested modal close inside the iframe
- `route-change`: iframe navigated to another character or lore modal
- `share`: optional notification that a share action occurred
- `error`: embed page failed to render a usable target

Messages from parent to iframe:

- `close-request`: parent fallback close button or Escape key requested close
- `focus-request`: parent asks iframe to focus the modal shell

Security rules:

- The parent widget only accepts messages from the configured asset/embed origin.
- The parent widget ignores messages whose `source`, `version`, or `type` is unknown.
- The iframe only accepts messages from `window.parent`.
- No message may use `eval`, function strings, or HTML payloads.

## Headers And Embedding

The widget script and term index need cross-origin readability:

- `Access-Control-Allow-Origin: *`
- `Content-Type: application/javascript; charset=utf-8` for widget script
- `Content-Type: application/json; charset=utf-8` for term indexes

Embed pages must be frameable by third-party Tavern pages. They must not emit:

- `X-Frame-Options: DENY`
- `X-Frame-Options: SAMEORIGIN`
- a restrictive `frame-ancestors` policy that blocks Tavern hosts

If a CSP is added later, `/embed/*` needs an explicit frame policy that allows the intended host set. For the first Tavern-focused release, an open frame policy is acceptable because the embed pages are public read-only detail surfaces and parent communication is origin-validated.

## Styling

Widget styles must be isolated from the Tavern page.

Rules:

- Use Shadow DOM for `dao-term`, `dao-term-popover`, and `dao-modal-frame`.
- Do not append global styles to `document.head`.
- Use namespaced classes internally if light DOM is unavoidable.
- Do not depend on Tailwind classes in the Tavern page.
- Use `rem` for spacing, radii, and fixed caps.
- Use `%`, `vw`, `dvw`, `vh`, or `dvh` for viewport-constrained dimensions.
- Keep mobile overlay and popover dimensions responsive.

The iframe embed page may use Daoyuan's normal app CSS because it is isolated in its own document.

## Failure Behavior

Auto-install cannot find a Tavern chat surface:

- The widget leaves the page unchanged.
- It keeps the explicit install API available for manual use.
- It logs one concise warning only when debug mode is enabled.

Auto-install is loaded inside an inaccessible cross-origin frame:

- The widget installs only in the current frame if supported.
- It must not throw an uncaught error during import.
- It must not attempt unsafe cross-origin parent access after the first guarded check fails.

Term index load failure:

- The widget does not rewrite text.
- It logs one concise warning when debug mode is enabled.
- It retries only when auto-install runs again, `install()` is called again, or the caller invokes `refresh()`.

Term index has no matching records:

- The widget does nothing and leaves the chat DOM untouched.

Popover metadata missing:

- Render title and kind.
- Hide empty summary and image slots.

Iframe load failure:

- Keep the native overlay open with a compact error state.
- Provide a normal link to the canonical Daoyuan detail page.
- Let the user close the overlay.

Unsupported browser:

- If `customElements`, `ShadowRoot`, or `MutationObserver` is missing, the widget should fail closed and leave the page unchanged.

Local development origin mismatch:

- If the script is loaded from `127.0.0.1` or `localhost`, missing local widget assets or embed routes should surface as concise debug warnings.
- The runtime must not silently fall back to production for term indexes or embed pages unless the caller explicitly configures a production `origin` or `indexUrl`.

## Privacy And Safety

The widget must not send Tavern chat content to Daoyuan for term matching. Matching happens locally in the browser after downloading the public term index.

The widget may request:

- widget JavaScript
- term index JSON
- iframe embed pages
- images and assets needed by the embed page

The widget must not collect or transmit:

- full Tavern message text
- user prompts
- chat history
- host page cookies or local storage

## Performance

The widget should be cheap while idle:

- one term index fetch per version
- Tavern Helper event listeners for message lifecycle updates when available
- at most one fallback observer per installed chat root
- no repeated full-document rescans after initial install
- no scanning of user, system, hidden, or non-message content during default auto-install
- chunked processing for large added nodes
- bounded maximum replacements per message, configurable with a default high enough for normal replies

The matcher should be precompiled from the term index. A single combined regular expression is acceptable for the first implementation if it stays responsive on the generated vocabulary. If it becomes slow, replace the matcher with trie/Aho-Corasick without changing the public widget API.

## Testing

Unit tests:

1. Generated term index includes character names, aliases, lore titles, and lore keys.
2. Generated URLs match existing canonical route helpers.
3. Matching prefers longest terms.
4. Matching prefers character over lore on equal terms unless explicit priority changes it.
5. Scanner skips unsafe and already-interactive DOM regions.
6. Scanner does not process nodes twice.
7. Popover renders fallback states when summary or image is absent.
8. PostMessage validator rejects wrong origin, source, version, and unknown types.
9. URL resolution derives default asset, index, and embed origins from `import.meta.url`.
10. Canonical production URLs are rebased to local `assetOrigin` when the widget script is loaded from localhost or `127.0.0.1`.
11. Auto-install is idempotent and does not double-wrap terms after repeated imports.
12. Message eligibility rejects user, system, hidden, and missing-body messages.

Next/App tests:

1. `/embed/[version]/characters/[name]` renders the target modal shell.
2. `/embed/[version]/lore/[category]/[entry]` renders the target lore modal shell.
3. Invalid version and invalid canonical params return not found.
4. Embed pages do not render gallery or standalone route chrome.
5. Embed pages keep the same modal client features available as first-party modal pages.

Browser smoke tests:

1. Load a local fixture page that simulates Tavern messages.
2. Import the public widget script once without calling `install()`.
3. Confirm assistant/character message terms are highlighted.
4. Confirm user messages, system messages, hidden messages, input fields, and code blocks are not altered.
5. Import the public widget script again and confirm terms are not double-wrapped.
6. Click a term and confirm the popover opens.
7. Click the popover detail icon and confirm the iframe modal opens from the same local origin when the script was loaded locally.
8. Verify image preview, version switching, markdown internal links, share controls, mobile folding, and Escape close in the iframe modal.
9. Confirm iframe close posts to the parent and removes the overlay.
10. Run a JS-Slash-Runner-like fixture where the import executes in a hidden child iframe and verify the runtime installs into the parent page.
11. Simulate Tavern Helper lifecycle events and verify only the affected AI message body is rescanned.
12. Simulate streaming text updates and verify fallback observation or stream-event handling enhances the current AI reply without scanning the whole document.

## Rollout

Phase 1: Generated term index and pure matching utilities.

Phase 2: Native Web Components and Tavern fixture page.

Phase 3: Embed routes that render iframe-friendly modal pages.

Phase 4: Auto-install loader, parent-page realm injection, Tavern Helper event/API integration, and local-origin URL resolution.

Phase 5: Parent/iframe message bridge and complete modal smoke tests.

Phase 6: Documentation snippet for Tavern injection users.

The feature should remain local until Phase 5 passes. Publishing the widget URL without a working embed route would create a misleading integration surface.

## Acceptance Criteria

- A Tavern user can import one script and get the default integration without writing an explicit `install()` call.
- The user does not maintain a term dictionary.
- Assistant/character replies highlight Daoyuan terms as button-like controls.
- User, system, hidden, and non-message content is not transformed.
- Clicking a highlighted term opens a native popover with concise metadata.
- Clicking the popover detail icon opens a Daoyuan iframe modal inside the Tavern page.
- The iframe modal reuses the real Daoyuan modal UI and supports current client behavior.
- The widget does not mutate inputs, code blocks, existing links, or its own generated nodes.
- The widget does not send Tavern message content to Daoyuan.
- Loading from `http://127.0.0.1:*` or `http://localhost:*` uses local widget assets, local term indexes, and local embed routes by default.
- Repeated imports are idempotent and do not double-wrap terms.
- The feature has targeted unit tests plus a browser smoke test with a Tavern-like fixture.
