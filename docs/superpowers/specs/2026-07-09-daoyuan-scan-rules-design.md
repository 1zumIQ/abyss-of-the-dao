# Daoyuan term widget scan rules design

Status: locked for implementation
Date: 2026-07-09

This spec is the source of truth for refactoring the Daoyuan Tavern term widget DOM scanning contract into a unified `scanRules` model. If implementation details conflict with this document, update the spec first or stop for product clarification.

This document supersedes the widget scanning API details in `docs/superpowers/specs/2026-07-05-daoyuan-tavern-term-widget-embed-design.md`. The loader injection model, native host-page highlight/popover layer, and Daoyuan-owned iframe embed layer from the older spec still apply.

Streaming incremental highlight behavior is now owned by `docs/superpowers/specs/2026-07-09-daoyuan-streaming-incremental-scan-design.md`. This document still owns `scanRules`, root resolution, and skip semantics.

## Background

The current widget runtime already works in production, but the DOM targeting contract is split across multiple implementation details:

- `messageSelector` chooses candidate scan roots.
- `target` decides whether those roots should be filtered as Tavern assistant messages.
- `dom-scanner.ts` hardcodes skipped tags and skipped ancestor rules.
- Tavern Helper metadata and DOM fallback rules live in the main runtime file rather than in a dedicated eligibility or root-resolution layer.

This split makes the runtime harder to extend cleanly. The current request is to support DOM matching rules, not only content matching rules, and to make those rules centrally configurable.

The immediate product need is:

- keep the existing one-line loader import contract unchanged
- keep current loader and runtime behavior safe for live userscripts
- replace the old `messageSelector` and `target` API with a single durable DOM rule model

## Goals

1. Replace the current mixed scan configuration with a single `scanRules` contract.
2. Support both scan-root selection and subtree skip rules inside that same contract.
3. Keep the public loader auto-install path unchanged for existing one-line imports.
4. Remove the old `messageSelector` and `target` runtime API instead of carrying long-term compatibility glue.
5. Preserve current scan safety guarantees for hidden, editable, interactive, and widget-owned DOM.
6. Preserve current Tavern Helper metadata preference for assistant-message eligibility.
7. Refactor the runtime into smaller, clearer modules so future DOM-rule additions do not require editing the full widget runtime file.

## Non-Goals

- Do not change the public loader URL contract.
- Do not change the loader-parent-runtime injection model.
- Do not rewrite term matching or popover/embed behavior.
- Do not introduce a callback-based rule API such as `shouldScanRoot()` or `shouldSkipNode()`.
- Do not keep `messageSelector` or `target` as deprecated aliases.
- Do not make third-party callers maintain DOM rules for the standard loader auto-install path.

## Current Runtime Model

The current public one-line import loads the loader, not the runtime:

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

Current attachment flow:

1. The loader runs inside the current browser realm.
2. If it detects a JS-Slash-Runner hidden iframe with an accessible Tavern parent window, it bridges Tavern APIs and injects the runtime into the parent page.
3. If the parent page already has `window.DaoYuanTermWidget.autoInstall()`, the loader reuses it instead of reloading the runtime behavior.
4. The runtime loads the term index, resolves scan roots, scans text nodes with a bounded `TreeWalker`, replaces matched text with `<dao-term>`, and re-scans incrementally through Tavern events plus a `MutationObserver`.

This architecture stays in place. The change in this spec is the DOM rule contract and the runtime structure around it.

## Chosen Approach

Use one declarative `scanRules` model as the only DOM scanning contract.

The new contract will:

- define which elements are scan roots
- define whether each root requires Tavern assistant eligibility
- define which elements or ancestors must be skipped during text scanning

The runtime will compile those rules once during install, then reuse the compiled rule set for:

- initial scan-root discovery
- Tavern event root resolution
- mutation-to-root mapping
- per-text-node skip decisions

This keeps all DOM-rule truth in one place and avoids a future return to scattered selector and hardcoded skip logic.

## Public API

The runtime install API becomes:

```ts
type InstallOptions = {
  root?: Document | DocumentFragment | Element;
  version?: string;
  indexUrl?: string;
  origin?: string;
  maxMatchesPerRoot?: number;
  debug?: boolean;
  tavernBridge?: TavernBridge;
  scanRules: ScanRules;
};

type AutoInstallOptions = Omit<InstallOptions, 'scanRules'> & {
  scanRules?: ScanRules;
};
```

Behavior:

1. `install()` requires `scanRules`.
2. `autoInstall()` may omit `scanRules`; when omitted, it uses the default auto-install rule set from this spec.
3. `messageSelector` and `target` are removed from the runtime API.
4. `loader` keeps calling `runtime.autoInstall()` with no explicit `scanRules`, so the standard userscript path remains unchanged.
5. `uninstall()` remains unchanged.

