# Daoyuan Widget Scan Rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the widget's split DOM targeting API with a unified `scanRules` contract, keep loader auto-install behavior stable, and add `span.npc-name` to the default scan scope.

**Architecture:** Introduce a compiled `scanRules` layer that becomes the single source of truth for scan-root matching and subtree skip behavior. Split the current runtime's selector, Tavern-eligibility, and mutation-to-root logic into focused modules, then wire the runtime, docs, fixture, and end-to-end verification to the new contract.

**Tech Stack:** TypeScript ESM, native Custom Elements, Shadow DOM, Jest with jsdom, Playwright, generated `/scripts` assets, existing Tavern bridge APIs.

---

## Source Spec

Implement against `docs/superpowers/specs/2026-07-09-daoyuan-scan-rules-design.md`.

## Execution Preflight

- Keep unrelated local changes untouched.
- Use quoted paths if any shell command touches files with `[]` or `()` later.
- Reuse these verification commands throughout the work:

```bash
pnpm test --runInBand --runTestsByPath <test files>
pnpm exec playwright test e2e/tavern-term-widget.spec.ts
pnpm exec tsc -b --pretty false
pnpm lint
pnpm build:script
pnpm build
```

## File Structure

- Create `src/widget/scan-rules.ts`: raw `scanRules` types, default rules, validation, and compiled match helpers.
- Create `src/widget/scan-rules.test.ts`: unit coverage for default rules, selector compilation, tag-prefix compilation, and invalid selectors.
- Create `src/widget/scan-eligibility.ts`: Tavern assistant-message eligibility helpers.
- Create `src/widget/scan-eligibility.test.ts`: metadata and DOM fallback eligibility coverage.
- Create `src/widget/scan-root-resolver.ts`: initial root collection, mutation-to-root mapping, and Tavern event root lookup.
- Create `src/widget/scan-root-resolver.test.ts`: root collection and mutation lookup coverage.
- Modify `src/widget/dom-scanner.ts`: consume compiled skip rules instead of internal hardcoded skip lists.
- Modify `src/widget/dom-scanner.test.ts`: migrate scanner tests to compiled rules and add `span.npc-name` coverage.
- Modify `src/widget/daoyuan-term-widget.ts`: remove `messageSelector` and `target`, require `scanRules` for `install()`, default `autoInstall()` to compiled default rules, and delegate root logic to new modules.
- Modify `src/widget/daoyuan-term-widget.test.ts`: migrate runtime tests to `scanRules`, cover default `span.npc-name`, and assert invalid selector rollback.
- Modify `public/scripts/fixture.html`: add a real `span.npc-name` host target.
- Modify `src/app/widget-fixture.test.ts`: assert the fixture exposes the `span.npc-name` target.
- Modify `e2e/tavern-term-widget.spec.ts`: verify the loader auto-installs on `span.npc-name`.
- Modify `docs/tavern-term-widget.md`: document the `scanRules` API and the new default behavior.

---

### Task 1: Introduce The Scan Rules Contract

**Files:**
- Create: `src/widget/scan-rules.ts`
- Test: `src/widget/scan-rules.test.ts`

- [ ] **Step 1: Write the failing scan-rules tests**

Create `src/widget/scan-rules.test.ts`:

```ts
import { describe, expect, it } from '@jest/globals';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  compileScanRules,
  validateScanRules,
  type ScanRules,
} from './scan-rules';

function defaultSkipRules(): ScanRules['skip'] {
  return DEFAULT_AUTO_INSTALL_SCAN_RULES.skip;
}

describe('scan rules', () => {
  it('includes Tavern message bodies and npc names in the default auto-install roots', () => {
    expect(DEFAULT_AUTO_INSTALL_SCAN_RULES.roots).toEqual([
      {
        match: { type: 'selector', value: '#chat > .mes .mes_text' },
        eligibility: 'tavern-assistant-message',
      },
      {
        match: { type: 'selector', value: 'span.npc-name' },
        eligibility: 'any',
      },
    ]);
  });

  it('compiles selector and tag-prefix rules into reusable helpers', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" is_user="false" is_system="false">
          <div class="mes_text">林雪</div>
        </div>
      </main>
      <span class="npc-name">林雪</span>
      <div data-daoyuan-term-ignore><span id="ignored-child">林雪</span></div>
      <dao-term id="existing-term">林雪</dao-term>
    `;

    const compiled = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const rootMatches = compiled.queryRoots(document.body).map(({ element }) => {
      if (element.classList.contains('mes_text')) return '.mes_text';
      if (element.classList.contains('npc-name')) return 'span.npc-name';
      return element.tagName.toLowerCase();
    });

    expect(rootMatches).toEqual(expect.arrayContaining(['.mes_text', 'span.npc-name']));
    expect(compiled.shouldSkipSelf(document.querySelector('#existing-term')!)).toBe(true);
    expect(compiled.shouldSkipClosestAncestor(document.querySelector('#ignored-child')!, document.body)).toBe(true);
  });

  it('rejects invalid selector rules before install-time scanning starts', () => {
    const invalidRules: ScanRules = {
      roots: [
        {
          match: { type: 'selector', value: '[' },
          eligibility: 'any',
        },
      ],
      skip: defaultSkipRules(),
    };

    expect(() => validateScanRules(invalidRules)).toThrow('Invalid scan rule selector');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-rules.test.ts
```

Expected: FAIL with a module resolution error for `./scan-rules`.

- [ ] **Step 3: Create the scan-rules module**

Create `src/widget/scan-rules.ts`:

```ts
export type ScanRootEligibility = 'any' | 'tavern-assistant-message';

export type ScanRootRule = {
  match: {
    type: 'selector';
    value: string;
  };
  eligibility: ScanRootEligibility;
};

export type ScanSkipRule = {
  match:
    | { type: 'selector'; value: string }
    | { type: 'tag-prefix'; value: string };
  mode: 'self' | 'closest-ancestor';
};

export type ScanRules = {
  roots: ScanRootRule[];
  skip: ScanSkipRule[];
};

export type CompiledScanRootRule = ScanRootRule & {
  matches(element: Element): boolean;
  closest(element: Element): Element | null;
  query(root: Document | DocumentFragment | Element): Element[];
};

export type CompiledScanSkipRule = ScanSkipRule & {
  matches(element: Element): boolean;
};

export type CompiledRootMatch = {
  element: Element;
  rule: CompiledScanRootRule;
};

export type CompiledScanRules = {
  raw: ScanRules;
  roots: readonly CompiledScanRootRule[];
  skip: readonly CompiledScanSkipRule[];
  queryRoots(root: Document | DocumentFragment | Element): CompiledRootMatch[];
  findClosestRoot(element: Element, boundary: Document | DocumentFragment | Element): CompiledRootMatch | undefined;
  shouldSkipSelf(element: Element): boolean;
  shouldSkipClosestAncestor(element: Element, boundary?: Element): boolean;
};

export const DEFAULT_AUTO_INSTALL_SCAN_RULES: ScanRules = {
  roots: [
    {
      match: { type: 'selector', value: '#chat > .mes .mes_text' },
      eligibility: 'tavern-assistant-message',
    },
    {
      match: { type: 'selector', value: 'span.npc-name' },
      eligibility: 'any',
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

export function validateScanRules(scanRules: ScanRules): void {
  for (const rootRule of scanRules.roots) {
    validateSelector(rootRule.match.value);
  }
  for (const skipRule of scanRules.skip) {
    if (skipRule.match.type === 'selector') {
      validateSelector(skipRule.match.value);
    }
  }
}

export function compileScanRules(scanRules: ScanRules): CompiledScanRules {
  validateScanRules(scanRules);

  const roots = scanRules.roots.map((rule) => ({
    ...rule,
    matches(element: Element) {
      return element.matches(rule.match.value);
    },
    closest(element: Element) {
      return element.closest(rule.match.value);
    },
    query(root: Document | DocumentFragment | Element) {
      return queryAll(root, rule.match.value);
    },
  }));

  const skip = scanRules.skip.map((rule) => ({
    ...rule,
    matches(element: Element) {
      if (rule.match.type === 'selector') {
        return element.matches(rule.match.value);
      }
      return element.tagName.toLowerCase().startsWith(rule.match.value.toLowerCase());
    },
  }));

  return {
    raw: scanRules,
    roots,
    skip,
    queryRoots(root) {
      const matches = new Map<Element, CompiledRootMatch>();
      for (const rule of roots) {
        for (const element of rule.query(root)) {
          if (!matches.has(element)) {
            matches.set(element, { element, rule });
          }
        }
        if (root instanceof Element && rule.matches(root) && !matches.has(root)) {
          matches.set(root, { element: root, rule });
        }
      }
      return Array.from(matches.values());
    },
    findClosestRoot(element, boundary) {
      for (const rule of roots) {
        const matched = rule.closest(element);
        if (!matched) continue;
        if (contains(boundary, matched)) {
          return { element: matched, rule };
        }
      }
      return undefined;
    },
    shouldSkipSelf(element) {
      return skip.some((rule) => rule.mode === 'self' && rule.matches(element));
    },
    shouldSkipClosestAncestor(element, boundary) {
      let current: Element | null = element;
      while (current) {
        if (skip.some((rule) => rule.mode === 'closest-ancestor' && rule.matches(current))) {
          return true;
        }
        if (boundary && current === boundary) {
          return false;
        }
        current = current.parentElement;
      }
      return false;
    },
  };
}

function validateSelector(selector: string): void {
  try {
    document.createDocumentFragment().querySelector(selector);
  } catch (error) {
    throw new Error(`Invalid scan rule selector: ${selector}`, { cause: error });
  }
}

function queryAll(root: Document | DocumentFragment | Element, selector: string): Element[] {
  return Array.from(root.querySelectorAll(selector));
}

function contains(boundary: Document | DocumentFragment | Element, element: Element): boolean {
  if (boundary instanceof Document) {
    return boundary.documentElement.contains(element);
  }
  if (boundary instanceof Element) {
    return boundary === element || boundary.contains(element);
  }
  return boundary.contains(element);
}
```

- [ ] **Step 4: Run the scan-rules test**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-rules.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/widget/scan-rules.ts src/widget/scan-rules.test.ts
git commit -m "feat(widget): add compiled scan rules"
```

---

### Task 2: Move DOM Scanning To Compiled Skip Rules

**Files:**
- Modify: `src/widget/dom-scanner.ts`
- Modify: `src/widget/dom-scanner.test.ts`

- [ ] **Step 1: Rewrite the scanner tests to use compiled rules and add npc-name coverage**

Update `src/widget/dom-scanner.test.ts`:

```ts
import { describe, expect, it, jest } from '@jest/globals';
import { scanElementForTerms } from './dom-scanner';
import { DEFAULT_AUTO_INSTALL_SCAN_RULES, compileScanRules } from './scan-rules';
import { createTermMatcher } from './term-matcher';
import type { TermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';

const scanRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);

const termIndex: TermIndex = {
  schemaVersion: 2,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      priority: 10,
    },
  ],
};

function createMatcher() {
  return createTermMatcher(termIndex);
}

describe('scanElementForTerms', () => {
  it('wraps matched text with dao-term metadata', () => {
    document.body.innerHTML = '<div id="message">林雪说话</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules });
    const term = root?.querySelector('dao-term');

    expect(result.replacementCount).toBe(1);
    expect(term?.textContent).toBe('林雪');
    expect(term?.getAttribute('data-term-id')).toBe('character:林雪');
  });

  it('scans span.npc-name roots with the same compiled rule set', () => {
    document.body.innerHTML = '<span id="npc" class="npc-name">林雪</span>';
    const root = document.querySelector('#npc');

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules });

    expect(result.replacementCount).toBe(1);
    expect(root?.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('skips interactive, code, ignored, generated, and hidden regions', () => {
    document.body.innerHTML = `
      <div id="message">
        <a href="#">林雪</a>
        <button>林雪</button>
        <code>林雪</code>
        <pre>林雪</pre>
        <kbd>林雪</kbd>
        <samp>林雪</samp>
        <textarea>林雪</textarea>
        <input value="林雪" />
        <select><option>林雪</option></select>
        <script>林雪</script>
        <style>.x { content: "林雪"; }</style>
        <noscript>林雪</noscript>
        <dao-term data-term-id="character:林雪">林雪</dao-term>
        <dao-term-popover>林雪</dao-term-popover>
        <dao-modal-frame>林雪</dao-modal-frame>
        <span data-daoyuan-term-ignore>林雪</span>
        <span aria-hidden="true">林雪</span>
      </div>
    `;
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules });

    expect(result.replacementCount).toBe(0);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('does not mark skipped roots as processed', () => {
    document.body.innerHTML = '<section data-daoyuan-term-ignore><span id="message">林雪</span></section>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('keeps text-node and text-character budgets intact', () => {
    document.body.innerHTML = '<div id="message">0123456789</div>';
    const root = document.querySelector('#message');
    const matcher: TermMatcher = {
      findMatches: jest.fn(() => []),
      getRecord: jest.fn(() => undefined),
    };

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, matcher, {
      scanRules,
      maxTextCharactersPerRoot: 4,
    });

    expect(result.replacementCount).toBe(0);
    expect(matcher.findMatches).toHaveBeenCalledWith('0123', { maxMatches: 100 });
  });
});
```

- [ ] **Step 2: Run the scanner tests to verify they fail**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/dom-scanner.test.ts
```

Expected: FAIL because `scanElementForTerms()` does not accept `scanRules` yet.

- [ ] **Step 3: Refactor the scanner to consume compiled skip rules**

Update `src/widget/dom-scanner.ts`:

```ts
import type { CompiledScanRules } from './scan-rules';
import type { TermMatch, TermMatcher } from './term-matcher';

export type ScanResult = {
  replacementCount: number;
};

export type ScanOptions = {
  scanRules: CompiledScanRules;
  maxMatchesPerRoot?: number;
  maxTextNodesPerRoot?: number;
  maxTextCharactersPerRoot?: number;
};

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const FILTER_ACCEPT = 1;
const FILTER_REJECT = 2;
const SHOW_TEXT = 4;
const DEFAULT_MAX_MATCHES_PER_ROOT = 100;
const DEFAULT_MAX_TEXT_NODES_PER_ROOT = 500;
const DEFAULT_MAX_TEXT_CHARACTERS_PER_ROOT = 100000;

export function scanElementForTerms(
  root: Element,
  matcher: TermMatcher,
  options: ScanOptions,
): ScanResult {
  if (root.getAttribute(PROCESSED_ATTRIBUTE) === 'true') {
    return { replacementCount: 0 };
  }

  const maxMatchesPerRoot = normalizeNonNegativeLimit(options.maxMatchesPerRoot, DEFAULT_MAX_MATCHES_PER_ROOT);
  const maxTextNodesPerRoot = normalizeNonNegativeLimit(
    options.maxTextNodesPerRoot,
    DEFAULT_MAX_TEXT_NODES_PER_ROOT,
  );
  const maxTextCharactersPerRoot = normalizeNonNegativeLimit(
    options.maxTextCharactersPerRoot,
    DEFAULT_MAX_TEXT_CHARACTERS_PER_ROOT,
  );
  if (
    maxMatchesPerRoot <= 0
    || maxTextNodesPerRoot <= 0
    || maxTextCharactersPerRoot <= 0
    || options.scanRules.shouldSkipSelf(root)
    || options.scanRules.shouldSkipClosestAncestor(root)
  ) {
    return { replacementCount: 0 };
  }

  let replacementCount = 0;
  let textNodeCount = 0;
  let textCharacterCount = 0;
  const textNodes = createTextNodeWalker(root, options.scanRules);

  let textNode = textNodes.nextNode() as Text | null;
  while (textNode && textNodeCount < maxTextNodesPerRoot && textCharacterCount < maxTextCharactersPerRoot) {
    const remainingMatches = maxMatchesPerRoot - replacementCount;
    if (remainingMatches <= 0) {
      break;
    }

    textNodeCount += 1;
    const text = textNode.nodeValue ?? '';
    const remainingCharacters = maxTextCharactersPerRoot - textCharacterCount;
    const searchableText = text.length > remainingCharacters ? text.slice(0, remainingCharacters) : text;
    textCharacterCount += searchableText.length;

    const matches = matcher.findMatches(searchableText, { maxMatches: remainingMatches });
    if (matches.length === 0) {
      textNode = textNodes.nextNode() as Text | null;
      continue;
    }

    const nextTextNode = textNodes.nextNode() as Text | null;
    replaceTextNode(textNode, matches);
    replacementCount += matches.length;
    textNode = nextTextNode;
  }

  if (replacementCount > 0) {
    root.setAttribute(PROCESSED_ATTRIBUTE, 'true');
  }

  return { replacementCount };
}

function createTextNodeWalker(root: Element, scanRules: CompiledScanRules): TreeWalker {
  return root.ownerDocument.createTreeWalker(root, SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue?.trim() || !node.parentElement) {
        return FILTER_REJECT;
      }

      return scanRules.shouldSkipClosestAncestor(node.parentElement, root)
        ? FILTER_REJECT
        : FILTER_ACCEPT;
    },
  });
}

function replaceTextNode(textNode: Text, matches: readonly TermMatch[]): void {
  const ownerDocument = textNode.ownerDocument;
  const text = textNode.nodeValue ?? '';
  const fragment = ownerDocument.createDocumentFragment();
  let cursor = 0;

  for (const match of matches) {
    if (match.start < cursor) {
      continue;
    }
    if (match.start > cursor) {
      fragment.append(ownerDocument.createTextNode(text.slice(cursor, match.start)));
    }

    const termElement = ownerDocument.createElement('dao-term');
    termElement.setAttribute('data-term-id', match.recordId);
    if (match.records.length > 1) {
      termElement.setAttribute('data-term-candidate-ids', match.records.map((record) => record.id).join('\n'));
    }
    termElement.textContent = text.slice(match.start, match.end);
    fragment.append(termElement);
    cursor = match.end;
  }

  if (cursor < text.length) {
    fragment.append(ownerDocument.createTextNode(text.slice(cursor)));
  }

  textNode.parentNode?.replaceChild(fragment, textNode);
}

function normalizeNonNegativeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(value));
}
```

- [ ] **Step 4: Run the scanner tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/dom-scanner.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/widget/dom-scanner.ts src/widget/dom-scanner.test.ts
git commit -m "refactor(widget): drive scanner from compiled rules"
```

