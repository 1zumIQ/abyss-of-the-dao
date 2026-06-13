# Daoyuan Route Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the client-owned character modal flow with a root-level Next.js `@modal` intercepting route while preserving existing share landing, highlighting, version, favorite, and mobile modal behavior.

**Architecture:** Keep `src/gen/datasets` behind server route helpers, render Gallery pages as server-fed client views, and render character detail resources through both standalone pages and a root `@modal` slot. Move browser preferences into a root client provider, move share landing into a dedicated controller that synchronously cleans the Gallery URL with `window.history.replaceState`, and make all modal character/version navigation use canonical route URLs.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Jest, Testing Library, Vercel route handlers, generated dataset imports, shadcn/radix UI primitives, existing BEM CSS.

---

## Source Material

- Spec: `docs/superpowers/specs/2026-06-13-daoyuan-route-modal-design.md`
- Official docs:
  - `https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes`
  - `https://nextjs.org/docs/app/api-reference/file-conventions/parallel-routes`
- Existing data-boundary guard rails:
  - `src/server/character-data.ts`
  - `src/server/dataset.ts`
  - `src/server/edge-safety.test.ts`
  - `src/data-boundary.test.ts`

## Scope Check

This is one cohesive route-modal migration, not independent subsystems. The root `@modal` slot, share landing controller, Gallery cleanup, detail content extraction, and modal navigation all have to land together to avoid two modal semantics living side by side. The plan still uses small commits so every phase has a focused verification point.

## File Structure

Create:

- `src/domain/preferences.ts` - shared localStorage keys and sanitizers.
- `src/domain/preferences.test.ts` - unit coverage for preference sanitizers.
- `src/domain/shareLandingRoute.ts` - pure URL/query helpers for share landing and modal route targets.
- `src/domain/shareLandingRoute.test.ts` - URL helper coverage, including `+` preservation.
- `src/components/UserPreferencesProvider.tsx` - root client provider for favorites and default version.
- `src/components/UserPreferencesProvider.test.tsx` - provider hydration/update coverage.
- `src/components/ShareLandingController.tsx` - client-only Gallery share landing controller.
- `src/components/ShareLandingController.test.tsx` - short-link/direct-share navigation coverage.
- `src/components/CharacterModalShell.tsx` - browser modal shell and route navigation orchestration.
- `src/components/CharacterModalShell.test.tsx` - modal close/history/navigation coverage.
- `src/components/CharacterDetailContent.tsx` - shared character detail body used by modal and standalone detail page.
- `src/components/CharacterDetailContent.test.tsx` - shared content, highlight, link, favorite, and version controls coverage.
- `src/components/StandaloneCharacterPage.tsx` - non-modal character detail page wrapper.
- `src/app/@modal/default.tsx` - empty modal slot default.
- `src/app/@modal/[...catchAll]/page.tsx` - empty modal slot catch-all to close stale slots.
- `src/app/@modal/(.)[version]/characters/[name]/page.tsx` - intercepted route-level modal page.
- `src/app/@modal/(.)[version]/characters/[name]/loading.tsx` - route-level modal loading state.
- `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx` - server modal route tests.

Modify:

- `src/app/layout.tsx` - accept and render the root `modal` slot inside `UserPreferencesProvider`.
- `src/app/[version]/page.tsx` - keep server-fed Gallery, no modal change expected except provider compatibility.
- `src/app/[version]/page.test.tsx` - update route mocks if Gallery behavior assertions move.
- `src/app/[version]/characters/[name]/page.tsx` - render standalone detail page instead of `GalleryClient initialSelectedName`.
- `src/app/[version]/characters/[name]/page.test.tsx` - assert standalone detail page, canonical metadata, alias redirect.
- `src/components/GalleryClient.tsx` - remove modal state/fetch/rendering, use provider preferences, mount `ShareLandingController`.
- `src/components/CharacterCard.tsx` - let normal left click call `router.push` via Gallery handler, keep native modified click.
- `src/components/CharacterModal.tsx` - keep as compatibility wrapper during extraction or delete after all imports move; final state should not be imported by `GalleryClient`.
- `src/components/CharacterDetailView.tsx` - either delete or reduce to re-export `StandaloneCharacterPage`; no duplicate detail rendering logic.
- `src/components/CharacterDetailView.test.tsx` - move assertions to `StandaloneCharacterPage` or `CharacterDetailContent`.
- `src/App.test.tsx` - split old Gallery-owned modal tests into Gallery, ShareLandingController, CharacterModalShell, route tests.
- `src/server/character-data.ts` - add route-detail helper returning one character plus navigation index.
- `src/server/character-data.test.ts` - route-detail helper coverage.
- `src/server/share-route.test.ts` - keep share HTML redirect expectations aligned with Gallery landing query.
- `src/styles.css` - add standalone detail/shared content styles only if extraction requires selectors; preserve mobile modal responsive units.
- `src/styles.test.ts` - extend style guards for any new selectors and keep responsive unit checks.
- `src/server/edge-safety.test.ts` - extend negative checks for old modal data loaders.
- `src/data-boundary.test.ts` - extend runtime boundary checks if old files remain referenced.

Delete when final imports are gone:

- `src/data/modalCharacterData.ts`
- `src/components/ModalVersionState.tsx`

---

### Task 1: Route Detail Data Helper

**Files:**
- Modify: `src/server/character-data.ts`
- Modify: `src/server/character-data.test.ts`
- Test: `src/server/character-data.test.ts`

- [ ] **Step 1: Add failing tests for detail route data**

Append these tests inside `describe('server character data', () => { ... })` in `src/server/character-data.test.ts`:

```ts
  it('loads one character plus the canonical navigation index for detail routes', async () => {
    const routeData = await getCharacterDetailRouteData('v51', '林若悠');

    expect(routeData).toMatchObject({
      version: 'v51',
      canonicalName: '林若悠',
      matchedBy: 'name',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    expect(routeData.charactersForNavigation.length).toBeGreaterThan(1);
    expect(routeData.charactersForNavigation[0]).toEqual(
      expect.objectContaining({
        id: expect.any(Number),
        name: expect.any(String),
        aliases: expect.any(Array),
      }),
    );
  });

  it('resolves aliases to canonical detail route data without adding alias navigation entries', async () => {
    const routeData = await getCharacterDetailRouteData('v51', '玉灵宫圣女');

    expect(routeData).toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    expect(routeData.charactersForNavigation).toContainEqual(
      expect.objectContaining({ name: '林若悠' }),
    );
    expect(routeData.charactersForNavigation).not.toContainEqual(
      expect.objectContaining({ name: '玉灵宫圣女' }),
    );
  });

  it('returns null for missing detail route data and rejects invalid versions', async () => {
    await expect(getCharacterDetailRouteData('v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterDetailRouteData('latest', '林若悠')).rejects.toThrow('Invalid version');
  });
```

Update the import list at the top of the same file:

```ts
import {
  getAllCharacterRouteParams,
  getCharacterByCanonicalName,
  getCharacterDetailRouteData,
  getVersionDataset,
  resolveCharacterRouteName,
} from './character-data';
```

- [ ] **Step 2: Run the focused server test and verify it fails**

Run:

```bash
pnpm test --runInBand src/server/character-data.test.ts
```

Expected: FAIL with a TypeScript or runtime error that `getCharacterDetailRouteData` is not exported.

- [ ] **Step 3: Implement `getCharacterDetailRouteData`**

In `src/server/character-data.ts`, add this type after `CharacterRouteResolution`:

```ts
export type CharacterNavigationEntry = {
  id: number;
  name: string;
  aliases: string[];
};

export type CharacterDetailRouteData = CharacterRouteResolution & {
  version: VersionKey;
  charactersForNavigation: CharacterNavigationEntry[];
};
```

Add this function after `getCharacterByCanonicalName(...)`:

```ts
export async function getCharacterDetailRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  const version = requireServerVersion(versionValue);
  const decodedName = decodeCharacterRouteName(rawName).trim();
  if (!decodedName) return null;

  const index = await loadDatasetIndex(version);
  const entry = index.characters.find((item) => item.name === decodedName || item.aliases.includes(decodedName));
  if (!entry) return null;

  const file = await loadDatasetCharacter(version, entry.id);
  return {
    version,
    character: file.character,
    canonicalName: file.character.name,
    matchedBy: file.character.name === decodedName ? 'name' : 'alias',
    charactersForNavigation: index.characters.map((item) => ({
      id: item.id,
      name: item.name,
      aliases: [...item.aliases],
    })),
  };
}
```

- [ ] **Step 4: Run focused tests and verify they pass**

Run:

```bash
pnpm test --runInBand src/server/character-data.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/character-data.ts src/server/character-data.test.ts
git commit -m "feat(daoyuan): add character route data helper"
```

---

### Task 2: Pure Preference And Share Landing Helpers

**Files:**
- Create: `src/domain/preferences.ts`
- Create: `src/domain/preferences.test.ts`
- Create: `src/domain/shareLandingRoute.ts`
- Create: `src/domain/shareLandingRoute.test.ts`
- Test: `src/domain/preferences.test.ts`
- Test: `src/domain/shareLandingRoute.test.ts`

- [ ] **Step 1: Create failing preference tests**

Create `src/domain/preferences.test.ts`:

```ts
import { DEFAULT_VERSION_KEY } from '../config/versions';
import {
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
} from './preferences';

describe('preferences domain helpers', () => {
  it('exports the existing storage keys used by the gallery', () => {
    expect(FAVORITES_STORAGE_KEY).toBe('daoyuan_character_gallery_favorites');
    expect(VERSION_STORAGE_KEY).toBe('daoyuan_character_gallery_version');
  });

  it('keeps only string favorite names', () => {
    expect(sanitizeFavoriteList(['林若悠', 1, null, '乔梦玉'])).toEqual(['林若悠', '乔梦玉']);
    expect(sanitizeFavoriteList({ bad: true })).toEqual([]);
  });

  it('normalizes stored versions to concrete versions with an optional fallback', () => {
    expect(sanitizeStoredVersion('v49')).toBe('v49');
    expect(sanitizeStoredVersion('latest')).toBe(DEFAULT_VERSION_KEY);
    expect(sanitizeStoredVersion('bad')).toBe(DEFAULT_VERSION_KEY);
    expect(sanitizeStoredVersion(null)).toBe(DEFAULT_VERSION_KEY);
    expect(sanitizeStoredVersion('latest', 'v50')).toBe('v50');
    expect(sanitizeStoredVersion('bad', 'v50')).toBe('v50');
  });
});
```

- [ ] **Step 2: Create failing share landing route tests**

Create `src/domain/shareLandingRoute.test.ts`:

```ts
import {
  buildCleanGalleryPath,
  buildDirectShareModalPath,
  buildShortShareModalPath,
  hasShareLandingParams,
  parseShareLandingSearchParams,
} from './shareLandingRoute';

describe('share landing route helpers', () => {
  it('detects share landing params', () => {
    expect(hasShareLandingParams(new URLSearchParams('share=abc123xyz'))).toBe(true);
    expect(hasShareLandingParams(new URLSearchParams('name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49'))).toBe(true);
    expect(hasShareLandingParams(new URLSearchParams('q=林若悠'))).toBe(false);
  });

  it('builds a clean gallery path without share landing params', () => {
    expect(buildCleanGalleryPath('/v51', new URLSearchParams('share=abc123xyz'))).toBe('/v51');
    expect(buildCleanGalleryPath('/v51', new URLSearchParams('q=%E6%9E%97%E8%8B%A5%E6%82%A0&share=abc123xyz'))).toBe('/v51?q=%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(buildCleanGalleryPath('/v51', new URLSearchParams('name=%E6%9E%97&version=v49&fragment=A%2BB'))).toBe('/v51');
  });

  it('builds short share modal paths without exposing payload content', () => {
    expect(buildShortShareModalPath({
      shareId: 'frag123xyz',
      version: 'v49',
      name: '林若悠',
    })).toBe('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz');
  });

  it('builds direct share modal paths while preserving literal plus signs', () => {
    const payload = parseShareLandingSearchParams(new URLSearchParams({
      name: '林若悠',
      version: 'v49',
      rev: '2',
      message: 'A+B',
      fragment: '功法/能力：C++ A+B',
    }));

    expect(payload).toEqual({
      kind: 'direct',
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: 'A+B',
      fragment: '功法/能力：C++ A+B',
      expired: false,
    });
    expect(buildDirectShareModalPath(payload)).toBe(
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB',
    );
  });

  it('returns expired and invalid direct payloads explicitly', () => {
    expect(parseShareLandingSearchParams(new URLSearchParams('shareExpired=1'))).toEqual({
      kind: 'expired',
      expired: true,
    });
    expect(parseShareLandingSearchParams(new URLSearchParams('name=%E6%9E%97&version=latest'))).toEqual({
      kind: 'invalid',
      expired: false,
    });
  });
});
```

- [ ] **Step 3: Run focused tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/domain/preferences.test.ts src/domain/shareLandingRoute.test.ts
```

Expected: FAIL because both helper modules are missing.

- [ ] **Step 4: Implement `preferences.ts`**

Create `src/domain/preferences.ts`:

```ts
import { DEFAULT_VERSION_KEY, normalizeVersionKey, type VersionKey } from '../config/versions';

export const FAVORITES_STORAGE_KEY = 'daoyuan_character_gallery_favorites';
export const VERSION_STORAGE_KEY = 'daoyuan_character_gallery_version';

export function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function sanitizeStoredVersion(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}
```

- [ ] **Step 5: Implement `shareLandingRoute.ts`**

Create `src/domain/shareLandingRoute.ts`:

```ts
import { normalizeVersionKey, type VersionKey } from '../config/versions';
import { characterPath } from './characterRoute';
import {
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareRev,
} from './share';

const SHARE_EXPIRED_PARAM = 'shareExpired';
const SHARE_LANDING_PARAMS = new Set(['share', 'name', 'version', 'rev', 'message', 'fragment', SHARE_EXPIRED_PARAM]);

export type ParsedShareLanding =
  | { kind: 'none'; expired: false }
  | { kind: 'expired'; expired: true }
  | { kind: 'invalid'; expired: false }
  | { kind: 'short'; shareId: string; expired: false }
  | {
      kind: 'direct';
      name: string;
      version: VersionKey;
      rev?: ShareRev;
      message?: string;
      fragment?: string;
      expired: false;
    };

export function hasShareLandingParams(params: URLSearchParams): boolean {
  for (const key of SHARE_LANDING_PARAMS) {
    if (params.has(key)) return true;
  }
  return false;
}

export function buildCleanGalleryPath(pathname: string, params: URLSearchParams): string {
  const clean = new URLSearchParams();
  for (const [key, value] of params) {
    if (!SHARE_LANDING_PARAMS.has(key)) clean.append(key, value);
  }
  const query = clean.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function parseShareLandingSearchParams(params: URLSearchParams): ParsedShareLanding {
  if (params.get(SHARE_EXPIRED_PARAM) === '1') return { kind: 'expired', expired: true };

  const shareId = normalizeShareId(params.get('share'));
  if (shareId) return { kind: 'short', shareId, expired: false };

  if (!hasShareLandingParams(params)) return { kind: 'none', expired: false };

  const name = params.get('name')?.trim() ?? '';
  const version = normalizeVersionKey(params.get('version'));
  if (!name || !version) return { kind: 'invalid', expired: false };

  const message = normalizeShareMessage(normalizeDirectShareText(params.get('message')));
  const fragment = normalizeShareFragment(normalizeDirectShareText(params.get('fragment')));
  const rev = fragment ? 2 : normalizeShareRev(params.get('rev'));

  return {
    kind: 'direct',
    name,
    version,
    ...(rev ? { rev } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
    expired: false,
  };
}

export function buildShortShareModalPath({
  shareId,
  version,
  name,
}: {
  shareId: string;
  version: VersionKey;
  name: string;
}): string {
  const params = new URLSearchParams();
  params.set('share', shareId);
  return `${characterPath(version, name)}?${params.toString()}`;
}

export function buildDirectShareModalPath(payload: Extract<ParsedShareLanding, { kind: 'direct' }>): string {
  const params = new URLSearchParams();
  if (payload.rev) params.set('rev', String(payload.rev));
  if (payload.message) params.set('message', payload.message);
  if (payload.fragment) params.set('fragment', payload.fragment);
  const query = params.toString();
  return query ? `${characterPath(payload.version, payload.name)}?${query}` : characterPath(payload.version, payload.name);
}
```

- [ ] **Step 6: Run focused tests and verify they pass**

Run:

```bash
pnpm test --runInBand src/domain/preferences.test.ts src/domain/shareLandingRoute.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/domain/preferences.ts src/domain/preferences.test.ts src/domain/shareLandingRoute.ts src/domain/shareLandingRoute.test.ts
git commit -m "feat(daoyuan): add share landing route helpers"
```

---

### Task 3: Root User Preferences Provider

**Files:**
- Create: `src/components/UserPreferencesProvider.tsx`
- Create: `src/components/UserPreferencesProvider.test.tsx`
- Modify: `src/app/layout.tsx`
- Test: `src/components/UserPreferencesProvider.test.tsx`

- [ ] **Step 1: Create failing provider tests**

Create `src/components/UserPreferencesProvider.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  UserPreferencesProvider,
  useUserPreferences,
} from './UserPreferencesProvider';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '../domain/preferences';

function Probe() {
  const { favoriteNames, defaultVersion, toggleFavorite, setDefaultVersion } = useUserPreferences();
  return (
    <div>
      <p data-testid="favorites">{[...favoriteNames].join(',')}</p>
      <p data-testid="version">{defaultVersion}</p>
      <button type="button" onClick={() => toggleFavorite('林若悠')}>toggle favorite</button>
      <button type="button" onClick={() => setDefaultVersion('v49')}>set version</button>
    </div>
  );
}

describe('UserPreferencesProvider', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('hydrates favorites and version from localStorage and writes updates back', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['林若悠', 1, '乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v50'));
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('favorites')).toHaveTextContent('林若悠,乔梦玉'));
    expect(screen.getByTestId('version')).toHaveTextContent('v50');

    await user.click(screen.getByRole('button', { name: 'toggle favorite' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? '[]')).toEqual(['乔梦玉']);
    });

    await user.click(screen.getByRole('button', { name: 'set version' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(VERSION_STORAGE_KEY) ?? 'null')).toBe('v49');
    });
  });

  it('normalizes corrupt version storage to the initial concrete version', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('latest'));

    render(
      <UserPreferencesProvider initialVersion="v50">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('version')).toHaveTextContent('v50'));
  });
});
```

- [ ] **Step 2: Run the provider test and verify it fails**

Run:

```bash
pnpm test --runInBand src/components/UserPreferencesProvider.test.tsx
```

Expected: FAIL because `UserPreferencesProvider` does not exist.

- [ ] **Step 3: Implement the provider**

Create `src/components/UserPreferencesProvider.tsx`:

```tsx
'use client';

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { VersionKey } from '../config/versions';
import {
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
} from '../domain/preferences';
import { useLocalStorageState } from '../hooks/useLocalStorage';