## Scan Rules Contract

```ts
type ScanRules = {
  roots: ScanRootRule[];
  skip: ScanSkipRule[];
};

type ScanRootRule = {
  match: {
    type: 'selector';
    value: string;
  };
  eligibility: 'any' | 'tavern-assistant-message';
};

type ScanSkipRule = {
  match:
    | { type: 'selector'; value: string }
    | { type: 'tag-prefix'; value: string };
  mode: 'self' | 'closest-ancestor';
};
```

Rule semantics:

- `roots` defines which elements are eligible scan roots.
- `eligibility: 'any'` means the matched root may be scanned without Tavern assistant filtering.
- `eligibility: 'tavern-assistant-message'` means the matched root must map to an eligible Tavern assistant message body.
- `skip` defines regions the scanner must ignore.
- `mode: 'self'` applies only to the current element.
- `mode: 'closest-ancestor'` applies when the current element or any ancestor up to the scan boundary matches the rule.

Current-state note:

- the `scanRules` contract still supports `eligibility: 'any'` for explicit `install({ scanRules })` callers
- the built-in default auto-install rules do not use `eligibility: 'any'`

Invalid selector values must fail during install-time validation rather than failing later during scanning.

## Default Auto-Install Rules

`autoInstall()` without explicit `scanRules` must use this default rule set:

```ts
const DEFAULT_AUTO_INSTALL_SCAN_RULES: ScanRules = {
  roots: [
    {
      match: { type: 'selector', value: '#chat > .mes .mes_text' },
      eligibility: 'tavern-assistant-message',
    },
  ],
  skip: [
    {
      match: {
        type: 'selector',
        value: 'a, button, code, input, kbd, noscript, option, pre, samp, script, select, style, textarea',
      },
      mode: 'closest-ancestor',
    },
    {
      match: {
        type: 'selector',
        value: '[data-daoyuan-term-ignore], [aria-hidden="true"], [contenteditable]:not([contenteditable="false"])',
      },
      mode: 'closest-ancestor',
    },
    {
      match: { type: 'tag-prefix', value: 'dao-' },
      mode: 'closest-ancestor',
    },
  ],
};
```

Product decision:

- This default rule set replaces the older implicit combination of `messageSelector`, `target`, and hardcoded skip checks.
- This default rule set intentionally contains only Tavern assistant-message roots.

## Runtime Architecture

The refactor must split DOM-scan responsibilities into focused modules.

### `src/widget/scan-rules.ts`

Responsibilities:

- define `ScanRules`, `ScanRootRule`, `ScanSkipRule`, and compiled rule types
- expose `DEFAULT_AUTO_INSTALL_SCAN_RULES`
- validate selectors
- compile raw rules into reusable compiled matchers

Required API:

- `compileScanRules(scanRules): CompiledScanRules`
- `validateScanRules(scanRules): void`

`CompiledScanRules` should provide reusable helpers rather than raw config only. It must be suitable for repeated use by root collection and the scanner without reinterpreting every rule on every pass.

### `src/widget/scan-root-resolver.ts`

Responsibilities:

- collect initial scan roots from a root container and compiled rules
- map mutation targets back to affected scan roots
- locate scan roots for Tavern event message IDs
- apply root-level eligibility rules

Required responsibilities currently scattered in `daoyuan-term-widget.ts` move here:

- `collectScanRoots(...)`
- `findScanRootForElement(...)`
- `collectAffectedScanRootsForMutations(...)`
- `findTavernMessageBodyById(...)`

This module owns the question: "which DOM elements should be scanned next?"

### `src/widget/scan-eligibility.ts`

Responsibilities:

- determine whether a root that requires `tavern-assistant-message` eligibility is actually eligible
- prefer Tavern Helper metadata when available
- fall back to DOM `.mes` attributes and visibility state when metadata is missing or inconclusive

Required responsibilities currently scattered in `daoyuan-term-widget.ts` move here:

- `isEligibleScanRoot(...)`
- `getMetadataMessageEligibility(...)`
- `isDomEligibleTavernMessage(...)`

This module owns the question: "is this scan root allowed to behave as a Tavern assistant message root?"

### `src/widget/dom-scanner.ts`

Responsibilities:

- remain a bounded text-node scanner
- consume compiled skip rules instead of maintaining a separate hardcoded skip truth source
- preserve current `TreeWalker` budgets and `data-daoyuan-term-processed` behavior

This module must stop owning the long-term rule source for skipped tags and skipped widget regions. It may still keep scanner-local helpers, but those helpers must be derived from the compiled rules contract defined in `scan-rules.ts`.