---

### Task 3: Extract Tavern Eligibility Logic

**Files:**
- Create: `src/widget/scan-eligibility.ts`
- Test: `src/widget/scan-eligibility.test.ts`

- [ ] **Step 1: Write the failing eligibility tests**

Create `src/widget/scan-eligibility.test.ts`:

```ts
import { describe, expect, it, jest } from '@jest/globals';
import { isRootEligible } from './scan-eligibility';

describe('scan eligibility', () => {
  it('allows roots with any eligibility without Tavern filtering', () => {
    document.body.innerHTML = '<span id="npc" class="npc-name">林雪</span>';

    expect(isRootEligible(document.querySelector('#npc')!, 'any')).toBe(true);
  });

  it('prefers Tavern Helper metadata over DOM fallback for assistant roots', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1" is_user="false" is_system="false">
          <div id="body-1" class="mes_text">用户伪装属性提到林雪</div>
        </div>
        <div id="message-2" class="mes" mesid="2" is_user="true" is_system="false">
          <div id="body-2" class="mes_text">林雪是真正 AI 回复</div>
        </div>
      </main>
    `;

    const tavernBridge = {
      getChatMessages: jest.fn((messageId: number, options?: { role?: string; hide_state?: string }) => (
        options?.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
          ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
          : []
      )),
    };

    expect(isRootEligible(document.querySelector('#body-1')!, 'tavern-assistant-message', tavernBridge)).toBe(false);
    expect(isRootEligible(document.querySelector('#body-2')!, 'tavern-assistant-message', tavernBridge)).toBe(true);
  });

  it('falls back to DOM flags when Tavern metadata is missing', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
        <div id="user" class="mes" mesid="1" is_user="true" is_system="false">
          <div class="mes_text">用户提到林雪</div>
        </div>
        <div id="system" class="mes" mesid="3" is_user="false" is_system="true">
          <div class="mes_text">系统提到林雪</div>
        </div>
      </main>
    `;

    expect(isRootEligible(document.querySelector('#assistant .mes_text')!, 'tavern-assistant-message')).toBe(true);
    expect(isRootEligible(document.querySelector('#user .mes_text')!, 'tavern-assistant-message')).toBe(false);
    expect(isRootEligible(document.querySelector('#system .mes_text')!, 'tavern-assistant-message')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the eligibility test to verify it fails**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-eligibility.test.ts
```

Expected: FAIL with a module resolution error for `./scan-eligibility`.

- [ ] **Step 3: Create the eligibility module**

Create `src/widget/scan-eligibility.ts`:

```ts
import type { TavernBridge } from './daoyuan-term-widget';
import type { ScanRootEligibility } from './scan-rules';

export function isRootEligible(
  element: Element,
  eligibility: ScanRootEligibility,
  tavernBridge?: TavernBridge,
): boolean {
  if (eligibility === 'any') {
    return true;
  }

  const messageElement = findTavernMessageElement(element);
  if (!messageElement) {
    return false;
  }

  const metadataEligibility = getMetadataMessageEligibility(messageElement, tavernBridge);
  if (metadataEligibility !== undefined) {
    return metadataEligibility;
  }

  return isDomEligibleTavernMessage(messageElement);
}

export function findTavernMessageElement(element: Element): Element | undefined {
  return element.closest('.mes') ?? undefined;
}

export function messageIdForElement(element: Element): number | undefined {
  const rawValue = element.getAttribute('mesid')
    ?? element.getAttribute('data-message-id')
    ?? element.getAttribute('data-mesid');
  if (!rawValue) {
    return undefined;
  }

  const messageId = Number.parseInt(rawValue, 10);
  return Number.isFinite(messageId) ? messageId : undefined;
}

export function getMetadataMessageEligibility(
  messageElement: Element,
  tavernBridge: TavernBridge | undefined,
): boolean | undefined {
  const messageId = messageIdForElement(messageElement);
  if (messageId === undefined || typeof tavernBridge?.getChatMessages !== 'function') {
    return undefined;
  }

  const strictMessages = getTavernBridgeMessages(tavernBridge, messageId, {
    role: 'assistant',
    hide_state: 'unhidden',
  });
  const strictEligibility = getBridgeMessagesEligibility(strictMessages);
  if (strictEligibility !== undefined) {
    return strictEligibility;
  }

  const broadMessages = getTavernBridgeMessages(tavernBridge, messageId, { role: 'all' });
  const broadEligibility = getBridgeMessagesEligibility(broadMessages);
  if (broadEligibility !== undefined) {
    return broadEligibility;
  }

  const unfilteredMessages = getTavernBridgeMessages(tavernBridge, messageId);
  const unfilteredEligibility = getBridgeMessagesEligibility(unfilteredMessages);
  if (unfilteredEligibility !== undefined) {
    return unfilteredEligibility;
  }

  return Array.isArray(strictMessages) || Array.isArray(broadMessages) || Array.isArray(unfilteredMessages)
    ? false
    : undefined;
}

export function isDomEligibleTavernMessage(messageElement: Element): boolean {
  return !hasTruthyAttribute(messageElement, 'is_user')
    && !hasTruthyAttribute(messageElement, 'data-is-user')
    && !hasTruthyAttribute(messageElement, 'is_system')
    && !hasTruthyAttribute(messageElement, 'data-is-system')
    && !messageElement.hasAttribute('hidden')
    && messageElement.getAttribute('aria-hidden') !== 'true'
    && !messageElement.classList.contains('displayNone');
}

function getTavernBridgeMessages(
  tavernBridge: TavernBridge,
  messageId: number,
  options?: { role?: 'assistant' | 'all' | string; hide_state?: 'unhidden' | string },
): unknown[] | undefined {
  try {
    const messages = tavernBridge.getChatMessages?.(messageId, options);
    return Array.isArray(messages) ? messages : undefined;
  } catch {
    return undefined;
  }
}

function getBridgeMessagesEligibility(messages: unknown[] | undefined): boolean | undefined {
  if (!messages || messages.length === 0) {
    return undefined;
  }

  return messages.some((message) => {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return false;
    }
    const record = message as { role?: unknown; is_hidden?: unknown };
    return record.role === 'assistant' && record.is_hidden !== true;
  });
}

function hasTruthyAttribute(element: Element, attribute: string): boolean {
  const value = element.getAttribute(attribute);
  return value === '' || value?.toLowerCase() === 'true' || value === '1';
}
```

- [ ] **Step 4: Run the eligibility test**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-eligibility.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/widget/scan-eligibility.ts src/widget/scan-eligibility.test.ts
git commit -m "refactor(widget): extract scan eligibility"
```

---

### Task 4: Extract Root Resolution And Mutation Mapping

**Files:**
- Create: `src/widget/scan-root-resolver.ts`
- Test: `src/widget/scan-root-resolver.test.ts`

- [ ] **Step 1: Write the failing root-resolver tests**

Create `src/widget/scan-root-resolver.test.ts`:

```ts
import { describe, expect, it } from '@jest/globals';
import { DEFAULT_AUTO_INSTALL_SCAN_RULES, compileScanRules } from './scan-rules';
import {
  collectAffectedScanRootsForMutations,
  collectScanRoots,
  findTavernMessageBodyById,
  type ScanResolutionContext,
} from './scan-root-resolver';

function context(): ScanResolutionContext {
  return {
    root: document.body,
    scanRules: compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES),
  };
}

