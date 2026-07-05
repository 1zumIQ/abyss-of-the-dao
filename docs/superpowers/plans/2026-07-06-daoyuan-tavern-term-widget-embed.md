# Daoyuan Tavern Term Widget Embed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Tavern-injectable native Web Component widget that highlights Daoyuan terms, shows a native popover, and opens the real Daoyuan modal in an iframe-backed embed route.

**Architecture:** Generated Daoyuan data produces public widget assets under `/widgets`: versioned term-index JSON and a bundled browser script. The browser script is framework-free and owns Tavern DOM scanning, term controls, popovers, and the iframe overlay. Full modal behavior stays in Daoyuan App Router embed pages that reuse the existing React modal shells with an embed navigation adapter and a `postMessage` bridge.

**Tech Stack:** Next.js App Router 16, React 19, TypeScript, Jest/jsdom, Playwright, esbuild, native Custom Elements, Shadow DOM, `postMessage`, existing Daoyuan generated datasets.

---

## Source Spec

Implement against `docs/superpowers/specs/2026-07-05-daoyuan-tavern-term-widget-embed-design.md`.

Before coding, read these local Next docs because this repo's `AGENTS.md` requires local docs before Next.js work:

```bash
sed -n '1,180p' node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/dynamic-routes.md
sed -n '1,190p' node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md
sed -n '1,220p' node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md
sed -n '1,180p' node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md
```

## Execution Preflight

The current checkout may contain unrelated offline work. At execution time, first isolate the work with `superpowers:using-git-worktrees` or confirm the worktree is clean. Do not stage or revert unrelated offline files.

Use these recurring verification commands:

```bash
pnpm test --runInBand --runTestsByPath <test files>
pnpm exec tsc -b --pretty false
pnpm lint
pnpm build
```

Use quoted paths for App Router files with `[]` or `()` in zsh commands.

## File Structure

- Create `src/widget/term-index.ts`: pure term-index schema and builder. Accepts loaded character/lore data and emits public records.
- Create `src/widget/term-matcher.ts`: pure longest-match term matcher. No DOM, no fetch, no browser globals.
- Create `src/widget/dom-scanner.ts`: DOM text-node scanning and replacement with `<dao-term>` elements.
- Create `src/widget/embed-messages.ts`: shared `postMessage` schema, constructors, and validators.
- Create `src/widget/daoyuan-term-widget.ts`: browser-only Web Components, install/uninstall API, popover, and iframe overlay.
- Create `scripts/build-widget-assets.ts`: builds public term indexes and bundles the widget ESM script with esbuild.
- Modify `package.json`: add `build:widget` and include it in `build` after `build:data`.
- Modify `next.config.mjs`: add CORS/cache headers for `/widgets/*`.
- Create `src/navigation/embedModalRoutes.ts`: maps canonical character/lore paths to `/embed/...` paths.
- Modify `src/components/useModalRouteSession.ts`: add an optional navigation adapter for embed mode.
- Modify `src/components/CharacterModalShell.tsx` and `src/components/LoreModalShell.tsx`: accept an optional embed navigation adapter.
- Create `src/components/EmbedModalBridge.tsx`: iframe-side client bridge for `ready`, `close`, `route-change`, and parent requests.
- Create `src/components/RuntimeChrome.tsx`: hides migration/offline chrome on `/embed/*`.
- Modify `src/app/layout.tsx`: render `RuntimeChrome` instead of direct runtime chrome.
- Create `src/app/embed/[version]/characters/[name]/page.tsx`: iframe-friendly character modal page.
- Create `src/app/embed/[version]/lore/[category]/[entry]/page.tsx`: iframe-friendly lore modal page.
- Create `e2e/fixtures/tavern-term-widget.html`: a local Tavern-like fixture page.
- Create `e2e/tavern-term-widget.spec.ts`: browser smoke coverage for highlighting, popover, iframe overlay, and close bridge.
- Create `docs/tavern-term-widget.md`: user-facing injection snippet.

---

### Task 1: Term Index Schema And Generator

**Files:**
- Create: `src/widget/term-index.ts`
- Test: `src/widget/term-index.test.ts`

- [ ] **Step 1: Write the failing term-index tests**

Create `src/widget/term-index.test.ts`:

```ts
import { buildTermIndex, type TermRecord } from './term-index';
import type { CharacterRecord } from '../domain/character';
import type { LoreRecord } from '../domain/lore';

const baseCharacter: CharacterRecord = {
  id: 1,
  name: '林雪',
  aliases: ['广寒宫圣女', '雪儿', ''],
  enabled: true,
  sourceComment: '',
  description: '广寒宫圣女，天资极高。',
  identity: '广寒宫圣女',
  position: '',
  appearance: '',
  personality: '',
  ability: '',
  deeds: '',
  affiliation: '广寒宫',
  gender: '女',
  world: '玄天界',
  realm: '金丹期',
  realmTier: '金丹期',
  rawText: '林雪，广寒宫圣女。',
  image: 'https://cdn.daoyuan.mayuworld.com/characters/images/linxue.webp',
  imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/thumbs/linxue.webp',
  imageThumbSize: { width: 240, height: 320 },
};

const baseLore: LoreRecord = {
  id: 10,
  category: '境界体系',
  title: '境界',
  keys: ['炼气期', '筑基期', ''],
  enabled: true,
  sourceComment: '',
  rawText: '境界体系用于描述修为层次。\n\n第二段不应进入短摘要。',
};

describe('buildTermIndex', () => {
  it('emits character terms, metadata, canonical href, and embed href', () => {
    const index = buildTermIndex({
      version: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      characters: [baseCharacter],
      loreEntries: [],
    });

    expect(index.schemaVersion).toBe(1);
    expect(index.sourceVersion).toBe('v52');
    expect(index.records).toContainEqual<TermRecord>({
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪', '广寒宫圣女', '雪儿'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/thumbs/linxue.webp',
      imageThumbSize: { width: 240, height: 320 },
      priority: 10,
    });
  });

  it('emits lore title and key terms with route-escaped URLs', () => {
    const index = buildTermIndex({
      version: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      characters: [],
      loreEntries: [baseLore],
    });

    expect(index.records).toContainEqual<TermRecord>({
      id: 'lore:境界体系:10',
      kind: 'lore',
      title: '境界',
      terms: ['境界', '炼气期', '筑基期'],
      summary: '境界体系 · 境界体系用于描述修为层次。',
      href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      category: '境界体系',
      priority: 20,
    });
  });
});
```

- [ ] **Step 2: Run the failing test**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/term-index.test.ts
```

Expected: FAIL with a module resolution error for `./term-index`.

- [ ] **Step 3: Create the term-index implementation**

Create `src/widget/term-index.ts`:

```ts
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import type { LoreRecord } from '../domain/lore';
import { characterPath } from '../domain/characterRoute';
import { loreEntryPath } from '../domain/loreRoute';
import { markdownPlainTextSummary } from '../domain/markdownSummary';

export type TermKind = 'character' | 'lore';

export type TermIndex = {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  generatedAt: string;
  canonicalOrigin: string;
  records: TermRecord[];
};

export type TermRecord = {
  id: string;
  kind: TermKind;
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

export type BuildTermIndexInput = {
  version: VersionKey;
  generatedAt: string;
  canonicalOrigin: string;
  characters: readonly CharacterRecord[];
  loreEntries: readonly LoreRecord[];
};

export function buildTermIndex(input: BuildTermIndexInput): TermIndex {
  const canonicalOrigin = normalizeOrigin(input.canonicalOrigin);
  const characterRecords = input.characters
    .filter((character) => character.enabled)
    .map((character) => buildCharacterTermRecord(input.version, canonicalOrigin, character));
  const loreRecords = input.loreEntries
    .filter((entry) => entry.enabled)
    .map((entry) => buildLoreTermRecord(input.version, canonicalOrigin, entry));

  return {
    schemaVersion: 1,
    sourceVersion: input.version,
    generatedAt: input.generatedAt,
    canonicalOrigin,
    records: [...characterRecords, ...loreRecords],
  };
}

function buildCharacterTermRecord(version: VersionKey, origin: string, character: CharacterRecord): TermRecord {
  const path = characterPath(version, character.name);
  const record: TermRecord = {
    id: `character:${character.name}`,
    kind: 'character',
    title: character.name,
    terms: uniqueTerms([character.name, ...character.aliases]),
    summary: character.identity?.trim()
      || character.position?.trim()
      || character.description?.trim()
      || character.affiliation?.trim()
      || character.realm?.trim()
      || '',
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `/embed${path}`),
    priority: 10,
  };

  if (character.imageThumb?.trim()) {
    record.imageThumb = character.imageThumb.trim();
  }
  if (character.imageThumbSize) {
    record.imageThumbSize = character.imageThumbSize;
  }
  return record;
}

