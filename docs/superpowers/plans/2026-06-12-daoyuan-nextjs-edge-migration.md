# Daoyuan Next.js Edge Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate the Vite SPA shell, share routes, and OG routes to Next.js App Router with Edge-safe API/OG execution while removing the runtime `latest` version model and old CommonJS/Vercel Function compatibility layers.

**Architecture:** Keep the character gallery as a client-side SPA, but host it inside Next App Router. Generate concrete-version full data for the SPA and concrete-version edge lookup files for API/OG routes. Route handlers use Edge runtime, Web APIs, ESM shared logic, Upstash REST, and `next/og`.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Tailwind CSS v4, Vitest, Testing Library, Upstash Redis REST SDK, Vercel Edge Runtime, `next/og`.

---

## File Structure

Create:

- `src/app/layout.tsx` - Next root layout, metadata, global CSS import, app document shell.
- `src/app/page.tsx` - Server component that renders the client SPA entry.
- `src/app/api/share/route.ts` - Edge route handler for `GET` and `POST /api/share`.
- `src/app/api/og/route.tsx` - Edge route handler for dynamic OG PNG output.
- `src/app/share/route.ts` - Edge route handler for direct long share links.
- `src/app/share/[id]/route.ts` - Edge route handler for short share landing pages.
- `src/assets/icon-192.png` - Static importable wiki icon copied from `public/icon-192.png`.
- `src/server/edge-data.ts` - Edge-safe helpers for reading generated edge-data indexes and character files.
- `src/server/share-store.ts` - Edge-safe share payload store, id generation, and Upstash lazy initialization.
- `src/server/request-url.ts` - Edge-safe origin and query helper functions.
- `src/server/share-page.ts` - Share landing HTML and JSON response helpers.
- `src/server/og-assets.ts` - Static icon import wrapper for OG rendering.
- `src/server/og-render.tsx` - OG JSX rendering and fragment layout logic moved from the old API file.
- `src/server/edge-safety.test.ts` - Source-level regression guard for Edge route constraints.
- `src/server/edge-data.test.ts` - Edge data lookup unit tests with mocked fetch.
- `src/server/share-route.test.ts` - Share API and share page route tests using an in-memory store.
- `src/server/og-route.test.ts` - OG route tests using a fake `ImageResponse` factory or exported test helper.

Modify:

- `package.json` - Replace Vite scripts/dependencies with Next scripts/dependencies.
- `tsconfig.json` - Make the project Next-compatible and keep `@/*` alias.
- `tsconfig.app.json` - Include `src/app`, `src/server`, `src/assets`, `shared`, and client source files for project-reference type checking.
- `tsconfig.test.json` - Include new server tests and avoid reintroducing broad unrelated script noise.
- `components.json` - Keep the existing shadcn alias compatible with `@/*`; no planned content change unless Next type checks expose an alias mismatch.
- `shared/version.ts` - Remove runtime `latest` as a legal `VersionKey`.
- `shared/version.test.ts` - Assert concrete-only version model.
- `shared/character.ts` - Use concrete `VersionKey` only.
- `shared/share.ts` - Keep share normalization shared by client and Edge server.
- `scripts/build-data.ts` - Stop writing `public/data.json`; write edge-data indexes and single-character JSON files.
- `scripts/build-data.test.ts` - Update output path tests and edge-data helper tests.
- `scripts/build-data.integration.test.ts` - Assert generated edge-data shape and no `public/data.json`.
- `src/App.tsx` - Add client boundary and concrete-only version behavior.
- `src/App.test.tsx` - Update default version, selector, fetch paths, and invalid `latest` landing behavior.
- `src/data/loadCharacterData.ts` - Fetch only `data/<version>.json`.
- `src/data/loadCharacterData.test.ts` - Update path and sourceVersion assertions.
- `src/domain/share.ts` - Reject `latest` in landing payloads via updated shared version parser.
- `src/components/FilterPanel.tsx` - Remove “最新” selector option via shared version labels/order.
- `src/components/ModalVersionSelect.tsx` - Remove “最新” option.
- `src/components/ShareButton.tsx` - Continue sending explicit concrete versions.
- `src/components/ShareButton.test.tsx` - Keep explicit concrete version assertions.
- `src/styles.css` - Keep as the single global stylesheet imported by `src/app/layout.tsx`; no planned selector changes.
- `vitest.setup.ts` - Add the static image mock in Task 7 when OG asset tests are added.
- `vercel.json` - Delete because the existing file only contains Vite and legacy Function configuration.

Delete:

- `api/og.tsx`
- `api/share.ts`
- `api/http.ts`
- `api/share-store.ts`
- `api/character.ts`
- `api/package.json`
- `api/tsconfig.json`
- `shared/package.json`
- `scripts/api-module-format.test.ts`
- `src/main.tsx`
- `vite.config.ts`
- `index.html`
- `public/data.json`

---

### Task 1: Concrete-Only Version Contract

**Files:**
- Modify: `shared/version.ts`
- Modify: `shared/version.test.ts`
- Modify: `shared/character.ts`
- Test: `shared/version.test.ts`

- [ ] **Step 1: Write the failing version tests**

Replace the `shared/version.test.ts` cases that expect `latest` with these concrete-only assertions:

```ts
import {
  CONCRETE_VERSION_KEYS,
  DEFAULT_VERSION_KEY,
  LATEST_CONCRETE_VERSION,
  LEGACY_SHARE_VERSION_KEY,
  VERSION_KEYS,
  VERSION_LABELS,
  VERSION_SELECTOR_ORDER,
  dataPathForVersion,
  normalizeVersionKey,
  versionKeyOrDefault,
} from './version';

describe('version helpers', () => {
  it('only accepts concrete version keys at runtime', () => {
    expect(CONCRETE_VERSION_KEYS).toEqual(['v49', 'v50', 'v51']);
    expect(VERSION_KEYS).toEqual(['v49', 'v50', 'v51']);
    expect(VERSION_SELECTOR_ORDER).toEqual(['v51', 'v50', 'v49']);
    expect(normalizeVersionKey('v49')).toBe('v49');
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('v51')).toBe('v51');
    expect(normalizeVersionKey('latest')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
  });

  it('defaults to the current concrete version', () => {
    expect(LATEST_CONCRETE_VERSION).toBe('v51');
    expect(DEFAULT_VERSION_KEY).toBe('v51');
    expect(LEGACY_SHARE_VERSION_KEY).toBe('v51');
    expect(versionKeyOrDefault(undefined)).toBe('v51');
    expect(versionKeyOrDefault('latest')).toBe('v51');
  });

  it('maps concrete versions to concrete data files', () => {
    expect(dataPathForVersion('v49')).toBe('data/v49.json');
    expect(dataPathForVersion('v50')).toBe('data/v50.json');
    expect(dataPathForVersion('v51')).toBe('data/v51.json');
  });

  it('has labels for concrete selector options only', () => {
    expect(VERSION_LABELS).toEqual({
      v49: '4.9',
      v50: '5.0',
      v51: '5.1',
    });
  });
});
```