describe('scan root resolver', () => {
  it('collects assistant message bodies and npc-name roots from the default rules', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
        <div id="user" class="mes" mesid="1" is_user="true" is_system="false">
          <div class="mes_text">用户提到林雪</div>
        </div>
      </main>
      <span class="npc-name">林雪</span>
    `;

    const roots = collectScanRoots(context());
    const selectors = roots.map((element) => {
      if (element.classList.contains('mes_text')) return '#assistant .mes_text';
      if (element.classList.contains('npc-name')) return 'span.npc-name';
      return element.tagName.toLowerCase();
    });

    expect(selectors).toEqual(expect.arrayContaining(['#assistant .mes_text', 'span.npc-name']));
    expect(selectors).not.toContain('#user .mes_text');
  });

  it('maps added nodes back to the affected configured scan roots only', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div id="changed" class="mes_text">没有术语</div>
        </div>
      </main>
      <div id="npc-wrapper"><span id="npc" class="npc-name">林雪</span></div>
    `;

    const addedText = document.createTextNode('，林雪再现');
    document.querySelector('#changed')!.append(addedText);
    document.querySelector('#npc-wrapper')!.append(document.createElement('div')).className = 'unrelated';

    const mutationRecords = [
      {
        type: 'childList',
        target: document.querySelector('#changed')!,
        addedNodes: [addedText],
        removedNodes: [],
      },
    ] as unknown as MutationRecord[];

    const roots = collectAffectedScanRootsForMutations(context(), mutationRecords);
    expect(Array.from(roots)).toEqual([document.querySelector('#changed')!]);
  });

  it('prefers Tavern bridge displayed-message lookup before DOM fallback by message id', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-2" class="mes" mesid="2" is_user="false" is_system="false">
          <div id="body-2" class="mes_text">林雪出现</div>
        </div>
      </main>
    `;

    const resolverContext: ScanResolutionContext = {
      ...context(),
      tavernBridge: {
        retrieveDisplayedMessage: (messageId: number) => ({
          length: 1,
          get: () => document.querySelector(messageId === 2 ? '#body-2' : '#missing'),
        }),
      },
    };

    expect(findTavernMessageBodyById(resolverContext, 2)).toBe(document.querySelector('#body-2'));
  });
});
```

- [ ] **Step 2: Run the root-resolver test to verify it fails**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-root-resolver.test.ts
```

Expected: FAIL with a module resolution error for `./scan-root-resolver`.

- [ ] **Step 3: Create the root-resolver module**

Create `src/widget/scan-root-resolver.ts`:

```ts
import type { TavernBridge } from './daoyuan-term-widget';
import type { CompiledScanRules } from './scan-rules';
import { isRootEligible, messageIdForElement } from './scan-eligibility';

export type ScanResolutionContext = {
  root: Document | DocumentFragment | Element;
  scanRules: CompiledScanRules;
  tavernBridge?: TavernBridge;
};

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';

export function collectScanRoots(context: ScanResolutionContext): Element[] {
  return context.scanRules.queryRoots(context.root)
    .filter(({ element, rule }) => isRootEligible(element, rule.eligibility, context.tavernBridge))
    .map(({ element }) => element);
}

export function findScanRootForElement(
  context: ScanResolutionContext,
  element: Element,
): Element | undefined {
  const matched = context.scanRules.findClosestRoot(element, context.root);
  if (!matched) {
    return undefined;
  }
  return isRootEligible(matched.element, matched.rule.eligibility, context.tavernBridge)
    ? matched.element
    : undefined;
}

export function collectAffectedScanRootsForMutations(
  context: ScanResolutionContext,
  mutationRecords: MutationRecord[],
): Set<Element> {
  const roots = new Set<Element>();

  for (const mutationRecord of mutationRecords) {
    if (isWidgetOwnedMutationRecord(mutationRecord)) {
      continue;
    }

    addAffectedScanRoot(roots, context, mutationRecord.target);
    mutationRecord.addedNodes.forEach((node) => {
      addAffectedScanRoot(roots, context, node);
      addDescendantScanRoots(roots, context, node);
    });
  }

  roots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE));
  return roots;
}