### `src/widget/daoyuan-term-widget.ts`

After the refactor this file remains the orchestration layer. It should still own:

- install and uninstall lifecycle
- term index loading
- registry and popover/embed behavior
- `MutationObserver` scheduling
- Tavern event subscription

It should no longer own the detailed scan-rule interpretation logic.

## Data Flow

The runtime data flow must become:

1. loader injects runtime into the correct page realm
2. `autoInstall()` chooses `DEFAULT_AUTO_INSTALL_SCAN_RULES` unless explicit rules were provided
3. install compiles `scanRules`
4. initial scan roots are collected from compiled rules
5. `dom-scanner` scans each root with the term matcher and compiled skip rules
6. `MutationObserver` hands changed nodes to the root resolver, which returns affected roots
7. Tavern event handlers resolve event-target roots through the root resolver
8. affected roots are re-scanned incrementally

Neither Tavern event handlers nor the `MutationObserver` path should directly know selector strings after compilation. They should work entirely through the compiled root-resolution layer.

## Eligibility Rules

Root eligibility behavior for the contract is:

1. Roots with `eligibility: 'any'` are scanned when matched.
2. Roots with `eligibility: 'tavern-assistant-message'` require assistant eligibility.
3. Assistant eligibility prefers Tavern Helper metadata:
   - `getChatMessages(messageId, { role: 'assistant', hide_state: 'unhidden' })`
   - broader metadata fallback queries when the strict query returns no decision
4. If metadata is unavailable or inconclusive, DOM fallback rules still apply:
   - not user
   - not system
   - not hidden
   - attached to a visible `.mes` element

For the current built-in default auto-install path, only rule type `eligibility: 'tavern-assistant-message'` is used.

## Skip Rules

The unified rule layer must preserve the current skip behavior:

- interactive and code-like regions are skipped
- existing widget-owned `dao-*` regions are skipped
- `[data-daoyuan-term-ignore]` is skipped
- `[aria-hidden="true"]` regions are skipped
- editable regions are skipped

Skip behavior applies both when:

- a scan root itself is inside a skipped region
- a text node parent or ancestor is inside a skipped region

No root or text node should be marked processed if it was skipped without replacements.

## Migration Plan

This is a direct migration, not a long-term compatibility rollout.

Implementation order:

1. add `scan-rules.ts`
2. migrate `dom-scanner.ts` to compiled skip rules while preserving behavior
3. add `scan-root-resolver.ts`
4. add `scan-eligibility.ts`
5. update `daoyuan-term-widget.ts` to use `scanRules` and remove `messageSelector` and `target`
6. update docs and fixture coverage for the final default auto-install contract

The loader and runtime are both project-owned entry points. They may be updated together in the same change.

## Testing Requirements

Implementation is not complete unless all of the following are covered.

### `scan-rules` unit tests

- default auto-install rules include `#chat > .mes .mes_text`
- selector rules compile correctly
- tag-prefix rules compile correctly
- invalid selectors fail during install-time validation

### `dom-scanner` unit tests

- existing skip behavior remains intact
- `dao-*`, ignored, hidden, and editable regions are skipped through compiled rules
- `TreeWalker` text-node and character budget behavior remains intact
- skipped roots are not incorrectly marked as processed

### `daoyuan-term-widget` integration tests

- explicit `install({ scanRules })` works with the new API
- `autoInstall()` without explicit rules uses the default rule set
- Tavern assistant eligibility applies only to rules that request it
- default auto-install highlights only Tavern `.mes_text` assistant content

### Playwright / fixture coverage

- `public/scripts/fixture.html` exposes only Tavern chat scan targets for default auto-install
- one-line loader import highlights the fixture Tavern assistant content
- current user/system/hidden/pre/textarea protections do not regress

## Documentation Requirements

Update `docs/tavern-term-widget.md` so the public runtime API and default behavior match this spec.

Required documentation changes:

- `scanRules` is the runtime scan configuration contract
- `install()` requires explicit `scanRules`
- `autoInstall()` uses default rules when none are supplied
- default auto-install behavior targets Tavern assistant message bodies
- the public loader import remains unchanged

## Acceptance Criteria

This change is complete when all of the following are true:

1. the public loader one-line import still auto-installs successfully
2. the runtime no longer exposes `messageSelector` or `target`
3. `install()` uses explicit `scanRules`
4. default `autoInstall()` highlights Tavern assistant message bodies
5. current skip and assistant-filter behavior does not regress
6. the runtime scanning logic is split into dedicated scan-rules, root-resolution, and eligibility modules
7. docs and fixture coverage match the implemented contract