- [ ] **Step 2: Run the failing version test**

Run: `pnpm exec vitest run shared/version.test.ts`

Expected: FAIL because `VERSION_KEYS` and `VERSION_SELECTOR_ORDER` still include `latest`, and `dataPathForVersion` still supports `data.json`.

- [ ] **Step 3: Implement the concrete-only version model**

Replace `shared/version.ts` with:

```ts
export const CONCRETE_VERSION_KEYS = ['v49', 'v50', 'v51'] as const;
export type VersionKey = (typeof CONCRETE_VERSION_KEYS)[number];
export type ConcreteVersionKey = VersionKey;

export const VERSION_KEYS = CONCRETE_VERSION_KEYS;
export const VERSION_SELECTOR_ORDER = ['v51', 'v50', 'v49'] as const satisfies readonly VersionKey[];
export const LATEST_CONCRETE_VERSION: VersionKey = 'v51';
export const DEFAULT_VERSION_KEY: VersionKey = LATEST_CONCRETE_VERSION;
export const LEGACY_SHARE_VERSION_KEY: VersionKey = 'v51';

export const VERSION_LABELS = {
  v49: '4.9',
  v50: '5.0',
  v51: '5.1',
} as const satisfies Record<VersionKey, string>;

export function normalizeVersionKey(value: unknown): VersionKey | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return VERSION_KEYS.includes(normalized as VersionKey) ? (normalized as VersionKey) : undefined;
}

export function versionKeyOrDefault(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}

export function isConcreteVersionKey(value: VersionKey): value is ConcreteVersionKey {
  return CONCRETE_VERSION_KEYS.includes(value);
}

export function resolveConcreteVersionKey(version: VersionKey): ConcreteVersionKey {
  return version;
}

export function dataPathForVersion(version: VersionKey): `data/${VersionKey}.json` {
  return `data/${version}.json`;
}
```

Update `shared/character.ts` by keeping the exported type aliases but removing any logic that expects `latest` to resolve differently:

```ts
export function characterImageFor(character: Pick<CharacterRecord, 'image'>, _version: VersionKey): string {
  return character.image;
}
```

- [ ] **Step 4: Run version tests**

Run: `pnpm exec vitest run shared/version.test.ts shared/character.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/version.ts shared/version.test.ts shared/character.ts
git commit -m "refactor(version): require concrete versions"
```

---

### Task 2: Build Concrete Data and Edge Lookup Artifacts

**Files:**
- Modify: `scripts/build-data.ts`
- Modify: `scripts/build-data.test.ts`
- Modify: `scripts/build-data.integration.test.ts`
- Delete generated artifact: `public/data.json`
- Generate: `public/edge-data/v49/index.json`
- Generate: `public/edge-data/v49/characters/*.json`
- Generate: `public/edge-data/v50/index.json`
- Generate: `public/edge-data/v50/characters/*.json`
- Generate: `public/edge-data/v51/index.json`
- Generate: `public/edge-data/v51/characters/*.json`
- Test: `scripts/build-data.test.ts`
- Test: `scripts/build-data.integration.test.ts`

- [ ] **Step 1: Write failing build path and edge-data tests**

In `scripts/build-data.test.ts`, replace the output path test with:

```ts
it('maps concrete versions to public output paths', () => {
  expect(getOutputPathForVersion('v49').replaceAll(path.sep, '/')).toMatch(/public\/data\/v49\.json$/);
  expect(getOutputPathForVersion('v50').replaceAll(path.sep, '/')).toMatch(/public\/data\/v50\.json$/);
  expect(getOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(/public\/data\/v51\.json$/);
});

it('maps edge data paths for concrete versions', () => {
  expect(getEdgeIndexOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(
    /public\/edge-data\/v51\/index\.json$/,
  );
  expect(getEdgeCharacterOutputPathForVersion('v51', 12).replaceAll(path.sep, '/')).toMatch(
    /public\/edge-data\/v51\/characters\/12\.json$/,
  );
});
```

Add these imports to the existing import list from `./build-data`:

```ts
getEdgeCharacterOutputPathForVersion,
getEdgeIndexOutputPathForVersion,
```

In `scripts/build-data.integration.test.ts`, add this assertion near the end of the existing real data test:

```ts
const edgeIndex = {
  schemaVersion: 1,
  sourceVersion: 'v51',
  generatedAt: '2026-06-08T00:00:00.000Z',
  characters: data51.characters.map(({ id, name, aliases }) => ({ id, name, aliases })),
};
const linEntry = edgeIndex.characters.find((item) => item.name === '林若悠');
expect(linEntry).toEqual({
  id: data51.characters.find((item) => item.name === '林若悠')?.id,
  name: '林若悠',
  aliases: ['玉灵宫圣女', '空明幻体'],
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm exec vitest run scripts/build-data.test.ts scripts/build-data.integration.test.ts`

Expected: FAIL because `getEdgeIndexOutputPathForVersion` and `getEdgeCharacterOutputPathForVersion` do not exist, and `getOutputPathForVersion('latest')` was removed from the expected behavior.

- [ ] **Step 3: Implement edge-data output helpers**

In `scripts/build-data.ts`, remove imports of `LATEST_CONCRETE_VERSION` and `LATEST_VERSION_KEY`. Keep `CONCRETE_VERSION_KEYS`, `dataPathForVersion`, and version types.

Add these functions below `getOutputPathForVersion`:

```ts
export function getEdgeIndexOutputPathForVersion(version: ConcreteVersionKey): string {
  return path.join(root, 'public', 'edge-data', version, 'index.json');
}

export function getEdgeCharacterOutputPathForVersion(version: ConcreteVersionKey, id: number): string {
  return path.join(root, 'public', 'edge-data', version, 'characters', `${id}.json`);
}

function writeJsonFile(outputPath: string, data: unknown) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function writeEdgeData(version: ConcreteVersionKey, data: ReturnType<typeof buildCharacterData>) {
  writeJsonFile(getEdgeIndexOutputPathForVersion(version), {
    schemaVersion: 1,
    sourceVersion: version,
    generatedAt: data.generatedAt,
    characters: data.characters.map(({ id, name, aliases }) => ({ id, name, aliases })),
  });

  for (const character of data.characters) {
    writeJsonFile(getEdgeCharacterOutputPathForVersion(version, character.id), {
      schemaVersion: 1,
      sourceVersion: version,
      character,
    });
  }
}
```