type UserPreferencesContextValue = {
  favoriteNames: Set<string>;
  favoriteList: string[];
  defaultVersion: VersionKey;
  setDefaultVersion: (version: VersionKey) => void;
  toggleFavorite: (name: string) => void;
};

const UserPreferencesContext = createContext<UserPreferencesContextValue | null>(null);

export function UserPreferencesProvider({
  children,
  initialVersion,
}: {
  children: ReactNode;
  initialVersion: VersionKey;
}) {
  const [storedFavoriteList, setStoredFavoriteList] = useLocalStorageState<unknown>(FAVORITES_STORAGE_KEY, []);
  const [storedVersion, setStoredVersion] = useLocalStorageState<unknown>(VERSION_STORAGE_KEY, initialVersion);
  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);
  const defaultVersion = sanitizeStoredVersion(storedVersion, initialVersion);

  const value = useMemo<UserPreferencesContextValue>(() => ({
    favoriteNames,
    favoriteList,
    defaultVersion,
    setDefaultVersion: setStoredVersion,
    toggleFavorite(name: string) {
      setStoredFavoriteList(favoriteNames.has(name)
        ? favoriteList.filter((item) => item !== name)
        : [...favoriteList, name]);
    },
  }), [defaultVersion, favoriteList, favoriteNames, initialVersion, setStoredFavoriteList, setStoredVersion]);

  return (
    <UserPreferencesContext.Provider value={value}>
      {children}
    </UserPreferencesContext.Provider>
  );
}

export function useUserPreferences(): UserPreferencesContextValue {
  const value = useContext(UserPreferencesContext);
  if (!value) {
    throw new Error('useUserPreferences must be used within UserPreferencesProvider');
  }
  return value;
}
```

- [ ] **Step 4: Wrap the root layout**

Modify `src/app/layout.tsx`:

```tsx
import type { Metadata, Viewport } from 'next';
import '../styles.css';
import { DEFAULT_VERSION_KEY } from '../config/versions';
import { UserPreferencesProvider } from '../components/UserPreferencesProvider';
```

Replace the root layout function with:

```tsx
export default function RootLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
          {children}
          {modal}
        </UserPreferencesProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 5: Run focused tests and typecheck**

Run:

```bash
pnpm test --runInBand src/components/UserPreferencesProvider.test.tsx
pnpm exec tsc -b --pretty false
```

Expected: both commands PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/UserPreferencesProvider.tsx src/components/UserPreferencesProvider.test.tsx src/app/layout.tsx
git commit -m "feat(daoyuan): add user preferences provider"
```

---

### Task 4: Share Landing Controller

**Files:**
- Create: `src/components/ShareLandingController.tsx`
- Create: `src/components/ShareLandingController.test.tsx`
- Test: `src/components/ShareLandingController.test.tsx`

- [ ] **Step 1: Create failing controller tests**

Create `src/components/ShareLandingController.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { ShareLandingController } from './ShareLandingController';

const pushMock = jest.fn();
const replaceStateSpy = jest.spyOn(window.history, 'replaceState');
const toastMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

describe('ShareLandingController', () => {
  beforeEach(() => {
    pushMock.mockClear();
    toastMock.mockClear();
    replaceStateSpy.mockClear();
    window.history.replaceState({}, '', '/v51');
    stubGlobal(
      'fetch',
      jest.fn(async () => {
        throw new Error('Unexpected fetch');
      }),
    );
  });

  afterEach(() => {
    unstubAllGlobals();
  });

  it('cleans the background URL synchronously before pushing a short-share modal route', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz'));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json');
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('cleans the background URL synchronously before pushing a direct-share modal route', async () => {
    window.history.pushState({}, '', '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB');

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB',
    ));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not clear retryable short-share URLs', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockRejectedValueOnce(new Error('temporary outage'));

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).not.toHaveBeenCalledWith(null, '', '/v51');
    expect(window.location.search).toBe('?share=frag123xyz');
  });

  it('handles expired short links as a terminal toast without modal navigation', async () => {
    window.history.pushState({}, '', '/v51?share=expired1');
    jest.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      error: 'Share expired',
      expired: true,
    }), { status: 410, headers: { 'Content-Type': 'application/json' } }));

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(toastMock).toHaveBeenCalledWith('分享链接已过期'));
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
  });

  it('does not navigate twice under StrictMode', async () => {
    window.history.pushState({}, '', '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49');

    render(
      <StrictMode>
        <ShareLandingController onToast={toastMock} />
      </StrictMode>,
    );

    await waitFor(() => expect(pushMock).toHaveBeenCalledTimes(1));
    expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('renders no visible UI', () => {
    render(<ShareLandingController onToast={toastMock} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run controller tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/components/ShareLandingController.test.tsx
```

Expected: FAIL because `ShareLandingController` does not exist.

- [ ] **Step 3: Implement `ShareLandingController`**

Create `src/components/ShareLandingController.tsx`:

```tsx
'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  buildCleanGalleryPath,
  buildDirectShareModalPath,
  buildShortShareModalPath,
  hasShareLandingParams,
  parseShareLandingSearchParams,
} from '../domain/shareLandingRoute';
import { normalizeShareLandingPayload } from '../domain/share';

const SHARE_EXPIRED_TOAST = '分享链接已过期';

type ShareLandingControllerProps = {
  onToast: (message: string) => void;
};

export function ShareLandingController({ onToast }: ShareLandingControllerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const handledKeyRef = useRef('');

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (!pathname || !hasShareLandingParams(params)) return;

    const key = `${pathname}?${params.toString()}`;
    if (handledKeyRef.current === key) return;
    handledKeyRef.current = key;

    let cancelled = false;
    const cleanBackgroundPath = buildCleanGalleryPath(pathname, params);

    async function handleLanding() {
      const parsed = parseShareLandingSearchParams(params);

      if (parsed.kind === 'none') return;

      if (parsed.kind === 'expired') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        onToast(SHARE_EXPIRED_TOAST);
        return;
      }

      if (parsed.kind === 'invalid') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        return;
      }

      if (parsed.kind === 'direct') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        router.push(buildDirectShareModalPath(parsed));
        return;
      }

      try {
        const response = await fetch(`/api/share?id=${encodeURIComponent(parsed.shareId)}&format=json`);
        if (cancelled) return;

        if (response.status === 410) {
          window.history.replaceState(null, '', cleanBackgroundPath);
          onToast(SHARE_EXPIRED_TOAST);
          return;
        }

        if (!response.ok) return;

        const payload = normalizeShareLandingPayload(await response.json());
        if (!payload?.version) {
          window.history.replaceState(null, '', cleanBackgroundPath);
          return;
        }

        window.history.replaceState(null, '', cleanBackgroundPath);
        router.push(buildShortShareModalPath({
          shareId: parsed.shareId,
          version: payload.version,
          name: payload.name,
        }));
      } catch {
        return;
      }
    }

    void handleLanding();

    return () => {
      cancelled = true;
    };
  }, [onToast, pathname, router, searchParams]);

  return null;
}
```

- [ ] **Step 4: Keep the controller unmounted until Gallery cleanup**

Do not import or render `ShareLandingController` from `GalleryClient` in this task. The existing Gallery share boot effect still owns current modal rendering, so mounting both controllers would create duplicate share handling. Task 9 mounts `ShareLandingController` at the same time it removes the old boot effect.

- [ ] **Step 5: Run focused tests**

Run:

```bash
pnpm test --runInBand src/components/ShareLandingController.test.tsx
pnpm exec tsc -b --pretty false
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/ShareLandingController.tsx src/components/ShareLandingController.test.tsx
git commit -m "feat(daoyuan): add share landing controller"
```

---

### Task 5: Root Parallel Modal Slot

**Files:**
- Create: `src/app/@modal/default.tsx`
- Create: `src/app/@modal/[...catchAll]/page.tsx`
- Create: `src/app/@modal/(.)[version]/characters/[name]/loading.tsx`
- Create: `src/app/@modal/(.)[version]/characters/[name]/page.tsx`
- Create: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`
- Test: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`

- [ ] **Step 1: Create route slot files with null and loading states**

Create `src/app/@modal/default.tsx`:

```tsx
export default function Default() {
  return null;
}
```

Create `src/app/@modal/[...catchAll]/page.tsx`:

```tsx
export default function CatchAllModalSlot() {
  return null;
}
```

Create `src/app/@modal/(.)[version]/characters/[name]/loading.tsx`:

```tsx
export default function Loading() {
  return (
    <div className="l-modal-backdrop" role="presentation">
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-character-modal--state c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label="人物详情"
        >
          <div className="c-character-modal__content c-character-modal__content--state">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <p>正在读取人物详情...</p>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
```

This loading state is server-safe route fallback markup. It deliberately does not import the old client-owned `ModalVersionState`.

- [ ] **Step 2: Create failing modal route tests**

Create `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import ModalCharacterPage from './page';

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

describe('intercepted character modal route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  it('renders a route-level modal for a canonical character', async () => {
    render(await ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '林若悠' }),
      searchParams: Promise.resolve({}),
    }));

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('redirects alias modal URLs to canonical character paths', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow('NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('returns not found for invalid versions', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'latest', name: '林若悠' }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
```

- [ ] **Step 3: Run modal route tests and verify they fail**

Run:

```bash
pnpm test --runInBand --runTestsByPath 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx'
```

Expected: FAIL because `page.tsx` does not exist.

- [ ] **Step 4: Create the intermediate modal route page**

Create `src/app/@modal/(.)[version]/characters/[name]/page.tsx`:

```tsx
import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getCharacterDetailRouteData } from '../../../../../server/character-data';

type ModalCharacterPageParams = {
  version: string;
  name: string;
};

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(characterPath(version, routeData.canonicalName));
  }

  return (
    <div className="l-modal-backdrop" role="presentation">
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-character-modal--state c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label={routeData.character.name}
        >
          <div className="c-character-modal__content c-character-modal__content--state">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <p>{routeData.character.name}</p>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
```

This page proves the route slot can load and canonicalize data. Task 8 replaces the temporary server-safe body with `CharacterModalShell`.

- [ ] **Step 5: Run focused route tests**

Run:

```bash
pnpm test --runInBand --runTestsByPath 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx'
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add 'src/app/@modal/default.tsx' 'src/app/@modal/[...catchAll]/page.tsx' 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx' 'src/app/@modal/(.)[version]/characters/[name]/page.tsx' 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx'
git commit -m "feat(daoyuan): add root modal route slot"
```

---

### Task 6: Shared Character Detail Content

**Files:**
- Create: `src/components/CharacterDetailContent.tsx`
- Create: `src/components/CharacterDetailContent.test.tsx`
- Modify: `src/components/CharacterModal.tsx`
- Test: `src/components/CharacterDetailContent.test.tsx`

- [ ] **Step 1: Create failing shared content tests**

Create `src/components/CharacterDetailContent.test.tsx`:

```tsx
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterRecord } from '../domain/character';
import { CharacterDetailContent } from './CharacterDetailContent';

