# JS-Slash-Runner Auto Install Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Make `/widgets/daoyuan-term-widget.js` a one-line JS-Slash-Runner/Tavern import that installs into the real Tavern page, highlights only AI reply body text, and replaces matched keywords with `<dao-term>`.

**Architecture:** Keep the existing native runtime, matcher, scanner, term index, popover, and iframe modal. Add a tiny public loader that bridges JS-Slash-Runner iframe APIs into the parent Tavern page, then loads the runtime module in that parent realm. Extend the runtime with `autoInstall()`, Tavern Helper event/API filtering, idempotent default installs, and local-origin URL defaults.

**Tech Stack:** TypeScript, esbuild, native ESM, Custom Elements, Shadow DOM, Jest/jsdom, Playwright fixture, existing Next.js public widget asset pipeline.

---

## Source Spec

Implement the 2026-07-06 contract in `docs/superpowers/specs/2026-07-05-daoyuan-tavern-term-widget-embed-design.md`, especially:

- one-line `await import('/widgets/daoyuan-term-widget.js')`
- JS-Slash-Runner hidden iframe parent-realm injection
- default local origin from `import.meta.url`
- default `latest.json` for auto install
- AI/character reply body filtering
- Tavern Helper API/event preference with MutationObserver fallback
- no production-origin fallback when loaded from localhost or `127.0.0.1`

## Current Baseline

Already present:

- `src/widget/term-index.ts`
- `src/widget/term-matcher.ts`
- `src/widget/dom-scanner.ts`
- `src/widget/daoyuan-term-widget.ts`
- `src/widget/embed-messages.ts`
- `scripts/build-widget-assets.ts`
- `/embed/...` pages and embed tests
- `public/widgets/fixture.html`
- `e2e/tavern-term-widget.spec.ts`

Known gaps:

- public script currently expects manual `install()`
- runtime API lacks `autoInstall()`
- auto install does not default to `latest.json`
- no parent-page realm loader for JS-Slash-Runner
- no Tavern Helper bridge from iframe to parent runtime
- no metadata-first assistant/hidden filtering
- docs and fixture still show explicit `install()`

## File Structure

- Modify `src/widget/daoyuan-term-widget.ts`: add `autoInstall`, default install state, runtime URL config, Tavern bridge types, event subscription, message eligibility, and affected-message scanning.
- Create `src/widget/daoyuan-term-widget-loader.ts`: public loader entry that detects parent Tavern pages, stores bridged Tavern APIs on the parent window, injects a module script into the parent document, and falls back to current-frame runtime import.
- Modify `scripts/build-widget-assets.ts`: emit `daoyuan-term-widget.runtime.js` for the runtime and keep `daoyuan-term-widget.js` as the loader.
- Modify `scripts/build-widget-assets.test.ts`: prove both loader and runtime bundles are written.
- Modify `src/widget/daoyuan-term-widget.test.ts`: add red tests for `autoInstall`, assistant filtering, Tavern Helper events, idempotency, local-origin defaults, and current-frame behavior.
- Create `src/widget/daoyuan-term-widget-loader.test.ts`: test parent detection, bridge capture, and runtime URL resolution with pure helpers exported from the loader.
- Modify `public/widgets/fixture.html`: import the public script once and remove explicit `install()`.
- Modify `e2e/tavern-term-widget.spec.ts`: verify one-line import, assistant-only highlighting, repeated import idempotency, and JS-Slash-Runner-like iframe import.
- Modify `docs/tavern-term-widget.md`: document the one-line import plus optional advanced API.

---

### Task 1: Runtime Auto Install Defaults

**Files:**
- Modify: `src/widget/daoyuan-term-widget.ts`
- Modify: `src/widget/daoyuan-term-widget.test.ts`

- [x] **Step 1: Write failing auto-install tests**

Add tests that import the runtime and call:

```ts
await window.DaoYuanTermWidget.autoInstall({
  root: document.body,
  origin: 'http://127.0.0.1:3000',
});
```

Expected assertions:

```ts
expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:3000/widgets/term-index/latest.json');
expect(document.querySelector('#assistant dao-term')?.textContent).toBe('林雪');
expect(document.querySelector('#user dao-term')).toBeNull();
```

Add a repeated-call test:

```ts
const first = await window.DaoYuanTermWidget.autoInstall({ root: document.body, origin: 'http://localhost:3000' });
const second = await window.DaoYuanTermWidget.autoInstall({ root: document.body, origin: 'http://localhost:3000' });
expect(second.id).toBe(first.id);
expect(document.querySelectorAll('dao-term')).toHaveLength(1);
expect(fetch).toHaveBeenCalledTimes(1);
```