Update `writeCharacterData` to call `writeJsonFile`:

```ts
function writeCharacterData(version: VersionKey, data: unknown) {
  writeJsonFile(getOutputPathForVersion(version), data);
}
```

Update `logDataSummary` to log edge output:

```ts
function logDataSummary(version: VersionKey, data: ReturnType<typeof buildCharacterData>, overlays: CharacterOverlayMap) {
  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const missingImage = data.characters.filter((item) => !item.image).map((item) => item.name);

  console.log(`[data:${version}] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data:${version}] characters: ${data.stats.characterCount}`);
  console.log(`[data:${version}] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data:${version}] images: ${data.stats.imageCount}`);
  console.log(`[data:${version}] overlay entries: ${Object.keys(overlays).length}`);
  console.log(`[data:${version}] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data:${version}] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data:${version}] wrote ${path.relative(root, getOutputPathForVersion(version))}`);
  console.log(`[edge-data:${version}] wrote ${path.relative(root, getEdgeIndexOutputPathForVersion(version))}`);
}
```

Replace the bottom of `main()` so it only writes concrete versions:

```ts
  for (const version of CONCRETE_VERSION_KEYS) {
    const imageMaps = imageMapsForVersion(version, mvuImages);
    const overlays = scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion({}, manualOverlays, version), version);
    const data = buildCharacterData(sources[version], imageMaps, generatedAt, overlays, version, manualOverlays.textReplacements);
    writeCharacterData(version, data);
    writeEdgeData(version, data);
    logDataSummary(version, data, overlays);
  }
```

Delete the old block that builds `latestData` and writes `LATEST_VERSION_KEY`.

- [ ] **Step 4: Run build-data tests**

Run: `pnpm exec vitest run scripts/build-data.test.ts scripts/build-data.integration.test.ts`

Expected: PASS.

- [ ] **Step 5: Regenerate data artifacts**

Run: `pnpm build:data`

Expected output includes `[edge-data:v49]`, `[edge-data:v50]`, and `[edge-data:v51]` log lines. `public/data/v49.json`, `public/data/v50.json`, `public/data/v51.json`, and `public/edge-data/v51/index.json` exist.

- [ ] **Step 6: Remove old latest artifact**

Run:

```bash
rm -f public/data.json
test ! -e public/data.json
```

Expected: command exits with status 0.

- [ ] **Step 7: Commit**

```bash
git add scripts/build-data.ts scripts/build-data.test.ts scripts/build-data.integration.test.ts public/data public/edge-data
git rm --ignore-unmatch public/data.json
git commit -m "refactor(data): generate edge lookup artifacts"
```

---

### Task 3: Frontend SPA Concrete Version Cleanup

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx`
- Modify: `src/data/loadCharacterData.ts`
- Modify: `src/data/loadCharacterData.test.ts`
- Modify: `src/domain/share.ts`
- Modify: `src/components/FilterPanel.tsx`
- Modify: `src/components/ModalVersionSelect.tsx`
- Test: `src/App.test.tsx`
- Test: `src/data/loadCharacterData.test.ts`

- [ ] **Step 1: Write failing frontend tests**

In `src/App.test.tsx`, update `mockData.sourceVersion` from `'latest'` to `'v51'`.

Replace the test named `loads latest by default and concrete data when the version changes` with:

```ts
it('loads the default concrete version and concrete data when the version changes', async () => {
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByText('林若悠')).toBeInTheDocument();
  expect(getVersionCombobox()).toHaveTextContent('5.1');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/));
  expect(screen.queryByRole('option', { name: '最新' })).not.toBeInTheDocument();

  await selectVersion(user, '4.9');

  const linCard = await screen.findByTestId('character-card-林若悠');
  await waitFor(() => expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'old-lin.png'));
  expect(linCard).toHaveTextContent('4.9 林若悠设定');
  expect(getVersionCombobox()).toHaveTextContent('4.9');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
});
```

Replace the test named `keeps loaded characters visible when the active latest version is selected again` with:

```ts
it('normalizes a stored latest preference to the default concrete version', async () => {
  window.localStorage.setItem(VERSION_KEY, JSON.stringify('latest'));
  render(<App />);

  expect(await screen.findByText('林若悠')).toBeInTheDocument();
  expect(getVersionCombobox()).toHaveTextContent('5.1');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/));
  expect(JSON.parse(window.localStorage.getItem(VERSION_KEY) ?? 'null')).toBe('v51');
});
```

In `src/data/loadCharacterData.test.ts`, assert concrete paths:

```ts
it('loads the requested concrete version data path', async () => {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({ schemaVersion: 2, sourceVersion: 'v51', characters: [] }),
  })) as unknown as typeof fetch;
  vi.stubGlobal('fetch', fetchMock);

  await loadCharacterData('v51');

  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm exec vitest run src/App.test.tsx src/data/loadCharacterData.test.ts`

Expected: FAIL because the app still loads `data.json`, displays “最新”, and accepts `latest` as a version.

- [ ] **Step 3: Implement frontend concrete version behavior**

At the top of `src/App.tsx`, add a client boundary:

```tsx
'use client';
```

Update `sanitizeVersion`:

```ts
function sanitizeVersion(value: unknown): VersionKey {
  return normalizeVersionKey(value) ?? DEFAULT_VERSION_KEY;
}
```

This function remains the same after Task 1 because `normalizeVersionKey('latest')` now returns `undefined`.

Remove any tests or helper calls that invoke `getVersionChangeHandler(... )('latest')`; they are no longer valid.

In `src/data/loadCharacterData.ts`, keep the loader concrete-only:

```ts
import { dataPathForVersion, normalizeVersionKey, type VersionKey } from '../../shared/version';
import type { CharacterData } from '../domain/character';