export function findTavernMessageBodyById(
  context: ScanResolutionContext,
  messageId: number,
): Element | undefined {
  const fromBridge = normalizeDisplayedMessage(context.tavernBridge?.retrieveDisplayedMessage?.(messageId));
  if (fromBridge && contains(context.root, fromBridge)) {
    const resolved = findScanRootForElement(context, fromBridge);
    return resolved ?? undefined;
  }

  const fallback = findTavernMessageBodyByDomId(context.root, messageId);
  return fallback ? findScanRootForElement(context, fallback) : undefined;
}

function addAffectedScanRoot(roots: Set<Element>, context: ScanResolutionContext, node: Node): void {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element || !contains(context.root, element)) {
    return;
  }

  const scanRoot = findScanRootForElement(context, element);
  if (scanRoot) {
    roots.add(scanRoot);
  }
}

function addDescendantScanRoots(roots: Set<Element>, context: ScanResolutionContext, node: Node): void {
  if (!(node instanceof Element)) {
    return;
  }

  for (const { element } of context.scanRules.queryRoots(node)) {
    if (contains(context.root, element) && findScanRootForElement(context, element)) {
      roots.add(element);
    }
  }
}

function isWidgetOwnedMutationRecord(mutationRecord: MutationRecord): boolean {
  if (mutationRecord.type !== 'childList') {
    return false;
  }

  const changedNodes = [
    ...Array.from(mutationRecord.addedNodes),
    ...Array.from(mutationRecord.removedNodes),
  ];
  return changedNodes.length > 0 && changedNodes.every((node) => (
    node instanceof Element
      && (
        node.tagName.toLowerCase() === 'dao-term-popover'
        || node.tagName.toLowerCase() === 'dao-modal-frame'
        || node.hasAttribute('data-dao-widget-id')
      )
  ));
}

function findTavernMessageBodyByDomId(
  root: Document | DocumentFragment | Element,
  messageId: number,
): Element | undefined {
  const candidates = root instanceof Element && root.matches('.mes')
    ? [root]
    : Array.from(root.querySelectorAll('.mes'));
  const message = candidates.find((element) => messageIdForElement(element) === messageId);
  return message?.querySelector('.mes_text') ?? undefined;
}