function buildLoreTermRecord(version: VersionKey, origin: string, entry: LoreRecord): TermRecord {
  const path = loreEntryPath(version, entry);
  return {
    id: `lore:${entry.category}:${entry.id}`,
    kind: 'lore',
    title: entry.title,
    terms: uniqueTerms([entry.title, ...entry.keys]),
    summary: `${entry.category} · ${markdownPlainTextSummary(entry.rawText, 48)}`,
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `/embed${path}`),
    category: entry.category,
    priority: 20,
  };
}

function uniqueTerms(terms: readonly string[]): string[] {
  return Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean)));
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function absoluteUrl(origin: string, path: string): string {
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}
```

- [ ] **Step 4: Run the term-index test**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/term-index.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/widget/term-index.ts src/widget/term-index.test.ts
git commit -m "feat(widget): build term index records"
```

---

### Task 2: Widget Matcher And DOM Scanner

**Files:**
- Create: `src/widget/term-matcher.ts`
- Create: `src/widget/dom-scanner.ts`
- Test: `src/widget/term-matcher.test.ts`
- Test: `src/widget/dom-scanner.test.ts`

- [ ] **Step 1: Write matcher tests**

Create `src/widget/term-matcher.test.ts`:

```ts
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';

const index: TermIndex = {
  schemaVersion: 1,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪', '广寒宫圣女'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      priority: 10,
    },
    {
      id: 'lore:境界体系:10',
      kind: 'lore',
      title: '境界',
      terms: ['境界', '境界体系'],
      summary: '境界体系 · 修为层次。',
      href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      category: '境界体系',
      priority: 20,
    },
  ],
};

describe('createTermMatcher', () => {
  it('finds terms in Chinese text without word boundaries', () => {
    const matcher = createTermMatcher(index);
    expect(matcher.findMatches('林雪突破境界')).toEqual([
      expect.objectContaining({ start: 0, end: 2, text: '林雪', recordId: 'character:林雪' }),
      expect.objectContaining({ start: 4, end: 6, text: '境界', recordId: 'lore:境界体系:10' }),
    ]);
  });

  it('prefers the longest overlapping term', () => {
    const matcher = createTermMatcher(index);
    expect(matcher.findMatches('境界体系完整')).toEqual([
      expect.objectContaining({ start: 0, end: 4, text: '境界体系', recordId: 'lore:境界体系:10' }),
    ]);
  });

  it('limits replacements when maxMatches is provided', () => {
    const matcher = createTermMatcher(index);
    expect(matcher.findMatches('林雪林雪林雪', { maxMatches: 2 })).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Write DOM scanner tests**

Create `src/widget/dom-scanner.test.ts`:

```ts
import { scanElementForTerms } from './dom-scanner';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';