export async function loadCharacterData(version: VersionKey): Promise<CharacterData> {
  const dataPath = dataPathForVersion(version);
  const response = await fetch(new URL(dataPath, document.baseURI).toString());
  if (!response.ok) {
    throw new Error(`无法加载 ${dataPath}: ${response.status}`);
  }

  const data = (await response.json()) as CharacterData;
  if (
    data.schemaVersion !== 2 ||
    normalizeVersionKey(data.sourceVersion) !== version ||
    !Array.isArray(data.characters)
  ) {
    throw new Error(`${dataPath} 格式不正确`);
  }

  return data;
}
```

In any version selector component that maps `VERSION_SELECTOR_ORDER`, no separate code should add `latest`. The rendered labels come from `VERSION_LABELS`, which now only contains concrete versions.

- [ ] **Step 4: Run frontend tests**

Run: `pnpm exec vitest run src/App.test.tsx src/data/loadCharacterData.test.ts src/components/ShareButton.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/App.test.tsx src/data/loadCharacterData.ts src/data/loadCharacterData.test.ts src/domain/share.ts src/components/FilterPanel.tsx src/components/ModalVersionSelect.tsx src/components/ShareButton.test.tsx
git commit -m "refactor(frontend): remove latest runtime option"
```

---

### Task 4: Add Next.js App Shell and Configuration

**Files:**
- Create: `src/app/layout.tsx`
- Create: `src/app/page.tsx`
- Create: `next.config.mjs`
- Create: `src/assets/icon-192.png`
- Modify: `package.json`
- Modify: `tsconfig.json`
- Modify: `src/styles.css` if global selectors need app shell compatibility
- Test: `src/App.test.tsx`

- [ ] **Step 1: Add Next dependencies and scripts**

Edit `package.json`:

```json
{
  "scripts": {
    "dev": "next dev --hostname 127.0.0.1",
    "build:data": "tsx scripts/build-data.ts",
    "build": "pnpm build:data && next build",
    "preview": "next start --hostname 127.0.0.1",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@upstash/redis": "^1.38.0",
    "@vercel/analytics": "^2.0.1",
    "@vercel/speed-insights": "^2.0.0",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "lucide-react": "^0.468.0",
    "next": "^16.0.0",
    "radix-ui": "^1.5.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "react-markdown": "^10.1.0",
    "remark-breaks": "^4.0.0",
    "tailwind-merge": "^3.6.0",
    "tailwindcss": "^4.3.0",
    "tw-animate-css": "^1.4.0",
    "unist-util-visit": "^5.1.0"
  }
}
```

Keep all current devDependencies except remove `@vitejs/plugin-react`, `@tailwindcss/vite`, and `vite` after tests no longer depend on Vite config. If Vitest config still comes from `vite.config.ts`, first create `vitest.config.ts` in Task 8 before removing Vite dependencies.

Run: `pnpm install`

Expected: lockfile updates and `next` is installed.

- [ ] **Step 2: Add Next config**

Create `next.config.mjs`:

```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    disableStaticImages: false,
  },
};

export default nextConfig;
```

- [ ] **Step 3: Update TypeScript config for Next**

In `tsconfig.json`, keep references if still used by `tsc -b`, and add Next plugin/options:

```json
{
  "files": [],
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    },
    "plugins": [{ "name": "next" }]
  },
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" },
    { "path": "./tsconfig.test.json" }
  ],
  "include": ["next-env.d.ts", ".next/types/**/*.ts"]
}
```

The root config keeps `files`, `references`, and `include` together so Next-generated types are visible while existing project references continue to work.

- [ ] **Step 4: Add app layout**

Create `src/app/layout.tsx`:

```tsx
import type { Metadata, Viewport } from 'next';
import '../styles.css';

export const metadata: Metadata = {
  title: '《道渊》人物小全',
  description: '《道渊》多版本人物设定、图片、筛选与分享工具。',
  icons: {
    icon: '/favicon.png',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
```

- [ ] **Step 5: Add app page**

Create `src/app/page.tsx`:

```tsx
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { App } from '../App';

export default function Page() {
  return (
    <>
      <App />
      <SpeedInsights />
      <Analytics />
    </>
  );
}
```

- [ ] **Step 6: Move icon for static import**

Run:

```bash
mkdir -p src/assets
cp public/icon-192.png src/assets/icon-192.png
```

Expected: `src/assets/icon-192.png` exists and matches the public icon.

- [ ] **Step 7: Run targeted frontend tests**

Run: `pnpm exec vitest run src/App.test.tsx src/styles.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add package.json pnpm-lock.yaml next.config.mjs tsconfig.json src/app/layout.tsx src/app/page.tsx src/assets/icon-192.png src/App.tsx
git commit -m "feat(next): add app router shell"
```

---

### Task 5: Edge Data Reader and Share Store

**Files:**
- Create: `src/server/edge-data.ts`
- Create: `src/server/edge-data.test.ts`
- Create: `src/server/share-store.ts`
- Create: `src/server/request-url.ts`
- Test: `src/server/edge-data.test.ts`

- [ ] **Step 1: Write edge data tests**

Create `src/server/edge-data.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findEdgeCharacterByName } from './edge-data';

describe('edge data lookup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches index and single character files for a concrete version', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/edge-data/v51/index.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          generatedAt: '2026-06-08T00:00:00.000Z',
          characters: [{ id: 7, name: '林若悠', aliases: ['玉灵宫圣女'] }],
        });
      }
      if (url.endsWith('/edge-data/v51/characters/7.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          character: {
            id: 7,
            name: '林若悠',
            aliases: ['玉灵宫圣女'],
            enabled: true,
            sourceComment: '详细人物:林若悠',
            affiliation: '玉灵宫',
            gender: '女',
            world: '仙界',
            realm: '玄仙初期',
            realmTier: '玄仙境',
            rawText: '林若悠',
            image: 'lin.png',
          },
        });
      }
      return new Response('missing', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const character = await findEdgeCharacterByName('https://example.test', 'v51', '玉灵宫圣女');

    expect(character?.name).toBe('林若悠');
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/edge-data/v51/index.json', expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/edge-data/v51/characters/7.json', expect.any(Object));
  });

  it('rejects latest as an invalid runtime version', async () => {
    await expect(findEdgeCharacterByName('https://example.test', 'latest', '林若悠')).rejects.toThrow('Invalid version');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run src/server/edge-data.test.ts`

Expected: FAIL because `src/server/edge-data.ts` does not exist.

- [ ] **Step 3: Implement edge data reader**

Create `src/server/edge-data.ts`:

```ts
import type { CharacterRecord } from '../../shared/character';
import { normalizeVersionKey, type VersionKey } from '../../shared/version';

type EdgeIndex = {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  generatedAt: string;
  characters: Array<{
    id: number;
    name: string;
    aliases: string[];
  }>;
};

type EdgeCharacterFile = {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  character: CharacterRecord;
};

export function requireConcreteVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) {
    throw new Error('Invalid version');
  }
  return version;
}