function normalizeDisplayedMessage(value: unknown): Element | undefined {
  if (value instanceof Element) {
    return value;
  }
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const maybeGet = (value as { get?: unknown }).get;
  if (typeof maybeGet === 'function') {
    const element = maybeGet.call(value, 0);
    return element instanceof Element ? element : undefined;
  }

  const first = (value as { 0?: unknown })[0];
  return first instanceof Element ? first : undefined;
}

function contains(boundary: Document | DocumentFragment | Element, element: Element): boolean {
  if (boundary instanceof Document) {
    return boundary.documentElement.contains(element);
  }
  if (boundary instanceof Element) {
    return boundary === element || boundary.contains(element);
  }
  return boundary.contains(element);
}
```

- [ ] **Step 4: Run the root-resolver test**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-root-resolver.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/widget/scan-root-resolver.ts src/widget/scan-root-resolver.test.ts
git commit -m "refactor(widget): extract root resolution"
```

---

### Task 5: Migrate The Runtime API To `scanRules`

**Files:**
- Modify: `src/widget/daoyuan-term-widget.ts`
- Modify: `src/widget/daoyuan-term-widget.test.ts`

- [ ] **Step 1: Rewrite the runtime tests around the new API**

Update the helpers near the top of `src/widget/daoyuan-term-widget.test.ts`:

```ts
import { DEFAULT_AUTO_INSTALL_SCAN_RULES, type ScanRules } from './scan-rules';

function scanRulesFor(
  selector: string,
  eligibility: 'any' | 'tavern-assistant-message' = 'any',
): ScanRules {
  return {
    roots: [
      {
        match: { type: 'selector', value: selector },
        eligibility,
      },
    ],
    skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
  };
}
```

Update the explicit install tests so each `install()` call passes `scanRules` instead of `messageSelector` and `target`. Use these exact replacements in the named tests:

```ts
await window.DaoYuanTermWidget.install({
  root: document.body,
  version: 'v52',
  origin: 'https://daoyuan.mayuworld.com',
  scanRules: scanRulesFor('.mes_text'),
});
```

```ts
await window.DaoYuanTermWidget.install({
  root: document.body,
  version: 'v52',
  origin: 'https://daoyuan.mayuworld.com',
  scanRules: scanRulesFor('.mes_text', 'tavern-assistant-message'),
  tavernBridge,
} as never);
```

Rewrite the current default auto-install test to include a real NPC-name root:

```ts
it('auto-installs from latest.json, highlights Tavern assistant bodies, and includes npc-name by default', async () => {
  document.body.innerHTML = `
    <main id="chat">
      <div id="user" class="mes" mesid="1" is_user="true" is_system="false">
        <div class="mes_text">用户提到林雪</div>
      </div>
      <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
        <div class="mes_text">林雪出现</div>
      </div>
      <div id="system" class="mes" mesid="3" is_user="false" is_system="true">
        <div class="mes_text">系统提到林雪</div>
      </div>
    </main>
    <span class="npc-name">林雪</span>
  `;

  const instance = await widgetApi().autoInstall({
    root: document.body,
    origin: 'http://127.0.0.1:3000',
  });

  expect(instance?.id).toMatch(/^dao-widget-/);
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:3000/scripts/prod/latest/term-index/latest.json');
  expect(document.querySelector('#assistant dao-term')?.textContent).toBe('林雪');
  expect(document.querySelector('.npc-name dao-term')?.textContent).toBe('林雪');
  expect(document.querySelector('#user dao-term')).toBeNull();
  expect(document.querySelector('#system dao-term')).toBeNull();
});
```

Rewrite the invalid-selector rollback test:

```ts
await expect(window.DaoYuanTermWidget.install({
  root: document.body,
  version: 'v52',
  origin: 'https://daoyuan.mayuworld.com',
  scanRules: {
    roots: [
      {
        match: { type: 'selector', value: '[' },
        eligibility: 'any',
      },
    ],
    skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
  },
})).rejects.toThrow('Invalid scan rule selector');
```

- [ ] **Step 2: Run the runtime test file to verify it fails**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget.test.ts
```

Expected: FAIL because `install()` and `autoInstall()` still depend on `messageSelector` and `target`.

- [ ] **Step 3: Migrate the runtime implementation**

Update the runtime type imports and public API near the top of `src/widget/daoyuan-term-widget.ts`:

```ts
import { scanElementForTerms } from './dom-scanner';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  compileScanRules,
  type ScanRules,
} from './scan-rules';
import {
  collectAffectedScanRootsForMutations,
  collectScanRoots,
  findTavernMessageBodyById,
  type ScanResolutionContext,
} from './scan-root-resolver';
import { createTermMatcher, type TermMatcher } from './term-matcher';
```

```ts
export type InstallOptions = {
  root?: Document | DocumentFragment | Element;
  version?: string;
  indexUrl?: string;
  origin?: string;
  maxMatchesPerRoot?: number;
  debug?: boolean;
  tavernBridge?: TavernBridge;
  scanRules: ScanRules;
};

export type AutoInstallOptions = Omit<InstallOptions, 'scanRules'> & {
  scanRules?: ScanRules;
};