const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '墨黑软发',
  personality: '天然呆',
  ability: '空明幻体',
  deeds: '误入上古穷奇巢穴',
  rawText: ['## 角色信息', '**姓名**：林若悠', '**身份**：玉灵宫圣女', '**能力**：空明幻体', '相关人物：乔梦玉'].join('\n'),
  image: 'fresh-lin.png',
} satisfies CharacterRecord;

const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  affiliation: '阵天宗',
  rawText: '乔梦玉 阵天宗',
  image: '',
} satisfies CharacterRecord;

describe('CharacterDetailContent', () => {
  it('renders reusable character details with version, favorite, share, and links', async () => {
    const user = userEvent.setup();
    const onVersionChange = jest.fn();
    const onNavigate = jest.fn();
    const onToggleFavorite = jest.fn();

    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={onToggleFavorite}
        onVersionChange={onVersionChange}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByRole('heading', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'fresh-lin.png');
    expect(screen.getByRole('combobox', { name: '详情版本' })).toHaveTextContent('5.1');
    expect(screen.getByRole('button', { name: '收藏 林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '分享' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '乔梦玉' }));
    expect(onNavigate).toHaveBeenCalledWith('乔梦玉');
  });

  it('renders shared fragment highlights and comments', async () => {
    const user = userEvent.setup();
    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={jest.fn()}
        onVersionChange={jest.fn()}
        onNavigate={jest.fn()}
        shareLanding={{
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    const highlight = document.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');

    await user.click(within(highlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));
    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });
});
```

- [ ] **Step 2: Run shared content tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/components/CharacterDetailContent.test.tsx
```

Expected: FAIL because `CharacterDetailContent` does not exist.

- [ ] **Step 3: Extract reusable detail content from `CharacterModal.tsx`**

Create `src/components/CharacterDetailContent.tsx` by moving these existing definitions from `src/components/CharacterModal.tsx` without changing their logic:

```ts
unwrapDefault
ReactMarkdown
defaultUrlTransform
remarkBreaks
FOCUSABLE_SELECTOR is not moved
CHARACTER_LINK_PROTOCOL
SHARE_HIGHLIGHT_PROTOCOL
buildNamePattern
characterUrlTransform
remarkCharacterLinks
stripShareFragmentMarkdown
normalizeShareHighlightCandidates
ShareHighlightParent
ShareHighlightMatch
isShareHighlightParent
clonePhrasingNode
phrasingText
slicePhrasingNode
pushTextNode
hasDirectLinkChild
remarkShareHighlight
InfoGrid
MarkdownSection
SharedFragmentHighlight
normalizeMarkdown
canUseDesktopFragmentShare
nodeElement
selectionWithinElement
normalizeSelectedFragment
```

Add this public component at the bottom of `src/components/CharacterDetailContent.tsx`:

```tsx
export interface CharacterDetailContentProps {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  onVersionChange: (version: VersionKey, characterName: string) => void;
  onNavigate: (name: string) => void;
  shareLanding?: ShareLandingPayload;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  className?: string;
  showDesktopActions?: boolean;
}

export function CharacterDetailContent({
  character,
  version,
  navigationCharacters,
  favorite,
  onToggleFavorite,
  onVersionChange,
  onNavigate,
  shareLanding,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  className,
  showDesktopActions = true,
}: CharacterDetailContentProps) {
  const allMatchableNames = useMemo(() => {
    const names: string[] = [];
    for (const item of navigationCharacters) {
      names.push(item.name);
      for (const alias of item.aliases) {
        if (alias) names.push(alias);
      }
    }
    return names;
  }, [navigationCharacters]);

  const currentExcludeNames = useMemo(
    () => new Set([character.name, ...character.aliases.filter(Boolean)]),
    [character],
  );
  const charImage = characterImageFor(character, version);
  const activeShareLanding = shareLanding?.name === character.name ? shareLanding : undefined;
  const sharedFragment = activeShareLanding?.fragment?.trim();
  const sharedMessage = activeShareLanding ? getShareMessageDisplayText(activeShareLanding.message) : undefined;

  return (
    <div className={['c-character-detail-content', className].filter(Boolean).join(' ')}>
      {showDesktopActions ? (
        <div className="c-character-detail-content__actions">
          <ShareButton characterName={character.name} version={version} />
          <FavoriteButton
            characterName={character.name}
            favorite={favorite}
            onToggleFavorite={onToggleFavorite}
            className="c-character-modal__control-btn"
          />
        </div>
      ) : null}

      <div className="c-character-modal__media">
        {charImage ? <img src={charImage} alt={character.name} /> : <div className="c-text-avatar c-text-avatar--large">{character.name.slice(0, 2)}</div>}
      </div>

      <div className="c-character-modal__content">
        <div className="c-character-modal__summary">
          <div className="c-character-modal__header">
            <div className="c-character-modal__title-stack">
              <div className="c-character-modal__title-row">
                <h2>{character.name}</h2>
                <span className="c-character-card__gender-symbol" aria-label={`性别：${character.gender}`} title={`性别：${character.gender}`}>
                  {{ 男: '♂', 女: '♀', 未知: '?' }[character.gender] ?? '?'}
                </span>
                <ModalVersionSelect
                  version={version}
                  onVersionChange={(nextVersion) => onVersionChange(nextVersion, character.name)}
                />
              </div>
            </div>
          </div>
          <InfoGrid character={character} />
        </div>
        <MarkdownSection
          value={character.rawText}
          characterNames={allMatchableNames}
          excludeNames={currentExcludeNames}
          onNavigate={onNavigate}
          onFragmentSelectionChange={onFragmentSelectionChange}
          isFragmentShareOpen={isFragmentShareOpen}
          sharedFragment={sharedFragment}
          sharedMessage={sharedMessage}
        />
      </div>
    </div>
  );
}
```

Add these imports at the top of `src/components/CharacterDetailContent.tsx`:

```tsx
/* eslint-disable @next/next/no-img-element -- Interactive modal images use native load, selection, and data-provided URLs. */
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { characterImageFor, displayRealmLabel, type CharacterRecord } from '../domain/character';
import type { VersionKey } from '../config/versions';
import { DEFAULT_SHARE_MESSAGE, getShareMessageDisplayText, type ShareLandingPayload } from '../domain/share';
import * as ReactMarkdownModule from 'react-markdown';
import type { Components } from 'react-markdown';
import * as remarkBreaksModule from 'remark-breaks';
import type { Plugin, PluggableList } from 'unified';
import type { Root, Text, PhrasingContent } from 'mdast';
import { visit, SKIP } from 'unist-util-visit';
import { FavoriteButton } from './FavoriteButton';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton } from './ShareButton';
```

Keep the original `CharacterModal` working by importing moved pieces back into `src/components/CharacterModal.tsx`:

```tsx
import { CharacterDetailContent } from './CharacterDetailContent';
```

In this task, only move and export the shared content. The route modal shell rewrite is reserved for Task 8.

- [ ] **Step 4: Run shared content and existing modal tests**

Run:

```bash
pnpm test --runInBand src/components/CharacterDetailContent.test.tsx src/App.test.tsx
```

Expected: PASS. Existing `src/App.test.tsx` may still pass because `CharacterModal` remains a wrapper around old behavior.

- [ ] **Step 5: Commit**

```bash
git add src/components/CharacterDetailContent.tsx src/components/CharacterDetailContent.test.tsx src/components/CharacterModal.tsx
git commit -m "refactor(daoyuan): extract character detail content"
```

---

### Task 7: Standalone Detail Page

**Files:**
- Create: `src/components/StandaloneCharacterPage.tsx`
- Modify: `src/components/CharacterDetailView.tsx`
- Modify: `src/components/CharacterDetailView.test.tsx`
- Modify: `src/app/[version]/characters/[name]/page.tsx`
- Modify: `src/app/[version]/characters/[name]/page.test.tsx`
- Test: `src/components/CharacterDetailView.test.tsx`
- Test: `src/app/[version]/characters/[name]/page.test.tsx`

- [ ] **Step 1: Update route test to expect standalone detail page**

In `src/app/[version]/characters/[name]/page.test.tsx`, replace the test named `renders a canonical character route as a gallery-backed modal deeplink` with:

```ts
  it('renders a canonical character route as a standalone detail page', async () => {
    render(await CharacterPage({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) }));

    expect(await screen.findByRole('heading', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回人物列表' })).toHaveAttribute('href', '/v51');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run the route test and verify it fails**

Run:

```bash
pnpm test --runInBand --runTestsByPath 'src/app/[version]/characters/[name]/page.test.tsx'
```

Expected: FAIL because the route still renders `GalleryClient` and a modal dialog.

- [ ] **Step 3: Create standalone page wrapper**

Create `src/components/StandaloneCharacterPage.tsx`:

```tsx
import Link from 'next/link';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { versionPath } from '../domain/characterRoute';
import { CharacterDetailContent } from './CharacterDetailContent';

export function StandaloneCharacterPage({
  character,
  version,
  navigationCharacters,
}: {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
}) {
  return (
    <main className="l-app-shell c-character-detail">
      <nav className="c-character-detail__nav" aria-label="详情导航">
        <Link href={versionPath(version)}>返回人物列表</Link>
      </nav>
      <article className="c-character-detail__body">
        <CharacterDetailContent
          character={character}
          version={version}
          navigationCharacters={navigationCharacters}
          favorite={false}
          onToggleFavorite={() => undefined}
          onVersionChange={() => undefined}
          onNavigate={() => undefined}
          showDesktopActions={false}
        />
      </article>
    </main>
  );
}
```

Standalone pages cannot use browser-only favorite/defaultVersion state unless wrapped in a client component. This task renders static content first; route-level modal favorite behavior lands through `UserPreferencesProvider` later.

- [ ] **Step 4: Update detail route to render standalone page**

In `src/app/[version]/characters/[name]/page.tsx`, remove the imports for `Analytics`, `SpeedInsights`, `GalleryClient`, and `getVersionDataset`.

Add:

```ts
import { StandaloneCharacterPage } from '../../../../components/StandaloneCharacterPage';
import { getAllCharacterRouteParams, getCharacterDetailRouteData, resolveCharacterRouteName } from '../../../../server/character-data';
```

Replace the data load and return block in `CharacterPage` with:

```tsx
  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(characterPath(version, routeData.canonicalName));
  }

  return (
    <StandaloneCharacterPage
      character={routeData.character}
      version={version}
      navigationCharacters={routeData.charactersForNavigation.map((entry) => ({
        id: entry.id,
        name: entry.name,
        aliases: entry.aliases,
        enabled: true,
        sourceComment: '',
        affiliation: '',
        identity: '',
        position: '',
        gender: '未知',
        world: '未知',
        realm: '未知',
        realmTier: '未知',
        appearance: '',
        personality: '',
        ability: '',
        deeds: '',
        rawText: '',
        image: '',
      }))}
    />
  );
```

Use the literal `realmTier: '未知'`; `src/domain/character.ts` includes `'未知'` in `REALM_TIERS`.

- [ ] **Step 5: Run the route and detail tests**

Run:

```bash
pnpm test --runInBand src/components/CharacterDetailContent.test.tsx --runTestsByPath 'src/app/[version]/characters/[name]/page.test.tsx'
pnpm exec tsc -b --pretty false
```

Expected: PASS after using the correct realm tier literal from `src/domain/character.ts`.

- [ ] **Step 6: Commit**

```bash
git add src/components/StandaloneCharacterPage.tsx src/components/CharacterDetailView.tsx src/components/CharacterDetailView.test.tsx 'src/app/[version]/characters/[name]/page.tsx' 'src/app/[version]/characters/[name]/page.test.tsx'
git commit -m "feat(daoyuan): render standalone character pages"
```

---

### Task 8: Route-Level Modal Shell

**Files:**
- Create: `src/components/CharacterModalShell.tsx`
- Create: `src/components/CharacterModalShell.test.tsx`
- Modify: `src/app/@modal/(.)[version]/characters/[name]/page.tsx`
- Modify: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`
- Modify: `src/app/@modal/(.)[version]/characters/[name]/loading.tsx`
- Test: `src/components/CharacterModalShell.test.tsx`
- Test: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`

- [ ] **Step 1: Create failing shell tests**

Create `src/components/CharacterModalShell.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterRecord } from '../domain/character';
import { CharacterModalShell } from './CharacterModalShell';
import { UserPreferencesProvider } from './UserPreferencesProvider';

const backMock = jest.fn();
const replaceMock = jest.fn();
const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock }),
}));