export async function findEdgeCharacterByName(origin: string, versionValue: unknown, name: string): Promise<CharacterRecord | null> {
  const version = requireConcreteVersion(versionValue);
  const trimmedName = name.trim();
  if (!trimmedName) return null;

  const index = await fetchEdgeIndex(origin, version);
  const entry = index.characters.find((item) => item.name === trimmedName || item.aliases.includes(trimmedName));
  if (!entry) return null;

  const characterFile = await fetchEdgeCharacter(origin, version, entry.id);
  return characterFile.character;
}

async function fetchEdgeIndex(origin: string, version: VersionKey): Promise<EdgeIndex> {
  const response = await fetch(new URL(`/edge-data/${version}/index.json`, origin).toString(), {
    cache: 'force-cache',
  });
  if (!response.ok) {
    throw new Error(`Unable to load edge index for ${version}: ${response.status}`);
  }

  const value = (await response.json()) as EdgeIndex;
  if (value.schemaVersion !== 1 || value.sourceVersion !== version || !Array.isArray(value.characters)) {
    throw new Error(`Invalid edge index for ${version}`);
  }
  return value;
}

async function fetchEdgeCharacter(origin: string, version: VersionKey, id: number): Promise<EdgeCharacterFile> {
  const response = await fetch(new URL(`/edge-data/${version}/characters/${id}.json`, origin).toString(), {
    cache: 'force-cache',
  });
  if (!response.ok) {
    throw new Error(`Unable to load edge character ${id} for ${version}: ${response.status}`);
  }

  const value = (await response.json()) as EdgeCharacterFile;
  if (value.schemaVersion !== 1 || value.sourceVersion !== version || value.character?.id !== id) {
    throw new Error(`Invalid edge character ${id} for ${version}`);
  }
  return value;
}
```

- [ ] **Step 4: Implement request URL helpers**

Create `src/server/request-url.ts`:

```ts
export function getRequestUrl(request: Request): URL {
  return new URL(request.url);
}

export function getRequestOrigin(request: Request): string {
  const requestUrl = getRequestUrl(request);
  const host = firstHeaderValue(request.headers.get('x-forwarded-host')) ?? request.headers.get('host') ?? requestUrl.host;

  if (host === 'vercel.com' || host === 'www.vercel.com') {
    const vercelUrl = process.env.VERCEL_ENV === 'production'
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
      : process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercelUrl) {
      return `https://${vercelUrl}`;
    }
  }

  const protocol = firstHeaderValue(request.headers.get('x-forwarded-proto')) ?? requestUrl.protocol.replace(/:$/, '');
  return `${protocol}://${host}`;
}

export function getQueryParam(request: Request, name: string): string | undefined {
  return getRequestUrl(request).searchParams.get(name) || undefined;
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}
```

- [ ] **Step 5: Implement Edge share store**

Create `src/server/share-store.ts`:

```ts
import { Redis } from '@upstash/redis';
import { normalizeShareRev, type ShareRev } from '../../shared/share';
import { normalizeVersionKey, type VersionKey } from '../../shared/version';

export {
  DEFAULT_SHARE_MESSAGE,
  DEFAULT_SHARE_REV,
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  getShareMessageDisplayText,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
} from '../../shared/share';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;

export type SharePayload = {
  schemaVersion: 1;
  name: string;
  version?: VersionKey;
  rev?: ShareRev;
  message?: string;
  fragment?: string;
  createdAt: string;
};

export type ShareStore = {
  create(id: string, payload: SharePayload, ttlSeconds: number): Promise<boolean>;
  get(id: string): Promise<SharePayload | null>;
};

let redis: Redis | undefined;

function getRedis(): Redis {
  redis ??= Redis.fromEnv();
  return redis;
}

export const upstashShareStore: ShareStore = {
  async create(id, payload, ttlSeconds) {
    const result = await getRedis().set(shareKey(id), payload, {
      ex: ttlSeconds,
      nx: true,
    });
    return result === 'OK';
  },
  async get(id) {
    const value = await getRedis().get<unknown>(shareKey(id));
    return isSharePayload(value) ? value : null;
  },
};

export function createShareId(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function shareKey(id: string): string {
  return `share:${id}`;
}

function isSharePayload(value: unknown): value is SharePayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<SharePayload>;
  return (
    payload.schemaVersion === 1 &&
    typeof payload.name === 'string' &&
    (payload.version === undefined || normalizeVersionKey(payload.version) !== undefined) &&
    (payload.rev === undefined || normalizeShareRev(payload.rev) !== undefined) &&
    (payload.message === undefined || typeof payload.message === 'string') &&
    (payload.fragment === undefined || typeof payload.fragment === 'string')
  );
}
```

- [ ] **Step 6: Run edge data tests**

Run: `pnpm exec vitest run src/server/edge-data.test.ts scripts/request-origin.test.ts`

Expected: PASS after updating `scripts/request-origin.test.ts` imports from `../api/http` to `../src/server/request-url`.

- [ ] **Step 7: Commit**

```bash
git add src/server/edge-data.ts src/server/edge-data.test.ts src/server/share-store.ts src/server/request-url.ts scripts/request-origin.test.ts
git commit -m "feat(edge): add data and share primitives"
```

---

### Task 6: Edge Share API and Share Pages

**Files:**
- Create: `src/server/share-page.ts`
- Create: `src/server/share-route.test.ts`
- Create: `src/app/api/share/route.ts`
- Create: `src/app/share/route.ts`
- Create: `src/app/share/[id]/route.ts`
- Modify: `scripts/share-shortlink.test.ts` or replace coverage with `src/server/share-route.test.ts`
- Test: `src/server/share-route.test.ts`

- [ ] **Step 1: Write share route tests**

Create `src/server/share-route.test.ts` with the in-memory store pattern currently used in `scripts/share-shortlink.test.ts`, but import from the new module:

```ts
import { describe, expect, it, vi, afterEach } from 'vitest';
import { createShareHandlers } from './share-page';

type StoredShare = {
  payload: unknown;
  ttlSeconds: number;
};

function createMemoryStore() {
  const records = new Map<string, StoredShare>();
  return {
    records,
    store: {
      async create(id: string, payload: any, ttlSeconds: number) {
        const key = `share:${id}`;
        if (records.has(key)) return false;
        records.set(key, { payload, ttlSeconds });
        return true;
      },
      async get(id: string) {
        return records.get(`share:${id}`)?.payload ?? null;
      },
    },
  };
}