const index: TermIndex = {
  schemaVersion: 1,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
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

describe('scanElementForTerms', () => {
  it('wraps matched text nodes in dao-term elements', () => {
    document.body.innerHTML = '<div id="message">林雪说话</div>';
    const matcher = createTermMatcher(index);

    const result = scanElementForTerms(document.getElementById('message')!, matcher);

    expect(result.replacementCount).toBe(1);
    expect(document.body.innerHTML).toContain('<dao-term');
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(document.querySelector('dao-term')?.getAttribute('data-term-id')).toBe('character:林雪');
  });

  it('skips links, buttons, code, inputs, ignored regions, and generated nodes', () => {
    document.body.innerHTML = `
      <div id="message">
        <a href="/x">林雪</a>
        <button>林雪</button>
        <code>林雪</code>
        <input value="林雪">
        <span data-daoyuan-term-ignore>林雪</span>
        <dao-term data-term-id="character:林雪">林雪</dao-term>
        <span aria-hidden="true">林雪</span>
      </div>
    `;
    const matcher = createTermMatcher(index);

    const result = scanElementForTerms(document.getElementById('message')!, matcher);

    expect(result.replacementCount).toBe(0);
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('does not process a root twice', () => {
    document.body.innerHTML = '<div id="message">林雪</div>';
    const root = document.getElementById('message')!;
    const matcher = createTermMatcher(index);

    expect(scanElementForTerms(root, matcher).replacementCount).toBe(1);
    expect(scanElementForTerms(root, matcher).replacementCount).toBe(0);
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Run the failing matcher/scanner tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/term-matcher.test.ts src/widget/dom-scanner.test.ts
```

Expected: FAIL with module resolution errors for `./term-matcher` and `./dom-scanner`.

- [ ] **Step 4: Implement matcher**

Create `src/widget/term-matcher.ts`:

```ts
import type { TermIndex, TermRecord } from './term-index';

export type TermMatch = {
  start: number;
  end: number;
  text: string;
  recordId: string;
  record: TermRecord;
};

export type TermMatcher = {
  findMatches(text: string, options?: { maxMatches?: number }): TermMatch[];
  getRecord(recordId: string): TermRecord | undefined;
};

type Candidate = {
  term: string;
  record: TermRecord;
};

export function createTermMatcher(index: TermIndex): TermMatcher {
  const records = new Map(index.records.map((record) => [record.id, record]));
  const candidates = buildCandidates(index.records);
  const pattern = candidates.length
    ? new RegExp(candidates.map((candidate) => escapeRegExp(candidate.term)).join('|'), 'g')
    : null;
  const candidateByTerm = new Map(candidates.map((candidate) => [candidate.term, candidate]));

  return {
    findMatches(text, options) {
      if (!pattern || !text) return [];
      const maxMatches = options?.maxMatches ?? Number.POSITIVE_INFINITY;
      const matches: TermMatch[] = [];
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = pattern.exec(text)) !== null) {
        const matchedText = match[0];
        const candidate = candidateByTerm.get(matchedText);
        if (!candidate) continue;
        matches.push({
          start: match.index,
          end: match.index + matchedText.length,
          text: matchedText,
          recordId: candidate.record.id,
          record: candidate.record,
        });
        if (matches.length >= maxMatches) break;
      }

      return matches;
    },
    getRecord(recordId) {
      return records.get(recordId);
    },
  };
}

function buildCandidates(records: readonly TermRecord[]): Candidate[] {
  const byTerm = new Map<string, Candidate>();

  for (const record of records) {
    for (const rawTerm of record.terms) {
      const term = rawTerm.trim();
      if (!term) continue;
      const previous = byTerm.get(term);
      const candidate = { term, record };
      if (!previous || compareCandidate(candidate, previous) < 0) {
        byTerm.set(term, candidate);
      }
    }
  }

  return Array.from(byTerm.values()).sort((a, b) => (
    b.term.length - a.term.length || compareCandidate(a, b)
  ));
}

function compareCandidate(a: Candidate, b: Candidate): number {
  const priority = (a.record.priority ?? 100) - (b.record.priority ?? 100);
  if (priority !== 0) return priority;
  if (a.record.kind !== b.record.kind) return a.record.kind === 'character' ? -1 : 1;
  return a.record.id.localeCompare(b.record.id);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
```

- [ ] **Step 5: Implement DOM scanner**

Create `src/widget/dom-scanner.ts`:

```ts
import type { TermMatcher, TermMatch } from './term-matcher';

export type ScanResult = {
  replacementCount: number;
};

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const SKIP_SELECTOR = [
  'script',
  'style',
  'noscript',
  'textarea',
  'input',
  'select',
  'option',
  'pre',
  'code',
  'kbd',
  'samp',
  'a',
  'button',
  'dao-term',
  'dao-term-popover',
  'dao-modal-frame',
  '[data-daoyuan-term-ignore]',
  '[aria-hidden="true"]',
].join(',');

export function scanElementForTerms(root: Element, matcher: TermMatcher, options: { maxMatchesPerRoot?: number } = {}): ScanResult {
  if (root.getAttribute(PROCESSED_ATTRIBUTE) === 'true') return { replacementCount: 0 };
  root.setAttribute(PROCESSED_ATTRIBUTE, 'true');

  const textNodes = collectTextNodes(root);
  let replacementCount = 0;
  const maxMatchesPerRoot = options.maxMatchesPerRoot ?? 100;

  for (const node of textNodes) {
    if (replacementCount >= maxMatchesPerRoot) break;
    const matches = matcher.findMatches(node.nodeValue ?? '', {
      maxMatches: maxMatchesPerRoot - replacementCount,
    });
    if (matches.length === 0) continue;
    replaceTextNode(node, matches);
    replacementCount += matches.length;
  }

  return { replacementCount };
}

function collectTextNodes(root: Element): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue?.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || shouldSkipElement(parent)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

function shouldSkipElement(element: Element): boolean {
  return Boolean(element.closest(SKIP_SELECTOR));
}

function replaceTextNode(node: Text, matches: readonly TermMatch[]): void {
  const fragment = document.createDocumentFragment();
  const text = node.nodeValue ?? '';
  let cursor = 0;

  for (const match of matches) {
    if (match.start > cursor) {
      fragment.append(document.createTextNode(text.slice(cursor, match.start)));
    }
    const term = document.createElement('dao-term');
    term.setAttribute('data-term-id', match.recordId);
    term.textContent = text.slice(match.start, match.end);
    fragment.append(term);
    cursor = match.end;
  }

  if (cursor < text.length) {
    fragment.append(document.createTextNode(text.slice(cursor)));
  }
  node.replaceWith(fragment);
}
```

- [ ] **Step 6: Run matcher/scanner tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/term-matcher.test.ts src/widget/dom-scanner.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/widget/term-matcher.ts src/widget/term-matcher.test.ts src/widget/dom-scanner.ts src/widget/dom-scanner.test.ts
git commit -m "feat(widget): link terms in injected DOM"
```

---

### Task 3: Native Widget Components And Install API

**Files:**
- Create: `src/widget/daoyuan-term-widget.ts`
- Test: `src/widget/daoyuan-term-widget.test.ts`

- [ ] **Step 1: Write widget API tests**

Create `src/widget/daoyuan-term-widget.test.ts`:

```ts
import type { TermIndex } from './term-index';

const termIndex: TermIndex = {
  schemaVersion: 1,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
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

describe('DaoYuanTermWidget browser API', () => {
  beforeEach(async () => {
    jest.resetModules();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    global.fetch = jest.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
    await import('./daoyuan-term-widget');
  });

  afterEach(() => {
    delete (global as typeof globalThis & { fetch?: typeof fetch }).fetch;
    window.DaoYuanTermWidget?.uninstall();
  });

  it('installs, loads the index, and highlights configured message nodes', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    expect(instance.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledWith('https://daoyuan.mayuworld.com/widgets/term-index/v52.json');
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('opens a popover and then an iframe overlay from a term click', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    const frame = document.querySelector('dao-modal-frame')!;
    expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA');
  });
});
```

- [ ] **Step 2: Add widget global type declarations in the implementation file**

Create `src/widget/daoyuan-term-widget.ts` with this top section:

```ts
import { scanElementForTerms } from './dom-scanner';
import { createTermMatcher, type TermMatcher } from './term-matcher';
import type { TermIndex, TermRecord } from './term-index';

type InstallOptions = {
  root?: ParentNode;
  version?: string;
  messageSelector?: string;
  indexUrl?: string;
  origin?: string;
  maxMatchesPerRoot?: number;
  debug?: boolean;
};

type WidgetInstance = {
  id: string;
  uninstall: () => void;
  refresh: () => void;
};

declare global {
  interface Window {
    DaoYuanTermWidget: {
      install(options?: InstallOptions): Promise<WidgetInstance>;
      uninstall(instanceId?: string): void;
    };
  }
}
```

- [ ] **Step 3: Add record registry and custom elements**

Append this code to `src/widget/daoyuan-term-widget.ts`:

```ts
const DEFAULT_VERSION = 'v52';
const instances = new Map<string, WidgetInstance>();
const recordRegistry = new Map<string, TermRecord>();

class DaoTermElement extends HTMLElement {
  private button: HTMLButtonElement | null = null;

  connectedCallback() {
    if (!this.shadowRoot) {
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>
          :host { display: inline; }
          button {
            display: inline;
            border: 0.0625rem solid var(--dao-term-accent, rgba(228, 200, 120, 0.6));
            border-radius: var(--dao-term-radius, 0.375rem);
            background: var(--dao-term-bg, rgba(228, 200, 120, 0.16));
            color: var(--dao-term-fg, inherit);
            font: var(--dao-term-font, inherit);
            padding: 0.0625rem 0.25rem;
            cursor: pointer;
          }
          button:focus-visible {
            outline: 0.125rem solid var(--dao-term-accent, rgba(228, 200, 120, 0.85));
            outline-offset: 0.125rem;
          }
        </style>
        <button type="button" part="button"><slot></slot></button>
      `;
    }
    this.button = this.shadowRoot!.querySelector('button');
    this.button?.addEventListener('click', this.openPopover);
  }

  disconnectedCallback() {
    this.button?.removeEventListener('click', this.openPopover);
  }

  private openPopover = () => {
    const record = recordRegistry.get(this.getAttribute('data-term-id') ?? '');
    if (!record) return;
    document.querySelector('dao-term-popover')?.remove();
    const popover = document.createElement('dao-term-popover') as DaoTermPopoverElement;
    popover.record = record;
    popover.anchor = this;
    document.body.append(popover);
  };
}

class DaoTermPopoverElement extends HTMLElement {
  record!: TermRecord;
  anchor!: HTMLElement;

  connectedCallback() {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host {
          position: fixed;
          z-index: 2147483646;
          max-width: min(24rem, calc(100vw - 2rem));
          color: var(--dao-popover-fg, #f2ead8);
          font-family: var(--dao-term-font, system-ui, sans-serif);
        }
        .card {
          border: 0.0625rem solid rgba(228, 200, 120, 0.32);
          border-radius: 0.5rem;
          background: rgba(18, 22, 15, 0.98);
          box-shadow: 0 1rem 2.625rem rgba(0, 0, 0, 0.36);
          padding: 0.75rem;
        }
        .title { font-weight: 700; margin-bottom: 0.25rem; }
        .summary { color: rgba(242, 234, 216, 0.78); line-height: 1.5; }
        .actions { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.75rem; }
        a, button { color: #e4c878; }
        button {
          border: 0.0625rem solid rgba(228, 200, 120, 0.4);
          border-radius: 999rem;
          background: rgba(228, 200, 120, 0.14);
          padding: 0.375rem 0.625rem;
          cursor: pointer;
        }
      </style>
      <section class="card" role="dialog" aria-label="${escapeHtml(this.record.title)}">
        <div class="title">${escapeHtml(this.record.title)}</div>
        ${this.record.summary ? `<div class="summary">${escapeHtml(this.record.summary)}</div>` : ''}
        <div class="actions">
          <a href="${this.record.href}" target="_blank" rel="noreferrer">打开页面</a>
          <button type="button" data-open-embed aria-label="打开完整详情">↗</button>
        </div>
      </section>
    `;
    root.querySelector('[data-open-embed]')?.addEventListener('click', this.openEmbed);
    document.addEventListener('pointerdown', this.closeOnOutside, true);
    document.addEventListener('keydown', this.closeOnEscape);
    this.position();
  }

  disconnectedCallback() {
    document.removeEventListener('pointerdown', this.closeOnOutside, true);
    document.removeEventListener('keydown', this.closeOnEscape);
  }

  private openEmbed = () => {
    const frame = document.createElement('dao-modal-frame') as DaoModalFrameElement;
    frame.src = this.record.embedHref;
    document.body.append(frame);
    this.remove();
  };

  private closeOnOutside = (event: Event) => {
    if (event.target instanceof Node && (this.contains(event.target) || this.anchor.contains(event.target))) return;
    this.remove();
  };

  private closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') this.remove();
  };

  private position() {
    const rect = this.anchor.getBoundingClientRect();
    const top = Math.min(window.innerHeight - 16, rect.bottom + 8);
    const left = Math.min(window.innerWidth - 320, Math.max(16, rect.left));
    this.style.top = `${Math.max(16, top)}px`;
    this.style.left = `${Math.max(16, left)}px`;
  }
}

class DaoModalFrameElement extends HTMLElement {
  src = '';

  connectedCallback() {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { position: fixed; inset: 0; z-index: 2147483647; display: block; }
        .backdrop { position: fixed; inset: 0; background: rgba(5, 6, 4, 0.78); }
        .shell { position: fixed; inset: 0; display: grid; place-items: center; padding: max(1rem, env(safe-area-inset-top)) 1rem max(1rem, env(safe-area-inset-bottom)); }
        iframe { width: min(100%, 72rem); height: min(100dvh - 2rem, 46rem); border: 0; border-radius: 0.5rem; background: #0d100c; }
        button { position: fixed; top: 1rem; right: 1rem; z-index: 1; border: 0; border-radius: 999rem; padding: 0.5rem 0.75rem; background: rgba(242,234,216,0.12); color: #f2ead8; cursor: pointer; }
      </style>
      <div class="backdrop" part="backdrop"></div>
      <button type="button" aria-label="关闭详情" data-close>关闭</button>
      <div class="shell"><iframe title="Daoyuan detail" allow="clipboard-write; fullscreen; web-share"></iframe></div>
    `;
    root.querySelector('iframe')!.setAttribute('src', this.src);
    root.querySelector('[data-close]')?.addEventListener('click', this.close);
    window.addEventListener('message', this.receiveMessage);
  }

  disconnectedCallback() {
    window.removeEventListener('message', this.receiveMessage);
  }

  private close = () => {
    this.remove();
  };

  private receiveMessage = (event: MessageEvent) => {
    if (!this.src || new URL(this.src).origin !== event.origin) return;
    if (event.data?.source === 'daoyuan-embed' && event.data?.version === 1 && event.data?.type === 'close') {
      this.close();
    }
  };
}
```

- [ ] **Step 4: Add install/uninstall logic**

Append this code to `src/widget/daoyuan-term-widget.ts`:

```ts
function defineElements() {
  if (!customElements.get('dao-term')) customElements.define('dao-term', DaoTermElement);
  if (!customElements.get('dao-term-popover')) customElements.define('dao-term-popover', DaoTermPopoverElement);
  if (!customElements.get('dao-modal-frame')) customElements.define('dao-modal-frame', DaoModalFrameElement);
}

async function install(options: InstallOptions = {}): Promise<WidgetInstance> {
  defineElements();
  const root = options.root ?? document.body;
  const version = options.version ?? DEFAULT_VERSION;
  const origin = options.origin ?? new URL(import.meta.url).origin;
  const indexUrl = options.indexUrl ?? `${origin}/widgets/term-index/${version}.json`;
  const response = await fetch(indexUrl);
  const index = await response.json() as TermIndex;
  for (const record of index.records) recordRegistry.set(record.id, record);
  const matcher = createTermMatcher(index);
  const instanceId = `dao-widget-${Math.random().toString(36).slice(2)}`;
  const selector = options.messageSelector;
  const maxMatchesPerRoot = options.maxMatchesPerRoot;

  const scan = () => scanRoot(root, matcher, selector, maxMatchesPerRoot);
  scan();
  const observer = new MutationObserver(() => queueMicrotask(scan));
  observer.observe(root, { childList: true, subtree: true });

  const instance: WidgetInstance = {
    id: instanceId,
    refresh: scan,
    uninstall() {
      observer.disconnect();
      instances.delete(instanceId);
    },
  };
  instances.set(instanceId, instance);
  return instance;
}

function uninstall(instanceId?: string): void {
  if (instanceId) {
    instances.get(instanceId)?.uninstall();
    return;
  }
  for (const instance of Array.from(instances.values())) {
    instance.uninstall();
  }
}

function scanRoot(root: ParentNode, matcher: TermMatcher, selector: string | undefined, maxMatchesPerRoot: number | undefined): void {
  const roots = selector ? Array.from(root.querySelectorAll(selector)) : [root instanceof Element ? root : document.body];
  for (const candidate of roots) {
    if (candidate instanceof Element) {
      scanElementForTerms(candidate, matcher, { maxMatchesPerRoot });
    }
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.DaoYuanTermWidget = { install, uninstall };
defineElements();
```

- [ ] **Step 5: Run widget API tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/daoyuan-term-widget.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/widget/daoyuan-term-widget.ts src/widget/daoyuan-term-widget.test.ts
git commit -m "feat(widget): expose native term widget"
```

---

### Task 4: Public Widget Assets And Headers

**Files:**
- Create: `scripts/build-widget-assets.ts`
- Test: `scripts/build-widget-assets.test.ts`
- Modify: `package.json`
- Modify: `next.config.mjs`
- Test: `src/app/widget-headers.test.ts`

- [ ] **Step 1: Write asset build tests**

Create `scripts/build-widget-assets.test.ts`:

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWidgetAssets, getWidgetOutputPaths } from './build-widget-assets';

describe('buildWidgetAssets', () => {
  it('writes versioned term indexes, latest.json, and widget bundle', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-widget-'));

    await buildWidgetAssets({
      outputRoot,
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      bundleWidget: false,
    });

    const paths = getWidgetOutputPaths(outputRoot);
    expect(fs.existsSync(path.join(paths.termIndexDir, 'v52.json'))).toBe(true);
    expect(fs.existsSync(path.join(paths.termIndexDir, 'latest.json'))).toBe(true);
    const latest = JSON.parse(fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'));
    expect(latest.sourceVersion).toBe('v52');
    expect(latest.records.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Write header config test**

Create `src/app/widget-headers.test.ts`:

```ts
import { readFileSync } from 'node:fs';

describe('widget public headers', () => {
  it('configures CORS headers for widget assets', () => {
    const source = readFileSync('next.config.mjs', 'utf8');
    expect(source).toContain("source: '/widgets/:path*'");
    expect(source).toContain("key: 'Access-Control-Allow-Origin'");
    expect(source).toContain("value: '*'");
  });
});
```

- [ ] **Step 3: Run failing tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath scripts/build-widget-assets.test.ts src/app/widget-headers.test.ts
```

Expected: FAIL because `scripts/build-widget-assets.ts` does not exist and `next.config.mjs` lacks widget headers.

- [ ] **Step 4: Implement the widget asset builder**

Create `scripts/build-widget-assets.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CONCRETE_VERSION_KEYS, DEFAULT_VERSION_KEY, type VersionKey } from '../src/config/versions';
import type { CharacterRecord } from '../src/domain/character';
import type { LoreRecord } from '../src/domain/lore';
import { buildTermIndex } from '../src/widget/term-index';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

type DatasetIndex = {
  generatedAt: string;
  characters: Array<{ id: number }>;
};

type LoreIndex = {
  generatedAt: string;
  entries: Array<{ id: number }>;
};

type CharacterFile = {
  character: CharacterRecord;
};

type LoreFile = {
  entry: LoreRecord;
};

export type BuildWidgetAssetsOptions = {
  outputRoot?: string;
  canonicalOrigin?: string;
  bundleWidget?: boolean;
};

export function getWidgetOutputPaths(outputRoot = projectRoot) {
  const widgetRoot = path.join(outputRoot, 'public', 'widgets');
  return {
    widgetRoot,
    termIndexDir: path.join(widgetRoot, 'term-index'),
    widgetBundle: path.join(widgetRoot, 'daoyuan-term-widget.js'),
  };
}

export async function buildWidgetAssets(options: BuildWidgetAssetsOptions = {}) {
  const outputRoot = options.outputRoot ?? projectRoot;
  const canonicalOrigin = options.canonicalOrigin ?? process.env.NEXT_PUBLIC_CANONICAL_ORIGIN ?? 'https://daoyuan.mayuworld.com';
  const paths = getWidgetOutputPaths(outputRoot);
  fs.mkdirSync(paths.termIndexDir, { recursive: true });

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = buildTermIndex({
      version,
      generatedAt: readGeneratedAt(version, outputRoot),
      canonicalOrigin,
      characters: readCharacters(version, outputRoot),
      loreEntries: readLoreEntries(version, outputRoot),
    });
    fs.writeFileSync(path.join(paths.termIndexDir, `${version}.json`), `${JSON.stringify(index, null, 2)}\n`);
    if (version === DEFAULT_VERSION_KEY) {
      fs.writeFileSync(path.join(paths.termIndexDir, 'latest.json'), `${JSON.stringify(index, null, 2)}\n`);
    }
  }

  if (options.bundleWidget !== false) {
    await build({
      entryPoints: [path.join(projectRoot, 'src', 'widget', 'daoyuan-term-widget.ts')],
      outfile: paths.widgetBundle,
      bundle: true,
      format: 'esm',
      target: 'es2020',
      sourcemap: false,
      minify: true,
    });
  }
}

function readGeneratedAt(version: VersionKey, outputRoot: string): string {
  const characterIndex = readJson<DatasetIndex>(path.join(outputRoot, 'src', 'gen', 'datasets', version, 'index.json'));
  const loreIndex = readJson<LoreIndex>(path.join(outputRoot, 'src', 'gen', 'datasets', version, 'lore', 'index.json'));
  return new Date(Math.max(Date.parse(characterIndex.generatedAt), Date.parse(loreIndex.generatedAt))).toISOString();
}

function readCharacters(version: VersionKey, outputRoot: string): CharacterRecord[] {
  const index = readJson<DatasetIndex>(path.join(outputRoot, 'src', 'gen', 'datasets', version, 'index.json'));
  return index.characters.map((entry) => (
    readJson<CharacterFile>(path.join(outputRoot, 'src', 'gen', 'datasets', version, 'characters', `${entry.id}.json`)).character
  ));
}

function readLoreEntries(version: VersionKey, outputRoot: string): LoreRecord[] {
  const index = readJson<LoreIndex>(path.join(outputRoot, 'src', 'gen', 'datasets', version, 'lore', 'index.json'));
  return index.entries.map((entry) => (
    readJson<LoreFile>(path.join(outputRoot, 'src', 'gen', 'datasets', version, 'lore', `${entry.id}.json`)).entry
  ));
}

function readJson<T>(pathname: string): T {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as T;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildWidgetAssets();
}
```

- [ ] **Step 5: Modify package scripts**

Change `package.json` scripts so they include:

```json
{
  "scripts": {
    "build:widget": "tsx scripts/build-widget-assets.ts",
    "build": "pnpm build:data && pnpm build:widget && pnpm offline:version && next build && pnpm offline:generate"
  }
}
```

Keep all other existing scripts unchanged.

- [ ] **Step 6: Add widget CORS headers**

Modify the `headers()` array in `next.config.mjs` by adding this object after the service-worker header object:

```js
      {
        source: '/widgets/:path*',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
          {
            key: 'Access-Control-Allow-Methods',
            value: 'GET, HEAD, OPTIONS',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
        ],
      },
```

- [ ] **Step 7: Run asset/header tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath scripts/build-widget-assets.test.ts src/app/widget-headers.test.ts
```

Expected: PASS.

- [ ] **Step 8: Build widget assets locally**

Run:

```bash
pnpm build:widget
```

Expected: creates or updates:

```text
public/widgets/daoyuan-term-widget.js
public/widgets/term-index/v49.json
public/widgets/term-index/v50.json
public/widgets/term-index/v51.json
public/widgets/term-index/v52.json
public/widgets/term-index/latest.json
```

- [ ] **Step 9: Commit**

```bash
git add package.json next.config.mjs scripts/build-widget-assets.ts scripts/build-widget-assets.test.ts src/app/widget-headers.test.ts public/widgets
git commit -m "build(widget): publish term widget assets"
```

---

### Task 5: Embed Route Helpers And Modal Navigation Adapter

**Files:**
- Create: `src/navigation/embedModalRoutes.ts`
- Test: `src/navigation/embedModalRoutes.test.ts`
- Modify: `src/components/useModalRouteSession.ts`
- Test: `src/components/useModalRouteSession.test.tsx`

- [ ] **Step 1: Write embed route helper tests**

Create `src/navigation/embedModalRoutes.test.ts`:

```ts
import { characterPath } from '../domain/characterRoute';
import { loreEntryPath } from '../domain/loreRoute';
import { embedCharacterPath, embedLoreEntryPath, resolveEmbedModalPath } from './embedModalRoutes';

const loreEntry = {
  id: 10,
  category: '境界体系' as const,
  title: '境界',
};

describe('embed modal route helpers', () => {
  it('builds embed character and lore URLs', () => {
    expect(embedCharacterPath('v52', '林雪')).toBe('/embed/v52/characters/%E6%9E%97%E9%9B%AA');
    expect(embedLoreEntryPath('v52', loreEntry)).toBe('/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('maps canonical character paths to embed paths and preserves search params', () => {
    expect(resolveEmbedModalPath(`${characterPath('v52', '林雪')}?portrait=female`))
      .toBe('/embed/v52/characters/%E6%9E%97%E9%9B%AA?portrait=female');
  });

  it('maps canonical lore paths to embed paths', () => {
    expect(resolveEmbedModalPath(loreEntryPath('v52', loreEntry)))
      .toBe('/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });
});
```

- [ ] **Step 2: Implement embed route helpers**

Create `src/navigation/embedModalRoutes.ts`:

```ts
import type { VersionKey } from '../config/versions';
import { characterPath } from '../domain/characterRoute';
import type { LoreRecord } from '../domain/lore';
import { loreEntryPath } from '../domain/loreRoute';

export function embedCharacterPath(version: VersionKey, name: string): `/embed/${VersionKey}/characters/${string}` {
  return `/embed${characterPath(version, name)}` as `/embed/${VersionKey}/characters/${string}`;
}

export function embedLoreEntryPath(
  version: VersionKey,
  entry: Pick<LoreRecord, 'id' | 'category' | 'title'>,
): `/embed/${VersionKey}/lore/${string}/${string}` {
  return `/embed${loreEntryPath(version, entry)}` as `/embed/${VersionKey}/lore/${string}/${string}`;
}

export function resolveEmbedModalPath(canonicalPath: string): import('next').Route {
  const url = new URL(canonicalPath, 'https://daoyuan.local');
  if (url.pathname.startsWith('/embed/')) {
    return `${url.pathname}${url.search}` as import('next').Route;
  }
  if (/^\/v\d+\/characters\/[^/]+$/.test(url.pathname) || /^\/v\d+\/lore\/[^/]+\/[^/]+$/.test(url.pathname)) {
    return `/embed${url.pathname}${url.search}` as import('next').Route;
  }
  return canonicalPath as import('next').Route;
}
```

- [ ] **Step 3: Add useModalRouteSession tests for embed adapter**

In `src/components/useModalRouteSession.test.tsx`, add a test component prop:

```tsx
type TestHarnessProps = {
  closeStrategy?: 'history-first' | 'replace';
  routeAdapter?: {
    resolveHref: (path: string) => import('next').Route;
    onClose: () => void;
  };
};
```

Pass `routeAdapter` into `useModalRouteSession` in the harness.

Add these tests:

```tsx
it('uses routeAdapter hrefs for linked modal pushes', () => {
  const onClose = jest.fn();
  render(
    <TestHarness
      routeAdapter={{
        resolveHref: (path) => `/embed${path}` as import('next').Route,
        onClose,
      }}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

  expect(pushMock).toHaveBeenCalledWith('/embed/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_ROUTE_NAVIGATION_OPTIONS);
});

it('delegates close to routeAdapter without navigating the iframe away', () => {
  const onClose = jest.fn();
  render(
    <TestHarness
      routeAdapter={{
        resolveHref: (path) => `/embed${path}` as import('next').Route,
        onClose,
      }}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'close' }));

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(backMock).not.toHaveBeenCalled();
  expect(replaceMock).not.toHaveBeenCalled();
});
```

- [ ] **Step 4: Modify `useModalRouteSession` types**

In `src/components/useModalRouteSession.ts`, add:

```ts
export type ModalRouteNavigationAdapter = {
  resolveHref: (canonicalPath: string) => import('next').Route;
  onClose?: () => void;
};
```

Add to `UseModalRouteSessionInput`:

```ts
  routeAdapter?: ModalRouteNavigationAdapter;
```

- [ ] **Step 5: Modify push/replace/close behavior**

In `useModalRouteSession`, destructure `routeAdapter` from input and add:

```ts
  const resolveNavigationTarget = useCallback((path: string) => {
    if (routeAdapter) {
      const href = routeAdapter.resolveHref(path);
      return { href, displayPath: href };
    }
    return resolveScopedModalRoute(path, modalRouteScope);
  }, [modalRouteScope, routeAdapter]);
```

Then replace both `resolveScopedModalRoute(path, modalRouteScope)` calls inside `pushLinkedModalRoute` and `replaceModalRoute` with:

```ts
const targetRoute = resolveNavigationTarget(path);
```

In the `scheduleModalDisplayPath` effect, skip canonical display-path scheduling in embed mode:

```ts
    if (routeAdapter) return;
    scheduleModalDisplayPath(canonicalPath);
```

At the start of `closeModal`, after cleanup state is patched and before reading `storedCloseToPath`, add:

```ts
    if (routeAdapter?.onClose) {
      updateModalNavigationState(0);
      clearModalCloseToPath();
      routeAdapter.onClose();
      return;
    }
```

Update callback dependency arrays to include `routeAdapter` and `resolveNavigationTarget`.

- [ ] **Step 6: Run navigation tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/navigation/embedModalRoutes.test.ts src/components/useModalRouteSession.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/navigation/embedModalRoutes.ts src/navigation/embedModalRoutes.test.ts src/components/useModalRouteSession.ts src/components/useModalRouteSession.test.tsx
git commit -m "feat(embed): adapt modal navigation for embeds"
```

---

### Task 6: Embed Message Bridge And Runtime Chrome

**Files:**
- Create: `src/widget/embed-messages.ts`
- Test: `src/widget/embed-messages.test.ts`
- Create: `src/components/EmbedModalBridge.tsx`
- Test: `src/components/EmbedModalBridge.test.tsx`
- Create: `src/components/RuntimeChrome.tsx`
- Test: `src/components/RuntimeChrome.test.tsx`
- Modify: `src/app/layout.tsx`

- [ ] **Step 1: Write message validator tests**

Create `src/widget/embed-messages.test.ts`:

```ts
import {
  createEmbedCloseMessage,
  createEmbedReadyMessage,
  isDaoyuanEmbedMessage,
} from './embed-messages';

describe('embed message helpers', () => {
  it('creates ready and close messages', () => {
    expect(createEmbedReadyMessage()).toEqual({ source: 'daoyuan-embed', type: 'ready', version: 1 });
    expect(createEmbedCloseMessage()).toEqual({ source: 'daoyuan-embed', type: 'close', version: 1 });
  });

  it('validates only known message shapes', () => {
    expect(isDaoyuanEmbedMessage(createEmbedReadyMessage())).toBe(true);
    expect(isDaoyuanEmbedMessage({ source: 'evil', type: 'ready', version: 1 })).toBe(false);
    expect(isDaoyuanEmbedMessage({ source: 'daoyuan-embed', type: 'unknown', version: 1 })).toBe(false);
    expect(isDaoyuanEmbedMessage({ source: 'daoyuan-embed', type: 'ready', version: 2 })).toBe(false);
  });
});
```

- [ ] **Step 2: Create message helpers**

Create `src/widget/embed-messages.ts`:

```ts
export const DAOYUAN_EMBED_MESSAGE_SOURCE = 'daoyuan-embed';
export const DAOYUAN_EMBED_MESSAGE_VERSION = 1;

export type DaoyuanEmbedMessageType =
  | 'ready'
  | 'close'
  | 'route-change'
  | 'share'
  | 'error'
  | 'close-request'
  | 'focus-request';

export type DaoyuanEmbedMessage = {
  source: typeof DAOYUAN_EMBED_MESSAGE_SOURCE;
  type: DaoyuanEmbedMessageType;
  version: typeof DAOYUAN_EMBED_MESSAGE_VERSION;
  payload?: unknown;
};

const KNOWN_TYPES = new Set<DaoyuanEmbedMessageType>([
  'ready',
  'close',
  'route-change',
  'share',
  'error',
  'close-request',
  'focus-request',
]);

export function createEmbedReadyMessage(): DaoyuanEmbedMessage {
  return { source: DAOYUAN_EMBED_MESSAGE_SOURCE, type: 'ready', version: DAOYUAN_EMBED_MESSAGE_VERSION };
}

export function createEmbedCloseMessage(): DaoyuanEmbedMessage {
  return { source: DAOYUAN_EMBED_MESSAGE_SOURCE, type: 'close', version: DAOYUAN_EMBED_MESSAGE_VERSION };
}

export function createEmbedRouteChangeMessage(path: string): DaoyuanEmbedMessage {
  return { source: DAOYUAN_EMBED_MESSAGE_SOURCE, type: 'route-change', version: DAOYUAN_EMBED_MESSAGE_VERSION, payload: { path } };
}

export function isDaoyuanEmbedMessage(value: unknown): value is DaoyuanEmbedMessage {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DaoyuanEmbedMessage>;
  return candidate.source === DAOYUAN_EMBED_MESSAGE_SOURCE
    && candidate.version === DAOYUAN_EMBED_MESSAGE_VERSION
    && typeof candidate.type === 'string'
    && KNOWN_TYPES.has(candidate.type as DaoyuanEmbedMessageType);
}
```

- [ ] **Step 3: Write bridge and chrome tests**

Create `src/components/EmbedModalBridge.test.tsx`:

```tsx
import { render } from '@testing-library/react';
import { EmbedModalBridge } from './EmbedModalBridge';

describe('EmbedModalBridge', () => {
  it('posts ready on mount and close when requested', () => {
    const postMessage = jest.fn();
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage },
    });

    const { getByTestId } = render(
      <EmbedModalBridge canonicalPath="/v52/characters/%E6%9E%97%E9%9B%AA">
        <button data-testid="close" type="button">close</button>
      </EmbedModalBridge>,
    );

    expect(postMessage).toHaveBeenCalledWith({ source: 'daoyuan-embed', type: 'ready', version: 1 }, '*');
    getByTestId('close').click();
  });
});
```

Create `src/components/RuntimeChrome.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import { RuntimeChrome } from './RuntimeChrome';

jest.mock('next/navigation', () => ({
  usePathname: jest.fn(),
}));
jest.mock('./DomainMigrationBanner', () => ({
  DomainMigrationBanner: () => <div>migration banner</div>,
}));
jest.mock('../offline/OfflineServiceWorkerRegistrar', () => ({
  OfflineServiceWorkerRegistrar: () => <div>offline registrar</div>,
}));

const { usePathname } = jest.requireMock('next/navigation') as { usePathname: jest.Mock };

describe('RuntimeChrome', () => {
  it('hides runtime chrome on embed routes', () => {
    usePathname.mockReturnValue('/embed/v52/characters/%E6%9E%97%E9%9B%AA');
    render(<RuntimeChrome />);
    expect(screen.queryByText('migration banner')).not.toBeInTheDocument();
    expect(screen.queryByText('offline registrar')).not.toBeInTheDocument();
  });

  it('renders runtime chrome on normal routes', () => {
    usePathname.mockReturnValue('/v52');
    render(<RuntimeChrome />);
    expect(screen.getByText('migration banner')).toBeInTheDocument();
    expect(screen.getByText('offline registrar')).toBeInTheDocument();
  });
});
```

- [ ] **Step 4: Implement `EmbedModalBridge`**

Create `src/components/EmbedModalBridge.tsx`:

```tsx
'use client';

import { useEffect, type ReactNode } from 'react';
import {
  createEmbedCloseMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  isDaoyuanEmbedMessage,
} from '../widget/embed-messages';

export function EmbedModalBridge({
  canonicalPath,
  children,
}: {
  canonicalPath: string;
  children: ReactNode;
}) {
  useEffect(() => {
    window.parent.postMessage(createEmbedReadyMessage(), '*');
    window.parent.postMessage(createEmbedRouteChangeMessage(canonicalPath), '*');
  }, [canonicalPath]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isDaoyuanEmbedMessage(event.data)) return;
      if (event.data.type === 'close-request') {
        window.parent.postMessage(createEmbedCloseMessage(), '*');
      }
      if (event.data.type === 'focus-request') {
        document.querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  return <>{children}</>;
}

export function postEmbedClose() {
  if (typeof window === 'undefined') return;
  window.parent.postMessage(createEmbedCloseMessage(), '*');
}
```

- [ ] **Step 5: Implement `RuntimeChrome` and modify root layout**

Create `src/components/RuntimeChrome.tsx`:

```tsx
'use client';

import { usePathname } from 'next/navigation';
import { DomainMigrationBanner } from './DomainMigrationBanner';
import { OfflineServiceWorkerRegistrar } from '../offline/OfflineServiceWorkerRegistrar';

export function RuntimeChrome() {
  const pathname = usePathname();
  if (pathname.startsWith('/embed/')) return null;
  return (
    <>
      <DomainMigrationBanner />
      <OfflineServiceWorkerRegistrar />
    </>
  );
}
```

Modify `src/app/layout.tsx` imports:

```tsx
import { RuntimeChrome } from '../components/RuntimeChrome';
```

Remove direct imports of `DomainMigrationBanner` and `OfflineServiceWorkerRegistrar`.

Replace:

```tsx
                <DomainMigrationBanner />
                <OfflineServiceWorkerRegistrar />
```

with:

```tsx
                <RuntimeChrome />
```

- [ ] **Step 6: Run bridge/chrome tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath src/widget/embed-messages.test.ts src/components/EmbedModalBridge.test.tsx src/components/RuntimeChrome.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/widget/embed-messages.ts src/widget/embed-messages.test.ts src/components/EmbedModalBridge.tsx src/components/EmbedModalBridge.test.tsx src/components/RuntimeChrome.tsx src/components/RuntimeChrome.test.tsx src/app/layout.tsx
git commit -m "feat(embed): bridge iframe modal messages"
```

---

### Task 7: Character And Lore Embed Pages

**Files:**
- Modify: `src/components/CharacterModalShell.tsx`
- Modify: `src/components/LoreModalShell.tsx`
- Create: `src/app/embed/[version]/characters/[name]/page.tsx`
- Test: `src/app/embed/[version]/characters/[name]/page.test.tsx`
- Create: `src/app/embed/[version]/lore/[category]/[entry]/page.tsx`
- Test: `src/app/embed/[version]/lore/[category]/[entry]/page.test.tsx`

- [ ] **Step 1: Update modal shell props for route adapters**

In `src/components/CharacterModalShell.tsx`, import the adapter type:

```tsx
import type { ModalRouteNavigationAdapter } from './useModalRouteSession';
```

Add to `CharacterModalShellProps` and `MissingCharacterModalShellProps`:

```ts
  routeAdapter?: ModalRouteNavigationAdapter;
```

Pass `routeAdapter` into both `useModalRouteSession` calls:

```tsx
  } = useModalRouteSession({
    version,
    canonicalPath: characterRoutePath,
    routeAdapter,
    onBeforeClose: resetRouteTransitionState,
    onBeforeReplace: clearRouteNavigationTimeout,
  });
```

and:

```tsx
  } = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
  });
```

In `src/components/LoreModalShell.tsx`, import the adapter type:

```tsx
import type { ModalRouteNavigationAdapter } from './useModalRouteSession';
```

Add to `LoreModalShellProps`:

```ts
  routeAdapter?: ModalRouteNavigationAdapter;
```

Pass it into `useModalRouteSession`:

```tsx
  } = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
  });
```

- [ ] **Step 2: Write character embed page tests**

Create `src/app/embed/[version]/characters/[name]/page.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import CharacterEmbedPage, { generateStaticParams } from './page';

jest.mock('../../../../../components/CharacterModalShell', () => ({
  CharacterModalShell: ({ character, routeAdapter }: { character: { name: string }; routeAdapter: unknown }) => (
    <div data-testid="character-modal" data-has-adapter={routeAdapter ? 'true' : 'false'}>{character.name}</div>
  ),
  MissingCharacterModalShell: ({ name, routeAdapter }: { name: string; routeAdapter: unknown }) => (
    <div data-testid="missing-character-modal" data-has-adapter={routeAdapter ? 'true' : 'false'}>{name}</div>
  ),
}));
jest.mock('../../../../../components/EmbedModalBridge', () => ({
  EmbedModalBridge: ({ children }: { children: React.ReactNode }) => <div data-testid="embed-bridge">{children}</div>,
  postEmbedClose: jest.fn(),
}));

describe('CharacterEmbedPage', () => {
  it('generates static params from modal character params', async () => {
    const params = await generateStaticParams();
    expect(params).toContainEqual({ version: 'v52', name: '林若悠' });
  });

  it('renders the character modal inside the embed bridge', async () => {
    const ui = await CharacterEmbedPage({
      params: Promise.resolve({ version: 'v52', name: encodeURIComponent('林若悠') }),
    });

    render(ui);
    expect(screen.getByTestId('embed-bridge')).toBeInTheDocument();
    expect(screen.getByTestId('character-modal')).toHaveAttribute('data-has-adapter', 'true');
  });
});
```

- [ ] **Step 3: Create character embed page**

Create `src/app/embed/[version]/characters/[name]/page.tsx`:

```tsx
import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell, MissingCharacterModalShell } from '../../../../../components/CharacterModalShell';
import { EmbedModalBridge, postEmbedClose } from '../../../../../components/EmbedModalBridge';
import { normalizeVersionKey } from '../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getAllModalCharacterRouteParams, getModalCharacterRouteData } from '../../../../../server/character-data';
import { resolveEmbedModalPath } from '../../../../../navigation/embedModalRoutes';

type CharacterEmbedPageParams = {
  version: string;
  name: string;
};

export async function generateStaticParams() {
  return getAllModalCharacterRouteParams();
}

export default async function CharacterEmbedPage({ params }: { params: Promise<CharacterEmbedPageParams> }) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getModalCharacterRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(resolveEmbedModalPath(characterPath(version, routeData.canonicalName)));
  }

  const canonicalPath = characterPath(version, routeData.canonicalName);
  const routeAdapter = {
    resolveHref: resolveEmbedModalPath,
    onClose: postEmbedClose,
  };

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      {routeData.kind === 'missing-in-version' ? (
        <MissingCharacterModalShell
          name={routeData.canonicalName}
          version={version}
          availableVersions={routeData.versionsWithCharacter}
          routeAdapter={routeAdapter}
        />
      ) : (
        <CharacterModalShell
          character={routeData.character}
          version={version}
          linkableCharacters={routeData.charactersForNavigation}
          loreEntriesForLinks={routeData.loreEntriesForLinks}
          availableVersions={routeData.versionsWithCharacter}
          initialImageSize={routeData.character.imageSize}
          routeAdapter={routeAdapter}
        />
      )}
    </EmbedModalBridge>
  );
}
```

- [ ] **Step 4: Write lore embed page tests**

Create `src/app/embed/[version]/lore/[category]/[entry]/page.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import LoreEmbedPage, { generateStaticParams } from './page';

jest.mock('../../../../../../components/LoreModalShell', () => ({
  LoreModalShell: ({ entry, routeAdapter }: { entry: { title: string }; routeAdapter: unknown }) => (
    <div data-testid="lore-modal" data-has-adapter={routeAdapter ? 'true' : 'false'}>{entry.title}</div>
  ),
}));
jest.mock('../../../../../../components/EmbedModalBridge', () => ({
  EmbedModalBridge: ({ children }: { children: React.ReactNode }) => <div data-testid="embed-bridge">{children}</div>,
  postEmbedClose: jest.fn(),
}));

describe('LoreEmbedPage', () => {
  it('generates static params from lore entry params', async () => {
    const params = await generateStaticParams();
    expect(params).toContainEqual({
      version: 'v52',
      category: expect.any(String),
      entry: expect.any(String),
    });
  });

  it('renders the lore modal inside the embed bridge', async () => {
    const ui = await LoreEmbedPage({
      params: Promise.resolve({
        version: 'v52',
        category: encodeURIComponent('境界体系'),
        entry: '10-%E5%A2%83%E7%95%8C',
      }),
    });

    render(ui);
    expect(screen.getByTestId('embed-bridge')).toBeInTheDocument();
    expect(screen.getByTestId('lore-modal')).toHaveAttribute('data-has-adapter', 'true');
  });
});
```

- [ ] **Step 5: Create lore embed page**

Create `src/app/embed/[version]/lore/[category]/[entry]/page.tsx`:

```tsx
import { notFound } from 'next/navigation';
import { EmbedModalBridge, postEmbedClose } from '../../../../../../components/EmbedModalBridge';
import { LoreModalShell } from '../../../../../../components/LoreModalShell';
import { normalizeVersionKey } from '../../../../../../config/versions';
import { loreEntryPath } from '../../../../../../domain/loreRoute';
import { resolveEmbedModalPath } from '../../../../../../navigation/embedModalRoutes';
import { getAllKnownLoreCharacterLinks, getAllLoreEntryRouteParams, getLoreEntryRouteData } from '../../../../../../server/lore-data';

type LoreEmbedPageParams = {
  version: string;
  category: string;
  entry: string;
};

export async function generateStaticParams() {
  return getAllLoreEntryRouteParams();
}

export default async function LoreEmbedPage({ params }: { params: Promise<LoreEmbedPageParams> }) {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!data) notFound();

  const canonicalPath = loreEntryPath(version, data.entry);
  const routeAdapter = {
    resolveHref: resolveEmbedModalPath,
    onClose: postEmbedClose,
  };

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <LoreModalShell
        version={version}
        entry={data.entry}
        loreEntries={data.entries}
        characterLinks={await getAllKnownLoreCharacterLinks()}
        routeAdapter={routeAdapter}
      />
    </EmbedModalBridge>
  );
}
```

- [ ] **Step 6: Run embed page tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath 'src/app/embed/[version]/characters/[name]/page.test.tsx' 'src/app/embed/[version]/lore/[category]/[entry]/page.test.tsx'
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/CharacterModalShell.tsx src/components/LoreModalShell.tsx 'src/app/embed/[version]/characters/[name]/page.tsx' 'src/app/embed/[version]/characters/[name]/page.test.tsx' 'src/app/embed/[version]/lore/[category]/[entry]/page.tsx' 'src/app/embed/[version]/lore/[category]/[entry]/page.test.tsx'
git commit -m "feat(embed): render modal pages in iframe routes"
```

---

### Task 8: Tavern Fixture And Browser Smoke

**Files:**
- Create: `e2e/fixtures/tavern-term-widget.html`
- Create: `e2e/tavern-term-widget.spec.ts`

- [ ] **Step 1: Create a Tavern-like fixture page**

Create `e2e/fixtures/tavern-term-widget.html`:

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <title>Tavern fixture</title>
    <style>
      body {
        margin: 0;
        padding: 2rem;
        background: #151515;
        color: #f5f0e8;
        font-family: system-ui, sans-serif;
      }
      .mes_text {
        max-width: 42rem;
        line-height: 1.8;
        border: 0.0625rem solid rgba(255,255,255,0.16);
        border-radius: 0.5rem;
        padding: 1rem;
      }
    </style>
  </head>
  <body>
    <div id="chat">
      <div class="mes_text">林雪来到广寒宫，随后提到了境界体系。</div>
      <pre class="mes_text">林雪在代码块里不应被处理</pre>
      <textarea class="mes_text">林雪在输入框里不应被处理</textarea>
    </div>
    <script type="module">
      import '/widgets/daoyuan-term-widget.js';
      await window.DaoYuanTermWidget.install({
        root: document.querySelector('#chat'),
        version: 'v52',
        messageSelector: '.mes_text',
        origin: window.location.origin,
      });
    </script>
  </body>
</html>
```

- [ ] **Step 2: Write Playwright smoke test**

Create `e2e/tavern-term-widget.spec.ts`:

```ts
import { test, expect } from '@playwright/test';
import path from 'node:path';

test('Tavern widget highlights terms, opens popover, and opens embed iframe', async ({ page }) => {
  const fixture = path.resolve('e2e/fixtures/tavern-term-widget.html');
  await page.goto(`file://${fixture}`);

  await expect(page.locator('dao-term')).toHaveCount(2);
  await expect(page.locator('textarea dao-term')).toHaveCount(0);

  await page.locator('dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);

  const openButton = page.locator('dao-term-popover').evaluateHandle((element) => (
    element.shadowRoot!.querySelector('[data-open-embed]')
  ));
  await (await openButton).asElement()!.click();

  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame).toHaveCount(1);

  const iframeSrc = await modalFrame.evaluate((element) => (
    element.shadowRoot!.querySelector('iframe')!.getAttribute('src')
  ));
  expect(iframeSrc).toContain('/embed/v52/characters/');
});
```

- [ ] **Step 3: Run Playwright fixture smoke**

Start the app after building widget assets:

```bash
pnpm build:widget
pnpm exec playwright test e2e/tavern-term-widget.spec.ts
```

Expected: PASS. If file URL cannot import `/widgets/...` in the local browser, change the fixture navigation to a tiny test server or place the fixture under `public/widgets/fixture.html` and navigate to `http://127.0.0.1:3000/widgets/fixture.html` while `vercel dev` is running.

- [ ] **Step 4: Commit**

```bash
git add e2e/fixtures/tavern-term-widget.html e2e/tavern-term-widget.spec.ts
git commit -m "test(widget): smoke tavern embed flow"
```

---

### Task 9: Documentation And Full Verification

**Files:**
- Create: `docs/tavern-term-widget.md`
- Modify if generated: `public/widgets/daoyuan-term-widget.js`
- Modify if generated: `public/widgets/term-index/*.json`

- [ ] **Step 1: Create Tavern injection documentation**

Create `docs/tavern-term-widget.md`:

```markdown
# Daoyuan Tavern Term Widget

This widget highlights Daoyuan terms in Tavern-style assistant replies, shows a compact popover, and opens the full Daoyuan detail modal in an iframe.

## Injection Snippet

```js
await import('https://daoyuan.mayuworld.com/widgets/daoyuan-term-widget.js');

await window.DaoYuanTermWidget.install({
  root: document.body,
  version: 'v52',
  messageSelector: '.mes_text',
});
```

## Options

- `root`: DOM root to observe. Defaults to `document.body`.
- `version`: Daoyuan data version. Defaults to `v52`.
- `messageSelector`: selector for assistant message containers.
- `indexUrl`: custom term-index URL.
- `origin`: Daoyuan origin. Defaults to the script URL origin.
- `maxMatchesPerRoot`: maximum replacements per scanned message root.
- `debug`: enables concise console warnings.

## Privacy

Term matching runs in the browser. Chat text is not sent to Daoyuan for matching. The widget fetches public term-index JSON and opens Daoyuan embed pages only when the user activates a detail modal.
```
```

- [ ] **Step 2: Run targeted Jest suite**

Run:

```bash
pnpm test --runInBand --runTestsByPath \
  src/widget/term-index.test.ts \
  src/widget/term-matcher.test.ts \
  src/widget/dom-scanner.test.ts \
  src/widget/daoyuan-term-widget.test.ts \
  src/widget/embed-messages.test.ts \
  scripts/build-widget-assets.test.ts \
  src/app/widget-headers.test.ts \
  src/navigation/embedModalRoutes.test.ts \
  src/components/useModalRouteSession.test.tsx \
  src/components/EmbedModalBridge.test.tsx \
  src/components/RuntimeChrome.test.tsx \
  'src/app/embed/[version]/characters/[name]/page.test.tsx' \
  'src/app/embed/[version]/lore/[category]/[entry]/page.test.tsx'
```

Expected: PASS.

- [ ] **Step 3: Run typecheck and lint**

Run:

```bash
pnpm exec tsc -b --pretty false
pnpm lint
```

Expected: both PASS.

- [ ] **Step 4: Run full build**

Run:

```bash
pnpm build
```

Expected: PASS, and widget assets exist under `public/widgets`.

- [ ] **Step 5: Run browser smoke against a dev server**

Check whether port `3000` is already serving this project:

```bash
curl -sI http://127.0.0.1:3000 | head
```

If it is not running this project, start:

```bash
pnpm dev:clean
```

Then run:

```bash
pnpm exec playwright test e2e/tavern-term-widget.spec.ts
```

Expected: PASS, with terms highlighted, popover opening, iframe modal opening, and parent overlay closing when the iframe sends `close`.

- [ ] **Step 6: Commit docs and generated assets**

```bash
git add docs/tavern-term-widget.md public/widgets
git commit -m "docs(widget): document tavern injection"
```

---

## Self-Review Notes

- Spec coverage:
  - Generated term index: Tasks 1 and 4.
  - Native Web Component and install API: Tasks 2 and 3.
  - Popover: Task 3.
  - iframe-backed complete modal: Tasks 5, 6, and 7.
  - CORS/header requirements: Task 4.
  - Privacy and scanner safety: Tasks 2 and 9.
  - Browser smoke: Task 8 and Task 9.
- The plan intentionally avoids Shadow DOM React hydration and native modal cloning.
- The implementation keeps canonical public routes unchanged and adds `/embed/...` routes.
- Current repo may have unrelated offline changes; execute in an isolated worktree or a clean checkout.