- [x] **Step 2: Run the focused failing tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget.test.ts
```

Expected: FAIL because `autoInstall` is undefined and the default install still uses versioned index URLs.

- [x] **Step 3: Implement the minimal runtime API**

Add:

```ts
type DaoYuanTermWidgetApi = {
  install(options?: InstallOptions): Promise<WidgetInstance>;
  autoInstall(options?: InstallOptions): Promise<WidgetInstance | undefined>;
  uninstall(instanceId?: string): void;
};
```

Extend state with:

```ts
defaultInstanceId?: string;
defaultInstallPromise?: Promise<WidgetInstance | undefined>;
```

Use defaults:

```ts
const AUTO_INSTALL_VERSION = 'latest';
const DEFAULT_TAVERN_MESSAGE_SELECTOR = '#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text';
```

`autoInstall()` should call `install()` with `indexUrl: ${origin}/widgets/term-index/latest.json`, `version: 'latest'`, `target: 'tavern-assistant-messages'`, and `messageSelector: DEFAULT_TAVERN_MESSAGE_SELECTOR`, then store the default instance id.

- [x] **Step 4: Verify green**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget.test.ts
```

Expected: PASS for the new auto-install tests and existing runtime tests.

---

### Task 2: Tavern Helper Filtering And Events

**Files:**
- Modify: `src/widget/daoyuan-term-widget.ts`
- Modify: `src/widget/daoyuan-term-widget.test.ts`

- [x] **Step 1: Write failing filtering and event tests**

Add a `tavernBridge` option in tests shaped like:

```ts
const listeners = new Map<string, (...args: unknown[]) => void>();
const tavernBridge = {
  tavern_events: {
    CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    MESSAGE_UPDATED: 'message_updated',
    MESSAGE_SWIPED: 'message_swiped',
    MORE_MESSAGES_LOADED: 'more_messages_loaded',
    STREAM_TOKEN_RECEIVED: 'stream_token_received',
  },
  eventOn: jest.fn((event: string, listener: (...args: unknown[]) => void) => {
    listeners.set(event, listener);
    return { stop: jest.fn() };
  }),
  retrieveDisplayedMessage: jest.fn((messageId: number) => ({
    length: 1,
    get: () => document.querySelector(`#message-${messageId} .mes_text`),
  })),
  getChatMessages: jest.fn((messageId: number, options: { role?: string; hide_state?: string }) => (
    options.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
      ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
      : []
  )),
};
```

Use DOM with one user message and one assistant message. Assert only the assistant message gets `<dao-term>`, `eventOn` is called for lifecycle events, and firing `CHARACTER_MESSAGE_RENDERED` for message id `2` scans only that message body.

- [x] **Step 2: Run the focused failing tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget.test.ts
```

Expected: FAIL because `tavernBridge`, message-target filtering, and event subscription are missing.

- [x] **Step 3: Implement message eligibility and event scheduling**

Add `target?: 'tavern-assistant-messages' | 'selector'` and `tavernBridge?: TavernBridge` to `InstallOptions`.

Eligibility order:

1. If bridge metadata is callable and a message id is available, accept only when `getChatMessages(id, { role: 'assistant', hide_state: 'unhidden' })` returns a non-empty assistant/unhidden result.
2. Otherwise reject `.mes` ancestors with `is_user="true"`, `is_system="true"`, `data-is-user="true"`, `data-is-system="true"`, `hidden`, `aria-hidden="true"`, or `.displayNone`.
3. Accept only actual body roots matching the configured selector.

Normalize `retrieveDisplayedMessage()` return values from DOM element, array-like value, jQuery `.get(0)`, or `.length`.

Subscribe to bridge events when present:

```ts
CHARACTER_MESSAGE_RENDERED -> scan message id
MESSAGE_UPDATED -> scan message id
MESSAGE_SWIPED -> scan message id
MORE_MESSAGES_LOADED -> refresh visible assistant messages
STREAM_TOKEN_RECEIVED -> scan the latest eligible assistant body
```

Store returned `{ stop }` handles and call them from `uninstall()`.

- [x] **Step 4: Verify green**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget.test.ts
```

Expected: PASS.

---

### Task 3: Public Loader And Bundle Outputs

**Files:**
- Create: `src/widget/daoyuan-term-widget-loader.ts`
- Create: `src/widget/daoyuan-term-widget-loader.test.ts`
- Modify: `scripts/build-widget-assets.ts`
- Modify: `scripts/build-widget-assets.test.ts`

- [x] **Step 1: Write failing loader/build tests**

Loader tests should prove:

```ts
expect(runtimeModuleUrlFor('http://127.0.0.1:3000/widgets/daoyuan-term-widget.js'))
  .toBe('http://127.0.0.1:3000/widgets/daoyuan-term-widget.runtime.js');
```

Bridge tests should prove `eventOn`, `tavern_events`, `retrieveDisplayedMessage`, and `getChatMessages` are copied from the iframe window into a parent bridge object.

Build test should assert:

```ts
expect(fs.existsSync(path.join(paths.widgetRoot, 'daoyuan-term-widget.js'))).toBe(true);
expect(fs.existsSync(path.join(paths.widgetRoot, 'daoyuan-term-widget.runtime.js'))).toBe(true);
```

- [x] **Step 2: Run failing tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget-loader.test.ts scripts/build-widget-assets.test.ts
```

Expected: FAIL because loader helpers and runtime bundle output are missing.

- [x] **Step 3: Implement loader**

The loader must:

1. Compute runtime URL by replacing `daoyuan-term-widget.js` with `daoyuan-term-widget.runtime.js`.
2. If same-origin `window.parent` has `#chat`, assign `parentWindow.__DaoYuanTermWidgetTavernBridge__ = bridgeFromCurrentWindow(window)`.
3. Inject a parent module script with:

```js
import * as runtime from "RUNTIME_URL";
await runtime.autoInstall();
```

4. If no accessible parent Tavern page exists, import the runtime in the current frame and call `autoInstall()`.
5. Never throw on cross-origin parent access.

- [x] **Step 4: Update build outputs**

Bundle:

```ts
entryPoints: [src/widget/daoyuan-term-widget.ts]
outfile: public/widgets/daoyuan-term-widget.runtime.js
```

and:

```ts
entryPoints: [src/widget/daoyuan-term-widget-loader.ts]
outfile: public/widgets/daoyuan-term-widget.js
```

- [x] **Step 5: Verify green**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget-loader.test.ts scripts/build-widget-assets.test.ts
```

Expected: PASS.

---

### Task 4: Fixture, E2E, And Docs One-Line Contract

**Files:**
- Modify: `public/widgets/fixture.html`
- Modify: `e2e/tavern-term-widget.spec.ts`
- Modify: `docs/tavern-term-widget.md`

- [x] **Step 1: Update fixture and tests first**

Fixture should contain Tavern-like messages:

```html
<div id="chat">
  <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false"><div class="mes_text">林雪来到广寒宫。</div></div>
  <div id="user" class="mes" mesid="1" is_user="true" is_system="false"><div class="mes_text">用户提到林雪。</div></div>
  <div id="system" class="mes" mesid="3" is_system="true"><div class="mes_text">系统提到林雪。</div></div>
</div>
<script type="module">
  await import('/widgets/daoyuan-term-widget.js');
</script>
```

E2E should assert assistant highlighted, user/system/code/input not highlighted, repeated import keeps one wrapper, and a hidden iframe import also installs into the parent page.

- [x] **Step 2: Run failing e2e smoke**

Run:

```bash
pnpm test:e2e -- e2e/tavern-term-widget.spec.ts
```

Expected before implementation: FAIL where fixture no longer calls manual `install()` or iframe import does not install into parent.

- [x] **Step 3: Update docs**

Primary snippet:

```js
await import('https://daoyuan.mayuworld.com/widgets/daoyuan-term-widget.js');
```

Local snippets:

```js
await import('http://127.0.0.1:3000/widgets/daoyuan-term-widget.js');
await import('http://localhost:3000/widgets/daoyuan-term-widget.js');
```

State that manual `install()` is advanced/debug only.

- [x] **Step 4: Verify e2e green**

Run:

```bash
pnpm test:e2e -- e2e/tavern-term-widget.spec.ts
```

Expected: PASS.

---

### Task 5: Full Verification And Commit

**Files:**
- All changed files

- [x] **Step 1: Build widget assets**

Run:

```bash
pnpm build:widget
```

Expected: writes term indexes, public loader, and runtime bundle.

- [x] **Step 2: Run focused Jest suite**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/term-index.test.ts src/widget/term-matcher.test.ts src/widget/dom-scanner.test.ts src/widget/embed-messages.test.ts src/widget/daoyuan-term-widget.test.ts src/widget/daoyuan-term-widget-loader.test.ts scripts/build-widget-assets.test.ts src/app/widget-headers.test.ts
```

Expected: PASS.

- [x] **Step 3: Run static checks**

Run:

```bash
pnpm exec tsc -b --pretty false
pnpm lint
```

Expected: both exit 0.

- [x] **Step 4: Run production build**

Run:

```bash
pnpm build
```

Expected: exit 0.

- [x] **Step 5: Inspect public bundle contract**

Run:

```bash
rg -n "daoyuan-term-widget.runtime|latest.json|autoInstall|production origin|mayuworld.com" public/widgets/daoyuan-term-widget.js public/widgets/daoyuan-term-widget.runtime.js docs/tavern-term-widget.md
```

Expected: loader references runtime, runtime references `latest.json`, docs mention production as an example URL only, and no runtime default hardcodes production origin.

- [x] **Step 6: Commit**

Run:

```bash
git status --short
git add docs/superpowers/plans/2026-07-06-js-slash-runner-auto-install.md src/widget/daoyuan-term-widget.ts src/widget/daoyuan-term-widget-loader.ts src/widget/daoyuan-term-widget-loader.test.ts src/widget/daoyuan-term-widget.test.ts scripts/build-widget-assets.ts scripts/build-widget-assets.test.ts public/widgets/fixture.html e2e/tavern-term-widget.spec.ts docs/tavern-term-widget.md public/widgets/daoyuan-term-widget.js public/widgets/daoyuan-term-widget.runtime.js public/widgets/term-index/latest.json public/widgets/term-index/v49.json public/widgets/term-index/v50.json public/widgets/term-index/v51.json public/widgets/term-index/v52.json
git commit -m "feat(widget): auto install Tavern term script"
```

Expected: commit succeeds after hooks.