describe('edge share routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects new share posts without an explicit concrete version', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '林若悠' }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Version is required' });
  });

  it('rejects latest in new share posts', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '林若悠', version: 'latest' }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid version' });
  });

  it('creates a concrete-version short link without exposing content in the URL', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/edge-data/v50/index.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v50',
          generatedAt: '2026-06-08T00:00:00.000Z',
          characters: [{ id: 2, name: '苏媚', aliases: [] }],
        });
      }
      if (url.endsWith('/edge-data/v50/characters/2.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v50',
          character: {
            id: 2,
            name: '苏媚',
            aliases: [],
            enabled: true,
            sourceComment: '详细人物:苏媚',
            affiliation: '合欢宗',
            gender: '女',
            world: '玄天界',
            realm: '元婴期',
            realmTier: '元婴期',
            rawText: '苏媚',
            image: '',
          },
        });
      }
      return new Response('missing', { status: 404 });
    }));
    const { records, store } = createMemoryStore();
    const handlers = createShareHandlers({
      createId: () => 'abc123xyz',
      now: () => new Date('2026-06-10T00:00:00.000Z'),
      store,
    });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '苏媚', version: 'v50', message: '秘密内容' }),
      }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id: 'abc123xyz',
      url: 'https://example.test/share/abc123xyz',
      expiresInSeconds: 60 * 60 * 24 * 30,
    });
    expect(records.get('share:abc123xyz')?.payload).toMatchObject({
      schemaVersion: 1,
      name: '苏媚',
      version: 'v50',
      rev: 1,
      message: '秘密内容',
    });
  });
});
```

- [ ] **Step 2: Run share route tests to verify they fail**

Run: `pnpm exec vitest run src/server/share-route.test.ts`

Expected: FAIL because `src/server/share-page.ts` does not exist.

- [ ] **Step 3: Implement share page module**

Create `src/server/share-page.ts` by moving the pure HTML/handler logic from `api/share.ts`, replacing imports with:

```ts
import type { CharacterRecord } from '../../shared/character';
import type { ShareRev } from '../../shared/share';
import { DEFAULT_VERSION_KEY, LEGACY_SHARE_VERSION_KEY, normalizeVersionKey, type VersionKey } from '../../shared/version';
import { findEdgeCharacterByName } from './edge-data';
import { escapeHtmlAttribute, getQueryParam, getRequestOrigin, getRequestUrl } from './request-url';
import {
  createShareId,
  DEFAULT_SHARE_REV,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
  SHARE_TTL_SECONDS,
  type SharePayload,
  type ShareStore,
  upstashShareStore,
} from './share-store';
```

Implement the POST version validation exactly:

```ts
function parseRequiredConcreteVersion(value: unknown): { version?: VersionKey; response?: Response } {
  if (value === undefined || value === null || value === '') {
    return { response: jsonResponse({ error: 'Version is required' }, 400) };
  }
  const version = normalizeVersionKey(value);
  if (!version) {
    return { response: jsonResponse({ error: 'Invalid version' }, 400) };
  }
  return { version };
}
```

Use `findEdgeCharacterByName(origin, version, name)` in POST and direct GET paths instead of importing `public/data*.json`.

Keep `payloadVersion` for historical stored links:

```ts
function payloadVersion(payload: SharePayload): VersionKey {
  return payload.version ?? LEGACY_SHARE_VERSION_KEY;
}
```

Build direct long-link HTML only after `version` validates:

```ts
const directVersionParam = getQueryParam(request, 'version');
const directVersion = normalizeVersionKey(directVersionParam);
if (!directVersionParam) {
  return wantsJson ? jsonResponse({ error: 'Version is required' }, 400) : Response.redirect(origin, 302);
}
if (!directVersion) {
  return wantsJson ? jsonResponse({ error: 'Invalid version' }, 400) : Response.redirect(origin, 302);
}
```

Keep `buildShareHtml`, `buildExpiredShareHtml`, and `jsonResponse` equivalent to the old API implementation, with concrete version in redirect/OG params.

- [ ] **Step 4: Add Next route wrappers**

Create `src/app/api/share/route.ts`:

```ts
import { createShareHandlers } from '../../../server/share-page';

export const runtime = 'edge';

const handlers = createShareHandlers();

export function GET(request: Request) {
  return handlers.GET(request);
}

export function POST(request: Request) {
  return handlers.POST(request);
}
```

Create `src/app/share/route.ts`:

```ts
import { createShareHandlers } from '../../server/share-page';

export const runtime = 'edge';

const handlers = createShareHandlers();

export function GET(request: Request) {
  return handlers.GET(request);
}
```

Create `src/app/share/[id]/route.ts`:

```ts
import { createShareHandlers } from '../../../server/share-page';

export const runtime = 'edge';

const handlers = createShareHandlers();

export function GET(request: Request) {
  return handlers.GET(request);
}
```

- [ ] **Step 5: Run share tests**

Run: `pnpm exec vitest run src/server/share-route.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/share-page.ts src/server/share-route.test.ts src/app/api/share/route.ts src/app/share/route.ts src/app/share/[id]/route.ts
git commit -m "feat(share): move share routes to edge"
```

---

### Task 7: Edge OG Renderer and Static Icon Import

**Files:**
- Create: `src/server/og-assets.ts`
- Create: `src/server/og-render.tsx`
- Create: `src/server/og-route.test.ts`
- Create: `src/app/api/og/route.tsx`
- Modify: `scripts/og-layout.test.ts` or move coverage to `src/server/og-route.test.ts`
- Test: `src/server/og-route.test.ts`

- [ ] **Step 1: Write OG route tests**

Create `src/server/og-route.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOgHandler } from './og-render';