const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '',
  personality: '',
  ability: '空明幻体',
  deeds: '',
  rawText: '相关人物：乔梦玉\n- 功法/能力：空明幻体',
  image: 'fresh-lin.png',
} satisfies CharacterRecord;

const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  rawText: '乔梦玉',
  image: '',
} satisfies CharacterRecord;

function renderShell() {
  return render(
    <UserPreferencesProvider initialVersion="v51">
      <CharacterModalShell
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        shareLanding={undefined}
      />
    </UserPreferencesProvider>,
  );
}

describe('CharacterModalShell', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    window.sessionStorage.clear();
  });

  it('renders a dialog and closes the first modal layer with router.back', async () => {
    const user = userEvent.setup();
    renderShell();

    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('routes version changes without preserving share query', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('routes character links to canonical modal paths', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: '乔梦玉' }));

    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
  });
});
```

- [ ] **Step 2: Run shell tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/components/CharacterModalShell.test.tsx
```

Expected: FAIL because `CharacterModalShell` does not exist.

- [ ] **Step 3: Implement initial route shell**

Create `src/components/CharacterModalShell.tsx`:

```tsx
'use client';

import { useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { CharacterRecord } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import type { ShareLandingPayload } from '../domain/share';
import type { VersionKey } from '../config/versions';
import { useUserPreferences } from './UserPreferencesProvider';
import { CharacterDetailContent } from './CharacterDetailContent';

type CharacterModalShellProps = {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
  shareLanding?: ShareLandingPayload;
};

function canonicalCharacterForName(characters: CharacterRecord[], name: string): CharacterRecord | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
}

export function CharacterModalShell({
  character,
  version,
  navigationCharacters,
  shareLanding,
}: CharacterModalShellProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLElement>(null);
  const { favoriteNames, toggleFavorite, defaultVersion } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const backgroundPath = versionPath(defaultVersion);

  const closeModal = useCallback(() => {
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(backgroundPath);
  }, [backgroundPath, router]);

  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(navigationCharacters, name);
    if (!target || target.name === character.name) return;
    router.push(characterPath(version, target.name));
  }, [character.name, navigationCharacters, router, version]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    router.push(characterPath(nextVersion, characterName));
  }, [router]);

  const orderedCharacters = useMemo(() => navigationCharacters, [navigationCharacters]);

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="c-character-modal c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label={character.name}
          tabIndex={0}
        >
          <CharacterDetailContent
            character={character}
            version={version}
            navigationCharacters={orderedCharacters}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={changeVersion}
            onNavigate={navigateToCharacter}
            shareLanding={shareLanding}
          />
          <button type="button" className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn" aria-label="关闭详情" onClick={closeModal}>
            ×
          </button>
        </section>
      </div>
    </div>
  );
}
```

This is an initial shell. Later tasks restore full image preview, focus trap, mobile collapse, animation, previous/next, and modal depth tracking from the old `CharacterModal`.

- [ ] **Step 4: Update modal route to use the shell**

In `src/app/@modal/(.)[version]/characters/[name]/page.tsx`, replace the temporary server-safe dialog markup with:

```tsx
import { CharacterModalShell } from '../../../../../components/CharacterModalShell';
import type { CharacterRecord } from '../../../../../domain/character';
```

Add helper:

```ts
function navigationEntryToCharacter(entry: { id: number; name: string; aliases: string[] }): CharacterRecord {
  return {
    id: entry.id,
    name: entry.name,
    aliases: entry.aliases,
    enabled: true,
    sourceComment: '',
    affiliation: '',
    identity: '',
    position: '',
    gender: '未知',
    world: '未知',
    realm: '未知',
    realmTier: '未知',
    appearance: '',
    personality: '',
    ability: '',
    deeds: '',
    rawText: '',
    image: '',
  };
}
```

Replace the return:

```tsx
  return (
    <CharacterModalShell
      character={routeData.character}
      version={version}
      navigationCharacters={routeData.charactersForNavigation.map(navigationEntryToCharacter)}
    />
  );
```

- [ ] **Step 5: Run focused tests**

Run:

```bash
pnpm test --runInBand src/components/CharacterModalShell.test.tsx --runTestsByPath 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx'
pnpm exec tsc -b --pretty false
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/CharacterModalShell.tsx src/components/CharacterModalShell.test.tsx 'src/app/@modal/(.)[version]/characters/[name]/page.tsx' 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx' 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx'
git commit -m "feat(daoyuan): render route-level character modal"
```

---

### Task 9: GalleryClient Route-Only Cleanup

**Files:**
- Modify: `src/components/GalleryClient.tsx`
- Modify: `src/App.test.tsx`
- Test: `src/App.test.tsx`

- [ ] **Step 1: Replace old Gallery modal tests with route navigation expectations**

In `src/App.test.tsx`, update the test named `renders server-provided initial data and same-version modal without fetching the page version` to:

```ts
  it('renders server-provided initial data and routes character clicks without client modal state', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    await flushEffects();

    await user.click(screen.getByRole('link', { name: '查看 林若悠 详情' }));

    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/));
  });
```

Update `uses canonical detail URLs for character cards while preserving modal open behavior` to:

```ts
  it('uses canonical detail URLs for character cards and lets the router open the modal slot', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);
    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
```

Remove or rewrite old assertions that expect `GalleryClient` itself to render `CharacterModal`, `ModalVersionState`, or modal version changes without route navigation.

- [ ] **Step 2: Run App tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/App.test.tsx
```

Expected: FAIL because `GalleryClient` still renders local modal state and uses `window.history.pushState`.

- [ ] **Step 3: Remove local modal ownership from GalleryClient**

In `src/components/GalleryClient.tsx`, remove these imports:

```ts
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { findCharacterByName } from '../domain/characterLookup';
import { loadModalCharacterByName } from '../data/modalCharacterData';
import { normalizeDirectShareText, normalizeShareId, normalizeShareLandingPayload, type ShareLandingPayload } from '../domain/share';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { ModalVersionState } from './ModalVersionState';
```

Replace them with:

```ts
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { VersionKey } from '../config/versions';
import { useUserPreferences } from './UserPreferencesProvider';
import { ShareLandingController } from './ShareLandingController';
```

Delete these declarations:

```ts
const CharacterModal = lazy(...);
const FAVORITES_KEY = 'daoyuan_character_gallery_favorites';
const VERSION_KEY = 'daoyuan_character_gallery_version';
const MODAL_ROUTE_NAVIGATION_KEY = 'daoyuan_character_gallery_modal_route_navigation';
const MODAL_ROUTE_NAVIGATION_TTL_MS = 10_000;
let bootShareSearch: string | null = null;
type ShareLandingResolution = ...
type ModalSelection = ...
type ModalDataState = ...
function sanitizeFavoriteList(...)
function hasShareLandingParams(...)
function readBootShareParams(...)
function clearBootShareParams(...)
function hasVisibleShareContent(...)
function markModalRouteNavigation(...)
function hasRecentModalRouteNavigation(...)
function clearModalRouteNavigation(...)
function shouldDeferInitialGridImages(...)
async function resolveShareLandingPayload(...)
```

Change props:

```ts
interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
}
```

In the component body, replace favorite/version localStorage state with provider:

```ts
  const { favoriteNames, toggleFavorite, setDefaultVersion } = useUserPreferences();
  const [shareToastMessage, setShareToastMessage] = useState('');
  const version = initialVersion;
  const data = initialData;
```

Delete all `selected`, `modalDataState`, `deferGridImages`, `bootGenerationRef`, `initialSelectionRef`, `pathname` effects, share boot effects, and modal loading effects.

Replace `selectCharacter` with:

```ts
  function selectCharacter(character: CharacterRecord) {
    router.push(characterPath(version, character.name));
  }
```

Replace `changeVersion` with:

```ts
  function changeVersion(nextVersion: VersionKey) {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.push(versionPath(nextVersion));
  }
```

Pass `deferImage={false}` or omit it from `CharacterCard`.

Add the controller just inside `<main>`:

```tsx
      <ShareLandingController onToast={setShareToastMessage} />
```

Delete the `ModalVersionState` and `CharacterModal` render blocks entirely.

- [ ] **Step 4: Run focused tests**

Run:

```bash
pnpm test --runInBand src/App.test.tsx src/components/ShareLandingController.test.tsx
pnpm exec tsc -b --pretty false
```

Expected: PASS after updating/removing old Gallery-owned modal expectations.

- [ ] **Step 5: Commit**

```bash
git add src/components/GalleryClient.tsx src/App.test.tsx
git commit -m "refactor(daoyuan): make gallery modal route-only"
```

---

### Task 10: Route Modal Navigation Depth, Previous/Next, Alias Links

**Files:**
- Modify: `src/components/CharacterModalShell.tsx`
- Modify: `src/components/CharacterModalShell.test.tsx`
- Modify: `src/components/CharacterDetailContent.tsx`
- Test: `src/components/CharacterModalShell.test.tsx`

- [ ] **Step 1: Add failing tests for previous/next and alias history**

Append to `src/components/CharacterModalShell.test.tsx`:

```tsx
  it('cycles previous and next through the current version navigation index and clears share query', async () => {
    const user = userEvent.setup();
    render(
      <UserPreferencesProvider initialVersion="v51">
        <CharacterModalShell
          character={lin}
          version="v51"
          navigationCharacters={[lin, qiao]}
          shareLanding={{
            name: '林若悠',
            version: 'v51',
            rev: 2,
            fragment: '功法/能力：空明幻体',
          }}
        />
      </UserPreferencesProvider>,
    );

    await user.click(screen.getByRole('button', { name: '下一个角色' }));
    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    pushMock.mockClear();
    await user.click(screen.getByRole('button', { name: '上一个角色' }));
    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
  });

  it('tracks modal-internal character navigation separately from closing the modal', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: '乔梦玉' }));
    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    window.sessionStorage.setItem('daoyuan_modal_navigation_depth', '1');
    await user.click(screen.getByRole('button', { name: '关闭详情' }));

    expect(window.history.go).toHaveBeenCalledWith(-1);
  });
```

At the top of the same test file, spy on `window.history.go`:

```ts
const historyGoSpy = jest.spyOn(window.history, 'go').mockImplementation(() => undefined);
```

Clear it in `beforeEach`:

```ts
historyGoSpy.mockClear();
```

- [ ] **Step 2: Run shell tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/components/CharacterModalShell.test.tsx
```

Expected: FAIL because previous/next and modal depth are not implemented.

- [ ] **Step 3: Implement navigation helpers in the shell**

In `src/components/CharacterModalShell.tsx`, add constants:

```ts
const MODAL_BACKGROUND_PATH_KEY = 'daoyuan_modal_background_path';
const MODAL_NAVIGATION_DEPTH_KEY = 'daoyuan_modal_navigation_depth';
```

Add helpers above the component:

```ts
function readModalDepth(): number {
  const value = Number.parseInt(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_KEY) ?? '0', 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function writeModalDepth(value: number) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_KEY, String(Math.max(0, value)));
}

function clearShareQueryFromPath(path: string): string {
  const [pathname, rawQuery] = path.split('?');
  if (!rawQuery) return pathname;
  const params = new URLSearchParams(rawQuery);
  for (const key of ['share', 'fragment', 'message', 'rev']) {
    params.delete(key);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
```

Inside `CharacterModalShell`, add:

```ts
  const currentIndex = navigationCharacters.findIndex((item) => item.name === character.name);
  const canCycle = navigationCharacters.length > 1 && currentIndex >= 0;

  const pushModalPath = useCallback((path: string, { countDepth }: { countDepth: boolean }) => {
    if (countDepth) writeModalDepth(readModalDepth() + 1);
    router.push(clearShareQueryFromPath(path));
  }, [router]);

  const goPrevious = useCallback(() => {
    if (!canCycle) return;
    const target = navigationCharacters[(currentIndex - 1 + navigationCharacters.length) % navigationCharacters.length];
    pushModalPath(characterPath(version, target.name), { countDepth: true });
  }, [canCycle, currentIndex, navigationCharacters, pushModalPath, version]);

  const goNext = useCallback(() => {
    if (!canCycle) return;
    const target = navigationCharacters[(currentIndex + 1) % navigationCharacters.length];
    pushModalPath(characterPath(version, target.name), { countDepth: true });
  }, [canCycle, currentIndex, navigationCharacters, pushModalPath, version]);
```

Replace `closeModal` with:

```ts
  const closeModal = useCallback(() => {
    const depth = readModalDepth();
    if (depth > 0) {
      window.history.go(-(depth + 1));
      writeModalDepth(0);
      return;
    }
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(window.sessionStorage.getItem(MODAL_BACKGROUND_PATH_KEY) ?? backgroundPath);
  }, [backgroundPath, router]);
```

Replace `navigateToCharacter` with:

```ts
  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(navigationCharacters, name);
    if (!target || target.name === character.name) return;
    pushModalPath(characterPath(version, target.name), { countDepth: true });
  }, [character.name, navigationCharacters, pushModalPath, version]);
```

Replace `changeVersion` with:

```ts
  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    pushModalPath(characterPath(nextVersion, characterName), { countDepth: true });
  }, [pushModalPath]);
```

Add previous/next buttons before `CharacterDetailContent`:

```tsx
          <button
            type="button"
            className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev"
            onClick={goPrevious}
            disabled={!canCycle}
            aria-label="上一个角色"
          >
            ‹
          </button>
          <button
            type="button"
            className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next"
            onClick={goNext}
            disabled={!canCycle}
            aria-label="下一个角色"
          >
            ›
          </button>
```

- [ ] **Step 4: Run shell tests**

Run:

```bash
pnpm test --runInBand src/components/CharacterModalShell.test.tsx
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/CharacterModalShell.tsx src/components/CharacterModalShell.test.tsx src/components/CharacterDetailContent.tsx
git commit -m "feat(daoyuan): route modal character navigation"
```

---

### Task 11: Share Context In Modal Route

**Files:**
- Create: `src/server/share-landing.ts`
- Create: `src/server/share-landing.test.ts`
- Modify: `src/app/@modal/(.)[version]/characters/[name]/page.tsx`
- Modify: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`
- Modify: `src/server/share-route.test.ts`
- Test: `src/server/share-landing.test.ts`
- Test: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`
- Test: `src/server/share-route.test.ts`

- [ ] **Step 1: Create failing server share landing tests**

Create `src/server/share-landing.test.ts`:

```ts
import { LEGACY_SHARE_VERSION_KEY } from '../config/versions';
import type { SharePayload, ShareStore } from './share-store';
import { resolveRouteShareLanding } from './share-landing';

function createStore(payloads: Record<string, SharePayload | null>): ShareStore {
  return {
    async create() {
      return false;
    },
    async get(id: string) {
      return payloads[id] ?? null;
    },
  };
}

describe('route share landing resolver', () => {
  it('builds direct share landing context from modal route search params', async () => {
    await expect(resolveRouteShareLanding({
      characterName: '林若悠',
      routeVersion: 'v51',
      searchParams: {
        rev: '2',
        message: 'A+B',
        fragment: '功法/能力：C++ A+B',
      },
      store: createStore({}),
    })).resolves.toEqual({
      name: '林若悠',
      version: 'v51',
      rev: 2,
      message: 'A+B',
      fragment: '功法/能力：C++ A+B',
    });
  });

  it('builds short share landing context without exposing payload content in the URL', async () => {
    const payload = {
      schemaVersion: 1,
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
      createdAt: '2026-06-10T00:00:00.000Z',
    } satisfies SharePayload;

    await expect(resolveRouteShareLanding({
      characterName: '林若悠',
      routeVersion: 'v49',
      searchParams: { share: 'frag123xyz' },
      store: createStore({ frag123xyz: payload }),
    })).resolves.toEqual({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    });
  });

  it('uses the legacy concrete version for stored payloads without a version', async () => {
    const payload = {
      schemaVersion: 1,
      name: '林若悠',
      createdAt: '2026-06-10T00:00:00.000Z',
    } satisfies SharePayload;

    await expect(resolveRouteShareLanding({
      characterName: '林若悠',
      routeVersion: LEGACY_SHARE_VERSION_KEY,
      searchParams: { share: 'legacy123' },
      store: createStore({ legacy123: payload }),
    })).resolves.toEqual({
      name: '林若悠',
      version: LEGACY_SHARE_VERSION_KEY,
    });
  });

  it('ignores short share payloads that target another route resource', async () => {
    const payload = {
      schemaVersion: 1,
      name: '乔梦玉',
      version: 'v49',
      fragment: '其他人物',
      createdAt: '2026-06-10T00:00:00.000Z',
    } satisfies SharePayload;

    await expect(resolveRouteShareLanding({
      characterName: '林若悠',
      routeVersion: 'v49',
      searchParams: { share: 'frag123xyz' },
      store: createStore({ frag123xyz: payload }),
    })).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run server share landing tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/server/share-landing.test.ts
```

Expected: FAIL because `src/server/share-landing.ts` does not exist.

- [ ] **Step 3: Implement route share landing resolver**

Create `src/server/share-landing.ts`:

```ts
import { LEGACY_SHARE_VERSION_KEY, type VersionKey } from '../config/versions';
import {
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareLandingPayload,
} from '../domain/share';
import { upstashShareStore, type SharePayload, type ShareStore } from './share-store';

type SearchParams = Record<string, string | string[] | undefined>;

type RouteShareLandingOptions = {
  characterName: string;
  routeVersion: VersionKey;
  searchParams: SearchParams;
  store?: ShareStore;
};

function firstSearchParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function payloadVersion(payload: SharePayload): VersionKey {
  return payload.version ?? LEGACY_SHARE_VERSION_KEY;
}

function sharePayloadToLanding(
  payload: SharePayload,
  characterName: string,
  routeVersion: VersionKey,
): ShareLandingPayload | undefined {
  const version = payloadVersion(payload);
  if (version !== routeVersion || payload.name !== characterName) return undefined;
  return {
    name: characterName,
    version,
    ...(payload.rev ? { rev: payload.rev } : {}),
    ...(payload.message ? { message: payload.message } : {}),
    ...(payload.fragment ? { fragment: payload.fragment } : {}),
  };
}

function directPayloadToLanding(
  searchParams: SearchParams,
  characterName: string,
  routeVersion: VersionKey,
): ShareLandingPayload | undefined {
  const fragment = normalizeShareFragment(firstSearchParam(searchParams.fragment));
  const message = normalizeShareMessage(firstSearchParam(searchParams.message));
  const rev = fragment ? 2 : normalizeShareRev(firstSearchParam(searchParams.rev));
  if (!fragment && !message && !rev) return undefined;
  return {
    name: characterName,
    version: routeVersion,
    ...(rev ? { rev } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  };
}

export async function resolveRouteShareLanding({
  characterName,
  routeVersion,
  searchParams,
  store = upstashShareStore,
}: RouteShareLandingOptions): Promise<ShareLandingPayload | undefined> {
  const shareId = normalizeShareId(firstSearchParam(searchParams.share));
  if (shareId) {
    const payload = await store.get(shareId);
    return payload ? sharePayloadToLanding(payload, characterName, routeVersion) : undefined;
  }

  return directPayloadToLanding(searchParams, characterName, routeVersion);
}
```

- [ ] **Step 4: Add modal route share tests**

In `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`, add this mock before importing `ModalCharacterPage`:

```tsx
const resolveRouteShareLandingMock = jest.fn();

jest.mock('../../../../../server/share-landing', () => ({
  resolveRouteShareLanding: (...args: unknown[]) => resolveRouteShareLandingMock(...args),
}));
```

Inside `beforeEach`, add:

```ts
    resolveRouteShareLandingMock.mockResolvedValue(undefined);
```

Append these tests:

```tsx
  it('passes direct share query context into the modal shell', async () => {
    resolveRouteShareLandingMock.mockResolvedValueOnce({
      name: '林若悠',
      version: 'v51',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    });

    render(await ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '林若悠' }),
      searchParams: Promise.resolve({
        rev: '2',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
      }),
    }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const highlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('功法/能力：空明幻体');
    expect(resolveRouteShareLandingMock).toHaveBeenCalledWith({
      characterName: '林若悠',
      routeVersion: 'v51',
      searchParams: {
        rev: '2',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
      },
    });
  });

  it('passes short share query context into the modal shell', async () => {
    resolveRouteShareLandingMock.mockResolvedValueOnce({
      name: '林若悠',
      version: 'v51',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    });

    render(await ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '林若悠' }),
      searchParams: Promise.resolve({ share: 'frag123xyz' }),
    }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const highlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('功法/能力：空明幻体');
  });
```

- [ ] **Step 5: Run modal route tests and verify they fail**

Run:

```bash
pnpm test --runInBand --runTestsByPath 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx'
```

Expected: FAIL because modal route does not build `shareLanding`.

- [ ] **Step 6: Use `resolveRouteShareLanding` in the modal route**

In `src/app/@modal/(.)[version]/characters/[name]/page.tsx`, add imports:

```ts
import { resolveRouteShareLanding } from '../../../../../server/share-landing';
```

Read search params in the page before returning:

```ts
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const shareLanding = await resolveRouteShareLanding({
    characterName: routeData.character.name,
    routeVersion: version,
    searchParams: resolvedSearchParams,
  });
```

Pass it to `CharacterModalShell`:

```tsx
      shareLanding={shareLanding}
```

- [ ] **Step 7: Run focused modal tests and share route tests**

Run:

```bash
pnpm test --runInBand src/server/share-landing.test.ts
pnpm test --runInBand --runTestsByPath 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx'
pnpm test --runInBand src/server/share-route.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/server/share-landing.ts src/server/share-landing.test.ts 'src/app/@modal/(.)[version]/characters/[name]/page.tsx' 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx' src/server/share-route.test.ts
git commit -m "feat(daoyuan): preserve route modal share context"
```

---

### Task 12: Remove Old Client Modal Data Path And Compatibility Components

**Files:**
- Delete: `src/data/modalCharacterData.ts`
- Delete: `src/components/ModalVersionState.tsx`
- Modify: `src/server/edge-safety.test.ts`
- Modify: `src/data-boundary.test.ts`
- Modify: `src/App.test.tsx`
- Test: `src/server/edge-safety.test.ts`
- Test: `src/data-boundary.test.ts`
- Test: `src/App.test.tsx`

- [ ] **Step 1: Add boundary checks for old modal paths**

In `src/data-boundary.test.ts`, add:

```ts
  it('does not keep the old client modal data loader in runtime sources', () => {
    expect(existsSync(join(root, 'src/data/modalCharacterData.ts'))).toBe(false);
  });
```

In `src/server/edge-safety.test.ts`, extend the runtime source scan with:

```ts
      expect(source).not.toMatch(/modalCharacterData/);
      expect(source).not.toMatch(/loadModalCharacterByName/);
```

- [ ] **Step 2: Run boundary tests and verify they fail**

Run:

```bash
pnpm test --runInBand src/data-boundary.test.ts src/server/edge-safety.test.ts
```

Expected: FAIL because `src/data/modalCharacterData.ts` still exists or runtime sources still mention it.

- [ ] **Step 3: Delete old modal-only files**

Delete:

```bash
rm src/data/modalCharacterData.ts
rm src/components/ModalVersionState.tsx
```

Before deleting `ModalVersionState.tsx`, make sure no route loading state imports it. Replace `src/app/@modal/(.)[version]/characters/[name]/loading.tsx` with:

```tsx
export default function Loading() {
  return (
    <div className="l-modal-backdrop" role="presentation">
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-character-modal--state c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label="人物详情"
        >
          <div className="c-character-modal__content c-character-modal__content--state">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <p>正在读取人物详情...</p>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run scans and boundary tests**

Run:

```bash
! rg -n "modalCharacterData|loadModalCharacterByName|ModalVersionState" src
pnpm test --runInBand src/data-boundary.test.ts src/server/edge-safety.test.ts src/App.test.tsx
```

Expected: `rg` prints no matches and exits successfully because of `!`; tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/data-boundary.test.ts src/server/edge-safety.test.ts 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx' src/App.test.tsx
git rm src/data/modalCharacterData.ts src/components/ModalVersionState.tsx
git commit -m "refactor(daoyuan): remove client modal data path"
```

---

### Task 13: Style And Route Safety Polish

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Modify: `src/data-boundary.test.ts`
- Test: `src/styles.test.ts`
- Test: `src/data-boundary.test.ts`

- [ ] **Step 1: Add style tests for shared detail and standalone page**

In `src/styles.test.ts`, add:

```ts
  it('styles shared character detail content without mobile px layout sizing', () => {
    expect(readRule('.c-character-detail-content')).toContain('display: contents;');
    expect(readRule('.c-character-detail-content__actions')).toContain('gap: 0.5rem;');
    expect(readRule('.c-character-detail-content__actions')).not.toMatch(/\b\d+px\b/);

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-character-detail')).toContain('padding: 1rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__body')).not.toMatch(/\b\d+px\b/);
  });
```

- [ ] **Step 2: Run style test and verify it fails**

Run:

```bash
pnpm test --runInBand src/styles.test.ts
```

Expected: FAIL because new selectors are missing.

- [ ] **Step 3: Add responsive styles**

Append near the existing character detail styles in `src/styles.css`:

```css
.c-character-detail-content {
  display: contents;
}

.c-character-detail-content__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
}

@media (max-width: 45rem) {
  .c-character-detail {
    padding: 1rem;
  }

  .c-character-detail__body {
    display: grid;
    gap: 1rem;
  }
}
```

- [ ] **Step 4: Run style and data-boundary tests**

Run:

```bash
pnpm test --runInBand src/styles.test.ts src/data-boundary.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/styles.css src/styles.test.ts src/data-boundary.test.ts
git commit -m "style(daoyuan): polish route modal detail styles"
```

---

### Task 14: Final Verification And Browser Smoke

**Files:**
- Modify only if verification exposes defects.

- [ ] **Step 1: Run generated data build**

Run:

```bash
pnpm build:data
```

Expected: PASS and generated datasets remain under `src/gen/datasets`.

- [ ] **Step 2: Run all Jest tests**

Run:

```bash
pnpm test --runInBand
```

Expected: PASS.

- [ ] **Step 3: Run typecheck**

Run:

```bash
pnpm exec tsc -b --pretty false
```

Expected: PASS.

- [ ] **Step 4: Run lint**

Run:

```bash
pnpm lint
```

Expected: PASS with zero warnings.

- [ ] **Step 5: Run Next build**

Run:

```bash
pnpm build
```

Expected: PASS.

- [ ] **Step 6: Run Vercel build**

If `.vercel/project.json` is missing, run:

```bash
pnpm exec vercel pull --yes --environment preview --no-color
```

Then run:

```bash
pnpm exec vercel build --yes --no-color
```

Expected: PASS. If Vercel CLI asks for login, stop and report the blocker rather than changing auth state.

- [ ] **Step 7: Start or reuse local preview server**

Check port 3000:

```bash
lsof -iTCP:3000 -sTCP:LISTEN -n -P
```

If port 3000 is already serving this project, reuse it. Otherwise run:

```bash
pnpm exec vercel dev --listen 3000
```

Expected: server starts on `http://localhost:3000`.

- [ ] **Step 8: Browser smoke core route modal flow**

Open `http://localhost:3000/v51`.

Verify:

- Page shows `《道渊》人物小全`.
- Clicking `林若悠` changes URL to `/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`.
- A dialog named `林若悠` appears.
- Browser back closes the dialog and returns to `/v51`.

- [ ] **Step 9: Browser smoke hard navigation**

Open `http://localhost:3000/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`.

Verify:

- Page shows standalone character detail.
- No modal backdrop is visible.
- `返回人物列表` links to `/v51`.

- [ ] **Step 10: Browser smoke direct share cross-version modal**

Open:

```text
http://localhost:3000/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93&message=A%2BB
```

Verify:

- Final URL is `/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?...`.
- Background Gallery remains `v51`.
- Modal version tag shows `4.9`.
- Shared fragment highlight is visible.
- Comment popover shows `A+B`.

- [ ] **Step 11: Browser smoke modal navigation**

From an open modal:

- Change version to `5.0`; URL becomes `/v50/characters/<name>` and content updates.
- Click `下一个角色`; URL changes to the next canonical character path and share query is gone.
- Click a正文人物链接 or alias; URL uses the canonical target name.
- Click `返回上一角色`; returns to the previous modal character, not the Gallery.
- Click close; returns to the clean background Gallery.

- [ ] **Step 12: Browser smoke mobile layout**

Set viewport to `390x844`.

Verify:

- Open `林若悠` modal.
- Modal width is stable.
- Swipe or previous/next does not change width because of image ratio.
- No text overlaps the modal controls.

- [ ] **Step 13: Network/runtime boundary smoke**

In browser devtools Network or via test logs, verify no requests match:

```text
/data/v49.json
/data/v50.json
/data/v51.json
/api/datasets
```

Also run:

```bash
! rg -n "public/data|loadCharacterData|useCharacterDataCache|modalCharacterData|loadModalCharacterByName|/api/datasets" src
```

Expected: no matches.

- [ ] **Step 14: Final commit if verification required fixes**

If any verification fixes were needed:

```bash
git add <fixed-files>
git commit -m "fix(daoyuan): stabilize route modal flow"
```

If no fixes were needed, do not create an empty commit.

---

## Self-Review Checklist

- Spec coverage:
  - Root `@modal` slot: Tasks 5 and 8.
  - Direct hard navigation standalone detail: Task 7 and Task 14.
  - Cross-version modal over retained background Gallery: Tasks 4, 8, 9, and Task 14.
  - Share behavior unchanged with highlighter: Tasks 4, 11, and Task 14.
  - GalleryClient modal state removal: Task 9 and Task 12.
  - Shared detail content: Task 6 and Task 7.
  - defaultVersion/localStorage as client preference: Task 3 and Task 9.
  - `replaceState` before `router.push`: Task 4.
  - modal previous/next and alias history: Task 10.
  - server data boundary: Tasks 1, 12, and 14.
  - mobile responsive CSS unit constraints: Task 13 and Task 14.
- Placeholder scan:
  - Run a red-flag phrase scan against this plan.
  - Expected: no matches.
- Type consistency:
  - `VersionKey`, `ShareLandingPayload`, `CharacterRecord`, `CharacterDetailRouteData`, `CharacterNavigationEntry`, and helper names are defined before later tasks use them.
  - `ShareLandingController` uses `window.history.replaceState`, not `router.replace`, before `router.push`.
  - `CharacterModalShell` owns route navigation; `GalleryClient` owns only Gallery interactions.