type DaoYuanTermWidgetApi = {
  install(options: InstallOptions): Promise<WidgetInstance>;
  autoInstall(options?: AutoInstallOptions): Promise<WidgetInstance | undefined>;
  uninstall(instanceId?: string): void;
};
```

Update `install()` and `autoInstall()`:

```ts
export async function install(options: InstallOptions): Promise<WidgetInstance> {
  if (!supportsWidgetRuntime()) {
    throw new Error('DaoYuanTermWidget is not supported in this browser.');
  }
  if (!options?.scanRules) {
    throw new Error('DaoYuanTermWidget.install requires scanRules.');
  }

  defineElements();

  const version = options.version ?? DEFAULT_VERSION;
  const hasExplicitOrigin = Boolean(options.origin);
  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const indexVersion = version === AUTO_INSTALL_VERSION ? AUTO_INSTALL_VERSION : version;
  const indexUrl = options.indexUrl ?? defaultTermIndexUrl(indexVersion, origin, hasExplicitOrigin);
  const root = normalizeRoot(options.root);
  const compiledScanRules = compileScanRules(options.scanRules);
  const scanContext: ScanResolutionContext = {
    root,
    scanRules: compiledScanRules,
    tavernBridge: options.tavernBridge ?? resolveTavernBridge(),
  };
  let index: TermIndex;

  try {
    index = await loadTermIndex(indexUrl);
  } catch (error) {
    if (options.debug) {
      console.warn('DaoYuanTermWidget failed to load term index.', error);
    }
    throw error;
  }

  const id = `dao-widget-${state.nextInstanceId += 1}`;
  const appOrigin = normalizeOrigin(index.appOrigin ?? index.canonicalOrigin);
  const allowedOrigins = allowedRecordOrigins(origin, index.canonicalOrigin, appOrigin, index.assetOrigin);
  const registryKeys = registerRecords(
    id,
    index.records,
    allowedOrigins,
    origin,
    index.canonicalOrigin,
    appOrigin,
  );
  const matcher = createTermMatcher(index);
  let scanScheduled = false;
  const pendingScanRoots = new Set<Element>();
  const instanceRef: { current?: InternalWidgetInstance } = {};
  const observerOptions: MutationObserverInit = {
    childList: true,
    characterData: true,
    subtree: true,
  };

  const refresh = (): void => {
    const currentInstance = instanceRef.current;
    if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
      return;
    }

    runScan(currentInstance);
  };

  const runScan = (currentInstance: InternalWidgetInstance, scanRoots?: Iterable<Element>): void => {
    observer.disconnect();
    try {
      const roots = scanRoots ?? collectScanRoots(scanContext);
      for (const element of roots) {
        scanElementForTerms(element, matcher, {
          scanRules: compiledScanRules,
          maxMatchesPerRoot: options.maxMatchesPerRoot,
        });
        stampTermElements(element, id);
      }
    } finally {
      observer.takeRecords();
      if (!currentInstance.disposed && instances.has(id)) {
        observer.observe(root, observerOptions);
      }
    }
  };

  const scheduleRefresh = (scanRoots: Iterable<Element>): void => {
    for (const scanRoot of scanRoots) {
      pendingScanRoots.add(scanRoot);
    }
    if (pendingScanRoots.size === 0 || scanScheduled) {
      return;
    }
    scanScheduled = true;
    queueMicrotask(() => {
      scanScheduled = false;
      const currentInstance = instanceRef.current;
      if (currentInstance && !currentInstance.disposed && instances.has(id)) {
        const roots = Array.from(pendingScanRoots);
        pendingScanRoots.clear();
        runScan(currentInstance, roots);
      } else {
        pendingScanRoots.clear();
      }
    });
  };

  const observer = new MutationObserver((mutationRecords) => {
    const affectedRoots = collectAffectedScanRootsForMutations(scanContext, mutationRecords);
    if (affectedRoots.size > 0) {
      scheduleRefresh(affectedRoots);
    }
  });

  const instance: InternalWidgetInstance = {
    id,
    observer,
    registryKeys,
    eventStops: [],
    root,
    disposed: false,
    refresh,
    uninstall() {
      uninstall(id);
    },
  };
  instanceRef.current = instance;

  try {
    observer.observe(root, observerOptions);
    instances.set(id, instance);
    instance.eventStops.push(...subscribeTavernEvents(scanContext, {
      scanMessageById(messageId) {
        const currentInstance = instanceRef.current;
        if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
          return;
        }
        const messageRoot = findTavernMessageBodyById(scanContext, messageId);
        if (messageRoot) {
          messageRoot.removeAttribute(PROCESSED_ATTRIBUTE);
          runScan(currentInstance, [messageRoot]);
        }
      },
      refreshVisibleMessages() {
        refresh();
      },
      scanLatestMessage() {
        const currentInstance = instanceRef.current;
        if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
          return;
        }
        const latestRoot = collectScanRoots(scanContext).at(-1);
        if (latestRoot) {
          latestRoot.removeAttribute(PROCESSED_ATTRIBUTE);
          runScan(currentInstance, [latestRoot]);
        }
      },
    }));
    refresh();
  } catch (error) {
    rollbackInstall(instance);
    throw error;
  }

  return {
    id,
    refresh,
    uninstall: instance.uninstall,
  };
}

export async function autoInstall(options: AutoInstallOptions = {}): Promise<WidgetInstance | undefined> {
  if (!supportsWidgetRuntime()) {
    return undefined;
  }

  const existingDefault = state.defaultInstanceId ? instances.get(state.defaultInstanceId) : undefined;
  if (existingDefault && !existingDefault.disposed) {
    existingDefault.refresh();
    return existingDefault;
  }

  if (state.defaultInstallPromise) {
    return state.defaultInstallPromise;
  }

  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const hasExplicitOrigin = Boolean(options.origin);
  const root = normalizeRoot(options.root);
  const scanRules = options.scanRules ?? DEFAULT_AUTO_INSTALL_SCAN_RULES;
  if (!options.scanRules && !hasTavernChatSurface(root)) {
    return undefined;
  }

  state.defaultInstallPromise = install({
    ...options,
    root,
    origin,
    scanRules,
    version: options.version ?? AUTO_INSTALL_VERSION,
    indexUrl: options.indexUrl ?? defaultTermIndexUrl(AUTO_INSTALL_VERSION, origin, hasExplicitOrigin),
    tavernBridge: options.tavernBridge ?? resolveTavernBridge(),
  }).then((instance) => {
    state.defaultInstanceId = instance.id;
    state.defaultInstallPromise = undefined;
    return instance;
  }).catch((error: unknown) => {
    state.defaultInstallPromise = undefined;
    if (options.debug) {
      console.warn('DaoYuanTermWidget auto-install failed.', error);
    }
    return undefined;
  });

  return state.defaultInstallPromise;
}
```

Delete the old runtime-only selector helpers from `src/widget/daoyuan-term-widget.ts` after the new imports are wired in:

```ts
type ScanContext = {
  root: Document | DocumentFragment | Element;
  selector: string | undefined;
  target: 'selector' | 'tavern-assistant-messages';
  tavernBridge?: TavernBridge;
};

const DEFAULT_TAVERN_MESSAGE_SELECTOR = '#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text';