describe('edge OG route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects direct latest OG requests', async () => {
    const handler = createOgHandler({
      ImageResponse: class FakeImageResponse extends Response {
        constructor() {
          super('image');
        }
      } as any,
      wikiAvatarUrl: 'data:image/png;base64,test',
      store: { async get() { return null; } },
    });

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=latest'));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Invalid version');
  });

  it('renders direct concrete OG requests from edge data', async () => {
    const rendered: unknown[] = [];
    class FakeImageResponse extends Response {
      constructor(element: unknown) {
        rendered.push(element);
        super('image', { status: 200 });
      }
    }

    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/edge-data/v51/index.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          generatedAt: '2026-06-08T00:00:00.000Z',
          characters: [{ id: 1, name: '林若悠', aliases: [] }],
        });
      }
      if (url.endsWith('/edge-data/v51/characters/1.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          character: {
            id: 1,
            name: '林若悠',
            aliases: [],
            enabled: true,
            sourceComment: '详细人物:林若悠',
            affiliation: '玉灵宫',
            gender: '女',
            world: '仙界',
            realm: '玄仙初期',
            realmTier: '玄仙境',
            rawText: '林若悠',
            image: 'lin.png',
          },
        });
      }
      return new Response('missing', { status: 404 });
    }));

    const handler = createOgHandler({
      ImageResponse: FakeImageResponse as any,
      wikiAvatarUrl: 'data:image/png;base64,test',
      store: { async get() { return null; } },
    });

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

    expect(response.status).toBe(200);
    expect(collectText(rendered[0])).toContain('林若悠');
    expect(collectImageSources(rendered[0])).toContain('data:image/png;base64,test');
  });
});

function collectText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (!value || typeof value !== 'object') return '';
  if (Array.isArray(value)) return value.map(collectText).join('');
  const node = value as { props?: { children?: unknown } };
  return collectText(node.props?.children);
}

function collectImageSources(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(collectImageSources);
  const node = value as { type?: unknown; props?: { src?: unknown; children?: unknown } };
  const ownSources = node.type === 'img' && typeof node.props?.src === 'string' ? [node.props.src] : [];
  return ownSources.concat(collectImageSources(node.props?.children));
}
```

- [ ] **Step 2: Run OG route tests to verify they fail**

Run: `pnpm exec vitest run src/server/og-route.test.ts`

Expected: FAIL because `src/server/og-render.tsx` does not exist.

- [ ] **Step 3: Add static icon import wrapper**

Create `src/server/og-assets.ts`:

```ts
import wikiIcon from '@/assets/icon-192.png';

export const wikiAvatarUrl = wikiIcon.src;
```

Add this static image mock to `vitest.setup.ts`:

```ts
vi.mock('@/assets/icon-192.png', () => ({
  default: {
    src: 'data:image/png;base64,test',
    width: 192,
    height: 192,
  },
}));
```

- [ ] **Step 4: Move OG renderer to server module**

Create `src/server/og-render.tsx` by moving these units from `api/og.tsx`:

- Discord color constants.
- `OG_WIDTH`, `OG_HEIGHT`, and layout constants.
- Fragment parsing/layout helpers.
- `renderExpiredShareOg`.
- `renderDiscordFragmentOg`.
- `renderDiscordDefaultOg`.
- `createOgHandler`.
- Test helper exports currently under `__ogLayoutForTest`.

Replace old imports with:

```tsx
import React from 'react';
import type { CharacterRecord } from '../../shared/character';
import { characterImageFor, displayRealmLabel } from '../../shared/character';
import { DEFAULT_SHARE_MESSAGE, DEFAULT_SHARE_REV, normalizeDirectShareText, normalizeShareFragment, normalizeShareId, normalizeShareMessage, normalizeShareRev } from '../../shared/share';
import { LEGACY_SHARE_VERSION_KEY, normalizeVersionKey } from '../../shared/version';
import { findEdgeCharacterByName } from './edge-data';
import { getQueryParam, getRequestOrigin } from './request-url';
import { type ShareStore, upstashShareStore } from './share-store';
```

Define handler options:

```ts
type ImageResponseLike = new (element: React.ReactElement, options: { width: number; height: number }) => Response;

type OgHandlerOptions = {
  store?: Pick<ShareStore, 'get'>;
  ImageResponse: ImageResponseLike;
  wikiAvatarUrl: string;
};
```

In `createOgHandler`, replace old data lookup with:

```ts
const directVersionParam = getQueryParam(request, 'version');
const directVersion = normalizeVersionKey(directVersionParam);
if (!sharePayload && directVersionParam !== undefined && directVersion === undefined) {
  return new Response('Invalid version', { status: 400 });
}
if (!sharePayload && !directVersion) {
  return new Response('Version is required', { status: 400 });
}
const version = sharePayload ? (sharePayload.version ?? LEGACY_SHARE_VERSION_KEY) : directVersion;
```

Then load the character:

```ts
const character = await findEdgeCharacterByName(origin, version, name);
if (!character) {
  return new Response('Character not found', { status: 404 });
}
```

Construct images using existing `characterImageFor` and `resolveImageUrl`.

- [ ] **Step 5: Add Next OG route wrapper**

Create `src/app/api/og/route.tsx`:

```tsx
import { ImageResponse } from 'next/og';
import { createOgHandler } from '../../../server/og-render';
import { wikiAvatarUrl } from '../../../server/og-assets';

export const runtime = 'edge';

const handler = createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
});

export function GET(request: Request) {
  return handler.GET(request);
}
```

- [ ] **Step 6: Run OG tests**

Run: `pnpm exec vitest run src/server/og-route.test.ts scripts/og-layout.test.ts`

Expected: PASS after updating `scripts/og-layout.test.ts` imports from `../api/og` to `../src/server/og-render`.

- [ ] **Step 7: Commit**

```bash
git add src/server/og-assets.ts src/server/og-render.tsx src/server/og-route.test.ts src/app/api/og/route.tsx scripts/og-layout.test.ts vitest.setup.ts
git commit -m "feat(og): render images at the edge"
```

---

### Task 8: Edge Safety Regression and Old API Removal

**Files:**
- Create: `src/server/edge-safety.test.ts`
- Delete: `api/og.tsx`
- Delete: `api/share.ts`
- Delete: `api/http.ts`
- Delete: `api/share-store.ts`
- Delete: `api/character.ts`
- Delete: `api/package.json`
- Delete: `api/tsconfig.json`
- Delete: `shared/package.json`
- Delete: `scripts/api-module-format.test.ts`
- Test: `src/server/edge-safety.test.ts`

- [ ] **Step 1: Write Edge safety test**

Create `src/server/edge-safety.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const edgeFiles = [
  'src/app/api/share/route.ts',
  'src/app/api/og/route.tsx',
  'src/app/share/route.ts',
  'src/app/share/[id]/route.ts',
  'src/server/edge-data.ts',
  'src/server/share-store.ts',
  'src/server/request-url.ts',
  'src/server/share-page.ts',
  'src/server/og-render.tsx',
  'src/server/og-assets.ts',
];

