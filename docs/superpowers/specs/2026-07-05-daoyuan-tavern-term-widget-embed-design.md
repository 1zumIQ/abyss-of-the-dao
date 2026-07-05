# Daoyuan Tavern term widget and embed modal design

Status: locked for implementation
Date: 2026-07-05

This spec is the source of truth for adding a Daoyuan widget that can be injected into Tavern-style chat pages. If implementation details conflict with this document, update the spec first or stop for product clarification.

## Background

The current site already has two related pieces of behavior:

- Markdown detail text can automatically link known character and lore terms.
- Character and lore detail modals already provide the rich user experience the widget should reuse: version switching, image preview, favorites, sharing, markdown internal links, mobile folding behavior, keyboard close, and modal navigation history.

The new target environment is different from the Daoyuan site itself. The widget will be loaded into a third-party Tavern assistant page and should enhance assistant responses by highlighting Daoyuan terms. Third-party pages must not maintain the term dictionary, reimplement Daoyuan modal UI, or import project source code.

The product decision is:

- The Tavern-facing entry must be a native Web Component / userscript-friendly widget.
- The lightweight term popover can be rendered natively by the widget.
- The full modal must match the Daoyuan site exactly and must keep all current client logic.
- Full modal content, text, images, and scripts may load online from the Daoyuan site.

Therefore the full modal must be served by the Daoyuan site itself, not rewritten as a native DOM clone inside the userscript.

## Goals

1. Provide a native browser widget that can be loaded from a Tavern injection script.
2. Automatically recognize Daoyuan terms in assistant reply text without the Tavern user maintaining a dictionary.
3. Render recognized terms as visually highlighted, button-like inline controls.
4. Open a lightweight native popover on term activation.
5. Show short term metadata in the popover, for example a character identity such as `广寒宫圣女`.
6. Let the popover open the complete Daoyuan detail modal inside the Tavern page.
7. Keep the complete modal visually and behaviorally consistent with the Daoyuan site by running the real Daoyuan embed page in an iframe.
8. Support character and lore terms.
9. Keep the widget safe for third-party pages: isolated styles, no global CSS pollution, no mutation of user input fields, and bounded DOM scanning.
10. Keep generated term data owned by the Daoyuan build pipeline.

## Non-Goals

- Do not reimplement `CharacterModalShell`, `LoreModalShell`, `CharacterDetailContent`, `MarkdownSection`, or modal history logic in native DOM.
- Do not hydrate a Next/React HTML fragment inside a third-party page's Shadow DOM as the primary implementation.
- Do not require Tavern users to hand-maintain character names, aliases, lore titles, or keywords.
- Do not make the first version offline-capable. The widget, term index, images, and modal may all load from the Daoyuan origin.
- Do not inject Daoyuan global CSS into the Tavern document.
- Do not change canonical public detail routes for normal Daoyuan pages.
- Do not expose private or user-specific state from the Tavern page to Daoyuan.

## Chosen Approach

Use a two-layer architecture:

1. **Native widget layer in the Tavern page**
   - Defines Web Components and a small install API.
   - Loads a generated term index from Daoyuan.
   - Watches configured message roots with `MutationObserver`.
   - Rewrites safe text nodes into term controls.
   - Renders native popovers using Shadow DOM.
   - Opens and manages an iframe-backed modal overlay.

2. **Daoyuan embed modal layer inside an iframe**
   - Served from Daoyuan routes under `/embed`.
   - Runs the real Next/React modal code.
   - Uses Daoyuan data, CSS, image URLs, storage, sharing helpers, and modal navigation code.
   - Communicates lifecycle events to the parent widget with `postMessage`.

This keeps the Tavern integration native and lightweight while preserving exact modal behavior through the real app.

## Public Surfaces

### Widget script

The site exposes a browser script:

```text
https://daoyuan.mayuworld.com/widgets/daoyuan-term-widget.js
```

The script must be usable from a userscript manager or Tavern injection area:

```js
await import('https://daoyuan.mayuworld.com/widgets/daoyuan-term-widget.js');

window.DaoYuanTermWidget.install({
  root: document.body,
  version: 'v52',
  messageSelector: '.mes_text',
});
```

The script defines:

- `window.DaoYuanTermWidget.install(options)`
- `window.DaoYuanTermWidget.uninstall(instanceId?)`
- `<dao-term-widget>`
- `<dao-term>`
- `<dao-term-popover>`
- `<dao-modal-frame>`

The install API is the primary interface for Tavern. The custom elements are still real native Web Components, but Tavern users should not need to manually write them.

### Term index

The site exposes generated JSON:

```text
https://daoyuan.mayuworld.com/widgets/term-index/v52.json
https://daoyuan.mayuworld.com/widgets/term-index/latest.json
```

`latest.json` points at the default public version and may have a short cache lifetime. Versioned indexes are immutable and may use long-lived cache headers.

Schema:

```ts
type TermIndex = {
  schemaVersion: 1;
  sourceVersion: 'v49' | 'v50' | 'v51' | 'v52';
  generatedAt: string;
  canonicalOrigin: 'https://daoyuan.mayuworld.com';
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

## Term Matching

The widget scans only text nodes inside configured message roots.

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

The scanner must be incremental. A `MutationObserver` watches for new assistant message nodes and schedules bounded work with `queueMicrotask` or `requestIdleCallback` fallback behavior. Large messages should be processed in chunks so the chat UI remains responsive.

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
    src="https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA"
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
- uses Daoyuan origin storage for favorites and preferences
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

The initial implementation may introduce small adapter components around the current modal shells, but it must not fork modal UI. Acceptable adapter responsibilities:

- provide `ModalInteractionProvider` initial state for embed mode
- initialize close target behavior for iframe usage
- bridge close events to `window.parent.postMessage`
- bridge route changes to the parent when useful
- avoid first-party background route assumptions that do not exist inside the iframe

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

- The parent widget only accepts messages from the configured Daoyuan origin.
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

Term index load failure:

- The widget does not rewrite text.
- It logs one concise warning when debug mode is enabled.
- It retries only when `install()` is called again or the caller invokes `refresh()`.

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
- one observer per installed root
- no repeated full-document rescans after initial install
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

Next/App tests:

1. `/embed/[version]/characters/[name]` renders the target modal shell.
2. `/embed/[version]/lore/[category]/[entry]` renders the target lore modal shell.
3. Invalid version and invalid canonical params return not found.
4. Embed pages do not render gallery or standalone route chrome.
5. Embed pages keep the same modal client features available as first-party modal pages.

Browser smoke tests:

1. Load a local fixture page that simulates Tavern messages.
2. Install the widget script.
3. Confirm terms are highlighted without altering input fields or code blocks.
4. Click a term and confirm the popover opens.
5. Click the popover detail icon and confirm the iframe modal opens.
6. Verify image preview, version switching, markdown internal links, share controls, mobile folding, and Escape close in the iframe modal.
7. Confirm iframe close posts to the parent and removes the overlay.

## Rollout

Phase 1: Generated term index and pure matching utilities.

Phase 2: Native Web Components and Tavern fixture page.

Phase 3: Embed routes that render iframe-friendly modal pages.

Phase 4: Parent/iframe message bridge and complete modal smoke tests.

Phase 5: Documentation snippet for Tavern injection users.

The feature should remain local until Phase 4 passes. Publishing the widget URL without a working embed route would create a misleading integration surface.

## Acceptance Criteria

- A Tavern user can install one script and point it at a message root.
- The user does not maintain a term dictionary.
- Assistant replies highlight Daoyuan terms as button-like controls.
- Clicking a highlighted term opens a native popover with concise metadata.
- Clicking the popover detail icon opens a Daoyuan iframe modal inside the Tavern page.
- The iframe modal reuses the real Daoyuan modal UI and supports current client behavior.
- The widget does not mutate inputs, code blocks, existing links, or its own generated nodes.
- The widget does not send Tavern message content to Daoyuan.
- The feature has targeted unit tests plus a browser smoke test with a Tavern-like fixture.