function validateSelector(...) { ... }
function scanRoot(...) { ... }
function scanElements(...) { ... }
function collectScanRoots(...) { ... }
function collectAffectedScanRootsForMutations(...) { ... }
function addAffectedScanRoot(...) { ... }
function addDescendantScanRoots(...) { ... }
function findScanRootForElement(...) { ... }
function isEligibleScanRoot(...) { ... }
function findTavernMessageElement(...) { ... }
function getMetadataMessageEligibility(...) { ... }
function getTavernBridgeMessages(...) { ... }
function getBridgeMessagesEligibility(...) { ... }
function isDomEligibleTavernMessage(...) { ... }
function hasTruthyAttribute(...) { ... }
function messageIdForElement(...) { ... }
function findTavernMessageBodyById(...) { ... }
function findTavernMessageBodyByDomId(...) { ... }
function normalizeDisplayedMessage(...) { ... }
```

- [ ] **Step 4: Run the runtime tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/scan-rules.test.ts src/widget/dom-scanner.test.ts src/widget/scan-eligibility.test.ts src/widget/scan-root-resolver.test.ts src/widget/daoyuan-term-widget.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add \
  src/widget/scan-rules.ts \
  src/widget/scan-rules.test.ts \
  src/widget/scan-eligibility.ts \
  src/widget/scan-eligibility.test.ts \
  src/widget/scan-root-resolver.ts \
  src/widget/scan-root-resolver.test.ts \
  src/widget/dom-scanner.ts \
  src/widget/dom-scanner.test.ts \
  src/widget/daoyuan-term-widget.ts \
  src/widget/daoyuan-term-widget.test.ts
git commit -m "refactor(widget): unify scan rules api"
```

---

### Task 6: Update Fixture, Public Docs, And End-To-End Verification

**Files:**
- Modify: `public/scripts/fixture.html`
- Modify: `src/app/widget-fixture.test.ts`
- Modify: `e2e/tavern-term-widget.spec.ts`
- Modify: `docs/tavern-term-widget.md`

- [ ] **Step 1: Add failing fixture and e2e expectations for npc-name**

Append this test to `src/app/widget-fixture.test.ts`:

```ts
it('includes a reusable npc-name host target for default auto-install coverage', () => {
  const document = fixtureDocument();
  const npcName = document.querySelector<HTMLElement>('span.npc-name');

  expect(npcName).not.toBeNull();
  expect(npcName?.textContent).toContain('林雪');
});
```

Update the first Playwright scenario in `e2e/tavern-term-widget.spec.ts`:

```ts
  await expect(page.locator('span.npc-name dao-term')).toHaveText('林雪');
```

Run:

```bash
pnpm test --runInBand --runTestsByPath src/app/widget-fixture.test.ts
pnpm exec playwright test e2e/tavern-term-widget.spec.ts
```

Expected: the fixture Jest test FAILS because `span.npc-name` is missing; the Playwright test FAILS on the same missing selector.

- [ ] **Step 2: Add the fixture npc-name target**

Insert this block in `public/scripts/fixture.html` just after the `#chat` surface and before the iframe buttons section:

```html
      <section class="c-fixture__panel" aria-labelledby="fixture-host-title">
        <h2 id="fixture-host-title" class="c-fixture__panel-title">Host-page targets</h2>
        <div class="c-fixture__group">
          <h3 class="c-fixture__group-title">Default auto-install non-chat target</h3>
          <p class="c-fixture__note">This host element should be highlighted by the default scan rules without Tavern assistant filtering.</p>
          <span class="npc-name">林雪</span>
        </div>
      </section>
```

- [ ] **Step 3: Update the public widget docs for the new API**

Replace the `## Options` section in `docs/tavern-term-widget.md` with this exact Markdown:

````md
## Options

- `root`: DOM root to observe. Defaults to `document.body`.
- `version`: Daoyuan data version. Defaults to `v52` for explicit installs and `latest` for auto-install.
- `scanRules`: required for `install()`. Defines scan roots and skip rules.
- `indexUrl`: custom term-index URL. When omitted, the runtime resolves it relative to the loader package.
- `origin`: optional script asset origin override used to derive the default `indexUrl`. Defaults to the loader script URL origin.
- `maxMatchesPerRoot`: maximum replacements per scanned message root.
- `debug`: enables concise console warnings.

`autoInstall()` is called by the public loader. If `scanRules` is omitted there, the runtime uses its built-in defaults:

- Tavern assistant message roots under `#chat > .mes .mes_text`
- `span.npc-name` host elements
- skip rules for interactive, hidden, editable, ignored, and `dao-*` widget-owned DOM

`install()` remains available for advanced overrides and resolves to an instance with `uninstall()` for repeated injection or hot reload cleanup.
```

Add this explicit install example below the options section:

```md
## Explicit Install Example

```js
const scanRules = {
  roots: [
    {
      match: { type: 'selector', value: '.mes_text' },
      eligibility: 'any',
    },
    {
      match: { type: 'selector', value: 'span.npc-name' },
      eligibility: 'any',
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

await window.DaoYuanTermWidget.install({
  root: document.body,
  origin: 'http://127.0.0.1:3000',
  version: 'v52',
  scanRules,
});
```
````

- [ ] **Step 4: Run focused verification and rebuild script assets**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/app/widget-fixture.test.ts
pnpm exec playwright test e2e/tavern-term-widget.spec.ts
pnpm build:script
```

Expected:

- `src/app/widget-fixture.test.ts` PASS
- `e2e/tavern-term-widget.spec.ts` PASS
- `pnpm build:script` exits successfully and regenerates any changed widget assets under `public/scripts`

- [ ] **Step 5: Run full verification and commit**

Run:

```bash
pnpm test --runInBand --runTestsByPath \
  src/widget/scan-rules.test.ts \
  src/widget/dom-scanner.test.ts \
  src/widget/scan-eligibility.test.ts \
  src/widget/scan-root-resolver.test.ts \
  src/widget/daoyuan-term-widget.test.ts \
  src/app/widget-fixture.test.ts
pnpm exec playwright test e2e/tavern-term-widget.spec.ts
pnpm exec tsc -b --pretty false
pnpm lint
pnpm build:script
pnpm build
```

Expected: every command exits `0`.

Commit:

```bash
git add \
  src/widget/scan-rules.ts \
  src/widget/scan-rules.test.ts \
  src/widget/scan-eligibility.ts \
  src/widget/scan-eligibility.test.ts \
  src/widget/scan-root-resolver.ts \
  src/widget/scan-root-resolver.test.ts \
  src/widget/dom-scanner.ts \
  src/widget/dom-scanner.test.ts \
  src/widget/daoyuan-term-widget.ts \
  src/widget/daoyuan-term-widget.test.ts \
  src/app/widget-fixture.test.ts \
  public/scripts/fixture.html \
  e2e/tavern-term-widget.spec.ts \
  docs/tavern-term-widget.md \
  public/scripts/prod/latest \
  public/scripts/preview/latest
git commit -m "refactor(widget): unify scan rules runtime"
```