describe('edge runtime safety', () => {
  it('keeps edge route sources free of Node and CommonJS APIs', () => {
    for (const file of edgeFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, file).not.toMatch(/from ['"]node:/);
      expect(source, file).not.toMatch(/require\s*\(/);
      expect(source, file).not.toContain('new Function');
      expect(source, file).not.toContain('@vercel/og');
      expect(source, file).not.toMatch(/public\/data/);
    }
  });

  it('declares edge runtime on all app route handlers', () => {
    for (const file of edgeFiles.filter((item) => item.startsWith('src/app/'))) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, file).toContain("export const runtime = 'edge'");
    }
  });
});
```

- [ ] **Step 2: Run safety test to verify old files are still irrelevant**

Run: `pnpm exec vitest run src/server/edge-safety.test.ts`

Expected: PASS for new route files.

- [ ] **Step 3: Remove old API files**

Run:

```bash
git rm api/og.tsx api/share.ts api/http.ts api/share-store.ts api/character.ts api/package.json api/tsconfig.json shared/package.json scripts/api-module-format.test.ts
```

Expected: files are staged for deletion.

- [ ] **Step 4: Update stale imports**

Run:

```bash
rg -n "from '../api|from '../../api|../api/|\\./api|api/share|api/og|api/http|api/share-store|api-module-format" .
```

Expected: no source or test imports refer to deleted API modules. Update any remaining imports to `src/server/*`.

- [ ] **Step 5: Run server tests**

Run:

```bash
pnpm exec vitest run src/server/edge-safety.test.ts src/server/edge-data.test.ts src/server/share-route.test.ts src/server/og-route.test.ts scripts/request-origin.test.ts scripts/og-layout.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/edge-safety.test.ts
git commit -m "refactor(api): remove legacy function entrypoints"
```

---

### Task 9: Remove Vite Entry and Finalize Next Build Config

**Files:**
- Create: `vitest.config.ts`
- Delete: `vite.config.ts`
- Delete: `src/main.tsx`
- Delete: `index.html`
- Modify: `package.json`
- Modify: `tsconfig.node.json`
- Modify: `vercel.json` or delete it
- Test: `package.json`

- [ ] **Step 1: Add standalone Vitest config before deleting Vite config**

Create `vitest.config.ts`:

```ts
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './vitest.setup.ts',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts', 'shared/**/*.test.ts'],
  },
});
```

- [ ] **Step 2: Remove Vite entry files**

Run:

```bash
git rm vite.config.ts src/main.tsx index.html
```

Expected: files are staged for deletion.

- [ ] **Step 3: Remove Vite dependencies**

Edit `package.json` so these packages are absent:

```json
"@tailwindcss/vite": "...",
"@vitejs/plugin-react": "...",
"vite": "...",
"@vercel/og": "..."
```

Keep `tailwindcss`, `tw-animate-css`, and project UI dependencies.

Run: `pnpm install`

Expected: lockfile updates and no Vite packages are required by the project itself.

- [ ] **Step 4: Delete or simplify Vercel config**

Run:

```bash
git rm vercel.json
```

Expected: `vercel.json` is staged for deletion because the current file only contains Vite framework, legacy output, legacy Function includeFiles, and rewrite configuration now handled by Next routes.

- [ ] **Step 5: Run tests with standalone Vitest config**

Run: `pnpm test`

Expected: PASS or only failures from Next build typing that are fixed in the next step. There must be no error saying Vitest cannot load `vite.config.ts`.

- [ ] **Step 6: Commit**

```bash
git add package.json pnpm-lock.yaml vitest.config.ts tsconfig.node.json
git commit -m "build(next): remove vite entrypoints"
```

---

### Task 10: Full Verification and Browser Smoke

**Files:**
- Modify: files changed by final integration fixes discovered by Steps 1-9
- Test: all project tests

- [ ] **Step 1: Run data build**

Run: `pnpm build:data`

Expected:

- `public/data/v49.json` exists.
- `public/data/v50.json` exists.
- `public/data/v51.json` exists.
- `public/data.json` does not exist.
- `public/edge-data/v51/index.json` exists.
- `public/edge-data/v51/characters/1.json` or another numeric character file exists.

- [ ] **Step 2: Run all tests**

Run: `pnpm test`

Expected: PASS.

- [ ] **Step 3: Run Next build**

Run: `pnpm build`

Expected: PASS. Build output includes Next route compilation. There must be no Edge runtime warning about `node:fs`, `node:crypto`, `require`, or `@vercel/og`.

- [ ] **Step 4: Start local Next server**

Run:

```bash
pnpm dev
```

Expected: Next dev server starts on `http://127.0.0.1:3000` or the next available port.

- [ ] **Step 5: Smoke static data routes**

Run in another terminal:

```bash
curl -I http://127.0.0.1:3000/data/v51.json
curl -I http://127.0.0.1:3000/edge-data/v51/index.json
```

Expected: both return `HTTP/1.1 200 OK`.

- [ ] **Step 6: Smoke share HTML**

Run:

```bash
curl -s "http://127.0.0.1:3000/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51" | rg "api/og\\?name=.*version=v51|window.location.replace"
```

Expected: output includes an `/api/og` URL with `version=v51` and a `window.location.replace(...)` script.

- [ ] **Step 7: Smoke OG**

Run:

```bash
curl -I "http://127.0.0.1:3000/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51"
```

Expected: `HTTP/1.1 200 OK` and `Content-Type: image/png`.

- [ ] **Step 8: Smoke invalid latest**

Run:

```bash
curl -i "http://127.0.0.1:3000/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=latest"
```

Expected: `HTTP/1.1 400` and body `Invalid version`.

- [ ] **Step 9: Stop local server**

Stop the `pnpm dev` process with `Ctrl-C`.

- [ ] **Step 10: Commit final integration fixes**

```bash
git status --short
git add .
git commit -m "chore(next): verify edge migration"
```

If `git status --short` is clean, skip this commit. If it is not clean, commit only the files changed by Steps 1-9 of this task.

---

## Self-Review Notes

Spec coverage:

- Next App Router shell: Task 4 and Task 9.
- Edge API/share/OG routes: Task 5, Task 6, Task 7, Task 8.
- Runtime `latest` removal: Task 1, Task 2, Task 3, Task 6, Task 7.
- `public/data.json` removal and edge-data generation: Task 2 and Task 10.
- Static `wikiIcon` import: Task 4 and Task 7.
- ESM/shared logic and CommonJS cleanup: Task 1, Task 5, Task 8, Task 9.
- Existing behavior preservation and verification: Task 6, Task 7, Task 10.

No placeholders are intentionally left in this plan. Any implementation worker should still read the spec at `docs/superpowers/specs/2026-06-12-daoyuan-nextjs-edge-migration-design.md` before starting Task 1.
